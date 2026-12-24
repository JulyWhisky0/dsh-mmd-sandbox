# {{name}}

MMD 沙盒模式（`chatVersion: 1`）角色卡项目，由 `dsh-mmd-sandbox` 的 `mmd_init` 生成。

## 目录结构

| 路径 | 职责（唯一真源） |
| --- | --- |
| `project.json` | 项目元信息、强调色与可选内容库声明 |
| `src/persona.txt` | 人设（上限 10000 字符） |
| `src/beginning.txt` | 第一句话 / 开场白（上限 4000 字符；公开发布 ≥200 字符） |
| `src/worldbook.json` | 独立世界书，允许 `{"entries":{}}`（单条正文上限 3000 字符，标题 ≤20 字符） |
| `src/publish.json` | 发布信息：标题、简介（各 ≤140 字符）、官方分区、自定义标签、原创属性与封面 |
| `src/sbk.config.json` | SBK 状态栏、选项栏、组件声明、主题、宿主换肤、场景规则与模块装配（默认 `assets: "auto"`） |
| `src/sbk/` | 可选的 SBK 运行时（36 模块，启用时补缺并裁剪未修改的原版模块） |
| `src/styles/` | 可选：`[data-host]` 宿主弹窗换肤平铺 CSS（`mmd_host_style` 管理） |
| `src/rules/` | 可选：大规则的 `@file:` 源文件 |
| `src/artwork.json` | 外链资产表（`items` + 可选有序 `groups`） |
| `src/tests/ui.json` | 可选：浏览器 UI 测试计划（不参与构建） |
| `.mmd/` | 构建与测试产物（不进 git，不要手改） |

纯文字或完全自研界面可设 `"assets": false`，保留自定义场景规则和宿主换肤。重新构建后用 `runtimeModules` 查看实际装载的模块。

## 资产与引用

- 资产地址统一登记在 `src/artwork.json`，只接受 `http(s)://` 或 `data:` URL。
- 内容库 `asset` 字段写 `@资产名`，其他字符串与 `sbk.config.json` 写 `{{asset:资产名}}`，构建时展开。
- 构建不自动生成图片规则；需要正文 `{{art:名}}` 规则时用 `mmd_asset(action="rule")` 按需生成。

## 开发与验收流程

1. 编辑 `src/persona.txt`、`src/beginning.txt`、`src/worldbook.json`、`src/publish.json` 与 `src/sbk.config.json`（可选 `mmd_host_style` 生成 `src/styles/host.css`）。
2. 运行 `mmd_build` 生成 `.mmd/persona.txt`、`.mmd/worldbook.json`、`.mmd/regex.json`。
3. 运行 `mmd_check(build=true)`（公开发布前加 `publish=true` 校验固定传输字数 2000–15000、开场白 ≥200 及 v3.5 合规）。
4. 涉及界面或样式改动时，运行 `mmd_preview` 检查页面与 `[data-host]` 宿主弹窗；有交互链路时编写 `src/tests/ui.json` 并运行 `mmd_ui_test`。
5. 导入平台时：新建卡并**首次保存前**选择「使用新版」聊天页；可走 `mmd_export` 导出 v2 整卡（`.mmd/card-v2.json` / `.mmd/card-v2.png`），或分离式导入（人设手工粘贴、世界书独立导入、正则走「导入正则」）。
