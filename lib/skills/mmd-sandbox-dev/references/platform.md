# 平台规范

MMD 沙盒模式（`chatVersion: 1`）。本文是插件内的平台事实源，**建议按需只读对应章节**：

| 章节      | 主题                                                                     |
| ------- | ---------------------------------------------------------------------- |
| §1–§2   | 入口（新建卡+新版）、注入与执行、三条硬约束、运行容器与 `?sdkDebug=1`                             |
| §3–§4   | 事件与时序、34 个 SDK 能力（含 `sdk.chrome.*`）、12 合法事件、错误码与限频                     |
| §5      | 存档 / 缓存 / localStorage 分层与平台状态变量现状                                     |
| §6–§7   | DOM 契约、worker 62 白名单、净化边界与协议标记（§7.1）                                   |
| §8      | 29 个 `--chat-*` 变量、三项重置、`z-index` 安全带、功能栏与 21 `[data-host]` 弹窗换肤（§8.5） |
| §9–§10  | 正则机制、输出预算、10 项平台长度契约与 6 键白名单                                           |
| §11–§12 | 交付路线、CSP                                                               |

## 1. 入口：新建卡 + 新版聊天页

| 事实                | 说明                                               |
| ----------------- | ------------------------------------------------ |
| chatVersion 必须为 1 | 漏写或非 1，规则照跑，但 sdk、[data-chat]、[data-slot]、舞台全部失效 |
| 字段只在新建卡导入时读取      | 已存在的卡不能通过再次导入升级到新页                               |
| 创卡页默认不是新版聊天页      | 首次保存前必须把「新版聊天页」单选切到「使用新版」；保存后不可改                 |

## 2. 注入与执行

作者唯一的注入口是正则规则的**替换内容**。HTML、style、script 都从那里装入。

- **抽取时机**：装卡那一刻按规则顺序抽出，与匹配是否命中无关。只放 style/script 的规则可以故意写一个谁都不引用的匹配式。
- **执行次数**：聊天页 / 分享页整张卡只跑一次；创卡页预览会反复重装，**脚本必须幂等**，自带已初始化哨兵。
- **执行方式**：内联脚本经 eval 包进函数并 call(window)，顶层 var/let/const/function/class 会显式回挂 window，所以 onclick="tap()" 找得到。type="module" 会被当经典脚本执行，里面写 import 必报错。
- **多规则作用域**：多条 `<script>` 规则各自独立执行；跨规则共享且会重新赋值的状态、存档簿、计时器和运行标志必须统一挂在 `window.<命名空间>` 下，不要让闭包只捕获某条规则私有的顶层 `var`。
- **错误隔离**：一段脚本报错只废掉它自己，后面的规则照跑；不弹窗，进调试面板。
- **切会话**：脚本不重跑，订阅不清除，舞台会被平台关掉；属于某个会话的计数要自己在 conversation:switch 里清。

### 2.1 三条硬约束

1. **脚本执行早于 DOM**：顶层写 document.getElementById / querySelector 恒为 null。顶层只做「定义函数 + 挂 window + sdk.on 订阅 + 准备数据」，任何 DOM 写入都放进事件回调。
2. **document.currentScript 恒为 null**：内联脚本没有 script 节点。定位靠固定 id / class 约定 + message:mount。
3. **sdk.on 只写在脚本体**，绝不写进 message:mount 回调，否则每挂一条气泡就多订一份。

### 2.2 运行容器

沙盒是部署在 c<卡片ID>.sbx.<站点域> 的独立 Vue 应用，以跨源 iframe 嵌入宿主。作者节点 getRootNode() === document，不是 Shadow DOM。

这里的 iframe 指线上沙盒运行容器。插件工作台的预览是另一条路径：`/mmd/preview/<slug>/` 直接把 `preview-inner.html` 作为顶层文档提供，自动化等 `mmd:ready` 即可，不要把这里的 iframe 套到预览上。工作台预览是 CSP `sandbox` 的 opaque origin，`localStorage` / `sessionStorage` 是内存 shim，刷新即清空。跨设备或重开持久化只能在真实聊天页验证（见 `docs/workbench.md` 与 `docs/security-model.md`）。

- Shadow DOM 在沙盒是纯负债：iframe 已经完成隔离，再套一层只会和平台的 querySelector 收窄、变量继承打架。
- localStorage 可用，且按卡天然隔离（每张卡一个独立源），可放单卡本地偏好；不跨卡、不跨设备。
- 外链 script：按书写顺序加载、同 URL 只加载一次、必须 https；部署是否额外限制域名以目标环境为准。默认自包含，不要只等 ready。

### 2.3 调试

聊天页 URL 加 ?sdkDebug=1，配 sdk.debug.log(...)。面板会收作者日志、脚本报错、外链加载失败、未处理的 Promise 失败。手机上没有控制台，这是唯一观测口。

## 3. 事件与时序

### 3.1 冷启动顺序

message:new → message:mount → message:done → ready

ready 最后到，而且不会为已挂载的消息补发。**首屏不要只靠 ready**：用幂等的 message:mount / message:done 初始化，ready 只作就绪信号或读档重试机会。

### 3.2 载荷形状

message:new / mount / done 三者形状一致：

    { content: string, id: string, role: 'ai' | 'user', serverId: string | null }

- 正文字段名就是 content，不用猜 text / message / body。
- id 是字符串，跨重载不稳定；持久化只能用 serverId。
- serverId === null 表示服务端还不认得这条，**不可 message.edit**。
- SDK 回调只传 1 个实参；ready 的载荷是 undefined。

### 3.3 「消息生成中」占位陷阱

用户一发送，平台立刻挂一条空 AI 气泡，message:mount 马上到。这时 content 是空串，[data-chat="message-body"] 里是平台占位「消息生成中」。

- 跟字用 message:stream 的 msg.content：与气泡显示同步的当前已揭示累计文字，替换显示，不重复追加。
- 收尾用 message:done 的 msg.content。
- mount 只用于挂载和按钮绑定，不把 DOM 占位当正文。
- content 为空时**不要退回去读 DOM**：读到占位就清了等待态，后面的 stream / done 全丢，表现是永远加载中或剧情跳一轮。

判别函数（官方逐字）：

    function isReplyText(s) {
      s = String(s == null ? '' : s).trim()
      if (!s) return false
      if (s.indexOf('消息生成') === 0 || s === '……') return false
      return true
    }

生成中，message-body 带 data-generating="1"，收尾后去掉。用这个属性判占位比匹配文案可靠。

### 3.4 message:mount 里的查询边界

平台全局改写了 Document.prototype.querySelector / querySelectorAll / getElementById 等，配一个模块级游标 gc。在 mount 回调内（gc 非 null）：

- 查平台节点（[data-chat="root"]、statusbar、舞台）可用；
- 查气泡内元素必须在回调内就地抓引用存进闭包；
- 跨 await / setTimeout 后 gc 失效，气泡内元素查不到。

事件处理器（click/input/change/keydown 捕获阶段）会自动收窄，通常是有效的。

## 4. SDK

sdk 顶层键恰好 12 个：cache, chrome, composer, debug, input, message, on, role, save, stage, user, version。sdk 未冻结；建议启动时把要用的方法快照到局部变量。

- **sdk.once 与 sdk.off 都不存在**。脚本必须单例 + 幂等，绝不重复订阅。
- 能力名与事件名拼错都不报错，只是永远不生效。校验器会拿契约核对。
- sdk.version 是值不是函数，恒为 '1'，别拿它做能力探测。

### 4.1 能力全表（34 个）

| 能力               | 参数                   | 返回                              | 同步性   | 瘦预览               |
| ---------------- | -------------------- | ------------------------------- | ----- | ----------------- |
| input.get        | —                    | string                          | sync  | 回空串               |
| input.set        | text                 | void                            | sync  | NOT_SUPPORTED     |
| input.add        | text                 | void                            | sync  | NOT_SUPPORTED     |
| input.insert     | text                 | void                            | sync  | NOT_SUPPORTED     |
| input.clear      | —                    | void                            | sync  | NOT_SUPPORTED     |
| input.focus      | —                    | void                            | sync  | NOT_SUPPORTED     |
| input.blur       | —                    | void                            | sync  | NOT_SUPPORTED     |
| input.getCursor  | —                    | number                          | sync  | 回 0               |
| input.setCursor  | n                    | void                            | sync  | NOT_SUPPORTED     |
| composer.show    | —                    | void                            | sync  | NOT_SUPPORTED     |
| composer.hide    | —                    | void                            | sync  | NOT_SUPPORTED     |
| composer.visible | —                    | boolean                         | sync  | 瘦预览回 true         |
| message.send     | text?                | Promise<void>                   | async | NOT_SUPPORTED     |
| message.edit     | id, text             | Promise<void>                   | async | NOT_SUPPORTED     |
| cache.get        | key                  | unknown                         | sync  | 可用，回 undefined，不抛 |
| cache.set        | key, value           | void                            | sync  | 可用                |
| cache.remove     | key                  | void                            | sync  | 可用                |
| save.get         | key                  | unknown                         | sync  | **同步抛 SdkError**  |
| save.set         | key, value           | Promise<void>                   | async | NOT_SUPPORTED     |
| save.remove      | key                  | Promise<void>                   | async | NOT_SUPPORTED     |
| save.keys        | —                    | string[]                        | sync  | **同步抛 SdkError**  |
| stage.open       | 'content' \| 'full'? | void                            | sync  | 可用                |
| stage.close      | —                    | void                            | sync  | 可用                |
| stage.el         | —                    | HTMLElement                     | sync  | 关闭时也返回 DIV        |
| stage.visible    | —                    | boolean                         | sync  | 可用；判开关只能用它        |
| role.get         | —                    | { name, avatarUrl }             | sync  | 回真实数据             |
| user.get         | —                    | { nickname, avatarUrl }         | sync  | 回真实数据             |
| chrome.favorite  | —                    | Promise<{ collected: boolean }> | async | NOT_SUPPORTED     |
| chrome.share     | —                    | Promise<void>                   | async | NOT_SUPPORTED     |
| chrome.comments  | —                    | Promise<void>                   | async | NOT_SUPPORTED     |
| chrome.back      | —                    | Promise<void>                   | async | NOT_SUPPORTED     |
| on               | event, cb            | void                            | sync  | 可用                |
| debug.log        | ...args              | void                            | sync  | 可用                |
| version          | —                    | string '1'                      | 值     | 可用                |

### 4.2 关键用法

- **input.set / setCursor**：set 走 Vue 响应式，同一 tick 内 DOM 的 textarea.value 还是旧值，setCursor 会被 clamp 到错误位置。要定位光标，等一个 tick（requestAnimationFrame / queueMicrotask）再 setCursor。
- **input.insert**：取不到光标时落到**开头**（位置 0），不是末尾。
- **message.send**：必须在用户点击的当帧调用，不能先 await 再 send；并发调用立刻 BUSY，不排队，不要自动重试。别在 message:done 里无条件再 send，那是自问自答死循环。
- **message.edit**：用 serverId，判空后再调。
- **stage**：content 盖消息区，full 盖整屏；自己调 close() 不触发 stage:close；切会话平台会关。长期面板必须挂舞台，不能挂气泡（气泡滚出屏幕就销毁）。
- **role.get / user.get**：字段封闭，只有 name/avatarUrl 与 nickname/avatarUrl；读不到人设、世界书、开场白。user.get 游客也有占位值，不能判断登录。
- **chrome.favorite / share / comments / back**：调用平台壳层顶栏操作（切换收藏、拉起分享、打开评论区、退出返回），全为异步 Promise 且**必须在瘦预览 / 分享页做好 catch（`NOT_SUPPORTED`）**；隐藏或自绘顶栏时可用它们接回宿主功能。

### 4.3 12 个合法事件

ready · message:new · message:done · message:stream · message:mount · message:unmount · input:change · conversation:switch · theme:change · back · stage:close · dispose

| 想做的事          | 事件                  | 说明                           |
| ------------- | ------------------- | ---------------------------- |
| 首屏渲染 + 气泡按钮绑定 | message:mount       | 会补发；content 可能为空或占位          |
| 读完整回复 / 切剧情   | message:done        | 会补发                          |
| 跟字动画          | message:stream      | content 是当前已揭示累计文字，替换显示      |
| 气泡滚走清定时器      | message:unmount     | 无载荷                          |
| 换会话清计数        | conversation:switch | 无载荷                          |
| 切深浅色          | theme:change        | 无载荷                          |
| 输入变化          | input:change        | 自己 input.get；别在这里再 input.set |
| 页面关闭收尾        | dispose             | 无载荷                          |

### 4.4 错误码与限频

公开错误码：UNAUTHORIZED（非手势发消息）· RATE_LIMITED · INVALID_ARGS（空消息、存档名违规、IME 组合期改草稿、编辑不存在的消息）· HOST_DENIED（存档未就绪、发送通道没接上、切会话作废）· NETWORK · NOT_SUPPORTED（多半是瘦预览）· BUSY。

限频窗口一律 60 秒：save.set 20 次 · message.send 手势 3 次 · message.send 自动 3 次 · message.edit 10 次 · chrome.favorite 10 次。超限抛 RATE_LIMITED，不是静默失败。把 err.code 打进 sdk.debug.log。

## 5. 存档、缓存与状态变量

| 数据                        | 放哪            | 原因                               |
| ------------------------- | ------------- | -------------------------------- |
| 跨设备/跨会话进度（档案、计数、背包、地图、好感） | sdk.save      | 只有它落服务端                          |
| 本机偏好（字号、行距、面板折叠、音量）       | localStorage  | 每台设备本来就该不一样                      |
| 图片本体                      | localStorage  | 塞 save 会让每轮都拖着走；跨设备就把 URL 存 save |
| 当场状态（滚动、抽屉、草稿）            | sdk.cache 或内存 | 刷新就该回初始                          |

- save.get / save.keys 必须 try/catch：瘦预览同步抛 SdkError，不 catch 就废掉整段脚本。
- save 键 ≤ 64 字符，不能含冒号，值必须可 JSON.stringify；最多 10 个键、set 20 次/分钟。长线多槽位存档应打包进单个版本化对象（如 `slots` + `auto`），避免占满 10 键上限。
- `save.remove` 在部分部署真机可能返回 `NETWORK`；删档建议同时兼容 `save.set(key, null)` 或在单键对象内移除槽位。
- 读档只能恢复游戏快照，不能删除或分叉宿主聊天历史：长线卡读档时应生成一次性续档上下文，随下一次玩家确认发送交给模型，并提示「旧消息仍在」。
- **游客存档退出即失，登录不迁移**，作者自己是登录态碰不到这个差别。别把攒进度做成唯一玩法。
- **基座陷阱**：save.get 抛过一次，SBK 的 core-store 会把 deadSave 钉死，这一整页 save.set 全是空调用。写完要么核对 set 真被调用，要么自己走 sdk.save.set 兜底。
- 写点纪律：只在该写的离散动作写（点保存、结算且数值真的变了）；输入框每敲一个字、滑条每一动都不写。先把写点砍到分钟级，再谈攒批。
- 验收：本地仿真证明不了存住了。真机要跨设备验证；保存后 sdk.save.get 里要有这次改动，动不该写的界面后 set 调用数应为 0。

### 5.1 平台状态变量

平台自带一套剧情状态存储，仅新聊天页可选开启；分组 / 数字 / 文字 / 是否四种节点，最多 6 层、80 键。

- 需要模型知道、要跟楼层回溯的剧情数据放平台状态变量；作者小游戏进度放 save；临时状态放 cache。**同一个数值不要两处各存一份。**
- `{{var}}` 只在本轮新组装的人设、世界书、设定补充、用户人设里替换，不重写历史消息。
- 绝对不要碰平台的内部块 `<abc_vars>`，不要自造状态标签，不要用正则去匹配或隐藏它（校验器会对命中 `abc_vars` 的 `findRegex` 告警）。
- 不要往 6 键正则 JSON 顶层塞 `varSchema` / `varInit` 等未公开配置键（导入会被忽略或触发校验器告警）。
- 世界书条目支持按状态变量附加触发条件（与主关键词取 AND）；编辑已有世界书时保留未知扩展字段，避免丢失平台侧条件配置。
- 分享页与创卡页瘦预览下，状态变量为只读；数值变化只更新值，不会卸载或重建功能栏（statusbar）。
- `sdk.vars` / `vars:change` 的方法签名与返回结构**截至 2026-11-21 线上官方文档核实仍未公布**：不要编造 API，也不要说平台不支持。当下做状态栏，走「AI 正文吐 `[状态]` / `<状态>` 块 + 正则/脚本解析」这条已确证的路；状态变量是契约补齐后的升级项。

## 6. DOM 契约

平台自己的 class 名会变，承诺不改名的只有 data-chat / data-slot。自己画的 HTML 用自己起的 class，加前缀。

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

- statusbar 是 root 的直接子节点；root 不是 body 的直接子节点，别写 body > root。
- 可安全挂浮层的是 [data-slot="left"] / "right"：root 直接子节点，祖先链没有 opacity/transform/overflow 陷阱。
- message 上有 data-from（user/ai）、data-state、data-msg-id（服务端认得才有；开场白为 -1）。
- 只改 AI 气泡：[data-chat="message"][data-from="ai"] [data-chat="message-body"]。

## 7. 净化与白名单

消息和功能栏的 HTML 会过两道闸：worker 侧标签白名单（正则剥壳）+ DOMPurify，取交集。

**worker 白名单 62 项**：p b a div span h1-h6 ul li ol strong em br img pre font i button table th tr td input textarea label select option video script user summary details code blockquote hr del thead tbody s svg g path circle ellipse rect line polyline polygon text tspan defs use linearGradient radialGradient stop clipPath title + style。

- 会被删：iframe link meta base form object embed。
- 非白名单标签只删标签，文字保留。
- **中文尖括号标签会被整个剥掉**：剥壳正则含 \u4e00-\u9fa5。**但剥壳跑在场景规则之后**，所以规则能先把 `<状态>…</状态>` 替换成外壳 HTML、完整保留内层 `[键=值]` 字段；且 `message:done` 的 `payload.content` 保留原始文本。SBK 3.0 已原生同时支持 `<状态>…</状态>` + `[键=值]`（推荐，LLM 极少漏闭标签）与 `[状态]…[/状态]` + `键: 值`，即使退化到裸文本读取也能兜底提取 `[键=值]` 行。
- HTML 元素上任意 on* 保留（click/hover/input/change/focus 都能用）；**SVG 内 on* 被删**，交互必须套 HTML 壳。
- **作者自写 data-* 全删**；aria-* 与 role 属性被删（平台限制）；id 撞 document 属性名即删，加前缀。
- SAFE_FOR_XML 默认开：属性值命中 (--!?|])> 或闭合串会让整条属性消失 → 比较运算符两侧留空格，逻辑别写进属性。
- **反引号里的 HTML 会原样成文本**：要真渲染的 HTML 绝不能被反引号包住；想展示源码才用反引号。
- 4 空格缩进在沙盒不会变代码块（平台在 markdown 前删行首空格）；官方校验仍会 WARN，交付顶格写。

### 7.1 协议标记：信封与字段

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

## 8. CSS

所有规则的 style 合成一张全页样式表，后写盖先写。样式全页作用域、无隔离，多条规则互相覆盖是预期行为。

### 8.1 --chat-* 变量（29 个）

定义在 [data-theme=dark] 与 [data-theme=light] 上。没有 :root 定义，主题由 root 的 data-theme 驱动。

气泡/整页组（10）：--chat-bg · --chat-surface · --chat-text · --chat-text-muted · --chat-border · --chat-accent · --chat-bubble-user-bg · --chat-bubble-ai-bg · --chat-bubble-text · --chat-share-pick-bg。

底栏与弹窗组（18）：--chat-composer-bg · --chat-composer-text · --chat-shortcut-bg · --chat-shortcut-text · --chat-input-bg · --chat-input-text · --chat-input-placeholder · --chat-input-border · --chat-modal-bg · --chat-modal-surface · --chat-modal-text · --chat-modal-muted · --chat-modal-accent · --chat-modal-input-bg · --chat-modal-input-text · --chat-modal-cancel-bg · --chat-modal-btn-bg · --chat-modal-btn-border。

别名（1）：--chat-more-item-bg = var(--chat-modal-surface)。

另有 4 个别名：--chat-bubble-user-bg / --chat-bubble-ai-bg → var(--chat-bg)，--chat-bubble-text → var(--chat-text)。改基色会自动传导。

- 覆盖写 [data-chat="root"][data-theme="dark|light"]，特异度 0,2,0，不需要 !important；只写 [data-chat="root"] 也能赢默认（靠文档顺序），但切主题时不会跟着换。
- **唯一需要 !important 的地方：换页面背景**。root 上有内联 background-image。
- --rpx：750 设计稿宽，calc(100vw / 750)；≥961px 固定 calc(375px / 750)。平台尺寸都以它为单位。
- --chat-viewport-height 是 JS 写在 root 上的内联值（clientHeight - 键盘 inset），不要用 CSS 覆盖。

### 8.2 必须重置的三项

message-body 默认 opacity:.9、white-space:pre-line；statusbar 默认 flex-shrink:1。

    .mycard-root { opacity: 1; white-space: normal; }
    [data-slot="statusbar"] { flex-shrink: 0; }

opacity 重置只救颜色，救不了层叠上下文（父节点已经创建）。要精确控层级就换挂载点。

### 8.3 z-index

平台真实占用：snackbar 10090 · alert/toast 9000 · 长按菜单 8200 · 输入区 snack 8100 · 分享 loading 8000 · 舞台 full 3000 · 舞台 content 2000 · SDK 调试面板 40。

**作者安全带 3500–7999**。下界压过舞台，上界不越过平台临时浮层。常驻装饰用 1–999。

header/composer/statusbar 是 z-index:auto、position:static；用 1000–1999 会盖住顶栏和输入框。

### 8.4 功能栏

statusbar 平台没给任何样式，背景、高度全要自己写；留空则节点不存在。

- 必须自己补 flex-shrink:0，否则内容一多会被压扁。
- 不用写粘顶：它是 root 的 flex item，天然不随消息滚动。
- **功能栏是静态的**：只在装载时渲染一次，不存在重新跑正则刷新。动态状态只能靠 JS 在 message:mount / message:done 里改已有节点的文字、class、内联 style。
- JS 插入的功能栏节点在创卡页预览重绘时留不住；固定结构写进规则，长期面板放 `sdk.stage`。

### 8.5 宿主弹窗换肤（`[data-host]`）

角色 CSS 不能跨源直接选中父页面裸类（如 `.sandbox-host`、`.model-setting-scope`）。父页面提供两条公开换肤通路：

1. **18 个底栏与弹窗 `--chat-*` 变量**：负责基础统一配色。
2. **受控 `[data-host="…"]` 静态 CSS 通道**（规则 `<style>` 由平台抽取过滤后注入宿主）：共开放 **21 个根**——`conversations`、`conv-delete`、`conv-rename`、`conv-limit`、`models`、`model-setting`、`persona`、`persona-confirm`、`extra`、`style`、`instructions`、`reset`、`background`、`assistant-intro`、`message-edit`、`message-delete`、`message-backtrack`、`share-role`、`share-records`、`summary`、`summary-confirm`。
   - 明确**未开放**：`recharge`、`sdk-prompt`、`sandbox-lost`、`boot-loading`、登录页。
   - **过滤硬边界**：每条选择器必须直接从精确的开放 `[data-host="…"]` 开始，写平铺 CSS；**原生嵌套、含 `url(` 的声明、以及 `:has()` 会被丢弃**。不能改平台文案、图标、价格、权限或覆盖宿主 `transform` 动画。
   - `summary` 根直接挂在 `.summary-sheet` 上（写 `[data-host="summary"]`，不要写 `[data-host="summary"] .summary-sheet`），正文编辑与锚点层在其内部；`summary-confirm` 与 `persona-confirm` 属于独立树。
   - 制作期直接用 `mmd_host_style`（或工作台「规则 → 宿主换肤 `[data-host]`」）生成 21 根平铺 CSS 脚手架并实时校验，通过 `sbk.config.json` 的 `hostStyles` 注入构建与预览。

## 9. 正则机制

一条规则恰好四个字段：id（负数，导入重编号）、scriptName（UI 显示 20）、findRegex（UI 显示 1000）、replaceString（编辑器 20000 / 导入 100000）。多字段 WARN，缺字段 ERROR。

### 9.1 匹配式形态

- /pattern/flags 是正则，合法 flags 仅 gimsuy，缺 g 自动补 → 总是全文替换。
- 其余非空串是字面量，元字符被转义，全文每处都换。
- 实机两种形态都生效；交付统一写 /…/，校验器对裸字面量出 WARN。
- 写成 /…/ 但语法错 → 整条规则静默丢弃，不降级成字面量。
- 匹配式不要重复：规则按顺序跑，前一条换完全文，后一条同串永远匹配不到（ERROR）。
- 名称加 __ 前缀，整条规则被丢弃，可临时停用。

### 9.2 替换内容能取的值

- $1、$2：捕获组。
- $名字：第一个捕获组形如 血量::10;;金币::3 时取 10；匹配式是 /\$([a-zA-Z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*)/g，中文与 ASCII 都支持；$1 必须同时含 :: 与 ;; 才解析。
- {{random:甲::乙::丙}}：均匀随机，不支持权重、不支持嵌套；选项内可用 $1。

### 9.3 触发串必须接得上

可见 HTML 的匹配式必须能在 statusbar / beginning / 另一条规则的 replaceString 里找到，否则页面上永不出现（WARN）。人设的输出约定必须和匹配式对得上。

只放 style/script 的规则故意不引用，但仍要写 slash 形态，且**绝不能匹配空串**。

### 9.4 输出预算

每条规则跑之前算预算 max(262144, 输入长度 × 4)，按这条规则所有命中的输出之和累计；超限整条静默回滚，只在调试面板留一行。

三种告警：replacement-alone（替换文本本身超预算）、volume（匹配次数 × 输出累计超预算）、empty-match（匹配式能匹配空串，每个字符位置插一次）。

**匹配式绝不能匹配空串**：量词用 + 不用 *，可选组不要放最外层。/(?!)/ 是恒失败，不会触发 empty-match，可作为「永不匹配」的安全写法。

### 9.5 常见禁令

findRegex 别含 HTML 标签；别含独立保留字 html / head / body / css；别写太松（规则对每条 AI 消息都生效）；JSON 字符串里 </script> 写成 <\/script>。

## 10. 长度契约

| 项             | 上限 / 要求               | 超出后果                               |
| ------------- | --------------------- | ---------------------------------- |
| chatVersion   | 必须 1                  | 非新版聊天页，SDK 与 data-* 全失效            |
| pageDepth     | 固定 2                  | 新页不实现，非 2 WARN                     |
| 角色名称          | 20 字                  | 平台 UI 限制                           |
| statusbar     | 200 字                 | ERROR                              |
| beginning     | ≤4000 字（公开发布 ≥200 字）  | 平台导入静默截断；构建/公开检查报错                 |
| personality   | ≤10000 字              | ERROR                              |
| 公开固定传输字符      | 2000–15000 字（含边界）     | 仅公开发布审核要求：人设 + 已启用/常驻/100% 概率世界书正文 |
| scriptName    | UI 20 / 源码 200        | 交付按 20                             |
| findRegex     | UI 1000 / 源码 4096     | 交付按 1000                           |
| replaceString | 导入 100000 / 编辑器 20000 | 编辑器超限静默拒绝保存整条修改                    |
| imageUrl      | 2048 字                | 静默截断                               |
| regex_scripts | 130 条                 | ERROR，导入截断                         |
| 世界书标题 / 单条正文  | 标题 ≤20 字 / 正文 ≤3000 字 | 标题超限 WARN；正文超限 ERROR               |

导入正则 JSON 顶层恰好 6 键：`chatVersion`、`pageDepth`、`statusbar`、`beginning`、`personality`、`regex_scripts`。出现 `worldbook` / `entries` / `role` / `presentation` 等 → ERROR。`regex_scripts` 为空且 `personality` 空白 → ERROR。公开发布合规、NSFW/SFW 机制与分区规范见 `compliance.md`。

## 11. 交付路线

两条路线（均要求**新建卡 + 首次保存前选「使用新版」**）：

- **A：v2 整卡**（推荐）：运行 `mmd_export` 输出 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`，内含人设、`character_book` 世界书、`alternate_greetings` 开场选项与 `data.extensions.regex_scripts`，免手工粘贴。
- **B：分离式**：`.mmd/regex.json`（走「导入正则」）+ `.mmd/persona.txt`（导入页不读 `personality`，须手工粘贴）+ `.mmd/worldbook.json`（根对象仅 `entries`，走世界书独立导入）。

人设标签格式、指代红线与开场白写法见 [persona-opening.md](persona-opening.md)。

## 12. CSP

部署侧 CSP 目标值（以实际响应头为准）：

    default-src 'self';
    script-src 'self' 'unsafe-inline' 'unsafe-eval' https:;
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob: https:;
    connect-src 'self';
    worker-src 'self';

- 内联 script / eval 可用；内联 style 可用；图片任意 https / data / blob。
- **外部样式表、外部字体、跨源 fetch/XHR 封死**。
- 外链 https script 是需定向验证的可选通道，固定版本、自行管理顺序与失败。
- 默认自包含：系统字体栈 + 内联 CSS + SVG 装饰。
