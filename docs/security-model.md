# 安全模型：本地工作台与预览

本文描述 `dsh-mmd-sandbox` `0.2.0` 工作台（含通用 MCP / Antigravity 独立回环服务与 DSH 宿主挂载）的**当前实现**：本地 HTTP 服务的访问控制、项目文件写入面、预览隔离、UI 测试与错误输出。它是边界说明，不是加固承诺；未列出的行为不应被推断为安全保证。

## 范围与信任边界

- 可信：插件代码与工作台静态资源（`app.html` / `app.js` / `app.css`）。
- 不可信：项目内容——人设、世界书、内容数据、规则、视图、预览 HTML、素材表。工作台只应打开来源可信的项目。
- 已知缺口（P0-1）：`src/views/*.mjs` / `*.js` 由 `renderViews()` 在**插件 Node 进程内 `await import()` 执行**（见 `lib/engine/content-schema.mjs` 的视图渲染段）。视图文件不是沙箱代码，能使用插件进程权限；本版本没有为它做进程隔离。
- 预览 HTML（`.mmd/preview-inner.html`）是构建产物，同样按不可信内容处理。

## 1. 访问令牌

- 每次 `registerWeb()` 用 `crypto.randomBytes(32).toString('hex')` 生成 64 位十六进制 token，只存在内存中，不写日志、不落盘。
- 工作台入口 `GET /mmd/`（以及 `/mmd`）是唯一免 token 路由：返回 `app.html`，并下发 `Set-Cookie: mmd_token=…; Path=/mmd; HttpOnly; SameSite=Strict`。回环 HTTP 下不带 `Secure`。
- 工作台壳同时把本次 token 注入响应：`window.__MMD_TOKEN__`、`app.css?token=`、`app.js?token=`。这样即使工作台是第三方 iframe（DSH 桌面壳的 `dsh-app://` 页面嵌入 `http://127.0.0.1:<port>/mmd/`），`SameSite=Strict` Cookie 不随子资源/API 发送时仍能加载。API 由 `app.js` 带 `x-mmd-token`，预览与下载链接带 `?token=`。
- 其余 `/mmd/*`（`app.js` / `modules/*.js` / `app.css`、全部 API、预览、下载）必须携带 `mmd_token` Cookie、`x-mmd-token` 请求头或 `?token=` 查询参数中的任一个；比较使用 `crypto.timingSafeEqual`；缺失或错误返回 401。服务端输出 `app.js` 与 `modules/*.js` 时自动为相对 ES Module 导入追加 `?token=`，确保在第三方 iframe 下无需依赖 `SameSite=Strict` Cookie 也能完整加载。查询参数只用于无法附加请求头的 GET（iframe 导航、静态模块、下载），不改变其他路由的鉴权要求。
- 语义边界：token 防的是其他网页、DNS rebinding 页面、误开的第三方标签页读取本机服务，**不是同机进程隔离**——本机任何进程都可以自行请求 `/mmd/` 领取 token。不要把这个端口暴露到非回环网络。
- token 随插件重启轮换；旧页面刷新后重新领取。

## 2. Host 与 Origin

- Host：每个请求（含静态资源与预览）先校验 `Host` 头的主机名是否属于 `127.0.0.1`、`localhost`、`::1`，再加上配置的 `allowedHosts`；否则 403。用于挡 DNS rebinding。
- DSH 路由鉴权（DSH `>=0.2.3`）：注册 `/mmd` 前缀路由时通过同步 `auth` 判定函数对本机回环请求（`127.0.0.1` / `localhost` / `::1`）返回 `'anonymous'`（继续由本插件自身的 Host / Origin / `mmd_token` 保护，避免无头浏览器 `mmd_ui_test` 与本机独立预览页被网关拦截），对任何非回环远程 Host 返回 `'required'` 以复用 DSH 远程登录鉴权。
- Origin：`POST/PUT/PATCH/DELETE` 若带 `Origin`，必须与请求 Host 同协议、同主机名、同端口；`Origin: null`、异源、无法解析都返回 403。
- 不带 Origin 的非浏览器请求（curl、脚本）允许，由 token 保护。
- Host 校验依赖 HTTP 栈传入的 `Host`；若经反向代理，需要在宿主侧正确设置并显式配置 `allowedHosts`。

## 3. 工作区根目录

- `?root=` 不接受任意路径：必须经 `realpath` 解析后等于某个 live root，或位于其下。live root = 配置的 root + 宿主 sessions 服务的活动会话 cwd + 插件进程 cwd，全部 realpath 去重且必须是目录。
- 符号链接指向允许范围之外，会在 realpath 后被拒；403 消息不回显被尝试的路径。
- 未提供 `?root=` 时，选包含 `projects/` 的 live root，否则取第一个。

## 4. 项目文件写入

- 写文件只经 `POST /mmd/api/project/<slug>/file`，受 token、Origin、root 约束，且请求体必须是 `application/json`。
- 再经 `writeProjectFile()` 白名单（与 `lib/engine/whitelist.mjs` 及前端工作台共享，相对项目目录）：
  - `src/persona.txt`、`src/beginning.txt`、`src/worldbook.json`、`src/publish.json`、`src/content.json`、`src/content.schema.json`、`src/sbk.config.json`、`src/artwork.json`
  - `src/presets/*.json`
  - `src/styles/*.css`：`[data-host]` 宿主弹窗换肤平铺 CSS
  - `src/rules/*.{js,css,html,txt}`
  - `src/views/*` 或 `src/content.views/*`：`.mjs`、`.js`、`.txt`、`.html`、`.css`
  - `src/tests/*.json`：UI 测试计划
  - `project.json` 指定的内容数据文件（仍在 `src/` 内）
- 路径经 `resolveInside` 做目录穿越与符号链接校验，写入使用原子替换。
- 本地封面上传走专用接口 `POST /mmd/api/project/<slug>/cover`（JSON 请求体上限 16 MB，解码后图片本体 ≤12 MB），服务端按文件头魔数（PNG / JPEG / WebP / GIF / AVIF）严格校验，只允许写入项目内 `src/cover.<ext>` 并清理旧后缀封面，通过 `GET /mmd/api/project/<slug>/cover`（受 token / Host / root 保护，`Cache-Control: no-store`）读取。
- 下载接口只允许已知产物名（`persona.txt`、`worldbook.json`、`regex.json`、`card-v2.json`、`card-v2.png`，由 engine 侧校验），并以 attachment 下发。

## 5. 预览隔离

- `/mmd/preview/<slug>/` 返回 `.mmd/preview-inner.html`，响应头包括：
  - `Content-Security-Policy: sandbox allow-scripts allow-forms allow-modals allow-downloads; default-src 'none'; img-src http: https: data: blob:; media-src http: https: data: blob:; style-src 'unsafe-inline' http: https:; script-src 'unsafe-inline' http: https:; font-src http: https: data:; connect-src http: https:`
  - `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`
- `sandbox` 不含 `allow-same-origin`：预览处于 opaque origin，读不到工作台的 Cookie、DOM 与 storage；也未授予 `allow-top-navigation`、`allow-popups`，不能做顶层导航或开新窗口。
- 工作台内嵌的 `iframe` 同样写 `sandbox="allow-scripts allow-forms allow-modals allow-downloads"`，同样不含 `allow-same-origin`。
- 响应时注入内存版 `localStorage` / `sessionStorage` shim（`data-mmd-storage-shim`），替代 opaque origin 下会抛 `SecurityError` 的原生实现；磁盘上的预览 HTML 不被修改。预览默认刷新或重开即清空。显式“保留偏好刷新”仅将本次模拟 localStorage 传回同路径、同工作区的预览。工作台通过临时 iframe 名传递，初始化时恢复原名，自动测试通过一次性 CDP 脚本传递。不会写入工作台存储。测试数据请勿包含密钥。
- 预览仍可主动发起 `http(s)` 请求（图片、媒体、`connect-src`）：恶意卡片的预览可以把自身渲染内容外发。这是内容层的风险，CSP 不阻止出站请求。
- 最近一次构建失败（`.mmd/build.json` 的 `ok === false`）时，无论是 `POST /mmd/api/project/<slug>/preview` 还是直接访问 `GET /mmd/preview/<slug>/`，都会返回 `409` 与 `problems`，不会继续返回旧的 `.mmd/preview-inner.html`。
- 工作台自身作为宿主面板嵌入时按**可信 UI**处理，不套 iframe `sandbox`（否则它的 API 与 storage 会失效），并保留 `clipboard-write` 供「复制」按钮使用。sandbox 只用在预览内容上。工作台在第三方 iframe 里通过注入 token 与 `x-mmd-token` 工作，不依赖 `SameSite=Strict` Cookie。
- `.mmd/preview.html` 是本地诊断外壳，不是工作台返回的预览。它内部的片段 iframe 为测量高度使用 `allow-same-origin`，直接打开时卡内脚本能访问该文件的同源文档。只在本地使用；不要把它放到带敏感 Cookie / 登录态的站点上。工作台只提供 `.mmd/preview-inner.html` 并强制上述 CSP `sandbox`。

## 6. 错误与日志

- JSON 响应统一 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。
- 4xx：消息经 `scrubPathText()` 脱敏（盘符路径、用户目录、UNC），不回显本机绝对路径。
- 构建失败：`409 { ok: false, error, problems, requestId }`。`problems` 只保留 `level/origin/code/message/rule/line`（最多 50 条）；工作台据此在预览/构建处显示失败详情，而不是留一个空白 iframe。
- 500：只回 `{ error: "内部错误", requestId }`；`requestId` 与堆栈写入服务端日志，响应里不回 `e.message`、堆栈或路径。
- 请求体：带 body 时必须是 `application/json`（415）；声明或实际超过上限（普通 API 8 MB，资产/内容/schema 接口 24 MB）返回 413；JSON 解析失败返回 400。

## 7. 传输与部署

- 服务在 DSH 模式下由宿主 `ctx.webServer` 注册在 `/mmd` 前缀下，在通用 MCP / Antigravity 模式下由 `lib/mcp.mjs` 启动独立 `127.0.0.1` 回环 HTTP 服务（默认随机端口，可通过 `--port` 指定）。本版本假设回环使用，不提供 TLS，token 在回环明文 HTTP 中传输。
- 不要把该端口转发到局域网或公网；确有需要时，在宿主侧加 TLS 与额外的认证层。

## 8. UI 测试

- `mmd_ui_test` 启动本机浏览器（Edge / Chrome / Chromium），用临时 profile（系统临时目录 `mmd-ui-*`）与随机 CDP 端口；正常运行结束时杀进程并删除 profile。强制中断可能留下临时目录，按系统临时目录清理。
- 测试计划属于项目内容，和视图一样按不可信输入处理：`open` 能导航到任意 http(s) / data URL，`evaluate` 能在被测页执行任意 JS（必须显式 `plan.unsafe=true`）。只运行本项目自己的计划，不执行外部来源的计划。
- 被测页面是带 CSP `sandbox` 的预览（§5）；浏览器自身的网络请求、下载与页面脚本仍可能访问网络。截图会落盘到 `.mmd/test/<时间戳>/`，可能包含卡内正文、立绘与用户输入的测试值。
- UI 测试不能证明平台存档、跨设备或二次进入的持久化；预览的 storage 是内存 shim（§5）。

## 9. 剩余风险

1. 同机进程可自行领取 token（§1），token 不是进程隔离。
2. `.mjs` / `.js` 视图在插件进程内执行（§范围），这是本版本最大的内容执行面。
3. 预览 CSP 允许出站请求，无法阻止恶意卡片的渲染内容外发。
4. 路径脱敏是尽力而为的文本替换，不保证覆盖所有平台写法；权威防护是 token / Host / Origin / root 校验。
5. 构建使用本机 Python 与项目文件；构建产物的格式正确性由构建器负责，不属于安全边界。
6. UI 测试的 `open` / `evaluate` 以当前用户权限驱动浏览器，测试计划本身就是可执行输入（§8）。

## 10. 报告问题

通过仓库 issue 描述复现步骤与影响；不要在公开 issue 里粘贴真实 token、个人路径或尚未修复的利用细节。
