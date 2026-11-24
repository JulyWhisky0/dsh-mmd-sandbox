# 正则交付

沙盒的界面几乎都靠正则规则装入：HTML、style、script 都写在规则的替换内容里。

## 1. 导入 JSON（6 键）

顶层恰好 6 键：

    {
      "chatVersion": 1,
      "pageDepth": 2,
      "statusbar": "{{hud}}",
      "beginning": "…",
      "personality": "…",
      "regex_scripts": [
        { "id": -1, "scriptName": "hud", "findRegex": "/{{hud}}/", "replaceString": "<div class=\"my-hud\">…</div>" }
      ]
    }

- chatVersion 必须 1；pageDepth 固定 2。
- statusbar ≤200 字；beginning ≤4000 字；personality ≤10000 字。
- regex_scripts ≤130 条；空数组且 personality 空白 → ERROR。
- 顶层出现 worldbook / entries / characterBook / role 等 → ERROR。
- 这份 JSON 走创卡页「导入正则」。personality 导入页不读，要手工粘贴；走 v2 整卡则把 regex_scripts 放进 data.extensions.regex_scripts、personality 放进 data.description。

## 2. 单条规则

    { "id": -1, "scriptName": "hud", "findRegex": "/{{hud}}/", "replaceString": "..." }

| 字段 | 约束 |
| --- | --- |
| id | 必须是负数；导入时重编号 |
| scriptName | UI 显示 20 字；按 20 写 |
| findRegex | UI 显示 1000 字；按 1000 写；统一 slash 形态 |
| replaceString | 编辑器 20000 硬上限；构建按 18000 留余量 |

- 多字段 WARN，缺字段 ERROR。
- 名称加 __ 前缀，整条规则被丢弃，可临时停用。

## 3. 起手规则

1. **hud**：/{{hud}}/ → 功能栏可见 UI 或宿主容器。
2. **卡名-style**：/卡名-style/ → 只放 <style>，谁都不引用。
3. **卡名-kit**：/卡名-kit/ → 只放 <script>，谁都不引用。

每块新增可见 UI 再各开一条，触发串接进 statusbar 或 beginning。

## 4. 触发链

可见 HTML 的匹配式必须能在 statusbar / beginning / 另一条 replaceString 里找到，否则页面上永不出现。

- 只放 style/script 的规则故意不引用；匹配式仍要 slash 形态，且绝不能匹配空串。
- 状态块匹配式：/\[状态\]([\s\S]*?)\[\/状态\]/g
- 选项块匹配式：/\[选项\]([\s\S]*?)\[\/选项\]/g

## 5. 替换内容写法

- JSON 字符串里的双引号要转义；换行写 \n。
- </script> 必须写成 <\/script>，否则宿主页提前截断。
- 要真渲染的 HTML 不要用反引号包住；反引号里的内容会原样成文本。
- 不要写自写 data-*、aria-*、role；用 class。
- 属性值里避免 ]> 与 -->；比较运算符两侧留空格。
- SVG 内不要挂 on*，交互套 HTML 壳。
- 颜色用 var(--chat-*)，不要写死。

## 6. 常见模式

**状态面板外壳**（SBK）：

    scriptName: sbk-snap
    findRegex: /\[状态\]([\s\S]*?)\[\/状态\]/g
    replaceString: <div class="sbk-snap sbk-card sbk-pre sbk-snap--raw">$1</div>

**选项栏**：

    findRegex: /\[选项\]([\s\S]*?)\[\/选项\]/g
    replaceString: <div class="my-options">$1</div>

再由脚本或 Markdown 把内部行渲染成按钮。要可点击，按钮必须挂 HTML 壳，事件在 message:mount 里绑定。

**只放样式**：

    findRegex: /mycard-style/
    replaceString: <style>[data-chat="root"]{…}</style>

**只放脚本**：

    findRegex: /mycard-kit/
    replaceString: <script>(function(){ if(window.__MYCARD__) return; window.__MYCARD__=1; … })();<\/script>

**图片资产**：build 不生成任何 `{{art:名}}` 规则。需要正文图片时，用 `mmd_asset(action="rule", name=...)` 拿候选规则写进 `sceneRules`；不想用标记就直接写 `<img src="地址">`。见 artwork.md。

**宿主弹窗换肤（`[data-host]`）**：不要把整套宿主 CSS 塞进内联 `sceneRules`，改用 `mmd_host_style` 管理 `src/styles/*.css` 并挂到 `sbk.config.json` 的 `hostStyles`，构建期会自动校验并生成独立 `sbk-host-css` 规则（见 `platform.md` §8.5 与 `sbk.md` §6）。

**外置脚本 / CSS**：单条 replaceString 太大时，把正文放到 `src/rules/<name>.js`（或 .css/.html），配置里写 `"replaceString": "@file:rules/<name>.js"`。构建时按 `src/` 相对路径读入；这样改脚本不用在几百 KB 的 JSON 里做字符串转义。注意外置 `.css` 规则文件必须把全部样式包在 `<style>…</style>` 内，任何落在 `</style>` 之后的文本都会被视作可见正文并触发 `rule-dead` 告警。

## 7. 预算与拆条

- 单条规则输出预算 max(262144, 输入长度×4)，按所有命中的输出之和累计；超限整条静默回滚。
- 单条 replaceString 超过 18000 就拆：按完整 IIFE / 完整 CSS 规则边界拆，不要从函数中间切。
- 匹配式不能匹配空串：量词用 + 不用 *，可选组不要放最外层。
- 匹配式不要写太松（比如只写一个「：」），规则对每条 AI 消息都生效。

## 8. 校验

交付门禁直接跑 `mmd_check(slug, build=true)`（内置 `validate.py`、V8 脚本编译与 `[data-host]` 平铺 CSS 检查），要求 0 error。`validate.py` 会查：6 键白名单、id 负数、字段长度、匹配式形态、重复匹配式、空串匹配、HTML 白名单、自写 `data-*`、禁止写法；插件额外用 V8 编译每条 `<script>` 块（不执行），语法错或 `<script type="module">` 会进 `scriptErrors` 并阻断构建与 `patch_rule`。

build / check 的统一 `problems` 里，规则问题归 `origin=rules`：`rule-dead`（会产出可见内容但匹配不到）、`rule-script-syntax`（带规则名与行号）、`rule-size`（单条或模块超限）、`host-css-*`（宿主换肤违规）、`rule-problem`（其他规则错误）。构建返回 `artifacts` 核对产物 sha256，`ruleDiff` 核对本次新增/删除/修改条目（`mmd_build diff=true` 展开逐条 `entries`）。

## 9. 规则样例试跑

改完一条规则，不必先构建整张卡，用 `mmd_project(action="test_rule")` 直接喂样例文本：

```text
mmd_project action=test_rule slug=rainy-store name=rain-options text="[选项]\n一、推门\n[/选项]"
```

- `findRegex` 按构建器同样的方式解析：`/body/flags` 或裸字面量；缺 `g` 自动补，裸字面量按字面转义。
- 返回匹配区间、捕获组、命名组、全量 `matchCount`、`changed`、`replacedLength` 与前 600 字 `replacedPreview`（需要完整替换文本时传 `includeReplaced=true`），以及声明了 `expectedMatches` 时的 `matchesExpected`。
- 匹配最多列 20 条（`matchesTruncated`），完整替换结果最多 20000 字符（`replacedTruncated`），输入上限 100000 字符。
- 只读：不改 `regex.json`、不改配置、不写任何文件。规则不存在或正则非法返回统一错误信封。

先在小样上确认命中和 `$1` / 命名组替换，再构建完整卡；`dynamicTrigger` 规则的运行时触发串也可以这样试。
