---
name: mmd-sandbox-dev
description: 开发、修改、构建和验收 MMD 沙盒模式（chatVersion=1）的角色卡项目。新建卡用 mmd_init 脚手架，再写人设、开场白、世界书、SBK 状态栏与场景规则、资产表，最后 mmd_build / mmd_check / mmd_preview。触发：MMD 沙盒、角色卡、新建角色卡、世界书、SBK、状态栏、选项栏、导入正则、资产表、组件、mmd_init、mmd_build、mmd_check、mmd_preview。
---

# MMD 沙盒角色卡开发

本 skill 是插件自带的自包含手册。平台事实以 knowledge/platform.md 为准，SBK 以 knowledge/sbk.md 为准，内容库以 knowledge/content.md 为准。

## 先判断

- 空白工作区、要一张新卡：先 mmd_init，不要手写目录。
- 已有 projects/<slug>/：先 mmd_project(action="inspect", slug=...)，版本、字数、构建状态以项目文件与实际返回为准。
- 只需要人设和开场白：不建内容库，不建资产表。
- 需要状态栏、选项栏、图鉴、舞台：先读 knowledge/sbk.md 与 knowledge/components.md，再改 src/sbk.config.json。

## 知识库

| 要解决什么 | 读 |
| --- | --- |
| 平台入口、执行时机、事件、SDK、DOM、净化、CSS、正则机制、长度上限、CSP | knowledge/platform.md |
| 状态栏基座、配置字段、schema、modes、解析、存档、构建产物、运行时装配 | knowledge/sbk.md |
| 人设标签、指代、写作红线、开场白三要素 | knowledge/persona-opening.md |
| 内容创作：卡型选择、七步闭环、声音卡、开场、车卡与纯表单开场、状态栏、判定与反迁就、多角色群像、卡内档案与 CG、多轮推进、设计层检查表 | knowledge/creation.md |
| 世界书结构、12 字段、蓝绿灯、预算、交付 | knowledge/worldbook.md |
| 内容库 schema、字段类型、记录/单例、views/inject、pointer/dryRun | knowledge/content.md |
| 6 键 JSON、规则字段、起手规则、替换写法、预算与拆条、test_rule | knowledge/regex.md |
| 资产表、tags 与显式 groups、@名 / {{asset:名}} 单一引用、按需生成 {{art:名}} 规则 | knowledge/artwork.md |
| 状态栏、选项栏、全屏层、图鉴/地图/音乐/开屏/3D | knowledge/components.md |
| 交付前检查、常见失败、验收口径 | knowledge/quality.md |

## 内容创作

写人设前先做一遍创作设计，完整方法、四型对照与示例见 knowledge/creation.md。最小检查：

- 卡型：先按三问选主型——剧情、角色扮演、玩法模拟器或世界模拟器；角色扮演靠身份契约，剧情靠事件链与分歧，世界模拟器靠势力与事件时钟，玩法模拟器靠单轮循环与跨轮账本。
- 前提：角色此刻在忙什么、玩家为什么留下、当下未对齐的诉求，以及角色自己的倒计时事务。
- 冰山：按关系位置写表层姿态、里层底料、软肋与底线，全部落成具体行为；不只对陌生人设防。
- 关系阶梯：双向状态——升温（试探松动 → 深度绑定）与降级（警戒升级 → 关系破裂 / 强行驱离），写清触发与不可逆条件。
- 声音：填角色声音卡，用句长、用词、停顿、拒绝方式固定说话质感。
- 信息分层：每轮都要用的、以及开场已露端倪的真相摘要进人设；远期背景与支线进世界书。
- 开场：角色正在做事，事务带时间压力，场内有可介入的物件或故障，结尾把行动权交回玩家。
- 压力测试：按敷衍、挑衅、顺钩深挖各推两轮，确认玩家不接话时角色仍推进自己的事务。
- 车卡：开局就要玩家取舍时，用最小车卡（5 项）或标准车卡（4 组）；纯表单开场要写清「为什么现在填、填错会怎样、提交后谁先动」。
- 状态与判定：状态栏只留 4–8 个跨轮会变的字段，pinned 只放 1–3 个坐标；判定只在结果悬而未决且有代价时开，失败要转向，不替玩家写心理。
- 群像与档案：核心 1–3、常驻 2–4，单轮主动发言最多 1–2 人；档案静态资料与运行时状态分开，CG 作为场景 / 结局奖励，不堆图库。
- 交付前补漏：信息差、转幕、跨轮代理权、空间拓扑、高对抗人设，逐项过检查表。

## 从零建一张卡

1. mmd_init(slug="...", name="...", title="...", summary="...", accent="...")
   - slug 用小写字母、数字、连字符。
   - 生成 projects/<slug>/：project.json、src/persona.txt、src/beginning.txt、src/worldbook.json、src/sbk.config.json、src/artwork.json、src/sbk/ 与空 src/presets/。
   - 已存在的 slug 不会被覆盖。

2. 写 src/persona.txt（≤10000 字）。
   - 角色名直接写真名；玩家只用 {{user}}；禁 {{char}} 与 $#char#$。
   - 用成对单行标签组织，例如 <世界观>…</世界观>、<角色设定 名字：X>…</角色设定>、<输出格式>…</输出格式>。
   - 不自造 Markdown 标题或【章节】标题；标签严格后开先闭。
   - 有界面时在 <输出格式> 写清每轮要吐的标记，并与规则匹配式一致。

3. 写 src/beginning.txt（≤4000 字）。
   - 场景锚定、角色登场、钩子三要素；不替 {{user}} 发言、行动或决定心理。
   - 带状态栏的卡在末尾附一条完整状态块，标记与卡内规则一致。
   - 脚本不写在 beginning 里；脚本只放在规则的 replaceString 中，由平台装卡时抽取。

4. 写 src/worldbook.json。
   - 顶层只放 entries；新项目用对象映射，uid 与键对齐。
   - 每条按 12 个必需字段写；标题 ≤20 字、正文 ≤3000 字。
   - 蓝灯常驻用于世界观/角色速览；绿灯用于角色详情/地点/物品，keys 覆盖全名、昵称、外号。
   - 优先用 mmd_worldbook 读写，不整份手改大 JSON。

5. 决定界面路线。
   - mmd_init 的模板默认 modes.status=true、modes.chrome=true、statusbar="{{hud}}"，assets="auto"，带一个 SBK 状态面板；不需要界面时把 modes.status 与 modes.chrome 设为 false、statusbar 设为空串，并删掉模板里的 mmd-snap 场景规则与 beginning 末尾的状态块。auto 会把运行时缩到基础 4 模块，仍会返回一条 sbk-problem warning（status 与 pinned 双关）；没有 error 可以交付。要 0 warning，说明卡其实仍需要状态出口，改回 modes.status=true 并保留 mmd-snap 与状态块。
   - 不要界面、只要人设和开场白时，上面这一步做完即可；不要额外加 sceneRules。
   - 要状态栏/选项栏/图鉴：读 knowledge/sbk.md 与 knowledge/components.md，改 src/sbk.config.json 的 modes、statusbar、schema 与 sceneRules。
   - 带 SBK 状态面板时，beginning 的状态块用 [状态]…[/状态] 与 键: 值；只由卡自身规则消费的状态块才用 <状态>…</状态> 与 [键=值]。
   - 每条可见规则的触发串必须能在 statusbar、beginning 或另一条规则的 replaceString 里找到；只放 style/script 的规则用谁都不引用的标记，匹配式仍要 slash 形态且不能匹配空串。

6. 需要重复数据、UI 展示或跨记录引用时才建内容库。
   - 新建 src/content.schema.json、src/content.json、src/views/，在 project.json 声明 content.schema / content.file。
   - schema 只在 content.schema.json，数据只在 content.json；字段类型、集合、单例、ref、asset 的规则见 knowledge/content.md。
   - 用 mmd_content(action="schema_set", ...) 写结构，用 record_put / singleton_put / singleton_patch 写数据；不要整读 content.json 再手写。

7. 需要图片、音频、视频或其他文件时才建资产表。
   - 在 src/artwork.json 登记 name、src、type（可省略）、note、tags；地址必须是 http(s) 外链或 data URL。
   - 内容库 asset 字段写 @资产名；其他字符串与 sbk.config.json 字符串写 {{asset:名}}；地址只在资产表维护一次。
   - 正文图片要 {{art:名}} 时，用 mmd_asset(action="rule", ...) 生成候选规则，自己写进 sceneRules；构建不自动生成资产规则。
   - 音频、视频、其他与非正文图片直接引用地址或 {{asset:名}}，不要假设构建会替你插入。

8. 构建与验收。
   - mmd_build(slug)：先看 ok。ok=false 时不要继续预览或交付；按 problems 的 origin / code 修。
   - mmd_check(slug, build=true)：要求 0 error；build 与 check 的 warn 数量应一致；逐条看 warn，尤其是 rule-dead 与裸字面量。
   - mmd_preview(slug)：在 build 成功后生成，打开返回的 URL 看实际页面；不要用预览代替构建成功判断。
   - 改过 statusbar、sceneRules、replaceString、CSS、脚本、theme、markers、资产或布局，必须看预览。

9. 交付。
   - 产物在 .mmd/：persona.txt、worldbook.json、regex.json。
   - 分离式：regex.json 走创卡页「导入正则」，persona 手工粘贴，世界书走独立导入。
   - 整卡：regex_scripts → data.extensions.regex_scripts，personality → data.description，世界书 → character_book。
   - 新建卡首次保存前必须把聊天页切到「使用新版」；否则 SDK 与选择器全部失效。

## 改已有卡

1. mmd_project(action="inspect", slug=...) 确认版本、字数、规则数、资产数与 built。
2. 只改源文件；不要手改 .mmd/ 产物，也不要手改 src/sbk/ 运行时。
3. 改规则先 mmd_project(action="rules") 看清单；单条用 action="rule" 读，action="patch_rule" 写。
4. 大规则放 src/rules/，配置里写 "replaceString": "@file:rules/<name>.js"；超过 2–4 KB 或含完整 <script>/<style> 的规则优先外置。
5. 改内容结构用 mmd_content(action="schema_set")；改记录用 record_put / record_delete / record_move；改单例用 singleton_put 或 singleton_patch。写前按 schema 校验，失败不落盘。
6. mmd_check(slug, build=true) 看静态门禁；再 mmd_build 读 problems / artifacts / ruleDiff；最后 mmd_preview 看实际页面。
7. 改世界书优先用 mmd_worldbook：summary 列条目，get 取全文，put 增改，keys 改触发词，lint 查绿灯 key 是否出现在现有文本里。

## 项目结构

    <workspace>/projects/<slug>/
      project.json                  名称、版本、状态、强调色、build.presets、content 配置
      src/persona.txt               人设，构建时注入 personality
      src/beginning.txt             开场白，构建时注入 beginning
      src/worldbook.json            世界书
      src/sbk.config.json           SBK 状态栏、场景规则、主题、schema
      src/sbk/                      SBK 运行时，由插件复制和裁剪
      src/rules/                    可选：大规则的 @file: 源文件
      src/artwork.json              资产表：名字、文件类型、外链、tags、groups
      src/presets/                  用户预设
      src/content.schema.json       可选：内容库结构
      src/content.json              可选：内容数据
      src/views/                    可选：内容视图
      .mmd/                         构建产物，git 忽略

## 工具面

- mmd_init(slug, name, title?, summary?, accent?)：在空白工作区生成项目骨架。
- mmd_project(action=list|inspect|read|rules|rule|test_rule|patch_rule, slug?)：列项目、看统计、分页读正文、列/读/试跑/改单条场景规则；test_rule 用 text 返回匹配、捕获组与替换结果，不写文件。
- mmd_build(slug, diff?)：注入人设/开场白、渲染内容数据、生成 .mmd/persona.txt、worldbook.json、regex.json；补缺并裁剪 src/sbk。返回 ok、artifacts、ruleDiff、problems、ruleCounts、assetCount、pluginVersion、runtimeModules、runtime。
- mmd_check(slug, build?)：静态门禁；build=true 时先重建。返回 checks（带 origin）与统一 problems；构建失败记 build-failed 并合并构建器错误。
- mmd_preview(slug, force?)：生成 panorama 预览，返回 /mmd/preview/<slug>/；有缓存直接复用。工作台以顶层文档提供 preview-inner，等 mmd:ready，自动化不要进 iframe。预览以 CSP `sandbox` 返回，存储是内存 shim、刷新即清空；持久化要回真实聊天页测。构建失败时预览返回 409，不会复用旧预览。
- mmd_content(action=summary|schema_get|schema_set|record_list|record_get|record_put|record_delete|record_move|singleton_get|singleton_put|singleton_patch|validate, slug)：schema 内容库的记录与单例读写；record_list 分页读取（fields、sort/order、filter）；record_move 用 to 或 before/after 调整顺序；singleton_patch 默认 JSON Merge Patch，也可用 pointer + op=set/remove/add 精确改一处，dryRun=true 预演。
- mmd_worldbook(action=summary|get|put|delete|keys|lint, slug)：按 comment/uid 读写世界书条目、设置 keys，并跑死触发词启发式检查。
- mmd_asset(action=list|group|rule|groups_set, slug, ...)：list 按 type/tag/keyword 过滤；group 按 tag / type / groupBy=group 分组；groups_set 覆盖显式资产组；rule 按需为图片生成 {{art:名}} 候选规则，不落盘。

## 硬规则

- 平台固定为 MMD 沙盒 chatVersion:1。新建卡首次保存前必须选「使用新版」聊天页；漏了这一步，SDK 与选择器全部失效且页面不报错。
- 导入正则 JSON 顶层只认 chatVersion、pageDepth、statusbar、beginning、personality、regex_scripts；世界书是独立 JSON，不塞进导入正则。
- 长度以 knowledge/platform.md 的表为准：persona 10000、beginning 4000、statusbar 200、单条 replaceString 20000（构建按 18000 留余量）、规则 130。
- 一个事实一个真源：人设只在 persona.txt，开场白只在 beginning.txt，世界书只在 worldbook.json，SBK 只在 sbk.config.json + sbk/，资产只在 artwork.json，内容结构只在 content.schema.json，内容数据只在 content.json。
- 资产只按文件类型登记：image / audio / video / other。tags 是自由标签，只用于检索与分组，不参与构建。构建不生成任何资产规则；正文图片要 {{art:名}} 就自己用 mmd_asset(action="rule") 生成并写进 sceneRules。
- 资产地址只在 artwork.json 维护一次：asset 字段写 @名，其他内容 / SBK 字符串写 {{asset:名}}，非正文位置也优先这样引用，不要复制 URL。
- 协议标记分信封与字段：默认信封 <状态>…</状态> 只给场景规则看，剥壳后标签消失；字段 [键=值] 一行一条，剥壳不动，规则没命中也能按行解析。要交给 SBK 原生面板 / pinned / hydrate 的块反过来写：信封 [状态]…[/状态]、字段 键: 值。完整选择表见 knowledge/platform.md §7.1。
- 匹配式统一 slash 形态，不能匹配空串，不能重复；只放 style/script 的规则也要写 slash 形态。
- dynamicTrigger 只用于「触发串由模型运行时产出」的可见规则：它只跳过对应 dead-rule WARN，不跳过 error、不进入产物；误标会掩盖真正永远不出现的规则。
- 自写 data-*、aria-*、role 会被净化删掉；用 class。
- 不把 .mmd/、临时文件、截图、数据库提交进 git。

## 内容库

- 默认不建。只有需要重复记录、UI 展示、跨记录引用时才建。
- 视图 `.mjs` / `.js` 由构建进程直接 `import` 执行；只写、只运行本项目自己的代码，不从外部复制视图。
- 新卡用 schema 模式：src/content.schema.json 设计类型/集合/单例/字段/引用，src/content.json 填数据，src/views/*.mjs / *.js / *.txt / *.html / *.css 渲染，schema 的 inject 写进 sceneRules。
- project.json 声明 content.schema 后，mmd_content 用 schema_get / schema_set / record_* / singleton_*；不要再写「角色/字段/选项/杂项」。
- 改 schema 用 mmd_content(action="schema_set", schema={...})；schema_set 先校验 schema，写入后若有已有数据不合法，会在 dataProblems 里返回问题，不会自动删数据。先解决 dataProblems 再继续。
- 批量核对用 record_list（分页 + 投影），不要整读 content.json；改数据用 record_put / singleton_put，局部改单例用 singleton_patch；record_put / singleton_put / singleton_patch 写前校验，失败不落盘。
- 渲染契约与示例见 knowledge/content.md 和 templates/content/。

## 素材与图片

- 插件不生成图片，也不保存本地资产。资产只登记在 artwork.json，地址必须是 http(s) 外链或 data URL；本地路径、file://、盘符路径直接拒绝。
- 构建不给资产生成规则。正文要图片就用 mmd_asset(action="rule", name=...) 生成 {{art:名}} 候选规则，自己写进 sceneRules；不想要这个标记就直接写地址。
- 资产地址是单一真源：asset 字段写 @名，内容数据 / SBK 配置字符串写 {{asset:名}}，构建展开成地址；未知名字 build/check 会报错。
- 资产表按文件类型分组，不按用途分组；要给资产分类就写 tags，要固定顺序/默认项就写顶层 groups，不要新增「用途」字段或改构建行为。
- 工作台资产页没有组编辑 UI；要改组用 mmd_asset(action="groups_set")。

## 文档纪律

- 不写用户没有指定的工作流、尺寸、步数、CFG、采样器、端口、模型默认组合。
- 只写相对路由和当前项目事实；环境地址、模型清单、版本号变化时改 project.json 或对应配置，不在多处复制。
- 不写任何本机路径、用户名、盘符或固定端口。
- 平台事实冲突时，以 knowledge/platform.md 与源码/实机结论为准，不信过时手册。
