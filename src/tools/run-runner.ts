import fs from "node:fs";
import path from "node:path";
import { Type } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
import { createRoleSession, type RunContext } from "../agents/factory.js";
import { renderPrompt } from "../agents/prompts.js";
import { readText } from "../util/fs.js";

export interface RunnerCaseResult {
  caseId: string;
  verdict: "PASS" | "FAIL" | "BLOCKED";
  failedStep?: number;
  reason: string;
  evidence: string[];
  uiDiffs?: string[];
}

export interface RunnerOutput {
  results: RunnerCaseResult[];
  endState: string;
  sessionDir: string;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
}

export interface RunnerToolOptions {
  version: string;
  round: () => number; // current test round, owned by orchestrator
  build: () => string; // build id, e.g. V3-r2
  serial: string;
  bundle: string;
}

/** Extract `## TC-xxx` sections from TestSpec/V1.md (and older versions, for regression). */
export function extractCases(testSpecDir: string, caseIds: string[]): { found: string; missing: string[] } {
  const files = fs.existsSync(testSpecDir)
    ? fs.readdirSync(testSpecDir).filter((f) => f.endsWith(".md")).map((f) => path.join(testSpecDir, f))
    : [];
  const sections = new Map<string, string>();
  for (const f of files) {
    const text = readText(f);
    for (const part of text.split(/^(?=## )/m)) {
      const id = part.match(/^## (TC-[\w-]+)/)?.[1];
      if (id) sections.set(id, part.trim());
    }
  }
  const missing = caseIds.filter((id) => !sections.has(id));
  return { found: caseIds.filter((id) => sections.has(id)).map((id) => sections.get(id)!).join("\n\n"), missing };
}

/** Collect ui-map pages referenced by the case text (pageIds like P03-01). */
function relatedUiMaps(uiMapDir: string, text: string): string {
  const ids = [...new Set(text.match(/\bP\d{2}-\d{2}\b/g) ?? [])];
  const parts: string[] = [];
  for (const id of ids) {
    const f = path.join(uiMapDir, "pages", `${id}.json`);
    if (fs.existsSync(f)) parts.push(`### .phoenix/ui-map/pages/${id}.json\n\`\`\`json\n${readText(f).trim()}\n\`\`\``);
  }
  const nav = path.join(uiMapDir, "nav.md");
  if (fs.existsSync(nav)) parts.push(`### .phoenix/ui-map/nav.md\n${readText(nav).trim()}`);
  return parts.join("\n\n") || "（暂无相关 UI 地图，首次访问的页面请自行获取布局并创建地图文件）";
}

function parseRunnerReply(text: string): { results: RunnerCaseResult[]; endState: string } | undefined {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const candidates = blocks.length ? blocks.reverse() : [text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)];
  for (const c of candidates) {
    try {
      const j = JSON.parse(c) as { results?: RunnerCaseResult[]; endState?: string };
      if (Array.isArray(j.results)) return { results: j.results, endState: String(j.endState ?? "") };
    } catch {
      /* try next */
    }
  }
  return undefined;
}

/** The only custom tool of the system (docs/plan/05): C-Planner dispatches C-Runner sub-sessions in-process. */
export function createRunRunnerTool(ctx: RunContext, opts: RunnerToolOptions) {
  let seq = 0;
  return defineTool({
    name: "run_runner",
    label: "Run test runner",
    description:
      "在模拟器上执行 1–3 个测试用例：创建一个新的 C-Runner 子会话（只操作模拟器），返回每个用例的判定结果与执行结束时的 App 状态。" +
      "用例必须已写入 TestSpec/<version>.md（每个用例一个 `## TC-...` 标题）。currentState 传入 .phoenix/state/app-<version>.md 的当前内容。",
    promptSnippet: "run_runner(caseIds, currentState, instructions?) – 派发用例给 Runner 子会话并取回结构化结果",
    parameters: Type.Object({
      caseIds: Type.Array(Type.String(), { minItems: 1, maxItems: 3, description: "用例 ID，如 TC-V3-007" }),
      currentState: Type.String({ description: "当前 App 状态（.phoenix/state/app-<version>.md 的内容）" }),
      instructions: Type.Optional(Type.String({ description: "额外指令，如先回到首页、关闭引导遮罩" })),
    }),
    executionMode: "sequential",
    async execute(_id, params, signal) {
      const { found, missing } = extractCases(ctx.ws.testSpec, params.caseIds);
      if (!found) {
        return { content: [{ type: "text", text: `ERROR: 在 TestSpec/*.md 中找不到用例 ${missing.join(", ")}` }], details: {} };
      }
      seq++;
      const round = opts.round();
      const name = `${opts.version}-r${round}-${String(seq).padStart(3, "0")}-${params.caseIds.join("+")}`;
      const evidenceDir = `TestImages/${opts.version}`;
      fs.mkdirSync(path.join(ctx.ws.root, evidenceDir), { recursive: true });
      const systemPrompt = renderPrompt("c-runner", {
        serial: opts.serial,
        bundle: opts.bundle,
        build: opts.build(),
        evidenceDir,
        maxSteps: ctx.cfg.tester.maxStepsPerCase,
      });
      const rs = await createRoleSession(
        ctx,
        {
          role: "C-runner",
          sessionGroup: "C-runner",
          sessionName: name,
          systemPrompt,
          modelKey: "testRunner",
          thinking: "low",
          compaction: { enabled: true, reserveTokens: 16384, keepRecentTokens: 20000 },
        },
        { role: "C-runner", version: opts.version, phase: `runner-r${round}`, session: `C-runner/${name}` },
      );
      const msg = [
        `# 待执行用例`,
        found,
        missing.length ? `\n（以下用例未找到，忽略：${missing.join(", ")}）` : "",
        `\n# 当前 App 状态\n${params.currentState}`,
        params.instructions ? `\n# 额外指令\n${params.instructions}` : "",
        `\n# 相关 UI 地图\n${relatedUiMaps(ctx.ws.uiMap, found)}`,
        `\n截图证据保存到 ${evidenceDir}/<caseId>-s<step>.jpeg。全部执行完后按系统提示词中的格式输出结果 JSON。`,
      ].join("\n");

      const timeoutMs = ctx.cfg.tester.runnerTimeoutSec * 1000;
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        void rs.session.abort();
      }, timeoutMs);
      const onAbort = () => void rs.session.abort();
      signal?.addEventListener("abort", onAbort);
      let reply = "";
      try {
        reply = await rs.ask(msg);
        let parsed = parseRunnerReply(reply);
        if (!parsed && !timedOut) {
          reply = await rs.ask("你的回复中没有合法的结果 JSON。请只输出系统提示词规定格式的 ```json 代码块。");
          parsed = parseRunnerReply(reply);
        }
        const stats = rs.session.getSessionStats();
        const out: RunnerOutput = {
          results:
            parsed?.results ??
            params.caseIds.map((caseId) => ({
              caseId,
              verdict: "BLOCKED" as const,
              reason: timedOut ? `Runner 超时（${ctx.cfg.tester.runnerTimeoutSec}s）` : "Runner 未返回合法结果",
              evidence: [],
            })),
          endState: parsed?.endState || (timedOut ? "未知（Runner 超时），建议重启 App 后重建状态" : "未知"),
          sessionDir: path.relative(ctx.ws.root, path.join(ctx.ws.sessions, "C-runner", name)).replace(/\\/g, "/"),
          tokens: {
            input: stats.tokens.input,
            output: stats.tokens.output,
            cacheRead: stats.tokens.cacheRead,
            cacheWrite: stats.tokens.cacheWrite,
          },
        };
        return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }], details: out };
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        rs.dispose();
      }
    },
  });
}
