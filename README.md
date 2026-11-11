# dsh-mmd-sandbox

DeepSeek Harness 的 MMD 沙盒角色卡工作台。在空白工作区里说清楚要什么卡，模型就能把项目骨架、人设、开场白、世界书和构建产物一次做出来；之后在浏览器工作台里改，或者继续对话让模型改。

插件只负责“做卡”这一件事：不生成图片，不绑定任何具体项目，不写死本机路径。

## 能力

- **脚手架**：`mmd_init` 在 `projects/<slug>/` 生成完整项目：源文件、SBK 运行时、素材目录、构建配置。
- **构建**：`mmd_build` 注入人设与开场白、渲染内容数据、生成 `.mmd/persona.txt`、`.mmd/worldbook.json`、`.mmd/regex.json`。
- **门禁**：`mmd_check` 检查平台上限、世界书结构、内容数据、SBK 构建结果，并跑官方校验器。
- **预览**：`mmd_preview` 生成沙盒聊天页预览，直接在 DSH 右侧栏打开。
- **工作台**：会话页的「MMD 沙盒」标签与左侧栏入口，可视化编辑人设、开场白、世界书、内容数据、素材与预设。
- **素材**：上传图片或填外链，用于角色立绘与封面；插件本身不生成图片。

## 安装

1. 把仓库放到任意目录（下称 `PLUGIN_DIR`）。
2. 在你的 DSH profile 目录（桌面版默认在用户目录的 `.dsh/profiles/<profile>`）的 `package.json` 里加入：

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
   ├─ src/artwork.json      立绘表：图名 → 外链或本地文件
   ├─ src/presets/          用户预设
   ├─ assets/               立绘、封面、提示词
   └─ .mmd/                 构建产物（不进 git）
```

项目放在当前工作区的 `projects/` 下；工作区由会话 cwd 决定，不需要在配置里写死路径。

## 工具

| 工具 | 作用 |
| --- | --- |
| `mmd_init` | 生成项目骨架 |
| `mmd_project` | `list` 列出项目；`inspect` 看人设、开场白、世界书与内容统计 |
| `mmd_build` | 构建三件产物 |
| `mmd_check` | 静态门禁，可选先构建 |
| `mmd_preview` | 生成并返回预览地址 |
| `mmd_asset` | 列出资产 |

## Skill

插件自带 `mmd-sandbox-dev`，模型在会话里加载它就能按固定流程做卡。入口是 `lib/skills/mmd-sandbox-dev/SKILL.md`，知识库在同目录的 `knowledge/`：

| 文件 | 内容 |
| --- | --- |
| `platform.md` | 平台入口、执行时机、事件、SDK、DOM、净化、CSS、正则机制、长度上限、CSP |
| `sbk.md` | SBK 基座、配置字段、schema、modes、解析、存档、构建 |
| `persona-opening.md` | 人设标签、指代、写作红线、开场白三要素 |
| `worldbook.md` | 世界书结构、字段、蓝绿灯、预算 |
| `regex.md` | 6 键 JSON、规则字段、起手规则、替换写法、拆条 |
| `artwork.md` | 立绘表、外链与上传、data URL 限制 |
| `components.md` | 状态栏、选项栏、同层卡、图鉴、地图、音乐、开屏、3D |
| `samples.md` | 三份社区成品卡的结构与可复用点 |
| `quality.md` | 交付前检查、常见失败、验收口径 |

## 工作台

会话页顶部「MMD 沙盒」标签或左侧栏入口打开同一个工作台；内部路由是 `/mmd/`，不写死端口。可编辑人设/开场白、世界书、内容数据、白名单文本文件、素材，能构建、检查、预览。

## 图片

插件不提供生图。立绘与封面有两个来源：

1. **上传**：工作台把图片写进 `assets/`，用于本地预览与整理。
2. **外链**：在 `src/artwork.json` 里直接写图片 URL；产物用外链，不依赖本地文件。

导入到平台前，图片需要是公网地址或 data URL；本地路径只用于预览。

## 依赖

- DeepSeek Harness（插件以 bundle 形式加载）
- Node.js ≥ 20
- Python 3：构建、校验、预览脚本需要。插件按 `config.python` → `MMD_PYTHON` → `python3` → `python` → `py -3` 的顺序探测。

## 许可

MIT。见 `LICENSE`。
