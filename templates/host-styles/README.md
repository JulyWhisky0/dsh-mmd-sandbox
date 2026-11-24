# 宿主弹窗换肤模板（`[data-host]`）

面向 MMD 新版沙盒聊天页（`chatVersion: 1`）的受控静态 CSS 换肤脚手架，可挂载至 `src/sbk.config.json` 的 `hostStyles` 字段（如 `["styles/host.css"]`）。

## 模板一览

- [core.css](core.css) — 精简核心版：覆盖日常最常打开的 9 个宿主弹窗（会话、模型、人设、对话设置、消息编辑、总结记忆及确认层）。
- [all-21.css](all-21.css) — 完整 21 根分组版：覆盖平台全部 21 个开放 `[data-host]` 根，按业务场景分为 6 组。

## 平台过滤硬边界

1. 每条规则的选择器必须以精确开放的 `[data-host="…"]` 开头，仅允许后代选择器与 `@media`。
2. 必须写成**平铺 CSS**：禁止原生 CSS 嵌套（`&` 或嵌套 `{}`），禁止 `url()`，避免 `:has()`。
3. `summary` 根直接挂在 `.summary-sheet` 上（写 `[data-host="summary"]`，不要写 `[data-host="summary"] .summary-sheet`）；`summary-confirm` 与 `persona-confirm` 属于树外确认层，需独立换肤。
4. 以下 5 个平台区域明确**未开放**，不会生效且会被静态门禁拦截：`recharge`、`sdk-prompt`、`sandbox-lost`、`boot-loading`、`login`。
