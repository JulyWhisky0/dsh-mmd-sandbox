# 项目格式

一个项目就是 `<workspace>/projects/<slug>/` 下的一个目录。

```
projects/<slug>/
├─ project.json
├─ src/
│  ├─ persona.txt
│  ├─ beginning.txt
│  ├─ worldbook.json
│  ├─ publish.json      发布信息：标题、简介（各 ≤140）、官方分区、标签、封面与原创属性
│  ├─ cover.<ext>       可选：本地上传的封面图（png/jpg/webp/gif/avif，≤12 MB）
│  ├─ sbk.config.json
│  ├─ sbk/
│  ├─ styles/           可选：`[data-host]` 宿主弹窗换肤平铺 CSS
│  ├─ rules/            可选：@file: 规则源文件
│  ├─ artwork.json
│  ├─ content.schema.json 可选：内容库结构（新卡）
│  ├─ content.json      可选：内容库数据
│  ├─ views/             可选：内容库视图
│  ├─ tests/             可选：浏览器 UI 测试计划（ui.json）
│  └─ presets/
└─ .mmd/                构建产物与测试产物
```

## 一个事实一个真源

| 事实 | 只改这里 |
| --- | --- |
| 人设 | `src/persona.txt` |
| 开场白 | `src/beginning.txt` |
| 世界书 | `src/worldbook.json`，无条目时保留 `{"entries":{}}`，也接受 `{"entries":[]}` |
| 发布信息（标题/简介/分区/标签/封面） | `src/publish.json` 与可选本地图 `src/cover.<ext>` |
| 状态栏、场景规则、主题与宿主换肤 | `src/sbk.config.json`、`src/sbk/` 与 `src/styles/*.css` |
| 图片、音频、视频等资产 | `src/artwork.json`（纯外链 / data URL） |
| 项目元信息 | `project.json` |
| 内容库结构（可选） | `src/content.schema.json` |
| 内容库数据（可选） | `src/content.json` |
| 内容库视图（可选） | `src/views/` |
| 浏览器 UI 测试计划（可选） | `src/tests/*.json` |

`.mmd/` 是产物，不要手改。`.mmd/test/` 是 UI 测试产物，也不是源文件。

## 三个产物

`mmd_build` 生成：

- `.mmd/persona.txt`
- `.mmd/worldbook.json`
- `.mmd/regex.json`

直接导入 MMD 沙盒模式。`.mmd/` 不进 git，随时可重建。构建返回 `artifacts`，每项为 `{ name, file, bytes, sha256 }`（`file` 是项目内相对路径，如 `.mmd/regex.json`），并写进 `.mmd/build.json` 供后续核对：

```json
{
  "artifacts": [
    { "name": "regex.json", "file": ".mmd/regex.json", "bytes": 581458, "sha256": "…" },
    { "name": "worldbook.json", "file": ".mmd/worldbook.json", "bytes": 170687, "sha256": "…" },
    { "name": "persona.txt", "file": ".mmd/persona.txt", "bytes": 10467, "sha256": "…" }
  ]
}
```

同一份文件有字节数或 sha256 变化就说明产物被实际改动；用它可以区分「构建成功但内容没变」和「真的变了」。

`.mmd/build.json` 的 `ok` 是「这个项目当前是否构建成功」的权威状态。`projectSummary.built` 与 `previewInfo.buildOk` 都读它；只有没有 `build.json` 的旧项目，才回退到「有 regex.json」。构建失败时旧三产物不会被覆盖，但 `built` 必须按失败处理，预览也不会拿旧 `preview-inner.html` 冒充成功。预览生成器把未转义的 iframe 内层直接写到 `--inner-out` 临时文件，引擎读取后再原子替换 `.mmd/preview-inner.html`，不再从 `preview.html` 的正则抓 `srcdoc`。

`.mmd/preview.html` 是本地诊断外壳：片段 iframe 保留 `allow-same-origin` 才能测量内容高度，只在本地直接打开时使用，不要放到带敏感同源数据的站点上；工作台返回的是 `.mmd/preview-inner.html`，由服务端加 CSP `sandbox` 后提供。

## UI 测试

`mmd_ui_test` 读取项目里的 `src/tests/*.json`（默认 `src/tests/ui.json`），在预览页上执行数据驱动步骤，输出到 `.mmd/test/<时间戳>/`，并在每次运行后同步镜像到稳定别名目录 `.mmd/test/latest/`（返回 `latestDir`）。计划示例、步骤表与选择器约定见 [skill 的 testing.md](../lib/skills/mmd-sandbox-dev/references/testing.md)。

- 测试计划是项目数据，走工作台文件白名单与原子写；不参与构建，不进入 persona / worldbook / regex 三产物。
- 支持 `waitForVisible`（校验自身及祖先可见）、`waitForStable`（等待有限时动画/过渡收尾）、`waitForGone`、`expectText` / `expectValue`（非表单控件报 `expectText` 提示），超时自动给出相近选择器拼写建议；多步失败截图按 `failure-step-<N>.png` 保存不互相覆盖。
- 没有 `src/tests/ui.json` 时跑内置 smoke：等预览根节点、确认唯一、截一张图。
- 运行需要 Node.js ≥22（全局 `WebSocket`）和本机 Edge / Chrome / Chromium；工具用临时 profile，正常结束会删除。
- `plan.unsafe=true` 才允许 `evaluate`；`open` 与 `evaluate` 能操作被测页面，只运行本项目自己的计划。
- 截图可能包含卡内正文与立绘，`git` 不提交 `.mmd/test/`；预览的 storage 是内存 shim，UI 测试不能证明跨设备持久化。

构建输入路径同样有边界：`assetDir`、`presets` 里的文件与 `hostStyles` 都必须落在项目 `src/` 内（经 realpath，symlink 越界也算），绝对路径与 `../` 会被构建器拒绝；唯一例外是插件自带的只读 SBK 运行时目录。需要外部宿主 CSS 时先复制进 `src/`。

工作台的访问令牌、工作区根目录白名单、预览 sandbox 与文件写入边界见 [security-model.md](security-model.md)。

## 构建报告与错误分类

`mmd_build` 与 `mmd_check` 都返回稳定的 `problems` 数组，每项：

```json
{
  "level": "error",
  "origin": "rules",
  "code": "rule-script-syntax",
  "message": "规则[broken-script] 脚本语法错误：…",
  "rule": "broken-script",
  "line": 3
}
```

- `level` 只有 `error` / `warning`。
- `origin` 固定枚举：`project`（人设 / 开场白 / 世界书 / 公开字数门槛）、`publish`（标题 / 简介 / 分区 / SFW 冲突 / 合规扫描）、`schema`（内容库结构）、`content`（内容数据与视图）、`assets`（资产表与资产组）、`rules`（场景规则、脚本语法与 `[data-host]` 宿主 CSS 校验）、`sbk`（SBK 配置与运行时装配）、`build`（构建器与产物）、`runtime`（卡内运行时版本）、`preview`（预览）。
- `code` 至少覆盖 `persona-equals-beginning`、`rule-dead`、`rule-script-syntax`、`rule-size`、`statusbar-token-unmatched`、`host-css-root`、`host-css-url`、`host-css-nesting`、`host-css-has`、`host-css-bare-selector`、`publish-*`、`asset-problem`、`content-problem`、`content-view-unused`、`content-inject-duplicate`、`sbk-problem`、`build-problem`、`build-failed`、`asset-json-invalid`、`runtime-version`；自动化按 `origin + code` 分支，不匹配中文文案。
- `rule` / `line` 仅在能定位时出现；`message` 保留可读文案，用于展示。

构建器日志里的 `WARNING` 与 `ERROR` 都会被解析；规则名、资产名等会被归到对应 `origin`。构建器只给了数量而没给逐条文案时，会出现一条 `build-problem`，message 为「构建器报告 N 条错误（见 build.log）」，不会静默。

`mmd_build` 工具遇到可分类失败会返回 `ok=false` 与 `problems`，不写新产物。脚本语法错误时，构建器仍会跑完（保留 dead-rule 等 WARN），随后恢复旧的 `.mmd/regex.json` / `worldbook.json` / `persona.txt` / `sbk-runtime.json`，只更新 `.mmd/build.log` 与失败 `.mmd/build.json`。只有无法分类的环境异常才抛出。`build_sbk.py` 以非零退出（例如配置错误）时也会写 `.mmd/build.log`，`buildProject` 的异常带 `problems`；`mmd_check build=true` 会合并这些分类，同时保留一条 `build-failed`。

`checkProject` 的每项 `checks` 也带 `origin`，顶层 `problems` 是所有非 ok 检查的映射。`mmd_check` 带 `build=true` 时，构建失败会记 `build-failed`（`origin=build`）并合并构建器 `problems`；构建成功才记 `ok`。资产表 JSON 损坏时 `mmd_build` 直接失败（`origin=assets`、`code=asset-json-invalid`），不继续构建、不覆盖旧产物。

## 规则变更摘要

构建前会读旧的 `.mmd/regex.json`，按 `scriptName` 为每条规则算指纹 `sha256(JSON.stringify({ findRegex, replaceString }))`；构建后返回 `ruleDiff`：

```json
{
  "firstBuild": false,
  "total": 49,
  "added": 1,
  "removed": 0,
  "changed": 1,
  "unchanged": 47,
  "addedRules": ["new-rule"],
  "removedRules": [],
  "changedRules": ["mmd-snap"],
  "truncated": false
}
```

规则名数组各最多 50 条，超出时 `truncated: true`。`mmd_build` 传 `diff: true` 时额外返回 `entries`，逐条给 `{ scriptName, kind: "added" | "removed" | "changed", before?, after? }`，`before` / `after` 是指纹前 12 位；`diff` 只影响返回值，不写文件、不改产物。`.mmd/build.json` 只保存摘要，不保存 `entries`。

## 平台上限

- 角色名 / 世界书标题 ≤ 20 字符
- 人设 ≤ 10000 字符
- 开场白 ≤ 4000 字符（公开发布要求 ≥ 200 字符）
- 世界书单条正文 ≤ 3000 字符
- 公开固定传输字符（人设 + 已启用、常驻、100% 概率世界书正文）：2000–15000 字符（传 `mmd_check(..., publish=true)` 校验）；未传 `publish=true` 且 `publish.json` 未配置分区/标签/开场/封面时，`mmd_check` 返回 `publishMetrics: null`，避免 `inRange:false` 被误读为校验失败
- statusbar ≤ 200 字符；`ruleSizes.statusbar` 与 `statusbar-capacity` 检查给出 `chars` / `limit` / `remaining` / `placeholders` / `ruleCount`
- 单条规则 replaceString ≤ 20000 字符（构建默认按 18000 留余量）
- 规则总数 ≤ 130

规则数报告拆成两段：项目规则（实际输出的 `sceneRules` 条数）与自动生成规则（含独立宿主 CSS），例如 42 = 33 + 9。build / check / `mmd_project action=inspect` 都返回同一口径的 `ruleCounts {total, project, runtime}` 与 `assetCount`：已构建项目优先读 `.mmd/build.json` 的记录，没有构建记录时回退到「当前 regex + 当前配置」计算；未构建时 inspect 的 `ruleCounts` 为 `null`，不伪造 0。`mmd_project action=rules` 仍只列项目规则（含 `limit: 18000` 与 `remaining` 余量）；`mmd_build` 与 `mmd_check` 返回 `ruleSizes`（含 `limit`、`max`、`nearLimit`、`statusbar` 及 Top 10 / 全量 `rules`）；`nearLimit` 中 ≥15000 字符的项目规则附 `topLevel`（顶层 `function` / `var` / `const` 名与字符数，按体积降序）。

sceneRules 支持可选 `dynamicTrigger`（字符串或字符串数组）：它只告诉构建 / 检查这条规则由模型在运行时产出触发串，因此跳过该规则的 dead-rule WARN；不进入 regex.json，不跳过 error，也不改变任何产物字节。只给确实由运行时触发的规则加；误标会掩盖真正的死规则。错误码说明见 [troubleshooting.md](troubleshooting.md#如何阅读-problems)。

## SBK 运行时

默认模板复制 `src/sbk/`。纯文字或完全自研卡可用 `mmd_init(slug="story", name="故事", sbk=false)`，得到空世界书、无状态示例的人设和开场白，以及零规则配置。构建不创建 `src/sbk/`。

已有卡可用 `mmd_project(action="inspect", slug="story")` 查看 `config.assets`。先记下原值，再用 `mmd_project(action="set_sbk", slug="story", assets=false)` 切换，重建后查看 `runtimeModules` 和 `ruleCounts`。恢复时传回原值。

| `src/sbk.config.json` 的 `assets` | 装配结果 |
| --- | --- |
| `false` | 不加载 SBK 基础 CSS、模块、HUD、启动脚本或自动选项栏。跳过模板原样的 `mmd-snap` 和无自定义规则消费的默认 `{{hud}}`。保留独立场景规则与显式挂载的宿主 CSS。 |
| `"auto"`（新卡默认） | 按 `modes`、`statusRenderer`、`components` 自动推导入口并补齐依赖。模式全关、`protocolTag: null`、空状态栏且无场景规则、启用组件或预设的纯文字卡自动跳过运行时。 |
| 非空模块文件名数组 | 按固定顺序打包指定模块、依赖和 `core-boot.js`。模块名拼写错误会在构建时报错。 |
| 省略字段 | 全量装配 36 个模块。工具传 `assets="all"` 会删除该字段。 |

关闭时保留原文件里的模式、主题和组件配置，跳过模块补缺和裁剪。已有项目的正文不会自动改写，切换后应检查人设里的输出约定和开场白示例。若脚本仍调用 `SBK.*`，请使用自动装配或白名单。

相关配置还有两项。

- `statusRenderer`：`"sbk"`（默认）或 `"custom"`。`custom` 表示状态面板由项目自己渲染，要求 `modes.status` 为 `false`，并建议至少一条场景规则的 `findRegex` 命中 `protocolTag`；没有命中会报 WARN。若自研卡或纯文字卡完全不使用文本状态协议块，可在 `modes.status=false` 且 `modes.pinned=false` 时显式设 `"protocolTag": null` 跳过该检查并省略 `SBK.boot` 的 `protocolTag` 字段。
- `hostStyles`：相对 `src/` 的 `[data-host]` 平铺 CSS 路径数组（如 `["styles/host.css"]`），由 `mmd_host_style` 管理并在构建期独立编译为 `sbk-host-css`。

构建返回 `runtime`，同时写到 `.mmd/sbk-runtime.json`：

```json
{
  "schemaVersion": 1,
  "pluginVersion": "0.2.2",
  "total": 36,
  "explicit": false,
  "bundled": ["core.js", "…"],
  "auto": [],
  "skipped": [],
  "hashes": { "core.js": "sha256…" },
  "restored": [],
  "pruned": []
}
```

- 构建开始时，`lib/vendor/sbk` 中缺失的文件会补进 `src/sbk/`，已有文件不覆盖；`restored` 记录本次补入、且构建成功后仍在 `src/sbk/` 的文件名。若补入的模块随后被 `assets` 裁剪，不会留在 `restored` 里。
- 运行时启用且构建成功后，只裁剪未被选中且内容与插件内置版本相同的 JS 模块。保留改过的模块、`base.css` 和自定义文件。`pruned` 记录本次删掉的模块（完整清单，不受 `restored` 过滤影响）。构建失败不裁剪，`restored` 保留本次补入的全部文件名，`pruned` 为 `[]`。
- `hashes` 是本次 `bundled` 模块在磁盘上的 sha256；`pluginVersion` 是写出这份清单时的插件版本（来自 `package.json`）。
- 它与 `ruleCounts.runtime`（运行时规则条数）不是一个东西。`mmd_project action=inspect`、`mmd_build`、`mmd_check` 顶层都返回 `pluginVersion` 与 `runtimeModules`（即清单里的 `bundled`，没有清单时为 `[]`），便于核对卡内运行时是否与当前插件一致。
- `mmd_check` 发现 `.mmd/sbk-runtime.json` 的 `pluginVersion` 与当前插件版本不同时，加一条 `runtime-version` 警告（`origin=runtime`）：「卡内运行时由插件 X 构建，当前插件 Y；重新构建可对齐」。只提示，不自动改卡；没有清单不报；重新构建后消失。

## 资产表

`src/artwork.json`：

```json
{
  "items": [
    { "name": "邻居", "src": "https://example.com/neighbor.jpg", "tags": ["立绘", "邻居"] },
    { "name": "BGM", "src": "https://example.com/bgm.mp3", "tags": ["音乐"] },
    { "name": "开场", "src": "https://example.com/opening.mp4", "type": "video" }
  ],
  "groups": [
    { "key": "cast", "label": "主演", "default": "邻居", "items": ["邻居"] },
    { "key": "audio", "items": ["BGM"] }
  ]
}
```

类型按扩展名 / data URL 推断，也可以显式写 `type`：`image`、`audio`、`video`、`other`。无扩展名的 CDN 地址建议显式写类型。地址只在资产表维护一次：内容 `asset` 字段写 `@资产名`，其他内容 / SBK 字符串写 `{{asset:资产名}}`，构建时展开；未知名字会报错。构建不为资产生成任何规则：图片需要 `{{art:名}}` 时用 `mmd_asset action=rule` 生成候选规则并写进场景规则；其余类型只登记地址，由正文、规则或配置引用。

`tags` 是可选的自由字符串数组：保存时 trim、拒绝空项、去重并保留首次顺序；它不参与构建，只用于 `mmd_asset action=list/group` 过滤与分组。标签没有词表白名单，`tags: []` 等同省略。

`groups` 是可选的显式资产组，顺序即展示顺序：

- 每组 `{ key, label?, default?, items }`；`key` 非空且全表唯一，`label` 省略时等于 `key`。
- `items` 非空，引用资产表 `items` 里已有的名字，组内不能重复；一个资产可以属于多个组。
- `default` 必须在组内；省略或失效时读取结果取组内第一项。
- `mmd_asset action=group groupBy=group` 先套用 type/tag/keyword 过滤，再按组返回，过滤后空组省略；`default` 返回资产摘要或 null。
- `mmd_asset action=groups_set` 只覆盖 `groups`，资产 `items` 原样写回；`saveArtwork` 显式传 `groups` 时严格校验，省略时保留现有组并过滤已删资产与空组，传 `[]` 清空。
- 视图用 `helpers.assetGroup(key)` 取 `{ key, label, items, default }`（组不存在直接报错），或用 `helpers.assetGroup(key, { optional: true })` / `helpers.assetGroupOptional(key)` 在组未就绪时安全回退空组 `{ key, label: key, items: [], default: null }`。

资产地址只接受 `http(s)://` 外链或 data URL；项目不保存 `assets/` 本地文件。

## 内容库

内容库不是固定表，也不是每张卡都必须有。新卡用 schema 模式：

```json
{
  "content": {
    "schema": "content.schema.json",
    "file": "content.json"
  }
}
```

- `src/content.schema.json`：类型、字段、集合、单例、引用、约束、视图。
- `src/content.json`：`collections` + `singletons`。
- `src/views/*.mjs`：项目自己的视图；schema 的 `inject` 把视图写进 sceneRule。多视图共享辅助模块时在 `src/views/` 放置公共 `.mjs`（不写入 `schema.views`）并通过 `await helpers.import('./shared.mjs')` 加载，按文件摘要失效缓存且限制在 `src/` 内。
- `mmd_build` 先按 schema 校验数据，再渲染视图；不再硬编码 `CM_DATA`。

`content` 必须同时声明 `schema` 与 `file`；缺少 `content.schema` 的旧内容库会被构建与检查拒绝。完整规范、字段类型与示例见 [内容库](content.md)。
