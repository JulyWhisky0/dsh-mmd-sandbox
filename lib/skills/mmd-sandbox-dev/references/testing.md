# 浏览器 UI 测试

`mmd_ui_test` 用来验证预览页面里真实发生的事：元素是否出现、点击后是否变化、图是否切换、控制台有没有报错。它不替代 `mmd_build` / `mmd_check`，也不替代真机聊天页的持久化验证。

## 1. 前提

- Node 22 或更高版本。插件其余部分在 Node 20 可用，但 UI 测试依赖 Node 自带的全局 `WebSocket`；版本不够时结果里会出现 `setup` 失败，提示「UI 测试需要 Node 22 或更高版本」。
- 本机装有 Edge、Chrome 或 Chromium。插件不下载浏览器、不安装 Playwright；自动探测常见安装路径。
- 工作台地址。工具按这个顺序取：参数 `baseUrl` → `config.baseUrl` → 环境变量 `DSH_WEB_URL` → 最近一次通过 Host 校验的工作台请求。都没有时返回 `phase: "url"`。最省事的做法是先打开一次 `/mmd/`，或显式传 `baseUrl`。
- 预览能构建成功。工具会先确保预览存在；构建失败返回 `phase: "preview"`、`code: "build-failed"` 和 `problems`，不会拿旧预览继续跑。

浏览器使用临时 profile（系统临时目录下的 `mmd-ui-*`），不读取日常浏览器资料；结束时杀掉进程并删除目录。CDP 端口是临时随机端口。

## 2. 运行方式

    mmd_ui_test(slug="my-card", baseUrl="http://127.0.0.1:PORT")

计划来源优先级：

1. 参数 `plan`（内联对象）。
2. 参数 `planFile` 指定的项目内 JSON；显式指定但文件不存在会报错。
3. 默认 `src/tests/ui.json`；不存在时跑内置 smoke：
   - 等 `.mmd-preview-root`；
   - 等 `.mmd-preview-content`；
   - 确认 `.mmd-preview-root` 恰好 1 个；
   - 截图 `smoke.png`。

计划文件放在项目 `src/tests/`，走工作台文件白名单与原子写；它是测试数据，不参与构建，不进入 regex / worldbook / persona。

## 3. 计划结构

```json
{
  "viewport": { "width": 1280, "height": 800 },
  "timeout": 10000,
  "unsafe": false,
  "failOnConsoleError": true,
  "failOnPageError": true,
  "failOnRequestError": false,
  "screenshotOnFailure": true,
  "stopOnFailure": true,
  "fullPageScreenshots": false,
  "steps": [
    { "waitFor": "html.mmd-preview-ready", "timeout": 30000 },
    { "waitFor": ".mmd-preview-root", "timeout": 30000 },
    { "expectCount": 1, "selector": ".mmd-preview-root" },
    { "screenshot": "smoke.png" }
  ]
}
```

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `viewport` | 1280×800 | 最大 4096×4096 |
| `timeout` | 10000 | 单步默认超时；工具参数 `timeout` 覆盖它 |
| `unsafe` | false | 必须显式 true 才允许 `evaluate` |
| `failOnConsoleError` | true | 控制台 error 计为失败 |
| `failOnConsoleWarning` | false | true 时控制台 warning 也计为失败 |
| `failOnSbkWarning` | false | true 时运行时 `SBK.warn(...)`（含未知组件键、缺底图、缺模块等）计为失败 |
| `failOnPageError` | true | 未捕获页面异常计为失败 |
| `failOnRequestError` | false | true 时网络失败与 HTTP ≥400 也计为失败 |
| `screenshotOnFailure` | true | 失败时截 `failure.png` |
| `stopOnFailure` | true | 某步失败后停止后续步骤 |
| `fullPageScreenshots` | false | 默认截视口；设为 true 时所有截图整页，单步 `fullPage` 可覆盖 |

步骤是纯数据，每一步恰好一个 action 键；未知字段会被拒绝，避免拼写错误静默跳过。

## 4. 步骤

| action | action 值 | 附加字段 | 行为 |
| --- | --- | --- | --- |
| `open` | URL | — | 只接受 `http(s)`、`data:`、`about:`；页面内相对路径不作为 open 目标 |
| `waitFor` | CSS selector | `index`、`timeout` | 等到第 index 个匹配元素出现 |
| `waitForGone` | CSS selector | `index`、`timeout` | 等到匹配元素全部从 DOM 移除或不可见（省略 `index` 时检查全部匹配项），适用于开屏/弹窗/toast 淡出 |
| `waitForText` | 文本 | `selector`、`timeout` | 等元素（省略则 body）包含该文本 |
| `click` | CSS selector | `index`、`timeout` | 用 CDP 鼠标事件点击元素中心 |
| `type` | 要输入的文本 | `selector`、`index`、`clear` | 先点元素，再插入文本；`clear` 先清空 |
| `press` | 按键名 | `selector`、`index` | 支持 Enter / Tab / Escape / Backspace / Delete / Arrow* / Space |
| `expectCount` | 数量 | `selector`、`eq` / `gte` / `lte` | 默认与 action 值比较；给了比较器则按比较器 |
| `expectText` | 期望文本（传了 `eq`/`contains`/`regex` 时可留空 `""`） | `selector`、`eq` / `contains` / `regex` | 默认包含匹配；省略 selector 读 body |
| `expectAttr` | CSS selector | `name`、`eq` / `contains` / `regex` | 读属性；`name` 必填 |
| `expectVisible` | CSS selector | `index` | display / visibility / opacity / 尺寸都正常 |
| `expectValue` | CSS selector | `eq` / `contains` / `regex` | 读表单值或 value 属性 |
| `reload` | 空字符串 | — | 忽略缓存重载，等待文档可用 |
| `screenshot` | 文件名 | `fullPage` | 相对路径写入本次输出目录，可用子目录 |
| `evaluate` | JS 表达式 | — | 仅在 `plan.unsafe=true` 时可用；返回值截断 4000 字符 |

**三类断言字段对照（注意 action 值放什么）**：

```json
{ "expectText": "已保存", "selector": ".status-msg" }
{ "expectText": "", "selector": ".status-msg", "regex": "已保存|完成" }
{ "expectAttr": ".drawer", "name": "class", "contains": "sbk-drw--on" }
{ "expectValue": "textarea.composer", "contains": "开始吧" }
```

选择器是 CSS，不是 Playwright locator；没有按可访问名称查找。要按文字定位时，用 `expectText` 做断言，或给项目组件加稳定 class 后用 `click`。`index` 从 0 开始。

## 5. 结果与产物

成功时返回：

- `ok`：所有步骤执行且没有失败项。
- `steps`：实际执行到的步骤数组，每项含 `index`、`action`、`ok`、`durationMs`；断言步骤带 `count` / `value`，截图步骤带 `file` / `bytes`。
- `failures`：步骤失败、控制台 error、页面异常、网络失败等统一列表。
- `summary`：`total`（实际执行步数）、`passed`、`failed`、`failures`、`consoleErrors`、`consoleWarnings`、`sbkWarnings`、`warnings`（摘要告警总数）、`pageErrors`、`networkFailures`、`httpErrors`。
- `warnings`：合并后的运行时摘要告警列表（`{ source: "sbk"|"console", message }`），自动捕获经由 `sdk.debug.log` 输出的 `[SBK] WARN ...` 与浏览器 `console.warn`，防止配置静默失效被掩盖。
- `console.counts` / `console.errors` / `console.warnings` / `console.sbkWarnings`、`pageErrors`、`logErrors`、`network.failures` / `httpErrors`。
- `screenshots`：每张图的 `name`、绝对 `file`、字节数。
- `outputDir`：项目下 `.mmd/test/<时间戳>/`。
- `preview`：预览 URL、是否缓存/重建、构建状态与字节数。

`summary.total` 是实际执行步数；计划被 `stopOnFailure` 截断时，用结果里的 `plan.steps`（数字）看原计划总数。

`.mmd/test/` 是测试产物，和构建产物一样不进 git。截图可能包含卡内正文、立绘或露骨内容，外发前先检查。

## 6. 选择器与等待

稳定入口：

- `html.mmd-preview-ready`：预览 boot 完成，`window.__MMD_PREVIEW_READY__` 同时为 true。
- `.mmd-preview-root`、`.mmd-preview-page`、`.mmd-preview-tabs`、`.mmd-preview-content`、`.mmd-preview-messages`、`.mmd-preview-composer`、`.mmd-preview-panel`。
- 宿主弹窗预览：`preview-inner.html` 已内置 21 个 `[data-host]` 弹窗夹具，UI 测试可在 `unsafe: true` 下通过 `window.__sbxHostPreview.open('summary')`（或向窗口发 `{ type: 'mmd-preview-host', action: 'open', name: 'summary' }`）打开指定弹窗并断言计算样式。

项目组件的 class（例如 `.sbk-*`、`.mycard-*`）由项目自己维护；先看当前项目源码与 `mmd_preview` 返回（默认紧凑，传 `verbose=true` 展开推荐选择器与明细），不要照抄旧卡的 class。

预览可以正常加载公网外链图片，但远程图解码需要时间，`document.readyState` 可能停在 `interactive`。runner 在 body 可用后即放行，不等所有外链图解码完成。因此：

- 先 `waitFor` 根节点和内容区，再点交互。
- **刚开页时读到 `img.naturalWidth === 0` 只说明远程图还在异步下载，绝不等于图床不可达或被沙盒屏蔽**；要断言图片解码成功，请先等待图片 `complete` 再检查 `naturalWidth > 0`。
- 不要用固定 `sleep`；用 `waitFor` / `waitForGone` / `waitForText` / `expectVisible`。

## 7. 失败排查

| 现象 | 检查 |
| --- | --- |
| `phase: "url"` | 先打开一次 `/mmd/`，或传 `baseUrl`，或设 `DSH_WEB_URL` |
| `phase: "browser"` | 没装 Edge/Chrome/Chromium，或路径不对；用 `browserPath` / `MMD_BROWSER_PATH` |
| `setup` 失败提到 Node 22 | 升级 Node；插件其余功能不需要 22 |
| `phase: "preview"` | 先按 `problems` 修构建，再跑测试 |
| 等元素超时 | 选择器是否在当前层级；是否先点了页签/抽屉；是否要等 `html.mmd-preview-ready` |
| 点击没反应 | 元素是否被遮挡、尺寸是否为 0；换父级按钮或滚动容器；用 `expectVisible` 先确认 |
| 截图空白 | 页面没加载完、CDP 截到了切换中的页面；先等根节点；失败图保留为 `failure.png` |
| 控制台 error 导致失败 | 先看 `console.errors`；若是第三方图床报错，评估是否与本卡行为无关，再用 `failOnConsoleError:false` 临时隔离 |
| 预览 401 | 先访问 `/mmd/` 取 Cookie；不要直接开预览地址 |

## 8. 边界

- 不做视觉回归、不比较像素、不做跨浏览器矩阵；只跑一个本机 Chromium。
- 不支持嵌套 iframe / OOPIF 内的元素；工作台预览本身是顶层文档，正常情况下用不到。
- `open` 能打开任意 http(s) / data URL，`evaluate` 能在该页面执行 JS。只运行本项目自己的 plan，不要把外部来源的 plan 直接喂进来。
- 预览的 `localStorage` 是响应时注入的内存 shim，每次打开都是空的；刷新保持、跨设备存档、二次进入必须回真实聊天页验证。
- 浏览器临时 profile 在正常结束时删除；进程被强杀时可能残留 `mmd-ui-*` 目录，按系统临时目录清理。
