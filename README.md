# Phoenix-A2H：安卓 → 鸿蒙 多智能体迁移系统

Phoenix-A2H 基于 Pi Agent SDK（`@earendil-works/pi-coding-agent`）构建，把 Android 工程（Kotlin/Java，Jetpack Compose 或 View）**全自动**迁移为 HarmonyOS NEXT 应用（ArkTS/ArkUI，API 24，状态管理 V2）。分析、文档、版本规划、迁移开发、模拟器交互测试、修复循环全部由智能体完成，无需人工介入。

适用规模：1 万–10 万行代码。示例工程 `Landing_Android`：离线背单词 App（Compose + Room + Media + DataStore + 7552 个发音音频）。

---

## 1. 整体流程

```
scan    扫描（程序）     源码清单、资源组 → .phoenix/inventory/
shots   截图子会话       每张截图一个短会话，只写 FuncSpec/pages_images/Screenshot_N_intro.md
spec    一个主会话       读完清单里的源码（不读图片），写 FuncSpec 概要 + DevSpec/V1.md…
versions 按版本循环      B 迁移 → C 测试（TestSpec / TestReport）→ B 修复 → 交接包 → 下一版本
```

文档只概括页面、组件、功能、资源和涉及的文件，用来引导开发去读源码。开发迁移的是资源和代码，不是把文档翻译成代码。

| 智能体 | 职责 | Skill |
|---|---|---|
| A-shot | 每张截图一个会话，写一页界面说明。主会话不读图片 | 无 |
| A-spec | 一个会话读完全部必读源码，写 FuncSpec 与 DevSpec。未读完的文件由编排器退回补读 | 无 |
| B | 每个版本一个会话：按 DevSpec 迁移代码与资源、lint、编译、写台账、按测试报告修复 | 固定 8 个 |
| C-Planner | 按 DevSpec 验收标准写 TestSpec，维护 App 状态，逐个派发用例，写 TestReport | 无 |
| C-Runner | 短生命周期子会话，用 devecocli 看布局、用 hdc 操作模拟器，给出判定 | 无 |

### 设计要点

- **工具极简**：所有角色只用内置 `read / write / edit / bash`；唯一的自定义工具是 C-Planner 的 `run_runner`（在进程内派生 Runner 子会话）。
- **少交接**：功能说明和版本规划由同一个会话完成，避免多分片、多角色来回传递卡片。截图单独处理，是因为把图片读进主会话太贵。上千个资源文件仍聚合为资源组（`RG-xxx`），文件名不进入上下文。
- **无硬编译门禁**：B 自行执行 `devecocli check lint` / `devecocli build`；编排器只做轻量自检（台账覆盖、资源数量、hap 是否为本版本新产物）。
- **安卓工程只读**：扫描时为安卓目录建立 sha1 基线与备份，每个阶段结束后校验，若被修改则自动还原并通知 B。
- **测试由 LLM 判定**：用例用自然语言编写，Runner 结合 `devecocli ui layout`（简化布局）和截图判断结果；失败不终止，尽量一轮暴露全部问题。
- **断点续跑**：`.phoenix/state/pipeline.json` 记录阶段和版本进度，中断后再次 `run` 即从断点继续。
- **Token 计量**：每条 assistant 消息的 input / output / cache / cost 写入 `.phoenix/state/usage.jsonl`。B 仍是每个版本一个新会话，阅读 `.phoenix/handoff/VN.md`。

### B 的 8 个固定 Skill（位于 `skills/`）

`hmos-arkui-develop-skill`、`hmos-one-sdk-skill`、`hmos-arkts-knowledge-retriever`、`hmos-arkui-knowledge-retriever`、`hmos-arkts-syntax-checker`、`hmos-arkui-mvvm-pattern`、`hmos-arkui-statemgt-migration`、`hmos-arkui-longtake-transition`。

Git 完整保留这 8 个 Skill 的说明、参考资料与脚本，以保证克隆后依赖齐全；另外保留 `skills/deveco-cli/` 的 CLI 使用说明，当前未加入角色的自动装配列表。其余本地 Skill 由 `.gitignore` 忽略；以后增加装配项时，需要同步调整 `src/agents/factory.ts` 和 `.gitignore`。本地已有文件不受忽略规则影响。

A、C 不装配 Skill。所有会话都不加载用户目录下的 AGENTS.md、扩展和提示模板，保证行为可复现。

---

## 2. 环境要求

| 依赖 | 说明 |
|---|---|
| Node.js ≥ 22 | 运行编排器与校验脚本 |
| Pi 模型凭证 | 在 `~/.pi/agent/` 下配置（API Key 或 `models.json`），所用模型在 `phoenix.config.json` 中指定 |
| DevEco CLI（`devecocli`） | B 用来创建工程、lint、编译、查文档 |
| `hdc` | 安装 hap、启动 App、`uitest uiInput` 交互与截图；需在 PATH 中 |
| HarmonyOS 模拟器或真机（API 24） | 例如 Pura 90 模拟器（`127.0.0.1:5555`） |

```bash
npm install
```

---

## 3. 快速开始

1. 新建工作区目录 `workspace/<项目名>/`，把安卓工程和截图（可选）放进去，例如 `workspace/Landing/Landing_Android/`、`workspace/Landing/Android_images/`。鸿蒙工程会由 B 创建在同一目录下（`workspace/Landing/Landing_HarmonyOS/`）。
2. 编辑 `phoenix.config.json`（见第 5 节）。
3. 启动模拟器，确认 `hdc list targets` 能看到设备。
4. 运行：

```bash
npx tsx src/cli.ts scan                 # 只扫描，不调用模型
npx tsx src/cli.ts run --until spec     # 扫描、截图说明、功能文档和版本规划
npx tsx src/cli.ts run                  # 完整流程（自动跳过已完成部分）
```

### CLI 命令

| 命令 | 说明 |
|---|---|
| `scan` | 扫描安卓工程，写入 `.phoenix/inventory/`，建立安卓目录只读基线 |
| `run [--until <阶段>] [--version V1]` | 运行流水线；`--until` 在指定阶段后停止；`--version` 只跑某个版本 |
| `resume` | 同 `run` |
| `reset <阶段>` | 将该阶段及之后的阶段标记为未完成，再执行 `run` 即重跑（保留已有产出） |
| `clean [阶段] [--dry-run]` | 删除该阶段及之后的产出、会话记录和用量记录并重置状态（默认 `shots`）；`--dry-run` 只列出将删除的内容。安卓工程、截图、安卓基线不会动 |
| `status` | 查看阶段和版本进度 |
| `usage` | 生成 Token 用量报告 `.phoenix/state/usage.md` |
| `guard` | 校验安卓目录未被修改（被修改则自动还原） |

阶段名：`scan`、`shots`、`spec`、`versions`。所有命令都可以加 `--config <路径>` 指定配置文件。

---

## 4. 工作区产物

每个项目对应一个工作区 `workspace/<project>/`，所有智能体以它为工作目录。安卓工程、截图与生成的鸿蒙工程都直接放在该目录下：

```
workspace/Landing/
├─ Landing_Android/          安卓工程（用户放入，只读）
├─ Android_images/           安卓截图（用户放入，可选）
├─ Landing_HarmonyOS/        生成的鸿蒙工程（B 在 V1 创建）
├─ FuncSpec/                 功能概要：list.md、pages_images/、pages/、overview.md、navigation.md、api.md、resource.md
├─ DevSpec/                  V1.md、V2.md、V3.md……版本个数由规划会话决定
├─ TestSpec/                 与 DevSpec 一一对应的测试用例
├─ TestReport/               与 DevSpec 一一对应的测试结果（只有这些 .md）
├─ TestImages/               测试截图，按版本分子目录（TestImages/V1、TestImages/V2……）
└─ .phoenix/                 任务配置、进度、对话历史
   ├─ inventory/             扫描结果（资源组、清单、依赖）
   ├─ state/                 pipeline.json、usage.jsonl、台账、安卓基线
   ├─ handoff/               版本交接包
   ├─ ui-map/                Runner 维护的页面元素坐标
   ├─ sessions/              每个会话的 Pi JSONL
   └─ scripts/               校验脚本（目录链接）
```

---

## 5. 配置 `phoenix.config.json`

| 字段 | 说明 |
|---|---|
| `project` / `workspaceRoot` | 工作区名与根目录，工作区为 `<workspaceRoot>/<project>` |
| `input.androidDir` / `input.screenshotsDir` | 工作区内的安卓工程目录名、截图目录名（可选）；写工作区外的路径时会以目录链接方式挂入工作区 |
| `harmony` | `projectDir`（工作区内的鸿蒙工程目录名，默认 `<project>_HarmonyOS`）、`appName`、`bundleName`、`apiLevel`（24）、`stateMgmt`（V2） |
| `device.serial` | 设备 serial；为空时取 `hdc list targets` 的第一个 |
| `models.*` | 各角色模型，格式 `provider/modelId`：`vision`（截图说明）、`analystDoc`（FuncSpec/DevSpec）、`migrator`、`testPlanner`、`testRunner` |
| `scan.exclude` | 扫描排除的 glob（如 `**/build/**`、`**/src/test/**`） |
| `analyst.mapConcurrency` | 截图说明的并发会话数 |
| `analyst.maxReadFollowUps` | 主会话结束后，未读源码的补读次数 |
| `plan.versionLocMin` / `versionLocMax` | 每个版本的安卓代码行数范围；总量 < 3 万行时下限自动降为 1500 |
| `migrator.maxFixRounds` | 测试↔修复最多轮次；超过则标记 `DONE_WITH_ISSUES` 并继续下一版本 |
| `migrator.maxCheckFollowUps` | 轻量自检失败后的追问次数 |
| `migrator.compaction` | B 会话的自动压缩参数 |
| `tester.maxStepsPerCase` / `runnerTimeoutSec` | 单用例最大步数 / Runner 超时 |
| `tester.regressionSetSize` | 回归集用例上限 |
| `tester.gate` | 版本通过门槛：`p0` 通过率（默认 1.0）、`p1` 通过率（默认 0.9） |

---

## 6. 代码结构

```
src/
├─ cli.ts                       命令行入口
├─ config.ts                    配置类型、工作区路径、目录链接初始化
├─ scanner/                     扫描：manifest / gradle 解析、资源分组
├─ agents/
│  ├─ factory.ts                createRoleSession：固定提示词 + 固定 Skill + 持久化会话 + 用量记录
│  ├─ analyst.ts                截图说明 + 单个主会话写 FuncSpec / DevSpec，并检查阅读完整性
│  ├─ migrator.ts               B：版本实现、修复、轻量自检、安卓只读守卫
│  ├─ tester.ts                 C-Planner：测试轮次、通过门槛
│  └─ prompts.ts                提示词模板渲染
├─ tools/run-runner.ts          唯一自定义工具 run_runner（派生 C-Runner 子会话）
├─ extensions/read-tracker.ts   记录 read / cat / sed 等读取行范围，计算覆盖率
├─ orchestrator/                pipeline、version-loop、handoff、state-store、usage、android-guard
├─ prompts/                     各角色系统提示词（a-shot.md、a-spec.md、b-migrator.md、c-planner.md、c-runner.md）
└─ util/                        文件与进程工具

scripts/                        智能体通过 bash 调用的脚本
├─ check-version.js             版本自检：DevSpec 源文件是否入台账、hap 是否新编译
├─ ui.js                        设备截图（snapshot_display → jpeg）
└─ usage-report.js              Token 用量报告

skills/                         鸿蒙 Skill（B 只装配其中 8 个）
docs/plan/                      系统设计文档（00-总览 … 06-工程结构与实施路线）
```

### 设备操作速查（C-Runner 通过 bash 使用）

```bash
devecocli ui layout --device <serial>              # 当前 App 窗口的简化布局：类型 [l,t,r,b] "文本" 标志
node .phoenix/scripts/ui.js shot <serial> TestImages/V1/TC-V1-001-s1.jpeg
hdc -t <serial> shell uitest uiInput click <x> <y>   # 另有 doubleClick / longClick / swipe / fling / inputText / keyEvent
```

---

## 7. 常见问题

- **模型找不到**：`models.*` 必须是 Pi 注册表中存在的 `provider/modelId`，并在 `~/.pi/agent/` 配好凭证。
- **找不到设备**：先启动模拟器，`hdc list targets` 有输出后再运行；或在 `device.serial` 中写死。
- **某阶段结果不满意**：修改提示词（`src/prompts/`）或配置后执行 `clean <阶段>`（从头重写）或 `reset <阶段>`（保留旧产出、只补缺），再 `run`。例如按新模板重写文档：`clean shots` 后 `run --until spec`。
- **只想重跑一个版本**：`run --version V3`（需先把该版本状态重置，或删除 `.phoenix/state/pipeline.json` 中对应条目）。
- **安卓工程被改动**：`guard` 命令会对比基线并从 `.phoenix/state/android-backup` 自动还原。
- **查看运行过程**：所有会话的工具调用、模型回复（耗时、token）、重试、压缩都追加到 `.phoenix/state/activity.log`，可用 `Get-Content .phoenix\state\activity.log -Wait -Tail 50` 实时跟踪；完整对话在 `.phoenix/sessions/<角色>/<会话>/*.jsonl`。
- **查看 Token 花费**：`usage` 生成 `.phoenix/state/usage.md`，按角色、版本、阶段统计。

详细设计见 `docs/plan/`。
