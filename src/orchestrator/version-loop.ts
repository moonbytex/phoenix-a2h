import type { RunContext } from "../agents/factory.js";
import { Migrator } from "../agents/migrator.js";
import { gatePassed, runTestRound } from "../agents/tester.js";
import type { AndroidGuard } from "./android-guard.js";
import { buildHandoff } from "./handoff.js";
import type { StateStore } from "./state-store.js";
import { nowIso } from "../util/fs.js";

const log = (...a: unknown[]) => console.log("[loop]", ...a);

/**
 * Phase "versions", one version (docs/plan/00): B implements → C tests → B fixes … until gate or maxFixRounds.
 * Never asks a human: unresolved issues are recorded and the pipeline moves on (DONE_WITH_ISSUES).
 */
export async function runVersion(ctx: RunContext, store: StateStore, guard: AndroidGuard, version: string, prev: string | undefined, serial: string): Promise<void> {
  const vs = store.version(version);
  if (vs.status === "DONE" || vs.status === "DONE_WITH_ISSUES") return;
  const resumed = vs.status !== "PENDING";
  vs.startedAt ??= nowIso();
  const migrator = new Migrator(ctx, version, guard);
  try {
    // ---- implement (skip if we were interrupted during testing)
    if (vs.status === "PENDING" || vs.status === "IN_PROGRESS") {
      vs.status = "IN_PROGRESS";
      store.save();
      store.event("version_start", { version, resumed });
      log(`${version}: B implementing${resumed ? " (resumed)" : ""}`);
      await migrator.implement(prev, resumed);
      vs.status = "TESTING";
      store.save();
    }

    // ---- test ↔ fix loop
    let round = vs.fixRounds + 1;
    for (;;) {
      log(`${version}: C test round ${round}`);
      const s = await runTestRound(ctx, version, round, serial);
      vs.lastReport = `TestReport/${version}.md`;
      store.event("test_round", { version, round, summary: s ?? null });
      if (s && gatePassed(ctx, s)) {
        vs.status = "DONE";
        vs.openIssues = s.fail + s.blocked;
        vs.summary = `round ${round}: ${s.pass}/${s.total} pass`;
        break;
      }
      if (round > ctx.cfg.migrator.maxFixRounds) {
        vs.status = "DONE_WITH_ISSUES";
        vs.openIssues = s ? s.fail + s.blocked : undefined;
        vs.summary = s ? `gate not reached after ${round} rounds: ${s.pass}/${s.total} pass` : "no test report";
        break;
      }
      vs.fixRounds = round;
      store.save();
      log(`${version}: B fixing round ${round}`);
      await migrator.fix(vs.lastReport, round);
      round++;
    }
  } finally {
    migrator.dispose();
  }
  vs.finishedAt = nowIso();
  store.save();
  store.event("version_done", { version, status: vs.status, summary: vs.summary });
  buildHandoff(ctx.ws, version, vs);
  log(`${version}: ${vs.status} – ${vs.summary}`);
}
