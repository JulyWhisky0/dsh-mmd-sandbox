# 常见问题与排错

## 宿主与工作台加载

### 会话里没有「MMD 沙盒」标签，或 `mmd_*` 工具消失
1. 确认 DSH profile 的 `package.json` 中同时配置了 `dependencies["dsh-mmd-sandbox"]` 与 `dsh.profile.bundles`。
2. 在 profile 目录重跑 `pnpm install --no-frozen-lockfile`。
3. 完全重启 DSH（插件后端在启动时加载，刷新网页不会重载）。
4. 若工具仍缺失，检查 DSH 启动日志中插件 `apply` 阶段是否有报错。

### 工作台白底无样式或一直停在「正在读取项目…」
- 通常是静态资源或 API 请求返回 `401`（例如重启 DSH 后页面仍持旧 token）。
- 刷新工作台页面或重新打开 `/mmd/` 获取新 token；排查时在浏览器开发者工具 Network 确认 `app.css` / `app.js` 状态码。

### 工作台项目列表为空
- 确认左下角工作区下拉框选中的是目标目录。
- 项目必须放在 `<workspace>/projects/<slug>/` 下，且目录内包含合法的 `project.json`。

### MMD 标签内没有聊天输入框
- 预期行为：MMD 标签是全屏工作台，普通输入栏会隐藏，审批与计划确认仍保留；切回「对话」标签即可聊天。

### `/` 菜单里找不到内置技能
- 在输入框输入 `/mmd` 过滤，插件注册的技能名为 `mmd-sandbox-dev`。

---

## 构建与静态检查

### 找不到 Python
- 插件自动探测 `py -3`、`python3`、`python`。请安装 Python 3 并确保命令在 `PATH` 中。

### 如何阅读 `problems`
构建与检查统一返回 `problems` 数组（`level` / `origin` / `code` / `message`，可选 `rule` / `line`），自动化应按 `origin + code` 判断：

| `origin` / `code` | 原因与处理 |
| --- | --- |
| `rules` / `rule-script-syntax` | 某条规则的 `<script>` 语法错误，或使用了 `<script type="module">`（平台仅按经典脚本执行，不支持 `import`/`export`）。用 `mmd_project(action="rule")` 定位修改。 |
| `rules` / `rule-dead` | 可见规则的触发串未出现在开场白、状态栏或前序规则输出中。若确为模型运行期吐出的标记，在 `sceneRules` 对应项加 `"dynamicTrigger": "<标记>"` 仅抑制该条 WARN。 |
| `rules` / `statusbar-token-unmatched` | `statusbar` 中的 `{{...}}` 标记没有任何规则匹配，功能栏会原样露出占位符；补充对应规则或从 `statusbar` 移除。 |
| `sbk` / `双模一致性`（`protocolTag` 未命中） | 若自研卡或纯文字卡不使用 `<状态>` 协议块，在 `modes.status=false`、`modes.pinned=false` 下设 `"protocolTag": null` 即可消除告警。 |
| `rules` / `host-css-*` | `[data-host]` 宿主换肤 CSS 触发过滤门禁（非开放根、含 `url()`、原生嵌套、`:has()` 或裸父页选择器）。用 `mmd_host_style(action="validate")` 定位行号修复。 |
| `assets` / `asset-json-invalid` | `src/artwork.json` JSON 损坏。构建已终止且保留旧产物，修复 JSON 后重跑。 |
| `assets` / `asset-ref` / `asset-problem` | `@资产名` 或 `{{asset:名}}` 指向不存在的资产，或资产组配置非法。 |
| `schema` / `content-schema`、`content` / `content` | 内容库 schema 或数据校验失败（`content-view-unused` 表示 `views` 未被 `inject` 引用，`content-inject-duplicate` 表示同一规则被多条 `inject` 覆盖）。 |
| `project` / `worldbook-content-size` | 世界书单条正文超过 3000 字符，拆条处理。 |
| `project` / `publish-transmission` / `publish-beginning` | 开启 `publish=true` 时，固定传输字符不在 2000–15000 范围或开场白不足 200 字。 |
| `runtime` / `runtime-version` | `.mmd/sbk-runtime.json` 记录的插件版本与当前不一致，重新运行 `mmd_build` 即可对齐。 |
| `build` / `build-failed` / `build-problem` | 构建器退出失败，结合 `.mmd/build.log` 排查。 |

### 构建报「项目输入越界」
- `assetDir`、`presets`、`hostStyles` 与 `@file:` 规则文件都必须经 `realpath` 落在项目 `src/` 内（唯一例外是插件内置的只读 SBK 运行时目录）。不要写绝对路径、`../` 或指向外部的符号链接。

### 关掉状态栏后仍多出 6 条规则

关闭界面后，脚本可能仍需要内核、存储或主题。`auto` 在有场景规则等情况下会保留基础模块，条数随拆包变化。完全不依赖 SBK 时，运行 `mmd_project(action="set_sbk", slug="...", assets=false)`，再用 `mmd_check(slug="...", build=true)` 核对 `runtimeModules=[]`。显式挂载的宿主 CSS 仍单独成条。

### 世界书为空时如何通过检查

保留 `src/worldbook.json` 并写入 `{"entries":{}}`。空文件、缺少 `entries`、条目正文为空都会报错。公开发布时常驻世界书按 0 字计，仍需满足固定传输下限。

### 构建后 `src/sbk/` 里的 `.js` 文件变少了
- 启用运行时后，成功构建只裁剪与插件原版相同且未打包的模块。修改过的模块、`base.css` 和自定义文件会保留。需要其他模块时加回 `sbk.config.json` 的 `assets` 后重建，构建会自动补齐缺失文件。

---

## 内容库、资产与规则

### `schema_set` 返回 `ok: false` / `written: false`
- 保存 schema 前会用现有 `content.json` 试校验；不兼容时不落盘任何文件并返回 `dataProblems`。先调整数据或 schema，再重新提交。

### 修改视图共享模块后构建结果没变
- 静态 `import './shared.mjs'` 会被 Node ESM 模块缓存锁住；请改用 `await helpers.import('./shared.mjs')` 按内容摘要失效缓存（公共文件放 `src/views/` 且不写进 `schema.views`，否则会报 `content-view-unused`）。

### 内容库 / 资产保存失败
- 内容数据包含未知字段、缺失 `ref` 目标、集合非空时 `primary` 不恰好为 1 条、或 `@资产名` 不存在于 `artwork.json` 时会拒绝保存。
- `singleton_patch` 中 `pointer`（RFC 6901，以 `/` 开头）与 `singletonPatch` 二选一，`op` 只能搭配 `pointer` 使用。
- 资产地址只接受 `http(s)://` 或 `data:image|audio|video/...`，拒绝本地路径与 `file://`。

### `test_rule` 报错或截断
- `name` 须填 `scriptName`；`text` 上限 100000 字符；默认返回最多 20 条匹配与前 600 字 `replacedPreview`（传 `includeReplaced=true` 获取最多 20000 字完整替换结果，`matchCount` 仍为全量）。

### 工具返回 `{ ok: false, tool, code, message }`
- 除参数 schema 校验错误直接抛出外，领域执行失败统一返回上述结构化信封（按需附带 `problems` 与 `hint`），可按 `code` 与 `problems[].origin/code` 排查；多数工具默认返回紧凑 JSON，排查原始日志或完整检查项时传 `verbose=true`。

---

## 预览与 UI 测试

### 预览返回 409
- 表示最近一次构建失败（`.mmd/build.json` 的 `ok === false`）。系统会直接返回 `problems`，不会复用旧的预览页面；先修复构建错误。

### 预览里 `localStorage` 刷新即清空
- 预期行为：预览页以无 `allow-same-origin` 的 CSP `sandbox` 隔离，服务端注入内存 storage shim。用“保留偏好刷新”或测试步骤 `{"reload":"keep"}` 可以模拟单次重载，限当前预览的 localStorage，序列化后最多 262144 字符。跨会话/跨设备存档必须在真实 MMD 聊天页验证。

### `mmd_ui_test` 运行失败
- `phase: "browser"`：本机未探测到 Edge / Chrome / Chromium，请安装或通过 `browserPath` / `MMD_BROWSER_PATH` 指定路径。
- `phase: "url"`：缺少工作台地址；先打开一次 `/mmd/`，或显式传 `baseUrl` / 配置 `DSH_WEB_URL`。
- 提示需要 Node 22：升级运行 DSH 的 Node 版本至 22+（依赖全局 `WebSocket`）。
- 等元素超时：先等 `html.mmd-preview-ready` 和 `.mmd-preview-root`，不要依赖固定延时；已挂载但隐藏的弹层改用 `waitForVisible` / `waitForStable`；报错若附带相近选择器提示请先核对拼写。
- 失败截图：每步失败按 `failure-step-<N>.png` 保存在 `.mmd/test/latest/` 下，不会互相覆盖。

---

## 本地服务鉴权（401 / 403）

- **401 缺少或错误的访问令牌**：token 随插件重启轮换，支持 `mmd_token` Cookie、`x-mmd-token` 请求头或 `?token=` 查询参数；刷新 `/mmd/` 即可重新领取。
- **403 Host 不被允许**：默认只允许 `127.0.0.1`、`localhost`、`::1`（及配置的 `allowedHosts`）。
- **403 Origin 与请求 Host 不同源**：写请求携带了异源 `Origin`。
- **403 工作区不在允许列表内**：`?root=` 必须经 `realpath` 落在当前活动工作区或其子目录下。
