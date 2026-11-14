# 安全模型：本地工作台与预览

本文描述 `dsh-mmd-sandbox` 0.8.x 工作台的**当前实现**：本地 HTTP 服务的访问控制、项目文件写入面、预览隔离与错误输出。它是边界说明，不是加固承诺；未列出的行为不应被推断为安全保证。

## 范围与信任边界

- 可信：插件代码与工作台静态资源（`app.html` / `app.js` / `app.css`）。
- 不可信：项目内容——人设、世界书、内容数据、规则、视图、预览 HTML、素材表。工作台只应打开来源可信的项目。
- 已知缺口（P0-1）：`src/views/*.mjs` / `*.js` 由 `renderViews()` 在**插件 Node 进程内 `await import()` 执行**（见 `lib/engine/content-schema.mjs` 的视图渲染段）。视图文件不是沙箱代码，能使用插件进程权限；本版本没有为它做进程隔离。
- 预览 HTML（`.mmd/preview-inner.html`）是构建产物，同样按不可信内容处理。

## 1. 访问令牌

- 每次 `registerWeb()` 用 `crypto.randomBytes(32).toString('hex')` 生成 64 位十六进制 token，只存在内存中，不写日志、不落盘。
- 工作台入口 `GET /mmd/`（以及 `/mmd`）是唯一免 token 路由：返回 `app.html`，并下发 `Set-Cookie: mmd_token=…; Path=/mmd; HttpOnly; SameSite=Strict`。回环 HTTP 下不带 `Secure`。
- 其余 `/mmd/*`（`app.js` / `app.css`、全部 API、预览、下载）必须携带 `mmd_token` Cookie 或 `x-mmd-token` 请求头；比较使用 `crypto.timingSafeEqual`；缺失或错误返回 401。
- 语义边界：token 防的是其他网页、DNS rebinding 页面、误开的第三方标签页读取本机服务，**不是同机进程隔离**——本机任何进程都可以自行请求 `/mmd/` 领取 token。不要把这个端口暴露到非回环网络。
- token 随插件重启轮换；旧页面刷新后重新领取。

## 2. Host 与 Origin

- Host：每个请求（含静态资源与预览）先校验 `Host` 头的主机名是否属于 `127.0.0.1`、`localhost`、`::1`，再加上配置的 `allowedHosts`；否则 403。用于挡 DNS rebinding。
- Origin：`POST/PUT/PATCH/DELETE` 若带 `Origin`，必须与请求 Host 同协议、同主机名、同端口；`Origin: null`、异源、无法解析都返回 403。
- 不带 Origin 的非浏览器请求（curl、脚本）允许，由 token 保护。
- Host 校验依赖 HTTP 栈传入的 `Host`；若经反向代理，需要在宿主侧正确设置并显式配置 `allowedHosts`。

## 3. 工作区根目录

- `?root=` 不接受任意路径：必须经 `realpath` 解析后等于某个 live root，或位于其下。live root = 配置的 root + 宿主 sessions 服务的活动会话 cwd + 插件进程 cwd，全部 realpath 去重且必须是目录。
- 符号链接指向允许范围之外，会在 realpath 后被拒；403 消息不回显被尝试的路径。
- 未提供 `?root=` 时，选包含 `projects/` 的 live root，否则取第一个。

## 4. 项目文件写入

- 写文件只经 `POST /mmd/api/project/<slug>/file`，受 token、Origin、root 约束，且请求体必须是 `application/json`。
- 再经 `writeProjectFile()` 白名单（相对项目目录）：
  - `src/persona.txt`、`src/beginning.txt`、`src/worldbook.json`、`src/content.json`、`src/content.schema.json`、`src/sbk.config.json`、`src/artwork.json`
  - `src/presets/*.json`
  - `src/rules/*.{js,css,html,txt}`
  - `src/views/*` 或 `src/content.views/*`：`.mjs`、`.js`、`.txt`、`.html`、`.css`
  - `project.json` 指定的内容数据文件（仍在 `src/` 内）
- 路径经 `resolveInside` 做目录穿越与符号链接校验，写入使用原子替换。
- 下载接口只允许已知产物名（`persona.txt`、`worldbook.json`、`regex.json` 等，由 engine 侧校验），并以 attachment 下发。

## 5. 预览隔离

- `/mmd/preview/<slug>/` 返回 `.mmd/preview-inner.html`，响应头包括：
  - `Content-Security-Policy: sandbox allow-scripts allow-forms allow-modals allow-downloads; default-src 'none'; img-src http: https: data: blob:; media-src http: https: data: blob:; style-src 'unsafe-inline' http: https:; script-src 'unsafe-inline' http: https:; font-src http: https: data:; connect-src http: https:`
  - `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`
- `sandbox` 不含 `allow-same-origin`：预览处于 opaque origin，读不到工作台的 Cookie、DOM 与 storage；也未授予 `allow-top-navigation`、`allow-popups`，不能做顶层导航或开新窗口。
- 工作台内嵌的 `iframe` 同样写 `sandbox="allow-scripts allow-forms allow-modals allow-downloads"`，同样不含 `allow-same-origin`。
- 响应时注入内存版 `localStorage` / `sessionStorage` shim（`data-mmd-storage-shim`），替代 opaque origin 下会抛 `SecurityError` 的原生实现；磁盘上的预览 HTML 不被修改。**预览里的 storage 不持久**，刷新或重开即清空。
- 预览仍可主动发起 `http(s)` 请求（图片、媒体、`connect-src`）：恶意卡片的预览可以把自身渲染内容外发。这是内容层的风险，CSP 不阻止出站请求。
- 工作台自身作为宿主面板嵌入时按**可信 UI**处理，不套 iframe `sandbox`（否则它的 API Cookie 与 storage 会失效），并保留 `clipboard-write` 供「复制」按钮使用。sandbox 只用在预览内容上。
- `.mmd/preview.html` 是本地诊断外壳，不是工作台返回的预览：它内部的片段 iframe 为测量高度使用 `allow-same-origin`，直接打开时卡内脚本能访问该文件的同源文档。只在本地使用；不要把它放到带敏感 Cookie / 登录态的站点上。工作台只提供 `.mmd/preview-inner.html` 并强制上述 CSP `sandbox`。

## 6. 错误与日志

- JSON 响应统一 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。
- 4xx：消息经 `scrubPathText()` 脱敏（盘符路径、用户目录、UNC），不回显本机绝对路径。
- 构建失败：`409 { ok: false, error, problems, requestId }`。`problems` 只保留 `level/origin/code/message/rule/line`（最多 50 条），工作台据此在预览/构建处显示失败详情，而不是留一个空白 iframe。
- 500：只回 `{ error: "内部错误", requestId }`；`requestId` 与堆栈写入服务端日志，响应里不回 `e.message`、堆栈或路径。
- 请求体：带 body 时必须是 `application/json`（415）；声明或实际超过上限（普通 API 8 MB，内容/schema 接口 24 MB）返回 413；JSON 解析失败返回 400。

## 7. 传输与部署

- 服务由宿主 `ctx.webServer` 注册在 `/mmd` 前缀下，监听地址与端口由宿主决定。本版本假设回环使用，不提供 TLS，token 在回环明文 HTTP 中传输。
- 不要把该端口转发到局域网或公网；确有需要时，在宿主侧加 TLS 与额外的认证层。

## 8. 剩余风险

1. 同机进程可自行领取 token（§1），token 不是进程隔离。
2. `.mjs` / `.js` 视图在插件进程内执行（§范围），这是本版本最大的内容执行面。
3. 预览 CSP 允许出站请求，无法阻止恶意卡片的渲染内容外发。
4. 路径脱敏是尽力而为的文本替换，不保证覆盖所有平台写法；权威防护是 token / Host / Origin / root 校验。
5. 构建使用本机 Python 与项目文件；构建产物的格式正确性由构建器负责，不属于安全边界。

## 9. 报告问题

通过仓库 issue 描述复现步骤与影响；不要在公开 issue 里粘贴真实 token、个人路径或尚未修复的利用细节。
