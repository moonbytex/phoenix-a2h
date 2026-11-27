#!/usr/bin/env node
// node .phoenix/scripts/usage-report.js – .phoenix/state/usage.jsonl → .phoenix/state/usage.md
"use strict";
const { fs, p, readJson, readJsonl } = require("./lib.js");

const rows = readJsonl(".phoenix/state/usage.jsonl").rows;
const project = readJson(".phoenix/inventory/project.json", { totalLoc: 0 });
const sum = (arr) =>
  arr.reduce(
    (a, r) => ({
      n: a.n + 1,
      input: a.input + (r.input || 0),
      output: a.output + (r.output || 0),
      cacheRead: a.cacheRead + (r.cacheRead || 0),
      cacheWrite: a.cacheWrite + (r.cacheWrite || 0),
      cost: a.cost + (r.cost || 0),
    }),
    { n: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 },
  );
const fmt = (x) => x.toLocaleString("en-US");
const hit = (s) => (s.input + s.cacheRead ? ((100 * s.cacheRead) / (s.input + s.cacheRead)).toFixed(1) + "%" : "-");
const line = (k, s) => `| ${k} | ${s.n} | ${fmt(s.input)} | ${fmt(s.output)} | ${fmt(s.cacheRead)} | ${fmt(s.cacheWrite)} | ${hit(s)} | $${s.cost.toFixed(3)} |`;
const header = "| 分组 | 消息数 | input | output | cacheRead | cacheWrite | 缓存命中率 | cost |\n|---|---|---|---|---|---|---|---|";

function groupBy(keyFn) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

const total = sum(rows);
const out = [
  `# Token 使用统计`,
  ``,
  `生成时间：${new Date().toISOString()}；安卓代码 ${fmt(project.totalLoc || 0)} 行`,
  ``,
  `## 总计`,
  header,
  line("全部", total),
  ``,
  `## 按角色`,
  header,
  ...groupBy((r) => r.role).map(([k, v]) => line(k, sum(v))),
  ``,
  `## 按角色 × 版本 × 阶段`,
  header,
  ...groupBy((r) => `${r.role} / ${r.version || "-"} / ${r.phase}`).map(([k, v]) => line(k, sum(v))),
  ``,
  `## 按模型`,
  header,
  ...groupBy((r) => r.model).map(([k, v]) => line(k, sum(v))),
  ``,
];

const runner = rows.filter((r) => r.role === "C-runner");
const runnerSessions = new Set(runner.map((r) => r.session));
if (runnerSessions.size) {
  const s = sum(runner);
  out.push(`## Runner`, `- 派发次数 ${runnerSessions.size}，平均每次 input ${fmt(Math.round(s.input / runnerSessions.size))} / output ${fmt(Math.round(s.output / runnerSessions.size))} / cacheRead ${fmt(Math.round(s.cacheRead / runnerSessions.size))}`, ``);
}
if (project.totalLoc) out.push(`## 规模比`, `- 每千行安卓代码总成本：$${((total.cost * 1000) / project.totalLoc).toFixed(3)}`, ``);

fs.mkdirSync(p(".phoenix", "state"), { recursive: true });
fs.writeFileSync(p(".phoenix", "state", "usage.md"), out.join("\n"), "utf8");
console.log(`.phoenix/state/usage.md written (${rows.length} rows, total cost $${total.cost.toFixed(3)})`);
