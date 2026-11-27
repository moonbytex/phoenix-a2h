import fs from "node:fs";
import path from "node:path";

export interface PhoenixConfig {
  /** Workspace name; the workspace directory is `<workspaceRoot>/<project>`. */
  project: string;
  workspaceRoot: string;
  /** Directory names inside the workspace directory (absolute paths are linked into the workspace). */
  input: { androidDir: string; screenshotsDir?: string };
  harmony: { projectDir: string; appName: string; bundleName: string; apiLevel: number; stateMgmt: "V2" };
  device: { emulatorName: string; serial?: string };
  models: {
    analystDoc: string;
    vision: string;
    migrator: string;
    testPlanner: string;
    testRunner: string;
  };
  scan: { exclude: string[] };
  analyst: {
    mapConcurrency: number;
    maxReadFollowUps: number;
  };
  plan: { versionLocMin: number; versionLocMax: number };
  migrator: {
    sessionStrategy: "fresh-with-handoff";
    maxFixRounds: number;
    maxCheckFollowUps: number;
    compaction: { enabled: boolean; reserveTokens: number; keepRecentTokens: number };
  };
  tester: {
    maxStepsPerCase: number;
    runnerTimeoutSec: number;
    regressionSetSize: number;
    gate: { p0: number; p1: number };
  };
  humanInLoop: false;
}

/** Hidden dir for scan output, pipeline state, ledgers, sessions and the scripts link. */
export const META_DIR = ".phoenix";

/** Workspace-relative (posix) names of the three project directories; injected into prompts & scripts. */
export interface WorkspaceDirs {
  android: string; // e.g. Landing_Android
  screenshots?: string; // e.g. Android_images
  harmony: string; // e.g. Landing_HarmonyOS
  meta: string;
}

/**
 * Resolved absolute paths of one migration workspace, e.g. workspace/Landing/.
 * All agent sessions use `ws.root` as cwd; the Android project, screenshots and the HarmonyOS project
 * live directly inside it. Visible outputs are FuncSpec / DevSpec / TestSpec / TestReport;
 * everything else (scan, progress, conversation history) is under `.phoenix/`.
 */
export interface WorkspacePaths {
  repoRoot: string;
  root: string;
  dirs: WorkspaceDirs;
  android: string;
  screenshots?: string;
  harmony: string;
  meta: string;
  funcSpec: string;
  devSpec: string;
  testSpec: string;
  testReport: string;
  testImages: string;
  inventory: string;
  state: string;
  handoff: string;
  uiMap: string;
  sessions: string;
  scripts: string;
  skills: string;
}

export function loadConfig(configPath: string): PhoenixConfig {
  const raw = fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw) as PhoenixConfig;
}

const posix = (p: string) => p.split(path.sep).join("/");

/** A dir given in config → name inside the workspace. Paths outside the workspace are linked in by basename. */
function dirInWorkspace(root: string, given: string): { name: string; target?: string } {
  const abs = path.resolve(root, given);
  const rel = path.relative(root, abs);
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return { name: posix(rel) };
  return { name: path.basename(abs), target: abs };
}

export function resolveWorkspace(cfg: PhoenixConfig, repoRoot: string): WorkspacePaths {
  const root = path.resolve(repoRoot, cfg.workspaceRoot, cfg.project);
  const j = (...p: string[]) => path.join(root, ...p);
  const android = dirInWorkspace(root, cfg.input.androidDir);
  const shots = cfg.input.screenshotsDir ? dirInWorkspace(root, cfg.input.screenshotsDir) : undefined;
  const harmony = dirInWorkspace(root, cfg.harmony.projectDir || `${cfg.project}_HarmonyOS`);
  const ws: WorkspacePaths = {
    repoRoot,
    root,
    dirs: { android: android.name, screenshots: shots?.name, harmony: harmony.name, meta: META_DIR },
    android: j(android.name),
    screenshots: shots ? j(shots.name) : undefined,
    harmony: j(harmony.name),
    meta: j(META_DIR),
    funcSpec: j("FuncSpec"),
    devSpec: j("DevSpec"),
    testSpec: j("TestSpec"),
    testReport: j("TestReport"),
    testImages: j("TestImages"),
    inventory: j(META_DIR, "inventory"),
    state: j(META_DIR, "state"),
    handoff: j(META_DIR, "handoff"),
    uiMap: j(META_DIR, "ui-map"),
    sessions: j(META_DIR, "sessions"),
    scripts: path.join(repoRoot, "scripts"),
    skills: path.join(repoRoot, "skills"),
  };
  // remember external targets for initWorkspace
  externalLinks.set(ws, [
    [android.target, ws.android],
    [shots?.target, ws.screenshots],
    [harmony.target, ws.harmony],
  ]);
  return ws;
}

const externalLinks = new WeakMap<WorkspacePaths, [string | undefined, string | undefined][]>();

/** Create the workspace skeleton and write state/layout.json (read by scripts/lib.js). */
export function initWorkspace(ws: WorkspacePaths): void {
  for (const d of [
    path.join(ws.funcSpec, "pages"),
    path.join(ws.funcSpec, "pages_images"),
    ws.devSpec,
    ws.testSpec,
    ws.testReport,
    ws.testImages,
    ws.inventory,
    ws.state,
    ws.handoff,
    path.join(ws.uiMap, "pages"),
    ws.sessions,
  ]) {
    fs.mkdirSync(d, { recursive: true });
  }
  for (const [target, link] of externalLinks.get(ws) ?? []) {
    if (target && link && fs.existsSync(target)) linkDir(target, link);
  }
  // agents call `node .phoenix/scripts/xxx.js` from the workspace root
  linkDir(ws.scripts, path.join(ws.meta, "scripts"));
  const staleScripts = path.join(ws.root, "scripts");
  try {
    if (fs.lstatSync(staleScripts).isSymbolicLink()) fs.unlinkSync(staleScripts);
  } catch {
    /* no old top-level scripts link */
  }
  fs.writeFileSync(path.join(ws.state, "layout.json"), JSON.stringify(ws.dirs, null, 2) + "\n");
}

function linkDir(target: string, linkPath: string): void {
  if (fs.existsSync(linkPath)) return;
  // "junction" needs no admin rights on Windows; ignored on POSIX
  fs.symlinkSync(target, linkPath, process.platform === "win32" ? "junction" : "dir");
}
