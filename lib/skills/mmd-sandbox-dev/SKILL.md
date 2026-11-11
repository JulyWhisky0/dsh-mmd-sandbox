---
name: mmd-sandbox-dev
description: 开发、修改、构建和验收 MMD 沙盒模式（chatVersion=1）的角色卡项目。新建卡用 mmd_init 脚手架，再写人设、开场白、世界书、SBK 状态栏与场景规则、素材表，最后 mmd_build / mmd_check / mmd_preview。触发：MMD 沙盒、角色卡、新建角色卡、世界书、SBK、状态栏、导入正则、立绘表、mmd_init、mmd_build、mmd_check、mmd_preview。
---

# MMD 沙盒角色卡开发

本插件唯一的 skill。旧 tavern-mmd、generating-role-card、fictional-erotica 全文都在本目录的 references/ 下，作为分册查阅，不注册成独立 skill。

## 先判断：新建还是改已有

- **空白工作区、要一张新卡**：先 `mmd_init`，不要手写目录。
- **已经有 `projects/<slug>/`**：先 `mmd_project(action="inspect", slug=...)`，版本与字数以项目文件为准。

## 新建一张卡

1. `mmd_init(slug="...", name="...", title="...", summary="...")`
   - slug 用小写字母、数字、连字符。
   - 生成 `<当前工作区>/projects/<slug>/`：源文件、SBK 运行时、素材目录、立绘表。
2. 只改源文件：
   - `src/persona.txt`：人设，≤10000 字符。
   - `src/beginning.txt`：开场白，≤4000 字符；结尾保留 `[状态]…[/状态]` 块。
   - `src/worldbook.json`：世界书。
   - `src/sbk.config.json`：状态栏、场景规则、主题。
3. 素材：在 `src/artwork.json` 里写图名到地址的映射；正文用 `{{art:图名}}`。图片由用户上传或提供外链，插件不生图。
4. `mmd_build(slug)`，读 errors / warnings。
5. `mmd_check(slug, build=true)`，要求 0 error。
6. 改过状态栏、HUD、主题、布局：`mmd_preview(slug)` 看实际页面。

## 先读哪本

| 问题 | 读 |
| --- | --- |
| 平台能力、上限、选择器、事件、净化、存档 | references/tavern-mmd/references/platforms/mmd-sandbox.md |
| 真实聊天页外壳与钩子契约 | references/tavern-mmd/references/platforms/real-page-contract.md |
| 人设标签、玩家指代 | references/generating-role-card/references/persona-format.md |
| 角色字段、世界设定落点 | references/tavern-mmd/references/creation/character.md |
| 世界书设计 | references/tavern-mmd/references/creation/worldbook.md |
| 开场白 | references/tavern-mmd/references/creation/opening.md |
| 文风条目的位置 | references/tavern-mmd/references/creation/style.md |
| 状态栏 / 阅读主题 / SBK 基座 | references/tavern-mmd/references/beautify/sandbox-kit.md |
| 宿主弹窗换肤 | references/tavern-mmd/references/beautify/sandbox-host-styles.md |
| 风格 token / 六维度 | references/tavern-mmd/references/beautify/style-system.md |
| 正则规则 | references/tavern-mmd/references/beautify/regex-rules.md 与 output/regex-output.md |
| 同层卡 / 自绘聊天网页 | references/tavern-mmd/references/creation/sandbox-same-layer-card.md |
| 角色卡 JSON | references/tavern-mmd/references/output/card-json.md |
| 世界书 JSON | references/tavern-mmd/references/output/worldbook-json.md |
| 导入正则 JSON | references/tavern-mmd/references/output/regex-output.md |
| 交付前检查 | references/tavern-mmd/references/quality/checklist.md |
| 做卡流程（功能介绍/规划/制作/检查/验收/继续） | references/generating-role-card/SKILL.legacy.md |
| SDK 写法（逐节可贴） | references/generating-role-card/authoring/04-sdk.md |
| SDK 契约与能力名 | references/generating-role-card/authoring/contract.json |
| 舞台游戏基线、存档、续档 | references/generating-role-card/references/stage-game-brief.md |
| 验收清单 | references/generating-role-card/references/acceptance.md |
| 宿主主题桥 | references/generating-role-card/references/host-theme-bridge.md |
| 文笔、亲密场景、语言校准 | references/fictional-erotica/SKILL.legacy.md 与 references/fictional-erotica/references/ |
| 旧脚本说明 | references/tavern-mmd/scripts/README.md |
| SBK 生成器说明 | references/tavern-mmd/assets/sandbox-kit/README.md |
| SBK 协议 | references/tavern-mmd/assets/sandbox-kit/sbk/协议说明.md |

## 工作台

- 会话页顶部的「MMD 沙盒」标签由插件的 conversation.view 注册；左侧栏另有同名入口。
- 工作台与工具共用同一套引擎；保存内容数据前会跑 checkContent。
- 左侧栏底部可切换工作区；项目始终是所选工作区的 `projects/`。
- 工作台可做：概览、人设/开场白编辑、世界书可视化编辑、内容数据编辑、文本文件编辑、立绘表与素材、构建、检查、预览、三产物下载。

## 目录

```
<workspace>/projects/<slug>/    一个项目一张卡
  project.json                  名称、版本、状态、强调色、build.presets、content 配置
  src/persona.txt               人设，构建时注入 personality
  src/beginning.txt             开场白，构建时注入 beginning
  src/worldbook.json            世界书
  src/sbk.config.json           SBK 状态栏、场景规则、主题
  src/sbk/                      SBK 运行时，由插件复制
  src/artwork.json              立绘表：图名 → 外链或本地文件
  src/presets/                  用户预设
  src/content.json              可选内容库
  src/content-templates/        内容库渲染模板
  assets/                       定稿图、封面、提示词
  .mmd/                         构建产物，git 忽略
```

插件自身：

```
lib/engine/                     项目读取、脚手架、构建、检查、预览、内容渲染
lib/web/                        工作台前端与服务端路由
lib/vendor/                     build_sbk.py、validate.py、build-preview.py、SBK 运行时
lib/skills/mmd-sandbox-dev/     唯一 skill
templates/project/              mmd_init 使用的项目模板
```

## 工具面

- `mmd_init(slug, name, title?, summary?, accent?)`：在空白工作区生成项目骨架。
- `mmd_project(action=list|inspect, slug?)`：列出项目或读取一个项目。
- `mmd_build(slug)`：注入人设/开场白、渲染内容数据、构建 `.mmd/regex.json` 与 `.mmd/worldbook.json`，同时写出 `.mmd/persona.txt`。
- `mmd_check(slug, build?)`：静态门禁；build=true 时先重建。
- `mmd_preview(slug)`：生成 panorama 预览，返回 `/mmd/preview/<slug>/`。
- `mmd_asset(slug)`：列出资产。

## 标准流程（改已有卡）

1. `mmd_project(action="inspect", slug=...)` 确认版本、字数和构建状态。
2. 只改源文件；不要手改 `.mmd/` 产物。
3. `mmd_check(slug)` 看静态门禁；改过内容或 SBK 后传 `build=true`。
4. `mmd_build(slug)` 重建，读 errors / warnings / content。
5. 改过状态栏、HUD、主题、布局，必须 `mmd_preview(slug)` 看实际页面。
6. 交付前再跑一次 `mmd_check`，要求 0 error。

## 硬规则

- 平台固定为 MMD 沙盒 chatVersion:1。新建卡时必须在首次保存前选「使用新版」聊天页；漏了这一步，SDK 与选择器全部失效且页面不报错。
- 导入正则 JSON 顶层只认 chatVersion、pageDepth、statusbar、beginning、personality、regex_scripts；世界书是独立 JSON，不塞进导入正则。
- 数字上限只以 references/tavern-mmd/references/platforms/mmd-sandbox.md §8 为准；本文件不复制另一套数字。
- 一个事实一个真源：人设只在 persona.txt，开场白只在 beginning.txt，世界书只在 worldbook.json，SBK 只在 sbk.config.json + sbk/，立绘只在 artwork.json，内容只在 content.json。
- 不把 references 里的旧路径、旧脚本当作当前运行依赖；需要旧实现时先读，再映射到本项目路径。
- 不把 .mmd/、临时文件、截图、数据库提交进 git。

## 内容库

- 内容数据编辑器和 `/mmd/api/project/<slug>/content` 是项目级能力；只要 `project.json` 声明了 `content` 就能用。
- 渲染器与 `content-templates` 由项目自己提供；插件的 `content.mjs` 校验结构并调用模板。脚手架默认不带内容库。
- 改内容库时只改 `src/content.json`；保存时 checkContent 会校验 id、主角数量、角色序、字段上限和级联关系。

## 素材与图片

- 插件不生成图片。素材来源只有两种：用户在工作台上传，或在 `artwork.json` 里填外链。
- `artwork.json` 的每一条在构建时生成一条场景规则，把正文里的 `{{art:图名}}` 替换成 `<img>`。
- 外链优先。本地 `assets/` 路径只在工作台预览里可用；导入平台前要换成公网地址或 data URL。
- 单张上传上限 12 MB，支持 png / jpg / webp / gif。

## 文档纪律

- 不写用户没有指定的工作流、尺寸、步数、CFG、采样器、端口、模型默认组合。
- 文档只写相对路由和当前项目事实；环境地址、模型清单、版本号变化时改 `project.json` 或对应配置，不在多处复制。
- 不写任何本机路径、用户名、盘符或固定端口。
- 旧 skill 全文保留在 references/；新结论与旧手册冲突时，以平台真源和当前项目文件为准，并在交付说明里指出差异。
