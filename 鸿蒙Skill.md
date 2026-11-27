# 鸿蒙 Skill 分类介绍

本目录收录当前环境中的鸿蒙（HarmonyOS）相关 Skill，共 **48** 个。按用途分为 7 类：开发基础、多设备适配、系统 Kit、元服务与 ASCF、上架与 AGC、测试、故障诊断与内存稳定性。

路径均相对于 `~/.cursor/skills/`。

---

## 1. ArkTS / ArkUI 开发基础（10）

写页面、查语法、查 API、改架构、做视觉还原时使用。

### 1.1 hmos-arkui-develop-skill

写或修改 `.ets`、把 TypeScript 迁到 ArkTS、搭建 ArkUI 页面时必须先加载。覆盖 ArkTS 语法禁区、空安全、`struct` / `@Component` 约束、V1/V2 状态管理、渲染控制、API 参数和界面质量。

路径：`hmos-arkui-develop-skill/SKILL.md`

### 1.2 hmos-one-sdk-skill

写第一个 `@kit.*` 导入前必须加载。提供 25 个 Kit（Account、Media、Network、Scan、Location、Push 等）的已核对 API 签名、导入路径、错误码、权限和示例。编译报错（命名空间、导出成员、类型不匹配）时，先用本 Skill 再改代码。

路径：`hmos-one-sdk-skill/SKILL.md`

### 1.3 hmos-arkts-knowledge-retriever

纯 ArkTS（非界面）和 ArkTS API 的检索层。写、审、测、跑、调试 ArkTS 时，用仓库内语言指南、API 参考和 linter 文档作依据，覆盖语法限制、模块与成员查询、公共库用法和可运行示例。

路径：`hmos-arkts-knowledge-retriever/SKILL.md`

### 1.4 hmos-arkui-knowledge-retriever

ArkUI 知识检索层。按问题路由到 ArkTS 声明式或 NDK（C-API）知识库，只检索、不改代码。用于查 API 与版本、核对组件和装饰器、排查编译错误码与运行时异常、对比状态管理 V1/V2、查询 Native / C-API。

路径：`hmos-arkui-knowledge-retriever/SKILL.md`

### 1.5 hmos-arkts-syntax-checker

检查并修复 ArkTS 语法错误，并自动构建项目。用于编译、修编译错误、生成 HAP / App 产物。包含静态检查、自动修复、按 P0/P1/P2 分级重试，以及构建产物定位。

路径：`hmos-arkts-syntax-checker/SKILL.md`

### 1.6 hmos-arkts-deprecated-interface-checker

检查项目里已废弃的 SDK 接口并给出修复建议。用于清理废弃 API、升级 API 版本和静态质量检查，输出迁移方案、优先级和代码示例。

路径：`hmos-arkts-deprecated-interface-checker/SKILL.md`

### 1.7 hmos-arkui-mvvm-pattern

ArkUI 的 MVVM 分层。用于规划 Model / ViewModel / View、目录和数据流，把逻辑从视图中移出，整理混乱的状态管理，或把已有项目改成 MVVM。

路径：`hmos-arkui-mvvm-pattern/SKILL.md`

### 1.8 hmos-arkui-statemgt-migration

把 ArkUI 状态管理从 V1 迁到 V2。覆盖 `@Component`、`@State`、`@Prop`、`@Link`、`@Observed`、`@ObjectLink`、`@Provide`、`@Consume`、`@Watch`、`@Reusable`，以及 LocalStorage / AppStorage / PersistentStorage / Environment，并把 ForEach / LazyForEach 迁到 Repeat，处理 `animateTo` 与 V1/V2 混用。

路径：`hmos-arkui-statemgt-migration/SKILL.md`

### 1.9 hmos-arkui-longtake-transition

为一镜到底、页面跳转、Navigation 转场、卡片展开、图片预览等连续转场生成实现。提到 ezcustomtransition、自定义 NavContentTransition、沉浸式转场时使用。

路径：`hmos-arkui-longtake-transition/SKILL.md`

### 1.10 hmos-design-visual-mobile

按 HarmonyOS Design Token 和组件模板，把设计稿或截图还原成高保真移动端 HTML 页面。用于视觉还原和高保真鸿蒙风格页面。

路径：`hmos-design-visual-mobile/SKILL.md`

---

## 2. 多设备适配（7）

折叠屏、窗口尺寸、安全区、输入方式、方向和硬件差异。入口 Skill 负责分流，其余按场景加载。

### 2.1 hmos-multidevice-scenario-entry

多设备适配总入口。需求还分不清属于窗口尺寸、折展、避让区、交互、方向还是硬件时，先用它按阶段和场景分流。

路径：`hmos-multidevice-scenario-entry/SKILL.md`

### 2.2 hmos-multidevice-screen-window-size

屏幕与窗口尺寸适配。覆盖分屏与多窗口、平行视界与分栏、断点与 GridRow / GridCol、窗口尺寸监听、组件自适应，以及手机、平板、2in1、穿戴、折叠屏上的截断、留白、溢出和错位。

路径：`hmos-multidevice-screen-window-size/SKILL.md`

### 2.3 hmos-multidevice-fold-state

折叠设备适配。覆盖折展状态检测、悬停分屏、折痕避让、折叠连续性、多折形态（F/M/G）以及内外屏比例差异。

路径：`hmos-multidevice-fold-state/SKILL.md`

### 2.4 hmos-multidevice-avoid-areas

避让区适配。覆盖安全区扩展、状态栏和导航栏避让、挖孔与刘海、沉浸式全屏，以及软键盘遮挡。

路径：`hmos-multidevice-avoid-areas/SKILL.md`

### 2.5 hmos-multidevice-interaction-methods

多输入适配。统一触摸、鼠标、键盘、手写笔的事件，并实现悬停、右键菜单、焦点导航、快捷键、手写板和压感。

路径：`hmos-multidevice-interaction-methods/SKILL.md`

### 2.6 hmos-multidevice-natural-orientation

屏幕方向与旋转。覆盖 `setPreferredOrientation`、横竖屏、折叠屏与三折叠 G 态、`follow_desktop`、视频与短视频旋转、`module.json5` 方向配置和方向相关缺陷。

路径：`hmos-multidevice-natural-orientation/SKILL.md`

### 2.7 hmos-multidevice-hardware-access

硬件能力适配。覆盖相机选择、旋转与折叠姿态、`canIUse` / SysCap 检测、硬件降级，以及不同设备上的硬件行为差异。

路径：`hmos-multidevice-hardware-access/SKILL.md`

---

## 3. 系统 Kit 能力接入（14）

账号、广告、支付、推送、扫码、地图和实况窗。Push Kit 含 1 个主技能和 4 个子技能。

### 3.1 hmos-account-kit-quicklogin-client

华为账号一键登录客户端接入（原生 ArkTS）。覆盖匿名手机号获取、一键登录组件、登录页跳转和失败 Toast。

路径：`hmos-account-kit-quicklogin-client/SKILL.md`

### 3.2 hmos-ads-kit-access

Ads Kit 广告接入。覆盖横幅、原生、激励、插屏、开屏、贴片六种形式，以及 OAID、场景识别、植入决策和广告错误排查。

路径：`hmos-ads-kit-access/SKILL.md`

### 3.3 hmos-payment-kit-huawei-payment-integration

华为 / 鸿蒙支付接入与排障。覆盖基础支付、签约代扣、平台合单、回调验签、沙盒联调，以及 Spring Boot 服务端和 ArkTS 客户端。

路径：`hmos-payment-kit-huawei-payment-integration/SKILL.md`

### 3.4 hmos-push-kit

Push Kit 主技能，只做路由，不直接生成场景代码。用于接入推送、获取 Token、配置推送服务和开通场景化消息；按意图转到 Token、通知、后台消息或 VOIP 子技能。

路径：`hmos-push-kit/SKILL.md`

### 3.5 hmos-push-kit-token

获取 Push Token。用于首次集成推送、编写 `getToken`，或 Token 获取失败（如错误码 1000900010）。通知、VOIP、后台消息接入前会先检查 Token。

路径：`hmos-push-kit/hmos-push-kit-token/SKILL.md`

### 3.6 hmos-push-kit-notification

发送通知消息。用于接入通知、配置样式与点击动作、前台接收推送。未接入 Token 时会先引导到 Token 技能。

路径：`hmos-push-kit/hmos-push-kit-notification/SKILL.md`

### 3.7 hmos-push-kit-background

后台消息。用于进程不在前台时接收消息、静默更新数据和把消息缓存到数据库。

路径：`hmos-push-kit/hmos-push-kit-background/SKILL.md`

### 3.8 hmos-push-kit-voip

应用内通话（VOIP）推送。用于语音 / 视频来电通知和呼叫接听界面，包含 VoipCallService、CalleePage、CallComponent 等完整流程。

路径：`hmos-push-kit/hmos-push-kit-voip/SKILL.md`

### 3.9 hmos-scan-kit-defaultscan

Scan Kit 默认界面扫码。不需要自定义相机预览、闪光灯、变焦、对焦时优先使用。

路径：`hmos-scan-kit-defaultscan/SKILL.md`

### 3.10 hmos-scan-kit-customscan

Scan Kit 自定义界面扫码。需要完全自定义相机预览，以及闪光灯、变焦、对焦时使用。

路径：`hmos-scan-kit-customscan/SKILL.md`

### 3.11 hmos-map-kit-map-creation

Map Kit 地图创建。用于展示地图、添加标记、绘制图形、管理覆盖物交互和控制相机。

路径：`hmos-map-kit-map-creation/SKILL.md`

### 3.12 hmos-map-kit-poi-search

Map Kit 位置搜索与 POI。用于关键字搜索、周边检索、地点详情、地理编码和逆地理编码。

路径：`hmos-map-kit-poi-search/SKILL.md`

### 3.13 hmos-map-kit-route-planning

Map Kit 路径规划。用于路径规划、批量算路和轨迹纠偏。

路径：`hmos-map-kit-route-planning/SKILL.md`

### 3.14 hmos-live-view-kit-build-location

实况窗（Live View）代码生成。支持创建、更新、停止实况窗，覆盖即时配送、打车、排队、计时、航班、高铁、共享租赁、运动锻炼、导航九个场景。

路径：`hmos-live-view-kit-build-location/SKILL.md`

---

## 4. 元服务与 ASCF（4）

免安装元服务，以及把 Taro / uni-app 迁到 ASCF。

### 4.1 hmos-atomicservice-assistant

构建元服务（Atomic Service）。用于创建或改造元服务、`@atomicservice` 报错、隐私托管、可信域名、静默登录、鸿蒙支付、包体积、AtomicServiceEnhancedWeb 与 ArkWeb、Navigation 分包、睫毛图标、ICP 备案和上架被拒。

路径：`hmos-atomicservice-assistant/SKILL.md`

### 4.2 hmos-ascf-assistant

ASCF 工具链开发元服务。项目含 `ascf` / `ascf_src`、要做元服务页面和平台能力（登录、隐私、授权、支付、分享、web-view、定位），或适配 HarmonyOS 4 及以下元服务时使用。Taro / uni-app 转换会再转到对应子技能。

路径：`hmos-ascf-assistant/SKILL.md`

### 4.3 hmos-ascf-convert-taro

把 Taro（React / Vue）项目适配或迁移为 ASCF 元服务。包含环境、项目配置、`package.json` 脚本、常见问题和发布流程。

路径：`hmos-ascf-convert-taro/SKILL.md`

### 4.4 hmos-ascf-convert-uniapp

把 uni-app 项目适配为 ASCF 元服务（MP-HARMONY）。覆盖 HBuilderX 与 CLI、常见问题和上架审核。

路径：`hmos-ascf-convert-uniapp/SKILL.md`

---

## 5. 上架、审核与 AGC（2）

提交应用市场之前的元数据审查，以及 AppGallery Connect 操作。

### 5.1 app-metadata-audit-skill

提交 AGC 前，按华为应用市场规范审查名称、描述、关键词、隐私链接等元数据，减少因低级错误被拒。

路径：`app-metadata-audit-skill/SKILL.md`

### 5.2 hmos-connect-api-cli-skill

用内置 `connect-api-cli` 操作 AppGallery Connect。覆盖登录、创建应用或元服务、查询 App ID、上传包、发布审核、邀请 / 公开测试、证书与 Profile、ACL、域名，以及 `assembleApp` / `assembleHap` 和真机 `hdc` 安装。

路径：`hmos-connect-api-cli-skill/SKILL.md`

---

## 6. 测试（2）

### 6.1 hmos-local-test

模块 Local Test（ArkTS / JS 单元测试）。支持运行、覆盖率，以及按模块、套件或单个用例限定范围。

路径：`hmos-local-test/SKILL.md`

### 6.2 hmos-instrument-test

模块 Instrument Test（ArkTS / JS 与 C++）。支持运行、覆盖率、ASan，以及按模块、套件或单个用例限定范围。

路径：`hmos-instrument-test/SKILL.md`

---

## 7. 故障诊断与内存稳定性（9）

API 错误、闪退、冻屏、句柄泄漏和各类内存泄漏。先按日志类型选技能，避免把 JS Crash、Native Crash 和 Freeze 混用。

### 7.1 hmos-apifault-analysis

API 调用失败、错误码（如 5400xxx、801、9200）以及 crash / freeze 日志的问题定位。输出错误码映射、根因候选和修改建议。

路径：`hmos-apifault-analysis/SKILL.md`

### 7.2 hmos-runtime-fix-skill

运行时崩溃修复入口。用于 ArkTS / JavaScript 闪退、未捕获异常、faultlog、hilog，以及编译成功但点击或启动后白屏、闪退。纯崩溃任务优先于大范围搜代码。

路径：`hmos-runtime-fix-skill/SKILL.md`

### 7.3 hmos-jscrash-analysis

JS Crash（ArkTS / JS 层闪退）分析。按 Reason、Error name、Error message、Error code 和堆栈定位，可用 SourceMap 反解混淆栈。确认为 OOM 且带有 rawheap / heapsnapshot 时，继续交给 JS 内存泄漏技能。

路径：`hmos-jscrash-analysis/SKILL.md`

### 7.4 hmos-cppcrash-analysis

CppCrash（Native 层崩溃）分析。依据信号、寄存器、Native 调用栈、符号和内存证据定位，覆盖 SIGSEGV / SIGABRT 等和 GWP-ASan。仅在确认是 Native Crash 后使用。

路径：`hmos-cppcrash-analysis/SKILL.md`

### 7.5 hmos-appfreeze-analysis

Freeze（冻屏 / 卡死 / ANR）分析。日志含 APPFREEZE、INPUT_BLOCK、LIFECYCLE_TIMEOUT、THREAD_BLOCK_6S 等时使用。先排除低内存、高负载、热限频，再看线程栈、Binder 和 EventHandler。

路径：`hmos-appfreeze-analysis/SKILL.md`

### 7.6 hmos-jsleak-analysis

JS / ArkTS 内存泄漏。分析 rawheap、heapsnapshot 和 Heap Cluster，支持多快照、版本对比，以及 GlobalHandler 关联 Native 堆栈。

路径：`hmos-jsleak-analysis/SKILL.md`

### 7.7 hmos-native-memleak-analysis

Native 内存泄漏。基于 sample、smaps、profiler 火焰图和 NMD 定位，覆盖 PSS、DMA、GPU 等内存持续增长。

路径：`hmos-native-memleak-analysis/SKILL.md`

### 7.8 hmos-memleak-analysis

上线前的静态内存泄漏检查。审查 ArkTS、JS、C/C++ 源码，重点是复杂 UI 生命周期和 NAPI 引用、生命周期同步。

路径：`hmos-memleak-analysis/SKILL.md`

### 7.9 hmos-fdleak-analysis

FD / 句柄泄漏。分析 `fd_leak`、`RESOURCE_OVERLIMIT` 日志，提取句柄类型、目录分布和 FdTrack 申请栈。

路径：`hmos-fdleak-analysis/SKILL.md`

---

## 数量核对

| 分类 | 数量 |
| --- | --- |
| ArkTS / ArkUI 开发基础 | 10 |
| 多设备适配 | 7 |
| 系统 Kit 能力接入 | 14 |
| 元服务与 ASCF | 4 |
| 上架、审核与 AGC | 2 |
| 测试 | 2 |
| 故障诊断与内存稳定性 | 9 |
| **合计** | **48** |

若把 Push Kit 的 4 个子技能并入主技能、只计 1 个推送技能，则系统 Kit 为 10 个，合计为 **44** 个。当前文件按独立 `SKILL.md` 计为 48 个。
