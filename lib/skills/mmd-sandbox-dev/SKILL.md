---
name: mmd-sandbox-dev
description: 开发、修改、构建、校验和验收 MMD（魅魔岛）沙盒模式（chatVersion=1）的角色卡项目。新卡用 mmd_init，按需加载 knowledge，交付前跑 mmd_build / mmd_check / mmd_preview / mmd_ui_test。触发：MMD 沙盒、魅魔岛、角色卡、新建角色卡、世界书、SBK、状态栏、选项栏、导入正则、资产表、组件、分区标签、mmd_init、mmd_build、mmd_check、mmd_preview、mmd_ui_test、UI 测试。
---

# MMD 沙盒角色卡开发

这是插件自带的自包含手册。平台事实以 `knowledge/platform.md` 为准，公开发布合规以 `knowledge/compliance.md` 为准；工具的实际返回优先于记忆和示例。**不要一次读完所有 knowledge**，按下表只读当前步骤需要的那一篇。

## 0. 30 秒判断

| 你现在要做什么 | 先做什么 | 读什么 |
| --- | --- | --- |
| 从零做一张新卡 | `mmd_init` | 本文「从零建卡」+ `platform.md` §1–§2 |
| 改一张已有的卡 | `mmd_project action="inspect"` | 本文「改已有卡」 |
| 先设计内容，不急着写文件 | 定卡型、前提、关系与开场 | `knowledge/creation.md` |
| 公开发布、选分区标签、NSFW/SFW 合规 | 核对公开字数、敏感分区与红线 | `knowledge/compliance.md` |
| 加状态栏、选项、档案、CG、音乐、3D | 先定界面路线 | `knowledge/sbk.md` + `knowledge/components.md` |
| 加内容库、角色列表、记录表单 | 判断是否真的需要重复数据 | `knowledge/content.md` |
| 加图片、音频、视频 | 先登记资产，不要复制 URL | `knowledge/artwork.md` |
| 写/改正则、触发链、脚本 | 先看现有规则 | `knowledge/regex.md` |
| 写世界书 | 先定常驻/绿灯和预算 | `knowledge/worldbook.md` |
| 构建、预览或 UI 测试失败 | 先读 `ok` / `problems` / `failures` | `knowledge/quality.md`、`knowledge/testing.md` |

已有项目永远先 inspect：版本、字数、规则数、资产数、`built` 以项目文件与实际返回为准，不要凭上一次对话记忆。

## 1. 固定事实

| 事实 | 值 |
| --- | --- |
| 平台 | MMD（魅魔岛）沙盒 `chatVersion: 1`，默认 **NSFW**；纯全年龄才标 `SFW`（标 SFW 后不上默认首页） |
| 新建卡 | 首次保存前必须选「使用新版」聊天页；漏了这一步 SDK 与选择器全部失效，页面无报错 |
| 标题 / 简介 | `src/publish.json`，各 **≤140 字符**（首页标题两行约 24 字折叠，简介三行约 46 字折叠） |
| 角色名 / 世界书标题 | ≤20 字符 |
| 人设 | `src/persona.txt`，≤10000 字符 |
| 开场白 | `src/beginning.txt`，≤4000 字符；公开发布要求 **≥200 字符** |
| 世界书单条正文 | ≤3000 字符；公开发布固定传输（人设 + 启用/常驻/100% 概率世界书）须 **2000–15000 字符** |
| 状态栏 | `statusbar` ≤200 字符 |
| 单条规则 | 编辑器 20000 字符；构建按 18000 留余量 |
| 规则总数 | ≤130 |
| 产物 | 只改 `src/`；`.mmd/` 是构建与测试产物，不手改、不提交 |

一个事实一个真源：

```text
projects/<slug>/
  project.json               名称、版本、强调色、可选内容库声明
  src/persona.txt            人设
  src/beginning.txt          第一句话 / 开场白
  src/worldbook.json         世界书
  src/publish.json           发布信息：标题、简介（各 ≤140）、官方分区、自定义标签、原创属性与封面
  src/sbk.config.json        SBK 状态栏、场景规则、主题
  src/sbk/                   SBK 运行时（构建补缺并按装配裁剪）
  src/rules/                 可选：大规则的 @file: 源文件
  src/artwork.json           资产表：名字、类型、外链、tags、groups
  src/presets/               用户预设
  src/tests/                 可选：浏览器 UI 测试计划（ui.json）
  src/content.schema.json    可选：内容库结构
  src/content.json           可选：内容库数据
  src/views/                 可选：内容视图
  .mmd/                      构建与测试产物，git 忽略
```

## 2. 从零建卡

1. **脚手架**
   `mmd_init(slug="...", name="...", title="...", summary="...", accent="...")`
   - slug 只用小写字母、数字、连字符；已存在的 slug 不会被覆盖。

2. **先定界面路线**
   - 模板默认 `modes.status=true`、`modes.chrome=true`、`statusbar="{{hud}}"`、`assets="auto"`，带 `mmd-snap` 场景规则与 `[状态]` 块。
   - **不要界面**：把 `modes.status` 与 `modes.chrome` 设为 false，statusbar 设空串，删掉 `mmd-snap` 和开场白/人设里的 `[状态]` 块。构建 0 error，会留 1 条 `sbk-problem` warning（无状态数据出口），只想要纯文字或纯样式时可忽略，不要为消 warning 而打开 status。
   - **要状态栏 / 交互组件**：读 `knowledge/sbk.md` 与 `knowledge/components.md`，先定界面路线再写人设。

3. **内容设计与合规检查**
   - 先读 `knowledge/creation.md` 定卡型、前提、关系阶梯与开场钩子。
   - 计划公开发布时读 `knowledge/compliance.md`：确定分区（注意六大敏感分区强制标注，以及默认 NSFW / 仅全年龄标 SFW）、避开未成年年龄数字与图片/引流红线。

4. **写人设与开场白**
   - 新人设用成对单行标签组织（推荐以 `<角色设定 名字：真名>…</角色设定>` 包裹）；角色写真名，玩家只用 `{{user}}`，禁 `{{char}}` / `$#char#$` / `$#user#$`。用户已有稿件与自定义文风优先保留，不强行套模板。
   - 开场白三要素：场景锚定、角色登场、行动钩子；不替 `{{user}}` 发言、行动或决定心理。
   - 详见 `knowledge/persona-opening.md`；需要模型吐标记时在 `<输出格式>` 写清。

5. **写世界书**
   - 优先用 `mmd_worldbook` 读写。蓝灯常驻放世界观/核心规则，绿灯按关键词放详情/地点/NPC。
   - 官方导出默认 `position: 4, depth: 4, role: 0, probability: "100.00"`；标题 ≤20 字、单条正文 ≤3000 字，每条 `content` 用单组同名首尾标签包裹。详见 `knowledge/worldbook.md`。

6. **按需建内容库**
   - 仅当存在重复数据、UI 展示或跨记录引用时才建 `src/content.schema.json` + `src/content.json` + `src/views/`。
   - 结构用 `schema_set`（不兼容现有数据时拒绝落盘并返回 `dataProblems`）；数据用 `record_*` / `singleton_*`；视图 `.mjs` / `.js` 在构建进程直接 import，只运行本项目代码。详见 `knowledge/content.md`。

7. **最后登记资产**
   - 在 `src/artwork.json` 登记外链或 data URL；内容库 asset 字段写 `@资产名`，其他字符串与 `sbk.config.json` 写 `{{asset:名}}`。
   - 构建不自动生成图片规则；正文要 `{{art:名}}` 时用 `mmd_asset action="rule"` 按需生成。详见 `knowledge/artwork.md`。

8. **配置发布信息（标题 / 简介 / 分区 / 标签）**
   - 用 `mmd_publish(action="catalog")` 查 53 个官方分区与优先级，再用 `mmd_publish(action="set", ...)` 写 `src/publish.json`（标题与简介各 ≤140 字符；平台默认 NSFW，仅纯全年龄选 `SFW`；涉及六大敏感题材必须标齐敏感分区）。
   - 也可在工作台「发布信息」页编辑并实时查看 MMD 首页卡片截断效果。

9. **构建与验收**
   - `mmd_build(slug)`：先看 `ok`，false 就停，按 `problems`（`origin` / `code`）修复。
   - `mmd_check(slug, build=true)`：要求 0 error（已内置 `[data-host]` 宿主 CSS 静态检查与禁用占位符检查）；公开发布加 `publish=true` 或跑 `mmd_publish(action="check")` 检查固定传输字数、开场白下限与合规项。
   - `mmd_preview(slug)`：改过 UI / 样式 / 脚本 / 资产后必须看预览。
   - 有页签、弹窗、按钮、立绘切换等可见交互时，写 `src/tests/ui.json` 跑 `mmd_ui_test`。
   - 预览的 storage 是内存 shim；持久化与跨设备必须回真站验证。

10. **交付**
   - 拆分三件套在 `.mmd/`：`persona.txt`、`worldbook.json`、`regex.json`；需要整卡导入时运行 `mmd_export(slug)` 生成 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`。
   - 交付说明必须写清：① 新建卡且首次保存前选「使用新版」；② 导入入口（分离式：人设手工粘贴、世界书独立导入、正则走「导入正则」；或整卡 v2 PNG/JSON）；③ 发布清单（可从 `mmd_publish(action="check")` 的 `sheet` 直接复制）；④ **证据分级**（E1 已生成 / E2 静态通过 / E3 本地预览与 UI 测试 / E4 目标站实测 / E5 实体设备实测），未执行的写「未验证」，绝不把本地预览说成真站通过。

## 3. 改已有卡

1. `mmd_project action="inspect"` 确认当前字数、规则数、资产数与 `built`。
2. 定位真源，先读再改（`read` / `rule` / `record_list` / `singleton_get` / `mmd_worldbook`），保留用户原有风格与无关内容。
3. 改单条规则用 `patch_rule`（大规则外置 `src/rules/` 配 `@file:`）；可先用 `test_rule` 试跑。
4. 改完跑 `mmd_build` → `mmd_check(build=true)`；有界面或交互改动再跑 `mmd_preview` 与 `mmd_ui_test`。

## 4. 工具速查

| 工具 | 用途 | 关键语义 |
| --- | --- | --- |
| `mmd_init` | 生成项目骨架 | 已存在不覆盖 |
| `mmd_project` | 项目摘要、正文读写、规则读取/试跑/修改 | `inspect` 统计同源；`test_rule` 只读 |
| `mmd_build` | 构建三产物 | 先看 `ok` / `problems` / `artifacts` / `ruleCounts` |
| `mmd_check` | 静态门禁 | `build=true` 先重建；`publish=true` 验公开门槛 |
| `mmd_preview` | 生成隔离预览 | 构建失败返回 409；不复用旧预览 |
| `mmd_ui_test` | 本机 Chromium CDP 测试 | 默认 `src/tests/ui.json` 否则 smoke；`evaluate` 需 `plan.unsafe=true` |
| `mmd_content` | schema、记录、单例 CRUD | `schema_set` 事务写；`singleton_patch` 支持 pointer/dryRun |
| `mmd_worldbook` | 世界书读写与 lint | `summary` / `get` / `put` / `delete` / `keys` / `lint` |
| `mmd_asset` | 资产过滤、分组与按需规则 | `list` / `group` / `groups_set` / `rule` |
| `mmd_publish` | 标题、简介、官方分区、标签与合规检查 | `catalog` / `get` / `set` / `check`；真源 `src/publish.json` |
| `mmd_export` | 导出 Character Card V2 整卡 | 输出 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`（往返自检） |

## 5. 常见失败先查这里

| 现象 | 第一反应 |
| --- | --- |
| `mmd_build ok=false` | 读 `problems` 的 `origin` / `code`；不要只看退出码 |
| `mmd_preview` 409 | 最近一次构建失败，先修 build |
| `schema_set` `written:false` | 看 `dataProblems`，先改数据再提交 |
| 规则数量或 WARN 异常 | 看 `ruleCounts {total, project, runtime}`；运行期触发规则可标 `dynamicTrigger` |
| 预览空白 / 样式乱 | 确认 build ok；查 `.sbk-snap`、样式层叠、z-index 与 DOM 时序 |
| 状态面板不出现 | 查外壳规则、`snapshot.auto`、`modes.status` 与状态块形态 |
| 按钮没反应 | 事件是否在 `message:mount` 绑定、多条 `<script>` 共享状态是否挂到 `window`、是否被浮层遮挡 |
| `mmd_ui_test` 失败 | 需 Node ≥22 与本机 Edge/Chrome；不要把 smoke 当交互验收 |

详细排查见 `knowledge/quality.md` 与 `knowledge/testing.md`。

## 6. 全局红线

- 平台固定 `chatVersion: 1`，新卡首次保存前必须选「使用新版」。
- 只改 `src/`，不手改 `.mmd/`，不提交构建产物与测试截图。
- 资产地址只登记在 `src/artwork.json`（外链或 data URL）；拒绝本地路径与盘符路径。
- 匹配式统一 `/pattern/flags` 形态，不匹配空串、不重复；多条 `<script>` 规则各自独立作用域，共享可变状态统一挂 `window.<命名空间>`。
- 协议标记按 `platform.md` §7.1 选：交给 SBK.parse 的块用 `[状态]…[/状态]` + `键: 值`；自研规则消费的块可用 `<状态>…</状态>` + `[键=值]`，同一块不混用。
- 自写 `data-*`、`aria-*`、`role` 会被净化删除；用 class / id。
- 视图 `.mjs` / `.js` 与 UI test plan 是可执行输入，只运行本项目文件。
- 严守 E1–E5 证据分级：未在真站/实机执行过的验证，绝不写成已通过。
