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

类型按扩展名 / data URL 推断，也可以显式写 `type`：`image`、`audio`、`video`、`other`。无扩展名的 CDN 地址建议显式写类型。图片在构建时生成 `{{art:名}}` 规则；音频、视频、其他只登记地址，由正文、规则或配置直接引用。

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

旧卡仍可声明：

```json
{
  "content": { "file": "content.json", "templates": "content-templates" }
}
```

legacy 模式只用于迁移期。完整规范、字段类型、示例与迁移见 [内容库](content.md)。
