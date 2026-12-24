# dsh-mmd-sandbox

**MMD（魅魔岛）沙盒角色卡开发工作台与通用 MCP 服务** — 零第三方运行时依赖，原生支持 **通用 MCP 客户端**（Claude Desktop / Cursor / Windsurf 等）、**Antigravity（反重力）** 与 **DeepSeek Harness（DSH）** 三端接入。

面向 MMD 新版沙盒聊天页（`chatVersion: 1`），在一个项目目录里统一管理人设、开场白、世界书、SBK 3.0 状态栏/选项栏/交互组件、`[data-host]` 宿主弹窗换肤、外链资产与可选 Schema 内容库，并内置构建、静态门禁、隔离预览、CDP 真浏览器 UI 测试、v2 整卡导出与可视化浏览器工作台。

## 三端快速接入

| 宿主形态 | 启动 / 安装方式 | 获得能力 |
| --- | --- | --- |
| **通用 MCP 客户端**（Claude Desktop / Cursor / Windsurf / Cline 等） | `npx -y dsh-mmd-sandbox --root /path/to/workspace`（或全局命令 `mmd-sandbox-mcp`） | 14 个 MCP 工具 + 本地回环工作台 `/mmd/` |
| **Antigravity（反重力）** | `npm run install:antigravity -- --root /path/to/workspace` | 14 个 MCP 工具 + 侧边栏可视化工作台 MCP App + `mmd-sandbox-dev` Skill |
| **DeepSeek Harness（DSH）** | 加入 profile `dependencies` 与 `dsh.profile.bundles`（见 [安装与配置](docs/install.md)） | 12 个模型工具 + 会话页「MMD 沙盒」工作台 + `/` Skill |

> 详细配置与参数说明见 [安装与配置](docs/install.md)。

## 核心能力

- **项目脚手架（`mmd_init`）**：在 `<workspace>/projects/<slug>/` 生成标准项目骨架、默认 SBK 3.0 配置与运行时。
- **确定性构建（`mmd_build`）**：注入人设与开场白、按 schema 校验并渲染内容视图、展开 `@资产名` 与 `{{asset:名}}`、按需装配 SBK 3.0 36 模块运行时（支持 `"auto"` 按 `modes` 与声明式 `components` 推导并补齐依赖闭包；未打包 `theme.js` 时不注入无效 `theme` 载荷），产出 `.mmd/persona.txt`、`.mmd/worldbook.json`、`.mmd/regex.json` 及 SHA-256 指纹、规则 18k UTF-16 代码单元余量统计（`ruleSizes`）与规则变更摘要。
- **静态门禁（`mmd_check`）**：校验平台字段上限、人设与开场白误覆盖（`persona-equals-beginning`）、世界书结构、资产与内容库、V8 脚本语法编译、`[data-host]` 宿主 CSS 过滤约束以及官方校验器 `validate.py`；支持 `publish=true` 核算公开发布固定传输字数（2000–15000）、开场白下限（≥200）及 v3.5 发布合规扫描，输出统一结构化 `problems`（`origin` + `code`）。
- **宿主弹窗换肤（`mmd_host_style`）**：内置 21 个开放 `[data-host]` 根分组目录与 9 根 / 21 根平铺 CSS 脚手架（`templates/host-styles/`），完整适配实机 16 个常规 `--*` 与 15 个 `persona` `--lo*` 内联 CSS 变量（`!important` 覆盖）及 `model-setting`/`summary` 的 `.theme-dark` 浅色兼容，自动推导明暗/次级色板，工作台提供可视化编辑器与预览顶栏 21 根弹窗切换器。
- **SBK 3.0+ 交互组件基座**：36 模块按需裁剪，覆盖 6 套状态卡皮肤、7 套 WCAG 主题包、13 大声明式 `components.*`；选项栏（`ui-choices.js`）原生支持多分组行动块 `parseGroups`、通用 `[短标题=正文]` 行语法、`sendMode: "append"` 与吸底最新轮行动坞站 `choices.dock`；花名册（`ui-roster.js`）原生支持多皮肤立绘自动分组与按会话持久化切换。
- **发布信息与分区管理（`mmd_publish`）**：管理 `src/publish.json`（标题与简介各 ≤140 字符、53 个官方 v3.5 分区与六大敏感分区高亮、NSFW 默认 / SFW 隔离提醒、自定义标签、原创属性、本地封面上传 `src/cover.<ext>` 与最多 5 条「开场选项」），支持合规检查与一键生成可粘贴的发布清单。
- **v2 整卡导出（`mmd_export`）**：零外部依赖将已构建产物打包为标准 Character Card V2 `.mmd/card-v2.json` 与嵌入 `chara` tEXt 块的 `.mmd/card-v2.png`（写入 `alternate_greetings`，自动将本地 JPEG / WebP / GIF 首帧转码为静态 PNG 写入整卡，内置 PNG 往返解码自检）。
- **沙盒隔离预览（`mmd_preview`）**：生成顶层预览页并在工作台全屏打开（支持「桌面 / 手机 390」视口与 21 个 `[data-host]` 宿主弹窗切换），以 CSP `sandbox`（不含 `allow-same-origin`）与内存 storage shim 隔离；大封面 base64 仅内联 1 份并通过运行时同步复用，避免预览 HTML 膨胀；源码变更自动重建，构建失败返回 `409` 不复用旧预览。
- **内置 CDP UI 测试（`mmd_ui_test`）**：通过内置 CDP 客户端直连本机 Edge / Chrome / Chromium（支持 Windows 系统及用户目录、macOS、Linux PATH / Snap / Flatpak 自动探测）执行 `src/tests/ui.json` 数据驱动测试计划，收集控制台/页面/网络异常并落盘截图到 `.mmd/test/`（自动镜像至 `.mmd/test/latest/`）。
- **Schema 内容库（`mmd_content`）与外链资产表（`mmd_asset`）**：支持强类型集合/单例/视图注入、分页投影过滤、自由 `tags` 与有序 `groups`、单源 URL 展开。
- **可视化浏览器工作台（`/mmd/` & `mmd_workbench`）**：支持在浏览器、Antigravity 侧边栏 MCP App 或 DSH 会话页可视化编辑发布信息、人设、开场白、世界书、内容库、场景规则 / 宿主换肤 / SBK 配置、白名单文件与资产，并一键构建、检查、预览、导出 v2 整卡。

## 开发工作流

加载内置 Skill `mmd-sandbox-dev` 后，直接向模型说明需求：

> 用 mmd-sandbox-dev 做一张雨夜便利店店员卡，冷淡但心软。

或者按工具顺序手动执行：

```text
mmd_init(slug="rainy-store", name="雨夜便利店")
mmd_build(slug="rainy-store")
mmd_check(slug="rainy-store", build=true)          # 公开发布前加 publish=true
mmd_preview(slug="rainy-store")
mmd_ui_test(slug="rainy-store")                    # 有可见交互时
mmd_export(slug="rainy-store", format="all")       # 导出 card-v2.json 与 card-v2.png
```

### 纯文字卡和完全自研界面

新卡用 `mmd_init(slug="story", name="故事", sbk=false)`，从零规则、空世界书开始。工作台新建项目也可选择「纯文字 / 自研界面」。

已有卡先确认脚本不依赖 `SBK.*`，再用 `mmd_project(action="set_sbk", slug="story", assets=false)` 或在 `src/sbk.config.json` 设置 `"assets": false`。人设、开场白、自定义场景规则和宿主换肤保留。运行 `mmd_check(slug="story", build=true)`，核对 `runtimeModules=[]` 和实际规则数。无需世界书时保留 `{"entries":{}}` 即可。

## 项目结构

```text
<workspace>/
└─ projects/<slug>/
   ├─ project.json             元信息、强调色与可选内容库声明
   ├─ src/persona.txt          人设（≤10000 字符）
   ├─ src/beginning.txt        第一句话 / 开场白（≤4000 字符；公开 ≥200）
   ├─ src/worldbook.json       独立世界书（单条 ≤3000 字符，标题 ≤20）
   ├─ src/publish.json         发布信息：标题、简介（各 ≤140）、分区、标签与原创属性
   ├─ src/cover.<ext>          可选：本地封面（png/jpg/webp/gif/avif，≤12 MB）
   ├─ src/sbk.config.json      SBK 状态栏、选项栏、组件声明、主题、宿主换肤与场景规则
   ├─ src/sbk/                 SBK 3.0 运行时（36 模块，构建自动补缺并按装配裁剪）
   ├─ src/styles/              可选：`[data-host]` 宿主弹窗换肤平铺 CSS
   ├─ src/rules/               可选：大规则的 @file: 源文件
   ├─ src/artwork.json         外链资产表与可选有序资产组
   ├─ src/presets/             用户主题预设（7 套 WCAG 精选包）
   ├─ src/tests/               可选：UI 测试计划（src/tests/ui.json）
   ├─ src/content.schema.json  可选：内容库 schema
   ├─ src/content.json         可选：内容库数据
   ├─ src/views/               可选：内容库视图（.mjs/.js/.html/.txt/.css）
   └─ .mmd/                    构建、导出与测试产物（不进 git，不要手改）
```

## 工具一览（12 核心工具 + 2 MCP 专属工具）

| 工具 | 职责 |
| --- | --- |
| `mmd_init` | 创建新角色卡项目骨架 |
| `mmd_project` | 项目列表、摘要、正文分页读取、SBK 装配切换、规则列表/读取/试跑/修改 |
| `mmd_build` | 构建三产物，返回指纹、`ruleSizes`（18k 余量）、`ruleDiff` 与 SBK 装配清单 |
| `mmd_check` | 静态门禁检查（可选 `build=true` 与 `publish=true`） |
| `mmd_preview` | 生成并返回沙盒隔离预览地址与稳定选择器 |
| `mmd_ui_test` | 支持[偏好刷新、点击区域检查和截图比较](lib/skills/mmd-sandbox-dev/references/testing.md)，输出同步至 `.mmd/test/latest/` |
| `mmd_content` | Schema 内容库结构、记录集合、单例补丁与校验 |
| `mmd_worldbook` | 世界书条目摘要、读写、关键词设置与死触发词检查 |
| `mmd_asset` | 资产过滤、分组、单条增删改、有序组设置与按需生成 `{{art:名}}` 规则 |
| `mmd_publish` | 标题、简介（各 ≤140）、v3.5 官方分区/敏感分区、自定义标签与合规门禁 |
| `mmd_export` | 打包导出标准 Character Card V2（`.mmd/card-v2.json` 与 `.mmd/card-v2.png`） |
| `mmd_host_style` | 21 个开放 `[data-host]` 宿主弹窗根目录查询、实机内联变量换肤脚手架生成、读写与严格校验 |
| `mmd_workbench` | （MCP 专属）打开或定位本地可视化工作台面板与指定项目/页签 |
| `mmd_add_workspace` | （MCP 专属）动态登记额外的工作区根目录到本次 MCP 会话 |

## 内置 Skill（`mmd-sandbox-dev`）

入口位于 [lib/skills/mmd-sandbox-dev/SKILL.md](lib/skills/mmd-sandbox-dev/SKILL.md)，按任务按需读取 `references/` 下的专题手册：

| 手册 | 内容 |
| --- | --- |
| `creation.md` | 题材策划、首页卖点与设定预算、标签人设格式、指代规范、去小说化与符号边界、行为准则与关系档位、通用治 AI 腔清单、开场白与开场选项（`openings`） |
| `compliance.md` | 魅魔岛公开发布合规（v3.5）、NSFW 默认 / SFW 隔离机制、六大敏感分区与内容/素材红线、有效设定字数口径 |
| `worldbook.md` | 独立世界书结构、常驻/关键词触发与固定传输预算统计 |
| `sbk.md` / `custom-ui.md` | SBK 3.0 36 模块基座与 `schema`/`choices`/13 大 `components.*` 精确字段契约，以及脱离模板的自研界面/全屏 AVG/音频/3D 配方 |
| `platform.md` / `platform-ui.md` | 平台入口、脚本执行约束、事件时序、SDK 34 能力与存档；以及 DOM、62 净化白名单、协议剥壳、CSS 变量、21 `[data-host]` 实机内联变量换肤与 CSP |
| `regex.md` / `artwork.md` / `content.md` | 6 键上限与正则引擎、规则写法/外置/试跑，外链资产单一引用与 Schema 内容库 |
| `quality.md` / `testing.md` | 构建、静态门禁、预览调试、双路线交付与 CDP UI 测试计划 DSL |

## 文档导航

- [安装与配置](docs/install.md) — 通用 MCP / Antigravity / DSH 三端接入与依赖说明
- [项目与构建](docs/project.md) — 目录规范、构建报告、错误分类、SBK 装配、资产与 UI 测试
- [工作台指南](docs/workbench.md) — 浏览器工作台功能、快捷键与预览说明
- [安全模型](docs/security-model.md) — 本地 HTTP 鉴权、工作区白名单、预览隔离与信任边界
- [常见问题与排错](docs/troubleshooting.md) — 构建、预览、UI 测试与鉴权排错
- [变更日志](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [安全策略](SECURITY.md)

## 环境依赖

- **Node.js ≥ 20**（使用 `mmd_ui_test` 需要 **Node.js ≥ 22** 的全局 `WebSocket`）
- **Python 3**（自动探测 `py -3` / `python3` / `python`，供构建、校验与预览脚本使用）。截图比较需要 Pillow（`python -m pip install Pillow`）
- **Edge / Chrome / Chromium**（仅 `mmd_ui_test` 需要，可用 `MMD_BROWSER_PATH` 指定）
- **可选宿主**：DeepSeek Harness（`>=0.2.2-rc.1`，`@deepseek-ai/cordis` 为可选 peer 依赖）或 Antigravity / 任意 MCP 客户端

## 许可与声明

MIT 许可，见 [LICENSE](LICENSE)。第三方运行时与脚本归属见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
