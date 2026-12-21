/**
 * 冒烟测试：用真实 Chromium 跑一遍 demo 页与构建产物，确认编辑器能初始化、工具栏/模块挂载正常。
 *
 *   node scripts/smoke-test.mjs            # 只测源码 demo
 *   node scripts/smoke-test.mjs --dist     # 额外测 dist 里的 ES 产物
 *
 * 截图与日志输出到 smoke-output/
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import { createServer } from "vite";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(rootDir, "smoke-output");
const withDist = process.argv.includes("--dist");

/** 外链资源加载失败不算测试失败 */
const IGNORABLE = /Failed to load resource|net::ERR|ERR_NAME_NOT_RESOLVED|CORS|favicon/i;

const failures = [];
const consoleErrors = [];

function check(name, ok, detail = "") {
  if (ok) {
    console.log(`  ✓ ${name}`);
  } else {
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
    failures.push(name);
  }
}

async function startServer() {
  const server = await createServer({
    configFile: join(rootDir, "vite.config.ts"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 8231, strictPort: false, open: false },
  });

  await server.listen();

  const { port } = server.httpServer.address();

  return { server, base: `http://127.0.0.1:${port}` };
}

async function testDemo(page, base) {
  console.log("\n[1] 源码 demo 页 /demo/index.html");
  await page.goto(`${base}/demo/index.html`, { waitUntil: "domcontentloaded" });

  await page.waitForSelector(".ql-editor", { timeout: 15000 });
  check("编辑器渲染出 .ql-editor", true);

  const toolbarCount = await page.locator(".ql-toolbar .ql-formats button, .ql-toolbar .ql-picker").count();
  check("工具栏按钮已生成", toolbarCount > 0, `count=${toolbarCount}`);

  for (const selector of [".ql-bold", ".ql-table", ".ql-color", ".ql-import", ".ql-question"]) {
    check(`工具栏包含 ${selector}`, (await page.locator(selector).count()) > 0);
  }

  const sizeOptions = await page.locator(".ql-toolbar .ql-picker.ql-size .ql-picker-item").count();
  check("字号下拉按白名单展开", sizeOptions > 5, `options=${sizeOptions}`);

  const countText = await page.locator(".ql-word-count .ql-word-entered").innerText();
  check("字数统计已挂载", Number(countText) > 0, `count=${countText}`);

  // 输入：聚焦末尾并敲字，字数应该增长
  await page.locator(".ql-editor").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("冒烟测试abc");
  await page.waitForTimeout(120);

  const countAfter = Number(await page.locator(".ql-word-count .ql-word-entered").innerText());
  check("输入后字数增加", countAfter > Number(countText), `${countText} -> ${countAfter}`);

  // 聚焦态类名（on-focus 由 QlQuill 维护）
  check("聚焦时容器加 on-focus", await page.locator(".ql-container.on-focus").count() > 0);

  // 表格：点按钮走 better-table 模块
  await page.getByRole("button", { name: "插入表格" }).click();
  await page.waitForTimeout(300);
  check("插入表格生效", (await page.locator(".ql-editor table").count()) > 0);

  // 清除内容后应回到 ql-blank
  await page.getByRole("button", { name: "修改内容" }).click();
  await page.waitForTimeout(200);
  check("setContents 生效", (await page.locator(".ql-editor").innerText()).includes("Hi"));

  // 语言切换不报错
  await page.getByRole("button", { name: "切换EN" }).click();
  await page.getByRole("button", { name: "切换繁体" }).click();
  check("语言切换未抛错", true);

  await page.evaluate(async () => {
    window.QlQuill = (await import("/src/index.ts")).default;
  });
  await testLimitAndToolbar(page);
  await testImageUploadAttributes(page);

  await page.screenshot({ path: join(outDir, "demo.png"), fullPage: true });
}

async function testDist(page, base) {
  console.log("\n[2] 构建产物 dist/ql-quill.es.mjs");

  const html = `<!doctype html>
<html><head><link rel="stylesheet" href="/dist/ql-quill.snow.css"></head>
<body><div id="editor"></div>
<script type="module">
  import QlQuill, { BlotResize, BlotResizeOverlay, calculateResizeScale } from "/dist/ql-quill.es.mjs";
  window.QlQuill = QlQuill;
  window.BlotResize = BlotResize;
  window.BlotResizeOverlay = BlotResizeOverlay;
  window.calculateResizeScale = calculateResizeScale;
  window.__editor = new QlQuill("#editor", {
    toolbar: ["bold", "italic", "table"],
    imageResize: true,
    limit: 50,
    value: "<p>built</p>",
  });
</script>
</body></html>`;

  writeFileSync(join(outDir, "dist.html"), html);

  // 用 vite 的 /@fs 访问 smoke-output 下的页面
  await page.goto(`${base}/smoke-output/dist.html`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".ql-editor", { timeout: 15000 });

  check("ES 产物可实例化", true);
  check("产物内工具栏渲染", (await page.locator(".ql-toolbar .ql-bold").count()) > 0);

  const length = await page.evaluate(() => {
    window.__editor.setContents("x".repeat(60));

    return window.__editor.getLength() - 1;
  });
  await page.waitForTimeout(150);

  check("字数上限生效（截断到 50）", length <= 50, `length=${length}`);

  const html2 = await page.evaluate(() => window.__editor.getHTML());
  check("getHTML 可用", typeof html2 === "string" && html2.length > 0);

  await testLimitAndToolbar(page);
  await testImageUploadAttributes(page);

  await page.screenshot({ path: join(outDir, "dist.png"), fullPage: true });

  await testImageMimetypes(page);
  await testImageResize(page);
  await testBlotResize(page);
  await testDialogLayout(page);
}

async function testImageUploadAttributes(page) {
  console.log("\n[4] 图片上传属性与并发占位符");

  const result = await page.evaluate(async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const resolvers = [];
    const editor = new window.QlQuill(host, {
      modules: { toolbar: false },
      image: {
        base64AutoUpload: true,
        action: (_file, resolve) => resolvers.push(resolve),
      },
    });

    const source = "data:image/png;base64,AA==";
    editor.clipboard.dangerouslyPasteHTML(
      `<p><img src="${source}"></p><p><img src="${source}"></p>`,
    );
    await new Promise(resolve => setTimeout(resolve, 10));

    const placeholders = [...editor.root.querySelectorAll("img[alt^='loading-']")];
    const uniquePlaceholders = new Set(placeholders.map(image => image.alt)).size === 2;
    const resolverCount = resolvers.length;

    if (resolvers.length === 2) {
      resolvers[1]("uploaded-second.png", { "data-upload": "second" });
      resolvers[0]("uploaded-first.png", { "data-upload": "first" });
    }
    await new Promise(resolve => setTimeout(resolve, 30));

    const pastedImages = [...editor.root.querySelectorAll("img")]
      .filter(image => image.getAttribute("src")?.startsWith("uploaded-"))
      .map(image => ({ src: image.getAttribute("src"), upload: image.dataset.upload }));

    const uploader = editor.getModule("uploader");
    uploader.options.handler.call(
      uploader,
      { index: editor.getLength() - 1, length: 0 },
      [new File(["image"], "third.png", { type: "image/png" })],
    );
    await new Promise(resolve => setTimeout(resolve, 10));
    const fileResolver = resolvers[2];
    fileResolver?.("uploaded-file.png", { "data-upload": "file" });
    await new Promise(resolve => setTimeout(resolve, 30));

    const fileImage = [...editor.root.querySelectorAll("img")]
      .find(image => image.getAttribute("src") === "uploaded-file.png");

    host.remove();
    return {
      uniquePlaceholders,
      resolverCount,
      pastedImages,
      fileUploadAttributes: fileImage?.dataset.upload,
    };
  });

  check("并发粘贴图片占位符各自唯一", result.uniquePlaceholders && result.resolverCount === 2, `resolvers=${result.resolverCount}`);
  check(
    "反序完成的上传仍替换各自图片并传递附加属性",
    result.pastedImages.length === 2 &&
      result.pastedImages[0].src === "uploaded-first.png" &&
      result.pastedImages[0].upload === "first" &&
      result.pastedImages[1].src === "uploaded-second.png" &&
      result.pastedImages[1].upload === "second",
    JSON.stringify(result.pastedImages),
  );
  check("普通文件上传也传递附加属性", result.fileUploadAttributes === "file", result.fileUploadAttributes);
}

async function testLimitAndToolbar(page) {
  console.log("\n[3] 字数限制与无工具栏初始化");

  const result = await page.evaluate(async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    let editor;
    let initialized = false;
    let changedValue = "";
    try {
      editor = new window.QlQuill(host, {
        modules: { toolbar: false },
        limit: 7,
        value: "abcdef",
        onChange: value => { changedValue = value; },
      });
      initialized = true;
    } catch (error) {
      host.remove();
      return { initialized, error: String(error) };
    }

    const toolbarDisabled = editor.getModule("toolbar") === undefined;
    changedValue = "";
    const Delta = window.QlQuill.import("delta");
    editor.updateContents(new Delta().retain(2).insert("XYZ"));
    const afterMiddleInsert = editor.getText().slice(0, -1);
    const onChangeAfterTrim = changedValue.includes("abXcdef");

    const replacementHost = document.createElement("div");
    document.body.appendChild(replacementHost);
    const replacementEditor = new window.QlQuill(replacementHost, {
      modules: { toolbar: false },
      limit: 6,
      value: "abcdef",
    });
    replacementEditor.updateContents(
      new Delta().retain(2).delete(2).insert("WXYZ"),
    );
    const afterReplacement = replacementEditor.getText().slice(0, -1);
    replacementHost.remove();

    // Emulate Quill's protected composition phase, then commit a final over-limit value.
    editor.selection.composing = true;
    editor.setContents("abcdefghij");
    const compositionWasOverLimit = editor.getLength() - 1 > 6;
    editor.selection.composing = false;
    editor.root.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 40));

    const afterComposition = editor.getText().slice(0, -1);
    host.remove();

    return {
      initialized,
      toolbarDisabled,
      afterMiddleInsert,
      onChangeAfterTrim,
      afterReplacement,
      compositionWasOverLimit,
      afterComposition,
    };
  });

  check("modules.toolbar=false 时编辑器可初始化", result.initialized, result.error || "");
  check("关闭工具栏时未创建 toolbar 模块", result.toolbarDisabled);
  check("中间插入超限后裁掉本次输入尾部并保留后文", result.afterMiddleInsert === "abXcdef", result.afterMiddleInsert);
  check("截断后 onChange 收到修正后的内容", result.onChangeAfterTrim);
  check("替换超限后裁掉本次替换尾部并保留选区后文", result.afterReplacement === "abWXef", result.afterReplacement);
  check("输入法合成结束后裁掉本次输入超出部分", result.compositionWasOverLimit && result.afterComposition === "abcdefg", result.afterComposition);

  await page.evaluate(() => {
    const host = document.createElement("div");
    host.className = "limit-cursor-test";
    document.body.appendChild(host);
    window.__limitCursorEditor = new window.QlQuill(host, {
      modules: { toolbar: false },
      limit: 7,
      value: "abcdef",
    });
  });
  await page.locator(".limit-cursor-test .ql-editor").evaluate(element => element.focus());
  await page.evaluate(() => window.__limitCursorEditor.setSelection(2));
  const cursorSteps = [];
  for (const char of "XYZ") {
    await page.keyboard.type(char);
    await page.waitForTimeout(30);
    cursorSteps.push(await page.evaluate(() => ({
      text: window.__limitCursorEditor.getText().slice(0, -1),
      selection: window.__limitCursorEditor.getSelection()?.index,
    })));
  }
  const slowCursorResult = cursorSteps[cursorSteps.length - 1];
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.className = "limit-cursor-fast-test";
    document.body.appendChild(host);
    window.__limitCursorFastEditor = new window.QlQuill(host, {
      modules: { toolbar: false },
      limit: 7,
      value: "abcdef",
    });
  });
  await page.locator(".limit-cursor-fast-test .ql-editor").evaluate(element => element.focus());
  await page.evaluate(() => window.__limitCursorFastEditor.setSelection(2));
  await page.keyboard.type("XYZ");
  await page.waitForTimeout(40);
  const cursorResult = await page.evaluate(() => {
    const editor = window.__limitCursorFastEditor;
    const result = {
      text: editor.getText().slice(0, -1),
      selection: editor.getSelection()?.index,
    };
    editor.container.remove();
    window.__limitCursorEditor.container.remove();
    return result;
  });
  check(
    "逐字输入超限时光标停在已接受文字之后",
    slowCursorResult.text === "abXcdef" && slowCursorResult.selection === 3,
    `${slowCursorResult.text}, selection=${slowCursorResult.selection}`,
  );
  check(
    "连续输入超限时光标停在已接受文字之后",
    cursorResult.text === "abXcdef" && cursorResult.selection === 3,
    `${cursorResult.text}, selection=${cursorResult.selection}`,
  );
}

/**
 * 用户传的 mimetypes 必须整体替换默认值。Quill 用 lodash.merge 合并模块
 * DEFAULTS，数组是按下标合并的，默认值一旦留在 DEFAULTS 里就会变成追加。
 */
async function testImageMimetypes(page) {
  console.log("\n[4] 图片 mimetypes");

  const result = await page.evaluate(() => {
    const build = imageOptions => {
      const host = document.createElement("div");
      document.body.appendChild(host);

      const editor = new window.QlQuill(host, {
        toolbar: ["image"],
        image: imageOptions,
      });

      // 工具栏容器插在 host 之前，不是它的子节点
      const toolbar = editor.getModule("toolbar").container;

      // 文件选择框在首次点击图片按钮时才创建，accept 取自 uploader.options.mimetypes
      toolbar.querySelector(".ql-image")?.click();

      const input = toolbar.querySelector("input.ql-image[type=file]");
      const options = editor.getModule("uploader").options;

      toolbar.remove();
      host.remove();

      return { mimetypes: options.mimetypes, accept: input?.getAttribute("accept") };
    };

    return { custom: build({ mimetypes: ["image/gif"] }), byDefault: build({}) };
  });

  check(
    "自定义 mimetypes 整体替换默认值",
    JSON.stringify(result.custom.mimetypes) === '["image/gif"]',
    `mimetypes=${JSON.stringify(result.custom.mimetypes)}`,
  );
  check(
    "文件选择框 accept 跟随 mimetypes",
    result.custom.accept === "image/gif",
    `accept=${result.custom.accept}`,
  );
  check(
    "未传时用默认 mimetypes",
    JSON.stringify(result.byDefault.mimetypes) === '["image/png","image/jpeg"]',
    `mimetypes=${JSON.stringify(result.byDefault.mimetypes)}`,
  );
}

async function testImageResize(page) {
  console.log("\n[5] 图片缩放交互");

  const result = await page.evaluate(() => {
    const editor = window.__editor;
    editor.setContents("");
    editor.insertImage("data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", "", {
      width: 100,
      height: 50,
    });
    const image = editor.root.querySelector("img");
    image.dispatchEvent(new PointerEvent("pointerover", {
      bubbles: true,
      pointerType: "mouse",
    }));

    const overlay = editor.container.querySelector(".ql-image-resize-overlay");
    const handle = overlay.querySelector('[data-direction="bottom-right"]');
    const rect = image.getBoundingClientRect();
    handle.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      pointerId: 12,
      button: 0,
      clientX: rect.right,
      clientY: rect.bottom,
    }));
    document.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true,
      cancelable: true,
      pointerId: 12,
      clientX: rect.right + 20,
      clientY: rect.bottom + 10,
    }));
    document.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 12,
    }));

    return {
      overlayVisible: overlay.hidden === false,
      width: image.getAttribute("width"),
      height: image.getAttribute("height"),
    };
  });

  check("悬停显示图片缩放框", result.overlayVisible);
  check("缩放后图片宽高保持比例", result.width === "120" && result.height === "60");
}

async function testBlotResize(page) {
  console.log("\n[6] 可复用 Embed 缩放模块");

  const result = await page.evaluate(() => {
    const target = document.createElement("span");
    Object.assign(target.style, { display: "inline-block", width: "100px", height: "50px" });
    document.body.appendChild(target);

    let scale;
    let ended = false;
    const resize = new window.BlotResize({
      onResizeStart: () => 16,
      onResize: (state, event) => {
        scale = window.calculateResizeScale(state, event);
      },
      onResizeEnd: state => {
        ended = state.data === 16;
      },
    });
    const started = resize.start(target, "bottom-right", new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      pointerId: 11,
      button: 0,
      clientX: 100,
      clientY: 50,
    }));

    document.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true,
      cancelable: true,
      pointerId: 11,
      clientX: 120,
      clientY: 60,
    }));
    document.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 11,
      clientX: 120,
      clientY: 60,
    }));

    const stateCleared = resize.state === null;
    resize.detach();
    target.remove();

    const overlayTarget = document.createElement("span");
    Object.assign(overlayTarget.style, {
      display: "inline-block",
      width: "80px",
      height: "40px",
    });
    document.body.appendChild(overlayTarget);
    const overlay = new window.BlotResizeOverlay({
      mount: document.body,
      position: "fixed",
      tipText: "编辑",
    });
    overlay.show(overlayTarget);
    const overlayShown = !overlay.element.hidden;
    const handleCount = overlay.element.querySelectorAll("button").length;
    overlay.hide();
    const overlayHidden =
      overlay.element.hidden && getComputedStyle(overlay.element).display === "none";
    overlay.destroy();
    overlayTarget.remove();

    return {
      started,
      scale,
      ended,
      stateCleared,
      overlayShown,
      overlayHidden,
      handleCount,
    };
  });

  check("构建产物导出 BlotResize 和缩放计算器", result.started);
  check("缩放计算按比例变化", Math.abs(result.scale - 1.2) < 0.001, "scale=" + result.scale);
  check("结束回调携带会话数据并清除状态", result.ended && result.stateCleared);
  check(
    "构建产物导出并生成四角浮层",
    result.overlayShown && result.handleCount === 4,
  );
  check("隐藏浮层时视觉上确实消失", result.overlayHidden);
}

/**
 * 对话框模板必须是「标签之间零空白」拼接：按钮是行内块，
 * 多一个换行就会让间距变成 8px + 一个空格，并可能把对话框挤出视口。
 */
async function testDialogLayout(page) {
  console.log("\n[3] 对话框布局");

  const result = await page.evaluate(() => {
    const dialog = window.__editor.getModule("dialog");
    dialog.setOptions({ title: "标题", content: "<p>正文</p>" });
    dialog.show();

    const footer = document.querySelector(".ql-dialog-footer");
    const cancel = footer.querySelector(".ql-dialog-cancel").getBoundingClientRect();
    const confirm = footer.querySelector(".ql-dialog-confrim").getBoundingClientRect();
    const box = document.querySelector(".ql-dialog").getBoundingClientRect();

    return {
      inViewport: box.top >= 0 && box.bottom <= window.innerHeight + 1,
      width: box.width,
      whitespaceNodes: [...footer.childNodes].filter(node => node.nodeType === 3 && !node.textContent.trim()).length,
      sameLine: Math.abs(cancel.y - confirm.y) < 1,
      gap: confirm.left - cancel.right,
    };
  });

  check("对话框完整渲染在视口内", result.inViewport, `width=${result.width}`);
  check("footer 没有多余空白文本节点", result.whitespaceNodes === 0, `nodes=${result.whitespaceNodes}`);
  check("确定/取消按钮在同一行", result.sameLine);
  check("按钮间距为 8px（来自 CSS margin）", Math.abs(result.gap - 8) < 0.5, `gap=${result.gap}`);

  await page.screenshot({ path: join(outDir, "dialog.png") });
  await page.evaluate(() => window.__editor.getModule("dialog").close());
}

async function main() {
  mkdirSync(outDir, { recursive: true });

  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  page.on("console", message => {
    if (message.type() !== "error") return;
    const text = `${message.text()}`;
    if (IGNORABLE.test(text)) return;
    consoleErrors.push(text);
  });
  page.on("pageerror", error => consoleErrors.push(`pageerror: ${error.message}`));

  try {
    await testDemo(page, base);
    if (withDist) await testDist(page, base);
  } finally {
    await browser.close();
    await server.close();
  }

  writeFileSync(join(outDir, "console.log"), consoleErrors.join("\n"));

  if (consoleErrors.length) {
    console.log(`\n控制台错误 ${consoleErrors.length} 条：`);
    consoleErrors.slice(0, 10).forEach(line => console.log(`  ! ${line}`));
  }

  console.log(`\n${failures.length ? `失败 ${failures.length} 项：${failures.join("、")}` : "全部通过"}`);
  console.log(`截图见 smoke-output/`);

  process.exit(failures.length || consoleErrors.length ? 1 : 0);
}

main().catch(error => {
  console.error("[smoke] 执行失败", error);
  process.exit(1);
});
