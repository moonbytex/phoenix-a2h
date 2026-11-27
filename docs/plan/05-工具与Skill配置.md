# 工具、Skill 与会话持久化

## 1. 工具原则

1. 所有会话都使用 Pi 默认的四个工具：`read / write / edit / bash`；
2. **bash 不设白名单**；
3. **能用 bash 完成的就不包装成工具**：devecocli（build/lint/layout/docs）、hdc（截图、点击、滑动、输入、启停 App、日志）、git、文件复制、jq 查询、校验脚本，全部通过 bash 执行；看图片用原生 `read`；
4. 全系统**只有 1 个自定义工具**：

| 工具 | 使用者 | 为什么不能用 bash 代替 |
|---|---|---|
| `run_runner(caseIds, currentState, instructions?)` | C-Planner | 需要在 SDK 进程内创建 Runner 子会话、控制超时、持久化会话、汇总 token，并只把结构化结果返回给 Planner |

## 2. 各角色配置

| 角色 | 模型键 | 工具 | Skill | 会话生命周期 | 自动压缩 | thinking |
|---|---|---|---|---|---|---|
| A-shot | `vision` | read/write/edit/bash（read 读截图） | 无 | 每张截图 1 个 | 关 | low |
| A-spec | `analystDoc` | 同上 + read-tracker 扩展 | 无 | 1 个 | 开 | medium |
| B | `migrator` | 同上 | 固定 8 个（§3） | **每个版本 1 个**（附交接包），跨修复轮次复用 | 开 | medium |
| C-Planner | `testPlanner` | 同上 + `run_runner` | 无 | 每个测试轮次 1 个 | 开 | medium |
| C-Runner | `testRunner` | 同上 | 无 | 每次派发 1 个 | 开（兜底） | low |

A 和 C 的全部规范（介绍格式、文档结构、规划原则、用例格式、命令手册、判定原则）都写在 `src/prompts/*.md` 中。

## 3. B 的 Skill 装配（固定）

Skill 保存在仓库的 `skills/` 目录下。B **固定装配**其中 8 个 ArkTS / ArkUI 开发基础 Skill，其它类别（多设备适配、系统 Kit、元服务、上架、测试、故障诊断）一律不装配：

| # | Skill | 路径 | 在迁移中的用途 |
|---|---|---|---|
| 1 | `hmos-arkui-develop-skill` | `skills/hmos-arkui-develop-skill/` | 写 `.ets` 前必须加载：ArkTS 语法禁区、空安全、struct/装饰器约束、V2 状态管理、渲染控制 |
| 2 | `hmos-one-sdk-skill` | `skills/hmos-one-sdk-skill/` | 写第一个 `@kit.*` 导入前加载：25 个 Kit 的 API 签名、导入路径、错误码、权限（媒体、网络、定位、推送、扫码等都在这里，所以不需要另外装 Kit 类 Skill） |
| 3 | `hmos-arkts-knowledge-retriever` | `skills/hmos-arkts-knowledge-retriever/` | 非 UI 的 ArkTS 语法与 API 查证 |
| 4 | `hmos-arkui-knowledge-retriever` | `skills/hmos-arkui-knowledge-retriever/` | ArkUI 组件、装饰器、编译错误码查证 |
| 5 | `hmos-arkts-syntax-checker` | `skills/hmos-arkts-syntax-checker/` | lint + 编译 + 修复错误的流程 |
| 6 | `hmos-arkui-mvvm-pattern` | `skills/hmos-arkui-mvvm-pattern/` | Model / ViewModel / View 分层与目录结构（对应安卓的 MVVM） |
| 7 | `hmos-arkui-statemgt-migration` | `skills/hmos-arkui-statemgt-migration/` | V2 状态管理写法、ForEach/LazyForEach→Repeat |
| 8 | `hmos-arkui-longtake-transition` | `skills/hmos-arkui-longtake-transition/` | 还原安卓的共享元素转场、页面切换动画 |

装配方式：`DefaultResourceLoader` 的 `skillsOverride` 只返回这 8 个 Skill（按 `skills/<name>/SKILL.md` 加载，忽略用户目录下的其它 Skill），保证每次运行使用的 Skill 集合完全一致。

devecocli 的用法（build、check lint、docs search）和 Android → HarmonyOS 常见对照（Activity→Navigation 页面、RecyclerView→List+LazyForEach/Repeat、Room→relationalStore、SharedPreferences→preferences、Retrofit→http/rcp、MediaPlayer→AVPlayer、WorkManager→WorkScheduler 等）直接写在 B 的系统提示词中。

## 4. 会话持久化与 Token 统计

### 4.1 所有会话都保存

所有会话用 `SessionManager.create(cwd, sessionDir)` 持久化为 JSONL，不使用 inMemory：

```
.phoenix/sessions/
├── A-shot/Screenshot_1.jsonl ...
├── A-spec/spec.jsonl
├── B/V1.jsonl, V2.jsonl ...               # 每个版本一个会话
├── C-planner/V3-r1.jsonl, V3-r2.jsonl ...  # 每轮一个
└── C-runner/V3-r1-001-TC-V3-007.jsonl ...
```

JSONL 保留完整历史（包括压缩前的消息），压缩不影响统计。

### 4.2 实时记录

编排器订阅每个会话的 `message_end`，把 assistant 消息的 usage 追加到 `.phoenix/state/usage.jsonl`：

```json
{"ts":"...","role":"B","version":"V3","phase":"fix-round-2","session":"B/V3","model":"provider/model","input":1520,"output":2211,"cacheRead":88123,"cacheWrite":3012,"totalTokens":94866,"cost":0.083}
```

`phase` 取值：`shots`、`spec`、`version`、`fix-round-k`、`test-rk`、`runner-rk`。

### 4.3 统计报告

`node .phoenix/scripts/usage-report.js`（或 `phoenix usage`，每次 `run` 结束也会自动执行）生成 `.phoenix/state/usage.md`：按角色、版本、阶段汇总 input / output / cacheRead / cacheWrite / cost，以及缓存命中率和每千行安卓代码的成本。

## 5. Pi SDK 接入（`src/agents/factory.ts`）

```ts
const loader = new DefaultResourceLoader({
  cwd: ws.root,
  systemPromptOverride: () => spec.systemPrompt,          // 已渲染的 src/prompts/<role>.md
  appendSystemPromptOverride: () => [],
  skillsOverride: (cur) => ({ skills, diagnostics: cur.diagnostics }),  // 只有 B 有 8 个
  extensionFactories: spec.extensions ?? [],              // A-spec 挂 read-tracker
  // 不加载用户目录下的 AGENTS.md、扩展和提示模板
});
const { session } = await createAgentSession({
  cwd: ws.root, model, thinkingLevel: spec.thinking,
  tools: ["read", "write", "edit", "bash"], customTools: spec.customTools ?? [],
  resourceLoader: loader,
  sessionManager: SessionManager.create(ws.root, path.join(ws.sessions, spec.sessionGroup)),
  settingsManager: SettingsManager.inMemory({ compaction: spec.compaction, retry: { enabled: true, maxRetries: 3 } }),
});
session.subscribe((e) => { if (e.type === "message_end") usage.record(tag, e.message); });
```

- 版本内的追问（`CHECK_FAILED`、`TEST_FAILED`、`READ_INCOMPLETE`）都发到同一会话；
- B 每个版本结束时 `dispose()`，下一版本新建会话，并在第一条消息中指向交接包；
- `run_runner` 内部为每次派发创建 Runner 会话，完成后 `dispose()`，会话文件保留。

## 6. 模型分配建议

| 角色 | 模型 |
|---|---|
| A-shot、C-Runner | 多模态模型（Runner 优先选快的） |
| A-spec、B | 最强编码 / 推理、长上下文模型 |
| C-Planner | 强模型 |
