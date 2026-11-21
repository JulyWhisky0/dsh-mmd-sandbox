# 路线图

本项目从 **0.1.0** 重新整理起点，后续按「平台实务需求 → 工程质量 → 创作体验」分阶段演进。

## 0.1.0 当前进展

已完成的核心能力与工作台升级：

- **项目与构建引擎**：`mmd_init`、`mmd_project`、`mmd_build`、`mmd_check`（含 `publish=true` 公开字数与合规门禁、`[data-host]` 宿主 CSS 校验）、`mmd_worldbook`、`mmd_asset`、`mmd_content`（Schema-only 内容库 + 视图注入）。
- **发布信息与合规门禁（`mmd_publish` + 工作台「发布信息」页签）**：管理 `src/publish.json`（标题与简介各 ≤140 字符、53 个官方 v3.5 分区、六大敏感分区高亮、NSFW 默认 / SFW 隔离提醒、自定义标签与原创属性），工作台提供 MMD 首页暗色卡片两行/三行实时截断预览与一键复制发布清单。
- **v2 整卡导出（`mmd_export` + 工作台一键导出）**：纯 Node 打包 `.mmd/card-v2.json` 与嵌入 `chara` tEXt 块的 `.mmd/card-v2.png`（内置 PNG 往返解码自检）。
- **引擎模块拆分起点**：拆出 [lib/engine/whitelist.mjs](../lib/engine/whitelist.mjs)（前后端单一白名单真源）、[lib/engine/publish.mjs](../lib/engine/publish.mjs)、[lib/engine/export-card.mjs](../lib/engine/export-card.mjs) 与 [lib/engine/worldbook.mjs](../lib/engine/worldbook.mjs)。
- **SBK 运行时与按需装配**：支持 `assets: "auto"` 与显式模块白名单、依赖闭包补齐、构建期自动补缺与裁剪。
- **预览与 UI 测试**：隔离沙盒预览（CSP `sandbox` + 内存 storage shim + 失败 409 拦截）与零依赖本机 Chromium CDP 测试（`mmd_ui_test`）。
- **浏览器工作台**：9 个页签覆盖概览、发布信息、人设、开场白、世界书、内容数据、规则、文件与资产（含显式资产组 `groups` 可视化编排）。
- **内置 Skill（`mmd-sandbox-dev`）**：对接 MMD 新版沙盒契约（含 21 个 `[data-host]` 弹窗根）、v3.5 公开发布合规与 NSFW/SFW 分区规范、E1–E5 验收证据分级。

## 下一步计划

### 1. 工程结构持续拆分
- 继续拆分 [lib/engine/project.mjs](../lib/engine/project.mjs) 剩余大块（构建、检查、预览、资产、内容）。
- 拆分 [lib/web/app.js](../lib/web/app.js) 为独立 ES 模块（壳层、发布信息、编辑器、世界书、内容库、资产、规则）。

### 2. 平台能力跟进与交付体验
- **审阅交付区**：为非技术创作者一键生成易读的审阅稿与交付说明清单（含 E1–E5 实际验证状态）。
- **宿主弹窗换肤模板**：在工作台与模板中提供 `[data-host]` 换肤规则脚手架与交互预览。
- **平台状态变量跟进**：待 MMD 官方公布 `sdk.vars` / `vars:change` 完整签名与导入字段后，接入契约、校验与本地预览仿真。

## 明确不做

- **固定业务内容表**：插件不内置固定的「角色/杂项」业务表，由各卡用 Schema 自主定义。
- **生图与本地资产托管**：不生图、不保存本地 `assets/`，卡片资产一律使用外链或 data URL。
- **非沙盒旧页支持**：本插件专注 MMD 新版沙盒聊天页（`chatVersion: 1`），不混入旧版同层/旧版原生兼容逻辑。
