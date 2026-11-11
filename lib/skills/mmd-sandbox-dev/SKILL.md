---
name: mmd-sandbox-dev
description: 开发、修改、构建和验收 MMD 沙盒模式（chatVersion=1）的角色卡项目。新建卡用 mmd_init 脚手架，再写人设、开场白、世界书、SBK 状态栏与场景规则、立绘表，最后 mmd_build / mmd_check / mmd_preview。触发：MMD 沙盒、角色卡、新建角色卡、世界书、SBK、状态栏、选项栏、导入正则、立绘表、组件、mmd_init、mmd_build、mmd_check、mmd_preview。
---

# MMD 沙盒角色卡开发

本 skill 是插件自带的自包含手册。平台事实、SBK、世界书、正则、组件、样本与验收都在 knowledge/ 下，不再依赖任何外部 skill。

## 先判断：新建还是改已有

- 空白工作区、要一张新卡：先 mmd_init，不要手写目录。
- 已经有 projects/<slug>/：先 mmd_project(action="inspect", slug=...)，版本与字数以项目文件为准。

## 新建一张卡

1. mmd_init(slug="...", name="...", title="...", summary="...")
   - slug 用小写字母、数字、连字符。
   - 生成当前工作区 projects/<slug>/：源文件、SBK 运行时、素材目录、立绘表。
2. 只改源文件：
   - src/persona.txt：人设，≤10000 字。
   - src/beginning.txt：开场白，≤4000 字；结尾保留 [状态]…[/状态] 块。
   - src/worldbook.json：世界书。
   - src/sbk.config.json：状态栏、场景规则、主题。
3. 素材：在 src/artwork.json 写图名到地址的映射；正文用 {{art:图名}}。图片由用户上传或提供外链，插件不生图。
4. mmd_build(slug)，读 errors / warnings。
5. mmd_check(slug, build=true)，要求 0 error。
6. 改过状态栏、HUD、主题、布局：mmd_preview(slug) 看实际页面。

## 知识库

| 要解决什么 | 读 |
| --- | --- |
| 平台入口、执行时机、事件、SDK、DOM、净化、CSS、正则机制、长度上限、CSP | knowledge/platform.md |
| 状态栏基座、配置字段、schema、modes、解析、存档、构建产物 | knowledge/sbk.md |
| 人设标签、指代、写作红线、开场白三要素 | knowledge/persona-opening.md |
| 世界书结构、12 字段、蓝绿灯、预算、交付 | knowledge/worldbook.md |
| 6 键 JSON、规则字段、起手规则、替换写法、预算与拆条 | knowledge/regex.md |
| 立绘表、{{art:图名}}、上传与外链、data URL 限制 | knowledge/artwork.md |
| 状态栏、选项栏、全屏同层卡、图鉴/地图/音乐/开屏/3D | knowledge/components.md |
| 三份社区成品卡的结构与可复用点 | knowledge/samples.md |
| 交付前检查、常见失败、验收口径 | knowledge/quality.md |

## 目录

    <workspace>/projects/<slug>/    一个项目一张卡
      project.json                  名称、版本、状态、强调色、build.presets、content 配置
      src/persona.txt               人设，构建时注入 personality
      src/beginning.txt             开场白，构建时注入 beginning
      src/worldbook.json            世界书
      src/sbk.config.json           SBK 状态栏、场景规则、主题
      src/sbk/                      SBK 运行时，由插件复制
      src/artwork.json              立绘表
      src/presets/                  用户预设
      src/content.json              可选内容库
      src/content-templates/        内容库渲染模板
      assets/                       定稿图、封面、提示词
      .mmd/                         构建产物，git 忽略

插件自身：lib/engine 引擎，lib/web 工作台，lib/vendor 构建与校验脚本、SBK，lib/skills 本 skill，templates/project 脚手架。

## 工具面

- mmd_init(slug, name, title?, summary?, accent?)：在空白工作区生成项目骨架。
- mmd_project(action=list|inspect, slug?)：列出项目或读取一个项目。
- mmd_build(slug)：注入人设/开场白、渲染内容数据、生成 .mmd/persona.txt、worldbook.json、regex.json。
- mmd_check(slug, build?)：静态门禁；build=true 时先重建。
- mmd_preview(slug)：生成 panorama 预览，返回 /mmd/preview/<slug>/。
- mmd_asset(slug)：列出资产。

## 标准流程（改已有卡）

1. mmd_project(action="inspect", slug=...) 确认版本、字数和构建状态。
2. 只改源文件；不要手改 .mmd/ 产物。
3. mmd_check(slug) 看静态门禁；改过内容或 SBK 后传 build=true。
4. mmd_build(slug) 重建，读 errors / warnings / content。
5. 改过状态栏、HUD、主题、布局，必须 mmd_preview(slug) 看实际页面。
6. 交付前再跑一次 mmd_check，要求 0 error。

## 硬规则

- 平台固定为 MMD 沙盒 chatVersion:1。新建卡时必须在首次保存前选「使用新版」聊天页；漏了这一步，SDK 与选择器全部失效且页面不报错。
- 导入正则 JSON 顶层只认 chatVersion、pageDepth、statusbar、beginning、personality、regex_scripts；世界书是独立 JSON，不塞进导入正则。
- 长度只以 knowledge/platform.md 的表为准：persona 10000、beginning 4000、statusbar 200、单条 20000（构建按 18000）、规则 130。
- 一个事实一个真源：人设只在 persona.txt，开场白只在 beginning.txt，世界书只在 worldbook.json，SBK 只在 sbk.config.json + sbk/，立绘只在 artwork.json，内容只在 content.json。
- 模型侧协议标记一律方括号 [状态]，绝不用中文尖括号。
- 匹配式统一 slash 形态，不能匹配空串，不能重复。
- 自写 data-*、aria-*、role 会被净化删掉；用 class。
- 不把 .mmd/、临时文件、截图、数据库提交进 git。

## 内容库

- 内容数据编辑器和 /mmd/api/project/<slug>/content 是项目级能力；只要 project.json 声明了 content 就能用。
- 渲染器与 content-templates 由项目自己提供；插件的 content.mjs 校验结构并调用模板。脚手架默认不带内容库。
- 改内容库时只改 src/content.json；保存时 checkContent 会校验 id、主角数量、角色序、字段上限和级联关系。

## 素材与图片

- 插件不生成图片。素材来源只有两种：用户在工作台上传，或在 artwork.json 里填外链。
- artwork.json 的每一条在构建时生成一条场景规则，把正文里的 {{art:图名}} 替换成 img。
- 外链优先。本地 assets/ 路径只在工作台预览里可用；导入平台前要换成公网地址或 data URL。
- 单张上传上限 12 MB，支持 png / jpg / webp / gif。

## 文档纪律

- 不写用户没有指定的工作流、尺寸、步数、CFG、采样器、端口、模型默认组合。
- 只写相对路由和当前项目事实；环境地址、模型清单、版本号变化时改 project.json 或对应配置，不在多处复制。
- 不写任何本机路径、用户名、盘符或固定端口。
- 平台事实冲突时，以 knowledge/platform.md 与源码/实机结论为准，不信过时手册。
