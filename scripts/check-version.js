#!/usr/bin/env node
// node .phoenix/scripts/check-version.js V1 – B's self check before VERSION_READY (light checks only)
"use strict";
const { fs, path, p, readJson, readJsonl, finish, LAYOUT, META } = require("./lib.js");
const H = LAYOUT.harmony;

const version = (process.argv[2] || "").replace(/^v(\d+)$/i, "V$1");
if (!/^V\d+$/.test(version)) {
  console.log("usage: check-version.js V1");
  process.exit(2);
}
const problems = [];
/** Source paths listed under "## 源文件" in DevSpec/VN.md. */
function plannedSources(ver) {
  const file = p("DevSpec", `${ver}.md`);
  if (!fs.existsSync(file)) return null;
  const md = fs.readFileSync(file, "utf8");
  const sec = md.split(/^## /m).find((s) => s.startsWith("源文件"));
  if (!sec) return [];
  return [...sec.matchAll(/^[-*]\s+`?(\S+?\.[A-Za-z0-9]+)`?/gm)].map((m) => m[1].replace(/\\/g, "/"));
}
const planFiles = plannedSources(version);
if (planFiles === null) problems.push(`DevSpec/${version}.md missing`);
const runtime = readJson(`${META}/state/runtime-config.json`, {});
const startedAt = Date.parse(((runtime.versionStartedAt || {})[version]) || 0);

// 1. migration ledger covers all planned source files
const ledger = readJsonl(`${META}/state/migration-ledger.jsonl`);
for (const e of ledger.errors) problems.push(`${META}/state/migration-ledger.jsonl line ${e.line}: invalid JSON`);
const done = new Set(ledger.rows.filter((r) => String(r.version).toUpperCase() === version).map((r) => r.android));
for (const s of planFiles || []) if (!done.has(s)) problems.push(`ledger missing: ${s}`);
for (const r of ledger.rows.filter((x) => String(x.version).toUpperCase() === version)) {
  for (const h of r.harmony || []) {
    const abs = fs.existsSync(p(h)) ? p(h) : p(H, h);
    if (!fs.existsSync(abs)) problems.push(`ledger points to missing harmony file: ${h}`);
  }
}

// 2. resource ledger covers planned groups and counts match
const rl = readJsonl(`${META}/state/resource-ledger.jsonl`);
for (const e of rl.errors) problems.push(`${META}/state/resource-ledger.jsonl line ${e.line}: invalid JSON`);
function countFiles(dir) {
  if (!fs.existsSync(dir)) return -1;
  if (fs.statSync(dir).isFile()) return 1;
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) n += e.isDirectory() ? countFiles(path.join(dir, e.name)) : 1;
  return n;
}
const specText = fs.existsSync(p("DevSpec", `${version}.md`)) ? fs.readFileSync(p("DevSpec", `${version}.md`), "utf8") : "";
const groupIds = [...specText.matchAll(/\bRG-\d+\b/g)].map((m) => m[0]);
for (const groupId of [...new Set(groupIds)]) {
  const g = { groupId };
  const rows = rl.rows.filter((r) => r.groupId === g.groupId);
  if (!rows.length) {
    problems.push(`resource ledger missing: ${g.groupId} (${g.usage || ""})`);
    continue;
  }
  for (const r of rows) {
    if (!r.dstPath) continue;
    const dst = fs.existsSync(p(r.dstPath)) ? p(r.dstPath) : p(H, r.dstPath);
    const actual = countFiles(dst);
    if (actual < 0) problems.push(`${g.groupId}: dstPath not found ${r.dstPath}`);
    else if (typeof r.dstCount === "number" && actual < r.dstCount) {
      problems.push(`${g.groupId}: dstCount ${r.dstCount} but ${r.dstPath} has ${actual} files`);
    }
  }
}

// 3. build artifact newer than version start
const outDir = p(H, "entry", "build", "default", "outputs", "default");
const haps = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((f) => f.endsWith(".hap")) : [];
if (!haps.length) problems.push(`no .hap in ${H}/entry/build/default/outputs/default – run devecocli build`);
else {
  const newest = Math.max(...haps.map((f) => fs.statSync(path.join(outDir, f)).mtimeMs));
  if (startedAt && newest < startedAt) problems.push(".hap is older than this version's start – rebuild after your changes");
}

// 4. design doc
if (!fs.existsSync(p(H, ".phoenix", "designs", `${version}.md`))) problems.push(`${H}/.phoenix/designs/${version}.md missing`);
finish(problems);
