# Contributing to `dsh-mmd-sandbox`

感谢关注并参与 `dsh-mmd-sandbox` 的开发！

## 本地开发环境

- **Node.js ≥ 22**（运行完整 `tests/ui.test.mjs` 需要全局 `WebSocket`）
- **Python 3**（供 `lib/vendor/build_sbk.py`、`validate.py`、`build-preview.py` 使用）
- **Chromium 内核浏览器**（Edge / Chrome / Chromium，用于跑 `tests/ui.test.mjs`；可通过 `MMD_BROWSER_PATH` 指定）

克隆仓库后无需安装第三方 npm 依赖（零 runtime dependencies）：

```bash
git clone https://github.com/JulyWhisky0/dsh-mmd-sandbox.git
cd dsh-mmd-sandbox
npm test
npm run check:public
```

## 目录说明

- `lib/engine/` — 项目脚手架、构建、静态检查、世界书、资产表、Schema 内容库、发布门禁、v2 导出、宿主换肤校验
- `lib/vendor/` — Python 构建器、校验器、预览生成器与 SBK 3.0 36 模块运行时（`lib/vendor/sbk/`）
- `lib/web/` — 本地回环可视化工作台服务与前端页面
- `lib/mcp.mjs` / `lib/mcp-app.mjs` — 通用 Stdio MCP Server 与 SEP-1865 MCP App 壳
- `lib/index.js` / `lib/client.js` — DeepSeek Harness（DSH）插件适配层
- `lib/skills/mmd-sandbox-dev/` — 自包含开发 Skill 与 `references/` 专题文档
- `templates/` — 新卡脚手架与 `[data-host]` 宿主换肤模板
- `tests/` — 基于 `node:test` 的单元测试、Web API 测试、CDP UI 测试与 MCP 协议测试

## 提交前必检清单

1. **运行全量测试**：`npm test` 全部通过（无失败、无跳过）。
2. **检查无本机路径泄露**：`npm run check:public` 返回 `check-public-tree: clean`。
3. **验证发包内容**：`npm pack --dry-run` 确认不含临时文件或构建垃圾。
4. **SBK 运行时约束**：修改 `lib/vendor/sbk/*.js` 时，确保单文件剥注释并包裹 `<script>` 后仍满足 `≤ 18,000` 字符的硬预算且通过 `node --check`。
5. **Skill 与文档同步**：如果修改了工具参数、SBK 配置字段或宿主换肤约定，请同步更新 `lib/skills/mmd-sandbox-dev/` 与 `docs/`。

## Pull Request 规范

- 保持改动聚焦：一个 PR 解决一个明确问题或特性。
- 为新增逻辑或 Bug 修复补充对应的 `node:test` 用例。
- 不要提交任何真实的 token、Cookie、个人本机绝对路径或未授权素材。
