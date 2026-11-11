# dsh-mmd-sandbox

DeepSeek Harness 的 MMD 沙盒角色卡工作台。在工作区里说清楚要什么卡，模型就能把项目骨架、人设、开场白、世界书和构建产物一次做出来。

## 能力

- **脚手架**：`mmd_init` 在 `projects/<slug>/` 生成完整项目：源文件、SBK 运行时、资产表、构建配置。
- **构建**：`mmd_build` 注入人设与开场白、按 schema 渲染内容视图并注入规则，生成 `.mmd/persona.txt`、`.mmd/worldbook.json`、`.mmd/regex.json`。
- **门禁**：`mmd_check` 检查平台上限、世界书结构、内容数据、SBK 构建结果，并跑官方校验器。
- **预览**：`mmd_preview` 生成沙盒聊天页预览，在工作台内全屏打开；已有缓存时秒开。
- **内容库**：卡可以自己声明 schema（类型 / 字段 / 集合 / 单例 / 引用 / 约束），插件按 schema 校验、生成工作台表单、渲染项目视图并注入规则；不内置「角色 / 杂项」固定表。
- **工作台**：会话页的「MMD 沙盒」标签与左侧栏入口，全屏编辑人设、开场白、世界书、内容数据、规则与资产；内容库有 schema 时可按表单编辑类型/字段/集合/单例，查记录、复制/排序/导入导出、编辑视图与查看 inject。普通输入框在 MMD 标签内隐藏，切回「对话」即可聊天。
- **资产**：在资产表里登记外链，按图片 / 音频 / 视频 / 其他分组；插件不生图，也不保存本地文件。

## 安装

1. 把仓库放到任意目录（下称 `PLUGIN_DIR`）。

2. 在你的 DSH profile 目录的 `package.json` 里加入：

   ```json
   "dependencies": {
     "dsh-mmd-sandbox": "file:PLUGIN_DIR"
   }
   ```

   并把 `dsh-mmd-sandbox` 加进 `dsh.profile.bundles`。

3. 在 profile 目录安装依赖：

   ```powershell
   pnpm install --no-frozen-lockfile
   ```

4. 重启 DSH，或刷新页面。会话页出现「MMD 沙盒」标签，模型工具里出现 `mmd_*`。

## 快速开始

在一个空白工作区里对模型说：

> 用 mmd-sandbox-dev 给我做一张雨夜便利店店员卡，冷淡但心软。

模型会依次调用 `mmd_init`、写源文件、`mmd_build`、`mmd_check`，最后给你三个产物和预览地址。

手动等价流程：

```
mmd_init(slug="rainy-store", name="雨夜便利店")
mmd_build(slug="rainy-store")
mmd_check(slug="rainy-store", build=true)
mmd_preview(slug="rainy-store")
```

## 项目结构

```
<workspace>/
└─ projects/<slug>/
   ├─ project.json          名称、版本、强调色、可选内容库
   ├─ src/persona.txt       人设（≤10000 字符）
   ├─ src/beginning.txt     开场白（≤4000 字符）
   ├─ src/worldbook.json    世界书
   ├─ src/sbk.config.json   状态栏、场景规则、主题
   ├─ src/sbk/              SBK 运行时（由插件复制）
   ├─ src/rules/            可选：大规则的 @file: 源文件
   ├─ src/artwork.json      资产表：名字、类型、外链
   ├─ src/presets/          用户预设
   ├─ src/content.schema.json 可选：内容库结构
   ├─ src/content.json      可选：内容库数据
   ├─ src/views/            可选：内容库视图
   └─ .mmd/                 构建产物（不进 git）
```

项目放在当前工作区的 `projects/` 下。

## 工具

| 工具            | 作用                                     |
| ------------- | -------------------------------------- |
| `mmd_init`    | 生成项目骨架                                 |
| `mmd_project` | `list` 列项目；`inspect` 看统计；`read` 分页读正文；`rules` / `rule` / `patch_rule` 读改写单条规则 |
| `mmd_content` | schema 内容库：`schema_get` / `schema_set`、`record_*`、`singleton_*`、`validate`、`migrate`；legacy 兼容 `put_role` / `put_misc` |
| `mmd_worldbook` | 按 comment/uid 读写世界书条目、设 keys、死触发词检查 |
| `mmd_build`   | 构建三件产物                                 |
| `mmd_check`   | 静态门禁，可选先构建；与 build 同口径报 warn       |
| `mmd_preview` | 生成预览地址；源文件变更自动重建，默认复用缓存，返回绝对 URL（DSH_WEB_URL） |
| `mmd_asset`   | 列出资产表里的外链资产                            |

内容库的 schema 规范、字段类型、视图契约与迁移见 [docs/content.md](docs/content.md)，示例在 [templates/content](templates/content)。

## Skill

插件自带 `mmd-sandbox-dev`，模型在会话里加载它就能按固定流程做卡。入口是 `lib/skills/mmd-sandbox-dev/SKILL.md`，知识库在同目录的 `knowledge/`：

| 文件                   | 内容                                        |
| -------------------- | ----------------------------------------- |
| `platform.md`        | 平台入口、执行时机、事件、SDK、DOM、净化、CSS、正则机制、长度上限、CSP |
| `sbk.md`             | SBK 基座、配置字段、schema、modes、解析、存档、构建         |
| `persona-opening.md` | 人设标签、指代、写作红线、开场白三要素                       |
| `worldbook.md`       | 世界书结构、字段、蓝绿灯、预算                           |
| `regex.md`           | 6 键 JSON、规则字段、起手规则、替换写法、拆条                |
| `artwork.md`         | 资产表：按类型登记；正文 {{art:名}}、非正文直接引用地址、data URL 限制 |
| `components.md`      | 状态栏、选项栏、全屏层、图鉴、地图、音乐、开屏、3D                |
| `content.md`         | 内容库 schema、字段类型、记录/单例、视图与注入、legacy 迁移 |
| `quality.md`         | 交付前检查、常见失败、验收口径                           |

## 工作台

会话页顶部「MMD 沙盒」标签或左侧栏入口打开同一个工作台。可编辑人设/开场白、世界书、内容数据、场景规则、白名单文本文件与资产，能构建、检查、预览。内容库有 schema 时，工作台按 schema 动态生成集合列表、记录表单和字段控件；没有 schema 的旧卡继续走 legacy 编辑。

## 外部资产

插件不提供生图、音乐等外部资产，提供外链通道：

- 资产表在 `src/artwork.json`，按文件类型分 `image` / `audio` / `video` / `other`；类型默认按扩展名推断，也可以显式写 `type`。
- 图片会在构建时生成 `{{art:名}}` 规则；音频、视频、其他类型只登记地址，供正文、规则或配置引用。
- 工作台「资产」页只填外链；图片、音频、视频、其他按文件类型分组，预览直接走地址。
- 项目不保存 `assets/`；外链失效时预览会空图或播放失败，交付前逐条确认。

## 依赖

- DeepSeek Harness（插件以 bundle 形式加载）
- Node.js ≥ 20
- Python 3：构建、校验、预览脚本需要。插件自动探测 `python3` / `python` / `py -3`。

## 许可

MIT。见 `LICENSE`。