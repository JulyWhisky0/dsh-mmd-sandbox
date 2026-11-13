# {{name}}

MMD 沙盒角色卡项目，由 `dsh-mmd-sandbox` 的 `mmd_init` 生成。

## 源文件

| 文件 | 内容 |
| --- | --- |
| `src/persona.txt` | 人设，构建时注入 `personality`，上限 10000 字符 |
| `src/beginning.txt` | 开场白，构建时注入 `beginning`，上限 4000 字符 |
| `src/worldbook.json` | 世界书，构建时原样输出 |
| `src/sbk.config.json` | SBK 状态栏、场景规则、主题 |
| `src/sbk/` | SBK 运行时，从插件复制，不要手改 |
| `src/rules/` | 可选：大规则用 `@file:` 引用的脚本 / CSS / HTML |
| `src/artwork.json` | 资产表：名字、类型、外链、可选 tags；按图片 / 音频 / 视频 / 其他分组 |
| `src/presets/` | 用户预设 |

## 产物

`mmd_build` 生成 `.mmd/` 下的三个文件：

- `persona.txt`
- `worldbook.json`
- `regex.json`

`.mmd/` 是构建产物，不进 git；需要时重建。构建返回 `artifacts`（每个文件的字节数与 sha256）和 `ruleDiff`（相对上次构建的规则增删改）；`problems` 用稳定的 `origin` / `code` 分类错误（如 `rule-dead`、`rule-script-syntax`、`asset-json-invalid`），构建失败时不会只留下一句中文。

## 资产

- 资产只登记在 `src/artwork.json`，地址必须是 http(s) 外链或 data URL；项目不保存 `assets/`。
- 构建不生成资产规则；正文要 `{{art:名}}` 时用 `mmd_asset action=rule` 生成候选规则，或直接在规则里写地址。
- 非正文位置（状态栏、选项栏、图鉴、脚本、内容数据）直接引用地址，构建不注入。
- 资产按文件类型分，不按用途分；需要按用途检索时写自由 `tags`（字符串数组），用 `mmd_asset action=list/group` 查询。

## 规则

- 小规则直接写在 `src/sbk.config.json` 的 `sceneRules[].replaceString`。
- 大脚本放 `src/rules/<name>.js`，配置里写 `"replaceString": "@file:rules/<name>.js"`。
- 用 `mmd_project(action="rule", name=...)` 单条读取，`action="patch_rule"` 单条写入；写前会做脚本语法检查。

## 下一步

1. 写 `src/persona.txt`、`src/beginning.txt`、`src/worldbook.json`。
2. `mmd_build` 构建。
3. `mmd_check` 检查，要求 0 error；build 与 check 的 warn 数量应一致。先看 `problems` 的 `origin` / `code`；卡内运行时版本与当前插件不同会有一条 `runtime-version` 警告，重新构建即可对齐。
4. 改过 UI 或规则后 `mmd_preview` 看实际页面。
5. 工作台保存内容数据前会校验 asset 字段的 `@资产名`；有缺失先补 `src/artwork.json` 或改名字。
