# dsh-mmd-sandbox

**DeepSeek Harness（DSH）的 MMD（魅魔岛）沙盒角色卡开发工具与工作台。**

面向 MMD 新版沙盒聊天页（`chatVersion: 1`），在一个项目目录里统一管理人设、开场白、世界书、SBK 状态栏/界面规则、外链资产与可选内容库，并内置构建、静态门禁、隔离预览、CDP 浏览器 UI 测试和浏览器工作台。

## 核心能力

- **项目脚手架（`mmd_init`）**：在 `<workspace>/projects/<slug>/` 生成标准项目骨架、默认 SBK 配置与运行时。
- **确定性构建（`mmd_build`）**：注入人设与开场白、按 schema 校验并渲染内容视图、展开 `@资产名` 与 `{{asset:名}}`、按需装配 SBK 3.0 36 模块运行时（支持 `"auto"` 按 `modes` 与声明式 `components` 推导并补齐依赖闭包），产出 `.mmd/persona.txt`、`.mmd/worldbook.json`、`.mmd/regex.json` 及 SHA-256 指纹、规则 18k 字节余量统计（`ruleSizes`）与规则变更摘要。
- **静态门禁（`mmd_check`）**：校验平台字段上限、世界书结构、资产与内容库、V8 脚本语法编译、`[data-host]` 宿主 CSS 过滤约束以及官方校验器 `validate.py`；支持 `publish=true` 核算公开发布固定传输字数（2000–15000）、开场白下限（≥200）及 v3.5 发布合规扫描，输出统一结构化 `problems`（`origin` + `code`）。
- **宿主弹窗换肤（`mmd_host_style`）**：内置 21 个开放 `[data-host]` 根分组目录与 9 根 / 21 根平铺 CSS 脚手架（`templates/host-styles/`），构建期严格校验并生成独立 `sbk-host-css`，工作台提供可视化编辑器与预览顶栏 21 根弹窗切换器。
- **发布信息与分区管理（`mmd_publish`）**：管理 `src/publish.json`（标题与简介各 ≤140 字符、53 个官方 v3.5 分区与六大敏感分区高亮、NSFW 默认 / SFW 隔离提醒、自定义标签、原创属性、本地封面上传 `src/cover.<ext>` 与最多 5 条「开场选项」），支持合规检查与一键生成可粘贴的发布清单。
- **v2 整卡导出（`mmd_export`）**：零外部依赖将已构建产物打包为标准 Character Card V2 `.mmd/card-v2.json` 与嵌入 `chara` tEXt 块的 `.mmd/card-v2.png`（写入 `alternate_greetings`，自动将本地 JPEG / WebP / GIF 首帧转码为静态 PNG 写入整卡，内置 PNG 往返解码自检）。
- **沙盒隔离预览（`mmd_preview`）**：生成顶层预览页并在工作台全屏打开（支持「桌面 / 手机 390」视口与 21 个 `[data-host]` 宿主弹窗切换），以 CSP `sandbox`（不含 `allow-same-origin`）与内存 storage shim 隔离；自动渲染封面背景、顶栏头像/真实标题、真实简介与「开场选项」，并向 `sdk.role.get()` 注入真实名称与头像；源码变更自动重建，构建失败返回 `409` 不复用旧预览。
- **内置 CDP UI 测试（`mmd_ui_test`）**：零第三方依赖，直连本机 Edge / Chrome / Chromium 执行 `src/tests/ui.json` 数据驱动测试计划（缺省跑 smoke，支持 `waitForVisible` / `waitForStable` 等显隐与动画稳定等待及相近选择器提示），收集控制台/页面/网络异常并落盘截图到 `.mmd/test/`（自动镜像至 `.mmd/test/latest/`）。
- **Schema 内容库（`mmd_content`）**：卡可自主声明 `content.schema.json`（类型、字段、集合、单例、引用、自由 `tags`、视图注入），支持分页投影过滤、拖拽/索引排序、JSON Merge Patch / RFC 6901 Pointer 与 `dryRun`。
- **外链资产表（`mmd_asset`）**：统一登记外链 / data URL（支持单条 `put`/`delete`、自由 `tags` 与有序 `groups`），作为地址唯一真源；构建不自动塞规则，按需生成 `{{art:名}}` 候选规则。
- **浏览器工作台（`/mmd/`）**：集成在 DSH 会话页「MMD 沙盒」标签与左侧栏，可视化编辑发布信息（含 MMD 首页暗色卡片实时预览与本地封面上传/拖拽）、人设、开场白、世界书、内容库、场景规则 / 宿主换肤 `[data-host]` / SBK 基座配置、白名单文件与资产，并支持一键构建、检查、预览、v2 整卡导出与产物下载。

## 快速开始

在空白工作区中加载内置 Skill `mmd-sandbox-dev` 后，直接向模型说明需求：

> 用 mmd-sandbox-dev 做一张雨夜便利店店员卡，冷淡但心软。

或者按工具顺序手动执行：

```text
mmd_init(slug="rainy-store", name="雨夜便利店")
mmd_build(slug="rainy-store")
mmd_check(slug="rainy-store", build=true)          # 公开发布前加 publish=true
mmd_preview(slug="rainy-store")
mmd_ui_test(slug="rainy-store")                    # 有可见交互时
```

## 项目结构

```text
<workspace>/
└─ projects/<slug>/
   ├─ project.json             元信息、强调色与可选内容库声明
   ├─ src/persona.txt          人设（≤10000 字符）
   ├─ src/beginning.txt        第一句话 / 开场白（≤4000 字符；公开 ≥200）
   ├─ src/worldbook.json       独立世界书（单条 ≤3000 字符，标题 ≤20）
   ├─ src/publish.json         发布信息：标题、简介（各 ≤140）、分区、标签与原创属性
   ├─ src/sbk.config.json      SBK 状态栏、选项栏、组件声明、主题、宿主换肤与场景规则
   ├─ src/sbk/                 SBK 3.0 运行时（36 模块，构建自动补缺并按装配裁剪）
   ├─ src/styles/              可选：`[data-host]` 宿主弹窗换肤平铺 CSS
   ├─ src/rules/               可选：大规则的 @file: 源文件
   ├─ src/artwork.json         外链资产表与可选有序资产组
   ├─ src/presets/             用户主题预设
   ├─ src/tests/               可选：UI 测试计划（src/tests/ui.json）
   ├─ src/content.schema.json  可选：内容库 schema
   ├─ src/content.json         可选：内容库数据
   ├─ src/views/               可选：内容库视图（.mjs/.js/.html/.txt/.css）
   └─ .mmd/                    构建与测试产物（不进 git，不要手改）
```

## 工具一览

| 工具               | 职责                                                                 |
| ---------------- | ------------------------------------------------------------------ |
| `mmd_init`       | 创建新角色卡项目骨架                                                         |
| `mmd_project`    | 项目列表、摘要、正文分页读取、规则列表/读取/试跑/修改                                       |
| `mmd_build`      | 构建三产物，返回指纹、`ruleSizes`（18k 余量）、`ruleDiff` 与 SBK 装配清单             |
| `mmd_check`      | 静态门禁检查（可选 `build=true` 与 `publish=true`）                           |
| `mmd_preview`    | 生成并返回沙盒隔离预览地址与稳定选择器                                                |
| `mmd_ui_test`    | 通过本机 Chromium CDP 运行数据驱动 UI 测试与截图（输出同步至 `.mmd/test/latest/`） |
| `mmd_content`    | Schema 内容库结构、记录集合、单例补丁与校验                                          |
| `mmd_worldbook`  | 世界书条目摘要、读写、关键词设置与死触发词检查                                            |
| `mmd_asset`      | 资产过滤、分组、单条增删改、有序组设置与按需生成 `{{art:名}}` 规则                            |
| `mmd_publish`    | 标题、简介（各 ≤140）、v3.5 官方分区/敏感分区、自定义标签与合规门禁                            |
| `mmd_export`     | 打包导出标准 Character Card V2（`.mmd/card-v2.json` 与 `.mmd/card-v2.png`） |
| `mmd_host_style` | 21 个开放 `[data-host]` 宿主弹窗根目录查询、平铺 CSS 换肤脚手架生成、读写与严格校验              |

## 内置 Skill（`mmd-sandbox-dev`）

入口位于 [lib/skills/mmd-sandbox-dev/SKILL.md](lib/skills/mmd-sandbox-dev/SKILL.md)，按任务按需读取 `references/` 下的专题手册：

| 手册 | 内容 |
| --- | --- |
| `creation.md` | 题材策划、首页卖点与设定预算、标签人设格式、指代规范、去小说化与符号边界、行为准则与关系档位、通用治 AI 腔清单、开场白与开场选项（`openings`） |
| `compliance.md` | 魅魔岛公开发布合规（v3.5）、NSFW 默认 / SFW 隔离机制、六大敏感分区与内容/素材红线、有效设定字数口径 |
| `worldbook.md` | 独立世界书结构、常驻/关键词触发与固定传输预算统计 |
| `sbk.md` / `custom-ui.md` | SBK 3.0 36 模块基座与 `schema`/`choices`/13 大 `components.*` 精确字段契约，以及脱离模板的自研界面/全屏 AVG/音频/3D 配方 |
| `platform.md` / `platform-ui.md` | 平台入口、脚本执行约束、事件时序、SDK 34 能力与存档；以及 DOM、62 净化白名单、协议剥壳、CSS 变量、21 `[data-host]` 换肤与 CSP |
| `regex.md` / `artwork.md` / `content.md` | 6 键上限与正则引擎、规则写法/外置/试跑，外链资产单一引用与 Schema 内容库 |
| `quality.md` / `testing.md` | 构建、静态门禁、预览调试、双路线交付与 CDP UI 测试计划 DSL |

## 文档导航

- [安装与配置](docs/install.md) — 安装到 DSH profile、工作区与依赖说明
- [项目与构建](docs/project.md) — 目录规范、构建报告、错误分类、SBK 装配、资产与 UI 测试
- [工作台指南](docs/workbench.md) — 浏览器工作台功能、快捷键与预览说明
- [安全模型](docs/security-model.md) — 本地 HTTP 鉴权、工作区白名单、预览隔离与信任边界
- [常见问题与排错](docs/troubleshooting.md) — 构建、预览、UI 测试与鉴权排错

## 环境依赖

- **DeepSeek Harness**（`>=0.2.2-rc.1`，以 bundle 形式加载）
- **Node.js ≥ 20**（使用 `mmd_ui_test` 需要 **Node.js ≥ 22** 的全局 `WebSocket`）
- **Python 3**（自动探测 `py -3` / `python3` / `python`，供构建、校验与预览脚本使用）
- **Edge / Chrome / Chromium**（仅 `mmd_ui_test` 需要，可用 `MMD_BROWSER_PATH` 指定）

## 许可与声明

MIT 许可，见 [LICENSE](LICENSE)。第三方运行时与脚本归属见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
