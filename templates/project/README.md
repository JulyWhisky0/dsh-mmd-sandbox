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
| `src/artwork.json` | 资产表：名字到外链或本地文件的映射，类型按扩展名推断 |
| `src/presets/` | 用户预设 |

## 产物

`mmd_build` 生成 `.mmd/` 下的三个文件：

- `persona.txt`
- `worldbook.json`
- `regex.json`

`.mmd/` 是构建产物，不进 git；需要时重建。

## 素材

- 上传按类型落在 `assets/images/`、`assets/audio/`、`assets/videos/`、`assets/other/`。
- 也可以在 `src/artwork.json` 里直接填外链，产物用外链，不依赖本地文件。
- 图片在构建时生成 `{{art:名}}` 规则；音频、视频、其他只登记地址。
- 本地文件只用于工作台预览；导入到平台前，外链需要是公网地址，图片也可以用小体积 data URL。

## 下一步

1. 写 `src/persona.txt`、`src/beginning.txt`、`src/worldbook.json`。
2. `mmd_build` 构建。
3. `mmd_check` 检查，要求 0 error。
4. 改过状态栏或界面后 `mmd_preview` 看实际页面。
