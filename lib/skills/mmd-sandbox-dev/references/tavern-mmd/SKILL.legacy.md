---
name: tavern-mmd
description: 为 MMD 沙盒模式（魅魔岛/sexyai.top 新聊天页，chatVersion=1）制作角色卡、世界书、美化（SBK 状态栏/阅读主题）、同层卡与导入正则。用户在 MMD 沙盒里做卡、写世界书、做状态栏或美化、做同层网页、排正则、要开场白或人设时使用。
---

# tavern-mmd：MMD 沙盒角色卡

## 何时用

MMD 沙盒（魅魔岛/sexyai.top 新聊天页，`chatVersion: 1`）的角色卡、世界书、状态栏/阅读主题、同层卡、导入正则。
不负责：正文文笔 → `fictional-erotica`；人设标签与写卡流程 → `generating-role-card`；工作区操作 → `mmd-workspace`。

## 先读哪本

| 问题 | 读 |
|---|---|
| 平台事实：能力 / 上限 / 选择器 / 事件 / 净化 | `references/platforms/mmd-sandbox.md` |
| 存档写点、跨设备验收 | `references/platforms/mmd-sandbox.md` §14.7 + §4.5 |
| 人设标签格式、`{{user}}` 指代 | `generating-role-card/references/persona-format.md` |
| 正文怎么写、文笔红线 | `fictional-erotica` |
| 世界书设计 / 条目规划 | `references/creation/worldbook.md` |
| 开场白 | `references/creation/opening.md` |
| 文风条目的位置与形态 | `references/creation/style.md` |
| 状态栏 / 阅读主题 / SBK 基座 | `references/beautify/sandbox-kit.md` |
| 宿主弹窗换肤 / 21 根 | `references/beautify/sandbox-host-styles.md` |
| 风格 token / 六维度 | `references/beautify/style-system.md` |
| 正则规则 | `references/beautify/regex-rules.md` + `references/output/regex-output.md` |
| 同层卡 / 自绘聊天网页 | `references/creation/sandbox-same-layer-card.md` |
| 角色卡 JSON 输出 | `references/output/card-json.md` |
| 世界书 JSON 输出 | `references/output/worldbook-json.md` |
| 交付前检查 | `references/quality/checklist.md` |
| 脚本用法 | `scripts/README.md` |

## 硬规则

1. 本工作区所有项目都是 MMD 沙盒。卡必须 `chatVersion: 1`，走**新建卡**，并在**首次保存前**把创卡页「新版聊天页」选成**使用新版**；漏了这步，`sdk.*`、`[data-chat]`、舞台全不在且页面无报错。
2. 美化：卡可以自带一套或多套皮肤，换肤入口只放卡自己的外观页；不挂基座主题面板、不另开换肤弹窗。每套皮肤自己定义深浅色，不依赖平台 `data-theme` / `theme:change`。字号/行距只管正文，状态面板写死；透明度是气泡底色的浓淡。
3. 平台数字、字段、上限、选择器只以 `references/platforms/mmd-sandbox.md` 为准；本文件不抄数字。
4. 验证默认本地：先跑 `scripts/validate.py` 与 `scripts/build-preview.py`；真实站只做 `probe-needed` 边界与授权后的最终人工验收。
5. 产出：整卡 `v2` PNG/JSON，或 6 键正则 JSON + 独立 persona 文本；世界书独立 JSON 或卡内 `character_book`；正则 6 键、`id` 为负、`findRegex` 统一 slash。整卡时问一次输出形态。
6. 写之前先读对应分册；交付前过 `references/quality/checklist.md`。

## 工作流

- **角色卡标准流程**：`references/workflows/cardplan.md`（看到 `/cardplan` 读它）。
- **角色卡深度共创**：`references/workflows/cardplanmax.md`（`/cardplanmax`）。
- **世界书**：`references/workflows/worldbook.md`（`/worldbook`）。
- **美化**：`references/workflows/beautify.md`（`/beautify`）。
- **先摘平台限制 / 开新卡**：`references/workflows/mmdsandbox.md`（`/mmdsandbox`）。

## 产出

- 角色卡：`chara_card_v2` JSON / 整卡 PNG；或分离式 6 键正则 JSON + persona 文本。
- 世界书：独立 JSON（根对象只留 `entries`）或随整卡进 `character_book`。
- 正则：6 键 JSON（`chatVersion/pageDepth/statusbar/beginning/personality/regex_scripts`），每条 4 键、`id` 负数。

## 参考索引

**平台与契约**

- `references/platforms/mmd-sandbox.md` —— 沙盒平台事实总表（30 能力 / 12 事件 / 上限 / 选择器 / 净化 / 存档）。
- `references/platforms/real-page-contract.md` —— 真实聊天页外壳与钩子的契约快照。

**创作**

- `references/creation/character.md` —— 角色字段、写作边界、人设与世界观落点。
- `references/creation/worldbook.md` —— 世界书条目规划与写法。
- `references/creation/opening.md` —— 开场白。
- `references/creation/style.md` —— 文风条目的形态与位置。
- `references/creation/sandbox-same-layer-card.md` —— 同层卡 / 完整自绘网页。

**美化**

- `references/beautify/sandbox-kit.md` —— SBK 基座：状态栏、阅读主题、舞台、工具。
- `references/beautify/sandbox-host-styles.md` —— 宿主弹窗 / 21 根 `data-host` 的静态换肤。
- `references/beautify/style-system.md` —— 制作期 token、六维度、light/dark 配对。
- `references/beautify/regex-rules.md` —— 正则与替换规则的平台约束。
- `references/beautify/style-db/README.md` —— 风格库索引。
- `references/beautify/style-db/fonts.md` —— 字体与字阶。
- `references/beautify/style-db/layout-ui.md` —— 布局与控件。
- `references/beautify/style-db/palettes.md` —— 色板。
- `references/beautify/style-db/decoration.md` —— 装饰与材质。

**输出与质量**

- `references/output/card-json.md` —— 角色卡 JSON / 整卡形状。
- `references/output/worldbook-json.md` —— 世界书 JSON。
- `references/output/regex-output.md` —— 导入正则 JSON 与手填清单。
- `references/quality/checklist.md` —— 交付前检查清单。

**工作流**

- `references/workflows/cardplan.md` · `cardplanmax.md` · `worldbook.md` · `beautify.md` · `mmdsandbox.md`

**脚本与资产**

- `scripts/README.md` —— 校验、预览、世界书、整卡 PNG 脚本。
- `assets/sandbox-kit/` —— SBK 基座与生成器。
- `assets/sandbox-host-styles/` —— 宿主弹窗样式配方。

## 边界

沙盒单路线；旧页/本地酒馆材料已移出本 skill，归档在 `.dsh/_归档/tavern-mmd-其他平台/`。正文档位与写卡流程走 `generating-role-card`，文笔走 `fictional-erotica`，工作区操作走 `mmd-workspace`。
