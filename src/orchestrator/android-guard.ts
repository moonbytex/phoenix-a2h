import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ensureDir, readJson, sha1File, toPosix, walkFiles, writeJson } from "../util/fs.js";

/**
 * Android repo read-only guard (docs/plan/02, 06).
 * Baseline = sha1 of every file. A backup copy (hard copy, only once) allows auto-restore.
 * Large binary trees (e.g. 7.5k audio files) are hashed once; later checks use size+mtime fast path.
 */
interface Baseline {
  root: string;
  createdAt: string;
  files: Record<string, { sha1: string; size: number; mtimeMs: number }>;
}

export interface GuardReport {
  ok: boolean;
  modified: string[];
  deleted: string[];
  added: string[];
  restored: boolean;
}

const SKIP = new Set([".git", ".gradle", ".idea", "build"]);

export class AndroidGuard {
  constructor(
    private readonly androidRoot: string,
    private readonly baselineFile: string,
    private readonly backupDir: string,
  ) {}

  exists(): boolean {
    return fs.existsSync(this.baselineFile);
  }

  createBaseline(): void {
    const files: Baseline["files"] = {};
    for (const abs of walkFiles(this.androidRoot, (_r, n) => SKIP.has(n))) {
      const st = fs.statSync(abs);
      files[toPosix(path.relative(this.androidRoot, abs))] = { sha1: sha1File(abs), size: st.size, mtimeMs: st.mtimeMs };
    }
    writeJson(this.baselineFile, { root: this.androidRoot, createdAt: new Date().toISOString(), files } satisfies Baseline);
    if (!fs.existsSync(this.backupDir)) {
      ensureDir(path.dirname(this.backupDir));
      fs.cpSync(this.androidRoot, this.backupDir, {
        recursive: true,
        filter: (src) => !SKIP.has(path.basename(src)),
      });
    }
    this.setReadOnly(true);
  }

  /** Best-effort OS-level read-only attribute (Windows `attrib +R`, POSIX chmod a-w). */
  setReadOnly(on: boolean): void {
    try {
      if (process.platform === "win32") {
        execFileSync("attrib", [on ? "+R" : "-R", path.join(this.androidRoot, "*"), "/S", "/D"], { stdio: "ignore" });
      } else {
        execFileSync("chmod", ["-R", on ? "a-w" : "u+w", this.androidRoot], { stdio: "ignore" });
      }
    } catch {
      /* attribute is defence in depth only; sha1 check is authoritative */
    }
  }

  verify(autoRestore = true): GuardReport {
    const base = readJson<Baseline>(this.baselineFile);
    const seen = new Set<string>();
    const modified: string[] = [];
    const added: string[] = [];
    for (const abs of walkFiles(this.androidRoot, (_r, n) => SKIP.has(n))) {
      const rel = toPosix(path.relative(this.androidRoot, abs));
      seen.add(rel);
      const b = base.files[rel];
      if (!b) {
        added.push(rel);
        continue;
      }
      const st = fs.statSync(abs);
      if (st.size === b.size && st.mtimeMs === b.mtimeMs) continue;
      if (st.size !== b.size || sha1File(abs) !== b.sha1) modified.push(rel);
    }
    const deleted = Object.keys(base.files).filter((f) => !seen.has(f));
    const ok = !modified.length && !deleted.length && !added.length;
    let restored = false;
    if (!ok && autoRestore && fs.existsSync(this.backupDir)) {
      this.setReadOnly(false);
      for (const rel of [...modified, ...deleted]) {
        const dst = path.join(this.androidRoot, rel);
        ensureDir(path.dirname(dst));
        fs.copyFileSync(path.join(this.backupDir, rel), dst);
        const st = fs.statSync(dst);
        base.files[rel].mtimeMs = st.mtimeMs;
      }
      for (const rel of added) fs.rmSync(path.join(this.androidRoot, rel), { force: true });
      writeJson(this.baselineFile, base);
      this.setReadOnly(true);
      restored = true;
    }
    return { ok, modified, deleted, added, restored };
  }
}
