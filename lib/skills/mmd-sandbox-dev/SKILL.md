---
name: mmd-sandbox-dev
description: 开发、修改、构建和验收 MMD 沙盒模式（chatVersion=1）的角色卡项目。新建卡用 mmd_init 脚手架，再写人设、开场白、世界书、SBK 状态栏与场景规则、资产表，最后 mmd_build / mmd_check / mmd_preview。触发：MMD 沙盒、角色卡、新建角色卡、世界书、SBK、状态栏、选项栏、导入正则、资产表、组件、mmd_init、mmd_build、mmd_check、mmd_preview。
---

# MMD 沙盒角色卡开发

本 skill 是插件自带的自包含手册。平台事实、SBK、世界书、正则、组件、样本与验收都在 knowledge/ 下，不再依赖任何外部 skill。

## 先判断：新建还是改已有

- 空白工作区、要一张新卡：先 mmd_init，不要手写目录。
- 已经有 projects/<slug>/：先 mmd_project(action="inspect", slug=...)，版本与字数以项目文件为准。

## 新建一张卡

1. mmd_init(slug="...", name="...", title="...", summary="...")
   - slug 用小写字母、数字、连字符。
   - 生成当前工作区 projects/<slug>/：源文件、SBK 运行时、资产表。
2. 只改源文件：
   - src/persona.txt：人设，≤10000 字。
   - src/beginning.txt：开场白，≤4000 字；结尾保留与卡内协议标记一致的状态块（形态见 knowledge/platform.md §7.1）。
   - src/worldbook.json：世界书。
   - src/sbk.config.json：状态栏、场景规则、主题。
3. 资产：在 src/artwork.json 登记名字、外链、类型与可选 tags；需要有序、可设默认项的固定分组时加顶层 groups。构建不生成任何资产规则；正文想用图片时，用 mmd_asset(action="rule", name=...) 拿候选规则写进 sceneRules（或直接在规则里写地址）。资产多时先 mmd_asset(action="list"/"group") 看清单，模型自行分类后把 tags 写回；显式组用 groups_set。音频、视频、其他以及非正文图片，在规则、状态栏、脚本或内容数据里直接引用地址。插件不生图、不存本地文件。
4. mmd_build(slug)，读 errors / warnings / ruleCounts（项目 / SBK 运行时）；场景规则若确实由模型运行时触发，可在该 sceneRules 项加 dynamicTrigger（字符串或字符串数组），它只跳过这条 dead-rule WARN。
5. mmd_check(slug, build=true)，要求 0 error；build 报的 warn 也要逐条看。
6. 改过 statusbar、HUD、主题、布局、sceneRules、CSS/JS、资产：mmd_preview(slug) 看实际页面（已有缓存会秒开）。

## 知识库

| 要解决什么 | 读 |
| --- | --- |
| 平台入口、执行时机、事件、SDK、DOM、净化、CSS、正则机制、长度上限、CSP | knowledge/platform.md |
| 状态栏基座、配置字段、schema、modes、解析、存档、构建产物 | knowledge/sbk.md |
| 人设标签、指代、写作红线、开场白三要素 | knowledge/persona-opening.md |
| 世界书结构、12 字段、蓝绿灯、预算、交付 | knowledge/worldbook.md |
| 内容库 schema、字段类型、记录/单例、views/inject、pointer/dryRun | knowledge/content.md |
| 6 键 JSON、规则字段、起手规则、替换写法、预算与拆条 | knowledge/regex.md |
| 资产表、tags 与显式 groups、`@名` / `{{asset:名}}` 单一引用、按需生成 {{art:名}} 规则、外链与 data URL | knowledge/artwork.md |
| 状态栏、选项栏、全屏层、图鉴/地图/音乐/开屏/3D | knowledge/components.md |
| 交付前检查、常见失败、验收口径 | knowledge/quality.md |

## 目录

    <workspace>/projects/<slug>/    一个项目一张卡
      project.json                  名称、版本、状态、强调色、build.presets、content 配置
      src/persona.txt               人设，构建时注入 personality
      src/beginning.txt             开场白，构建时注入 beginning
      src/worldbook.json            世界书
      src/sbk.config.json           SBK 状态栏、场景规则、主题
      src/sbk/                      SBK 运行时，由插件复制
      src/rules/                    可选：大规则的 @file: 源文件
      src/artwork.json              资产表：名字、文件类型、外链
      src/presets/                  用户预设
      src/content.schema.json       可选内容库结构（新卡）
      src/content.json              内容数据
      src/views/                    内容视图（schema.views 指向这里）
      .mmd/                         构建产物，git 忽略

插件自身：lib/engine 引擎，lib/web 工作台，lib/vendor 构建与校验脚本、SBK，lib/skills 本 skill，templates/project 脚手架。

## 工具面

- mmd_init(slug, name, title?, summary?, accent?)：在空白工作区生成项目骨架。
- mmd_project(action=list|inspect|read|rules|rule|test_rule|patch_rule, slug?)：列项目、看统计、分页读正文、列/读/试跑/改单条场景规则；test_rule 用 text 返回匹配、捕获组与替换结果，不写文件。
- mmd_content(action=summary|schema_get|schema_set|record_list|record_get|record_put|record_delete|record_move|singleton_get|singleton_put|singleton_patch|validate, slug)：schema 内容库的记录与单例读写；record_list 分页读取（fields 投影、sort/order、filter 等值过滤，返回 total/nextOffset）；record_move 用 to 或 before/after 调整数组顺序；singleton_patch 默认 JSON Merge Patch，也可用 pointer + op=set/remove/add 精确改一处、dryRun=true 预演；写前校验。
- mmd_worldbook(action=summary|get|put|delete|keys|lint, slug)：按 comment/uid 读写世界书条目、设置 keys，并跑死触发词启发式检查。
- mmd_build(slug, diff?)：注入人设/开场白、渲染内容数据、生成 .mmd/persona.txt、worldbook.json、regex.json；补缺并裁剪 src/sbk。返回 artifacts（路径/字节/sha256）、ruleDiff（added/removed/changed/unchanged，diff=true 带逐条 entries）、problems（level/origin/code/message）、ruleCounts、assetCount、pluginVersion、runtimeModules 与 runtime 的 hash / restored / pruned。
- mmd_check(slug, build?)：静态门禁；build=true 时先重建。返回带 origin 的 checks 与统一 problems；构建失败记 build-failed 并合并构建器错误，不再报成 0 error。
- mmd_preview(slug, force?)：生成 panorama 预览，返回 /mmd/preview/<slug>/；有缓存直接复用。工作台路由以顶层文档提供 preview-inner，返回 readyEvent 与 recommendedSelectors，自动化不要进 iframe。
- mmd_asset(action=list|group|rule|groups_set, slug, type?, tag?, keyword?, groupBy?, groups?, name?, template?, className?, alt?, loading?)：list 按 type/tag/keyword 过滤；group 按 tag / type / groupBy=group 分组；groups_set 只覆盖显式资产组；rule 按需为图片生成可写入 sceneRules 的 {{art:名}} 候选规则（不落盘）。
- mmd_project(action=rules|rule, ...)：读单条或全部项目规则；已标注的规则返回 dynamicTrigger，未标注时省略该字段。

## 标准流程（改已有卡）

1. mmd_project(action="inspect", slug=...) 确认版本、字数和构建状态。
2. 只改源文件；不要手改 .mmd/ 产物。
3. 改规则先 mmd_project(action="rules") 看清单；单条用 action="rule" 读，action="patch_rule" 写。>20KB 的脚本放 src/rules/，配置里写 @file:rules/<name>.js。
4. mmd_check(slug) 看静态门禁；改过内容或 SBK 后传 build=true。
5. mmd_build(slug) 重建，先读 problems 的 origin / code（尤其 origin=rules 的 rule-dead / rule-script-syntax / rule-size），再看 errors / warnings / scriptErrors / content；需要核对产物或规则变化时读 artifacts / ruleDiff（diff=true 看逐条）。
6. 改过以下任意一项，必须 mmd_preview(slug) 看实际页面：statusbar、sceneRules、任何 replaceString、CSS、脚本、theme、markers、资产、布局。
7. 交付前再跑一次 mmd_check，要求 0 error；build 和 check 的 warn 数量应一致。卡内 .mmd/sbk-runtime.json 的 pluginVersion 与当前插件不同会多一条 runtime-version warn，重新构建即可对齐；check 报 build-failed 时不要交付。
8. 工作台资产/内容：asset 字段的 @名 有缺失会即时标红并阻止保存；保存前先看 problems 的 origin=assets / content，不要绕过前端预检。

## 硬规则

- 平台固定为 MMD 沙盒 chatVersion:1。新建卡时必须在首次保存前选「使用新版」聊天页；漏了这一步，SDK 与选择器全部失效且页面不报错。
- 导入正则 JSON 顶层只认 chatVersion、pageDepth、statusbar、beginning、personality、regex_scripts；世界书是独立 JSON，不塞进导入正则。
- 长度只以 knowledge/platform.md 的表为准：persona 10000、beginning 4000、statusbar 200、单条 20000（构建按 18000）、规则 130。
- 一个事实一个真源：人设只在 persona.txt，开场白只在 beginning.txt，世界书只在 worldbook.json，SBK 只在 sbk.config.json + sbk/，资产只在 artwork.json，内容结构只在 content.schema.json，内容数据只在 content.json。
- 资产只按文件类型登记：图片、音频、视频、其他；tags 是自由标签，只用于检索与分组，不参与构建。构建不生成任何资产规则；正文图片要 {{art:名}} 就自己用 mmd_asset(action="rule") 生成并写进 sceneRules。资产地址只在 artwork.json 维护一次：asset 字段写 @名，其他内容 / SBK 字符串写 {{asset:名}}，非正文位置也优先这样引用，不要复制 URL。
- 协议标记分信封与字段：信封 `<状态>…</状态>` 只给场景规则看，剥壳后标签消失；字段 `[键=值]` 一行一条，剥壳不动，规则没命中也能按行解析。要交给 SBK 原生面板 / pinned / hydrate 的块反过来写：信封 `[状态]…[/状态]`、字段 `键: 值`。选择表见 knowledge/platform.md §7.1。
- 匹配式统一 slash 形态，不能匹配空串，不能重复。
- dynamicTrigger 只用于「触发串由模型运行时产出」的可见规则：它只跳过对应 dead-rule WARN，不跳过 error、不进入产物；误标会掩盖真正永远不出现的规则。
- 自写 data-*、aria-*、role 会被净化删掉；用 class。
- 不把 .mmd/、临时文件、截图、数据库提交进 git。

## 内容库

- 默认不建。先判断卡是否需要重复记录、UI 展示、跨记录引用；只是人设+开场白就不建。
- 新卡用 schema 模式：src/content.schema.json 设计类型/集合/单例/字段/引用，src/content.json 填数据，src/views/*.mjs 渲染，schema 的 inject 写进 sceneRules。
- project.json 声明 content.schema 后，mmd_content 用 schema_get / schema_set / record_* / singleton_*；不要再写「角色/字段/选项/杂项」。
- 改 schema 用 mmd_content(action="schema_set", schema={...})；批量核对用 record_list（分页 + 投影，不要整读 content.json）；改数据用 record_put / singleton_put，局部改单例用 singleton_patch（Merge Patch，或 pointer + dryRun）；写前按 schema 校验。
- 渲染契约与示例见 knowledge/content.md 和 templates/content/。
- 改世界书优先用 mmd_worldbook：summary 列条目，get 取全文，put 增改，keys 改触发词，lint 查绿灯 key 是否出现在现有文本里。

## 素材与图片

- 插件不生成图片，也不保存本地资产。资产只登记在 artwork.json，地址必须是 http(s) 外链或 data URL。
- 构建不会给资产生成规则。正文要图片就用 mmd_asset(action="rule", name=...) 生成 {{art:名}} 候选规则，自己写进 sceneRules；不想要这个标记就直接写地址。
- 资产地址是单一真源：asset 字段写 @名，内容数据 / SBK 配置字符串写 {{asset:名}}，构建展开成地址；未知名字 build/check 会报错。非正文位置（状态栏、选项栏、图鉴、脚本）也优先这样引用。
- 资产表按文件类型分组，不按用途分组；图片放在正文、状态栏、脚本还是内容数据，由项目自己决定。要给资产分类就写 tags，不要新增「用途」字段或改构建行为。

## 文档纪律

- 不写用户没有指定的工作流、尺寸、步数、CFG、采样器、端口、模型默认组合。
- 只写相对路由和当前项目事实；环境地址、模型清单、版本号变化时改 project.json 或对应配置，不在多处复制。
- 不写任何本机路径、用户名、盘符或固定端口。
- 平台事实冲突时，以 knowledge/platform.md 与源码/实机结论为准，不信过时手册。
