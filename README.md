# ql-quill

[![CI](https://github.com/BugCreators/ql-quill/actions/workflows/ci.yml/badge.svg)](https://github.com/BugCreators/ql-quill/actions/workflows/ci.yml) [![npm version](https://img.shields.io/npm/v/ql-quill)](https://www.npmjs.com/package/ql-quill) [![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

`ql-quill` 是基于 [Quill 2](https://quilljs.com/) 的富文本编辑器扩展，提供常用工具栏、图片处理、字数限制、表格、国际化和公式编辑器接入能力。

## 目录

- [功能](#功能)
- [兼容性](#兼容性)
- [安装](#安装)
- [快速开始](#快速开始)
- [配置](#配置)
- [实例 API](#实例-api)
- [示例](#示例)
- [开发](#开发)
- [许可证](#许可证)

## 功能

- 复用 Quill API 与 Delta 数据格式，额外提供便捷的 HTML、图片和选区 API
- 提供表格、颜色选择器、字号与字体白名单、题目占位符和重点标记
- 支持图片上传、粘贴过滤、悬停缩放和编辑器内拖动
- 按配置按需加载公式编辑模块，并提供可复用的 Embed 拖拽类 `BlotDrag`
- 支持简体中文、繁体中文、英文及自定义语言包
- 提供 TypeScript 声明

## 兼容性

- `quill` `^2.0.0`，作为 peer dependency 由使用方安装
- 使用方 Node.js 版本要求为 `>=16`
- 本仓库开发和构建要求 Node.js `^20.19.0` 或 `>=22.12.0`

## 安装

```bash
npm install ql-quill quill
```

`quill` 是 peer dependency，需要由宿主项目安装。确保应用与 `ql-quill` 共享同一 Quill 实例和注册表。

## 快速开始

在页面中准备编辑器容器，然后引入编辑器和样式：

```html
<div id="editor"></div>
```

```js
import QlQuill from "ql-quill";
import "ql-quill/dist/ql-quill.snow.css";

const editor = new QlQuill("#editor", {
  placeholder: "请输入内容",
  toolbar: ["bold", "italic", "underline", "table", "image"],
  value: "<p>开始编辑</p>",
  onChange(html, delta) {
    console.log(html, delta);
  },
});

editor.setContents("<p>通过 API 更新内容</p>");
console.log(editor.getHTML());
```

`ql-quill/dist/ql-quill.snow.css` 包含 Quill Snow、表格和颜色选择器样式。每个页面只需引入一次，无需再单独引入 Quill 样式。通过 `<script>` 加载 UMD 产物时，也需要加载对应的 CSS 文件。

## 配置

构造函数接受标准 Quill 配置以及下表中的扩展选项。未扩展的 Quill 配置会传给 Quill。

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `toolbar` | `ToolbarConfig` | 内置工具栏 | 配置工具栏按钮数组；已有 DOM 工具栏通过 Quill 的 `modules.toolbar.container` 挂载 |
| `placeholder` | `string` | Quill 默认值 | 编辑器为空时显示的占位文本 |
| `value` | `string \| Delta` | — | 初始内容。字符串按 HTML 解析 |
| `locale` | `string` | `zh_cn` | 初始语言。切换其他语言前需先加载对应语言包 |
| `limit` | `number` | — | 字数上限。启用后显示计数器，长度按 Quill 规则计算 |
| `onChange` | `(html, delta) => void` | — | 内容变化回调，参数为当前 HTML 和本次变化 Delta |
| `onLimit` | `() => void` | — | 内容超过上限时触发 |
| `onFocus` | `() => void` | — | 焦点进入编辑器或工具栏时触发 |
| `onBlur` | `() => void` | — | 焦点离开编辑器和工具栏时触发 |
| `image` | `ImageOptions` | — | 图片按钮与上传配置，见[图片处理](#图片处理) |
| `imageResize` | `boolean` | `false` | 悬停图片时显示缩放控制点 |
| `formula` | `string` | — | 公式编辑器 iframe 页面地址，见[公式编辑](#公式编辑) |
| `pasteFromWord` | `boolean` | `false` | 启用 Word 内容粘贴处理 |
| `import` | `boolean` | `false` | 启用重点标记按钮 |
| `question` | `boolean` | `false` | 启用小题占位符按钮 |
| `option` | `boolean` | `false` | 启用选项占位符按钮 |

`limit` 按 `getLength() - 1` 计算，换行符不计入，图片等 Embed 各计一个单位。超过上限时调用 `onLimit` 并从末尾截断，超限的这次变化不会调用 `onChange`。中文输入法合成期间暂缓截断。

### 工具栏

未传 `toolbar` 时使用加粗、斜体、下划线、上下标、清除格式、表格和图片按钮。数组配置支持 Quill 工具栏按钮，并提供以下扩展：

- `font` 和 `size` 会生成带白名单的下拉菜单
- `color` 会挂载内置颜色选择器
- `table` 使用 `quill-better-table`
- `formula`、`import`、`question` 和 `option` 对应扩展模块

启用 `formula`、`import`、`question` 或 `option` 选项后，使用工具栏数组时对应按钮会自动追加。使用已有 DOM 工具栏时，通过 Quill 原生配置指定选择器，并在 DOM 中添加相应的 `.ql-formula`、`.ql-import`、`.ql-question` 或 `.ql-option` 按钮。

### 图片处理

`image` 可以是自定义按钮回调，也可以是配置对象。配置对象支持以下字段：

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `mimetypes` | `string[]` | `["image/png", "image/jpeg"]` | 图片类型白名单，同时应用于文件选择框和图片过滤 |
| `action` | `(file, resolve, reject) => void` | — | 自定义上传。成功时调用 `resolve(url)`，失败时调用 `reject()` |
| `base64AutoUpload` | `boolean` | `false` | 粘贴 base64 或 blob 图片时通过 `action` 自动上传 |
| `clipboard` | `(node, delta) => Delta` | — | 转换剪贴板中的图片节点或 Delta |

`mimetypes` 整体替换默认值。例如传入 `["image/gif"]` 后只接受 GIF。未提供 `action` 时，base64 图片直接插入，其他选中的图片会读取为 data URL。启用 `base64AutoUpload` 时请同时提供 `action`。

上传示例：

```js
const editor = new QlQuill("#editor", {
  toolbar: ["bold", "image"],
  image: {
    mimetypes: ["image/png", "image/jpeg"],
    action(file, resolve, reject) {
      const body = new FormData();
      body.append("file", file, file.name);

      // 替换为项目实际的上传请求
      upload(body)
        .then((result) => resolve(result.url))
        .catch(() => reject());
    },
  },
});
```

配置 `imageResize: true` 后，悬停图片会显示四角控制点，拖动控制点可等比例缩放。图片可直接拖到编辑器内容区的其他位置。

### 公式编辑

配置 `formula` 后，ql-quill 会按需加载公式编辑模块，并为数组工具栏追加公式按钮。公式编辑页面由宿主应用提供，需与编辑器同源，并通过 `window.parent.kfe` 暴露以下命令：

- `execCommand("get.source")` 返回 LaTeX 源码
- `execCommand("get.image.data", callback)` 通过回调返回 `{ img }`，其中 `img` 为图片 data URL

点击带有 `data-latex` 属性的公式图片可重新打开编辑器。未配置 `formula` 时，公式交互由宿主应用自行接管。demo 使用的 iframe 页面和静态产物可参考 [公式编辑器 demo 资源](https://github.com/BugCreators/ql-quill/tree/main/demo/static/kityformula-plugin)。

### 复用 Embed 拖拽

`BlotDrag` 可为公式等 Quill Embed 提供拖动排序。图片拖动已由编辑器内置启用，宿主可将该类用于其他 Embed：

```js
import { BlotDrag } from "ql-quill";

const formulaDrag = new BlotDrag(editor, {
  selector: "span.ql-formula",
  canDrag: (_element, operation) => Boolean(operation.insert?.formula),
});

const detach = formulaDrag.attach(editor.root);

// 宿主销毁编辑器时解除监听
// detach();
```

### 复用 Embed 缩放

`BlotResize` 只处理四角指针事件和缩放会话，不创建浮层，也不修改 Delta。公式或其他 Embed 可以继续使用自己的悬停浮层，并在回调中决定如何保存尺寸：

```js
import { BlotResize, calculateResizeScale } from "ql-quill";

const formulaResize = new BlotResize({
  canResize: target => target.matches("span.ql-formula"),
  onResizeStart: target => getFormulaSize(target),
  onResize: (state, event) => {
    const scale = calculateResizeScale(state, event);
    if (scale !== null) updateFormulaSize(state.target, state.data * scale);
  },
});

// 公式浮层的四角按钮位于编辑器外部时，直接启动会话
formulaResize.start(target, direction, pointerEvent);

// 组件销毁时清理指针监听
formulaResize.finish();
```

`onResizeStart` 返回的数据会放在 `state.data` 中。`calculateResizeScale` 默认将缩放限制在 `0.2` 倍以上，也可以传入 `{ min, max }` 覆盖范围。

### 复用 Embed 浮层

`BlotResizeOverlay` 负责生成四角控制点、提示文本、定位和销毁清理。它可以挂载到编辑器容器或 `document.body`，通过回调把尺寸变化交给公式或其他 Embed：

```js
import { BlotResizeOverlay, calculateResizeScale } from "ql-quill";

const overlay = new BlotResizeOverlay({
  mount: document.body,
  position: "fixed",
  tipText: "点击编辑公式",
  targetClass: "formula-selected",
  onResizeStart: target => getFormulaSize(target),
  onResize: (state, event) => {
    const scale = calculateResizeScale(state, event);
    if (scale !== null) updateFormulaSize(state.target, state.data * scale);
  },
});

overlay.show(formulaElement);
// overlay.hide();
// overlay.destroy();
```

通过 `classNames`、`styles`、`handleTitles` 和 `showTip` 可以接入宿主已有的浮层样式和提示规则。

## 实例 API

`QlQuill` 继承 Quill。未列出的成员沿用 [Quill API](https://quilljs.com/docs/api/)。

| 方法或成员 | 说明 |
| --- | --- |
| `setContents(value)` | 设置 HTML 字符串、Delta 或 `Op[]` |
| `getHTML()` | 返回编辑器内容 HTML |
| `insertImage(src, latex?, attributes?)` | 在当前选区插入图片 |
| `locale(preset?, translations?)` | 读取或切换当前语言 |
| `setEditorSelection(range?)` | 设置选区并记录后续内容更新要恢复的选区 |
| `qlOptions` | 构造时传入的 ql-quill 扩展选项 |

二次封装可以使用 `QlQuill.CUSTOM_TOOLS` 和 `QlQuill.CUSTOM_OPTIONS` 获取扩展工具及配置选项名。

### 内容与选区

```js
editor.setContents("<p>Hello</p>");
editor.setContents(delta);
editor.setContents(delta.ops);

editor.insertImage("/images/formula.png", "\\frac{1}{2}", {
  width: 80,
  height: 32,
});

editor.setEditorSelection({ index: 0, length: 5 });
```

字符串形式的 `setContents` 通过剪贴板 HTML 导入，因此会执行剪贴板 matcher。传入 Delta 或 `Op[]` 时使用 Quill 原生实现，不经过 matcher。字符串形式返回设置后的完整 Delta，Delta 和 `Op[]` 形式返回本次变更 Delta。需要读取最终内容时使用 `getContents()`。

`insertImage` 将 `latex` 写入图片的 `data-latex` 属性。`attributes` 会作为图片 HTML 属性写入，例如 `width` 和 `height`。

### 国际化

简体中文为默认语言。使用内置语言包前先导入对应入口：

```js
import enUs from "ql-quill/locale/en_us";
import zhTw from "ql-quill/locale/zh_tw";

editor.locale(enUs);
editor.locale(zhTw);
console.log(editor.locale()); // 当前语言名
```

自定义语言可以注册并立即切换：

```js
editor.locale("custom", {
  确定: "OK",
  取消: "Cancel",
});
```

语言状态为模块级全局状态，同一页面上的实例共享当前语言。

## 示例

- [Demo 页面与源码](https://github.com/BugCreators/ql-quill/tree/main/demo)
- [图片与公式编辑器资源](https://github.com/BugCreators/ql-quill/tree/main/demo/static/kityformula-plugin)
- [更新日志](CHANGELOG.md)

## 开发

仓库构建工具要求 Node.js `^20.19.0` 或 `>=22.12.0`。安装依赖并运行常用校验：

```bash
npm ci
npm run dev
npm run typecheck
npm run build
npm run verify
npm run smoke
npm run changelog:draft
```

`npm run dev` 默认打开 `http://localhost:8080/demo/index.html`。首次运行 smoke 测试前需要安装 Chromium：

```bash
npx playwright install chromium
```

`npm run changelog:draft` 会按最近 Git tag 之后的提交标题预览 `CHANGELOG.md` 草稿，默认不写文件。审阅预览后可加 `-- --write` 写入空的 `Unreleased` 段落，也可用 `-- --since <tag-or-ref>` 指定提交范围。纯测试、文档、构建等提交会跳过。`npm run release:prepare -- patch --dry-run` 遇到空的 `Unreleased` 时，会展示自动生成的版本条目预览；正式执行会将该草稿固化到新版本条目中。`## Unreleased` 仍作为发布准备流程的草稿落点和兼容锚点保留。

## 许可证

[MIT](LICENSE)
