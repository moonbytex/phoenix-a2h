import fs from "node:fs";
import path from "node:path";
import type { WorkspacePaths } from "../config.js";
import type { PhaseName, StateStore } from "./state-store.js";
import { readJsonl } from "../util/fs.js";

export const PHASE_ORDER: PhaseName[] = ["scan", "shots", "spec", "versions"];

/** What each phase leaves behind (workspace-relative paths are resolved against ws.root). */
function phaseOutputs(ws: WorkspacePaths, p: PhaseName): { paths: string[]; roles: string[] } {
  const st = (f: string) => path.join(ws.state, f);
  const ses = (g: string) => path.join(ws.sessions, g);
  switch (p) {
    case "scan":
      return { paths: [ws.inventory, st("activity.log")], roles: [] };
    case "shots":
      return { paths: [path.join(ws.funcSpec, "pages_images"), ses("A-shot")], roles: ["A-shot"] };
    case "spec": {
      const func = fs.existsSync(ws.funcSpec) ? fs.readdirSync(ws.funcSpec).filter((f) => f !== "pages_images") : [];
      return {
        paths: [...func.map((f) => path.join(ws.funcSpec, f)), ws.devSpec, ses("A-spec"), st("read-log.jsonl"), st("unread.md")],
        roles: ["A-spec"],
      };
    }
    case "versions": {
      const appStates = fs.existsSync(ws.state) ? fs.readdirSync(ws.state).filter((f) => /^app-V\d+\.md$/i.test(f)) : [];
      return {
        paths: [
          ws.harmony,
          ws.testSpec,
          ws.testReport,
          ws.testImages,
          ws.handoff,
          ws.uiMap,
          ses("B"),
          ses("C-planner"),
          ses("C-runner"),
          ...["migration-ledger.jsonl", "resource-ledger.jsonl", "decisions.md", "known-issues.md", "runtime-config.json", ...appStates].map(st),
        ],
        roles: ["B", "C-planner", "C-runner"],
      };
    }
    default:
      return { paths: [], roles: [] };
  }
}

function remove(p: string): void {
  const st = fs.lstatSync(p);
  // a linked-in external dir (e.g. the HarmonyOS project outside the workspace): drop the link only
  if (st.isSymbolicLink()) return fs.unlinkSync(p);
  fs.rmSync(p, { recursive: true, force: true });
}

/** Drop usage rows of the cleaned roles so usage.md only reflects what is still on disk. */
function pruneUsage(file: string, roles: Set<string>): number {
  if (!fs.existsSync(file)) return 0;
  const rows = readJsonl<{ role?: string }>(file);
  const keep = rows.filter((r) => !roles.has(r.role ?? ""));
  fs.writeFileSync(file, keep.map((r) => JSON.stringify(r)).join("\n") + (keep.length ? "\n" : ""), "utf8");
  return rows.length - keep.length;
}

/**
 * Delete everything produced by `from` and later phases, and mark them not done.
 * The Android project, screenshots, scripts link and the Android guard baseline are never touched.
 */
export function cleanFrom(ws: WorkspacePaths, store: StateStore, from: PhaseName, dryRun = false): string[] {
  const idx = PHASE_ORDER.indexOf(from);
  if (idx < 0) throw new Error(`unknown phase ${from} (use one of ${PHASE_ORDER.join(", ")})`);
  const phases = PHASE_ORDER.slice(idx);
  const paths: string[] = [];
  const roles = new Set<string>();
  for (const p of phases) {
    const o = phaseOutputs(ws, p);
    paths.push(...o.paths.filter((x) => fs.existsSync(x) || isLink(x)));
    o.roles.forEach((r) => roles.add(r));
  }
  const rel = paths.map((p) => path.relative(ws.root, p).split(path.sep).join("/"));
  if (dryRun) return rel;

  paths.forEach(remove);
  const pruned = pruneUsage(path.join(ws.state, "usage.jsonl"), roles) + pruneUsage(path.join(ws.state, "usage-sessions.jsonl"), roles);
  if (pruned) rel.push(`(usage: ${pruned} 行)`);
  if (idx === 0) {
    store.state.phases = {};
    store.state.versions = [];
  } else {
    for (const p of phases) delete store.state.phases[p];
    store.state.versions = [];
  }
  delete store.state.phases.done;
  store.save();
  store.event("clean", { from, removed: rel });
  return rel;
}

function isLink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}
