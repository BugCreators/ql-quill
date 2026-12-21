/**
 * 根据两个 Git 版本点之间的提交标题生成待审阅的 Keep a Changelog 草稿。
 * 默认只打印预览。传入 --write 时，仅当 Unreleased 为空才写入 CHANGELOG.md。
 *
 * 用法：npm run changelog:draft [-- --since <tag-or-ref>] [--write]
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHANGELOG_PATH = join(ROOT, "CHANGELOG.md");
const CATEGORIES = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"];
const INTERNAL_TYPES = new Set(["build", "chore", "ci", "docs", "style", "test"]);
const INTERNAL_SCOPES = new Set(["build", "changelog", "ci", "docs", "readme", "release", "smoke", "test"]);
const CATEGORY_BY_TYPE = {
  feat: "Added",
  fix: "Fixed",
  perf: "Changed",
  deprecate: "Deprecated",
  remove: "Removed",
  security: "Security",
};
const CHANGE_KEYWORDS =
  /修复|解决|避免|消除|纠正|恢复|\bfix(?:es|ed)?\b|\brepair(?:s|ed)?\b|\bresolve(?:s|d)?\b|\bprevent(?:s|ed)?\b/i;
const ADD_KEYWORDS =
  /新增|增加|添加|支持|导出|提供|开放|\badd(?:s|ed)?\b|\bsupport(?:s|ed)?\b|\bexport(?:s|ed)?\b|\benable(?:s|d)?\b|\bintroduce(?:s|d)?\b/i;

function runGit(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function getRange(argv) {
  let since;
  let write = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--write") {
      write = true;
    } else if (arg === "--since") {
      since = argv[index + 1];
      if (!since || since.startsWith("--")) {
        throw new Error("--since 后需要一个 Git tag 或 ref");
      }
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      return { help: true };
    } else {
      throw new Error(`无法识别参数：${arg}`);
    }
  }

  if (!since) {
    try {
      since = runGit(["describe", "--tags", "--abbrev=0"]);
    } catch {
      throw new Error("找不到可用的 Git tag，请传入 --since <tag-or-ref>");
    }
  }

  try {
    runGit(["rev-parse", "--verify", `${since}^{commit}`]);
  } catch {
    throw new Error(`Git ref 不存在或无法解析：${since}`);
  }

  return { since, write };
}

function categoryFor(type, scope, description) {
  if (INTERNAL_TYPES.has(type)) return undefined;
  if (scope && INTERNAL_SCOPES.has(scope.toLowerCase())) return undefined;

  if (CATEGORY_BY_TYPE[type]) return CATEGORY_BY_TYPE[type];
  if (type === "update") {
    if (CHANGE_KEYWORDS.test(description)) return "Fixed";
    if (ADD_KEYWORDS.test(description)) return "Added";
    return "Changed";
  }

  return undefined;
}

export function getLatestTag() {
  try {
    return runGit(["describe", "--tags", "--abbrev=0"]);
  } catch {
    throw new Error("找不到可用的 Git tag，请传入 --since <tag-or-ref>");
  }
}

export function collectDraft(since = getLatestTag()) {
  const output = runGit([
    "log",
    "--no-merges",
    "--reverse",
    "--format=%H%x09%s",
    `${since}..HEAD`,
  ]);
  const commits = output ? output.split("\n").map(line => {
    const separator = line.indexOf("\t");
    return { hash: line.slice(0, separator), subject: line.slice(separator + 1) };
  }) : [];
  const grouped = new Map(CATEGORIES.map(category => [category, []]));
  const skipped = [];

  commits.forEach(({ hash, subject }) => {
    const match = /^([a-z][a-z0-9-]*)(?:\(([^)]+)\))?!?:\s*(.+)$/i.exec(subject);
    if (!match) {
      skipped.push({ hash, subject, reason: "提交标题不符合 type(scope): 描述 格式" });
      return;
    }

    const [, rawType, rawScope, rawDescription] = match;
    const type = rawType.toLowerCase();
    const scope = rawScope?.trim();
    const description = rawDescription.trim();
    const category = categoryFor(type, scope, description);

    if (!category) {
      skipped.push({ hash, subject, reason: "内部变更或无法判断面向用户" });
      return;
    }

    const entries = grouped.get(category);
    if (!entries.includes(description)) entries.push(description);
  });

  const lines = [];
  CATEGORIES.forEach(category => {
    const entries = grouped.get(category);
    if (!entries.length) return;
    if (lines.length) lines.push("");
    lines.push(`### ${category}`, "", ...entries.map(entry => `- ${entry}`));
  });

  return { commits, lines, skipped };
}

function writeDraft(lines) {
  const content = readFileSync(CHANGELOG_PATH, "utf8");
  const linesInFile = content.split("\n");
  const start = linesInFile.findIndex(line => /^##\s+Unreleased\s*$/i.test(line));
  if (start === -1) throw new Error("CHANGELOG.md 里找不到 `## Unreleased` 段落");

  let end = start + 1;
  while (end < linesInFile.length && !/^##\s+\S/.test(linesInFile[end])) end += 1;
  if (linesInFile.slice(start + 1, end).join("\n").trim()) {
    throw new Error("`## Unreleased` 已有内容，为避免覆盖请先审阅预览并手动合并");
  }

  const next = [...linesInFile.slice(0, start + 1), "", ...lines, "", ...linesInFile.slice(end)].join("\n");
  writeFileSync(CHANGELOG_PATH, next);
}

function main() {
  try {
    const options = getRange(process.argv.slice(2));
    if (options.help) {
      console.log("用法：npm run changelog:draft [-- --since <tag-or-ref>] [--write]");
      console.log("默认预览提交草稿。--write 仅在 CHANGELOG.md 的 Unreleased 段为空时写入。");
      return;
    }

    const { since, write } = options;
    const { commits, lines, skipped } = collectDraft(since);
    console.log(`[changelog-draft] 范围 ${since}..HEAD，共 ${commits.length} 条提交`);

    if (!lines.length) {
      console.log("没有可归类的面向用户变更。");
    } else if (write) {
      writeDraft(lines);
      console.log("已写入 CHANGELOG.md 的 Unreleased 段落，请审阅和润色。");
    } else {
      console.log("--- CHANGELOG 草稿预览 ---");
      console.log(lines.join("\n"));
      console.log("--- 结束 ---");
      console.log("审阅后可运行 npm run changelog:draft -- --write 写入空的 Unreleased 段落。");
    }

    if (skipped.length) {
      console.log(`\n已跳过 ${skipped.length} 条提交：`);
      skipped.forEach(({ hash, subject, reason }) => {
        console.log(`- ${hash.slice(0, 7)} ${subject}（${reason}）`);
      });
    }
  } catch (error) {
    console.error(`[changelog-draft] ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
