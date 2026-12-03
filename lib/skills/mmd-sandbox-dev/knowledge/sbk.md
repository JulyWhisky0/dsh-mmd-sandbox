# SBK 基座

SBK（SandBox Kit）是沙盒模式的状态栏与界面基座：一套运行时模块 + 一个声明式生成器。做卡人只写配置和协议，生成器产出可导入的 6 键正则 JSON。

只用于 chatVersion: 1 的沙盒新页。运行时全程依赖 sdk，布局挂在 [data-chat="root"] / [data-slot="statusbar"] 上；非新版聊天页与本地酒馆的运行时不同。

## 1. 文件与装载顺序

运行时在项目的 src/sbk/ 下，由 mmd_init 从插件复制。生成器读 src/sbk.config.json。

19 个模块固定顺序：

core.js → core-store.js → core-boot.js → theme.js → theme-panel.js → protocol.js → hud.js → hud-render.js → ui.js → ui-panel.js → ui-nav.js → ui-icon.js → ui-fan.js → ui-dock.js → ui-bubble.js → ui-inject.js → ui-codex.js → ui-map.js → ui-stage.js

侧边栏依赖方向：ui-nav / ui-icon / ui-fan 必须早于 ui-dock；ui-dock 必须晚于 ui-panel；ui-inject / ui-codex / ui-map 互不依赖，可单独裁剪省预算（见 §1.1）。

### 1.1 按需装配：assets 白名单 / auto

省略 `assets` 时打包全部 19 个模块。写成数组就只打包「列出的模块 ∪ 依赖闭包 ∪ core-boot.js」；写成字符串 `"auto"` 则按 `modes` 推导实际启用的内置模块，再补依赖闭包。顺序仍按上面的固定顺序，书写顺序不影响产物。裁掉 `protocol.js` 时 `sbk-boot` 不下发 `protocolTag`，避免启动时打「protocol layer not loaded」WARN。

`"auto"` 的推导规则：

| 条件 | 自动加入 |
| --- | --- |
| 恒在 | core.js, core-store.js, core-boot.js, theme.js |
| modes.status=true 且 statusRenderer="sbk" | protocol.js, hud.js, hud-render.js |
| modes.pinned=true（status 未启用时） | protocol.js |
| modes.chrome=true | theme-panel.js, ui-dock.js（闭包再补 ui.js / ui-panel.js / ui-nav.js / ui-icon.js / ui-fan.js） |

扩展组件 ui-bubble / ui-inject / ui-codex / ui-map / ui-stage 不会因 modes 自动加入：它们只有在卡自己的脚本或配置里被调用时才有意义，构建期无法推断。卡自己调 `SBK.ui.*` 时写显式数组，不要依赖 auto。新项目模板默认 `"assets": "auto"`；默认 status+chrome 得到 14 个模块，关掉界面后只留基础 4 个。

依赖闭包（生成器自动补齐，并在构建报告里记账）：

    core.js        无
    core-store.js  ← core.js
    core-boot.js   ← core.js            （启动依赖：任何白名单都会自动补上）
    theme.js       ← core.js
    theme-panel.js ← core.js, theme.js, ui-panel.js
    protocol.js    ← core.js
    hud.js         ← core.js, protocol.js
    hud-render.js  ← core.js, hud.js
    ui.js          ← core.js
    ui-panel.js    ← core.js, ui.js
    ui-nav.js      ← core.js, ui.js
    ui-icon.js     ← core.js
    ui-fan.js      ← core.js, ui.js
    ui-bubble.js   ← core.js, ui.js
    ui-inject.js   ← core.js, ui.js
    ui-map.js      ← core.js, ui.js
    ui-stage.js    ← core.js, ui.js
    ui-codex.js    ← core.js, ui.js, ui-nav.js
    ui-dock.js     ← core.js, ui.js, ui-panel.js, ui-nav.js, ui-icon.js, ui-fan.js

只收「缺了就失去存在意义」的依赖：ui-dock 缺 ui-bubble 会自己退回 drawer、缺 ui-fan 只是少一个扇面，这类有明示降级的可选增强不并进闭包。

- 例：`"assets": ["core.js","core-store.js","core-boot.js","theme.js","theme-panel.js","ui.js","ui-panel.js","ui-nav.js","ui-icon.js"]` 只打包这 9 个模块及其依赖闭包；实际规则数与产物体积按打包结果计算。
- sbk-css（base.css）与 sbk-boot 恒在，不随 assets 变化；没有任何 ui-* 模块时 sbk-ui 规则整条省略。
- 报告里记一条说明：`按需装配：bundled 9/19, auto: …（自动补齐的）, skipped: …`。`mmd_project` inspect、`mmd_build` 与 `mmd_check` 顶层都有 `runtimeModules`（即 bundled 清单）和 `pluginVersion`；这和按规则条数算的 `ruleCounts.runtime` 不是一回事。
- 构建开始时，`src/sbk/` 缺失的运行时文件会从插件补齐（已有文件不覆盖）。成功构建后只保留本次 bundled 的 `.js`，`base.css`、`协议说明.md` 与自定义文件不动，失败构建不裁剪。成功后 `restored` 只列 prune 后仍留在 `src/sbk/` 的文件；`pruned` 是完整删除清单。失败构建保留完整 `restored`、`pruned` 为 `[]`。
- `runtime` 字段：`schemaVersion`、`pluginVersion`、`total`、`explicit`、`bundled`、`auto`、`skipped`、`hashes`（每个 bundled 模块的 sha256）、`restored`、`pruned`（本次补入 / 裁掉的文件名）。这些字段同时写进 `.mmd/sbk-runtime.json` 与 `.mmd/build.json`。`mmd_check` 发现清单里的 `pluginVersion` 与当前插件不同时给 `runtime-version` 警告（只看不改），重新构建后消失。
- 显式白名单不静默跳过：assets 既不是数组也不是 "auto"、空数组、含未知模块名、或 src/sbk 里缺了列出的文件，都直接 ERROR（未知模块会给近似名建议）。auto 推导出的模块缺失同样报错，不会静默跳过。
- modes.status 开着却没打包 hud.js / hud-render.js → WARN：SBK.ui.snapshot 不存在，气泡内状态面板不会渲染。要么把这两个加进 assets，要么关掉 modes.status。

## 2. 配置字段

必填：assetDir（运行时目录，默认 sbk）、beginning（开场白，构建时由 mmd_build 注入）、statusbar（功能栏字段，chrome/pinned 开启时必须含 markers.hud，默认 {{hud}}）。

选填：

| 字段 | 作用 |
| --- | --- |
| chatVersion | 必须 1，缺省即 1 |
| pageDepth | 固定 2，缺省即 2 |
| personality | 人设文本，构建时注入 |
| theme | 作者基线主题 token，{dark, light} 或扁平 |
| presets | 六维风格包：路径数组或内联映射；每维必须双侧完整 |
| preset | 默认风格包名，须在 presets 里 |
| hostStyles | 宿主 CSS 路径数组，只含开放 [data-host] 根 |
| modes | {status, chrome, pinned}，默认 true/true/false |
| statusRenderer | "sbk"（默认）或 "custom"：声明气泡内状态面板由谁渲染。custom 必须搭配 modes.status=false，见 §3.1 |
| pinnedFields | 精简条字段，1–3 项，须在 schema.fields 里 |
| schema | 状态面板 schema |
| protocolTag | 数据协议块标签名，默认「状态」。SBK 自己的状态块（status / pinned / hydrate 读 textContent）用 `[状态]…[/状态]` + 字段 `键: 值`；只由卡自己的规则消费的块可以用 `<状态>` 信封 + `[键=值]` 字段，见 platform.md §7.1 |
| hostId | 功能栏宿主基名，默认 sbk-hud |
| markers | 五个固定触发串：css/core/ui/hud/boot |
| sceneRules | 场景规则数组：{scriptName, findRegex, replaceString, expectedMatches?, allowNonWhitelistTags?, dynamicTrigger?}；replaceString 可写 @file:rules/<name>.js，把正文放到 src/rules/ |
| idBase | 规则 id 起始负数，默认 -1 |
| splitThreshold | 脚本拆条阈值，默认 18000，不能调高 |
| assets | 可选：模块文件名数组，或 "auto"。数组=白名单 + 依赖闭包 + core-boot.js；"auto"=按 modes 推导内置模块再补闭包；省略=全部 19 个。见 §1.1 |

## 3. modes：三件不同的事

| 键 | 是什么 | 位置 | 默认 |
| --- | --- | --- | --- |
| status | 唯一的状态数据渲染器，气泡内状态面板，随滚动天然留痕 | 每条 AI 气泡内 | true |
| chrome | 功能栏入口按钮组，不渲染业务数据 | [data-slot="statusbar"] | true |
| pinned | 功能栏精简条，单行 1–3 项，不画进度条 | 功能栏，chrome 的兄弟 | false |

status 画气泡内状态面板，chrome 画功能栏入口，pinned 画功能栏精简条；三者职责不同，不要用同一个键互相替代。

兼容别名（会告警）：snapshot 等同 status；hud: true 等同 pinned，但 pinned 不是完整面板。

### 3.1 statusRenderer：声明谁来画状态块

`statusRenderer` 是**声明**，不是渲染器：SBK 不会因为它换实现，只是停掉那条「hydrate 是唯一渲染者」的接缝检查。

| 值 | 谁渲染气泡内状态面板 | 要求 |
| --- | --- | --- |
| sbk（默认） | SBK：snapshot.auto() + sbk-snap 外壳规则 | modes.status 与外壳规则必须同时在/同时不在（§4） |
| custom | 卡自己的规则 | 必须 modes.status=false |

- custom + modes.status=true 直接 ERROR：两个渲染者写同一份状态块，实机就是两个一模一样的面板。
- custom + status=false 时跳过 B1（外壳不一致）与 B2（没有数据出口），改为检查「有没有规则真的去匹配协议块」：没有任何 sceneRules 的 findRegex 含 protocolTag → WARN，协议块会原样留在正文里。
- 只按声明判断，不按规则名/类名猜哪条是自管外壳；SBK 的 hud / pinned 不受影响，仍按 modes.chrome / modes.pinned 装配。
- 卡自己画状态块、又不需要 SBK 面板时用它；不要留一条永远不升级的 `.sbk-snap--raw` 外壳规则去糊弄 B1。

## 4. status 的外壳规则

status 需要两样东西同时存在：snapshot.auto()（订阅 mount/done）+ 一条把状态块换成待升级外壳的正则。少任何一样都静默失效。

| 字段 | 值 |
| --- | --- |
| scriptName | sbk-snap |
| findRegex | /\[状态\]([\s\S]*?)\[\/状态\]/g |
| replaceString | <div class="sbk-snap sbk-card sbk-pre sbk-snap--raw">$1</div> |

- .sbk-snap 是 base.css 重置 message-body 的 opacity:.9 与 white-space:pre-line 的钩子，缺它排版必烂。
- .sbk-snap--raw 是 hydrate() 找待升级节点的选择器，缺它 JS 升级永远不触发。
- 壳内只放 $1，不要加「状态」之类装饰文字：hydrate 读 textContent，多出的字会被当键名。

块内换行用 [\s\S]*?，不能 .*?（不跨行）。方括号要转义。匹配式不能匹配空串。
- SBK 的外壳规则按方括号写；卡自定义外壳若只匹配尖括号信封，SBK.parse / hydrate 读不到标记，status 与 pinned 会空。

## 5. schema

    {
      title: '状态',
      hostId: 'sbk-hud',
      extra: false,
      fields: [
        { type: 'section', label: '状态' },
        { key: '体力', type: 'bar' },
        { key: '灵力', type: 'bar' },
        { type: 'section', label: '行囊' },
        { key: '银钱', type: 'num' },
        { key: '装备', type: 'kvlist' }
      ]
    }

- 权威键名是 fields；rows 是容错别名，直接调渲染器时不会归一化。
- fields 缺省 → 按模型输出顺序全渲染；声明了 → 只渲染声明过的，追加其余用 extra: true。
- 声明了但本轮没输出 → 跳过，不渲染空行。
- _ 开头的键不渲染，留给内部字段（主题偏好 _sbkTheme）。
- persist: true 已删除，SBK.boot 遇到会删掉并告警。要存档显式调 SBK.store。

### 5.1 section

版面声明，不是数据字段。遇到 section 收口上一组、开新分组卡；首个 section 之前的字段直接进面板。组内没有字段就不产出这张卡。

### 5.2 十二种数据类型 + section

| type | 协议形态 | 渲染 |
| --- | --- | --- |
| bar | 84/100 或 72% | 标签 + 进度条 + 当前/上限 |
| num | 380 | 标签 + 数值，可带 unit |
| text | 任意一行 | 标签 + 一行文本 |
| tags | 中毒, 疲劳 | 一排 chip |
| entities | 苏九=61, 阿澈=25 | 每实体一行：名字 + 条 + 数值，上限取组内最大值或 max |
| path | 内城-东市-药铺 | 面包屑 |
| level | 炼气三层|120/300 | 上行等级名 + 右 120/300，下行 XP 条 |
| stats | 攻:12 防:8:破甲 敏:15 | 键:值 chip 网格，第三段进 tooltip |
| kvlist | 头:斗笠|身:麻衣:防御+2 | 竖排槽位：名，第三段进 tooltip |
| time | 第三日 黄昏 | 紧凑单行，首段弱化 |
| summary | 一段叙述 | 独立摘要块，保留换行 |
| turn | 3 / 第三幕 / 3/12 | 紧凑角标 |

time / summary / turn 只在显式写 type 时才用：协议不会自动推断，猜错是静默错显。

写了表外的 type 会告警并按 text 渲染，同一个坏名字只告警一次。

### 5.3 tone

bar 没写 tone 时按 key 推断：hp（血量/生命/体力…红）、mp（灵力/法力/魔力…蓝）、sp（精力/耐力/饱食…绿）、xp（经验/修为…金）。level 的经验条恒为 xp。

字段级 tone 优先于 group 级；写了 hp|mp|sp|xp 之外的值会告警并忽略。「体力」默认判 hp，战斗卡里当耐力用时显式写 tone:'sp'。

### 5.4 自定义控件

    SBK.ui.hud.type('星级', function (f) { return { t:'div', k:[...] } })

vnode 形状：{ t, c, s, x, k, on, oc }。hydrate() 走 DOM（on 生效），snapshot() 走字符串（oc 生效）；两条出口都要能点就同时给 on 与 oc。

## 6. 解析与存档

SBK.parse(text) -> { state, order, cleanedText, skipped } | null

- 无状态块返回 null；空块返回对象、state 为空。
- state[键] = { type, value, max?, unit?, raw }。
- cleanedText：移除状态块后的原文，用它把状态块从正文里藏掉。
- 配套：SBK.parse.pattern(cap)、SBK.parse.config({block})、SBK.parse.value(raw)、SBK.parse.wrap(body)。

SBK.store（没有自动存档）：

- save() / save(obj)：业务整文档；未显式给出的 _sbk* 内部键会保留。
- merge(obj)：顶层补丁。
- load()：同步，永不抛；没有存档返回 null。
- clear()、key(name)（1–64 字符，禁冒号）。
- 800ms 尾部合并队列；降级链 sdk.save → sdk.cache → 内存；本地按 18 次/60s 节流。
- _sbk 前缀是基座保留字段，别自己写。
- 切会话（switch）会清公开状态，只保留 _sbk*；按会话分档要自己 load + state.replace。

## 7. 场景规则与标记

- sceneRules 每项：scriptName、findRegex、replaceString、expectedMatches?、allowNonWhitelistTags?、dynamicTrigger?。
- dynamicTrigger 是可选注记，值为字符串或字符串数组（空串非法，空数组等同未标注）。它表示「这条可见规则由模型在运行时产出触发串」，构建/检查据此跳过该规则自己的 dead-rule WARN；它不进入 regex_scripts，不改变任何 error 或校验。示例：`cm-arch` 的 findRegex 匹配 `<档案变更>…</档案变更>`，而触发串只应出现在模型的回复里，可写 `"dynamicTrigger": "<档案变更>"`。只给确实由运行时触发的规则加注记；误标会掩盖真正永远不出现的死规则。
- markers 五个：css/core/ui/hud/boot，分别对应 {{sbk-css}} / {{sbk-core}} / {{sbk-ui}} / {{hud}} / {{sbk-boot}}。
- statusbar 只放 {{hud}}（200 字上限），真界面写在规则里。
- 功能栏是静态的：h_() 只在装载时跑一次，正则输入是 statusbar 字段自身，不随消息刷新。动态状态只能靠 JS 改 DOM。

## 8. 构建产物

build_sbk.py 产出一个 6 键 JSON：chatVersion=1、pageDepth=2、statusbar、beginning、personality、regex_scripts。

- 自动拆条：splitThreshold 默认 18000 UTF-16 单位，按完整 IIFE / 完整 CSS 规则边界装箱，保持顺序；单模块或最终规则超 18000 直接 ERROR。
- 所有正式产物剥注释；--force 不能绕过宿主 CSS 校验或 18000 门禁。
- 构建报告把规则数拆成「项目 / SBK 运行时」：项目规则来自 sceneRules，运行时规则由 SBK（css/core/ui/hud/boot 等）生成；例如项目规则 33 条、SBK 运行时 16 条时，total 为 49。build/check 的 `ruleCounts` 为 `{total, project, runtime}`；`mmd_project rules` 只列项目规则。
- 报告返回 `artifacts`（三个产物的项目内路径、字节数、sha256）和 `ruleDiff`（相对上次构建的 added / removed / changed / unchanged；`mmd_build diff=true` 额外给逐条 entries），同样写入 `.mmd/build.json`（不含 entries）。`problems` 用稳定 `origin` / `code` 分类错误，`origin=rules` 的 `rule-dead` / `rule-script-syntax` / `rule-size` 是排查重点；`checkProject(build=true)` 失败时记 `build-failed` 并合并这些 problems。
- 交付前跑 validate.py <out.json> --type regex --platform mmdsandbox，要求 0 错。
- 产物走分离式路线，导入创卡页「导入正则」；personality 导入页不读，要手工粘贴。
- 走 v2 整卡时：regex_scripts → data.extensions.regex_scripts、personality → data.description、世界书 → character_book。

## 9. 常见坑

1. 指望正则刷新功能栏。功能栏静态，动态值靠 JS 改 DOM。
2. 脚本顶层碰 DOM。作者脚本早于 DOM，顶层 querySelector 全是 null。
3. 挂 ready 做首屏。ready 最后到且不补发，挂 mount/done。
4. 用反引号包状态块。反引号里的 HTML 会原样成文本。
5. 自己 document.querySelector 查气泡内元素。用回调第二参 bubbleRoot + SBK.dom.inBubble。
6. 匹配式能匹配空串。empty-match 会让整条规则被撤销。
7. 匹配式写成语法错的 /…/。整条规则静默丢弃。
8. 快照产物太肥。单条规则输出预算 max(256KB, 输入×4)，超限整条回滚。
9. 写死颜色。一律 var(--chat-*)。
10. SVG 里挂 onclick。SVG 内 on* 被删，交互套 HTML 壳。
11. inline on* 里写 a[0]>1。]> 命中 SAFE_FOR_XML，整条属性被删。
12. 自写 data-*。净化器全删，用 class。

## 10. 给模型的输出约定（粘进 personality）

不要用反引号包它。

    【状态输出格式】
    每一轮回复的最末尾，都必须附上一个状态块，格式如下：

    [状态]
    体力: 当前值/上限
    灵力: 当前值/上限
    境界: 境界名|当前经验/升级所需
    银钱: 整数
    装备: 槽位:名|槽位:名:说明
    属性: 攻:数 防:数:说明 敏:数
    位置: 大区-中区-小地点
    好感: 角色名=数值, 角色名=数值
    标记: 词, 词
    [/状态]

标签名要与 protocolTag 一致；schema 里声明的 key 必须能在模型输出里找到，否则面板没数据。
## 11. 改已有卡：只碰一条规则

大卡的 sbk.config.json 可以到几百 KB，几十条 sceneRules 里每条都嵌着 <style>/<script>。不要整份读出再手写 JSON 字符串扫描，转义错一个字符就是整条规则静默失效。

插件工具面：

    mmd_project(action="rules", slug=...)
    → [{ scriptName, bytes, kind, source, file, findRegex, expectedMatches }]

    mmd_project(action="rule", slug=..., name="cm-char-b")
    → { scriptName, findRegex, replaceString, bytes, source, file }

    mmd_project(action="patch_rule", slug=..., name="cm-char-b", replaceString="<script>…</script>")
    → 文件型规则写 src/rules/<name>.js；内联型规则改 sbk.config.json

- patch_rule 写前会编译每条 <script>；语法错直接拒绝，并给出行号。
- 规则名必须唯一；重复名先改名。
- 只改 replaceString，findRegex / expectedMatches 保持不变。
- 文件型规则可以直接用普通文件工具改 src/rules/ 下的文件，适合 git diff。

推荐的新形状：

    src/rules/cm-char-b.js      ← 作者脚本本体，纯文本，无 JSON 转义
    src/sbk.config.json         ← { scriptName: "cm-char-b", findRegex: "…", replaceString: "@file:rules/cm-char-b.js" }

构建时按 src/ 相对路径读入；路径越出项目会直接报错。小规则（几十行以内）继续内联没问题；超过 2–4 KB 或含完整 <script>/<style> 的，放 src/rules/ 更稳。
