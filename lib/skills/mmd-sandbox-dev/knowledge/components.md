# 组件配方

沙盒里的组件只有三种落地方式：正则替换出静态 HTML、脚本在事件回调里渲染、长期面板挂舞台。先定这三类的边界，再谈具体组件。

## 0. 先定代际

本插件只做 chatVersion: 1 的沙盒新页。旧页的 GC 组件库（[#键=值#] 总线、Shadow DOM 引擎、.chat .item 选择器、img onerror 点火）不能直接搬进来：

| 旧页做法 | 沙盒对应 |
| --- | --- |
| [#键=值#] 数据标记 | [状态] 块 + SBK.parse，或自定义 [标记] 块 |
| 三段正则（隐藏层 / UI 层 / 引擎层） | 一条外壳规则 + 一条只放 style + 一条只放 script |
| Shadow DOM 隔离 | 不需要：沙盒本身是跨源 iframe，用带前缀的 light DOM |
| .chat .item .content.left 选择器 | [data-chat="message"] / [data-slot] |
| img onerror 点火 | 平台明令禁止，改 script + message:mount |
| 100000 级 z-index | 3500–7999 |
| 全页 CSS 加 !important | var(--chat-*) + 作用域选择器；只有换背景图用 !important |

旧页组件可以看设计，不要抄实现。

## 1. 起手架构

- statusbar 是接线板：statusbar 只放 {{hud}}（≤200 字），每个组件规则都要有一个能接上的触发串；只放 style/script 的规则用谁都不引用的标记。
- 一条规则只干一件事：卡名-style 只放 CSS，卡名-kit 只放 JS，每块可见 UI 各开一条。
- 单条 replaceString 按 18000 留余量；超了按完整 IIFE / 完整 CSS 规则边界拆，不要从函数中间切。
- 全局只用一个 window.__卡名 总线共享状态与函数；每段脚本自带幂等哨兵。
- 节点会被平台重渲染：不要长期缓存元素引用，用的时候再查；关键组件用 setInterval 巡检重挂。
- 全屏层默认 display:none，靠打开类显示。永远不要默认可见再靠 JS 藏。
- 事件用 document 捕获委托，不给具体元素绑 onclick。
- 读消息优先用事件载荷的 content；DOM 读正文只在兜底时用，且要过 isReplyText。

## 2. 状态面板

用 SBK：一条外壳规则把 [状态] 块换成 .sbk-snap--raw 壳，snapshot.auto() 在 mount/done 里升级。细节见 sbk.md。

不想用 SBK 时，最小实现：

    findRegex: /\[状态\]([\s\S]*?)\[\/状态\]/g
    replaceString: <div class="my-snap">$1</div>

然后在 message:done 里读 payload.content，解析键值，重建面板。必须在回调里做，顶层 DOM 全是 null。

## 3. 选项栏

协议（写进人设的输出格式）：

    [选项]
    A|去便利店|便利店
    B|回家|家
    [/选项]

规则：

    findRegex: /\[选项\]([\s\S]*?)\[\/选项\]/g
    replaceString: <div class="my-options">$1</div>

脚本在 message:mount 里把每个选项行渲染成 button；点击时 sdk.input.set(文本)，让玩家自己按发送。不要用 sdk.message.send 替玩家发。

要点：

- 选项按钮挂 HTML 壳（button/div），不要用 SVG 绑事件。
- 点击处理里 stopPropagation，避免触发气泡编辑。
- 长文本单行 flex 等分、省略号；滚动区底部留 150px 空白，避免被输入框挡住。
- 防连点：pending 哨兵。

## 4. 全屏同层卡

只有一个 position:fixed; inset:0 的层，开屏 / 须知 / 序章 / 捏人 / 状态页 / 正文全在里面，用 class 切屏；层外只留一个眼睛开关。

组装：

1. 每条规则注入一个 src 块：<div class="my-view my-src" id="src-my-screen">…</div>。
2. 启动脚本把 src 块搬进层里（id 去掉 src- 前缀就是目标屏），搬完删原位复制品。
3. 层默认 display:none，打开类才显示；眼睛开关手动关过后不再自动弹。
4. 进卡自动开层；找不到节点就 setTimeout(boot,500) 重试，另挂 setInterval(boot,1500) 巡检。
5. 切会话清计数，存档按对话指纹区分。

写卡纪律：

- 只用 div/span；section/aside/header 会被脱壳，class/id 全丢。
- 不自写 data-*；用 class。
- 不缓存元素引用；每次用前再查。
- 发消息两级兜底：sdk.input.set + sdk.message.send；失败再用原生 textarea 赋值 + input 事件 + 点发送键。失败要提示，不静默。
- 全屏层里的一切滚动区加 min-height:0，否则内容被裁。

## 5. 图鉴、地图、时间轴、进度条

这些是长期面板，挂舞台：

    sdk.stage.open('content'); var el = sdk.stage.el();

- 图鉴：图片网格 + 收录状态；数据来自 [图鉴] 块或 save。图片用 https 外链或 data URL。
- 地图：图片地图 + 可点标识 + 气泡；缩放用 CSS transform，位置存 save。
- 时间轴：阶段列表 + 当前节点高亮；阶段突破时写 save，不要每轮写。
- 进度条：CSS 宽度百分比；颜色用 var(--chat-accent)。

舞台开关只看 stage.visible()；stage.el() 关闭时也返回 DIV，不要拿它判空。

## 6. 音乐

沙盒 CSP 的 default-src 是 self，没有单独的 media-src；外部音频很可能被拦。

- 优先用平台已允许的 https 图片做视觉，不要默认外部 BGM 可用。
- 要用音频，先在最简卡上实测：new Audio(url).play() 是否被 CSP 或自动播放策略拦。
- 自动播放必须等玩家手势；播放失败 .catch 并给静音提示。
- 切歌按 [状态] 里的阶段字段，不要轮询 DOM。

## 7. 开屏动画

- 全屏覆盖层 + CSS 动画/Canvas 粒子；localStorage 记只看一次（try/catch）。
- 层默认隐藏，播完加关闭类；开屏期间锁聊天区滚动。
- 动画不要超过 3 秒；给跳过按钮。

## 8. 3D / MUV

沙盒实测通道：

| 通道 | 结果 |
| --- | --- |
| fetch / XHR | 被拦，不能拉模型 |
| script src（https CDN） | 通，是唯一模型通道 |
| img | 通，贴图用 |
| 内联 base64 + loader.parse | 通，体积极小才行 |

模型要 base64 包成 .js（window.__M = "..."），用 script src 加载，再 loader.parse。

预算：模型 ≤3 MB（最多 8 MB），面数 ≤3 万，骨骼 ≤80，纹理 ≤2048；首屏 4 MB 要 3–8 秒，必须给进度提示；一次只加载一个模型；失败退回静态立绘。

骨架：window.__SW 总线 + 每段幂等哨兵 + 全 try/catch；段间只认总线不认 DOM。

## 9. 组件检查清单

- statusbar 里的每个标记都能被某条规则接上。
- 每条 style/script 规则都有幂等哨兵，sdk.on 不在 mount 回调里。
- 所有 DOM 写入都在事件回调内。
- 全屏层默认隐藏；眼睛开关可用。
- 选项点击走 input.set，不替玩家发送。
- 长期面板在舞台，不在气泡。
- 颜色不写死；z-index 在 3500–7999。
- 单条 ≤18000，总数 ≤130。

## 10. 样本卡

三份社区成品卡的结构拆解见 samples.md。它们都是旧页规则，能抄的是拆条、标记、选项解析和状态解析，不是选择器。
