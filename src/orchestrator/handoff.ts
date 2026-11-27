import fs from "node:fs";
import path from "node:path";
import type { WorkspacePaths } from "../config.js";
import { readJson, readJsonl, toPosix, walkFiles, writeText } from "../util/fs.js";
import type { VersionState } from "./state-store.js";

/**
 * Handoff package .phoenix/handoff/<VN>.md (docs/plan/02): what the next (fresh) B session needs instead of the
 * previous conversation – project layout, public ArkTS API index, ledgers summary, decisions, known issues.
 */
export function buildHandoff(ws: WorkspacePaths, version: string, vs: VersionState): string {
  const parts: string[] = [`# 交接包 ${version}（由编排器生成）`, ""];
  parts.push(`- 状态：${vs.status}，修复轮次：${vs.fixRounds}，未解决问题：${vs.openIssues ?? 0}`);
  if (vs.lastReport) parts.push(`- 最后测试报告：${vs.lastReport}`);
  parts.push("");

  // 1. ledger summary
  const ledger = readJsonl<{ android: string; version: string; mode: string; harmony?: string[] }>(path.join(ws.state, "migration-ledger.jsonl"));
  const byVer = new Map<string, number>();
  for (const r of ledger) byVer.set(r.version, (byVer.get(r.version) ?? 0) + 1);
  parts.push("## 已迁移文件统计", ...[...byVer].map(([v, n]) => `- ${v}: ${n} 个安卓文件`), "");
  const partial = ledger.filter((r) => r.mode === "partial");
  if (partial.length) parts.push("## partial 文件（后续版本需补全）", ...partial.map((r) => `- ${r.android}（${r.version}）→ ${(r.harmony ?? []).join(", ")}`), "");

  const res = readJsonl<{ groupId: string; version: string; dstPath?: string; method?: string }>(path.join(ws.state, "resource-ledger.jsonl"));
  if (res.length) parts.push("## 已迁移资源组", ...res.map((r) => `- ${r.groupId}（${r.version}）：${r.method ?? ""} → ${r.dstPath ?? ""}`), "");

  // 2. ArkTS public API index
  parts.push("## 鸿蒙工程公共 API 索引（export 符号）", "", apiIndex(ws.harmony), "");

  // 3. routes
  const routeMap = path.join(ws.harmony, "entry", "src", "main", "resources", "base", "profile", "route_map.json");
  if (fs.existsSync(routeMap)) {
    const j = readJson<{ routerMap?: { name: string; pageSourceFile: string }[] }>(routeMap, {});
    parts.push("## 路由表", ...(j.routerMap ?? []).map((r) => `- ${r.name} → ${r.pageSourceFile}`), "");
  }

  // 4. decisions + known issues verbatim (they are B-maintained and compact by design)
  for (const [title, f] of [["工程决策（.phoenix/state/decisions.md）", "decisions.md"], ["已知问题（.phoenix/state/known-issues.md）", "known-issues.md"]] as const) {
    const abs = path.join(ws.state, f);
    if (fs.existsSync(abs)) parts.push(`## ${title}`, fs.readFileSync(abs, "utf8").trim().slice(0, 12000), "");
  }
  const text = parts.join("\n") + "\n";
  writeText(path.join(ws.handoff, `${version}.md`), text);
  return text;
}

/** Grep `export (class|function|interface|enum|const|type|struct|default)` from .ets/.ts. */
export function apiIndex(harmonyRoot: string): string {
  const src = path.join(harmonyRoot, "entry", "src", "main", "ets");
  if (!fs.existsSync(src)) return "（工程尚未创建）";
  const lines: string[] = [];
  const re = /^\s*export\s+(?:default\s+)?(?:declare\s+)?(class|function|interface|enum|const|let|type|struct|abstract class)\s+([A-Za-z_$][\w$]*)/;
  for (const abs of walkFiles(src, (_r, n) => n === "build" || n === "oh_modules")) {
    if (!/\.(ets|ts)$/.test(abs)) continue;
    const syms: string[] = [];
    let component = "";
    for (const l of fs.readFileSync(abs, "utf8").split(/\r?\n/)) {
      if (/@Entry|@ComponentV2|@Component\b/.test(l)) component = "UI";
      const m = re.exec(l);
      if (m) syms.push(`${m[1] === "struct" ? "struct" : m[1]} ${m[2]}`);
    }
    if (syms.length) lines.push(`- \`${toPosix(path.relative(harmonyRoot, abs))}\`${component ? " [UI]" : ""}: ${syms.join(", ")}`);
  }
  const out = lines.join("\n");
  return out.length > 20000 ? out.slice(0, 20000) + "\n…（已截断，用 grep -rn 'export' <鸿蒙工程>/entry/src/main/ets 查看完整列表）" : out || "（无 export）";
}
