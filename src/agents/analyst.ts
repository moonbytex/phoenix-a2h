import fs from "node:fs";
import path from "node:path";
import { createRoleSession, type RunContext } from "./factory.js";
import { renderPrompt } from "./prompts.js";
import { coverage, createReadTracker, type ReadRecord } from "../extensions/read-tracker.js";
import { META_DIR } from "../config.js";
import type { ManifestInfo } from "../scanner/manifest.js";
import type { ProjectInfo, ResourceGroup, SourceEntry } from "../scanner/types.js";
import { pool } from "../util/exec.js";
import { readJson, readJsonl, writeText } from "../util/fs.js";

const log = (...a: unknown[]) => console.log("[A]", ...a);

function shotFiles(dir: string | undefined): string[] {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
}

/** One short session per screenshot. The intro replaces the image for every later agent. */
export async function runShotsPhase(ctx: RunContext): Promise<void> {
  const { ws, cfg } = ctx;
  const shots = shotFiles(ws.screenshots);
  if (!shots.length) return log("shots: none, skipped");
  const pending = shots.filter((f) => !fs.existsSync(path.join(ws.funcSpec, "pages_images", `${path.parse(f).name}_intro.md`)));
  log(`shots: ${pending.length}/${shots.length} to describe (concurrency ${cfg.analyst.mapConcurrency})`);
  await pool(pending, cfg.analyst.mapConcurrency, async (file) => {
    const stem = path.parse(file).name;
    const rs = await createRoleSession(
      ctx,
      {
        role: "A-shot",
        sessionGroup: "A-shot",
        sessionName: stem,
        systemPrompt: renderPrompt("a-shot", { file, stem }),
        modelKey: "vision",
        thinking: "low",
        compaction: { enabled: false },
      },
      { role: "A-shot", phase: "shots", session: `A-shot/${stem}` },
    );
    try {
      await rs.ask(`请描述 ${ws.dirs.screenshots}/${file}，写入 FuncSpec/pages_images/${stem}_intro.md。`);
    } finally {
      rs.dispose();
    }
  });
}

function mustRead(wsRoot: string): string[] {
  const inv = path.join(wsRoot, META_DIR, "inventory");
  const rows = [...readJsonl<SourceEntry>(path.join(inv, "sources.jsonl")), ...readJsonl<SourceEntry>(path.join(inv, "layouts.jsonl"))];
  return rows.map((r) => r.path);
}

/** FuncSpec/list.md: the orchestrator checks these paths against the read log. */
function writeReadList(ctx: RunContext): string[] {
  const { ws } = ctx;
  const files = mustRead(ws.root);
  const intros = fs.existsSync(path.join(ws.funcSpec, "pages_images"))
    ? fs.readdirSync(path.join(ws.funcSpec, "pages_images")).filter((f) => f.endsWith(".md")).sort()
    : [];
  const lines = [
    "# 阅读清单",
    "",
    `先读本文件。下面“必读源码”的每一项都要用 read 打开 \`${ws.dirs.android}/<路径>\`，读完全部内容。`,
    "可以分批读，可以边读边写 FuncSpec / DevSpec。不要读 png/jpg/webp/ogg 等二进制文件。",
    "",
    "## 必读源码",
    "",
    ...files.map((f) => `- ${f}`),
    "",
    "## 资源组（资源文件不在必读源码里，只读这个统计，不要展开组内文件）",
    "",
    `- ${META_DIR}/inventory/resource-groups.json`,
    "",
    "## 截图介绍",
    "",
    ...(intros.length ? intros.map((f) => `- FuncSpec/pages_images/${f}`) : ["- （无截图）"]),
    "",
  ];
  writeText(path.join(ws.funcSpec, "list.md"), lines.join("\n"));
  return files;
}

function unread(wsRoot: string, androidDir: string, files: string[], trackFile: string): string[] {
  const records = readJsonl<ReadRecord>(trackFile);
  const lines = new Map<string, number>();
  for (const f of files) {
    const abs = path.join(wsRoot, androidDir, f);
    lines.set(f, fs.existsSync(abs) ? fs.readFileSync(abs, "utf8").split(/\r?\n/).length : 0);
  }
  const cov = coverage(records, lines);
  const out: string[] = [];
  for (const f of files) {
    const text = fs.existsSync(path.join(wsRoot, androidDir, f)) ? fs.readFileSync(path.join(wsRoot, androidDir, f), "utf8").split(/\r?\n/) : [];
    const gaps = cov.get(f)!.gaps.filter(([a, b]) => text.slice(a - 1, b).some((l) => l.trim()));
    if (gaps.length) out.push(`- ${androidDir}/${f}：未读 ${gaps.map(([a, b]) => (a === b ? `L${a}` : `L${a}-L${b}`)).join(", ")}`);
  }
  return out;
}

/** Required `## ` headings per document (must match the templates in prompts/a-spec.md). */
const SPEC_HEADINGS: Record<string, string[]> = {
  "overview.md": ["应用做什么", "技术栈", "入口与承载", "模块划分", "页面清单", "规模"],
  "navigation.md": ["路由定义", "启动", "跳转", "返回行为"],
  "api.md": ["网络接口", "数据库", "偏好存储", "文件与 Assets", "第三方 SDK"],
  "resource.md": [],
  page: ["基本信息", "状态", "功能", "主要组件", "资源", "源文件", "关联页面"],
  version: ["目标", "依赖", "包含的功能", "延后的入口", "源文件", "资源组", "验收标准"],
};

function headingProblems(file: string, label: string, required: string[]): string[] {
  const have = new Set([...fs.readFileSync(file, "utf8").matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]));
  const lack = required.filter((h) => !have.has(h));
  return lack.length ? [`${label} 不符合模板，缺少二级标题：${lack.map((h) => `“## ${h}”`).join("、")}`] : [];
}

function missingOutputs(ctx: RunContext): string[] {
  const { ws } = ctx;
  const miss: string[] = [];
  for (const f of ["overview.md", "navigation.md", "api.md", "resource.md"]) {
    const abs = path.join(ws.funcSpec, f);
    if (!fs.existsSync(abs)) miss.push(`FuncSpec/${f}`);
    else miss.push(...headingProblems(abs, `FuncSpec/${f}`, SPEC_HEADINGS[f]));
  }
  const pages = fs.existsSync(path.join(ws.funcSpec, "pages")) ? fs.readdirSync(path.join(ws.funcSpec, "pages")).filter((f) => f.endsWith(".md")) : [];
  if (!pages.length) miss.push("FuncSpec/pages/ 下没有任何页面说明");
  for (const f of pages) miss.push(...headingProblems(path.join(ws.funcSpec, "pages", f), `FuncSpec/pages/${f}`, SPEC_HEADINGS.page));
  for (const v of listVersions(ws.devSpec)) miss.push(...headingProblems(path.join(ws.devSpec, `${v}.md`), `DevSpec/${v}.md`, SPEC_HEADINGS.version));
  const pageText = pages.map((f) => fs.readFileSync(path.join(ws.funcSpec, "pages", f), "utf8") + "\n" + f).join("\n");
  const manifests = readJson<ManifestInfo[]>(path.join(ws.inventory, "manifest.json"), []);
  for (const m of manifests) {
    for (const c of m.components) {
      if (c.kind !== "activity") continue;
      const short = c.name.split(".").pop() ?? c.name;
      if (short && !pageText.includes(short)) miss.push(`页面说明未提到 Activity ${short}`);
    }
  }
  if (!listVersions(ws.devSpec).length) miss.push("DevSpec/ 下没有版本文件（V1.md、V2.md……有几个版本写几个）");
  return miss;
}

/** One session writes FuncSpec + DevSpec. Unread source files are sent back; no other agent sees the code. */
export async function runSpecPhase(ctx: RunContext): Promise<void> {
  const { ws, cfg } = ctx;
  const files = writeReadList(ctx);
  const project = readJson<ProjectInfo>(path.join(ws.inventory, "project.json"));
  const groups = readJson<ResourceGroup[]>(path.join(ws.inventory, "resource-groups.json"), []);
  let { versionLocMin: locMin, versionLocMax: locMax } = cfg.plan;
  if (project.totalLoc < 30000) locMin = Math.min(locMin, 1500);
  const trackFile = path.join(ws.state, "read-log.jsonl");
  fs.rmSync(trackFile, { force: true });
  const rs = await createRoleSession(
    ctx,
    {
      role: "A-spec",
      sessionGroup: "A-spec",
      sessionName: "spec",
      systemPrompt: renderPrompt("a-spec", { locMin, locMax, fileCount: files.length, groupCount: groups.length }),
      modelKey: "analystDoc",
      thinking: "medium",
      compaction: { enabled: true, reserveTokens: 16384, keepRecentTokens: 30000 },
      extensions: [createReadTracker({ cwd: ws.root, androidRel: ws.dirs.android, logFile: trackFile })],
    },
    { role: "A-spec", phase: "spec", session: "A-spec/spec" },
  );
  try {
    await rs.ask(
      `请先读 FuncSpec/list.md（必读源码 ${files.length} 个，资源组 ${groups.length} 个），` +
        "再读源码和截图介绍，写出 FuncSpec 与 DevSpec。文档保持简短，用来引导后续阅读源码，不要展开实现细节。不要读图片。",
    );
    for (let i = 0; i < cfg.analyst.maxReadFollowUps; i++) {
      const gaps = unread(ws.root, ws.dirs.android, files, trackFile);
      const outputs = missingOutputs(ctx);
      if (!gaps.length && !outputs.length) break;
      log(`spec follow-up ${i + 1}: unread ${gaps.length}, missing outputs ${outputs.length}`);
      const parts = [
        gaps.length ? `READ_INCOMPLETE 这些源码还没读完，请用 read 补读后再改文档：\n${gaps.slice(0, 80).join("\n")}${gaps.length > 80 ? `\n…另有 ${gaps.length - 80} 个` : ""}` : "",
        outputs.length ? `OUTPUT_MISSING 还缺这些产出或格式不符合系统提示中的模板（按模板补齐标题，不要改标题文字）：\n${outputs.map((x) => `- ${x}`).join("\n")}` : "",
      ].filter(Boolean);
      await rs.ask(parts.join("\n\n"));
    }
    const left = unread(ws.root, ws.dirs.android, files, trackFile);
    if (left.length) writeText(path.join(ws.state, "unread.md"), `# 未读源码\n\n${left.join("\n")}\n`);
    log(`spec done, unread ${left.length}/${files.length}`);
  } finally {
    rs.dispose();
  }
}

export function listVersions(devSpecDir: string): string[] {
  if (!fs.existsSync(devSpecDir)) return [];
  return fs
    .readdirSync(devSpecDir)
    .map((f) => /^V(\d+)\.md$/i.exec(f))
    .filter((m): m is RegExpExecArray => !!m)
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map((m) => `V${m[1]}`);
}
