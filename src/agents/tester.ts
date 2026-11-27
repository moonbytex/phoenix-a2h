import fs from "node:fs";
import path from "node:path";
import { createRoleSession, type RunContext } from "./factory.js";
import { renderPrompt } from "./prompts.js";
import { createRunRunnerTool } from "../tools/run-runner.js";
import { run } from "../util/exec.js";

const log = (...a: unknown[]) => console.log("[C]", ...a);

export interface RoundSummary {
  version: string;
  round: number;
  total: number;
  pass: number;
  fail: number;
  blocked: number;
  p0?: { total: number; pass: number };
  p1?: { total: number; pass: number };
  failed?: string[];
  blockedIds?: string[];
}

/** Resolve the device serial: config → first `hdc list targets` entry. */
export function resolveSerial(ctx: RunContext): string {
  if (ctx.cfg.device.serial) return ctx.cfg.device.serial;
  const r = run("hdc", ["list", "targets"], ctx.ws.root, 20_000);
  const first = r.stdout.split(/\r?\n/).map((s) => s.trim()).find((s) => s && !/Empty/i.test(s));
  if (!first) throw new Error("No HarmonyOS device/emulator found (hdc list targets is empty). Start the emulator first.");
  return first;
}

/** One fresh C-Planner session per test round; Runner sub-sessions are spawned via run_runner. */
export async function runTestRound(ctx: RunContext, version: string, round: number, serial: string): Promise<RoundSummary | undefined> {
  const { cfg, ws } = ctx;
  const bundle = cfg.harmony.bundleName;
  const tool = createRunRunnerTool(ctx, { version, round: () => round, build: () => `${version}-r${round}`, serial, bundle });
  const rs = await createRoleSession(
    ctx,
    {
      role: "C-planner",
      sessionGroup: "C-planner",
      sessionName: `${version}-r${round}`,
      systemPrompt: renderPrompt("c-planner", { version, serial, bundle, regressionSize: cfg.tester.regressionSetSize, maxSteps: cfg.tester.maxStepsPerCase }),
      modelKey: "testPlanner",
      thinking: "medium",
      compaction: { enabled: true, reserveTokens: 16384, keepRecentTokens: 30000 },
      customTools: [tool as never],
    },
    { role: "C-planner", version, phase: `test-r${round}`, session: `C-planner/${version}-r${round}` },
  );
  const reportFile = path.join(ws.testReport, `${version}.md`);
  try {
    const msg =
      round === 1
        ? `TEST_TASK ${version} 第 1 轮。\n先读 DevSpec/${version}.md、FuncSpec/ 和 .phoenix/ui-map/，把用例写进 TestSpec/${version}.md，` +
          `然后安装最新 hap、初始化 .phoenix/state/app-${version}.md 并逐个派发用例。最后写 TestReport/${version}.md（开头一个汇总 json），回复 TEST_DONE。`
        : `TEST_TASK ${version} 第 ${round} 轮（修复后复测）。\n上一轮报告就是 TestReport/${version}.md（开发已在“【B 填写】”处补写）。\n` +
          `先复核争议，再重新安装最新 hap，只重测上一轮 FAIL/BLOCKED 用例 + 回归集。更新 TestReport/${version}.md 开头的汇总 json，并追加第 ${round} 轮，回复 TEST_DONE。`;
    await rs.ask(msg);
    if (!parseReport(reportFile)) {
      log(`${version} r${round}: report summary missing, asking again`);
      await rs.ask(`TestReport/${version}.md 缺少汇总 json。请按系统提示词在文件开头写入 \`\`\`json 代码块，然后回复 TEST_DONE。`);
    }
  } finally {
    rs.dispose();
  }
  return parseReport(reportFile);
}

function parseReport(file: string): RoundSummary | undefined {
  if (!fs.existsSync(file)) return undefined;
  const blocks = [...fs.readFileSync(file, "utf8").matchAll(/```json\s*([\s\S]*?)```/g)].map((m) => m[1]);
  for (const raw of blocks.reverse()) {
    try {
      const j = JSON.parse(raw) as RoundSummary;
      if (typeof j.total === "number") return j;
    } catch {
      /* next block */
    }
  }
  return undefined;
}

/** Gate (docs/plan/03): all P0 pass and P1 pass-rate ≥ threshold. */
export function gatePassed(ctx: RunContext, s: RoundSummary): boolean {
  const { p0, p1 } = ctx.cfg.tester.gate;
  const rate = (x?: { total: number; pass: number }) => (x && x.total ? x.pass / x.total : 1);
  if (!s.p0 && !s.p1) return s.fail === 0 && s.blocked === 0;
  return rate(s.p0) >= p0 && rate(s.p1) >= p1;
}
