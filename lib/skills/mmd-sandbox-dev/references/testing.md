# 浏览器 UI 测试

`mmd_ui_test` 用来验证预览页面里真实发生的事：元素是否出现、点击后是否变化、图是否切换、控制台有没有报错。它不替代 `mmd_build` / `mmd_check`，也不替代真机聊天页验证。

## 1. 前提

- Node 22 或更高版本。插件其余部分在 Node 20 可用，但 UI 测试依赖 Node 自带的全局 `WebSocket`；版本不够时结果里会出现 `setup` 失败，提示「UI 测试需要 Node 22 或更高版本」。
- 本机装有 Edge、Chrome 或 Chromium。插件不下载浏览器、不安装 Playwright；自动探测常见安装路径。
- 工作台地址。工具按这个顺序取：参数 `baseUrl` → `config.baseUrl` → 环境变量 `DSH_WEB_URL` → 最近一次通过 Host 校验的工作台请求。都没有时返回 `phase: "url"`。最省事的做法是先打开一次 `/mmd/`，或显式传 `baseUrl`。
- 预览能构建成功。工具会先确保预览存在；构建失败返回 `phase: "preview"`、`code: "build-failed"` 和 `problems`，不会拿旧预览继续跑。

浏览器使用临时 profile（系统临时目录下的 `mmd-ui-*`），不读取日常浏览器资料；结束时杀掉进程并删除目录。CDP 端口是临时随机端口。

## 2. 运行方式

    mmd_ui_test(slug="my-card")

> **省略 `baseUrl`**：同进程已访问过工作台或设置了 `DSH_WEB_URL` 时直接省略 `baseUrl`，让插件自动解析当前工作台端口；切勿沿用上一轮进程残留的旧端口号（否则会报 `ERR_CONNECTION_REFUSED`）。仅在跨进程/多工作台调试时显式传 `baseUrl="http://127.0.0.1:PORT"`。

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
| `screenshotOnFailure` | true | 失败时截 `failure-step-<N>.png`（多步失败不互相覆盖） |
| `stopOnFailure` | true | 某步失败后停止后续步骤 |
| `fullPageScreenshots` | false | 默认截视口；设为 true 时所有截图整页，单步 `fullPage` 可覆盖 |

步骤是纯数据，每一步恰好一个 action 键；未知字段会被拒绝，避免拼写错误静默跳过。

## 4. 步骤

| action | action 值 | 附加字段 | 行为 |
| --- | --- | --- | --- |
| `open` | URL | — | 只接受 `http(s)`、`data:`、`about:`；页面内相对路径不作为 open 目标 |
| `waitFor` | CSS selector | `index`、`timeout` | **仅检查 DOM 存在**，不校验可见性；常驻 DOM 关闭时也会立即通过，弹层/动画请改用 `waitForVisible` / `waitForStable` |
| `waitForVisible` | CSS selector | `index`、`timeout` | 等元素存在于 DOM 且**自身及所有祖先**均满足非 `display:none`、非 `visibility:hidden`、`opacity > 0` 且宽高 `> 0` |
| `waitForStable` | CSS selector | `index`、`timeout` | 等元素所有**有限时**动画/过渡结束（自动忽略无限循环动画）且位置/尺寸/`opacity` 连续稳定 |
| `waitForGone` | CSS selector | `index`、`timeout` | 等到匹配元素全部从 DOM 移除或（自身/祖先）不可见，适用于开屏/弹窗/toast 淡出 |
| `waitForText` | 文本 | `selector`、`timeout` | 等元素（省略则 body）包含该文本 |
| `click` | CSS selector | `index`、`timeout` | 先等元素可见（`waitForVisible`），再滚动居中用 CDP 鼠标事件点击中心 |
| `hover` | CSS selector | `index`、`timeout` | 将鼠标移至元素中心，检查遮挡且不按下按键。可接 `waitForStable` 检查过渡结束后的布局。 |
| `tap` | CSS selector | `index`、`timeout` | 触屏轻点，等待中心可命中目标或其子元素。遮挡超时报告命中的元素，不回退到鼠标点击。配合 `viewport.mobile: true` 启用移动设备布局模拟。 |
| `type` | 要输入的文本 | `selector`、`index`、`clear` | 先等可见并点击，再插入文本；`clear` 先清空 |
| `press` | 按键名 | `selector`、`index` | 支持 Enter / Tab / Escape / Backspace / Delete / Arrow* / Space |
| `hostTheme` | `light` 或 `dark` | — | 切换 MMD 模拟宿主的主题，保持卡内主题与系统偏好不变 |
| `hostPopup` | 21 个开放根名之一或 `close` | — | 打开指定预览弹窗并关闭其他弹窗，`close` 关闭全部。仅影响预览 |
| `expectStyle` | CSS selector | `name`、`index`、`eq` / `contains` / `regex` | 读取浏览器计算样式并去除首尾空格。属性名使用 CSS 写法，如 `background-color` 或 `--primary-color` |
| `expectCount` | 数量 | `selector`、`eq` / `gte` / `lte` | 默认与 action 值比较；给了比较器则按比较器 |
| `expectText` | 期望文本（传了 `eq`/`contains`/`regex` 时可留空 `""`） | `selector`、`eq` / `contains` / `regex` | 默认包含匹配；省略 selector 读 body（用于 `<span>`/`<div>`/`<p>` 等展示节点） |
| `expectAttr` | CSS selector | `name`、`eq` / `contains` / `regex` | 读属性；`name` 必填 |
| `expectVisible` | CSS selector | `index` | 检查自身及所有祖先的 display / visibility / opacity / 尺寸均可见 |
| `expectValue` | CSS selector | `eq` / `contains` / `regex` | 仅用于 `<input>`/`<textarea>`/`<select>` 等表单控件的 `value` |
| `expectTargets` | CSS selector | `fontScale`、`minSize`、`singleLine` | 检查全部匹配控件的点击范围和排版 |
| `reload` | 空字符串或 `"keep"` | — | 默认重置预览。keep 仅在当前 MMD 预览恢复模拟 localStorage |
| `expectScreenshot` | 相对 PNG 文件名 | `tolerance`、`maxDiffRatio`、`fullPage` | 对照已保存的截图，返回 comparisons |
| `screenshot` | 文件名 | `fullPage` | 相对路径写入本次输出目录，可用子目录 |
| `evaluate` | JS 表达式 | — | 仅在 `plan.unsafe=true` 时可用；返回值截断 4000 字符 |

### 复测窄屏、偏好和视觉变化

以下示例使用宿主模型设置弹窗。验证卡内偏好时，在 `reload` 前操作卡内设置，重载后重新打开设置并断言选中项。宿主模拟的 `hostTheme` 应在刷新后重新指定。

```json
{
  "viewport": { "width": 320, "height": 568, "mobile": true },
  "steps": [
    { "waitFor": ".mmd-preview-root" },
    { "reload": "keep" },
    { "waitFor": ".mmd-preview-root" },
    { "hostTheme": "dark" },
    { "hostPopup": "model-setting" },
    { "waitForStable": "[data-host='model-setting']" },
    { "expectScreenshot": "dark/model.png", "tolerance": 4, "maxDiffRatio": 0.001 }
  ]
}
```

- 要检查单行按钮，在它们出现后加 `{"expectTargets":".my-choice","minSize":32,"fontScale":1.5,"singleLine":true}`，替换为项目选择器。默认最小宽高 32 CSS 像素、字号倍率 1、允许换行。倍率 1–4 临时放大目标及子节点字号，结束时还原样式和滚动位置。它模拟大字排版，真机系统缩放仍需实测。
- 检测会滚动到控件，抽查中心和四周共五点，不触发点击。失败时查看 `failures[].audit.issues` 的零起始索引和原因，包括隐藏、禁用、尺寸过小、溢出、换行、重叠、遮挡和超出视口。最多报告 40 项。验证实际事件处理仍需 `tap` 和结果断言。
- 把示例存为 `src/tests/visual.json`，首次调用 `mmd_ui_test(slug="my-card", planFile="src/tests/visual.json", baselineMode="create")`。后续版本省略 `baselineMode` 即只读比较。create 遇到已有图也会比较。确认变更后用 update 替换本次涉及的图。模式只能作为工具参数传入。
- 基准保存在 `.mmd/baselines/320x568-mobile/dark/model.png`。不同尺寸和桌面模式各自运行，主题使用不同文件夹。同一次计划中请使用唯一的 PNG 名称，路径段可用英文字母、数字、下划线、点和短横线。跨版本复测请保留基准目录，使用相同浏览器和字体，避开动画、时钟及随机文本。
- 比较需要 Python Pillow。任一 RGB 通道差异超过 `tolerance`（0–255）的像素计为变化，占比超过 `maxDiffRatio`（0–1）即失败。两项默认均为 0。尺寸不同直接失败，比较画布上限为 2500 万像素。查看 `comparisons` 中的实际图路径、变化比例和边界框，出现变化时另存 `.diff.png`，粉红色标记差异。

### 宿主弹窗

在 MMD 预览里验证宿主弹窗的浅色和深色，无需开启 `unsafe`。普通 CSS 颜色会按浏览器的计算结果序列化，自定义属性保留其文本形式。下例适用于没有自定义辅助文字颜色的默认模板。

```json
{
  "steps": [
    { "waitFor": ".mmd-preview-root" },
    { "hostTheme": "light" },
    { "hostPopup": "model-setting" },
    { "expectVisible": "[data-host='model-setting']" },
    { "expectStyle": "[data-host='model-setting']", "name": "--model-setting-remark-color", "eq": "#5a6779" },
    { "hostTheme": "dark" },
    { "expectStyle": "[data-host='model-setting'] .mp-sw-desc", "name": "color", "eq": "rgb(197, 197, 197)" },
    { "hostPopup": "close" }
  ]
}
```

**`expectText` vs `expectValue` 与常见断言对照（注意 action 值放什么）**：

```json
// <span> / <div> / <p> 等展示节点读文本 → 用 expectText（用 expectValue 会拿到空值）
{ "expectText": "已保存", "selector": "span.status-msg" }
{ "expectText": "", "selector": "span.status-msg", "regex": "已保存|完成" }

// <textarea> / <input> / <select> 等表单控件读当前值 → 用 expectValue
{ "expectValue": "textarea.composer", "contains": "开始吧" }
{ "expectValue": "input.role-name", "eq": "阿岚" }

// 属性断言
{ "expectAttr": ".drawer", "name": "class", "contains": "sbk-drw--on" }
```

选择器是 CSS，不是 Playwright locator；没有按可访问名称查找。要按文字定位时，用 `expectText` 做断言，或给项目组件加稳定 class 后用 `click`。`index` 从 0 开始。

## 5. 结果与产物

默认返回紧凑 JSON（传 `verbose=true` 展开完整 `console` 明细、`viewport`、`browser` 等原始结构）：

- `ok`：所有步骤执行且没有失败项。
- `steps`：实际执行到的步骤数组，每项含 `index`、`action`、`ok`、`durationMs`；断言步骤带 `count` / `value`，截图步骤带 `file` / `bytes`。
- `failures`：步骤失败、控制台 error、页面异常、网络失败等统一列表；单步失败若截图成功会附带 `screenshot: "failure-step-<N>.png"`。
- `summary`：`total`（实际执行步数）、`passed`、`failed`、`failures`、`consoleErrors`、`consoleWarnings`、`sbkWarnings`、`warnings`（摘要告警总数）、`pageErrors`、`networkFailures`、`httpErrors`。
- `warnings`：合并后的运行时摘要告警列表（`{ source: "sbk"|"console", message }`），自动捕获经由 `sdk.debug.log` 输出的 `[SBK] WARN ...` 与浏览器 `console.warn`，防止配置静默失效被掩盖。
- `consoleErrors` / `pageErrors` / `logErrors` / `network`：紧凑模式下仅在非空时返回，避免 0 错误时产生冗余重复字段。
- `screenshots`：每张图的 `name`、绝对 `file`、字节数；失败图按步骤编号命名为 `failure-step-<N>.png`。
- `outputDir` / `latestDir` / `latestFiles`：本次产物目录 `.mmd/test/<时间戳>/`；`latest` 是**累积镜像**（只覆盖同名文件，不清空历史），`latestFiles` 列出当前累积的相对路径。时间戳目录仍是每次运行的权威产物。
- `preview`：预览 URL、是否缓存/重建、构建状态与字节数。

`summary.total` 是实际执行步数；计划被 `stopOnFailure` 截断时，用结果里的 `plan.steps`（数字）看原计划总数。

`.mmd/test/` 是测试产物，和构建产物一样不进 git。截图可能包含卡内正文、立绘或露骨内容，外发前先检查。

## 6. 选择器、可见性等待与断言稳定性

### 6.1 稳定入口

- `html.mmd-preview-ready`：预览 boot 完成，`window.__MMD_PREVIEW_READY__` 同时为 true。
- `.mmd-preview-root`、`.mmd-preview-page`、`.mmd-preview-tabs`、`.mmd-preview-content`、`.mmd-preview-messages`、`.mmd-preview-composer`、`.mmd-preview-panel`。
- 宿主弹窗预览：`preview-inner.html` 已内置 21 个 `[data-host]` 弹窗夹具，UI 测试可在 `unsafe: true` 下通过 `window.__sbxHostPreview.open('summary')`（或向窗口发 `{ type: 'mmd-preview-host', action: 'open', name: 'summary' }`）打开指定弹窗并断言计算样式。

项目组件的 class（例如 `.sbk-*`、`.mycard-*`）由项目自己维护；先看当前项目源码与 `mmd_preview` 返回（默认紧凑，传 `verbose=true` 展开推荐选择器与明细），不要照抄旧卡的 class。`mmd_preview` 与 `mmd_ui_test` 使用同一套工作台基址解析（`config.baseUrl` → 最近一次工作台 Host → `DSH_WEB_URL`）：能解析时 `url` 是可直接打开的绝对地址，`relativeUrl` 保留站内路径；无法解析时退回相对 `url`。

预览可以正常加载公网外链图片，但远程图解码需要时间，`document.readyState` 可能停在 `interactive`。runner 在 body 可用后即放行，不等所有外链图解码完成。因此：

- 先 `waitFor` 根节点和内容区，再点交互。
- **刚开页时读到 `img.naturalWidth === 0` 只说明远程图还在异步下载，绝不等于图床不可达或被沙盒屏蔽**；要断言图片解码成功，请先等待图片 `complete` 再检查 `naturalWidth > 0`。

### 6.2 可见性等待与动画稳定（避开 `waitFor` 误判与固定 sleep）

- **区分 `waitFor` 与 `waitForVisible`**：`waitFor` **只检查元素是否在 DOM 中**，不管 `display:none`、`opacity:0` 或父层关闭态。常驻挂载在页面里、靠 class 切换开合的浮层（如 `.ed-ph` 关闭时仍在 DOM 内），直接用 `waitFor(".ed-ph")` 在关闭态也会立刻通过，随后点击超时。打开弹层/切屏后请使用 `waitForVisible`（会递归校验自身与全部祖先可见），或直接等待打开态根类（如 `.ed-layer--phone`）。
- **动画/过渡收尾用 `waitForStable`**：面对淡入、微注、抽屉滑入（如 0.34s–0.4s 过渡），不要写固定延时或塞临时 class；点击触发后直接接 `{ "waitForStable": ".target-panel" }`，runner 会等待所有**有限时** CSS 动画/过渡完成且几何/`opacity` 稳定后再继续断言，同时自动忽略无限呼吸/脉冲动画。
- **淡出/关闭用 `waitForGone`**：等节点移除或自身/祖先变为不可见。

### 6.3 内容独立性原则（防脆弱测试）

- UI 测试应断言**结构与行为契约**，不要把易变的内容文案或精确数量写死在计划里：
  - 测字段/控件 `id` 或稳定语义 class、控件点击/输入后状态或属性值切换；
  - 对文本只断言非空（`expectText: ""` 不带 `eq`，或匹配简短状态词/正则）而非整段说明原文；
  - 对内容驱动的列表/选项数量优先使用 `expectCount: 1, gte: 1`（或只断言核心锚点存在），避免文案增删一条选项就导致回归失败。

## 7. 失败排查

| 现象 | 检查 |
| --- | --- |
| `phase: "url"` | 先打开一次 `/mmd/`，或传 `baseUrl`，或设 `DSH_WEB_URL`；勿复用旧进程端口 |
| `phase: "browser"` | 没装 Edge/Chrome/Chromium，或路径不对；用 `browserPath` / `MMD_BROWSER_PATH` |
| `setup` 失败提到 Node 22 | 升级 Node；插件其余功能不需要 22 |
| `phase: "preview"` | 先按 `problems` 修构建，再跑测试 |
| 等元素超时 | 报错若附带「页面存在相近选择器」，先核对下划线/连字符拼写；否则检查是否需先切页签/抽屉或改用 `waitForVisible` |
| 点击没反应 | 元素是否处于淡入过渡中（先 `waitForStable`）或祖先不可见；`click` 已内置等待可见，若超时请检查对应状态类 |
| `expectValue` 报非表单控件提示 | 目标是 `<span>`/`<div>` 等展示节点，改用 `expectText` |
| 截图空白 | 页面没加载完、CDP 截到了切换中的页面；先等 `waitForVisible` / `waitForStable`；每步失败图保留在 `.mmd/test/latest/failure-step-<N>.png` |
| 控制台 error 导致失败 | 先看 `consoleErrors`；若是第三方图床报错，评估是否与本卡行为无关，再用 `failOnConsoleError:false` 临时隔离 |
| 预览 401 | 先访问 `/mmd/` 取 Cookie；不要直接开预览地址 |

## 8. 边界

- 不做视觉回归、不比较像素、不做跨浏览器矩阵；只跑一个本机 Chromium。
- 不支持嵌套 iframe / OOPIF 内的元素；工作台预览本身是顶层文档，正常情况下用不到。
- `open` 能打开任意 http(s) / data URL，`evaluate` 能在该页面执行 JS。只运行本项目自己的 plan，不要把外部来源的 plan 直接喂进来。
- 预览每次打开从空存储开始。`reload: "keep"` 只带回本页模拟 localStorage（序列化上限 262144 字符），sessionStorage 清空。真实平台的持久化、跨设备存档与二次进入仍需回聊天页验证。
- 浏览器临时 profile 在正常结束时删除；进程被强杀时可能残留 `mmd-ui-*` 目录，按系统临时目录清理。
