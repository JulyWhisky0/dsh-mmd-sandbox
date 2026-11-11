# 一个完整例子：功能栏血条 + 气泡按钮填字

> 从 `SKILL.md` 搬出来的：**例子是按需材料**，写卡时再看。
> 三条规则：`hud` 出 HTML、`hud-css` 出样式、`kit` 只放脚本。

```json
{
  "chatVersion": 1,
  "pageDepth": 2,
  "statusbar": "{{hud}}",
  "beginning": "雨还在下。林澈把伞往 {{user}} 那边偏了偏，「到了。」{{intro}}",
  "personality": "<角色设定 名字：林澈>\n<基本信息>\n- 身份：夜间便利店店员\n</基本信息>\n<与{{user}}的关系>\n林澈把{{user}}视为熟悉的常客。\n</与{{user}}的关系>\n<说话方式>\n林澈说话短，不爱解释。\n</说话方式>\n<输出格式>\n若本回合涉及身体状态，在段末另起一行写「血量：数字」（0-100）。\n</输出格式>\n</角色设定>",
  "regex_scripts": [
    { "id": -1, "scriptName": "hud", "findRegex": "{{hud}}", "replaceString": "<div class=\"eg-hud\">血量 <span class=\"eg-bar\" style=\"width:70%\"></span></div>" },
    { "id": -2, "scriptName": "hud-style", "findRegex": "{{eg-style}}", "replaceString": "<style>\n.eg-hud{position:sticky;top:0;padding:6px 10px;font-size:13px;color:var(--chat-text);background:var(--chat-surface);border-bottom:1px solid var(--chat-border)}\n.eg-bar{display:inline-block;height:8px;width:0;border-radius:4px;background:var(--chat-accent)}\n</style>" },
    { "id": -3, "scriptName": "intro", "findRegex": "{{intro}}", "replaceString": "<button class=\"eg-tap\">打个招呼</button>" },
    { "id": -4, "scriptName": "kit", "findRegex": "{{eg-kit}}", "replaceString": "<script>\nsdk.on('message:mount', function () {\n  var btn = document.querySelector('.eg-tap');\n  if (!btn) return;\n  btn.addEventListener('click', function () {\n    sdk.input.set('你好');\n  });\n});\n<\/script>" }
  ]
}
```

几处是刻意的：

- `hud-style` 与 `kit` 的匹配式（`{{eg-style}}` / `{{eg-kit}}`）故意谁都不引用 —— `<style>` 和 `<script>` 装卡时就被抽走，不需要被匹配到
- `intro` 出的是可见 HTML，所以 `{{intro}}` 必须出现在 `beginning` 里
- JSON 字符串里 `</script>` 写成 `<\/script>`，避免宿主页面提前截断

例子的**结构**照抄，**文案**别照抄：人设、`beginning`、按钮文字、class 前缀都按这次的需求改写。
不要套用创卡页那套占位人设。
