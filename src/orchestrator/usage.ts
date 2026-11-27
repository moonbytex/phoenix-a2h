import { appendJsonl, nowIso } from "../util/fs.js";

export interface UsageTag {
  role: string; // A-shot, A-spec, B, C-planner, C-runner
  version?: string;
  phase: string; // shots / spec / version / fix-round-k / test-rk / runner-rk
  session: string; // logical session name, e.g. B/V3
}

export interface UsageRow extends UsageTag {
  ts: string;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost: number;
}

interface AssistantLike {
  role: string;
  provider?: string;
  model?: string;
  usage?: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    totalTokens: number;
    cost?: { total: number };
  };
}

/** Appends one row per assistant message to .phoenix/state/usage.jsonl (docs/plan/05). */
export class UsageRecorder {
  constructor(private readonly file: string) {}

  record(tag: UsageTag, message: AssistantLike): void {
    if (message.role !== "assistant" || !message.usage) return;
    const u = message.usage;
    const row: UsageRow = {
      ts: nowIso(),
      ...tag,
      model: `${message.provider ?? "?"}/${message.model ?? "?"}`,
      input: u.input ?? 0,
      output: u.output ?? 0,
      cacheRead: u.cacheRead ?? 0,
      cacheWrite: u.cacheWrite ?? 0,
      totalTokens: u.totalTokens ?? 0,
      cost: u.cost?.total ?? 0,
    };
    appendJsonl(this.file, row);
  }

  recordSessionTotals(tag: UsageTag, stats: { tokens: Record<string, number>; cost: number; sessionFile?: string }): void {
    appendJsonl(this.file.replace(/usage\.jsonl$/, "usage-sessions.jsonl"), {
      ts: nowIso(),
      ...tag,
      sessionFile: stats.sessionFile,
      ...stats.tokens,
      cost: stats.cost,
    });
  }
}
