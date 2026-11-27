import fs from "node:fs";
import path from "node:path";
import { createRoleSession, MIGRATOR_SKILLS, type RoleSession, type RunContext } from "./factory.js";
import { renderPrompt } from "./prompts.js";
import { runNodeScript } from "../util/exec.js";
import { nowIso, readJson, writeJson } from "../util/fs.js";
import type { AndroidGuard } from "../orchestrator/android-guard.js";

const log = (...a: unknown[]) => console.log("[B]", ...a);

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}\n…（其余 ${s.length - max} 字符已省略，请自行运行脚本查看）`;
}

/**
 * One B session per version ("fresh-with-handoff"): it lives across all fix rounds of that version,
 * relying on Pi compaction for long runs; the next version starts a fresh session with handoff/<prev>.md.
 */
export class Migrator {
  private rs?: RoleSession;
  constructor(
    private readonly ctx: RunContext,
    private readonly version: string,
    private readonly guard: AndroidGuard,
  ) {}

  private async session(resumeNote?: string): Promise<RoleSession> {
    if (this.rs) return this.rs;
    const { cfg, ws } = this.ctx;
    this.rs = await createRoleSession(
      this.ctx,
      {
        role: "B",
        sessionGroup: "B",
        sessionName: this.version,
        systemPrompt: renderPrompt("b-migrator", { apiLevel: cfg.harmony.apiLevel, appName: cfg.harmony.appName, bundleName: cfg.harmony.bundleName }),
        modelKey: "migrator",
        thinking: "medium",
        skills: MIGRATOR_SKILLS,
        compaction: cfg.migrator.compaction,
      },
      { role: "B", version: this.version, phase: "version", session: `B/${this.version}` },
    );
    if (resumeNote) log(resumeNote);
    void ws;
    return this.rs;
  }

  /** Mark the version start time for check-version.js (hap freshness). */
  private markStart(): void {
    const f = path.join(this.ctx.ws.state, "runtime-config.json");
    const j = readJson<{ versionStartedAt?: Record<string, string> }>(f, {});
    j.versionStartedAt ??= {};
    j.versionStartedAt[this.version] ??= nowIso();
    writeJson(f, j);
  }

  async implement(prevVersion: string | undefined, resumed: boolean): Promise<boolean> {
    this.markStart();
    const rs = await this.session();
    const { ws } = this.ctx;
    const handoff = prevVersion && fs.existsSync(path.join(ws.handoff, `${prevVersion}.md`)) ? `.phoenix/handoff/${prevVersion}.md` : undefined;
    const msg = [
      `VERSION_TASK ${this.version}`,
      `- 版本规划：DevSpec/${this.version}.md（先读）。功能概要在 FuncSpec/，需要实现细节时读它指向的 ${ws.dirs.android}/ 源码。`,
      `- 资源规模：.phoenix/inventory/resource-groups.json`,
      handoff ? `- 上一版本交接包：${handoff}（先阅读，了解已有工程结构、公共 API 与约定）` : `- 这是第一个版本：${ws.dirs.harmony}/ 不存在时先用 devecocli create 在当前目录下创建鸿蒙工程 ${ws.dirs.harmony}。`,
      resumed ? `- 注意：本版本此前已部分完成（中断后续跑）。先查看 .phoenix/state/migration-ledger.jsonl 与 ${ws.dirs.harmony}/ 的现状，只做剩余工作。` : "",
      `完成后运行 \`node .phoenix/scripts/check-version.js ${this.version}\`，通过后回复 VERSION_READY。`,
    ]
      .filter(Boolean)
      .join("\n");
    await rs.ask(msg);
    return this.lightCheck();
  }

  async fix(reportRel: string, round: number): Promise<boolean> {
    const rs = await this.session();
    this.rs!.tag.phase = `fix-round-${round}`;
    await rs.ask(
      `TEST_FAILED ${this.version} 第 ${round} 轮测试报告：${reportRel}。\n` +
        "请阅读报告，逐个修复 FAIL/BLOCKED（对照 FuncSpec 与安卓源码），重新 lint + build，并在报告每个问题的“【B 填写】”处写明根因/修复/争议。\n" +
        `完成后运行 \`node .phoenix/scripts/check-version.js ${this.version}\`，通过后回复 VERSION_READY。`,
    );
    return this.lightCheck();
  }

  /** Orchestrator safety net: guard + check-version, with follow-ups (no build gate beyond hap freshness). */
  private async lightCheck(): Promise<boolean> {
    const rs = this.rs!;
    for (let i = 0; ; i++) {
      const g = this.guard.verify(true);
      const r = runNodeScript(this.ctx.ws.root, "check-version.js", [this.version]);
      const out = (r.stdout + r.stderr).trim();
      if (g.ok && r.code === 0) return true;
      if (i >= this.ctx.cfg.migrator.maxCheckFollowUps) {
        log(`${this.version}: light check still failing after ${i} follow-ups – continuing to test anyway`);
        return false;
      }
      const guardMsg = g.ok
        ? ""
        : `ANDROID_MODIFIED 你修改了只读的安卓工程，已被自动还原（modified ${g.modified.length}, deleted ${g.deleted.length}, added ${g.added.length}）：\n${[...g.modified, ...g.deleted, ...g.added].slice(0, 30).join("\n")}\n禁止再写 ${this.ctx.ws.dirs.android}/，资源请 cp 到 ${this.ctx.ws.dirs.harmony}/。\n\n`;
      log(`${this.version}: light check failed (follow-up ${i + 1})`);
      await rs.ask(`${guardMsg}${r.code === 0 ? "" : `CHECK_FAILED check-version 输出：\n${clip(out, 6000)}\n`}\n请修复后重新运行 \`node .phoenix/scripts/check-version.js ${this.version}\`，通过后回复 VERSION_READY。`);
    }
  }

  dispose(): void {
    this.rs?.dispose();
    this.rs = undefined;
  }
}
