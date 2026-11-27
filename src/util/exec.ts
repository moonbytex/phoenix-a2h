import { spawnSync } from "node:child_process";
import { META_DIR } from "../config.js";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run a command synchronously (used for check scripts / git / hdc from the orchestrator). */
export function run(cmd: string, args: string[], cwd: string, timeoutMs = 600_000): ExecResult {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", timeout: timeoutMs, shell: process.platform === "win32" && !cmd.endsWith(".exe") && cmd !== "node" && cmd !== "git" && cmd !== "hdc", maxBuffer: 64 << 20 });
  return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? String(r.error ?? "") };
}

export function runNodeScript(wsRoot: string, script: string, args: string[] = []): ExecResult {
  return run("node", [`${META_DIR}/scripts/${script}`, ...args], wsRoot);
}

/** Simple concurrency pool. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
