# 平台 DOM、净化、CSS、宿主换肤与 CSP

MMD 沙盒模式（`chatVersion: 1`）的**渲染层、净化白名单、样式变量、21 `[data-host]` 换肤与 CSP** 事实源：

| 章节 | 主题 |
| --- | --- |
| §1 | DOM 契约（`[data-chat]` / `[data-slot]` 树） |
| §2 | 净化、worker 62 标签白名单与协议标记剥壳机理（§2.1） |
| §3 | 29 个 `--chat-*` 变量、三项重置、`z-index`、功能栏与 21 `[data-host]` 宿主换肤（§3.5） |
| §4 | 部署侧 CSP 策略与外链边界 |

---

## 1. DOM 契约

平台自己的 class 名会变，承诺不改名的只有 `data-chat` / `data-slot`。自己画的 HTML 用自己起的 class，加前缀。

```text
[data-chat="root"]                     整页（data-theme / data-composer）
  ├─ [data-chat="header"]              顶栏
  │    ├─ header-back / header-title / header-actions
  │    └─ [data-slot="header-extra"]
  ├─ [data-slot="statusbar"]           功能栏；statusbar 为空则整块不存在
  ├─ [data-chat="messages"] → [data-chat="list"]
  │    └─ [data-chat="message-frame"] → [data-chat="message"]（article）
  │         ├─ message-avatar / message-name / message-time
  │         ├─ [data-chat="message-body"]
  │         ├─ [data-slot="message-extra"]
  │         └─ [data-chat="message-actions"]
  ├─ [data-slot="left"] / [data-slot="right"]
  ├─ [data-chat="author-stage"]
  └─ [data-chat="composer"] → [data-slot="toolbar"] / [data-chat="input"] / [data-chat="send"]
```

- `statusbar` 是 `root` 的直接子节点；`root` 不是 `body` 的直接子节点，别写 `body > root`。
- 可安全挂浮层的是 `[data-slot="left"]` / `"right"`：`root` 直接子节点，祖先链没有 `opacity`/`transform`/`overflow` 陷阱。
- `message` 上有 `data-from`（`user`/`ai`）、`data-state`、`data-msg-id`（服务端认得才有；开场白为 `-1`）。
- 只改 AI 气泡：`[data-chat="message"][data-from="ai"] [data-chat="message-body"]`。

---

## 2. 净化与白名单

消息和功能栏的 HTML 会过两道闸：worker 侧标签白名单（正则剥壳）+ DOMPurify，取交集。

**worker 白名单 62 项**：`p b a div span h1-h6 ul li ol strong em br img pre font i button table th tr td input textarea label select option video script user summary details code blockquote hr del thead tbody s svg g path circle ellipse rect line polyline polygon text tspan defs use linearGradient radialGradient stop clipPath title + style`。

- 会被删：`iframe` `link` `meta` `base` `form` `object` `embed`。
- 非白名单标签只删标签，文字保留。
- **中文尖括号标签会被整个剥掉**：剥壳正则含 `\u4e00-\u9fa5`。**但剥壳跑在场景规则之后**，所以规则能先把 `<状态>…</状态>` 替换成外壳 HTML、完整保留内层 `[键=值]` 字段；且 `message:done` 的 `payload.content` 保留原始文本。SBK 3.0 已原生同时支持 `<状态>…</状态>` + `[键=值]`（推荐，LLM 极少漏闭标签）与 `[状态]…[/状态]` + `键: 值`，即使退化到裸文本读取也能兜底提取 `[键=值]` 行。
- HTML 元素上任意 `on*` 保留（click/hover/input/change/focus 都能用）；**SVG 内 `on*` 被删**，交互必须套 HTML 壳。
- **作者自写 `data-*` 全删**；`aria-*` 与 `role` 属性被删（平台限制）；`id` 撞 `document` 属性名即删，加前缀。
- `SAFE_FOR_XML` 默认开：属性值命中 `(--!?|])>` 或闭合串会让整条属性消失 → 比较运算符两侧留空格，逻辑别写进属性。
- **反引号里的 HTML 会原样成文本**：要真渲染的 HTML 绝不能被反引号包住；想展示源码才用反引号。
- 4 空格缩进在沙盒不会变代码块（平台在 markdown 前删行首空格）；官方校验仍会 WARN，交付顶格写。

### 2.1 协议标记：信封与字段

模型吐的结构符号分两个角色：

| 角色 | 位置 | 推荐形态（SBK 3.0 & 自研通用） | 兼容形态 | 剥壳后 |
| --- | --- | --- | --- | --- |
| 信封 | 整块首尾 | **`<状态>…</状态>`**（XML，模型极少漏闭标签） | `[状态]…[/状态]` | 规则先消费替换为外壳，玩家不看见标记 |
| 字段 | 块内一行 | **`[键=值]`**（支持 `[键=数值\|详述]`、`[规则=]` 空值、多条 `[选项=标题\|说明]`） | `键: 值` | 方括号原样存活，规则未命中时脚本仍可兜底解析 |
| 行内强调 | 正文 | `【…】` | — | 原样保留给人读 |

- 剥壳顺序是「场景规则 → worker 标签剥壳 → DOMPurify」。用 `<状态>…</状态>` 包裹 `[键=值]` 兼顾**模型生成稳定性**（XML 闭标签最稳）与**字段韧性**（方括号不被剥壳）。
- SBK 3.0 的 `mmd-snap` 规则默认用 `/[<\[【]\s*状态\s*[>\]】]([\s\S]*?)[<\[【]\s*[\/／]\s*状态\s*[>\]】]/g`，同时兼容 `<状态>` 与 `[状态]`；`protocol.js` 原生解析 `[键=值]` 与 `键: 值`，并完整保留中文标点与 1200 字长描写。
- 字段规则：一行一条，键 1–40 字，值里尽量不出现 `]`；同一块内保持统一写法，不混用 `[键=值]` 与 `键: 值`。
- 不用 `{{…}}`（平台变量替换）、`<<…>>`（会被拆成两个标签）、反引号（内容原样成文本）。`【】` 只给人读，不进协议。

---

## 3. CSS

所有规则的 `<style>` 合成一张全页样式表，后写盖先写。样式全页作用域、无隔离，多条规则互相覆盖是预期行为。

### 3.1 `--chat-*` 变量（29 个）

定义在 `[data-theme=dark]` 与 `[data-theme=light]` 上。没有 `:root` 定义，主题由 `root` 的 `data-theme` 驱动。

- **气泡/整页组（10）**：`--chat-bg` · `--chat-surface` · `--chat-text` · `--chat-text-muted` · `--chat-border` · `--chat-accent` · `--chat-bubble-user-bg` · `--chat-bubble-ai-bg` · `--chat-bubble-text` · `--chat-share-pick-bg`。
- **底栏与弹窗组（18）**：`--chat-composer-bg` · `--chat-composer-text` · `--chat-shortcut-bg` · `--chat-shortcut-text` · `--chat-input-bg` · `--chat-input-text` · `--chat-input-placeholder` · `--chat-input-border` · `--chat-modal-bg` · `--chat-modal-surface` · `--chat-modal-text` · `--chat-modal-muted` · `--chat-modal-accent` · `--chat-modal-input-bg` · `--chat-modal-input-text` · `--chat-modal-cancel-bg` · `--chat-modal-btn-bg` · `--chat-modal-btn-border`。
- **别名（1）**：`--chat-more-item-bg = var(--chat-modal-surface)`。
- 另有 4 个传导别名：`--chat-bubble-user-bg` / `--chat-bubble-ai-bg` → `var(--chat-bg)`，`--chat-bubble-text` → `var(--chat-text)`；改基色会自动传导。
- 覆盖写 `[data-chat="root"][data-theme="dark|light"]`（特异度 `0,2,0`，无需 `!important`）；只写 `[data-chat="root"]` 也能赢默认（靠文档顺序），但切主题时不跟着换。
- **唯一需要 `!important` 的地方：换页面背景**（`root` 上有内联 `background-image`）。
- `--rpx`：750 设计稿宽，`calc(100vw / 750)`；`≥961px` 固定 `calc(375px / 750)`。平台尺寸均以此为单位。
- `--chat-viewport-height` 是 JS 写在 `root` 上的内联值（`clientHeight - 键盘 inset`），不要用 CSS 覆盖。

### 3.2 必须重置的三项

`message-body` 默认 `opacity:.9`、`white-space:pre-line`；`statusbar` 默认 `flex-shrink:1`。

```css
.mycard-root { opacity: 1; white-space: normal; }
[data-slot="statusbar"] { flex-shrink: 0; }
```

`opacity` 重置只救颜色，救不了层叠上下文（父节点已创建）；需精确控层级时改换挂载点。

### 3.3 `z-index`

平台真实占用：snackbar `10090` · alert/toast `9000` · 长按菜单 `8200` · 输入区 snack `8100` · 分享 loading `8000` · 舞台 full `3000` · 舞台 content `2000` · SDK 调试面板 `40`。

**作者安全带 `3500–7999`**（下界压过舞台，上界不越过平台临时浮层）。常驻装饰用 `1–999`。`header`/`composer`/`statusbar` 是 `z-index:auto`、`position:static`，用 `1000–1999` 会盖住顶栏和输入框。

### 3.4 功能栏

`statusbar` 平台没给任何样式，背景与高度全需自写；留空则节点不存在。

- 必须补 `flex-shrink:0`，否则内容一多会被压扁；它是 `root` 的 flex item，天然不随消息滚动，无需写粘顶。
- **功能栏是静态的**：仅装载时渲染一次，不重跑正则刷新；动态状态只能靠 JS 在 `message:mount` / `message:done` 中修改已有节点的文字、class 或内联 style。
- JS 动态插入的功能栏节点在创卡页预览重绘时留不住；固定结构写进规则，长期面板放 `sdk.stage`。

### 3.5 宿主弹窗换肤（21 个 `[data-host]` 根与 `mmd_host_style`）

角色 CSS 不能跨源选中父页面裸类（如 `.sandbox-host`、`.model-setting-scope`）。父页面提供两条公开换肤通路：

1. **18 个底栏与弹窗 `--chat-*` 变量**（§3.1）：负责基础统一配色。
2. **受控 `[data-host="…"]` 静态 CSS 通道**（规则 `<style>` 由平台抽取过滤后注入宿主）：共开放 **21 个根**——`conversations`、`conv-delete`、`conv-rename`、`conv-limit`、`models`、`model-setting`、`persona`、`persona-confirm`、`extra`、`style`、`instructions`、`reset`、`background`、`assistant-intro`、`message-edit`、`message-delete`、`message-backtrack`、`share-role`、`share-records`、`summary`、`summary-confirm`。
   - 明确**未开放**：`recharge`、`sdk-prompt`、`sandbox-lost`、`boot-loading`、登录页。
   - **过滤硬边界**：每条选择器必须直接从精确的开放 `[data-host="…"]` 开始，写**平铺 CSS**；**原生嵌套、含 `url(` 的声明以及 `:has()` 会被丢弃**。不能改平台文案、图标、价格、权限或覆盖宿主 `transform` 动画。
   - **实机内联 CSS 变量机制（关键）**：UniApp 宿主会在常规 `[data-host]` 根元素上写入 16 个内联 `--*` 变量（`--background-color`、`--bg-primary`、`--bg-secondary`、`--bg-elevated`、`--bg-card`、`--card-bg`、`--card-border`、`--bg-input`、`--input-bg`、`--text-color`、`--text-primary`、`--text-secondary`、`--text-muted`、`--border-color`、`--btn-primary-bg`、`--btn-primary-text`），并在 `[data-host="persona"]` 上独立写入 15 个 `--lo*` 驼峰变量（`--loBackground-color`、`--loCardBg`、`--loInputBg`、`--loTextColor`、`--loSubTextColor`、`--loHintColor`、`--loBorderColor`、`--loDividerColor`、`--loPrimaryColor`、`--loPrimaryText`、`--loBtnBg`、`--loBtnText`、`--loTagBg`、`--loTagText`、`--loShadow`）。**覆盖内联自定义属性必须加 `!important`**，否则会被元素内联 `style` 压过。
   - **`.theme-dark` 与树外外框边界**：实机 `model-setting`（`.model-setting-scope.theme-dark`）与 `summary`（`.summary-sheet.theme-dark`）硬编码了 `.theme-dark`，浅色主题卡除了覆盖上述 `--*` 变量，还应对根元素 `background-color` / `color` 加 `!important`（注意**不要**写 `[data-host="summary"].theme-dark`，根后紧接无空格类选择器会被宿主过滤器判为越界）。此外 `.u-popup` / `.u-mask` / `.u-popup__content` 位于 `[data-host]` 外层，无法通过 `[data-host]` 通道修改。
   - `summary` 根直接挂在 `.summary-sheet` 上（写 `[data-host="summary"]`，不要写 `[data-host="summary"] .summary-sheet`），正文编辑与锚点层在其内部；`summary-confirm` 与 `persona-confirm` 属独立树。
3. **插件工作流（`mmd_host_style`）**：
   - `mmd_host_style(action="catalog")` 查全部 21 开放根分组；
   - `mmd_host_style(action="scaffold", slug=..., preset="core"|"all")` 生成 `src/styles/host.css`（已内置 16 个 `--*` 与 15 个 `--lo*` `!important` 覆盖，自动推导明暗/次级色）并自动挂入 `sbk.config.json` 的 `hostStyles`；
   - `mmd_host_style(action="set" | "validate", slug=...)` 读写与门禁校验，构建期自动生成独立 `sbk-host-css` 规则，预览页可直接调用 `window.__sbxHostPreview.open('<根名>')` 验收。

---

## 4. CSP

部署侧 CSP 目标值（以实际响应头为准）：

```text
default-src 'self';
script-src 'self' 'unsafe-inline' 'unsafe-eval' https:;
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https:;
connect-src 'self';
worker-src 'self';
```

- 内联 script / `eval` 可用；内联 style 可用；图片任意 `https` / `data` / `blob`。
- **外部样式表、外部字体、跨源 `fetch`/XHR 封死**。
- 外链 `https` script 为需定向验证的可选通道，须固定版本并自管加载顺序与失败降级。
- 默认自包含：系统字体栈 + 内联 CSS + SVG 装饰。
