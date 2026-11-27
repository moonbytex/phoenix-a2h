import fs from "node:fs";
import path from "node:path";
import { initWorkspace, loadConfig, resolveWorkspace, type PhoenixConfig, type WorkspacePaths } from "../config.js";
import { getModelRuntime, type RunContext } from "../agents/factory.js";
import { setPromptDefaults } from "../agents/prompts.js";
import { listVersions, runShotsPhase, runSpecPhase } from "../agents/analyst.js";
import { resolveSerial } from "../agents/tester.js";
import { scanAndroid } from "../scanner/index.js";
import { AndroidGuard } from "./android-guard.js";
import { StateStore, type PhaseName } from "./state-store.js";
import { UsageRecorder } from "./usage.js";
import { runVersion } from "./version-loop.js";

export interface Env {
  cfg: PhoenixConfig;
  ws: WorkspacePaths;
  store: StateStore;
  guard: AndroidGuard;
}

export function openEnv(configPath: string): Env {
  const abs = path.resolve(configPath);
  const cfg = loadConfig(abs);
  const ws = resolveWorkspace(cfg, path.dirname(abs));
  initWorkspace(ws);
  if (!fs.existsSync(ws.android)) throw new Error(`Android project not found: ${ws.android}`);
  setPromptDefaults({ androidDir: ws.dirs.android, shotsDir: ws.dirs.screenshots ?? "(无截图)", harmonyDir: ws.dirs.harmony, metaDir: ws.dirs.meta });
  const store = new StateStore(ws.state, cfg.project);
  const guard = new AndroidGuard(ws.android, path.join(ws.state, "android-baseline.json"), path.join(ws.state, "android-backup"));
  return { cfg, ws, store, guard };
}

export async function makeContext(env: Env): Promise<RunContext> {
  return { cfg: env.cfg, ws: env.ws, usage: new UsageRecorder(path.join(env.ws.state, "usage.jsonl")), modelRuntime: await getModelRuntime() };
}

export function runScan(env: Env): void {
  const r = scanAndroid(env.cfg, env.ws);
  console.log(`[scan] ${r.project.totalSourceFiles} files, ${r.project.totalLoc} LOC, ${r.resourceGroups} resource groups`);
  if (!env.guard.exists()) env.guard.createBaseline();
  env.store.markPhase("scan", "done");
}

async function phase(env: Env, name: PhaseName, fn: () => Promise<void> | void): Promise<void> {
  if (env.store.phaseDone(name)) return console.log(`[pipeline] ${name}: already done, skipped`);
  console.log(`[pipeline] ===== ${name} =====`);
  env.store.markPhase(name, "running");
  await fn();
  const g = env.guard.verify(true);
  if (!g.ok) console.warn(`[guard] android tree modified during ${name}; restored=${g.restored}`, g);
  env.store.markPhase(name, "done");
}

/** End-to-end scan → shots → spec → versions. Idempotent: done phases, described screenshots and finished versions are skipped on resume. */
export async function runPipeline(env: Env, opts: { until?: PhaseName; onlyVersion?: string } = {}): Promise<void> {
  const ctx = await makeContext(env);
  const stopAfter = (p: PhaseName) => opts.until === p;

  await phase(env, "scan", () => runScan(env));
  if (stopAfter("scan")) return;
  await phase(env, "shots", () => runShotsPhase(ctx));
  if (stopAfter("shots")) return;
  await phase(env, "spec", () => runSpecPhase(ctx));
  if (stopAfter("spec")) return;

  const versions = listVersions(env.ws.devSpec);
  const serial = resolveSerial(ctx);
  console.log(`[pipeline] versions: ${versions.join(", ")} on device ${serial}`);
  env.store.markPhase("versions", "running");
  for (const [i, v] of versions.entries()) {
    const want = opts.onlyVersion?.replace(/^v(\d+)$/i, "V$1").toLowerCase();
    if (want && v.toLowerCase() !== want) continue;
    await runVersion(ctx, env.store, env.guard, v, versions[i - 1], serial);
  }
  if (!opts.onlyVersion) env.store.markPhase("versions", "done");
}
