# 自研界面与高级演出配方（脱离 SBK 模板时使用）

做界面前先定层级：**能用 SBK 3.0 声明式解决的直接查 [sbk.md](sbk.md) 写 `sbk.config.json`，不重复造轮子**；仅当需要高度定制视觉壳、全屏 AVG、独立小游戏、音频或 3D 时才切自研规则。

---

## 0. 三层选型边界

| 层级 | 适用场景 | 做法 |
| --- | --- | --- |
| **第 1 层：SBK 3.0 声明式**（首选） | 状态卡、选项栏、主题包、11 类常见侧栏组件与 `[data-host]` 换肤 | 配 `src/sbk.config.json`，保持 `"assets": "auto"` |
| **第 2 层：SBK 原语扩展** | 在 SBK 基座上补专属控件、定制计算逻辑或挂自定义舞台面板 | 保留 SBK 基座，在 `src/rules/<name>.js` 调用 `SBK.ui.hud.type`、`SBK.ui.toast`/`sheet`、`SBK.ui.dock.setBadge`、`SBK.chrome.*`、`SBK.store.*` 或 `sdk.stage` |
| **第 3 层：完全自研** | 全屏 AVG 演出壳、深度定制状态卡/工作台、小游戏、音频播放器、3D / MUV 展示 | 设 `"assets": false`，按本文编写独立规则 |

---

## 1. 自研起手架构

- **完全独立**可用 `mmd_init(..., sbk=false)` 或 `mmd_project(action="set_sbk", slug="...", assets=false)`。直接使用平台 SDK 和自定义场景规则，不调用下文的 `SBK.*` API。若自管文本状态块，可另设 `statusRenderer: "custom"` 和对应的 `protocolTag`。

- **可选最小 SBK 底座**：从 SBK 过渡到自研时，推荐保留 `assets: ["core.js", "core-store.js", "protocol.js", "theme.js"]`（复用事件桥、版本化存档、XML `<状态>` 解析器与深浅色主题联动），将 `statusRenderer` 切为 `"custom"`、`modes.status` / `modes.chrome` 设为 `false`，再将视觉壳替换为自研规则；若该卡完全不使用 `<状态>` 文本协议块（例如纯图形/全屏交互状态），显式设置 `"protocolTag": null`（需同时保证 `modes.status=false` 且 `modes.pinned=false`）即可直接跳过协议块未消费告警。
- **规则拆分**：`statusbar` 当接线板（仅放 `{{hud}}`）；`卡名-style` 只放 CSS，`卡名-kit` 只放 JS，每块可见 UI 独立成条；大规则外置到 `src/rules/` 并用 `"@file:rules/<name>.js"` 引用；跨规则共享状态统一挂 `window.__CARD__` 总线。
- **自研 DOM 纪律**（通用脚本约束见 [platform.md](platform.md) §2，净化与白名单见 [platform-ui.md](platform-ui.md) §2）：
  - 节点会被平台重渲染，不要长期缓存 DOM 元素引用，用时再查；
  - 读正文优先用事件载荷 `payload.content`，兜底读 DOM 必须过 `isReplyText`（[platform.md](platform.md) §3.3）；
  - 全屏层默认 `display:none`，靠打开类显示，绝不默认可见再靠 JS 藏；
  - 静态 SVG 图标或装饰节点优先用 `document.createElementNS('http://www.w3.org/2000/svg', ...)` 或 `SBK.dom.h('svg', ...)` 构造，避免 `.innerHTML =` 触发 `validate.py` 的告警；确需使用静态 SVG 表时，在规则内写 `// mmd-allow: innerHTML static-literal`。该白名单仅当本规则所有 `.innerHTML =` 右侧都是已声明常量表的成员访问（允许 `||` 兜底）时生效，拼接或外部输入仍会告警；
  - 交互事件统一走事件委托。

---

## 2. 自研状态面板与选项栏

- **自研状态面板**：切 `statusRenderer: "custom"` + `modes.status: false`，写外壳规则捕获 `<状态>` / `[状态]`，在 `message:done` / `message:mount` 重建面板（可直接调用 `SBK.parse(text)` 复用 3.0 解析器）。
- **自研选项栏**：
  - 点击默认走 `sdk.input.set(text)` 填草稿让玩家确认发送，绝不未经确认替玩家调用 `sdk.message.send`；
  - 按钮挂 HTML 壳，点击 `stopPropagation()` 防止误触气泡编辑；加 `pending` 哨兵防连点；滚动区底部预留约 150px 避免被输入区遮挡。

---

## 3. 全屏层（AVG / 沉浸壳）

只保留一个 `position:fixed; inset:0`（`z-index` 3500–7999）的全屏容器，开屏 / 须知 / 捏人 / 正文 / 状态页都在层内用 class 切屏，层外只留一个收起/展开开关：

1. 每条规则注入源块：`<div class="card-view card-src" id="src-card-screen">…</div>`。
2. 启动脚本将 `src-*` 搬入全屏层（去 `src-` 前缀）并删原位副本；默认 `display:none`，手动关闭后不再自动弹出。
3. 只用 `div` / `span` 等白名单稳定标签（避免 `section`/`aside`/`header` 被脱壳丢 class）；外层容器优先用 `overflow: clip`（替代 `overflow: hidden`，防子元素 `scrollIntoView` 把覆盖层横向推偏），内部滚动区补 `min-height:0`，切屏或打开时重置 `scrollLeft = 0; scrollTop = 0`。
4. 自绘顶栏可用 `SBK.chrome.favorite/share/comments/back`（或 `sdk.chrome.*` + `.catch()`）接回宿主功能。
5. `conversation:switch` 时清理当前会话计数；存档按对话指纹区分。
6. **防空遮罩黑屏**：全屏层位于 `z-index` 3500–7999（会盖住 `z-index: 40` 的 `?sdkDebug=1` 面板）。打开全屏层前必须校验目标屏模块、依赖数据与实际渲染子节点均已就绪；任一缺失或渲染抛错时立即 `close()` 退回原界面，绝不能先亮起不透明遮罩再空转。

---

## 4. 长期面板（自定义图鉴、地图、时间轴）

自定义长期面板必须挂舞台，不要挂气泡（气泡滚出即销毁）：

```js
sdk.stage.open('content')
var el = sdk.stage.el()
```

- 判舞台开关只用 `sdk.stage.visible()`（关闭时 `stage.el()` 仍返回 `DIV`）；
- 阶段突破等离散节点再写 `sdk.save`，不要每轮写入。

---

## 5. 音频与开屏动画

- **音频**：沙盒 CSP `default-src 'self'` 无独立 `media-src`，外部音频可能被拦。先在最简卡验证 `new Audio('{{asset:BGM}}').play()`；播放必须由玩家手势触发并 `.catch()` 给静音提示；按状态阶段切歌，不轮询 DOM；大文件优先不做。
- **开屏动画**：全屏覆盖层 + CSS 动画，用 `localStorage`（`try/catch`）记只播一次；默认隐藏，时长 ≤3 秒且必须带跳过按钮；播放期间锁滚动。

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

- **拒绝“框套框”与单列巨型线框堆叠**：多选能力、世界 Mod、开局情景等超过 4 项的选择区，使用紧凑 2 列栅格（窄屏自适应 1 列）或分段芯片，控制单卡高度与内边距；用细微底色层次（`var(--sbk-lift)`）区分区块，不套三层 `1px solid` 边框。
- **严禁浮标遮挡表单或抽屉**：常驻浮标/竖排书签（如「重开捏人」）在抽屉、面板或全屏层打开时必须隐藏或避让，绝不盖在输入框、下拉框或提交按钮上；轻提示统一走 `SBK.ui.toast`（底部悬浮、非阻塞、最多同屏 2 条），不遮挡顶部标题栏与关闭按钮。
- **关闭态浮层绝不拦截点击**：收起的抽屉、遮罩与动画层必须同时写 `pointer-events: none; visibility: hidden`，禁只把 `opacity` 归零导致过渡期吃掉点击。
- **信息分层与克制**：每屏突出当前最关键操作，长说明文案折叠或收进副标题，避免一整屏密密麻麻表格或空洞大模型卡片。

---

## 8. 新增一屏自定义 UI 端到端清单（Recipe）

在全屏层或功能栏新增一屏独立界面（如手机页 / 图鉴屏 / 设定面板）时，按以下 7 步一次接通，避免漏改任意一环：

1. **挂载占位（可选 `statusbar` token）**：若该屏入口/宿主容器由 `statusbar` 引出，在 `src/sbk.config.json` 的 `statusbar` 写入唯一标记（如 `{{hud}}{{mycard-phone}}`，注意整串 ≤200 字符）；若直接挂入已有全屏壳或 `sdk.stage`，可跳过此步。
2. **注册规则（`sceneRules`）**：用 `mmd_project(action="put_rule", external=true)` 写入匹配规则（对应上步 token 或占位标记）与界面 HTML/CSS/JS，留意返回中的 `remaining` 远离 18,000 上限。
3. **视图与注入（可选 `content.schema.json`）**：若该屏数据来自内容库，在 `src/content.schema.json` 的 `views` 声明视图文件（`src/views/<screen>.mjs`），并在 `inject` 绑定 `{ "rule": "<规则名>", "view": "<视图名>" }`；尚未建组的立绘池用 `helpers.assetGroup(key, { optional: true })`（或 `helpers.assetGroupOptional(key)`）。
4. **全屏层与关闭态约束**：新屏默认写 `display: none` 或 `opacity: 0; pointer-events: none; visibility: hidden`，仅在挂上打开类（如 `.ed-layer--phone`）时显式设为 `pointer-events: auto; visibility: visible; opacity: 1`，打开时重置内层滚动容器 `scrollTop = 0`。
5. **导轨入口与多屏互斥**：在导轨或顶栏按钮触发统一切屏函数，打开新屏前关闭其余打开层/抽屉（保持同一时刻至多一屏激活，不被常驻浮标遮挡）。
6. **构建与一致性门禁**：运行 `mmd_build(slug)` 与 `mmd_check(slug, build=true)`，确认 `ok: true`、无 `statusbar-token-unmatched` / `content-view-unused` / `content-inject-duplicate` 告警，并检查 `ruleSizes.nearLimit` 无单条逼近 18,000（若全卡不使用文本状态协议，在 `sbk.config.json` 设 `"protocolTag": null`）。
7. **真浏览器交互验证**：在 `src/tests/ui.json` 补一条打开/交互/关闭链路（点击入口 → `waitForVisible` 打开态根类 → `waitForStable` 等动画收尾 → 断言内容与关闭态 `waitForGone`），运行 `mmd_ui_test(slug)` 确认 0 error 且查看 `.mmd/test/latest/` 截图。
