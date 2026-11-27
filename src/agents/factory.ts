import path from "node:path";
import fs from "node:fs";
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  loadSkillsFromDir,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type ExtensionFactory,
  type Skill,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { PhoenixConfig, WorkspacePaths } from "../config.js";
import type { UsageRecorder, UsageTag } from "../orchestrator/usage.js";

/** The 8 fixed ArkTS/ArkUI skills mounted for Agent B (docs/plan/05). A and C mount none. */
export const MIGRATOR_SKILLS = [
  "hmos-arkui-develop-skill",
  "hmos-one-sdk-skill",
  "hmos-arkts-knowledge-retriever",
  "hmos-arkui-knowledge-retriever",
  "hmos-arkts-syntax-checker",
  "hmos-arkui-mvvm-pattern",
  "hmos-arkui-statemgt-migration",
  "hmos-arkui-longtake-transition",
] as const;

export type ModelKey = keyof PhoenixConfig["models"];
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface RoleSpec {
  role: string; // A-shot, A-spec, B, C-planner, C-runner
  sessionGroup: string; // sub dir under .phoenix/sessions/, e.g. "A-shot"
  sessionName: string; // file stem, e.g. "Screenshot_1" / "V1"
  systemPrompt: string; // fully rendered
  modelKey: ModelKey;
  thinking: ThinkingLevel;
  skills?: readonly string[];
  compaction: { enabled: boolean; reserveTokens?: number; keepRecentTokens?: number };
  customTools?: ToolDefinition[];
  extensions?: ExtensionFactory[];
}

export interface RunContext {
  cfg: PhoenixConfig;
  ws: WorkspacePaths;
  usage: UsageRecorder;
  modelRuntime: ModelRuntime;
}

let sharedRuntime: ModelRuntime | undefined;
export async function getModelRuntime(): Promise<ModelRuntime> {
  sharedRuntime ??= await ModelRuntime.create();
  return sharedRuntime;
}

export function loadFixedSkills(skillsRoot: string, names: readonly string[]): Skill[] {
  const out: Skill[] = [];
  for (const name of names) {
    const dir = path.join(skillsRoot, name);
    if (!fs.existsSync(path.join(dir, "SKILL.md"))) throw new Error(`Skill missing: ${dir}/SKILL.md`);
    const { skills } = loadSkillsFromDir({ dir, source: "phoenix" });
    const top = skills.find((s) => path.resolve(s.baseDir) === path.resolve(dir)) ?? skills[0];
    if (!top) throw new Error(`Skill could not be loaded: ${name}`);
    out.push(top);
  }
  return out;
}

function resolveModel(ctx: RunContext, key: ModelKey) {
  const spec = ctx.cfg.models[key];
  const idx = spec.indexOf("/");
  if (idx < 0) throw new Error(`models.${key} must be "provider/modelId", got "${spec}"`);
  const model = ctx.modelRuntime.getModel(spec.slice(0, idx), spec.slice(idx + 1));
  if (!model) throw new Error(`Model not found in Pi registry: ${spec} (configure ~/.pi/agent/models.json or auth)`);
  return model;
}

export interface RoleSession {
  session: AgentSession;
  spec: RoleSpec;
  tag: UsageTag;
  /** Send a message and wait until Pi settles; returns last assistant text. */
  ask(text: string): Promise<string>;
  dispose(): void;
}

/** createRoleSession (docs/plan/05): fixed prompt, fixed skills, read/write/edit/bash, persistent JSONL. */
export async function createRoleSession(ctx: RunContext, spec: RoleSpec, tag: UsageTag): Promise<RoleSession> {
  const agentDir = getAgentDir();
  const skills = spec.skills?.length ? loadFixedSkills(ctx.ws.skills, spec.skills) : [];
  const loader = new DefaultResourceLoader({
    cwd: ctx.ws.root,
    agentDir,
    noContextFiles: true, // no AGENTS.md from user dirs → deterministic context
    noPromptTemplates: true,
    noThemes: true,
    noExtensions: true,
    extensionFactories: spec.extensions ?? [],
    systemPromptOverride: () => spec.systemPrompt,
    appendSystemPromptOverride: () => [],
    skillsOverride: (cur) => ({ skills, diagnostics: cur.diagnostics }),
  });
  await loader.reload();

  // SDK picks the file name (<timestamp>_<id>.jsonl); one directory per logical session keeps them addressable
  const sessionDir = path.join(ctx.ws.sessions, spec.sessionGroup, spec.sessionName);
  fs.mkdirSync(sessionDir, { recursive: true });
  const { session } = await createAgentSession({
    cwd: ctx.ws.root,
    agentDir,
    modelRuntime: ctx.modelRuntime,
    model: resolveModel(ctx, spec.modelKey),
    thinkingLevel: spec.thinking,
    tools: ["read", "write", "edit", "bash", ...(spec.customTools ?? []).map((t) => t.name)],
    customTools: spec.customTools ?? [],
    resourceLoader: loader,
    sessionManager: SessionManager.create(ctx.ws.root, sessionDir),
    settingsManager: SettingsManager.inMemory({
      compaction: spec.compaction,
      retry: { enabled: true, maxRetries: 3 },
    }),
  });
  session.sessionManager.appendSessionInfo(`${spec.role}:${spec.sessionName}`);

  const who = `[${spec.role}:${spec.sessionName}]`;
  const short = (v: unknown, n = 120) => {
    const s = (typeof v === "string" ? v : JSON.stringify(v ?? "")).replace(/\s+/g, " ");
    return s.length > n ? `${s.slice(0, n - 3)}...` : s;
  };
  // Console + .phoenix/state/activity.log (one line per event, all sessions, append-only)
  const activityFile = path.join(ctx.ws.state, "activity.log");
  const out = (level: "info" | "warn" | "error", text: string) => {
    const line = `${who} ${text}`;
    (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
    const ts = new Date().toLocaleString("sv-SE").replace(" ", "T");
    fs.appendFileSync(activityFile, `${ts} ${level === "info" ? "" : `${level.toUpperCase()} `}${line}\n`, "utf8");
  };
  const toolArg = (a: unknown) => {
    const x = a as { path?: string; command?: string; offset?: number; limit?: number } | undefined;
    if (x?.command) return short(x.command, 200);
    if (x?.path) return `${x.path}${x.offset ? ` offset=${x.offset}` : ""}${x.limit ? ` limit=${x.limit}` : ""}`;
    return short(a, 200);
  };
  const resultText = (r: unknown) => {
    const c = (r as { content?: { type: string; text?: string }[] } | undefined)?.content;
    return short(c?.find((p) => p.type === "text")?.text ?? "", 200);
  };
  let turnStart = Date.now();
  out("info", `session start, model ${ctx.cfg.models[spec.modelKey]}`);
  const unsub = session.subscribe((e) => {
    if (e.type === "message_start" && e.message.role === "assistant") {
      turnStart = Date.now();
    } else if (e.type === "message_end" && e.message.role === "assistant") {
      ctx.usage.record(tag, e.message as never);
      const m = e.message as { stopReason?: string; errorMessage?: string; usage?: { input?: number; output?: number; cacheRead?: number }; content?: { type: string; text?: string }[] };
      const u = m.usage ?? {};
      const secs = ((Date.now() - turnStart) / 1000).toFixed(1);
      const text = m.content?.filter((p) => p.type === "text").map((p) => p.text).join(" ") ?? "";
      if (m.stopReason === "error" || m.stopReason === "aborted") out("error", `model ${m.stopReason}: ${m.errorMessage ?? "(no message)"}`);
      else out("info", `model ${m.stopReason} ${secs}s in=${u.input ?? 0} cache=${u.cacheRead ?? 0} out=${u.output ?? 0}${text.trim() ? ` "${short(text, 160)}"` : ""}`);
    } else if (e.type === "tool_execution_start") {
      out("info", `→ ${e.toolName} ${toolArg(e.args)}`);
    } else if (e.type === "tool_execution_end") {
      const ms = e.durationMs !== undefined ? ` ${e.durationMs}ms` : "";
      if (e.isError) out("warn", `✗ ${e.toolName}${ms}: ${resultText(e.result)}`);
      else out("info", `✓ ${e.toolName}${ms}`);
    } else if (e.type === "auto_retry_start") {
      out("warn", `retry ${e.attempt}/${e.maxAttempts} in ${e.delayMs}ms: ${e.errorMessage}`);
    } else if (e.type === "auto_retry_end" && !e.success) {
      out("error", `retry failed: ${e.finalError ?? ""}`);
    } else if (e.type === "compaction_start") {
      out("info", `compaction (${e.reason})`);
    } else if (e.type === "compaction_end" && e.errorMessage) {
      out("error", `compaction failed: ${e.errorMessage}`);
    }
  });

  const ask = async (text: string): Promise<string> => {
    out("info", `user: ${short(text, 200)}`);
    await session.prompt(text);
    await session.waitForIdle();
    return session.getLastAssistantText() ?? "";
  };

  const dispose = () => {
    try {
      const stats = session.getSessionStats();
      ctx.usage.recordSessionTotals(tag, { tokens: stats.tokens, cost: stats.cost, sessionFile: stats.sessionFile });
    } catch {
      /* ignore */
    }
    out("info", "session end");
    unsub();
    session.dispose();
  };

  return { session, spec, tag, ask, dispose };
}
