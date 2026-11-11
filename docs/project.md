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
│  ├─ artwork.json
│  └─ presets/
├─ assets/
│  ├─ images/
│  ├─ audio/
│  ├─ videos/
│  └─ other/
└─ .mmd/                构建产物
```

## 一个事实一个真源

| 事实 | 只改这里 |
| --- | --- |
| 人设 | `src/persona.txt` |
| 开场白 | `src/beginning.txt` |
| 世界书 | `src/worldbook.json` |
| 状态栏、场景规则、主题 | `src/sbk.config.json` 与 `src/sbk/` |
| 图片、音频、视频等资产 | `src/artwork.json` 与 `assets/` |
| 项目元信息 | `project.json` |
| 内容库（可选） | `src/content.json` 与 `src/content-templates/` |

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
    { "name": "开场", "src": "assets/videos/opening.mp4" }
  ]
}
```

类型按扩展名 / data URL 自动推断：`image`、`audio`、`video`、`other`。图片在构建时生成 `{{art:名}}` 规则；音频、视频、其他只登记地址，由正文、规则或配置直接引用。

外链优先；本地路径只在工作台预览里可用。

## 内容库

`project.json` 里声明 `content` 才启用：

```json
{
  "content": { "file": "content.json", "templates": "content-templates" }
}
```

内容库的渲染模板是项目自己的，插件只做校验与渲染调用。
