---
name: mmd-sandbox-dev
description: 开发、修改、构建、校验和验收 MMD（魅魔岛）沙盒模式（chatVersion=1）的角色卡项目。新卡用 mmd_init，按需读取 references 下的专题参考，交付前跑 mmd_build / mmd_check / mmd_preview / mmd_ui_test。触发：MMD 沙盒、魅魔岛、角色卡、新建角色卡、世界书、SBK、状态栏、选项栏、宿主换肤、data-host、导入正则、资产表、组件、分区标签、mmd_init、mmd_build、mmd_check、mmd_preview、mmd_ui_test、mmd_host_style、UI 测试。
---

# MMD 沙盒角色卡开发

本 Skill 是 `dsh-mmd-sandbox` 的自包含开发手册，专题参考均位于顶部 `Base directory for this skill` 下的 `references/`。**不要一次读完所有 references**，按下表只读当前步骤需要的专题与章节，工具的实际返回永远优先于记忆与示例。

## 0. 任务路由（单任务单篇，按需读取）

| 当前任务                                             | 先调用什么                                   | 只读哪一篇                                              |
| ------------------------------------------------ | --------------------------------------- | -------------------------------------------------- |
| 从零做一张新卡                                          | `mmd_init`                              | 本文 §2                                              |
| 改一张已有卡                                           | `mmd_project(action="inspect")`         | 本文 §3                                              |
| 策划题材、首页卖点、写人设、开场白与开场选项                           | `mmd_project(action="read")`            | `references/creation.md`（策划与预算 §1–§4；人设与开场白 §5–§6） |
| 公开发布、选 53 官方分区、敏感分区与合规                           | `mmd_publish(action="catalog")`         | `references/compliance.md`                         |
| 写世界书、控常驻固定传输预算                                   | `mmd_worldbook(action="summary")`       | `references/worldbook.md`                          |
| 用 SBK 3.0 配状态栏、选项栏、主题与 13 组件                     | 先读 `sbk.config.json`                    | `references/sbk.md`（模块与协议 §1–§2；字段契约 §4–§5）        |
| 脱离 SBK 自研界面（全屏 AVG / 舞台 / 音频 / 3D）               | 新卡用 `mmd_init(..., sbk=false)`             | `references/custom-ui.md`                          |
| 查入口、脚本执行约束、事件时序、34 SDK、存档与状态变量                   | —                                       | `references/platform.md`                           |
| 查 DOM、62 净化白名单、协议剥壳、CSS、21 `[data-host]` 换肤与 CSP | 换肤先跑 `mmd_host_style(action="catalog")` | `references/platform-ui.md`                        |
| 写/改场景规则、查 6 键上限与正则引擎、外置 `@file:`、试跑              | `mmd_project(action="rules")`           | `references/regex.md`                              |
| 登记图片/音频/视频、资产组、`{{asset*}}`                      | `mmd_asset(action="list")`              | `references/artwork.md`                            |
| 建 Schema 内容库、记录表单与视图注入                           | 先判断是否真需结构化复用                            | `references/content.md`                            |
| 构建、静态门禁、预览调试、双路线交付与交付验收                          | `mmd_check(build=true)`                 | `references/quality.md`                            |
| 编写/运行本机 Chromium CDP 浏览器 UI 测试                   | `mmd_ui_test`                           | `references/testing.md`                            |

> 已有项目永远先 `inspect`：字数、规则数、资产数、运行时模块与 `built` 状态以实际返回为准。

---

## 1. 项目布局（单一事实源）

```text
projects/<slug>/
  project.json               元信息、强调色与可选内容库声明
  src/persona.txt            人设正文
  src/beginning.txt          第一句话 / 开场白
  src/worldbook.json         独立世界书（entries 映射）
  src/publish.json           发布信息：标题、简介、官方分区、标签、封面、开场选项
  src/cover.<ext>            可选：本地封面（png/jpg/webp/gif/avif，≤12 MB）
  src/sbk.config.json        SBK 3.0 配置（modes/schema/choices/components/theme/hostStyles/sceneRules/assets）
  src/sbk/                   可选的 SBK 3.0 运行时（36 模块，启用时补缺并按需裁剪）
  src/styles/*.css           可选：21 开放根 `[data-host]` 宿主弹窗换肤平铺 CSS
  src/rules/                 可选：大规则的 @file: 源文件（.js/.css/.html/.txt）
  src/artwork.json           外链 / data URL 资产登记簿（items + 可选 groups）
  src/presets/               预置 7 套 WCAG 对比度精选主题包
  src/tests/ui.json          可选：Chromium CDP UI 测试计划（不参与构建）
  src/content.schema.json    可选：内容库结构（配合 src/content.json 与 src/views/）
  .mmd/                      构建、导出与测试产物（不手改、不进 git）
```

---

## 2. 从零建卡流程

1. **脚手架**：纯文字、零规则或完全自研卡用 `mmd_init(slug="...", name="...", sbk=false)`。需要 SBK 的卡省略 `sbk`。slug 仅小写字母/数字/连字符，已存在不覆盖。
2. **选界面路线**：
   - **纯文字卡**：`sbk=false` 已设置 `"assets": false`、空状态栏和零规则。无需世界书时保留 `{"entries":{}}`，不要为校验添加占位条目。
   - **SBK 3.0 声明式**（推荐首选）：保持 `"assets": "auto"`，直接按 `references/sbk.md` 配置 `schema`/`choices`/`components`/`presets` 及可选 `mmd_host_style`。
   - **自研界面**：独立规则可直接用 `"assets": false`。需要复用 SBK API 时按 `references/custom-ui.md` 选模块，用 `statusRenderer="custom"` + `modes.status=false` 接管状态渲染。
3. **策划与合规**：先定发布形态、NSFW/SFW、官方分区与敏感分区、首页卖点与字数预算（`references/creation.md` §1–§4、`references/compliance.md`）。
4. **写正文与设定**：`mmd_project(action="write")` 写人设与开场白，`mmd_worldbook(action="put_many")` 批量写世界书并看 `constantChars`；带状态栏/选项栏时在 `<输出格式>` 与开场白首条示例块中和规则对齐（`references/creation.md` §5–§6、`references/worldbook.md`）。
5. **按需资产与内容库**：外链/内联素材用 `mmd_asset`（支持 `put_many` 批量建组）登记在 `src/artwork.json`；确有重复展示的结构化数据时再建 `content.schema.json`（`references/artwork.md`、`references/content.md`）。
6. **发布信息**：用 `mmd_publish(action="set", ...)` 写标题、简介、官方分区、标签与最多 5 条 `openings` 开场选项。
7. **构建与验收**（`references/quality.md`、`references/testing.md`）：
   - `mmd_build(slug)` → 确认 `ok=true`，看 `problems`（`origin` + `code`）；
   - `mmd_check(slug, build=true)`（公开卡加 `publish=true`）→ 要求 0 error；
   - `mmd_preview(slug)` → 改过 UI / 样式 / 宿主换肤 / 脚本 / 资产 / 封面后必看；
   - `mmd_ui_test(slug)` → 有可见交互时写 `src/tests/ui.json` 跑真浏览器断言。
8. **交付说明**：
   - 拆分三产物在 `.mmd/`（`persona.txt` / `worldbook.json` / `regex.json`）；整卡导入运行 `mmd_export(slug)` 得 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`。
   - 交付必须写清：① 新建卡首次保存前选「使用新版」聊天页；② 导入路线（v2 整卡或分离式手贴人设；`card-v2.png` 不会自动应用为平台封面，需在平台手动上传）；③ 公开卡附 `mmd_publish(action="check")` 的 `sheet`；④ 未上真站/实机验证的部分须明写「未验证」（本地预览的内存 storage shim 不能证明真站或跨设备持久化）。

---

## 3. 改已有卡流程

1. `mmd_project(action="inspect", slug)` 核对字数、`ruleCounts`、`assetCount`、`runtimeModules` 与 `built`。
2. 先读再改（`read` / `rules` / `rule` / `mmd_worldbook` / `mmd_content` / `mmd_host_style`），保留用户原结构、文风与无关配置。
   - 确认不依赖 SBK 时，用 `mmd_project(action="set_sbk", slug="...", assets=false)` 关闭。保留原正文，检查是否需移除状态示例。重新构建后核对 `runtimeModules=[]`。自定义规则与显式挂载的宿主 CSS 仍会输出。要恢复时传原来的 `config.assets`。
3. 改规则优先用 `mmd_project(action="put_rule")`（支持 `external=true` 外置与 V8 语法检查）或 `patch_rule` / `delete_rule`；修改前可用 `test_rule` 试跑。
4. 改完跑 `mmd_build` → `mmd_check(build=true)`；涉 UI / 样式 / 交互再跑 `mmd_preview` 与 `mmd_ui_test`。

---

## 4. 工具速查（12 核心工具 + MCP 工作台）

> **统一返回协议**：所有工具默认返回**单行紧凑 JSON**，省略长日志、全量 checks 明细、53 分区目录、`data:` 正文等大载荷；需要完整明细时显式传 `verbose: true`（`test_rule` 为 `includeReplaced: true`）。领域失败统一返回 `{ ok: false, tool, code, message, problems?, hint? }`（参数 schema 错误直接抛出）。在 Antigravity MCP 环境中，所有工具均支持可选 `root` 参数以显式指定目标工作区根目录。

| 工具               | 动作（`action`）                                                                                                                                                                                 | 核心职责                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `mmd_workbench`  | —（MCP 侧边栏入口）                                                                                                                                                                                 | 打开 Antigravity 侧边栏 / 辅助面板可视化工作台（支持可选 `root` / `slug` / `tab` 参数，默认无参直接开启）                                            |
| `mmd_init`       | —                                                                                                                                                                                            | 创建项目骨架，`sbk=false` 生成零规则模板（已存在不覆盖）                                                                                                     |
| `mmd_project`    | `list` / `inspect` / `read` / `write` / `set_sbk` / `rules` / `rule` / `test_rule` / `patch_rule` / `put_rule` / `delete_rule`                                                                           | 项目摘要、分页读（`persona`/`beginning`/`worldbook`/`publish`/`sbk_config`/`content`）、写正文、规则读写试跑与排序（`index`/`before`/`after`） |
| `mmd_build`      | —                                                                                                                                                                                            | 构建三产物，返回 `ok`/`problems`/`ruleCounts`/`ruleSizes`（18k 余量）/`ruleDiff`（`diff=true` 展明细）                                |
| `mmd_check`      | —                                                                                                                                                                                            | 静态门禁（`build=true` 先重建；`publish=true` 验公开合规；含 `ruleSizes` 与一致性告警）                                                     |
| `mmd_preview`    | —                                                                                                                                                                                            | 生成隔离预览页（构建失败回 409 不复用旧预览；内置 21 `[data-host]` 夹具）                                                                     |
| `mmd_ui_test`    | —                                                                                                                                                                                            | 本机 Chromium CDP 浏览器测试（默认 `src/tests/ui.json` 否则 smoke，输出到 `.mmd/test/latest/`）                                       |
| `mmd_content`    | `summary` / `schema_get` / `schema_set` / `record_list` / `record_get` / `record_put` / `record_delete` / `record_move` / `singleton_get` / `singleton_put` / `singleton_patch` / `validate` | Schema 内容库事务配置、分页过滤排序、Merge Patch / JSON Pointer 与 `dryRun`                                                          |
| `mmd_worldbook`  | `summary` / `index` / `simulate` / `get` / `put` / `put_many` / `delete` / `keys` / `lint`                                                                                                   | 世界书读写、原子批量导入、`constantChars` 预算统计、元数据索引导出、近 4 条窗口触发仿真与关键词启发式检查                                                            |
| `mmd_asset`      | `list` / `group` / `put` / `put_many` / `delete` / `groups_set` / `rule`                                                                                                                     | 资产过滤分组、批量建组与按需生成 `{{art:名}}` 候选规则                                                                                    |
| `mmd_publish`    | `catalog` / `get` / `set` / `check`                                                                                                                                                          | 发布信息、53 官方分区目录、公开合规检查与 `sheet` 清单                                                                                    |
| `mmd_export`     | —                                                                                                                                                                                            | 打包标准 Character Card V2（`.mmd/card-v2.json` 与 `.mmd/card-v2.png`）                                                     |
| `mmd_host_style` | `catalog` / `get` / `scaffold` / `set` / `validate`                                                                                                                                          | 管理 `src/styles/*.css` 21 个开放 `[data-host]` 平铺换肤与校验                                                                   |
