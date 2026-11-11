---
name: mmd-sandbox-dev
description: 开发、修改、构建和验收 MMD 沙盒模式（魅魔岛 / sexyai.top 新聊天页，chatVersion=1）的角色卡项目。用于改人设、开场白、世界书、SBK 状态栏与场景规则、内容数据、资产与预览，或用工作台做可视化编辑。触发：MMD 沙盒、角色卡、世界书、SBK、状态栏、导入正则、内容数据、春梦、保育员、mmd_build、mmd_check、mmd_preview。
---

# MMD 沙盒角色卡开发

本仓库唯一的 skill。旧的 tavern-mmd、generating-role-card、fictional-erotica 全文都保存在本目录的 references/ 下，作为分册查阅，不再注册成独立 skill；mmd-workspace 已废弃，不进入本 skill。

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

references/README.md 有完整目录索引。旧 SKILL.md 已改名为 SKILL.legacy.md，内容保留；不要把 references 里的旧路径当成当前仓库路径。

## 工作台

- DSH 会话页顶部的「MMD 沙盒」标签由插件的 conversation.view 注册；左侧栏另有同名入口。两处打开的是同一个工作台。
- /mmd/ 是工作台的同源页面，给 iframe 和直接调试使用。文档只写相对路由，不写死端口；端口以当前 DSH 页面为准。打不开时先确认当前 DSH 地址，不要拿旧会话的端口试。
- 工作台可做：项目概览、人设/开场白编辑、世界书可视化编辑、内容数据编辑、白名单文本文件编辑、资产浏览、构建、静态检查、预览。点「预览」会在右侧栏浏览器标签打开 /mmd/preview/<slug>/，同时在概览里保留内嵌预览。
- 工作台和工具共用同一套引擎；保存内容数据前会跑 checkContent。

## 仓库结构

~~~
AGENTS.md                         仓库约束
plugins/dsh-mmd-sandbox/          工作台插件
  lib/engine/                     项目读取、构建、检查、预览、内容渲染
  lib/web/                        工作台前端与服务端路由
  lib/vendor/                     build_sbk.py、validate.py、build-preview.py、SBK 契约
  lib/skills/mmd-sandbox-dev/     唯一 skill（本文件 + references/）
projects/<slug>/                  一个项目一张卡
  project.json                    名称、版本、状态、强调色、build.presets、content 配置
  src/persona.txt                 人设，构建时注入 personality
  src/beginning.txt               开场白，构建时注入 beginning
  src/worldbook.json              世界书
  src/sbk.config.json             SBK 状态栏、场景规则、主题
  src/sbk/                        SBK 运行时
  src/presets/                    用户预设
  src/content.json                可选内容库（当前只有春梦使用）
  src/content-templates/          内容库渲染模板（当前只有春梦使用）
  assets/                         定稿图、封面、音乐、提示词
  .mmd/                           构建产物，git 忽略
~~~

两个项目：haose-baoyuyuan（好色保育员，V1.2）、yongyuan-de-chunmeng（永远的春梦，V1.0）。版本只以 project.json 为准。

## 工具面

- mmd_project(action=list|inspect, slug?)：列出项目或读取一个项目。
- mmd_build(slug)：注入人设/开场白、渲染内容数据、构建 .mmd/regex.json 与 .mmd/worldbook.json。
- mmd_check(slug, build?)：静态门禁；build=true 时先重建。
- mmd_preview(slug)：生成 panorama 预览，返回 /mmd/preview/<slug>/。
- mmd_asset(slug)：列出资产。

## 标准流程

1. mmd_project(action="inspect", slug=...) 确认版本、字数和构建状态。版本以 project.json 为准，不凭记忆。
2. 只改源文件：persona.txt、beginning.txt、worldbook.json、sbk.config.json + sbk/、content.json、presets。不要手改 .mmd/ 产物。
3. mmd_check(slug) 看静态门禁；改过内容或 SBK 后传 build=true。
4. mmd_build(slug) 重建，读 errors / warnings / content。
5. 改过状态栏、HUD、主题、布局，必须 mmd_preview(slug) 看实际页面。
6. 交付前再跑一次 mmd_check，要求 0 error。

## 硬规则

- 平台固定为 MMD 沙盒 chatVersion:1。新建卡时必须在首次保存前选「使用新版」聊天页；漏了这一步，SDK 与选择器全部失效且页面不报错。
- 导入正则 JSON 顶层只认 chatVersion、pageDepth、statusbar、beginning、personality、regex_scripts；世界书是独立 JSON，不塞进导入正则。
- 数字上限只以 references/tavern-mmd/references/platforms/mmd-sandbox.md §8 为准；本文件不复制另一套数字。
- 一个事实一个真源：人设只在 persona.txt，开场白只在 beginning.txt，世界书只在 worldbook.json，SBK 只在 sbk.config.json + sbk/，内容只在 content.json。
- 不把 references 里的旧路径、旧脚本、旧工作区当作当前运行依赖；需要旧实现时先读，再映射到本仓库路径。
- 不把 .mmd/、临时文件、截图、数据库提交进 git。

## 内容库现状

- 内容数据编辑器和 /mmd/api/project/<slug>/content 是项目级能力，任何在 project.json 里声明了 content 的项目都能打开；不是春梦专属的接口。
- 当前内容渲染器与 content-templates 是按春梦的六键结构（分组、墙行、字段、选项、角色、杂项）写的，渲染函数里还有哆来咪、梦域、立绘等春梦语义。所以「编辑」是项目级，「渲染成 cm-data-*」目前是春梦特化。
- 工作台没有新建项目的 API，也没有「新建项目时生成内容库」的向导；目前只有两个既有项目，content.json 是春梦迁移时带过来的。要做通用新建项目，需要先决定内容库 schema 是否抽成项目模板，不能把春梦模板直接复制给所有新卡。
- 改内容库时仍然只改 src/content.json；保存时 checkContent 会校验 id、主角数量、角色序、字段上限和级联关系。

## 生图

- 生图由 dsh-comfyui-workbench 提供，不自己造生图总控。
- 工作流、尺寸、步数、CFG、采样器、模型组合都不在本仓库写死；按当次任务和用户指定决定。workflows/ 里若有文件，是历史可选资产，不是默认参数。
- 生成结果先放项目外的中间目录；定稿图、封面、音乐才进 assets/。提示词放 assets/prompts/，与图同名或同角色，方便回溯。
- 本机 ComfyUI 地址由插件配置决定；不要把某一台机器的端口写进 skill 或 AGENTS。

## 文档纪律

- 不写用户没有指定的工作流、尺寸、步数、CFG、采样器、端口、模型默认组合。
- 文档只写相对路由和当前仓库事实；环境地址、模型清单、版本号变化时，改 project.json 或对应配置，不在多处复制。
- 旧 skill 的全文保留在 references/，新结论与旧手册冲突时，以平台真源和当前仓库文件为准，并在交付说明里指出差异。

## references 索引

~~~
references/
├─ README.md
├─ tavern-mmd/                 旧 MMD 沙盒 skill 全文（76 files）
│  ├─ SKILL.legacy.md
│  ├─ references/              platforms / creation / beautify / output / quality / workflows
│  ├─ scripts/                 旧校验、预览、世界书、整卡脚本与说明
│  └─ assets/sandbox-kit/      SBK 基座、生成器、协议、预设
├─ generating-role-card/       旧做卡 skill 全文（89 files）
│  ├─ SKILL.legacy.md
│  ├─ authoring/               SDK、DOM、样式、契约、夹具
│  ├─ references/              舞台、验收、persona、世界书、宿主主题
│  ├─ kits/ recipes.md
├─ fictional-erotica/          旧文笔 skill 全文（17 files）
│  ├─ SKILL.legacy.md
│  ├─ references/              语言、亲密场景、角色连续性、同人校准
│  └─ scripts/                 prose_lint.py
~~~

references 里任何 SKILL.legacy.md 都不是当前入口；当前入口只有本文件。需要旧流程时按上面的表定位，不要重新注册第二个 skill。
