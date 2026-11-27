import fs from "node:fs";
import path from "node:path";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { appendJsonl, toPosix } from "../util/fs.js";

/**
 * A-spec read-coverage tracker (docs/plan/01).
 * Records what the model actually *received*, not what it asked for: entries are written on
 * `tool_result`, so a `read` cut off by Pi's 2000-line / 50KB limit only counts the lines shown.
 * Bash `cat / nl / sed -n / head / tail -n +K` are parsed as well; truncated bash output is ignored.
 * The orchestrator computes per-file line coverage afterwards.
 */
export interface ReadRecord {
  file: string; // posix path relative to android root, or as given
  from: number; // 1-based inclusive
  to: number; // inclusive, real line number
  via: string;
}

interface Truncation {
  truncated: boolean;
  outputLines: number;
  firstLineExceedsLimit?: boolean;
}

/** Same line count as Pi's read tool (`split("\n")`). */
function lineCount(abs: string): number | undefined {
  try {
    return fs.readFileSync(abs, "utf8").split("\n").length;
  } catch {
    return undefined;
  }
}

export function createReadTracker(opts: { cwd: string; androidRel: string; logFile: string }): ExtensionFactory {
  const abs = (p: string): string => {
    const clean = p.replace(/^["']|["']$/g, "");
    return path.isAbsolute(clean) ? clean : path.join(opts.cwd, clean);
  };
  const rel = (a: string): string => toPosix(path.relative(path.join(opts.cwd, opts.androidRel), a));
  const log = (r: ReadRecord) => appendJsonl(opts.logFile, r);

  return (pi) => {
    pi.on("tool_result", (event) => {
      if (event.isError) return undefined;
      if (event.toolName === "read") {
        const inp = event.input as { path: string; offset?: number; limit?: number };
        const file = abs(inp.path);
        const total = lineCount(file);
        if (total === undefined) return undefined;
        const from = inp.offset && inp.offset > 0 ? inp.offset : 1;
        const t = (event.details as { truncation?: Truncation } | undefined)?.truncation;
        let to: number;
        if (t?.firstLineExceedsLimit) return undefined; // nothing of the file was shown
        if (t?.truncated) to = from + t.outputLines - 1;
        else to = inp.limit ? Math.min(from + inp.limit - 1, total) : total;
        if (to >= from) log({ file: rel(file), from, to, via: "read" });
      } else if (event.toolName === "bash") {
        // Truncated output keeps only the tail, so we cannot tell which lines were seen.
        if ((event.details as { truncation?: Truncation } | undefined)?.truncation?.truncated) return undefined;
        for (const r of parseBashReads(String((event.input as { command: string }).command))) {
          const file = abs(r.file);
          const total = lineCount(file);
          if (total === undefined) continue;
          const to = Math.min(r.to, total);
          if (to >= r.from) log({ ...r, file: rel(file), to });
        }
      }
      return undefined;
    });
  };
}

const EOF = Number.MAX_SAFE_INTEGER; // parser-internal "until end of file", clamped before logging

/** Very small parser for common read idioms in bash. Over-approximation is acceptable. */
export function parseBashReads(cmd: string): ReadRecord[] {
  const out: ReadRecord[] = [];
  for (const seg of cmd.split(/&&|\|\||;|\n/)) {
    const s = seg.trim();
    const firstPipe = s.split("|")[0].trim();
    const toks = firstPipe.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
    if (!toks.length) continue;
    const bin = path.basename(toks[0] ?? "");
    const files = toks.slice(1).filter((t) => !t.startsWith("-") && /[./]/.test(t) && !/^\d+(,\d+)?p$/.test(t.replace(/['"]/g, "")));
    if (bin === "cat" || bin === "nl") {
      for (const f of files) out.push({ file: f, from: 1, to: EOF, via: bin });
    } else if (bin === "sed") {
      const range = firstPipe.match(/-n\s+['"]?(\d+)\s*,\s*(\d+|\$)\s*p['"]?/);
      const target = files[files.length - 1];
      if (range && target) out.push({ file: target, from: Number(range[1]), to: range[2] === "$" ? EOF : Number(range[2]), via: "sed" });
    } else if (bin === "head") {
      const n = Number(firstPipe.match(/-n\s*(\d+)|-(\d+)/)?.slice(1).find(Boolean) ?? 10);
      for (const f of files) out.push({ file: f, from: 1, to: n, via: "head" });
    } else if (bin === "tail") {
      // tail -n +K → from K to EOF; tail -n K unknown start → ignore
      const plus = firstPipe.match(/-n\s*\+(\d+)/);
      if (plus) for (const f of files) out.push({ file: f, from: Number(plus[1]), to: EOF, via: "tail" });
    }
  }
  return out;
}

/** Compute covered-line ratio per file from read records. */
export function coverage(records: ReadRecord[], fileLines: Map<string, number>): Map<string, { covered: number; total: number; gaps: [number, number][] }> {
  const byFile = new Map<string, [number, number][]>();
  for (const r of records) {
    const arr = byFile.get(r.file) ?? [];
    arr.push([r.from, r.to]);
    byFile.set(r.file, arr);
  }
  const out = new Map<string, { covered: number; total: number; gaps: [number, number][] }>();
  for (const [file, total] of fileLines) {
    const ranges = (byFile.get(file) ?? []).map(([a, b]) => [a, Math.min(b, total)] as [number, number]).sort((x, y) => x[0] - y[0]);
    const merged: [number, number][] = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
      else merged.push([...r]);
    }
    let covered = 0;
    const gaps: [number, number][] = [];
    let cursor = 1;
    for (const [a, b] of merged) {
      if (a > cursor) gaps.push([cursor, a - 1]);
      covered += b - a + 1;
      cursor = b + 1;
    }
    if (cursor <= total) gaps.push([cursor, total]);
    out.set(file, { covered: Math.min(covered, total), total, gaps });
  }
  return out;
}
