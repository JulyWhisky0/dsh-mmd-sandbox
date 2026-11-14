# dsh-mmd-sandbox

DeepSeek Harness 的 MMD 沙盒角色卡工作台。在工作区里说清楚要什么卡，模型就能把项目骨架、人设、开场白、世界书和构建产物一次做出来。

## 能力

- **脚手架**：`mmd_init` 在 `projects/<slug>/` 生成完整项目：源文件、SBK 运行时、资产表、构建配置。
- **构建**：`mmd_build` 注入人设与开场白、按 schema 渲染内容视图并注入规则，生成 `.mmd/persona.txt`、`.mmd/worldbook.json`、`.mmd/regex.json`；返回 `artifacts`（文件名、项目内路径、字节数、sha256）与 `ruleDiff`（相对上一次构建的 added / removed / changed / unchanged；`diff=true` 额外给逐条 entries），并把相同摘要写进 `.mmd/build.json`。报告把规则数拆成项目规则与 SBK 运行时规则（如 49 = 33 + 16，`ruleCounts` 为 `{total, project, runtime}`），并返回 `assetCount`、`problems`（稳定 origin / code）、`pluginVersion` 与实际装配的 `runtimeModules`；构建、检查、项目摘要使用同一口径。SBK 运行时的 `assets` 可写显式模块数组，或 `"auto"` 按 `modes` 推导（新项目模板默认 auto；默认 status+chrome 为 14 个模块，关掉界面后只剩基础 4 个；省略 `assets` 仍是全量 19 个）。依赖闭包自动补齐。构建会先补齐 `src/sbk/` 缺失的运行时文件，成功后按装配结果裁剪未打包的 `.js`；`runtime` 清单记录 `schemaVersion`、`pluginVersion`、`bundled` / `auto` / `skipped`、每个模块的 `sha256` 以及本次 `restored` / `pruned`。
- **门禁**：`mmd_check` 检查平台上限、世界书结构、内容数据、SBK 构建结果，并跑官方校验器；`problems` 与 build 同源（level / origin / code / message），构建失败不会再被报成成功；支持 sceneRules 的可选 `dynamicTrigger` 注记（字符串或字符串数组），只跳过对应规则的 dead-rule WARN，不跳过任何 error，也不进入产物。
- **预览**：`mmd_preview` 生成沙盒聊天页预览，在工作台内全屏打开；已有缓存时秒开。预览片段由工作台作为顶层文档提供，boot 后 `<html>` 带 `mmd-preview-ready`、`window.__MMD_PREVIEW_READY__=true` 并派发 `mmd:ready`；工具返回 `readyEvent` 与稳定 class 的 `recommendedSelectors`。预览按不可信内容隔离：工作台 iframe 与 `/mmd/preview/<slug>/` 响应都带 CSP `sandbox`（不含 `allow-same-origin`），`localStorage` / `sessionStorage` 是内存 shim，刷新即清空；构建失败时预览返回 409 与 `problems`，不复用旧预览。
- **内容库**：卡可以自己声明 schema（类型 / 字段 / 集合 / 单例 / 引用 / 约束），插件按 schema 校验、生成工作台表单、渲染项目视图并注入规则；不内置「角色 / 杂项」固定表。字段类型包含 `tags`（自由标签）：值是字符串数组，options / vocabulary 只是建议项而非白名单；单例支持 `singleton_patch` 局部合并、RFC 6901 `pointer` 精确改一处与 `dryRun` 预演；集合支持 `record_list` 分页、字段投影、排序与等值过滤。
- **工作台**：会话页的「MMD 沙盒」标签与左侧栏入口，全屏编辑人设、开场白、世界书、内容数据、规则与资产；内容库有 schema 时可按表单编辑类型/字段/集合/单例，查记录、复制/拖拽排序/导入导出、编辑视图与查看 inject。asset 字段输入 `@名` 会即时查资产表并标红缺失项，保存前统一扫描缺失引用；资产选择器带缩略图，tags 编辑分「已选 / 建议 / 自由输入」三块。普通输入框在 MMD 标签内隐藏，切回「对话」即可聊天。
- **资产**：在资产表里登记外链，按图片 / 音频 / 视频 / 其他分类；每项可带自由 `tags`，用 `mmd_asset action=list/group` 过滤、分组。`artwork.json` 还可声明有序、可设默认项的显式资产组（`groups`），用 `action=group groupBy=group` 查询，或 `action=groups_set` 只改组、不动资产；视图用 `helpers.assetGroup(key)` 取组。地址是单一真源，内容 asset 字段写 `@资产名`，其他内容 / SBK 字符串写 `{{asset:资产名}}`，构建时展开。构建只登记、不生成规则，需要正文图片时用 `mmd_asset action=rule` 按需生成 `{{art:名}}` 规则。插件不生图，也不保存本地文件。

## 安装

1. 把仓库放到任意目录（下称 `PLUGIN_DIR`）。

2. 在你的 DSH profile 目录的 `package.json` 里加入：

   ```json
   "dependencies": {
     "dsh-mmd-sandbox": "file:PLUGIN_DIR"
   }
   ```

   并把 `dsh-mmd-sandbox` 加进 `dsh.profile.bundles`。

3. 在 profile 目录安装依赖：

   ```powershell
   pnpm install --no-frozen-lockfile
   ```

4. 重启 DSH。会话页出现「MMD 沙盒」标签，模型工具里出现 `mmd_*`。插件在宿主启动时加载，刷新页面不会重新加载源码。

插件工具层只使用宿主稳定的 `ctx.tools.register` 与标准 JSON Schema，不依赖 `@deepseek-ai/dsh-tools`；DSH 小版本升级后一般只需重启，工具层无需跟着改。

## 快速开始

在一个空白工作区里对模型说：

> 用 mmd-sandbox-dev 给我做一张雨夜便利店店员卡，冷淡但心软。

模型会依次调用 `mmd_init`、写源文件、`mmd_build`、`mmd_check`，最后给你三个产物和预览地址。

手动等价流程：

```
mmd_init(slug="rainy-store", name="雨夜便利店")
mmd_build(slug="rainy-store")
mmd_check(slug="rainy-store", build=true)
mmd_preview(slug="rainy-store")
```

## 项目结构

```
<workspace>/
└─ projects/<slug>/
   ├─ project.json          名称、版本、强调色、可选内容库
   ├─ src/persona.txt       人设（≤10000 字符）
   ├─ src/beginning.txt     开场白（≤4000 字符）
   ├─ src/worldbook.json    世界书
   ├─ src/sbk.config.json   状态栏、场景规则、主题
   ├─ src/sbk/              SBK 运行时（建卡时复制；构建补缺并按 assets 白名单裁剪）
   ├─ src/rules/            可选：大规则的 @file: 源文件
   ├─ src/artwork.json      资产表：名字、类型、外链、标签
   ├─ src/presets/          用户预设
   ├─ src/content.schema.json 可选：内容库结构
   ├─ src/content.json      可选：内容库数据
   ├─ src/views/            可选：内容库视图
   └─ .mmd/                 构建产物（不进 git）
```

项目放在当前工作区的 `projects/` 下。

## 工具

| 工具            | 作用                                     |
| ------------- | -------------------------------------- |
| `mmd_init`    | 生成项目骨架                                 |
| `mmd_project` | `list` 列项目；`inspect` 看统计；`read` 分页读正文；`rules` / `rule` / `test_rule` / `patch_rule` 读、试跑、改写单条规则 |
| `mmd_content` | schema 内容库：`schema_get` / `schema_set`、`record_list` 分页投影过滤、`record_*`（含 `record_move` 排序）、`singleton_*`（含 `singleton_patch` 合并 / `pointer` 精确路径 / `dryRun`）、`validate` |
| `mmd_worldbook` | 按 comment/uid 读写世界书条目、设 keys、死触发词检查 |
| `mmd_build`   | 构建三件产物；返回 `artifacts`、`ruleDiff`（`diff=true` 带 entries）、`problems`（origin / code）、`ruleCounts`、`assetCount`、`pluginVersion`、`runtimeModules` 与 `runtime` 模块清单、hash、restored / pruned；可分类失败返回 `ok=false` 与 `problems`（不写产物） |
| `mmd_check`   | 静态门禁，可选先构建；返回带 `origin` 的 checks 与统一 `problems`，构建失败给 `build-failed`；`dynamicTrigger` 只抑制对应 dead-rule WARN |
| `mmd_preview` | 生成预览地址；源文件变更自动重建，默认复用缓存，返回绝对 URL（DSH_WEB_URL）与 `readyEvent` / `recommendedSelectors`；工作台以顶层文档提供，不在 iframe 内 |
| `mmd_asset`   | `action=list` 按 type/tag/keyword 过滤；`action=group` 按 tag / type / 显式 `group` 分组；`action=groups_set` 写有序资产组；`action=rule` 按需为图片生成 `{{art:名}}` 候选规则（不落盘） |

内容库的 schema 规范、字段类型与视图契约见 [docs/content.md](docs/content.md)，示例在 [templates/content](templates/content)。

## Skill

插件自带 `mmd-sandbox-dev`，模型在会话里加载它就能按固定流程做卡。入口是 `lib/skills/mmd-sandbox-dev/SKILL.md`，知识库在同目录的 `knowledge/`：

| 文件                   | 内容                                        |
| -------------------- | ----------------------------------------- |
| `platform.md`        | 平台入口、执行时机、事件、SDK、DOM、净化、CSS、正则机制、长度上限、CSP |
| `sbk.md`             | SBK 基座、配置字段、schema、modes、解析、存档、构建         |
| `persona-opening.md` | 人设标签、指代、写作红线、开场白三要素                       |
| `worldbook.md`       | 世界书结构、字段、蓝绿灯、预算                           |
| `regex.md`           | 6 键 JSON、规则字段、起手规则、替换写法、拆条                |
| `artwork.md`         | 资产表：按类型登记、tags 与查询分组；`@名` / `{{asset:名}}` 单一引用；按需生成 {{art:名}} 规则、data URL 限制 |
| `components.md`      | 状态栏、选项栏、全屏层、图鉴、地图、音乐、开屏、3D                |
| `content.md`         | 内容库 schema、字段类型、记录/单例、视图与注入 |
| `quality.md`         | 交付前检查、常见失败、验收口径                           |

## 工作台

会话页顶部「MMD 沙盒」标签或左侧栏入口打开同一个工作台。可编辑人设/开场白、世界书、内容数据、场景规则、白名单文本文件与资产，能构建、检查、预览。工作台按 schema 动态生成集合列表、记录表单和字段控件，资产行内可编辑 tags；没有 `content.schema` 的项目不会进入内容数据编辑。

## 外部资产

插件不提供生图、音乐等外部资产，提供外链通道：

- 资产表在 `src/artwork.json`，按文件类型分 `image` / `audio` / `video` / `other`；类型默认按扩展名推断，也可以显式写 `type`。每项可选 `tags`（字符串数组，自由标签、无白名单），用于检索与分组。正文、内容数据、SBK 配置里的地址都从这里来，`artwork.json` 是 URL 唯一真源。
- 内容库 asset 字段写 `@资产名`，其他内容字符串与 `sbk.config.json` 字符串写 `{{asset:资产名}}`；构建 / 检查时展开成 `src`，未知名字会报错。也继续接受 http(s) / data URL。
- 构建不为资产生成任何规则。正文需要图片时用 `mmd_asset action=rule` 生成 `{{art:名}}` 候选规则，自己抄进场景规则；其余类型只登记地址，供正文、规则或配置引用。
- 工作台「资产」页只填外链并编辑 tags；图片、音频、视频、其他按文件类型分组，预览直接走地址。asset 字段编辑器提供 `@资产名` 建议列表并预览解析结果。
- 项目不保存 `assets/`；外链失效时预览会空图或播放失败，交付前逐条确认。
- 展开后的地址按原文使用：脚本里直接赋给 `src` 即可，不要再 `encodeURI`。地址里的 `%20` 会被二次编码成 `%2520`，服务端返回 404 后浏览器报 `ERR_BLOCKED_BY_ORB`，表现为「载入中」后播放失败。要拼参数时只对参数段用 `encodeURIComponent`。

## 安全边界

工作台本地服务每次启动生成随机 token，`/mmd/` 下发 HttpOnly / SameSite=Strict Cookie，API、预览与下载都校验 token；Host 只接受回环地址，写请求校验 Origin，`?root=` 必须落在当前 DSH 活着的会话工作区（realpath）内，任意盘符/系统目录返回 403。项目预览以 CSP `sandbox`（不含 `allow-same-origin`）返回，工作台内嵌 iframe 同样隔离，`localStorage` 是内存 shim、刷新即清空；构建失败时预览返回 409 与 `problems`，不会拿旧预览冒充成功。完整体检与仍存风险见 [docs/security-model.md](docs/security-model.md)。

## 路线图

0.8.0 的安全与质量审计见 [docs/audit-0.8.0.md](docs/audit-0.8.0.md)。已交付能力与下一步计划见 [docs/roadmap.md](docs/roadmap.md)：0.7.5 已交付资产 `tags` 与查询/分组、内容 `record_list`、统一统计口径与预览就绪事件；0.7.6 已交付运行时按装配落盘、显式资产组、`singleton_patch` 精确路径与 `test_rule` 试跑；0.8.0 已交付构建产物指纹与规则变更摘要、稳定错误分类（`problems` 的 origin / code）、工作台前置校验与版本可见；0.8.1 新增 SBK `assets: "auto"`，按实际启用的 modes 装配运行时；skill 的内容创作手册已扩展到卡型、七步闭环、车卡与纯表单开场、状态栏、判定、多人群像、卡内档案与 CG、交付前压力测试与终检。0.8.2 收口安全与数据完整性：预览 sandbox/CSP 与 storage shim、HTTP token/Host/Origin/root 白名单、失败预览 409、项目文件 realpath containment 与原子事务写、构建器输入路径限制、`--inner-out` 取代 srcdoc 正则提取，以及 `type=module` 的明确报错。

## 依赖

- DeepSeek Harness（插件以 bundle 形式加载）
- Node.js ≥ 20
- Python 3：构建、校验、预览脚本需要。插件自动探测 `python3` / `python` / `py -3`。

## 许可

MIT。见 `LICENSE`。