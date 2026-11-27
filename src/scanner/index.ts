import fs from "node:fs";
import path from "node:path";
import { META_DIR, type PhoenixConfig, type WorkspacePaths } from "../config.js";
import { globToRegExp, nowIso, sha1File, toPosix, walkFiles, writeJson, writeText } from "../util/fs.js";
import { parseGradle, parseSettingsModules, type GradleModuleInfo } from "./gradle.js";
import { parseManifest, type ManifestInfo } from "./manifest.js";
import { buildResourceGroups, classifyResource } from "./resources.js";
import type { Lang, ProjectInfo, SourceEntry } from "./types.js";

const CODE_EXT: Record<string, Lang> = {
  ".kt": "kotlin", ".kts": "gradle", ".java": "java", ".gradle": "gradle",
  ".c": "cpp", ".cc": "cpp", ".cpp": "cpp", ".h": "cpp", ".hpp": "cpp", ".aidl": "aidl",
};
/** res sub-dirs whose XML describes UI or behaviour, so the spec agent must read them. */
const CARDED_RES_DIRS = new Set(["layout", "menu", "navigation", "xml", "anim", "animator", "transition"]);
const ALWAYS_SKIP_DIRS = new Set([".git", ".gradle", ".idea", "build", ".cxx", ".externalNativeBuild", "node_modules"]);

export interface ScanResult {
  project: ProjectInfo;
  sources: SourceEntry[];
  resourceGroups: number;
}

function countLoc(text: string): number {
  let n = 0;
  for (const line of text.split(/\r?\n/)) if (line.trim()) n++;
  return n;
}

function moduleOf(rel: string, modules: string[]): string {
  let best = "";
  for (const m of modules) if ((rel === m || rel.startsWith(m + "/")) && m.length > best.length) best = m;
  return best || "(root)";
}

function packageKey(rel: string): string {
  const m = rel.match(/\/(?:java|kotlin)\/(.+)\/[^/]+$/);
  if (m) return m[1].replace(/\//g, ".");
  return path.posix.dirname(rel);
}

export function scanAndroid(cfg: PhoenixConfig, ws: WorkspacePaths): ScanResult {
  const root = ws.android;
  const excludes = cfg.scan.exclude.map(globToRegExp);
  // directories are tested as "dir/" so "**/build/**" matches them; files are tested as-is
  const isExcluded = (rel: string) => excludes.some((re) => re.test(rel));
  const all = walkFiles(root, (rel, name) => ALWAYS_SKIP_DIRS.has(name) || isExcluded(rel + "/"))
    .map((abs) => toPosix(path.relative(root, abs)))
    .filter((rel) => !isExcluded(rel));

  const modules = parseSettingsModules(firstExisting(root, ["settings.gradle", "settings.gradle.kts"]) ?? "");
  const sources: SourceEntry[] = [];
  const resourceFiles: string[] = [];
  const gradleInfos: GradleModuleInfo[] = [];
  const manifests: ManifestInfo[] = [];
  const codeTexts: { path: string; text: string }[] = [];

  for (const rel of all) {
    const abs = path.join(root, rel);
    const ext = path.extname(rel).toLowerCase();
    const base = path.posix.basename(rel);
    const resLoc = classifyResource(rel);
    if (resLoc) resourceFiles.push(rel);

    let category: SourceEntry["category"] | undefined;
    let lang: Lang = "other";
    if (base === "AndroidManifest.xml") {
      category = "manifest";
      lang = "xml";
      manifests.push(parseManifest(abs, rel));
    } else if (CODE_EXT[ext] && !resLoc) {
      lang = CODE_EXT[ext];
      category = lang === "gradle" ? "build" : "code";
      if (lang === "gradle" && /build\.gradle(\.kts)?$/.test(base)) gradleInfos.push(parseGradle(abs, rel));
    } else if (base === "proguard-rules.pro" || base === "gradle.properties" || base === "libs.versions.toml") {
      category = "build";
    } else if (resLoc?.kind === "res" && ext === ".xml" && resLoc.resType && CARDED_RES_DIRS.has(resLoc.resType)) {
      lang = "xml";
      category = resLoc.resType === "layout" || resLoc.resType === "menu" ? "layout" : resLoc.resType === "navigation" ? "nav" : "xml-config";
    }
    if (!category) continue;
    const text = fs.readFileSync(abs, "utf8");
    const bytes = Buffer.byteLength(text);
    if (category === "code") codeTexts.push({ path: rel, text });
    sources.push({
      path: rel,
      module: moduleOf(rel, modules),
      pkg: packageKey(rel),
      lang,
      category,
      loc: countLoc(text),
      bytes,
      tokensEst: Math.ceil(bytes / 3.2),
      sha1: sha1File(abs),
    });
  }

  const { groups, entries } = buildResourceGroups({ androidRoot: root, files: resourceFiles, codeTexts });

  const app = gradleInfos.find((g) => g.applicationId) ?? gradleInfos.find((g) => g.namespace);
  const langLoc: Record<string, number> = {};
  for (const s of sources) langLoc[s.lang] = (langLoc[s.lang] ?? 0) + s.loc;
  const project: ProjectInfo = {
    name: cfg.project,
    androidRoot: ws.dirs.android,
    modules: modules.length ? modules : ["(root)"],
    applicationId: app?.applicationId,
    namespace: app?.namespace,
    minSdk: app?.minSdk,
    targetSdk: app?.targetSdk,
    compose: gradleInfos.some((g) => g.compose),
    langLoc,
    totalLoc: sources.filter((s) => s.category === "code").reduce((a, s) => a + s.loc, 0),
    totalSourceFiles: sources.length,
    totalResources: resourceFiles.length,
    scannedAt: nowIso(),
  };

  // ---- write inventory/ ----
  const inv = ws.inventory;
  writeJson(path.join(inv, "project.json"), project);
  writeLines(path.join(inv, "sources.jsonl"), sources.filter((s) => s.category !== "layout" && s.category !== "nav"));
  writeLines(path.join(inv, "layouts.jsonl"), sources.filter((s) => s.category === "layout" || s.category === "nav"));
  writeJson(path.join(inv, "manifest.json"), manifests);
  writeJson(path.join(inv, "dependencies.json"), gradleInfos);
  writeLines(path.join(inv, "resources.jsonl"), entries);
  writeJson(path.join(inv, "resource-groups.json"), groups);
  writeText(path.join(inv, "summary.md"), renderSummary(project, groups.length, sources.length));
  return { project, sources, resourceGroups: groups.length };
}

function writeLines(file: string, rows: unknown[]): void {
  writeText(file, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
}

function firstExisting(root: string, names: string[]): string | undefined {
  for (const n of names) {
    const p = path.join(root, n);
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function renderSummary(p: ProjectInfo, groups: number, files: number): string {
  return [
    `# Inventory summary: ${p.name}`,
    "",
    `- applicationId: ${p.applicationId ?? "?"}  minSdk ${p.minSdk ?? "?"} / targetSdk ${p.targetSdk ?? "?"}`,
    `- modules: ${p.modules.join(", ")}`,
    `- UI toolkit: ${p.compose ? "Jetpack Compose (+ possibly Views)" : "Android Views"}`,
    `- code LOC: ${p.totalLoc}  (${Object.entries(p.langLoc).map(([k, v]) => `${k} ${v}`).join(", ")})`,
    `- source files the spec agent must read: ${files}`,
    `- resource files: ${p.totalResources} in ${groups} groups (${META_DIR}/inventory/resource-groups.json)`,
    "",
  ].join("\n");
}
