"use strict";
// Shared helpers for check scripts. All scripts run with cwd = workspace root.
const fs = require("node:fs");
const path = require("node:path");

const WS = process.cwd();
const p = (...x) => path.join(WS, ...x);

function readJson(rel, fallback) {
  const f = p(rel);
  if (!fs.existsSync(f)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing ${rel}`);
  }
  return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
}

/** returns { rows, errors: [{line, msg}] } */
function readJsonl(rel) {
  const f = p(rel);
  const rows = [];
  const errors = [];
  if (!fs.existsSync(f)) return { rows, errors };
  fs.readFileSync(f, "utf8")
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (!line.trim()) return;
      try {
        rows.push(JSON.parse(line));
      } catch (e) {
        errors.push({ line: i + 1, msg: e.message });
      }
    });
  return { rows, errors };
}

/** Directory names inside the workspace, written by the orchestrator (src/config.ts initWorkspace). */
const META = ".phoenix";
const LAYOUT = (() => {
  try {
    return JSON.parse(fs.readFileSync(p(META, "state", "layout.json"), "utf8"));
  } catch {
    return { android: "android", harmony: "harmony", meta: META };
  }
})();

/** Print result and exit. problems: string[] */
function finish(problems, okMsg = "OK") {
  if (problems.length) {
    const max = 80;
    console.log(`FAILED (${problems.length} problems)`);
    for (const x of problems.slice(0, max)) console.log(`- ${x}`);
    if (problems.length > max) console.log(`... ${problems.length - max} more`);
    process.exit(1);
  }
  console.log(okMsg);
}

module.exports = { WS, META, LAYOUT, p, readJson, readJsonl, finish, fs, path };
