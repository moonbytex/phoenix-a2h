#!/usr/bin/env node
import path from "node:path";
import { openEnv, runPipeline, runScan } from "./orchestrator/pipeline.js";
import type { PhaseName } from "./orchestrator/state-store.js";
import { cleanFrom, PHASE_ORDER } from "./orchestrator/clean.js";
import { runNodeScript } from "./util/exec.js";

const HELP = `phoenix – Android → HarmonyOS NEXT multi-agent migration

Usage: phoenix <command> [--config phoenix.config.json] [options]

Commands:
  scan                    Scan the Android project into workspace/<project>/.phoenix/inventory
  run [--until <phase>]   Run the pipeline (resumes from .phoenix/state/pipeline.json)
      [--version V1]      Only run one version
  resume                  Same as run
  reset <phase>           Mark a phase (and everything after it) as not done, then use 'run'
  clean [phase]           Delete outputs, sessions and usage of <phase> and later phases, then reset them
      [--dry-run]         (default phase: shots). Only list what would be removed
                          scan     → .phoenix/inventory + everything below
                          shots    → FuncSpec/pages_images, sessions/A-shot
                          spec     → other FuncSpec files, DevSpec, sessions/A-spec, read-log
                          versions → HarmonyOS project, TestSpec/Report/Images, ledgers, handoff, ui-map,
                                     sessions/B, C-planner, C-runner
                          Android project, screenshots and the Android baseline are never touched.
  status                  Print pipeline state
  usage                   Write .phoenix/state/usage.md
  guard                   Verify the Android tree is unmodified (auto-restore)

Phases: scan, shots, spec, versions`;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const cmd = process.argv[2];
  if (!cmd || cmd === "help" || cmd === "--help") return console.log(HELP);
  const env = openEnv(arg("config") ?? path.resolve("phoenix.config.json"));
  switch (cmd) {
    case "scan":
      runScan(env);
      break;
    case "run":
    case "resume":
      await runPipeline(env, { until: arg("until") as PhaseName | undefined, onlyVersion: arg("version") });
      console.log(runNodeScript(env.ws.root, "usage-report.js").stdout.trim());
      break;
    case "reset": {
      const from = PHASE_ORDER.indexOf(process.argv[3] as PhaseName);
      if (from < 0) throw new Error(`unknown phase ${process.argv[3]}`);
      for (const p of PHASE_ORDER.slice(from)) delete env.store.state.phases[p];
      env.store.state.versions = [];
      env.store.save();
      console.log(`reset from ${PHASE_ORDER[from]}`);
      break;
    }
    case "clean": {
      const from = (process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : "shots") as PhaseName;
      const dry = process.argv.includes("--dry-run");
      const removed = cleanFrom(env.ws, env.store, from, dry);
      console.log(`${dry ? "would remove" : "removed"} (from ${from}):`);
      for (const r of removed) console.log(`  ${r}`);
      if (!removed.length) console.log("  (nothing)");
      if (!dry) {
        runNodeScript(env.ws.root, "usage-report.js");
        console.log(`phases from ${from} reset; next: npx tsx src/cli.ts run`);
      }
      break;
    }
    case "status": {
      const s = env.store.state;
      console.log(`project ${s.project} (updated ${s.updatedAt})`);
      for (const [p, v] of Object.entries(s.phases)) console.log(`  ${p.padEnd(9)} ${v?.status} ${v?.at}`);
      for (const v of s.versions) console.log(`  ${v.version.padEnd(4)} ${v.status.padEnd(17)} rounds=${v.fixRounds} ${v.summary ?? ""}`);
      break;
    }
    case "usage":
      console.log(runNodeScript(env.ws.root, "usage-report.js").stdout.trim());
      break;
    case "guard": {
      const g = env.guard.exists() ? env.guard.verify(true) : undefined;
      console.log(g ? JSON.stringify(g, null, 2) : "no baseline yet – run scan first");
      break;
    }
    default:
      console.log(HELP);
      process.exitCode = 2;
  }
}

// make silent exits visible (unhandled rejections in SDK callbacks, Ctrl+C, external kill)
process.on("unhandledRejection", (e) => {
  console.error("[phoenix] unhandledRejection:", e instanceof Error ? e.stack : e);
  process.exitCode = 1;
});
process.on("uncaughtException", (e) => {
  console.error("[phoenix] uncaughtException:", e.stack ?? e);
  process.exit(1);
});
process.on("SIGINT", () => {
  console.error("[phoenix] interrupted (Ctrl+C); state is kept, rerun to resume");
  process.exit(130);
});
process.on("exit", (code) => {
  if (code !== 0) console.error(`[phoenix] exit code ${code}`);
});

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exit(1);
});
