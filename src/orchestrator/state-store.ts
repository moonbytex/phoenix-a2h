import path from "node:path";
import { appendJsonl, nowIso, readJson, writeJson } from "../util/fs.js";

export type PhaseName = "scan" | "shots" | "spec" | "versions" | "done";

export type VersionStatus = "PENDING" | "IN_PROGRESS" | "TESTING" | "DONE" | "DONE_WITH_ISSUES";

export interface VersionState {
  version: string;
  status: VersionStatus;
  startedAt?: string;
  finishedAt?: string;
  fixRounds: number;
  lastReport?: string;
  openIssues?: number;
  summary?: string;
}

export interface PipelineState {
  project: string;
  createdAt: string;
  updatedAt: string;
  phases: Partial<Record<PhaseName, { status: "done" | "running"; at: string; note?: string }>>;
  versions: VersionState[];
}

/** pipeline.json + events.jsonl, used for resume (断点续跑). */
export class StateStore {
  private readonly file: string;
  private readonly eventsFile: string;
  state: PipelineState;

  constructor(stateDir: string, project: string) {
    this.file = path.join(stateDir, "pipeline.json");
    this.eventsFile = path.join(stateDir, "events.jsonl");
    this.state = readJson<PipelineState>(this.file, {
      project,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      phases: {},
      versions: [],
    });
  }

  save(): void {
    this.state.updatedAt = nowIso();
    writeJson(this.file, this.state);
  }

  event(type: string, data: Record<string, unknown> = {}): void {
    appendJsonl(this.eventsFile, { ts: nowIso(), type, ...data });
  }

  phaseDone(p: PhaseName): boolean {
    return this.state.phases[p]?.status === "done";
  }

  markPhase(p: PhaseName, status: "done" | "running", note?: string): void {
    this.state.phases[p] = { status, at: nowIso(), note };
    this.event(`phase_${status}`, { phase: p, note });
    this.save();
  }

  version(v: string): VersionState {
    let s = this.state.versions.find((x) => x.version === v);
    if (!s) {
      s = { version: v, status: "PENDING", fixRounds: 0 };
      this.state.versions.push(s);
    }
    return s;
  }
}
