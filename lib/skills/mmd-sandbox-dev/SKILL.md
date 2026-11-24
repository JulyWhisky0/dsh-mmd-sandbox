---
name: mmd-sandbox-dev
description: 开发、修改、构建、校验和验收 MMD（魅魔岛）沙盒模式（chatVersion=1）的角色卡项目。新卡用 mmd_init，按需读取 references 下的专题参考，交付前跑 mmd_build / mmd_check / mmd_preview / mmd_ui_test。触发：MMD 沙盒、魅魔岛、角色卡、新建角色卡、世界书、SBK、状态栏、选项栏、宿主换肤、data-host、导入正则、资产表、组件、分区标签、mmd_init、mmd_build、mmd_check、mmd_preview、mmd_ui_test、mmd_host_style、UI 测试。
---

# MMD 沙盒角色卡开发

本 Skill 是 `dsh-mmd-sandbox` 的自包含开发手册。所有专题文档均位于本 Skill 目录下的 `references/`（路径见顶部 `Base directory for this skill`）。**不要一次读完所有 references**，按下表用常规文件读取工具只读当前步骤需要的那一篇/行段，**也不要翻看插件其他源码文件**；工具的实际返回永远优先于记忆与示例。

## 0. 精准路由（按任务只读对应 `references/` 文档）

| 你现在要做什么 | 先调用什么 | 只读哪一篇（大文档可按行段读） |
| --- | --- | --- |
| 从零做一张新卡 | `mmd_init` | 本文 §2 + `references/platform.md` §1–§2（L15–L53） |
| 改一张已有卡 | `mmd_project(action="inspect")` | 本文 §3 |
| 策划题材、首页卖点、人设/世界书预算 | 明确卡定位与尺度 | `references/creation.md` |
| 公开发布、选 53 官方分区、敏感分区与合规 | `mmd_publish(action="catalog")` | `references/compliance.md` |
| 写人设与开场白、配置开场选项 | `mmd_project(action="read")` | `references/persona-opening.md` |
| 写世界书、控常驻固定传输预算 | `mmd_worldbook(action="summary")` | `references/worldbook.md` |
| 用 SBK 3.0 做状态栏、选项栏、捏人、花名册、Mod、画廊、账本、图鉴、地图、注入 | 先看 `sbk.config.json` | `references/sbk.md`（模块能力与总览 §1–§3 L1–L126；`schema`/`choices`/`components` 字段契约 §4–§5 L127–L284） |
| 脱离 SBK 自研界面（全屏 AVG / 自研状态栏 / 舞台面板 / 音频 / 3D） | 切 `statusRenderer="custom"` | `references/custom-ui.md` |
| 给 21 个 `[data-host]` 宿主弹窗换肤 | `mmd_host_style(action="catalog")` | `references/platform.md` §8.5（L316–L326）+ `references/sbk.md` §6 |
| 查 SDK 34 能力 / 12 事件 / DOM / 净化 / CSP | — | `references/platform.md` 按节读（§3–§4 L54–L180 / §6–§8 L211–L326 / §12 L393–L408） |
| 写/改正则、触发链、外置规则、试跑 | `mmd_project(action="rules")` | `references/regex.md` + `references/platform.md` §9（L327–L363） |
| 登记图片/音频/视频、立绘池分组、`{{assetGroup}}` | `mmd_asset(action="list")` | `references/artwork.md` |
| 建 Schema 内容库、记录表单与视图注入 | 判断是否真有重复/展示型数据 | `references/content.md` |
| 排错、构建/检查/预览/UI 测试与交付验收 | `mmd_check(build=true)` | `references/quality.md` + `references/testing.md` |

> 已有项目永远先 `inspect`：字数、规则数、资产数、运行时版本与 `built` 以实际返回为准。

---

## 1. 单一事实源与项目布局

```text
projects/<slug>/
  project.json               元信息、强调色与可选内容库声明
  src/persona.txt            人设（≤10000 字）
  src/beginning.txt          第一句话 / 开场白（≤4000 字；公开 ≥200 字）
  src/worldbook.json         独立世界书（标题 ≤20 字；单条正文 ≤3000 字）
  src/publish.json           发布信息：标题/简介（各 ≤140 字）、官方分区、标签、封面、开场选项
  src/cover.<ext>            可选：本地上传封面（png/jpg/webp/gif/avif，≤12 MB）
  src/sbk.config.json        SBK 配置：modes / schema / choices / components / theme / hostStyles / sceneRules / assets
  src/sbk/                   SBK 3.0 运行时（27 模块，构建自动补缺并按装配裁剪）
  src/styles/*.css           可选：`[data-host]` 宿主弹窗换肤平铺 CSS
  src/rules/                 可选：大规则的 @file: 源文件（.js/.css/.html/.txt）
  src/artwork.json           外链 / data URL 资产表（items + 可选有序 groups）
  src/presets/               预置 6 套 WCAG 精选主题包（丝绒玫瑰/梦境星雾/墨韵纸笺/霓虹暗域/鎏金秘典/清岚极简）
  src/tests/ui.json          可选：Chromium CDP UI 测试计划（不参与构建）
  src/content.schema.json    可选：内容库结构（配合 src/content.json 与 src/views/）
  .mmd/                      构建、导出与测试产物（不手改、不进 git）
```

详细平台上限见 `references/platform.md` §10（L364–L383），公开发布门槛与默认 NSFW / SFW 规则见 `references/compliance.md` §1–§2。

---

## 2. 从零建卡流程

1. **脚手架**：`mmd_init(slug="...", name="...", title="...", summary="...", accent="...")`（slug 仅小写字母/数字/连字符，已存在不覆盖）。
2. **先定界面路线**（SBK 声明式读 `references/sbk.md`，脱离模板自研读 `references/custom-ui.md`）：
   - **纯文字卡**：将 `modes.status` 与 `modes.chrome` 设为 `false`，`statusbar` 设 `""`，删掉 `mmd-snap` 规则及模板里的 `[状态]` 块（留 1 条无状态数据出口 WARN 可忽略）。
   - **SBK 3.0 声明式界面**（推荐首选）：默认 `"assets": "auto"`，自带 6 套皮肤（`schema.skin`: `glass`/`velvet`/`editorial`/`cyber`/`rpg`/`minimal`）、6 套预置主题包（`src/presets/`）、22 种状态控件（含 `hero`/`gauge`/`quote`/内嵌 `[选项=...]`/多角色页签）与 11 大声明式 `components`（`wizard` 开屏+捏人、`roster` NPC 花名册召唤、`mods` Mod 控台、`gallery` CG 灯箱、`ledger` 背包/关系/任务、`codex`、`map`、`inject`、`feedback`、`stage`、`bubble`）；可选 `mmd_host_style` 给 21 个宿主弹窗换肤。
   - **高度自定义界面**：设 `statusRenderer: "custom"` + `modes.status: false`，按 `references/custom-ui.md` 写自研规则。
3. **内容策划与合规定位**：读 `references/creation.md` 与 `references/compliance.md`，先定发布形态、NSFW/SFW、官方分区与敏感分区、标题/简介前 24/46 字卖点，以及人设 + 世界书字数预算。
4. **写人设、开场白与世界书**：按 `references/persona-opening.md` 与 `references/worldbook.md` 编写；可用 `mmd_project(action="write")` 写人设/开场白、`mmd_worldbook(action="put_many")` 批量写世界书并关注 `constantChars` 预算；需模型吐状态块或选项块时，在人设 `<输出格式>` 与开场白首条示例块里与规则对齐。
5. **按需建内容库与登记资产**：有结构化重复展示数据时读 `references/content.md`；图片/音频/视频统一用 `mmd_asset`（支持 `put_many` 批量导入并建组）登记在 `src/artwork.json`（内容 `asset` 字段用 `@资产名`，其他位置用 `{{asset:名}}`、`{{assetGroup?:组key}}` 或 `{{assetTag:标签}}`）。
6. **填写发布信息**：用 `mmd_publish(action="set", ...)` 写 `src/publish.json`（含最多 5 条 `openings` 开场选项）。
7. **构建与验收**：
   - `mmd_build(slug)` → 先看 `ok` 与 `problems`（`origin` + `code`）；
   - `mmd_check(slug, build=true)`（公开卡加 `publish=true`）→ 要求 0 error；
   - `mmd_preview(slug)` → 改过 UI / 样式 / 宿主换肤 / 脚本 / 资产 / 封面后必看（含工作台 21 个 `[data-host]` 弹窗切换预览）；
   - `mmd_ui_test(slug)` → 有可见交互时写 `src/tests/ui.json` 跑真浏览器断言。
8. **交付**：
   - 拆分三产物在 `.mmd/`（`persona.txt` / `worldbook.json` / `regex.json`）；需整卡导入运行 `mmd_export(slug)` 得 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`。
   - 交付说明须写清：① **新建卡且首次保存前选「使用新版」聊天页**；② 导入方式（v2 整卡或分离式，分离式需手工粘贴人设；**注意 MMD 导入 `card-v2.png` 不会自动应用为平台封面，封面需在平台手动上传**）；③ 公开卡附带 `mmd_publish(action="check")` 的 `sheet` 清单；④ **E1–E5 证据分级**（见 `references/quality.md` §6），未在真站/实机验证的明确写「未验证」。

---

## 3. 改已有卡流程

1. `mmd_project(action="inspect", slug)` 核对当前字数、`ruleCounts`、`assetCount`、`runtimeModules` 与 `built`。
2. 先读再改（`read` / `rules` / `rule` / `mmd_worldbook` / `mmd_content` / `mmd_host_style`），保留用户原有文风与无关配置。
3. 新增/修改规则优先用 `mmd_project(action="put_rule")`（支持 `external=true` 自动外置 `src/rules/` 与写前 V8 语法检查）或 `patch_rule` / `delete_rule`；可先用 `test_rule` 试跑。
4. 改完跑 `mmd_build` → `mmd_check(build=true)`；涉及 UI / 样式 / 交互再跑 `mmd_preview` 与 `mmd_ui_test`。

---

## 4. 工具速查（12 个工具与紧凑返回约定）

> **返回协议约定**：所有工具默认返回**单行紧凑 JSON**，省略长日志、全量检查明细、53 分区目录、`data:` URL 正文等大载荷；需要完整明细时显式传 `verbose: true`（`test_rule` 为 `includeReplaced: true`）。领域失败统一返回 `{ ok: false, tool, code, message, problems?, hint? }`（参数 schema 错误直接抛出）。

| 工具 | 核心动作 | 要点 |
| --- | --- | --- |
| `mmd_init` | 创建项目 | 已存在不覆盖 |
| `mmd_project` | `list` / `inspect` / `read` / `write` / `rules` / `rule` / `test_rule` / `patch_rule` / `put_rule` / `delete_rule` | `write` 写 `persona`/`beginning`；`put_rule` 支持 `external=true` 外置 `@file:rules/`、V8 校验及 `index`/`before`/`after` 排序；`read` 支持 `sbk_config` |
| `mmd_build` | 构建三产物 | 先看 `ok` / `problems` / `ruleCounts` / `ruleDiff`；`verbose=true` 展开原始日志与 hashes |
| `mmd_check` | 静态门禁 | `build=true` 先重建；`publish=true` 验公开门槛；`verbose=true` 返回全量 `checks` |
| `mmd_preview` | 隔离预览 | 构建失败回 409 不复用旧预览；内置 21 个 `[data-host]` 交互弹窗夹具 |
| `mmd_ui_test` | 本机 Chromium CDP 测试 | 默认 `src/tests/ui.json` 否则 smoke；`evaluate` 需 `plan.unsafe=true` |
| `mmd_content` | `schema_*` / `summary` / `record_*` / `singleton_*` / `validate` | `schema_set` 事务写；`singleton_patch` 支持 Merge Patch 与 RFC 6901 `pointer` + `dryRun` |
| `mmd_worldbook` | `summary` / `get` / `put` / `put_many` / `delete` / `keys` / `lint` | `put_many` 批量原子写入；`summary` / `put_many` 均返回 `constantChars` 固定传输预算 |
| `mmd_asset` | `list` / `group` / `put` / `put_many` / `delete` / `groups_set` / `rule` | `put_many` 一次导入整批立绘池并建组；规则内支持 `{{assetGroup?:组key}}` 与 `{{assetTag:标签}}` 动态展开 |
| `mmd_publish` | `catalog` / `get` / `set` / `check` | `get`/`set` 默认省略 `catalog` 与 `sheet`；`check` 直接返回合规结果与可复制 `sheet` |
| `mmd_export` | 导出 v2 整卡 | 输出 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`（含 PNG 往返解码自检） |
| `mmd_host_style` | `catalog` / `get` / `scaffold` / `set` / `validate` | 管理 `src/styles/*.css` 21 个 `[data-host]` 开放根平铺 CSS 与 `sbk.config.json` 绑定 |

---

## 5. 全局红线（不可违反）

1. **入口**：`chatVersion: 1`，告知用户新卡首次保存前必须选「使用新版」聊天页。
2. **真源与边界**：按需读取本 Skill 的 `references/*.md`，**不要翻看插件源码**；只改项目 `src/`，绝不手改 `.mmd/`，不提交构建产物与 `.mmd/test/` 截图。
3. **指代**：角色直接写真名，玩家只用 `{{user}}`；禁 `{{char}}` / `$#char#$` / `$#user#$`。本地预览原样显示字面 `{{user}}` 属正常，**绝不可因预览显示而把 `{{user}}` 改成 `你`**。
4. **资产与封面**：卡内资产只登记在 `src/artwork.json`（`http(s)://` 或 `data:` URL），拒绝本地路径与盘符路径；**未经用户明确要求，绝不自行用脚本（PIL/Canvas/SVG）拼凑纯文字海报当作 `src/cover.png`**（缺封面时 `mmd_export` 会自动附带简洁占位 PNG）。
5. **脚本与净化**：顶层不碰 DOM、`sdk.on` 不写进 `mount` 回调、跨规则共享状态挂 `window.<命名空间>`、脚本带幂等哨兵；禁用作者自写 `data-*` / `aria-*` / `role`，SVG 内禁 `on*`。
6. **协议标记**：SBK 3.0 推荐统一使用 **XML `<状态>…</状态>` + `[键=值]`**（支持 `[键=数值|详述]`、空值 `[规则=]`、多条 `[选项=标题|说明]` 与多角色 `[姓名=…]`，模型极少漏闭标签；也完全兼容旧 `[状态]…[/状态]` + `键: 值`），同一块内不混用（`references/platform.md` §7.1 与 `references/sbk.md` §2）。
7. **宿主换肤**：`[data-host="…"]` 仅限 21 个开放根、严格平铺 CSS，禁 `url()`、原生嵌套、`:has()` 与裸父页选择器。
8. **规则与执行安全**：`findRegex` 统一 `/pattern/flags`、不匹配空串、不重复；单条 `replaceString` 按 18000 留余量、总数 ≤130；视图 `.mjs` 与 UI 测试计划只运行本项目文件。
9. **诚实交付**：严守 E1–E5 证据分级（`references/quality.md` §6），本地预览的内存 storage shim 不能当作真站/跨设备持久化证据。
