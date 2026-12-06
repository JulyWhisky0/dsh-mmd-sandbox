# 场景规则、正则引擎与长度契约

沙盒界面（HTML、`<style>`、`<script>`）全部通过场景规则的 `replaceString` 装入。本文自包含 6 键导入结构、平台技术长度契约、正则引擎语义、常见规则写法、外置拆分与试跑诊断。

---

## 1. 6 键导入 JSON 与平台技术长度契约

导入正则 JSON 顶层恰好 **6 键**：`chatVersion`、`pageDepth`、`statusbar`、`beginning`、`personality`、`regex_scripts`。出现 `worldbook` / `entries` / `role` / `presentation` 等判 ERROR；`regex_scripts` 为空且 `personality` 空白判 ERROR。

| 项 | 上限 / 要求 | 超出后果 |
| --- | --- | --- |
| `chatVersion` | 必须 `1` | 非新版聊天页，SDK 与 `data-*` 全失效 |
| `pageDepth` | 固定 `2` | 新页不实现，非 2 判 WARN |
| 角色名称 | 20 字 | 平台 UI 限制 |
| `statusbar` | 200 字 | ERROR |
| `beginning` | ≤4000 字 | 平台导入静默截断（公开发布另有 ≥200 下限） |
| `personality` | ≤10000 字 | ERROR |
| `scriptName` | UI 20 / 源码 200 | 交付按 20 |
| `findRegex` | UI 1000 / 源码 4096 | 交付按 1000 |
| `replaceString` | 导入 100000 / 编辑器 20000 | 编辑器超限静默拒绝保存整条修改（构建按 18000 留余量） |
| `imageUrl` | 2048 字 | 静默截断 |
| `regex_scripts` | 130 条 | ERROR，导入截断 |
| 世界书标题 / 单条正文 | 标题 ≤20 字 / 正文 ≤3000 字 | 标题超限 WARN；正文超限 ERROR |

公开发布审核门槛（如固定传输 2000–15000）与分区合规见 [compliance.md](compliance.md)。

---

## 2. 单条规则与正则引擎机制

一条规则恰好 **4 个字段**：`id`（负数，导入重编号）、`scriptName`、`findRegex`、`replaceString`。多字段 WARN，缺字段 ERROR。

### 2.1 匹配式形态

- `/pattern/flags` 为正则，合法 flags 仅 `gimsuy`，缺 `g` 自动补 → 总是全文替换。
- 其余非空串按字面量转义并全文替换；交付统一写 `/…/`，校验器对裸字面量出 WARN。
- 写成 `/…/` 但语法错 → 整条规则静默丢弃，不降级成字面量。
- **匹配式不可重复**：规则按顺序跑，前一条换完全文后，后一条同串永不命中（ERROR）。
- `scriptName` 加 `__` 前缀则整条被丢弃，可临时停用。

### 2.2 替换内容动态取值

- `$1`、`$2`：捕获组。
- `$名字`：第一个捕获组形如 `血量::10;;金币::3` 时取 `10`；匹配式为 `/\$([a-zA-Z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*)/g`（中英文均支持），`$1` 必须同时含 `::` 与 `;;` 才解析。
- `{{random:甲::乙::丙}}`：均匀随机，不支持权重与嵌套；选项内可用 `$1`。

### 2.3 触发链、输出预算与常见禁令

- **触发链**：可见 HTML 的匹配式必须能在 `statusbar` / `beginning` / 前序规则 `replaceString` 里找到，否则永不出现（WARN）。纯 `<style>`/`<script>` 规则故意不引用，但仍须写 slash 形态且**绝不能匹配空串**。
- **输出预算**：单条规则预算 `max(262144, 输入长度 × 4)`，按所有命中的输出之和累计；超限整条静默回滚，只在调试面板留一行。三种告警：`replacement-alone`（替换文本自身超限）、`volume`（命中次数 × 输出累计超限）、`empty-match`（匹配式命中空串，每个字符位插一次）。
- **防空串**：量词用 `+` 不用 `*`，可选组不放最外层；`/(?!)/` 恒失败且不触发 `empty-match`，可作「永不匹配」安全写法。
- **常见禁令**：`findRegex` 别含 HTML 标签或独立保留字 `html` / `head` / `body` / `css`；别写太松（规则对每条 AI 消息生效）；JSON 字符串里 `</script>` 须写成 `<\/script>`。

---

## 3. 起手结构与常见写法模式

起手分工：`hud`（`/{{hud}}/` → 功能栏可见 UI 或宿主容器）、`卡名-style`（纯 `<style>`）、`卡名-kit`（纯 `<script>`），新增可见 UI 各成独立规则。

**状态面板外壳（SBK 3.0 默认，兼容 `<状态>` / `[状态]` / `【状态】`）**：

```text
scriptName: mmd-snap
findRegex: /[<\[【]\s*状态\s*[>\]】]([\s\S]*?)[<\[【]\s*[\/／]\s*状态\s*[>\]】]/g
replaceString: <div class="sbk-snap sbk-card sbk-pre sbk-snap--raw">$1</div>
```

**选项栏外壳**：

```text
findRegex: /[<\[【]\s*选项\s*[>\]】]([\s\S]*?)[<\[【]\s*[\/／]\s*选项\s*[>\]】]/g
replaceString: <div class="my-options">$1</div>
```

**纯样式 / 纯脚本**（JSON 内 `</script>` 写成 `<\/script>`）：

```text
findRegex: /mycard-style/
replaceString: <style>[data-chat="root"]{…}</style>

findRegex: /mycard-kit/
replaceString: <script>(function(){ if(window.__MYCARD__) return; window.__MYCARD__=1; … })();<\/script>
```

**外置大规则文件（`@file:`）**：

- 规则较大时把正文放到 `src/rules/<name>.js`（或 `.css`/`.html`/`.txt`），配置写 `"replaceString": "@file:rules/<name>.js"`，免去 JSON 字符串转义。
- **注意**：外置 `.css` 规则文件必须将全部样式包在 `<style>…</style>` 内，落在 `</style>` 之后的任何文本都会被当作可见正文并触发 `rule-dead` 告警。

**图片与宿主换肤边界**：

- 构建不自动生成 `{{art:名}}` 规则；正文插图按需用 `mmd_asset(action="rule")` 拿候选，或在规则内写 `<img src="{{asset:名}}">`。
- `[data-host]` 宿主弹窗换肤不塞进内联 `sceneRules`，统一走 `mmd_host_style` + `sbk.config.json` 的 `hostStyles`。

---

## 4. 拆条与编辑工具

- **单条 18000 余量与工具面**：`replaceString` 超过 18000 UTF-16 即按完整 IIFE 或完整 CSS 规则边界拆条，不从函数中间截断。`mmd_project(action="rules"|"rule"|"patch_rule"|"put_rule")` 直接返回 `limit: 18000` 与 `remaining`（UTF-16 余量）；`mmd_build` / `mmd_check` 默认返回 `ruleSizes`（含 `max`、`nearLimit`、`statusbar` 容量及 Top 10 条大小与余量，传 `verbose=true` 返回全量明细；即使因超 18000 构建失败也会返回项目规则大小）。`nearLimit` 中 ≥15000 字符的项目规则会附 `topLevel`（顶层 `function` / `var` / `const` 名与各自字符数，按体积降序，最多 10 项），用于判断先外置哪一段。
- **statusbar 200 字符容量**：`ruleSizes.statusbar` 与 `mmd_check` 的 `statusbar-capacity` 检查给出 `chars` / `limit` / `remaining` / `placeholders` / `ruleCount`；超限时构建失败并列出当前规则数。占位符名越短越省字符；statusbar 已满时，新规则可由已有规则的 `replaceString` 链式触发（官方认可的触发方式），不必再占 `{{token}}`。
- **规则编辑工具**：优先用 `mmd_project`（避免手改 JSON 转义）：
  - `put_rule`：新增或更新规则；`external=true` 自动外置到 `src/rules/`；支持 `index` / `before` / `after` 确定性排序；写前执行 V8 语法编译校验（拒绝语法错误与 `<script type="module">`）。
  - `patch_rule` / `delete_rule`：局部修补或删除规则。
- **动态触发断言**：仅当触发串确由模型运行时产出时才在 `sceneRules` 上声明 `dynamicTrigger`（跳过该条 `rule-dead` WARN），切勿误标掩盖真死规则。

---

## 5. 规则样例试跑（`test_rule`）

改完规则可直接喂样例验证命中与替换，无需先构建整卡：

```text
mmd_project(action="test_rule", slug="rainy-store", name="rain-options", text="<选项>\n一、推门\n</选项>")
```

- `findRegex` 解析与构建器一致：`/body/flags` 缺 `g` 自动补，裸字面量按字面转义。
- 返回匹配区间、捕获组、命名组、`matchCount`、`changed`、`replacedLength`、前 600 字 `replacedPreview`（完整替换传 `includeReplaced=true`）及 `matchesExpected`（当传入 `expectedMatches`）。
- 最多列 20 条匹配（`matchesTruncated`），完整替换截断 20000 字（`replacedTruncated`），输入上限 100000 字；纯只读不落盘，`dynamicTrigger` 规则同样可试跑。

---

## 6. 规则静态诊断

构建与门禁（`mmd_build` / `mmd_check`）将规则问题归入 `origin=rules`：

| `code` | 含义 |
| --- | --- |
| `rule-dead` | 会产出可见内容但触发串无处命中 |
| `rule-script-syntax` | V8 编译 `<script>` 失败（带规则名与行号）或使用了 `<script type="module">` |
| `rule-size` | 单条 `replaceString` 或模块超限（`mmd_build`/`mmd_check` 同步返回 `ruleSizes`） |
| `statusbar-token-unmatched` | `statusbar` 中的 `{{...}}` 标记没有任何规则匹配（会原样露在功能栏） |
| `host-css-*` | `[data-host]` 宿主换肤平铺 CSS 违规 |
| `rule-problem` | 其他规则结构、正则或白名单错误 |

排查规则变更影响时用 `mmd_build(slug, diff=true)` 查看 `ruleDiff` 逐条明细。
