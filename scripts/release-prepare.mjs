/**
 * 发版前置：按递增类型升版本号，把 CHANGELOG 的 `## Unreleased` 段落固化成本次版本，
 * 并同步 package-lock.json 的根版本，避免出现 lock 与 package.json 版本不一致。
 *
 * 用法：node scripts/release-prepare.mjs <patch|minor|major> [--dry-run]
 * 输出：新版本号写入 stdout；存在 GITHUB_OUTPUT 时追加 `version=<x.y.z>` 供 workflow 取用。
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectDraft } from "./changelog-draft.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUMP_TYPES = ["patch", "minor", "major"];
const UNRELEASED = /^##\s+Unreleased\s*$/i;
const ANY_HEADING = /^##\s+\S/;
// Keep a Changelog 的分类集合，发版前卡住自造分类（如 `### editor`）
const CATEGORIES = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"];

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const bump = argv.find((arg) => BUMP_TYPES.includes(arg));

function fail(message) {
  console.error(`[release-prepare] ${message}`);
  process.exit(1);
}

if (!bump) fail(`缺少递增类型，可选：${BUMP_TYPES.join(" / ")}`);

const pkgPath = join(ROOT, "package.json");
const lockPath = join(ROOT, "package-lock.json");
const changelogPath = join(ROOT, "CHANGELOG.md");

const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const current = pkg.version;
const semver = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
if (!semver) fail(`当前版本 ${current} 不是 x.y.z 形式，预发布版本请手动发布`);

const [major, minor, patch] = semver.slice(1).map(Number);
const next =
  bump === "major"
    ? [major + 1, 0, 0]
    : bump === "minor"
      ? [major, minor + 1, 0]
      : [major, minor, patch + 1];
const version = next.join(".");

// Unreleased 为空时，从最新 Git tag 之后的提交标题生成待审阅的分类草稿。
const lines = readFileSync(changelogPath, "utf8").split("\n");
const start = lines.findIndex((line) => UNRELEASED.test(line));
if (start === -1) fail("CHANGELOG.md 里找不到 `## Unreleased` 段落");

let end = start + 1;
while (end < lines.length && !ANY_HEADING.test(lines[end])) end += 1;

let body = lines.slice(start + 1, end).join("\n").trim();
let generatedDraft = false;
let skippedCommits = [];
let draftCommitCount = 0;
if (!body) {
  const draft = collectDraft();
  if (!draft.lines.length) {
    fail("`## Unreleased` 段落为空，且最新 Git tag 之后没有可归类的面向用户变更");
  }

  body = draft.lines.join("\n");
  generatedDraft = true;
  skippedCommits = draft.skipped;
  draftCommitCount = draft.commits.length;
}

const unknown = [...body.matchAll(/^###\s+(.+)$/gm)]
  .map((match) => match[1].trim())
  .filter((title) => !CATEGORIES.includes(title));
if (unknown.length) {
  fail(`Unreleased 里有非标准分类：${unknown.join("、")}；只允许 ${CATEGORIES.join(" / ")}`);
}

const tail = lines.slice(end);
if (tail[0] === "") tail.shift();

// 日期用 UTC，CI 与本机跨时区时不会差一天；新版本条目沿用 `## x.y.z - YYYY-MM-DD` 约定
const date = new Date().toISOString().slice(0, 10);

// 顶部保留一个空的 Unreleased
const nextChangelog = [
  ...lines.slice(0, start),
  "## Unreleased",
  "",
  `## ${version} - ${date}`,
  "",
  body,
  "",
  ...tail,
].join("\n");

if (dryRun) {
  console.log(`[release-prepare] ${current} → ${version}（dry-run，未写入）`);
  if (generatedDraft) {
    const entryCount = body.split("\n").filter((line) => line.startsWith("- ")).length;
    console.log(`从 ${draftCommitCount} 条提交生成 ${entryCount} 条草稿，跳过 ${skippedCommits.length} 条内部或无法分类的提交。`);
    console.log("`Unreleased` 为空，将使用提交消息生成以下草稿：");
    skippedCommits.forEach(({ hash, subject }) => {
      console.log(`跳过 ${hash.slice(0, 7)} ${subject}`);
    });
  }
  console.log("--- CHANGELOG.md 版本条目预览 ---");
  console.log([
    `## ${version} - ${date}`,
    "",
    body,
  ].join("\n"));
  process.exit(0);
}

if (generatedDraft) {
  const entryCount = body.split("\n").filter((line) => line.startsWith("- ")).length;
  console.log(`[release-prepare] 从 ${draftCommitCount} 条提交生成 ${entryCount} 条 changelog 草稿，跳过 ${skippedCommits.length} 条。`);
}

writeFileSync(pkgPath, `${JSON.stringify({ ...pkg, version }, null, 2)}\n`);
writeFileSync(changelogPath, nextChangelog);

if (existsSync(lockPath)) {
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  lock.version = version;
  if (lock.packages?.[""]) lock.packages[""].version = version;
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
}

console.log(`[release-prepare] ${current} → ${version}`);
console.log(version);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
}
