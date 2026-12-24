# SBK 3.0 基座与配置契约全表

SBK 3.0（SandBox Kit）是 MMD 沙盒模式（`chatVersion: 1`）的声明式界面基座：36 个模块化经典脚本 + 6 套状态卡皮肤 + 7 套 WCAG 主题包（`src/presets/`）+ 13 个声明式 `components.*`。配置字段与 `build_sbk.py` 静态校验和运行时逐键对齐，**按需选读对应章节即可**：

| 章节 | 主题 |
| --- | --- |
| §1 | 36 模块清单、固定装载顺序与 `"assets": "auto"` 按需装配 |
| §2 | 协议 3.0（XML `<状态>` + `[键=值]`）与 `<输出格式>` 模板 |
| §3 | 6 套状态卡皮肤与 7 套预置 WCAG 主题包 |
| §4 | `schema`（22 控件）、`choices`、`chrome`、`pinnedFields` 契约 |
| §5 | 13 大声明式 `components.*` 精确字段契约与 49 枚图标 |
| §6 | 宿主弹窗换肤挂载与常用运行时扩展 API |

---

## 1. 36 模块能力与 `"assets": "auto"` 按需裁剪

纯文字或不调用 SBK 的自研卡用 `mmd_init(..., sbk=false)`。已有项目用 `mmd_project(action="set_sbk", slug="...", assets=false)`，对应配置 `"assets": false`。关闭后跳过基础 CSS、所有 JS 模块、HUD、启动脚本和自动选项规则，保留自定义规则与显式挂载的宿主 CSS。切换前记录原装配值，恢复时可传回 `"auto"`、`"all"` 或原白名单。

新卡默认 `"assets": "auto"`。纯文字配置（所有模式关闭、`protocolTag: null`、空状态栏、无场景规则、无启用组件和预设）自动跳过运行时。其余配置按下表装配并补齐依赖。自研规则可能依赖基础模块，只设置 `statusRenderer: "custom"` 仍会装载 SBK。

| 分层 | 模块文件 | 核心作用 | `"assets": "auto"` 触发条件 |
| --- | --- | --- | --- |
| **内核层** | `core.js` | `window.SBK` 单例、幂等 `claim`、事件总线、DOM 与调度 | 恒在 |
| | `core-store.js` | 基于 `sdk.save`/`sdk.cache` 的版本化存档读写、合并与 800ms 去抖落盘 | 恒在 |
| | `core-boot.js` | 读配置信封，统一启动主题、状态栏、精简条、选项栏与各声明式组件 | 恒在 |
| **主题层** | `theme.js` | 暗/浅双模式三层主题合成（作者基线 → 风格包 → 玩家微调） | 恒在 |
| | `theme-panel.js` | 侧栏「设置」抽屉：双列可视化风格包色卡、字号/行距/气泡透明度微调 | `modes.chrome: true` |
| **状态栏层** | `protocol.js` | 解析 `<状态>…</状态>` / `[状态]…[/状态]`、`[键=值]`、`数值\|详述`、空值、多行选项与多角色分组 | `modes.status`（`statusRenderer="sbk"`）或 `modes.pinned` |
| | `hud.js` | 状态字段类型归一与基础控件（`bar`/`num`/`text`/`tags`/`path`/`level`/`stats`/`kvlist`/`entities`） | `modes.status: true`（`statusRenderer="sbk"`） |
| | `hud-render.js` | 状态卡外壳、顶栏自动提头（轮次/地点）、折叠开关、多角色页签与 6 套皮肤挂接 | 同上 |
| | `hud-rich.js` | 3.0 富控件：`hero`（联动花名册立绘）、`gauge`、`quote`、`choices`、`checklist`、`grid` | 同上 |
| **基础 UI 壳** | `ui.js` / `ui-panel.js` | 公共 CSS 注入、视口定位、可拖拽浮球与侧滑抽屉容器 | `ui-dock.js` 依赖闭包 |
| | `ui-nav.js` / `ui-icon.js` / `ui-fan.js` | 抽屉内多页签栏、49 枚 24×24 矢量图标集、扇形展开布局 | `ui-dock.js` 依赖闭包 |
| | `ui-dock.js` | 左/右侧贴边矢量图标导轨（玻璃胶囊质感），聚合设置与全部侧栏组件抽屉入口 | `modes.chrome: true` 或任一侧栏组件 |
| | `ui-bubble.js` | 锚在导轨旁的悬浮气泡呈现面（`tab.surface: "bubble"` 时用） | `components.bubble: true` |
| | `ui-feedback.js` | 轻提示 `SBK.ui.toast` 与底部确认表 `SBK.ui.sheet` | `modes.choices`、交互组件闭包或 `components.feedback: true` |
| **交互组件** | `ui-choices.js` | 独立 `<选项>…</选项>` / `[选项]…[/选项]` 块的卡片渲染与点选填草稿 | `modes.choices: true` |
| | `ui-splash.js` | **去特殊化开屏动画引擎**（Canvas 2D 动效预设、错落显隐、CTA/倒计时、`onceKey`、`Esc` 收起） | `components.splash` 或 `components.wizard.splash` |
| | `ui-wizard-fields.js` | 向导字段渲染与规则引擎（条件显隐清理、`filterBy` 级联、`bind` 联动、`tip` 抽屉、自定义输入） | `ui-wizard.js` 依赖闭包 |
| | `ui-wizard.js` | **多步向导 & Flow-Sheet 单页车卡引擎**（`steps`/`sheet` 双模、随机骰子、实时可编辑草稿） | `components.wizard`（带 `ui-dock` + `ui-feedback` + `ui-wizard-fields`） |
| | `ui-roster.js` | **NPC 花名册工坊**（搜索/好感、`autoCapture` 自动收录、立绘池联动、随机 Roll、召唤） | `components.roster`（带 `ui-dock` + `ui-feedback`） |
| | `ui-mods.js` | **轻量规则/偏好热控台**（分组开关、互斥、自定义补充与同步草稿） | `components.mods`（带 `ui-dock` + `ui-feedback`） |
| | `ui-gallery.js` | **CG / 相册画廊**（平铺图 & 多图叠层相册、分类筛选、收集进度、加载/重试与安全下载灯箱） | `components.gallery`（带 `ui-dock`） |
| | `ui-ledger.js` | **随行账本**（背包「使用」填草稿、关系好感条、任务日志三页签） | `components.ledger`（带 `ui-dock` + `ui-feedback`） |
| | `ui-codex.js` | **图鉴 / 百科**（4 种版式、实时搜索、标签筛选、锁态与详情抽屉） | `components.codex`（带 `ui-dock`） |
| | `ui-map.js` | **交互地图**（图片缩放/双指捏合/标点/多级下钻返回，或网格文字地图） | `components.map`（带 `ui-dock`） |
| | `ui-inject.js` | **发送自动注入**（开启时在发送瞬间自动拼入前后置提示词/快捷指令） | `components.inject`（带 `ui-dock`） |
| | `ui-phone-kit.js` | 手机样式表、`parseClock` 与各子应用共享 DOM/货币原语 | `ui-phone.js` 依赖闭包 |
| | `ui-phone.js` | **现代手机外壳**（灵动岛状态栏/时钟天气/壁纸/宫格桌面与导轨角标） | `components.phone`（默认带 `ui-dock`） |
| | `ui-phone-chat.js` | 手机「消息 / 联系人」子应用（未读冒泡/草稿回填不代发/档案） | `components.phone.apps.chat` |
| | `ui-phone-music.js` | 手机「音乐」子应用（黑胶唱针动画/拖拽进度/随机与单曲互斥） | `components.phone.apps.music` |
| | `ui-phone-shop.js` | 手机「商店 + 钱包」子应用（分类筛选/购物车/余额结算/订单记录） | `components.phone.apps.shop` 或 `wallet` |
| | `ui-phone-news.js` | 手机「资讯」子应用（未读红点/热门锐评/全文与评论区） | `components.phone.apps.news` |
| | `ui-phone-gallery.js` | 手机「相册 & 设为壁纸」子应用（叠层相册/加载重试/安全保存/壁纸切换） | `components.phone.apps.gallery` |
| | `ui-stage.js` | **大舞台容器**（基于 `sdk.stage` 承载常驻大型自研面板） | `components.stage: true` |

**固定装载顺序**：`core` → `core-store` → `core-boot` → `theme` → `theme-panel` → `protocol` → `hud` → `hud-render` → `hud-rich` → `ui` → `ui-panel` → `ui-nav` → `ui-icon` → `ui-fan` → `ui-dock` → `ui-bubble` → `ui-feedback` → `ui-choices` → `ui-inject` → `ui-codex` → `ui-map` → `ui-splash` → `ui-wizard-fields` → `ui-wizard` → `ui-roster` → `ui-mods` → `ui-gallery` → `ui-ledger` → `ui-phone-kit` → `ui-phone` → `ui-phone-chat` → `ui-phone-music` → `ui-phone-shop` → `ui-phone-news` → `ui-phone-gallery` → `ui-stage`（均为 `.js`）。

- 显式数组（如 `["core.js", "core-store.js", "protocol.js", "theme.js"]`）：用于自研界面复用最小底座，或脚本调用了未在 `components` 声明的 `SBK.ui.*`；省略 `assets` 则打包全部 36 模块。

---

## 2. 协议 3.0 与 `<输出格式>` 模板

SBK 3.0 推荐统一使用 **XML `<状态>…</状态>` + `[键=值]`**（模型极少漏闭标签；正则在剥壳前捕获整块，即使退化为裸文本 `protocol.js` 也能兜底提取 `[键=值]` 行；同时 100% 兼容旧 `[状态]…[/状态]` + `键: 值`）。

可直接写入 `src/persona.txt` 的 `<输出格式>` 模板（按本卡字段增删）：

```text
<输出格式>
每轮回复末尾附完整闭合的 XML 状态块（不要用反引号包裹，字段用 [键=值]，空项保留等号留空）：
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
</状态>
</输出格式>
```

**解析规则**：

- 单值上限 **1200 字**，完整保留中文标点（`，、：（）……`）与外文译名中点（`艾琳·诺亚`），不把长句误拆为胶囊。
- `[键=数值|详述]`（或 `数值/上限 (+变化)|详述`）自动解析为 `gauge`（`<35` 冷色 / `35–69` 主题色 / `≥70` 高热暖光 + 详述）；纯长文本（>22 字）自动渲染为柔和详情卡（`.sbk-note`）。
- 空值 `[规则=]` / `[Mod=]` 自动静默跳过；连续多行 `[选项=标题|说明]` 自动聚合为卡内双行交互选项按钮（点击只走 `sdk.input.set` 填草稿）。
- 同块出现 2+ 个 `[姓名=…]` 段落时自动切换为多角色页签。
- 默认 `mmd-snap` 匹配式：`/[<\[【]\s*状态\s*[>\]】]([\s\S]*?)[<\[【]\s*[\/／]\s*状态\s*[>\]】]/g`。

---

## 3. 皮肤与 7 套预置 WCAG 主题包

### 3.1 6 套内置状态卡皮肤（`schema.skin`）

| `skin` | 视觉风格 | 适合题材 |
| --- | --- | --- |
| `glass` | 琉璃轻奢（默认·渐变微光+毛玻璃） | 通用、都市、现代恋爱 |
| `velvet` | 丝绒暗夜（暖调柔光径向晕染+大圆角） | 恋爱、浪漫、梦境、华丽题材 |
| `editorial` | 典雅书刊（衬线标题+极细书页线） | 小说、剧情、古风、悬疑 |
| `cyber` | 赛博终端（脉冲光点+利落边角） | 科幻、系统、现代都市 |
| `rpg` | 异界卷轴（双层描边+紧凑数值卡） | 奇幻、经营、世界模拟 |
| `minimal` | 极简无框（极低干扰轻底色） | 纯对话、沉浸文字 |

### 3.2 7 套预置主题包（`src/presets/*.json`）

`mmd_init` 预置 7 套深/浅双侧通过 WCAG 2.1 对比度门禁的风格包，在 `sbk.config.json` 按需挂入，设置抽屉自动渲染双列可视化色卡：
`presets/velvet-rose.json`（**丝绒玫瑰**）、`presets/pearl-blush.json`（**珍珠绯霞**）、`presets/dream-nebula.json`（**梦境星雾**）、`presets/ink-paper.json`（**墨韵纸笺**）、`presets/neon-terminal.json`（**霓虹暗域**）、`presets/gilded-grimoire.json`（**鎏金秘典**）、`presets/mist-minimal.json`（**清岚极简**）。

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
| `sendMode` | `"draft" \| "append" \| "confirm"` | `"draft"` | `"draft"` 覆盖填草稿；`"append"` 通过 `sdk.input.add` 追加拼入草稿（适合玩家+NPC双行动组合）；`"confirm"` 弹确认表 |
| `dock` | `boolean` | `false` | 启用列表底部吸底最新轮快捷行动坞站（自动跟随最新 AI 回复并在切换会话时清空） |
| `groups` | `Array<string \| { tag, label?, tone? }>` | — | 多分组行动块列表（如 `["玩家行动", "NPC行动"]`），配合 `dock: true` 或 `SBK.ui.choices.parseGroups()` 使用；支持通用 `[短标题=完整行动文本]` 行语法 |
| `appendSeparator` | `string` | `"\n"` | `sendMode: "append"` 时多条行动之间的连接符 |
| `collapsible` / `collapsed` | `boolean` | `false` | 折叠开关与初始折叠态 |

### 4.3 顶层 `chrome` 与 `pinnedFields`

- **`chrome`**（基础入口形态）：`{ form?: "dock"|"bar", side?: "left"|"right", icon?: "gear"|"wrench"|"tools"|"sliders"|"map"|"book"|"spark"|"dots", label?: string (≤6字), dockLabel?: string (≤6字), hoverOpen?: bool, settings?: bool }`
- **`pinnedFields`**（功能栏常驻单行精简条）：仅在 `modes.pinned: true` 时生效且必填（1–3 个 `schema.fields` 中的 `key`）；`modes.pinned: false` 时不要填 `pinnedFields`。

---

## 5. 13 大声明式 `components.*` 精确字段契约

配置后 `SBK.boot` 自动挂载到右侧 Dock 导轨并随 `"assets": "auto"` 按需打包，构建器对未知键、常见拼写错误与缺必填项做静态门禁校验。

### 5.0 通用导轨字段 `tab` 与 49 枚合法图标

除 `feedback`/`stage`/`bubble`/`splash` 外，各组件均可写可选 `tab`：
`{ icon?, label?, surface?: "drawer"|"bubble", width?: string|number }`（`wizard`/`phone` 支持 `tab: false` 隐藏入口；`splash.tab` 可设 `true` 或 `{ icon?, label? }`；`wizard`/`splash`/`phone` 的 `tab` 只读 `icon`/`label`）。

**全部 49 枚内置图标名（`ui-icon.js`）**：
`gear` `wrench` `tools` `sliders` `map` `book` `spark` `dots` `heart` `user` `users` `bag` `music` `mute` `eye` `eye-off` `clock` `list` `choice` `search` `back` `close` `check` `alert` `star` `chat` `image` `dice` `download` `refresh` `send` `up` `down` `next` `phone` `cart` `wallet` `news` `play` `pause` `prev` `skip` `shuffle` `repeat` `plus` `minus` `signal` `wifi` `battery`

### 5.1 `components.splash`（独立开屏动画）

- **作用**：脱离向导独立运行的氛围开屏层（`autoOpen` 默认 `true`，可配合 `onceKey` 做到首访展示，`tab` 可配置右侧导轨重播按钮；支持 `Esc` 与 CTA 按钮关闭，绝不遮死黑屏）。
- **顶层键**：`eyebrow`, `title`, `subtitle`, `lines?: string[]`, `prompt`, `effect?: "none"|"dust"|"helix"|"stars"|"rings"`（默认 `"dust"`）, `ctaLabel`, `skipLabel`, `duration?: number`（`0` 表示等待手点 CTA/Esc；`600..15000` 毫秒为倒计时自动关闭）, `onceKey`, `dismissOnBackdrop?: bool`, `autoOpen?: bool`, `tab?: bool | { icon?, label? }`。

### 5.2 `components.wizard`（多步向导 & Flow-Sheet 单页车卡向导）

- **默认导轨**：`icon:"spark"`, `label:"开局"`。完成时存档 `SBK.store` + `flush()`，拼结构化草稿填入 `sdk.input.set` + 弹确认表（不代发）。
- **双模式顶层键**：`title`, `subtitle`, `storeKey`（默认 `"_sbkWizard"`）, `layout?: "steps"|"sheet"`（只配 `fields` 不配 `steps` 时自动切 `"sheet"`）, `autoOpen?: bool`（默认 `false`）, `randomAll?: bool`, `liveOutput?: bool`（`"sheet"` 模式默认开启底部可编辑实时草稿预览）, `finishLabel`, `resetLabel`, `doneTitle`, `promptHeader`, `promptFooter`, `splash`（支持 §5.1 同款字段，`tab`/`autoOpen` 除外）, `headerFields?: Field[]`（粘性顶栏快捷字段）, `steps?: Step[]`, `fields?: Field[]`（`steps` 与 `fields` 至少非空其一）, `tab`。
- **`steps[]`**：`{ title, fields: Field[] (非空) }`
- **`fields[]` / `headerFields[]`**：
  - `id`（必填）, `label?`, `hint?`, `tip?`（✦ 展开提示）, `section?`（单页 `fields` 模式自动按组标题聚合）, `type?: "text"|"number"|"textarea"|"pills"|"cards"|"toggles"`（默认 `"text"`）, `placeholder?`, `default?`
  - `min?`, `max?`（多选上限或 `number` 上限）, `unit?`（`number` 单位后缀）, `multiple?: bool`（`cards`/`pills` 开启多选；`toggles` 天然多选）
  - `random?: bool`, `namePool?: string[]`, `randomMin?`, `randomMax?`（单字段骰子与全局随机支持）
  - `filterBy?: string`（按父字段当前值过滤 `options[].parent`）, `showWhen?: { field, eq?, neq?, includes? } | { [fieldId]: val | val[] }`（隐藏时自动清理已选值与自定义输入）
  - `options?: Array<string | { id, label?, desc?, tip?, tag?, tone?: "accent"|"love"|"warn"|"danger"|"info"|"ok", parent?: string|string[], bind?: { [k]: val }, input?: "text"|"longtext"|"textarea", inputPlaceholder?, exclusiveGroup? }>`

```json
"wizard": {
  "title": "冒险者建卡", "layout": "sheet", "autoOpen": true,
  "headerFields": [
    { "id": "name", "label": "称呼", "type": "text", "random": true, "namePool": ["林栖", "顾舟"] },
    { "id": "age", "label": "年龄", "type": "number", "min": 18, "max": 60, "randomMin": 18, "randomMax": 32, "unit": "岁", "random": true }
  ],
  "fields": [
    { "id": "camp", "section": "身份起源", "label": "阵营", "type": "pills", "default": "guild", "options": [
      { "id": "guild", "label": "星港工会", "tip": "熟悉航路与暗市", "bind": { "role": "nav" } },
      { "id": "custom", "label": "自定义", "input": "text", "inputPlaceholder": "自拟阵营…" }
    ]},
    { "id": "role", "section": "身份起源", "label": "专职", "type": "pills", "filterBy": "camp", "options": [
      { "id": "nav", "label": "星图领航员", "parent": "guild" },
      { "id": "free", "label": "游方行者", "parent": ["guild", "custom"] }
    ]}
  ]
}
```

### 5.3 `components.roster`（NPC 花名册 + 剧情自动收录 + 随机生成 + 立绘池召唤）

- **默认导轨**：`icon:"users"`, `label:"花名册"`。支持开局预置角色、随机生成、自定义建档、召唤登场、**多皮肤立绘自动分组与按会话持久化切换**（资产命名如 `苏晚_default` / `苏晚_pajamas` / `苏晚_swimsuit` 或显式 `skins[]`，支持 `skinsOf`/`getSkin`/`setSkin` 与 `SBK.ui.roster.indexPortraits()`），以及开启 `autoCapture: true` 后**自动从模型每轮 `<状态>` 收录新登场角色并同步好感与立绘**（卡片均带「换立绘」按钮，且状态栏 `hero` 头像自动联动）。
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

### 5.4 `components.mods`（轻量玩法 / 偏好开关台）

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

### 5.5 `components.gallery`（CG / 叠层相册 + 增强全屏灯箱）

- **默认导轨**：`icon:"image"`, `label:"画廊"`。存在 `locked:true` 时显示收集进度条，多于 1 个 `category` 时显示分类筛选；条目包含多图 `images[]` 时自动呈现三层叠层相册卡片与 `NP` 角标，灯箱内置加载/失败重试、圆点导航与安全保存按钮。
- **顶层键**：`items`（`"{{assetGroup?:cg-pool}}"` 或数组）, `albums`（可选相册数组；与 `items` 至少非空其一）, `tab`。
- **`items[]` / `albums[]`**：`{ id?, name? (或 title), cover?, src? (或 image), images?: Array<string | { src?, image?, name?, title?, caption?, note?, desc? }>, category?, tags?: string[], caption? (或 note/desc), locked?: bool, lockedHint? }`

### 5.6 `components.ledger`（背包 / 关系 / 任务三页签账本）

- **默认导轨**：`icon:"bag"`, `label:"账本"`。
- **顶层键**：`defaultTab`（`"items"|"relations"|"quests"`）, `itemsLabel`, `relationsLabel`, `questsLabel`, `items`, `relations`, `quests`, `tab`。
- **`items[]`**：`{ name (必填), qty?, desc?, usable? (默认 true), actionLabel?, useText? }`（点击「使用」将 `useText` 填入草稿）
- **`relations[]`**：`{ name (必填), value, max? (默认 100), stage?, note? }`
- **`quests[]`**：`{ title (或 name，必填), desc?, status?: "active"|"done"|"fail" }`

### 5.7 `components.codex`（图鉴 / 百科档案）

- **默认导轨**：`icon:"book"`, `label:"图鉴"`。注意词条键名是 **`entries`**（不是 `items`）。
- **顶层键**：`entries`（**必填非空**）, `layout`（`"single"|"double"|"nav"|"swipe"`）, `searchable?: bool`, `searchPlaceholder`, `filterable?: bool`, `detail?: bool`（默认 `true`）, `tab`。
- **`entries[]`**：`{ id?, name (必填), desc?, bio?, detail?, category? (nav 分组用), tags?: string[], image?, meta?: { [k]: v }, locked?: bool, lockedName?, lockedHint? }`

### 5.8 `components.map`（交互地图：图片缩放下钻 / 文字格）

- **默认导轨**：`icon:"map"`, `label:"地图"`。注意标点键名是 **`marks`**（不是 `markers` / `pins`）。
- **顶层键**：`kind`（`"image"|"grid"`，有 `rows` 自动推 `"grid"`）, `title`, `src`（`image` 底图 URL）, `marks`（`image` 标点）, `rows`（`grid` 矩阵：`string[]` 或 `Array<Array<string|{t,name?,color?}>>`）, `here`, `height`, `wheel?: bool`, `showWhere?: bool`, `actionLabel`, `tab`。
- **`marks[]`**（递归多级下钻靠 `map` + 子 `marks`）：`{ name (必填), x (0..100), y (0..100), desc?, icon?, badge?, tone?: "warn"|"love", actionLabel?, map?: subMapUrl, marks?: Mark[] }`

### 5.9 `components.inject`（发送时自动前后置注入）

- **默认导轨**：`icon:"chat"`, `label:"注入"`。
- **机制说明**：开关开启且 `auto !== false`（默认）时，监听点击发送按钮或按 `Enter`，**在发送瞬间自动按 `position` + `separator` 将文本拼入草稿一起发出**（去重、IME 安全、存入 `SBK.store`）；设为 `auto: false` 时仅靠脚本调 `inject.apply()`。
- **顶层键**：`enabled?: bool`, `text`, `position?: "prefix"|"suffix"`（默认 `"suffix"`）, `separator`（默认 `"\n"`）, `maxLength`（默认 `500`）, `auto?: bool`（默认 `true`）, `label`, `note`, `placeholder`, `presets?: Array<{ label?, text (必填) }>`, `tab`。

### 5.10 `components.phone`（现代手机套件 · 子 APP 按需裁剪）

- **默认导轨**：`icon:"phone"`, `label:"手机"`（自动聚合消息未读数、购物车件数与资讯未读数同步导轨角标；`tab: false` 可隐藏导轨）。
- **子 APP 按需打包**：`"assets": "auto"` 会扫描 `apps` 中实际启用的子应用并逐个装配（只配 `chat` 时不打包 `music`/`shop`/`news`/`gallery`；启用 `shop` 或 `wallet` 任一即打包 `ui-phone-shop.js`）。
- **顶层键**：`storeKey`（默认 `"_sbkPhone"`）, `time`（`HH:MM` 或 ISO 时间串 `YYYY-MM-DDTHH:MM` 自动派生时钟与星期）, `date`, `weather`, `wallpaper`, `currency`（默认 `"¥"`）, `decimals?: 0..4`, `appOrder?: string[]`, `messagePrefix`（默认 `"【手机】给{name}：{text}"`）, `tab?: false | { icon?, label? }`, `apps`（**必填非空对象**）。
- **`apps.*` 子应用（均支持 `title?`, `icon?`）**：
  - `chat`：`{ contacts?: [{ id?, name (或 id 必填), avatar?, role?, relation?, bio?, tags?: string[], unread?: bool|number }], messages?: [{ contact, side?, text?, time? }] }`（发送仅写 `sdk.input.set` 草稿并收起手机，绝不代发）
  - `music`：`{ tracks?: [{ title (必填), artist?, duration?, cover?, audio? (或 src) }] }`（黑胶动画 + 随机/单曲循环互斥 + 音频失败容错）
  - `shop`：`{ currency?, items?: [{ id?, name (必填), desc?, price?, category?, icon? }] }`（分类筛选 + 购物车件数角标 + 结算扣余额写订单）
  - `wallet`：`{ currency?, balance?, orders?: [{ time?, total?, title?, items? }] }`
  - `news`：`{ items?: [{ id?, title (必填), category?, source?, date?, body?, comments?: [{ name?, text? }] }] }`
  - `gallery`：`{ albums?: Album[], items?: Item[] }`（复用 §5.5 叠层相册与灯箱字段，内建「设为壁纸」回调 `setWallpaper`）

### 5.11 `components.feedback` / `stage` / `bubble`（按需打包布尔开关）

仅需设为 `true`，通知 `"assets": "auto"` 打包 `ui-feedback.js`（`SBK.ui.toast` / `SBK.ui.sheet`）、`ui-stage.js`、`ui-bubble.js` 供自研规则调用。

---

## 6. 宿主弹窗换肤挂载与运行时扩展 API

- **宿主弹窗换肤（`hostStyles`）**：调用 `mmd_host_style(action="scaffold", slug=..., preset="core"|"all")` 生成 `src/styles/host.css` 并自动挂入 `sbk.config.json` 的 `hostStyles`，构建自动校验并产出独立 `sbk-host-css` 规则（21 开放根与平铺 CSS 约束见 [platform-ui.md](platform-ui.md) §3.5）。
- **常用运行时扩展 API**（供自定义规则在 SBK 基座上扩展）：
  - `SBK.parse(text)` — 复用 3.0 状态块解析器；
  - `SBK.store.save / merge / load / clear / flush` — 版本化存档读写；
  - `SBK.chrome.favorite / share / comments / back` — 安全包装的宿主顶栏动作（瘦预览静默降级）；
  - `SBK.dom.inBubble(bubbleRoot, sel)` — 在 `message:mount` 气泡回调内安全查询节点；
  - `SBK.ui.hud.type(name, fn)` / `SBK.ui.toast(msg)` / `SBK.ui.sheet(opts)` / `SBK.ui.dock.setBadge(sel, val)` — 扩展自定义状态控件、轻提示、确认表与导轨角标。
