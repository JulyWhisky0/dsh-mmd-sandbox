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
| `src/artwork.json` | 资产表：名字、类型、外链；按图片 / 音频 / 视频 / 其他分组 |
| `src/presets/` | 用户预设 |

## 产物

`mmd_build` 生成 `.mmd/` 下的三个文件：

- `persona.txt`
- `worldbook.json`
- `regex.json`

`.mmd/` 是构建产物，不进 git；需要时重建。

## 资产

- 资产只登记在 `src/artwork.json`，地址必须是 http(s) 外链或 data URL；项目不保存 `assets/`。
- 构建不生成资产规则；正文要 `{{art:名}}` 时用 `mmd_asset action=rule` 生成候选规则，或直接在规则里写地址。
- 非正文位置（状态栏、选项栏、图鉴、脚本、内容数据）直接引用地址，构建不注入。
- 资产按文件类型分，不按用途分。

## 规则

- 小规则直接写在 `src/sbk.config.json` 的 `sceneRules[].replaceString`。
- 大脚本放 `src/rules/<name>.js`，配置里写 `"replaceString": "@file:rules/<name>.js"`。
- 用 `mmd_project(action="rule", name=...)` 单条读取，`action="patch_rule"` 单条写入；写前会做脚本语法检查。

## 下一步

1. 写 `src/persona.txt`、`src/beginning.txt`、`src/worldbook.json`。
2. `mmd_build` 构建。
3. `mmd_check` 检查，要求 0 error；build 与 check 的 warn 数量应一致。
4. 改过 UI 或规则后 `mmd_preview` 看实际页面。
