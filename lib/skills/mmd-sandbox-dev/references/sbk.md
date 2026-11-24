# SBK 3.0 基座与配置契约全表

SBK 3.0（SandBox Kit）是 MMD 沙盒模式（`chatVersion: 1`）的声明式界面基座：27 个模块化经典脚本 + 6 套内置状态卡皮肤 + 6 套 WCAG 对比度认证主题包（预置于 `src/presets/`）+ 11 个声明式 `components.*`。**原生推荐 XML `<状态>…</状态>` + `[键=值]` 协议**（同时 100% 兼容 `[状态]…[/状态]` + `键: 值`）。

本文件同时包含**全模块/全组件能力清单**与 `src/sbk.config.json` **全部字段的权威契约**（与 `build_sbk.py` 静态校验和运行时严格逐键对齐），配置任何功能都直接查本文件即可，**无需翻看运行时源码**。

---

## 1. 模块能力全表与按需装配（`"assets": "auto"`）

### 1.1 全部 27 个模块与 11 大组件作用速查

| 分层 | 模块文件 | 核心作用与面向玩家的能力 | 启用方式 |
| --- | --- | --- | --- |
| **内核层** | `core.js` | 全局 `window.SBK` 单例、幂等 `claim`、事件总线、DOM 与调度工具 | 恒在 |
| | `core-store.js` | 基于 `sdk.save`/`sdk.cache` 的版本化存档读写、合并与 800ms 去抖落盘 | 恒在 |
| | `core-boot.js` | 读取配置信封，统一启动主题、状态栏、精简条、选项栏与各声明式组件 | 恒在 |
| **主题层** | `theme.js` | 暗/浅双模式主题三层合成（作者基线 → 风格包 → 玩家微调） | 恒在 |
| | `theme-panel.js` | 侧栏「设置」抽屉：双列可视化风格包色卡、字号/行距/气泡透明度微调 | `modes.chrome: true` |
| **状态栏层** | `protocol.js` | 解析 `<状态>…</状态>` / `[状态]…[/状态]`、`[键=值]`、`数值\|详述`、空值、多行选项与多角色分组 | `modes.status` / `pinned` |
| | `hud.js` | 状态字段类型归一与基础控件（`bar`/`num`/`text`/`tags`/`path`/`level`/`stats`/`kvlist`/`entities`；长文本自动卡片化） | `modes.status: true` |
| | `hud-render.js` | 状态卡外壳、顶栏自动提头（轮次/地点）、折叠开关、多角色页签切换与 6 套皮肤挂接 | `modes.status: true` |
| | `hud-rich.js` | 3.0 富控件：`hero`（角色头卡，自动联动花名册立绘）、`gauge`（三档热力进度条+详述）、`quote`（内心独白）、`choices`（卡内双行交互选项）、`checklist`（规则/Mod胶囊）、`grid` | `modes.status: true` |
| **基础 UI 壳** | `ui.js` / `ui-panel.js` | 公共 CSS 注入、视口定位、可拖拽浮球与侧滑抽屉容器 | `chrome` 或任一侧栏组件 |
| | `ui-nav.js` / `ui-icon.js` / `ui-fan.js` | 抽屉内多页签栏、28 枚 24×24 矢量图标集、扇形展开布局 | `ui-dock.js` 依赖闭包 |
| | `ui-dock.js` | 右/左侧贴边矢量图标导轨，聚合设置与全部声明式组件抽屉入口 | `chrome` 或任一侧栏组件 |
| | `ui-bubble.js` | 锚在导轨旁的悬浮气泡呈现面（`tab.surface: "bubble"` 时使用） | `components.bubble: true` |
| | `ui-feedback.js` | 轻提示 `SBK.ui.toast` 与底部确认表 `SBK.ui.sheet`（用于草稿确认、互斥提醒、召唤方式选择） | 交互组件自动带入或 `components.feedback: true` |
| **交互组件** | `ui-choices.js` | 独立 `<选项>…</选项>` / `[选项]…[/选项]` 块的卡片渲染与点选填草稿 | `modes.choices: true` |
| | `ui-wizard.js` | **开屏动画 + 多步捏人/车卡/开局向导**：支持条件显隐、互斥开关、存档持久化与开局指令草稿生成 | `components.wizard` |
| | `ui-roster.js` | **NPC 花名册工坊**：花名册搜索/好感微调、剧情 `<状态>` 自动收录（`autoCapture`）、立绘池自动/手动换图并与状态栏头像联动、随机 Roll、自定义建档与一键召唤登场 | `components.roster` |
| | `ui-mods.js` | **规则/偏好热控台**：分组开关、互斥自动切换、自定义补充与同步草稿（适合轻量玩法开关；底层世界观 Mod 建议放进 `wizard` 开局锁定） | `components.mods` |
| | `ui-gallery.js` | **CG / 立绘画廊**：分类筛选、收集进度条、未解锁剪影锁卡（支持 `unlock(id)`）与全屏灯箱左右翻页 | `components.gallery` |
| | `ui-ledger.js` | **随行账本**：背包物品（含「使用」填草稿）、人物关系好感条、任务日志三合一抽屉 | `components.ledger` |
| | `ui-codex.js` | **图鉴 / 百科**：4 种版式、实时搜索、标签筛选、未解锁锁态与详情抽屉 | `components.codex` |
| | `ui-map.js` | **交互地图**：支持图片缩放/双指捏合/标点/多级下钻返回，或网格文字地图 | `components.map` |
| | `ui-inject.js` | **发送自动注入**：开关启用时在点击发送瞬间自动为草稿拼入前后置提示词/快捷指令 | `components.inject` |
| | `ui-stage.js` | **大舞台容器**：基于 `sdk.stage` 承载全屏或内容区常驻大型自研面板 | `components.stage: true` |

### 1.2 固定装载顺序与 `"assets": "auto"` 按需裁剪

27 个模块固定装载顺序：

```text
core.js → core-store.js → core-boot.js → theme.js → theme-panel.js →
protocol.js → hud.js → hud-render.js → hud-rich.js → ui.js → ui-panel.js →
ui-nav.js → ui-icon.js → ui-fan.js → ui-dock.js → ui-bubble.js →
ui-feedback.js → ui-choices.js → ui-inject.js → ui-codex.js → ui-map.js →
ui-wizard.js → ui-roster.js → ui-mods.js → ui-gallery.js → ui-ledger.js → ui-stage.js
```

新卡默认 `"assets": "auto"`，构建器只打包本次启用的入口模块 + 依赖闭包：

| 配置条件 | 自动加入入口模块 |
| --- | --- |
| 恒在 | `core.js`, `core-store.js`, `core-boot.js`, `theme.js` |
| `modes.status=true` 且 `statusRenderer="sbk"` | `protocol.js`, `hud.js`, `hud-render.js`, `hud-rich.js` |
| `modes.pinned=true`（`status` 关闭时） | `protocol.js` |
| `modes.chrome=true` | `theme-panel.js`, `ui-dock.js`（闭包补 `ui` / `ui-panel` / `ui-nav` / `ui-icon` / `ui-fan`） |
| `modes.choices=true` | `ui-choices.js`, `ui-feedback.js` |
| `components.codex` / `map` / `inject` | 对应模块 + `ui-dock.js` |
| `components.wizard` / `roster` / `mods` / `gallery` / `ledger` | 对应 3.0 扩展模块 + `ui-dock.js`（及 `ui-feedback.js`） |
| `components.feedback` / `stage` / `bubble`（设为 `true`） | 对应模块 |

- 显式数组（如 `["core.js", "core-store.js", "protocol.js", "theme.js"]`）：在脱离 SBK 模板做自研 UI、或脚本调用未声明在 `components` 中的 `SBK.ui.*` 时使用；省略 `assets` 打包全部 27 模块。

---

## 2. 协议 3.0：推荐 XML `<状态>…</状态>` + `[键=值]`

LLM 对 XML 闭合标签训练充分，几乎不会漏掉 `</状态>`；正则在平台剥壳前捕获整块送入 SBK，即使退化为裸文本 `protocol.js` 也能兜底提取 `[键=值]` 行：

```xml
<状态>
[轮次=1]
[时间=第一日·傍晚]
[地点=星港老城·观星酒馆]

[姓名=艾琳·诺亚]
[身份=炼金学徒·22岁]
[好感=38]
[状态=72|略微疲惫，但提起古代星图时眼神依然发亮，指尖轻轻摩挲着铜怀表。]
[衣着=深蓝亚麻斗篷沾着海风湿气，领口扣得一丝不苟，袖口别着银色药秤徽章。]
[内心=这位远道而来的旅人，真的能帮我找到失落已久的星盘碎片吗？]

[总结={{user}}在暴雨前夕走进观星酒馆，与正在整理星图残卷的艾琳初次交谈。]
[Mod=]
[选项=出示旧地图|将随身携带的航海图摊在木桌上，试探她的反应]
[选项=先点一杯热酒|放缓节奏闲聊星港近况，拉近彼此距离]
[选项=询问星盘传闻|直接切入主线，打听钟楼密室的线索]
</状态>
```

- 单值上限 **1200 字**，完整保留中文标点（`，、：（）……`），不把长句误拆为胶囊；外文译名中点（如 `艾琳·诺亚`）保留原样。
- `[键=数值|详述]`（或 `数值/上限 (+变化)|详述`）自动解析为 `gauge`（`<35` 冷色 / `35–69` 主题色 / `≥70` 高热暖光 + 详述）；纯长文本 `[键=超过22字的详述]` 自动渲染为柔和的标签详述卡（`.sbk-note`）。
- 空值 `[规则=]` / `[Mod=]` 自动静默跳过；连续多行 `[选项=标题|说明]` 自动聚合为卡内双行交互选项按钮（点击只填 `sdk.input.set` 草稿）。
- 同块出现 2+ 个 `[姓名=…]` 段落时自动切换为多角色页签。
- 默认 `mmd-snap` 匹配式：`/[<\[【]\s*状态\s*[>\]】]([\s\S]*?)[<\[【]\s*[\/／]\s*状态\s*[>\]】]/g`。

---

## 3. 皮肤与 6 套预置 WCAG 主题包

### 3.1 6 套内置状态卡皮肤（`schema.skin`）

| `skin` | 视觉风格 | 适合题材 |
| --- | --- | --- |
| `glass` | 琉璃轻奢（默认·渐变微光+毛玻璃） | 通用、都市、现代恋爱 |
| `velvet` | 丝绒暗夜（暖调柔光径向晕染+大圆角） | 恋爱、浪漫、梦境、华丽题材 |
| `editorial` | 典雅书刊（衬线标题+极细书页线） | 小说、剧情、古风、悬疑 |
| `cyber` | 赛博终端（脉冲光点+利落边角） | 科幻、系统、现代都市 |
| `rpg` | 异界卷轴（双层描边+紧凑数值卡） | 奇幻、经营、世界模拟 |
| `minimal` | 极简无框（极低干扰轻底色） | 纯对话、沉浸文字 |

### 3.2 6 套预置主题包（`src/presets/*.json`）

`mmd_init` 预置 6 套深/浅双侧通过 WCAG 2.1 对比度门禁的风格包，在 `sbk.config.json` 按需挂入，设置抽屉自动渲染双列可视化色卡：
`presets/velvet-rose.json`（**丝绒玫瑰**）、`presets/dream-nebula.json`（**梦境星雾**）、`presets/ink-paper.json`（**墨韵纸笺**）、`presets/neon-terminal.json`（**霓虹暗域**）、`presets/gilded-grimoire.json`（**鎏金秘典**）、`presets/mist-minimal.json`（**清岚极简**）。

```json
"presets": ["presets/velvet-rose.json", "presets/dream-nebula.json"],
"preset": "丝绒玫瑰"
```

---

## 4. `schema`、`choices` 与 `chrome` 精确配置契约

### 4.1 顶层 `schema` 与 22 种控件

省略 `schema.fields`（仅写 `schema: { skin: "glass", collapsible: true }`）即可启用 3.0 零配置语义渲染（自动把 `轮次`/`地点` 提入顶栏、`姓名`→`hero`、`数值|详述`→`gauge`、`内心`→`quote`、`总结`→`summary`、`规则`/`Mod`→`checklist`、多行 `选项`→`choices`、长文本 `[键=详述]`→`.sbk-note` 详情卡）。

**`schema` 顶层合法键**：
`skin`（见 §3.1）、`title`（顶栏主标题）、`collapsible`（布尔）、`collapsed`（布尔）、`gaugeLayout`（`"stack"` | `"grid"`）、`extra`（布尔，声明 `fields` 后是否追加未列字段）、`fields`（`FieldDef[]`）。

**`schema.fields[]` 通用键**：
`key`（`section`/`grid` 可省）、`label?`、`type?`（下表 22 种合法值）、`max?`、`unit?`、`tone?`（`"hp"|"mp"|"sp"|"xp"|"love"|"warn"|"danger"|"info"`）、`keepEmpty?: boolean`。

| `type` | 协议示例 | 渲染形态与 `fields[]` 专属扩展键（平铺在字段对象上） |
| --- | --- | --- |
| `hero` | `[姓名=艾琳·诺亚]` | 角色主视觉铭牌（启用 `roster` 时自动匹配花名册立绘）；专属键：`avatar?`, `subtitle?`, `badge?` |
| `gauge` | `[体力=72\|略微疲惫但眼神明亮…]` | 热度进度条 + 详述卡；专属键：`showMax?: bool`, `collapsible?: bool`（折叠长详述） |
| `quote` | `[内心=这位旅人真有意思……]` | 角色内心独白引言卡（柔光渐变 + 左色条） |
| `choices` | 多行 `[选项=标题\|说明]` | 卡内双行交互选项；专属键：`layout?: "list"\|"grid"`, `sendMode?: "draft"\|"confirm"` |
| `checklist` | `[规则=极寒天气, 夜间潜行]` 或 `[Mod=硬核模式]` | 活跃规则 / Mod 胶囊条（空值自动隐藏） |
| `grid` | `{ "type":"grid", "keys":["轮次","时间","地点"] }` | 紧凑横排迷你指标格；专属键：`keys: Array<string \| FieldDef>`（必填） |
| `section` | `{ "type":"section", "label":"角色状态" }` | 分组容器；专属键：`label`, `tone?`, `collapsible?: bool`, `collapsed?: bool` |
| `rating` | `4/5` | 符号打分；专属键：`icon?: "star"\|"heart"\|"dot"`, `max?: 1..10` |
| `meter` | `3/5` | 分段计数槽；专属键：`max?: 1..12` |
| `bar` / `num` | `84/100 (+5)` / `380 (+20)` | 进度条 / 数值 + 涨跌差值徽标 |
| `detail` / `summary` | 多行长文本 | 原生 `<details>` 折叠详情 / 带左竖条摘要卡 |
| `time` / `turn` / `path` | `第一夜 21:30` / `0` / `大区·地点` | 日期时刻 / 回合胶囊 / 面包屑 |
| `tags` / `entities` / `level` / `stats` / `kvlist` / `text` | 与 2.x 一致 | 标签胶囊 / 多实体条 / 等级经验 / 键值网格 / 槽位列表 / 纯文本（>22字自动渲染柔和详情卡） |

### 4.2 顶层 `choices`（当 `modes.choices: true`，独立 `<选项>` / `[选项]` 块）

| 键 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `tag` | `string` | `"选项"` | 选项块标签名（构建器自动生成 `<tag>…</tag>` / `[tag]…[/tag]` 匹配规则） |
| `title` | `string` | `"可选行动"`（配了 `title` 或 `collapsible` 才显示顶栏） | 标题 |
| `layout` | `"list" \| "grid"` | `"list"` | 单列列表或 2 列网格 |
| `sendMode` | `"draft" \| "confirm"` | `"draft"` | `"draft"` 仅填草稿；`"confirm"` 弹确认表（含仅填草稿 / 确认发送） |
| `collapsible` / `collapsed` | `boolean` | `false` | 折叠开关与初始折叠态 |

### 4.3 顶层 `chrome`（基础入口形态）

`{ form?: "dock"|"bar", side?: "left"|"right", icon?: "gear"|"wrench"|"tools"|"sliders"|"map"|"book"|"spark"|"dots", label?: string (≤6字), dockLabel?: string (≤6字), hoverOpen?: bool, settings?: bool }`

---

## 5. 11 大声明式 `components.*` 精确字段契约

配置后 `SBK.boot` 自动挂载到右侧 Dock 导轨并随 `"assets": "auto"` 按需打包，构建器对未知键、常见拼写错误与缺必填项做静态门禁校验。

### 5.0 通用导轨字段 `tab` 与 28 枚合法图标

除 `feedback`/`stage`/`bubble` 外，各组件均可写可选 `tab`：
`{ icon?, label?, surface?: "drawer"|"bubble", width?: string|number }`（仅 `wizard` 支持 `tab: false` 隐藏入口，且 `wizard.tab` 只读 `icon`/`label`）。

**全部 28 枚内置图标名（`ui-icon.js`）**：
`gear` `wrench` `tools` `sliders` `map` `book` `spark` `dots` `heart` `user` `users` `bag` `music` `mute` `eye` `eye-off` `clock` `list` `choice` `search` `back` `close` `check` `alert` `star` `chat` `image` `dice`

### 5.1 `components.wizard`（开屏动画 + 多步捏人 / 开局向导）

- **默认导轨**：`icon:"spark"`, `label:"开局"`。完成时存档 `SBK.store` + `flush()`，拼结构化草稿填入 `sdk.input.set` + 弹确认表（不代发）。
- **顶层键**：`title`, `subtitle`, `storeKey`（默认 `"_sbkWizard"`）, `autoOpen`（默认 `false`）, `finishLabel`, `doneTitle`, `promptHeader`, `promptFooter`, `splash`, `steps`（**必填非空**）, `tab`。
- **`splash`**：`{ eyebrow?, title?, lines?: string[], duration?: number (600..6000，默认 2500，注意不是 ms), skipLabel? }`
- **`steps[]`**：`{ title, fields: Field[] (非空) }`
- **`fields[]`**：
  - `id`（必填）, `label?`, `hint?`, `type?: "text"|"textarea"|"pills"|"cards"|"toggles"`（默认 `"text"`）, `placeholder?`, `default?`
  - `multiple?: bool`（`cards` 开启多选；`toggles` 天然多选）, `max?: number`（多选上限）
  - `showWhen?: { field, eq } | { [fieldId]: val | val[] }`（条件显隐）
  - `options?: Array<string | { id, label?, desc?, tag?, exclusiveGroup? }>`（`pills`/`cards`/`toggles` 必填非空；同 `exclusiveGroup` 自动互斥并弹 toast）

```json
"wizard": {
  "title": "冒险者建卡", "autoOpen": true,
  "splash": { "eyebrow": "PROLOGUE", "title": "星港编年史", "lines": ["潮汐漫过旧灯塔", "新的航线正等待启程"], "duration": 2400 },
  "steps": [{
    "title": "出身与职业",
    "fields": [
      { "id": "name", "label": "称呼", "type": "text", "default": "旅人" },
      { "id": "cls", "label": "职业", "type": "pills", "default": "mage", "options": [{ "id": "knight", "label": "骑士" }, { "id": "mage", "label": "星象师" }] },
      { "id": "focus", "label": "专精流派", "type": "cards", "showWhen": { "field": "cls", "eq": "mage" }, "options": [{ "id": "star", "label": "星辉观演", "desc": "擅长预兆与推演" }] },
      { "id": "rules", "label": "开局难度", "type": "toggles", "max": 2, "options": [
        { "id": "story", "label": "轻松剧情", "desc": "侧重探索与日常互动", "exclusiveGroup": "diff" },
        { "id": "hard", "label": "硬核生存", "desc": "资源紧缺、风险更高", "exclusiveGroup": "diff" }
      ]}
    ]
  }]
}
```

### 5.2 `components.roster`（NPC 花名册 + 剧情自动收录 + 随机生成 + 立绘池召唤）

- **默认导轨**：`icon:"users"`, `label:"花名册"`。支持开局预置角色、随机生成、自定义建档、召唤登场，以及开启 `autoCapture: true` 后**自动从模型每轮 `<状态>` 收录新登场角色并同步好感与立绘**（卡片均带「换立绘」按钮，且状态栏 `hero` 头像自动联动）。
- **顶层键**：`storeKey`（默认 `"_sbkRoster"`）, `portraits`（`string` 资产组展开串或 `[{ name?, src }]`）, `initial`（注意不是 `npcs`）, `pools`, `summonModes`（`string[]`）, `autoCapture?: bool`（默认 `false`）, `autoPortrait?: bool`（默认 `true`）, `autoPortraitType?: string`（限定仅某类角色自动分配立绘池，如 `"核心"`）, `tab`。
- **`initial[]`**：`{ id?, name (必填), type?, age?, role?, trait?, favor? (默认 20), note?, portrait? }`
- **`pools`**：`{ surnames?: string[], givenNames?: string[], names?: string[] (givenNames 别名), roles?: string[], traits?: string[], types?: string[] }`

```json
"roster": {
  "portraits": "{{assetGroup?:npc-portraits}}",
  "autoCapture": true,
  "summonModes": ["酒馆偶遇", "登门拜访", "委托对接", "港口重逢"],
  "pools": { "surnames": ["林","苏"], "givenNames": ["清弦","晚舟"], "types": ["城邦居民","远行旅者"], "roles": ["航海士","炼金师"], "traits": ["嘴硬心软"] },
  "initial": []
}
```

### 5.3 `components.mods`（轻量玩法 / 偏好开关台）

- **默认导轨**：`icon:"sliders"`, `label:"Mod"`。适合可随时切换的叙事风格或轻量辅助开关；**涉及底层社会运行逻辑的世界观 Mod 建议放在 `components.wizard` 中开局选定并锁定**，避免中途翻转世界观导致模型错乱。
- **顶层键**：`storeKey`（默认 `"_sbkMods"`）, `items`（**必填非空**）, `allowCustom`（默认 `true`）, `customPlaceholder`, `syncHeader`, `tab`。
- **`items[]`**：`{ id (或 label，必填), label?, desc?, tag?, group?, exclusiveGroup?, default?: bool }`

```json
"mods": {
  "items": [
    { "id": "detail", "label": "环境细描增强", "group": "叙事偏好", "desc": "增加光影、气味与环境声景刻画" },
    { "id": "slow", "label": "慢节奏日常", "group": "节奏", "exclusiveGroup": "pace" },
    { "id": "fast", "label": "紧凑剧情推进", "group": "节奏", "exclusiveGroup": "pace" }
  ]
}
```

### 5.4 `components.gallery`（CG / 立绘画廊 + 全屏灯箱）

- **默认导轨**：`icon:"image"`, `label:"画廊"`。存在 `locked:true` 时显示收集进度条，多于 1 个 `category` 时显示分类筛选。
- **顶层键**：`items`（`"{{assetGroup?:cg-pool}}"` 或数组，必填非空）, `tab`。
- **`items[]`**：`{ id?, name? (或 title), src? (或 image), category?, tags?: string[], caption? (或 note/desc), locked?: bool, lockedHint? }`

### 5.5 `components.ledger`（背包 / 关系 / 任务三页签账本）

- **默认导轨**：`icon:"bag"`, `label:"账本"`。
- **顶层键**：`defaultTab`（`"items"|"relations"|"quests"`）, `itemsLabel`, `relationsLabel`, `questsLabel`, `items`, `relations`, `quests`, `tab`。
- **`items[]`**：`{ name (必填), qty?, desc?, usable? (默认 true), actionLabel?, useText? }`（点击「使用」将 `useText` 填入草稿）
- **`relations[]`**：`{ name (必填), value, max? (默认 100), stage?, note? }`
- **`quests[]`**：`{ title (或 name，必填), desc?, status?: "active"|"done"|"fail" }`

### 5.6 `components.codex`（图鉴 / 百科档案）

- **默认导轨**：`icon:"book"`, `label:"图鉴"`。注意词条键名是 **`entries`**（不是 `items`）。
- **顶层键**：`entries`（**必填非空**）, `layout`（`"single"|"double"|"nav"|"swipe"`）, `searchable?: bool`, `searchPlaceholder`, `filterable?: bool`, `detail?: bool`（默认 `true`）, `tab`。
- **`entries[]`**：`{ id?, name (必填), desc?, bio?, detail?, category? (nav 分组用), tags?: string[], image?, meta?: { [k]: v }, locked?: bool, lockedName?, lockedHint? }`

### 5.7 `components.map`（交互地图：图片缩放下钻 / 文字格）

- **默认导轨**：`icon:"map"`, `label:"地图"`。注意标点键名是 **`marks`**（不是 `markers` / `pins`）。
- **顶层键**：`kind`（`"image"|"grid"`，有 `rows` 自动推 `"grid"`）, `title`, `src`（`image` 底图 URL）, `marks`（`image` 标点）, `rows`（`grid` 矩阵：`string[]` 或 `Array<Array<string|{t,name?,color?}>>`）, `here`, `height`, `wheel?: bool`, `showWhere?: bool`, `actionLabel`, `tab`。
- **`marks[]`**（递归多级下钻靠 `map` + 子 `marks`）：`{ name (必填), x (0..100), y (0..100), desc?, icon?, badge?, tone?: "warn"|"love", actionLabel?, map?: subMapUrl, marks?: Mark[] }`

### 5.8 `components.inject`（发送时自动前后置注入）

- **默认导轨**：`icon:"chat"`, `label:"注入"`。
- **机制说明**：开关开启且 `auto !== false`（默认）时，监听点击发送按钮或按 `Enter`，**在发送瞬间自动按 `position` + `separator` 将文本拼入草稿一起发出**（去重、IME 安全、存入 `SBK.store`）；设为 `auto: false` 时仅靠脚本调 `inject.apply()`。
- **顶层键**：`enabled?: bool`, `text`, `position?: "prefix"|"suffix"`（默认 `"suffix"`）, `separator`（默认 `"\n"`）, `maxLength`（默认 `500`）, `auto?: bool`（默认 `true`）, `label`, `note`, `placeholder`, `presets?: Array<{ label?, text (必填) }>`, `tab`。

### 5.9 `components.feedback` / `stage` / `bubble`（按需打包布尔开关）

仅需设为 `true`，通知 `"assets": "auto"` 打包 `ui-feedback.js`（`SBK.ui.toast` / `SBK.ui.sheet`）、`ui-stage.js`、`ui-bubble.js` 供自研规则调用。

---

## 6. 宿主弹窗换肤（`hostStyles` + `mmd_host_style`）

1. 用 `mmd_host_style(action="scaffold", slug=..., preset="core"|"all")` 生成 `src/styles/host.css` 并自动挂入 `sbk.config.json` 的 `hostStyles`。
2. 严格遵守平铺 CSS 门禁（`platform.md` §8.5）：仅 21 个开放根、禁 `url()`、禁原生嵌套、告警 `:has()` 与裸父页选择器。

---

## 7. 规则操作与高频避坑

- **改单条规则**：用 `mmd_project(action="put_rule", slug, name, findRegex, replaceString, external=true)`，支持 `index`/`before`/`after` 精确排序与写前 V8 语法校验。
- **宿主与存档 API**：`SBK.chrome.favorite/share/comments/back`；`SBK.store.save/merge/load/clear/flush`。
- **高频踩坑**：
  1. 功能栏是静态的，动态更新靠 JS 改 DOM；
  2. 脚本顶层碰 DOM 恒为 `null`，首屏挂 `mount`/`done`；
  3. 不要用反引号包裹 `<状态>` / `[状态]` / `<选项>` 块；
  4. 气泡内查询用回调 `bubbleRoot` + `SBK.dom.inBubble`；
  5. 颜色统一 `var(--chat-*)` / `var(--sbk-*)`，SVG 内不挂 `on*`，禁自写 `data-*` / `aria-*` / `role`。

---

## 8. 给模型的 `<输出格式>` 模板（写入 `src/persona.txt`）

```text
<输出格式>
每轮回复末尾必须附完整闭合的 XML 状态块（字段用 [键=值]，空项保留等号留空）：
<状态>
[轮次=当前回合数]
[时间=日期与时段]
[地点=大区·小地点]
[姓名=当前主要角色名]
[好感=0到100整数]
[状态=当前神态、衣着或处境的简短描写]
[内心=一句角色此刻的真实内心独白]
[总结=一两句话概括本轮关键进展]
[Mod=当前生效的规则或Mod标识，无则留空]
[选项=简短行动标题1|一句具体行动说明]
[选项=简短行动标题2|一句具体行动说明]
</状态>
</输出格式>
```
