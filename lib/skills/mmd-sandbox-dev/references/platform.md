# 平台运行时与 SDK 规范

MMD 沙盒模式（`chatVersion: 1`）的**入口、脚本执行、事件时序、SDK 能力与持久化**事实源：

| 章节 | 主题 |
| --- | --- |
| §1–§2 | 入口（新建卡+新版）、注入与执行、三条硬约束、运行容器与 `?sdkDebug=1` |
| §3–§4 | 事件与时序、34 个 SDK 能力（含 `sdk.chrome.*`）、12 合法事件、错误码与限频 |
| §5 | 存档 / 缓存 / `localStorage` 分层与平台状态变量现状 |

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

1. **脚本执行早于 DOM（且多规则按顺序独立执行）**：顶层读气泡内元素（`[data-chat="message"]` 等）恒为 null；顶层只做「定义函数 + 挂 window + sdk.on 订阅 + 准备数据」，任何 DOM 写入都放进事件回调。**注意真机沙盒是独立 Vue 应用**：多条 `<script>` 规则按顺序逐条执行时，宿主壳节点 `[data-chat="root"]` 可能已经挂载，且 `sdk.on('message:mount', ...)` 可能同步补发已存在气泡的回调——绝不要在中间模块规则里同步挂载 UI 或直接打开全屏遮罩层，否则后续子模块与数据规则尚未加载就会提前卡死；统一把启动调度放在最后一条入口规则或使用 `setTimeout(..., 0)` + 依赖模块就绪校验。
2. **document.currentScript 恒为 null**：内联脚本没有 script 节点。定位靠固定 id / class 约定 + message:mount。
3. **sdk.on 只写在脚本体**，绝不写进 message:mount 回调，否则每挂一条气泡就多订一份。

### 2.2 运行容器

沙盒是部署在 c<卡片ID>.sbx.<站点域> 的独立 Vue 应用，以跨源 iframe 嵌入宿主。作者节点 getRootNode() === document，不是 Shadow DOM。

这里的 iframe 指线上沙盒运行容器。插件工作台的预览是另一条路径：`/mmd/preview/<slug>/` 直接把 `preview-inner.html` 作为顶层文档提供，自动化等 `mmd:ready` 即可，不要把这里的 iframe 套到预览上。工作台预览是 CSP `sandbox` 的 opaque origin，`localStorage` / `sessionStorage` 是内存 shim，默认刷新即清空。用“保留偏好刷新”或 `{"reload":"keep"}` 可以模拟一次本地偏好恢复。跨设备或重开持久化仍需在真实聊天页验证。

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

    { content: string, id: string, role: 'ai' | 'user', serverId: number | string | null }

- 正文字段名就是 content，不用猜 text / message / body。
- `id` 是当前页 SDK 消息键（字符串，历史消息形如 `h<serverId>`，本轮新发消息形如 `l<n>`，开场白为 `greeting` 或 `h-1`），跨重载不稳定；**`sdk.message.edit(id, text)` 必须传这个 `id`**。
- `serverId` 才是跨重载稳定的服务端消息 ID（线上实测常为数字，匹配 DOM `[data-msg-id]` 或做字符串比较前先 `String(serverId)`）；`serverId === null` 或 `-1` 表示服务端尚未落库或是开场白，**不可 `message.edit`**。
- 注意当轮新发的用户消息：`message:new` / `message:mount` / `message:done` 派发早于服务端回填 `serverId`，因此回调里 `serverId` 仍可能为 `null`；服务端回填后平台只更新气泡 DOM 的 `data-msg-id` 属性，不重派 `mount`/`done`，而其 `id`（`l<n>`）在落库后已可直接用于 `message.edit`。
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
- **message.edit**：第一个参数必须是字符串形式的 SDK 消息 `id`（`message.id`，**不要传 `serverId`**），第二个参数 `text` 必须为非空字符串。线上传数字 `serverId` 会直接报 `INVALID_ARGS`（编辑参数无效），传字符串化 `serverId` 会报 `INVALID_ARGS`（找不到可编辑的消息）且仍消耗限频配额；开场白（`serverId === null` 或 `-1`）及尚未落库的消息同样会被 `INVALID_ARGS` 拒绝。
- **stage**：content 盖消息区，full 盖整屏；自己调 close() 不触发 stage:close；切会话平台会关。长期面板必须挂舞台，不能挂气泡（气泡滚出屏幕就销毁）。
- **role.get / user.get**：字段封闭，只有 name/avatarUrl 与 nickname/avatarUrl；读不到人设、世界书、开场白。user.get 游客也有占位值，不能判断登录。若需在前端展示世界书字数明细估算，可用 `mmd_worldbook(action="index")` 导出轻量元数据索引嵌入脚本（见 [worldbook.md](worldbook.md) §4–§5）。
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
