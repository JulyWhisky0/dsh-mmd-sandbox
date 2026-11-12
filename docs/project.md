# 项目格式

一个项目就是 `<workspace>/projects/<slug>/` 下的一个目录。

```
projects/<slug>/
├─ project.json
├─ src/
│  ├─ persona.txt
│  ├─ beginning.txt
│  ├─ worldbook.json
│  ├─ sbk.config.json
│  ├─ sbk/
│  ├─ rules/            可选：@file: 规则源文件
│  ├─ artwork.json
│  ├─ content.schema.json 可选：内容库结构（新卡）
│  ├─ content.json      可选：内容库数据
│  ├─ views/             可选：内容库视图
│  └─ presets/
└─ .mmd/                构建产物
```

## 一个事实一个真源

| 事实 | 只改这里 |
| --- | --- |
| 人设 | `src/persona.txt` |
| 开场白 | `src/beginning.txt` |
| 世界书 | `src/worldbook.json` |
| 状态栏、场景规则、主题 | `src/sbk.config.json` 与 `src/sbk/` |
| 图片、音频、视频等资产 | `src/artwork.json`（纯外链 / data URL） |
| 项目元信息 | `project.json` |
| 内容库结构（可选） | `src/content.schema.json` |
| 内容库数据（可选） | `src/content.json` |
| 内容库视图（可选） | `src/views/` |

`.mmd/` 是产物，不要手改。

## 三个产物

`mmd_build` 生成：

- `.mmd/persona.txt`
- `.mmd/worldbook.json`
- `.mmd/regex.json`

直接导入 MMD 沙盒模式。`.mmd/` 不进 git，随时可重建。

## 平台上限

- 人设 ≤ 10000 字符
- 开场白 ≤ 4000 字符
- statusbar ≤ 200 字符
- 单条规则 replaceString ≤ 20000 字符
- 规则数 ≤ 130

规则数报告拆成两段：项目规则（`sceneRules` 条数）与 SBK 运行时规则（css/core/ui/hud/boot 等）；例如真实项目 49 = 33 + 16。build / check 返回 `ruleCounts {total, project, runtime}`。`mmd_project action=rules` 仍只列项目规则。

sceneRules 支持可选 `dynamicTrigger`（字符串或字符串数组）：它只告诉构建 / 检查这条规则由模型在运行时产出触发串，因此跳过该规则的 dead-rule WARN；不进入 regex.json，不跳过 error，也不改变任何产物字节。只给确实由运行时触发的规则加；误标会掩盖真正的死规则。示例见 [troubleshooting.md](troubleshooting.md#构建报规则会产出可见内容但匹配不到)。

## SBK 运行时

`src/sbk/` 在建卡时从插件复制，之后随卡冻结。`src/sbk.config.json` 顶层有两个可选字段控制装配与状态面板：

- `assets`：模块文件名数组。装配结果 = 列出的模块 ∪ 依赖闭包 ∪ `core-boot.js`，仍按固定顺序输出；省略时全量 19 个模块。写错模块名或运行时缺文件会在构建期报 ERROR。
- `statusRenderer`：`"sbk"`（默认）或 `"custom"`。`custom` 表示状态面板由项目自己渲染，要求 `modes.status` 为 `false`，并建议至少一条场景规则的 `findRegex` 命中 `protocolTag`；没有命中会报 WARN。

构建返回 `runtime { total, explicit, bundled, auto, skipped }`，同时写到 `.mmd/sbk-runtime.json`；它与 `ruleCounts.runtime`（运行时规则条数）不是一个东西。

## 资产表

`src/artwork.json`：

```json
{
  "items": [
    { "name": "邻居", "src": "https://example.com/neighbor.jpg" },
    { "name": "BGM", "src": "https://example.com/bgm.mp3" },
    { "name": "开场", "src": "https://example.com/opening.mp4", "type": "video" }
  ]
}
```

类型按扩展名 / data URL 推断，也可以显式写 `type`：`image`、`audio`、`video`、`other`。无扩展名的 CDN 地址建议显式写类型。地址只在资产表维护一次：内容 `asset` 字段写 `@资产名`，其他内容 / SBK 字符串写 `{{asset:资产名}}`，构建时展开；未知名字会报错。构建不为资产生成任何规则：图片需要 `{{art:名}}` 时用 `mmd_asset action=rule` 生成候选规则并写进场景规则；其余类型只登记地址，由正文、规则或配置引用。

只接受 `http(s)://` 外链或 data URL；项目不保存 `assets/` 本地文件。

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
- `src/views/*.mjs`：项目自己的视图；schema 的 `inject` 把视图写进 sceneRule。
- `mmd_build` 先按 schema 校验数据，再渲染视图；不再硬编码 `CM_DATA`。

`content` 必须同时声明 `schema` 与 `file`；缺少 `content.schema` 的旧内容库会被构建与检查拒绝。完整规范、字段类型与示例见 [内容库](content.md)。
