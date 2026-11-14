# 工作台

会话页顶部的「MMD 沙盒」标签，或左侧栏同名入口，打开同一个工作台。内部路由是 `/mmd/`，不写死端口；直接访问时用当前 DSH 地址加 `/mmd/`。

MMD 标签是全屏视图：普通输入框会隐藏，需要聊天时切回「对话」；审批与计划确认仍会露出，不会被挡。

## 工作区

左侧栏底部有工作区下拉框，列出当前 DSH 的会话工作区。项目在所选工作区的 `projects/` 下。

- 下拉框只列当前 DSH 里活着的会话工作区；从对话打开时默认选中当前会话的工作区。
- 选择会记在浏览器 localStorage 里。
- 只能选择下拉框里活着的会话工作区（或它下面的目录）；服务端用 realpath 校验，手填列表外的任意路径会返回 403，不会读取系统目录。
- 换完工作区点「刷新列表」重新读项目。

## 页签

| 页签 | 能做什么 |
| --- | --- |
| 概览 | 项目摘要、构建、静态检查、预览、三产物下载 |
| 人设 | 编辑 `src/persona.txt` |
| 开场白 | 编辑 `src/beginning.txt` |
| 世界书 | 可视化编辑 `src/worldbook.json` |
| 内容数据 | 只在 `project.json` 声明了 `content` 的项目出现 |
| 规则 | 列出 sceneRules，单条读取 / 编辑 / 保存；写前做脚本语法检查；已标注的规则会显示 dynamicTrigger |
| 文件 | 浏览项目树，编辑白名单文本文件 |
| 资产 | 资产表：填外链、按图片 / 音频 / 视频 / 其他分组、编辑 tags、直接预览 |

## 内容数据

只有 `project.json` 声明了 `content` 的项目才出现。

- schema 模式：按 schema 生成「记录集合 / 单例文档 / 视图 / Schema / 原始数据」五个区。
  - 记录集合：左侧集合与记录列表，右侧按字段类型生成表单；支持文本、长文本、数字、布尔、单选、多选、标签（tags：已选 / 建议 / 自由输入三块，建议项不是白名单）、列表、引用、多选引用、资产（asset：`@资产名` 输入框 + 缩略图选择器 + 当前项目建议列表 + 解析预览，保存原值）、颜色、JSON。记录可复制、上移/下移、拖拽排序、删除（列表显示真实序号，搜索过滤后拖拽仍按完整数组定位）；工具栏可按集合导入/导出 JSON。
  - asset 字段输入 `@名` 时即时查当前资产表：名字不存在则输入框标红、预览区显示「资产表里没有」，选择器对应项不高亮；点缩略图选择器写入 `@资产名`，手动输入 URL 仍保留。保存内容数据前会扫描所有 asset 字段的 `@引用`（包括单例），有缺失就提示并阻止保存，不会 POST 半坏数据。
  - 单例文档：说明、规则、配置等只存在一份的文档。
  - 视图：列出 schema.views，直接编辑 `src/views` 下的文件，显示 inject 规则；保存后重新构建生效。
  - Schema：类型 / 集合 / 单例 / JSON 四个页，用表单管理类型、字段、集合、单例；高级属性在字段详情或 JSON 页改。
  - 原始数据：整份 `content.json` 的 JSON 逃生口。
- 字段的选项、默认值、必填、引用目标都由 schema 决定；工作台不内置「角色」「杂项」概念。

## 资产

「资产」页顶上就是资产表，按文件类型分组：

1. 填名字 + 外链，点「添加外链」；类型默认按扩展名推断，无扩展名的 CDN 地址在类型下拉里手动选。
2. 每行资产下方可编辑 tags：点建议胶囊添加，点已选胶囊的 × 移除，或输入任意标签回车；改动即时保存。建议项不是白名单。
3. 资产地址是单一真源：内容 asset 字段写 `@资产名`，其他内容 / SBK 字符串写 `{{asset:资产名}}`，构建 / 检查展开成地址；未知名字会报错。
4. 构建不生成资产规则；要 `{{art:名}}` 图片规则时，用 `mmd_asset action=rule` 生成候选再写进场景规则。
5. 点「预览」直接看图片、听音频、播视频；没有本地文件，也没有 `assets/`。
6. 资产组 `artwork.json` 的顶层 `groups`：工作台保存资产时保留它们，本期不提供组编辑 UI；要改组用 `mmd_asset action=groups_set`，查组用 `action=group groupBy=group`。

导入平台前，外链需要是公网地址；小图也可以用 data URL。

## 产物

概览页的构建与静态检查卡片会显示规则数拆分，例如「规则 49（项目 33 / SBK 运行时 16）」；旧构建记录没有 `ruleCounts` 时不显示这一项。概览摘要、构建、静态检查三处使用同一份 `ruleCounts` 与 `assetCount`；未构建时概览的规则数为空。构建与检查结果都带 `problems`（level / origin / code / message），卡片按 `origin` 展示分组；构建失败会明确显示失败与 `problems`（`mmd_check build=true` 另带 `build-failed`），资产表 JSON 损坏显示 `asset-json-invalid`，不会再出现「构建成功但 0 error」的旧假象。卡内运行时版本与当前插件不一致时，静态检查会多一条 `runtime-version` 警告，重新构建即可对齐。构建成功后，「产物」卡片给三个下载链接：

- `/mmd/download/<slug>/persona.txt`
- `/mmd/download/<slug>/worldbook.json`
- `/mmd/download/<slug>/regex.json`

构建返回的 `artifacts`（字节数与 sha256）和工作台下载的是同一批文件，可用来核对下载完整性；`ruleDiff` 只在工具调用里展示，工作台不单独渲染逐条 `entries`。

## 预览

「预览」在工作台内打开全屏层，不再开宿主右侧浏览器。源文件（人设/开场白/世界书/SBK/内容/规则/资产）比 `regex.json` 新时会先自动重建；否则已有预览直接走缓存，二次打开明显更快。首次生成约 10–20 秒，工具栏可强制重生成。改过 statusbar、sceneRules、CSS/JS/theme、资产或布局后都要看一眼实际页面。

预览片段供自动化使用。工作台路由 `/mmd/preview/<slug>/` 直接把 `preview-inner.html` 作为顶层文档返回，**不在 iframe 内**：根节点 `.mmd-preview-root`、内容区 `.mmd-preview-content`、页签 `.mmd-preview-tabs`、消息区 `.mmd-preview-messages`、输入区 `.mmd-preview-composer`、面板 `.mmd-preview-panel` 都在同一个顶层文档。boot 完成后给 `document.documentElement` 加 `mmd-preview-ready`、设 `window.__MMD_PREVIEW_READY__ = true`，并在 `document` 上派发 `mmd:ready`（detail 带 `selectors`）。`mmd_preview` 返回 `readyEvent` 与 `recommendedSelectors`；自动化等事件或等 class 即可，不需要进 frame，也不需要 `document.body.querySelector` 轮询兜底。

`preview.html` 是带外层 iframe 的整页下载包装，不是工作台预览的作用域；排查工作台自动化时不要按 `.pano-frame` 找内容。

预览按不可信内容隔离：`/mmd/preview/<slug>/` 响应带 CSP `sandbox allow-scripts allow-forms allow-modals allow-downloads`（没有 `allow-same-origin`），工作台内嵌 iframe 也用同一组 sandbox；预览里的 `localStorage` / `sessionStorage` 是响应时注入的内存 shim，刷新或重开即清空，读写不到工作台存储。CSP 仍允许预览发起 `http(s)` 图片、媒体与连接请求，外链内容要自己确认来源。最近一次构建失败（`.mmd/build.json` 的 `ok=false`）时，预览接口不会拿旧 `preview-inner.html` 冒充成功，而是返回 409 与 `problems`，工作台显示失败详情。
