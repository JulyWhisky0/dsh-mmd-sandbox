# 自研界面与高级演出配方（脱离 SBK 模板时使用）

做界面前先定层级：**能用 SBK 3.0 声明式解决的直接查 [sbk.md](sbk.md) 写 `sbk.config.json`，绝不重复造轮子**；只有需要高度定制视觉壳、全屏 AVG、独立小游戏、音频或 3D 时才切自研规则。

---

## 0. 三层选型边界

| 层级 | 适用场景 | 做法 |
| --- | --- | --- |
| **第 1 层：SBK 3.0 声明式**（首选） | 6 套皮肤、6 套 WCAG 主题包、22 种状态控件（含 `hero`/`gauge`/`quote`/内嵌 `[选项]`/多角色页签）、11 个声明式 `components.*`（`wizard`/`roster`/`mods`/`gallery`/`ledger`/`codex`/`map`/`inject` 等）、21 个 `[data-host]` 宿主换肤 | 直接查 [sbk.md](sbk.md) §4–§5 写 `src/sbk.config.json`，保持 `"assets": "auto"`，零手写脚手架 |
| **第 2 层：SBK 原语扩展** | 在 SBK 基座上补充专属控件、定制计算逻辑或挂自定义舞台面板 | 保留 SBK 基座，在 `src/rules/<name>.js` 调用 `SBK.ui.hud.type`、`SBK.ui.toast`、`SBK.ui.sheet`、`SBK.ui.dock.setBadge`、`SBK.chrome.*`、`SBK.store.*` 或 `sdk.stage` |
| **第 3 层：完全自研** | 全屏 AVG 演出壳、深度定制状态卡/工作台、小游戏、音频播放器、3D / MUV 展示 | 设 `statusRenderer: "custom"` + `modes.status: false`（不需要侧边导轨时同步关 `modes.chrome`），按本文 §1–§8 编写独立规则 |

---

## 1. 自研起手架构

- **statusbar 当接线板**：只放 `{{hud}}`（≤200 字），可见 UI 规则的触发串挂进 `statusbar`、`beginning` 或前序规则；纯 `<style>`/`<script>` 规则用正文不会出现的 slash 匹配式（如 `/mycard-kit/`）。
- **单一职责与外置文件**：`卡名-style` 只放 CSS，`卡名-kit` 只放 JS，每块可见 UI 各自成条；超过 2–4 KB 的规则放到 `src/rules/` 并用 `"@file:rules/<name>.js"` 引用。
- **拆条与作用域**：单条 `replaceString` 按 18000 UTF-16 留余量，按完整 IIFE / 完整 CSS 规则边界拆；跨规则共享状态统一挂 `window.__CARD__` 总线，每段脚本带幂等哨兵。
- **从 SBK 过渡到自研的推荐底座**：可保留 `assets: ["core.js", "core-store.js", "protocol.js", "theme.js"]`（复用心跳事件桥、版本化存档、XML `<状态>` 解析器与深浅色主题联动），将 `statusRenderer` 切为 `"custom"`、`modes.status` / `modes.chrome` 设为 `false`，再把视觉壳完全替换为自研规则。
- **DOM 与事件纪律**：
  - 节点会被平台重渲染，不要长期缓存元素引用，用时再查；
  - 顶层只订阅 `sdk.on(...)`，绝不把 `sdk.on` 写进 `message:mount`；所有 DOM 写入都在事件回调里完成；
  - 读正文优先用事件载荷 `payload.content`，兜底读 DOM 必须过 `isReplyText`（`platform.md` §3.3）；
  - 全屏层默认 `display:none`，靠打开类显示，绝不默认可见再靠 JS 藏；
  - 事件走委托，不给 SVG 绑 `on*`，不自写 `data-*` / `aria-*` / `role`。

---

## 2. 自研状态面板与选项栏

- **状态面板**：优先用 SBK `modes.status=true` + `schema`（[sbk.md](sbk.md) §4）。视觉结构无法用 SBK 表达时，切 `statusRenderer: "custom"` + `modes.status: false`，写外壳规则（如 `/[<\[【]\s*状态\s*[>\]】]([\s\S]*?)[<\[【]\s*[\/／]\s*状态\s*[>\]】]/g`），在 `message:done` / `message:mount` 重建面板（可直接调用 `SBK.parse(text)` 复用 3.0 协议解析器）。
- **选项栏**：优先直接开 `modes.choices=true`（[sbk.md](sbk.md) §4.2）或 `<状态>` 内嵌 `[选项=标题|说明]`。自研选项栏须遵守：
  - 点击默认走 `sdk.input.set(text)` 填草稿让玩家自己发送，不未经确认替玩家调用 `sdk.message.send`；
  - 按钮挂 HTML 壳，点击 `stopPropagation()` 防止误触气泡编辑；加 `pending` 哨兵防连点；滚动区底部预留约 150px 避免被输入区遮挡。

---

## 3. 全屏层（AVG / 沉浸壳）

只有一个 `position:fixed; inset:0`（`z-index` 落在 3500–7999）的全屏容器，开屏 / 须知 / 捏人 / 正文 / 状态页都在层内用 class 切屏，层外只留一个收起/展开开关。

1. 每条规则注入源块：`<div class="card-view card-src" id="src-card-screen">…</div>`。
2. 启动脚本把 `src-*` 搬入全屏层（去 `src-` 前缀）并删原位副本；默认 `display:none`，手动关闭后不再自动弹出。
3. 只用 `div` / `span` 等白名单稳定标签（避免 `section`/`aside`/`header` 被脱壳丢 class）；外层容器优先用 `overflow: clip`（替代 `overflow: hidden`，防止子元素 `scrollIntoView` 把整个覆盖层横向推偏），内部滚动区补 `min-height:0`，切屏或打开时重置 `scrollLeft = 0; scrollTop = 0`。
4. 若全屏层自绘顶栏，可用 `SBK.chrome.favorite/share/comments/back`（或直接 `sdk.chrome.*` + `catch`）接回宿主功能。
5. 切会话（`conversation:switch`）清当前会话计数；存档按对话指纹区分。

---

## 4. 长期面板（自定义图鉴、地图、时间轴）

- 常规图鉴、交互地图与草稿注入**直接用 SBK `components.codex` / `map` / `inject`**（[sbk.md](sbk.md) §5.6–§5.8）。
- 自定义长期面板必须挂舞台，不要挂气泡（气泡滚出即销毁）：
  ```js
  sdk.stage.open('content')
  var el = sdk.stage.el()
  ```
- 判舞台开关只用 `sdk.stage.visible()`（关闭时 `stage.el()` 仍返回 `DIV`）；阶段突破等离散节点再写 `sdk.save`，不要每轮写。

---

## 5. 音频与开屏动画

- **音频**：沙盒 CSP `default-src 'self'` 无独立 `media-src`，外部音频可能被拦。先在最简卡验证 `new Audio('{{asset:BGM}}').play()`；播放必须由玩家手势触发并 `.catch()` 给出静音提示；按 `[状态]` 阶段切歌，不轮询 DOM；大文件优先不做。
- **开屏动画**：全屏覆盖层 + CSS 动画，用 `localStorage`（`try/catch`）记只播一次；默认隐藏，时长 ≤3 秒且必须提供跳过按钮；播放期间锁滚动。

---

## 6. 3D / MUV

按目标部署先验证可用通道：

| 通道 | 沙盒表现 |
| --- | --- |
| `fetch` / `XHR` | 受 `connect-src 'self'` 封死，不能拉外部模型 |
| `<script src="https://...">` | 可用；模型 base64 可包成 `.js`（`window.__M = "..."`）加载后 `loader.parse` |
| `<img>` | 可用，做贴图或降级静态图 |
| 内联 base64 | 可用，受单条 18000 / 规则总数预算限制 |

预算：模型 ≤3 MB（硬顶 8 MB）、面数 ≤3 万、骨骼 ≤80、纹理 ≤2048；提供加载进度提示，一次只加载一个模型，失败平滑退回静态图。

---

## 7. 前端视觉与交互反模式（强制避坑）

- **拒绝“框套框”与单列巨型线框堆叠**：多选能力、世界 Mod、开局情景等超过 4 项的选择区，使用紧凑 2 列栅格（窄屏自适应 1 列）或清晰分段芯片，控制单卡高度与内边距；优先用细微底色层次（`var(--sbk-lift)`）区分区块，不要套三层 `1px solid` 粗边框。
- **严禁浮标遮挡表单或抽屉**：常驻浮标/竖排书签（如「重开捏人」）在任何抽屉、面板或全屏层打开时必须隐藏或避让，**绝不能盖在输入框、下拉框或提交按钮上**；轻提示统一走 `SBK.ui.toast`（底部悬浮、非阻塞、最多同时展示 2 条），不要在页面顶部遮挡标题栏与关闭按钮。
- **关闭态浮层绝不拦截点击**：收起的抽屉、遮罩与动画层必须同时写 `pointer-events: none; visibility: hidden`，禁止只把 `opacity` 归零导致过渡期间吃掉玩家点击。
- **信息分层与克制**：每屏只突出当前最关键的操作，说明性长文案折叠或收进副标题，避免做成一整屏密密麻麻的表格或空洞大模型卡片。

---

## 8. 自研组件验收清单

- `statusbar` 与 `beginning` 的触发串都能被对应规则接上，无死规则。
- 每段 `<script>` 带幂等哨兵，`sdk.on` 不在 `mount` 回调内，顶层不碰 DOM。
- 颜色一律 `var(--chat-*)` / `var(--sbk-*)`；浮层 `z-index` 在 3500–7999。
- 选项点击走 `input.set` 不擅自发消息；长期面板挂舞台不挂气泡。
- 单条 ≤18000、规则总数 ≤130；改完跑 `mmd_build` → `mmd_check` → `mmd_preview` → `mmd_ui_test`。
