#!/usr/bin/env node
// Screenshot helper for C-Runner (called via bash):
//   node .phoenix/scripts/ui.js shot <serial> TestImages/V1/<caseId>-s<step>.jpeg
// Uses `hdc shell snapshot_display` (jpeg, smaller than PNG → fewer image tokens) + `hdc file recv`.
// Layout is NOT handled here – use `devecocli ui layout --device <serial>` (simplified mode).
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function hdc(serial, args) {
  return execFileSync("hdc", ["-t", serial, ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
}

function main() {
  const [cmd, serial, file] = process.argv.slice(2);
  if (cmd !== "shot" || !serial || !file) {
    console.error("usage: ui.js shot <serial> <localPath.jpeg>");
    process.exit(2);
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const remote = `/data/local/tmp/phoenix_shot_${process.pid}.jpeg`;
  hdc(serial, ["shell", "snapshot_display", "-f", remote]);
  hdc(serial, ["file", "recv", remote, file]);
  hdc(serial, ["shell", "rm", "-f", remote]);
  console.log(`saved ${file}`);
}

try {
  main();
} catch (e) {
  console.error(`ui.js error: ${e.message}`);
  process.exit(1);
}
