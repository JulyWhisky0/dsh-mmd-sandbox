# 路线图

本项目从 **0.1.0** 重新整理起点，按「平台实务需求 → 工程结构模块化 → 工作台翻新与交付体验」分阶段演进。

## 0.1.0 已完成

- **项目与构建引擎**：`mmd_init`、`mmd_project`、`mmd_build`、`mmd_check`（含 `publish=true` 公开字数与 v3.5 合规门禁、`[data-host]` 宿主 CSS 校验）、`mmd_worldbook`、`mmd_asset`、`mmd_content`（Schema-only 内容库 + 视图注入）。
- **平台契约 `1.3.0`**：对齐最新 MMD 沙盒文档，覆盖 **34 个 SDK 能力 / 12 个顶层键**（含 `sdk.chrome.favorite/share/comments/back`）、21 个 `[data-host]` 开放弹窗根与状态变量防御告警（`<abc_vars>` / `varSchema` / 世界书未知扩展字段保留）。
- **发布信息与开场选项（`mmd_publish` + 工作台「发布信息」页签）**：管理 `src/publish.json`（标题与简介各 ≤140 字符、53 个官方 v3.5 分区与六大敏感分区高亮、NSFW 默认 / SFW 隔离提醒、自定义标签、原创属性、本地封面上传/拖拽 `src/cover.<ext>` 与最多 5 条「开场选项」），提供 MMD 首页暗色卡片实时预览与一键复制发布清单。
- **v2 整卡导出（`mmd_export` + 工作台一键导出）**：零 npm 依赖打包 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`（写入 `alternate_greetings`、保留世界书未知扩展字段，自动将本地 JPEG / WebP / GIF 首帧转码为静态 PNG 写入整卡并做往返自检）。
- **沙盒隔离预览与 UI 测试**：CSP `sandbox` 隔离预览 + 封面即背景（桌面平铺 / 手机铺满）+ 顶栏圆形头像与真实标题 + 真实 `role-intro` 简介与真实「开场选项」chips + 预览顶栏 **「桌面 / 手机 390」** 视口切换；内置零依赖本机 Chromium CDP 测试（`mmd_ui_test`）。
- **SBK 运行时与按需装配**：支持 `assets: "auto"` 与显式模块白名单、依赖闭包补齐、构建期自动补缺与裁剪。
- **工程结构模块化拆分**：
  - 后端引擎已拆分为 [helpers.mjs](../lib/engine/helpers.mjs)、[artwork.mjs](../lib/engine/artwork.mjs)、[content-ops.mjs](../lib/engine/content-ops.mjs)、[build-check.mjs](../lib/engine/build-check.mjs)、[preview.mjs](../lib/engine/preview.mjs)、[publish.mjs](../lib/engine/publish.mjs)、[export-card.mjs](../lib/engine/export-card.mjs)、[worldbook.mjs](../lib/engine/worldbook.mjs)、[whitelist.mjs](../lib/engine/whitelist.mjs) 与精简入口 [project.mjs](../lib/engine/project.mjs)。
  - 工作台前端已拆分为零构建原生 ES 模块：[app.js](../lib/web/app.js)（壳层与路由）+ [lib/web/modules/](../lib/web/modules/)（`core.js` / `overview.js` / `publish.js` / `editors.js` / `content.js` / `assets.js`），由服务端统一注入会话 token 鉴权。
- **工作台前端极简翻新重构**：
  - **全局壳层与动线**：按创作与交付动线重排 9 个页签（`概览 · 发布信息 · 人设 · 开场白 · 世界书 · 内容数据 · 资产 · 规则 · 文件`），左侧栏精简为单行项目列表与折叠式工作区路径输入，顶栏收窄为单行紧凑标题与当前页签未保存圆点提示。
  - **各页签深度减负**：概览页去除冗余半屏预览 iframe、整合封面缩略图与可点击跳转指标/诊断行；发布信息页将封面选图收进弹窗、开场选项改为极简编号列表、发布合规门禁移至右侧常驻预览卡下方；人设页新增左侧 `<标签>` 章节大纲导航与阅读列宽切换；世界书页支持蓝灯/绿灯/停用筛选、三态触发切换、Tag-Chip 关键词编辑与折叠高级注入参数；资产页新增栏收窄为单行速填条；规则页与文件页支持自动选中首项、规则类型筛选与顶部 `findRegex` 一键复制条。

## 下一步计划

### 1. 交付体验与平台能力跟进
- **宿主弹窗换肤模板（`[data-host]`）**：在工作台与模板中提供 21 个开放根的平铺 CSS 换肤脚手架与交互预览。
- **平台状态变量跟进**：待 MMD 官方公布 `sdk.vars` / `vars:change` 完整签名与导入字段后，接入契约、校验与本地预览仿真。

## 明确不做

- **固定业务内容表**：插件不内置固定的「角色/杂项」业务表，由各卡用 Schema 自主定义。
- **生图与本地资产托管**：不生图、不保存本地 `assets/`，卡片资产一律使用外链或 data URL（仅封面图支持本地 `src/cover.<ext>`）。
- **非沙盒旧页支持**：本插件专注 MMD 新版沙盒聊天页（`chatVersion: 1`），不混入旧版同层/旧版原生兼容逻辑。
