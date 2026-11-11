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
| `src/artwork.json` | 立绘表：图名到外链或本地文件的映射 |
| `src/presets/` | 用户预设 |

## 产物

`mmd_build` 生成 `.mmd/` 下的三个文件：

- `persona.txt`
- `worldbook.json`
- `regex.json`

`.mmd/` 是构建产物，不进 git；需要时重建。

## 素材

- 立绘、封面放 `assets/portraits/`、`assets/covers/`。
- 也可以在 `src/artwork.json` 里直接填外链，产物用外链，不依赖本地文件。
- 本地文件只用于工作台预览；导入到平台前，图片需要是公网地址或 data URL。

## 下一步

1. 写 `src/persona.txt`、`src/beginning.txt`、`src/worldbook.json`。
2. `mmd_build` 构建。
3. `mmd_check` 检查，要求 0 error。
4. 改过状态栏或界面后 `mmd_preview` 看实际页面。
