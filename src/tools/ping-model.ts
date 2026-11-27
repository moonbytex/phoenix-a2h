// npx tsx src/tools/ping-model.ts [provider/modelId] 鈥?quick check that a model answers (no tools, 60s timeout)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, DefaultResourceLoader, getAgentDir, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";

const cfg = JSON.parse(fs.readFileSync("phoenix.config.json", "utf8").replace(/^\uFEFF/, ""));
const spec: string = process.argv[2] ?? cfg.models.analystDoc;
const [provider, ...rest] = spec.split("/");
const runtime = await ModelRuntime.create();
const model = runtime.getModel(provider, rest.join("/"));
if (!model) {
  console.error(`model not found: ${spec}`);
  process.exit(2);
}
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "phoenix-ping-"));
const loader = new DefaultResourceLoader({
  cwd,
  agentDir: getAgentDir(),
  noSkills: true,
  noPromptTemplates: true,
  noThemes: true,
  noExtensions: true,
  systemPromptOverride: () => "You are a test endpoint. Answer briefly.",
  appendSystemPromptOverride: () => [],
});
await loader.reload();
const { session } = await createAgentSession({
  cwd,
  agentDir: getAgentDir(),
  modelRuntime: runtime,
  model,
  thinkingLevel: "off",
  tools: [],
  resourceLoader: loader,
  sessionManager: SessionManager.inMemory(cwd),
  settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } }),
});
const t0 = Date.now();
const timer = setTimeout(() => {
  console.error(`TIMEOUT after 60s: ${spec} did not answer`);
  process.exit(1);
}, 60_000);
await session.prompt("Reply with exactly: pong");
await session.waitForIdle();
clearTimeout(timer);
const last = session.state.messages.at(-1) as { stopReason?: string; errorMessage?: string; usage?: unknown } | undefined;
console.log(`model: ${spec}`);
console.log(`time: ${Date.now() - t0} ms`);
console.log(`stopReason: ${last?.stopReason}${last?.errorMessage ? ` 鈥?${last.errorMessage}` : ""}`);
console.log(`reply: ${session.getLastAssistantText() ?? "(none)"}`);
console.log(`usage: ${JSON.stringify(last?.usage)}`);
session.dispose();
process.exitCode = last?.stopReason === "error" ? 1 : 0;

