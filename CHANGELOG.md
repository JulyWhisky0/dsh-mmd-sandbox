# Changelog

## 0.8.2

- 预览隔离：工作台预览 iframe 与概览 iframe 加 `sandbox="allow-scripts allow-forms allow-modals allow-downloads"`，去掉 clipboard 权限；`/mmd/preview/<slug>/` 响应加同组 CSP `sandbox`（不含 `allow-same-origin`）、`default-src 'none'` 与按需资源指令，另加 `nosniff` / `no-referrer` / `no-store`。预览页的 `localStorage` / `sessionStorage` 由响应注入的内存 shim 提供，刷新即清空，磁盘上的 `.mmd/preview-inner.html` 不注入。工作台主 Frame 仍是可信插件 UI，未加 sandbox，边界写入 `docs/security-model.md`。
- HTTP 边界：`registerWeb` 每次启动生成随机 token，`/mmd/` 下发 `mmd_token` HttpOnly + SameSite=Strict Cookie，API / 预览 / 下载校验 Cookie 或 `x-mmd-token`；Host 只允许回环地址（可加 `allowedHosts`）；写请求带 Origin 时必须同源；`?root=` 经 realpath 必须落在当前 DSH 活着的会话工作区或子目录内；JSON 请求要求 `application/json`；请求有 requestId，500 只回 `{ error: "内部错误", requestId }`，不回显路径或堆栈。
- 失败状态：`projectSummary.built` 与 `previewInfo.buildOk` 改读 `.mmd/build.json` 的 `ok`（无 `build.json` 的旧项目才回退到 regex 存在）；`previewInfo` 在 `buildOk=false` 时置 `stale=true`；`previewProject` 在构建失败时抛 `code=build-failed` 并带 `problems`，不覆盖旧 preview，POST 返回 409；工作台只在 `r.ok === true` 时显示构建成功，失败时展示错误与 problems。
- 预览提取：`build-preview.py` 新增 `--inner-out`，直接写未转义的 iframe 内层；引擎读取该文件后注入 favicon 并原子替换 `.mmd/preview-inner.html`，不再用正则抓 `srcdoc` 和手工 HTML 实体解码。
- 文件系统：新增 `lib/engine/fs-safe.mjs`（realpath containment、拒绝 symlink 写出、同目录临时文件 + rename、多文件 stage 后统一替换与失败回滚）；项目文件读写、tree、视图路径、内容写入与 schema/data 更新接入。构建器 `build_sbk.py` 的 `assetDir` / `presets` / `hostStyles` 必须落在项目 `src` 内（插件自带只读运行时是显式例外），越界报构建错误。
- `contentSchemaSet` 改为先校验新 schema，再用现有数据跑校验：不兼容返回 `{ ok:false, written:false, dataProblems }` 且不写任何文件；兼容时 schema、data 与 `project.json` 同事务写入。
- `type=module` 的规则脚本不再被 `vm.Script` 误报语法错误，改为明确提示平台按经典脚本执行、不支持 `import` / `export`。
- npm 包排除 `__pycache__` / `*.pyc` / `*.pyo`；新增 `tests/web.test.mjs` 覆盖 token、Host、Origin、root、content-type、预览 CSP、500 脱敏与构建失败 409；`docs/security-model.md`、`docs/audit-0.8.0.md` 处理状态、README、工作台 / 项目 / 内容 / 排错文档同步。
- 版本 0.8.2。

## 0.8.1

- SBK 运行时新增 `assets: "auto"`：按已归一化的 `modes` / `statusRenderer` 推导本次真正启用的内置模块，再走原有依赖闭包。基础恒为 `core.js` / `core-store.js` / `core-boot.js` / `theme.js`；`modes.status=true`（且 `statusRenderer="sbk"`）加 `protocol.js` / `hud.js` / `hud-render.js`，只开 `pinned` 加 `protocol.js`，`modes.chrome=true` 加 `theme-panel.js` / `ui-dock.js`。扩展组件 `ui-bubble` / `ui-inject` / `ui-codex` / `ui-map` / `ui-stage` 不自动加入；卡自己调用 `SBK.ui.*` 时仍写显式数组。
- 新项目模板的 `assets` 改为 `"auto"`：默认 status+chrome 装配 14 个模块、13 条运行时规则；关掉 status/chrome/pinned 并删掉 `mmd-snap` 后只装配 4 个模块、5 条运行时规则。显式数组与省略 `assets` 的行为、产物字节不变；`src/sbk` 的补缺/裁剪继续按实际 bundled 清单执行。
- 新增回归测试：auto 默认装配、无界面 auto 缩到基础模块、非数组且非 `"auto"` 的字符串报错；`knowledge/sbk.md`、`docs/project.md`、README、路线图同步。
- skill `mmd-sandbox-dev` 的 `knowledge/creation.md` 重写为 10 节创作手册：卡型与七步闭环、角色底座（冰山 / 关系阶梯 / 声音卡 / 信息不对称）、空间拓扑与开场、车卡与纯表单开场、多角色群像、行动判定与玩家主权、状态栏、卡内档案与 CG、中后段转幕、交付前压力测试与终检；示例改为审计补票据、断水封闸、地下七号道岔、夜潜厂区与三人对账。SKILL 的「内容创作」小节同步，`persona-opening.md` 保持交叉引用。
- 版本 0.8.1。

## 0.8.0

- 兼容 DSH 0.2.2-rc.2 / rc.3：根因是宿主 `defineTool` 在注册阶段按 schema DSL 校验每个参数，`mmd_content` 的 `value` 原先只有 `description`、没有 `type`，会抛 `JsonSchemaError: parameters.value.type must be ...`，导致插件 `apply` 中断、工具/工作台/技能全部不注册。本轮不再依赖宿主 `defineTool`：`lib/tools.mjs` 把紧凑参数表编译成标准 JSON Schema（`value` 编译为开放的 `{}`），通过稳定的 `ctx.tools.register` 注册，并在本地校验必填、类型与未知参数；移除 `@deepseek-ai/dsh-tools` peer，`dsh.engines.dsh` 放宽到 `>=0.2.2-rc.1`。测试覆盖 JSON Schema 编译、8 个工具注册与缺参/类型/未知参数，参数描述符缺 `type` 的静态守卫保留，并新增守卫禁止重新引入 `@deepseek-ai/dsh-tools` 依赖。
- 构建报告新增产物指纹与规则变更摘要：`mmd_build` 返回 `artifacts`（`regex.json` / `worldbook.json` / `persona.txt` 的项目内路径、字节数、sha256）与 `ruleDiff`（`firstBuild`、`total`、`added` / `removed` / `changed` / `unchanged`、最多 50 条规则名与 `truncated`）；`diff=true` 时额外返回逐条 `entries`（`added` / `removed` / `changed`，before / after 为指纹前 12 位），只影响返回值，不写文件、不改产物。`.mmd/build.json` 同步保存 `artifacts` 与不含 `entries` 的摘要。
- 构建与检查增加稳定错误分类：`problems` 每项为 `{ level, origin, code, message, rule?, line? }`，`origin` 固定为 `project` / `schema` / `content` / `assets` / `rules` / `sbk` / `build` / `runtime` / `preview`；`checkProject.checks` 每项也带 `origin`。覆盖 `rule-dead`、`rule-script-syntax`、`rule-size`、`asset-problem`、`content-problem`、`sbk-problem`、`build-problem` 等 code；保留 `errorMessages` / `warningMessages` 字符串数组兼容旧调用方。
- 修复构建错误被静默吞掉：`parseBuildMessages` 同时解析构建器的 WARNING `! ` 与 ERROR `x ` 行；`checkProject(build=true)` 在构建失败时记 `build-failed` 并合并构建器 `problems`，不再把失败构建报成 0 error。资产表 JSON 损坏时 `buildProject` 明确失败（`origin=assets`、`code=asset-json-invalid`），不继续构建、不覆盖旧产物；`.mmd/build.json` 记录该失败。`build_sbk.py` 非零退出时写 `.mmd/build.log` 并把解析出的真实 `problems` 附到异常上，`checkProject(build=true)` 合并这些分类，同时保留一条 `build-failed`。 `mmd_build` 工具遇到带 `problems` 的失败返回 `ok=false` 的结构化结果（不写新产物）；脚本语法错误会先备份再恢复旧的 `regex.json` / `worldbook.json` / `persona.txt` / `sbk-runtime.json`，只更新 `.mmd/build.log` 与失败 `.mmd/build.json`，旧产物字节与 sha256 不变。无法分类的环境异常仍抛出。
- 工作台前置校验：asset 字段输入 `@名` 即时查当前资产表，缺失时输入框标红、预览显示「资产表里没有」，并阻止保存内容数据；资产选择器带图片缩略图（音视频 / 其他用图标或文字），点击写入 `@资产名`，保留手填 URL 与 datalist；tags 字段拆成「已选 / 建议 / 自由输入」三块；multiselect 白名单语义不变。
- 版本可见：`buildProject` / `checkProject` / `projectSummary` 返回顶层 `pluginVersion` 与 `runtimeModules`（SBK manifest 的 `bundled`，无 manifest 为 `[]`）；`checkProject` 读 `.mmd/sbk-runtime.json`，插件版本与当前 `package.json` 不一致时给 `runtime-version` warn（`origin=runtime`），只提示、不自动改卡；重新构建后警告消失。
- 0.7.6 收口：成功构建后的 `runtime.restored` 只保留 prune 后仍存在的文件，`pruned` 保持完整清单；失败构建保留完整 `restored`、`pruned=[]`。
- 修复 PTC 工具结果不是 lossless JSON：未配置 `expectedMatches` 的规则曾以 `undefined` 自有属性出现在 `mmd_project action=rules|rule` 的返回值里，DSH 0.2.2-rc.3 的 PTC 绑定会拒绝并报 `tool "mmd_project" returned invalid output: value is not lossless JSON`。规则列表 / 详情改为仅在配置存在时输出该字段；`lib/tools.mjs` 在工具边界统一做一次 JSON 往返，剔除对象里的 `undefined`（数组中的 `undefined` 按 JSON 语义变 `null`），防止同类输出再次打到宿主。新增引擎层与工具层回归测试。
- 文档与工具描述同步；`npm test`、`npm run check:public`、`node --check` 通过。
## 0.7.6

- SBK 运行时按装配结果落盘：构建开始时把 `lib/vendor/sbk` 中缺失的文件补进 `src/sbk/`（不覆盖已有文件），成功构建后只保留本次 `assets` 闭包内的 `.js`，`base.css`、`协议说明.md` 与自定义文件不动；构建失败不裁剪。`runtime` 清单增加 `schemaVersion`、`pluginVersion`、每个模块的 `sha256`、本次 `restored` / `pruned`，并同时写进 `.mmd/sbk-runtime.json` 与 `build.json`。全量默认构建的产物字节不变。
- 资产组：`artwork.json` 顶层新增可选 `groups`，有序、可设 `label` 与 `default`；`key` 非空唯一，`items` 非空且引用已有资产、组内不重复，`default` 必须在组内（省略时取第一项）。`readArtwork` 返回补齐 label/default 的有效组；`saveArtwork` 显式传 `groups` 时严格校验，省略时保留现有组并过滤已删资产与空组，传 `[]` 清空；`assetGroupsSet` 只改 `groups`、`items` 原样写回；`checkProject` 用 `artwork-groups` 校验并定位组与资产名。`mmd_asset` 新增 `action=groups_set`，`action=group` 支持 `groupBy=group`（先套用过滤，空组省略，`default` 返回资产摘要或 null）。视图 helpers 新增 `assetGroup(key)`，返回 `{ key, label, items, default }`。工作台保存资产时保留 `groups`，本期不提供组编辑 UI。
- `singleton_patch` 新增 RFC 6901 `pointer` 与 `op=set|remove|add`，与 `patch` 二选一；支持数组 `-` 追加、`~` 转义与根替换；`dryRun=true` 完整计算、归一化与校验，返回 `wouldChange` / `changes`（最多 50 条、带 `truncated`），不返回整份单例、不写文件。`pointer` 编辑在快照之后派生，修复了 dry run 恒报未变化的问题。
- `mmd_project` 新增 `action=test_rule`：传入 `name` 与样例 `text`，按 slash / 裸字面量解析 `findRegex`，返回匹配区间、捕获组、命名组、全量 `matchCount`、替换结果、`changed` 和 `expectedMatches` 对账；匹配最多列 20 条、替换结果最多 20000 字符、输入上限 100000 字符，只读不写。规则不存在、正则非法、文本类型或长度非法都直接报错。
- 预览文档修正：工作台 `/mmd/preview/<slug>/` 直接把 `preview-inner.html` 作为顶层文档提供，稳定 class、`html.mmd-preview-ready`、`window.__MMD_PREVIEW_READY__` 与 `mmd:ready` 都在顶层，不需要进 frame；`preview.html` 只是带外层 iframe 的下载包装。0.7.5 条目里「前六类在 iframe 内、面板在外层」的说法已按此修正。
- 文档：README、CHANGELOG、docs/project、docs/content、docs/workbench、docs/roadmap、docs/troubleshooting、knowledge/artwork、knowledge/content、knowledge/regex、knowledge/sbk、knowledge/platform 与 SKILL 工具面同步；`npm test` 与 `npm run check:public` 通过。

## 0.7.5

- 资产条目新增可选 `tags`（字符串数组）：保存时 trim、拒绝空项、去重并保留首次顺序，空数组等同省略；`readArtwork` / `assetList` / 视图 `asset()` 回显 tags。未打标签的资产照常构建，tags 不参与构建。
- `mmd_asset` 新增 `action=list` 的 `type` / `tag` / `keyword` 组合过滤与 `action=group`（`groupBy=tag|type`）；tag 精确匹配且不区分大小写，keyword 在 name/src/note/tags 中做包含匹配，未打标签归入 `__untagged__`。查询只读，不写项目。
- `mmd_content` 新增 `action=record_list`：`collection` + `offset` / `limit`、`fields` 投影（自动含 id）、`sort` / `order`、等值 `filter`（数组字段按包含），返回 `total` / `items` / `nextOffset`；分页、空集合、未知 collection / 字段与非法参数都有测试。
- 统计口径统一：`projectSummary` 增加 `ruleCounts` 与 `assetCount`，build / check / inspect 对同一已构建项目返回完全一致的数值；优先读 `.mmd/build.json`，无构建记录时回退到「当前 regex + 当前配置」计算；未构建时 inspect 的 `ruleCounts` 为 null。
- 预览可测试性：根节点、内容区、页签、消息区、输入区、面板加 `.mmd-preview-*` 稳定 class。工作台把 `preview-inner.html` 作为顶层文档提供，这些 class 都在顶层；boot 后给 `document.documentElement` 加 `mmd-preview-ready`、设 `window.__MMD_PREVIEW_READY__ = true` 并派发 `mmd:ready`，`previewInfo` / `mmd_preview` 返回 `readyEvent` 与 `recommendedSelectors`。`preview.html` 只是带外层 iframe 的下载包装，不是工作台预览的作用域。`mmdsandbox-sim.js` 的平台 message scope 模拟保留，预览侧没有额外查询补丁要删。
- 工作台资产行新增 tags 编辑：建议胶囊、已选胶囊移除、自由输入回车，改动即时保存；标签只用于检索与分组。
- 文档：README、`knowledge/artwork.md`、`knowledge/content.md`、SKILL、docs 同步；`npm test` 与 `npm run check:public` 通过。

## 0.7.4

- `src/sbk.config.json` 新增可选 `assets`（模块文件名数组）：只装配列出的模块 ∪ 依赖闭包 ∪ `core-boot.js`，按固定装载顺序输出，书写顺序不影响产物；依赖闭包自动补齐并写进构建日志（`bundled N/19, auto: …`）。未知模块名或运行时缺文件在构建期报 ERROR，不再静默带病出包。
- 省略 `assets` 时仍是全量 19 个模块，产物与 0.7.3 逐字节相同；按需装配的清单写到 `runtime` 清单文件，`mmd_build` 返回的 `runtime` / `projectSummary.runtime` 与构建日志给出 bundled / auto / skipped，`mmd_project action=inspect` 回模块清单。裁掉 `protocol.js` 时 `sbk-boot` 不再下发 `protocolTag`，避免每条消息在控制台打一条启动 WARN；全量构建的 boot payload 与 0.7.3 逐字节不变。
- `statusRenderer`（`"sbk"` 默认 / `"custom"`）：声明状态面板由卡自己渲染。`custom` 要求 `modes.status=false`，跳过「`modes.status` 关着但 `sbk-snap` 仍产出 `--raw` 外壳」的 ERROR 与「协议块没有渲染出口」的 WARN，改为检查至少一条场景规则的 `findRegex` 含 `protocolTag`，没有则 WARN；非法取值报配置 ERROR 并回退 `sbk`。
- `lib/vendor/sbk` 19 个模块与 `base.css` 的注释按契约重写：文件头只写职责 / 公开 / 依赖 / 坑，正文只留不变量与反直觉约束；删除外部资料引用、修复史、用户反馈叙事与体积史。剥掉注释后 19/19 文件字节与改前相同，`base.css` 剥注释字节相同；注释行 1018 → 291、注释字节占比 34.1% → 12.2%、emoji 109 → 0。风格约定见 `docs/comment-style.md`。
- 测试：新增按需装配（默认一致、闭包补齐、未知模块、缺文件）与 `statusRenderer`（合法跳过、非法报错、无协议规则 WARN）用例；`npm test` 与 `npm run check:public` 通过。
- 文档：`knowledge/sbk.md` 补 `assets` / `statusRenderer`，`docs/project.md` 补配置字段，README 与路线图同步。

## 0.7.3

- `sceneRules` 新增可选 `dynamicTrigger`（字符串或字符串数组）：它表示该可见规则由模型在运行时产出触发串，构建 / 检查只跳过这条规则自己的 dead-rule WARN；字符串不能为空、数组项不能为空，空数组等同未标注。
- 注记不进入 `regex_scripts`，不改变 regex / worldbook / persona 任何产物字节，也不跳过 error、长度、语法、CSP、净化、预算等检查；没有注记时行为不变，不硬编码任何 scriptName。
- 构建 / 检查报告的规则数拆成项目规则与 SBK 运行时规则：例如 49 = 33 + 16；build / check 返回 `ruleCounts {total, project, runtime}`，报告文案为「规则数 49 / 130（项目 33 / SBK 运行时 16）」。`mmd_project rules` 仍只列项目规则。
- 工作台构建与静态检查卡片显示规则数拆分；`mmd_project action=rules|rule` 回显已标注规则的 `dynamicTrigger`（未标注省略），只读信息、不改产物；`dynamicTrigger` 的示例与「误标会掩盖真死规则」写入 skill knowledge、README 与排错文档。
- 新增回归测试：无注记仍报 1 条 WARN，有注记只掉这条 WARN、三产物字节不变、regex 规则仍恰好四键、非法注记报错、`ruleCounts` 与 `projectRules` 一致。
- 文档：协议标记不再「一律方括号」，改为「信封 + 字段」两层——默认信封 `<状态>…</状态>` 只给场景规则看（剥壳后标签消失），字段 `[键=值]` 剥壳不动、规则没命中也能按行解析；交给 SBK 原生 status / pinned / hydrate 的块仍用 `[状态]` + `键: 值`，因为那些路径读 textContent。选择表在 `knowledge/platform.md` §7.1，`SKILL.md`、`persona-opening.md`、`sbk.md`、`quality.md`、`build_sbk.py` 与 `lib/vendor/sbk/协议说明.md` §1.1 同步。

## 0.7.2

- 资产地址改为单一真源：schema 的 `asset` 字段支持 `@资产名`，内容数据任意字符串与 `sbk.config.json`（含 `sceneRules.replaceString`、`statusbar`）支持 `{{asset:资产名}}`；构建 / 检查按 `src/artwork.json` 解析成 `src`，未知名字报错，内容源文件不被改写。
- 解析顺序固定为「先解析 `@file` 与 `sceneRules`，再展开资产占位」，规则文件里的占位同样生效；继续接受 http(s) / data URL。
- `renderViews` helpers 增加 `asset(name)` / `assetUrl(name)`，视图收到的 data 已解析资产引用。
- `mmd_content` 新增 `singleton_patch`（JSON Merge Patch）：对象递归合并、`null` 删除键、数组整体替换；合并后整体校验，失败不落盘，返回 `{ singleton, value, ...saved }`；`singleton_put` 仍为整份替换。
- 工作台资产字段编辑器改为 `@资产名` 输入 + 当前项目资产建议列表 + 解析预览，保存仍写 `@资产名` 原值。
- 工作台页与 `preview-inner.html` 顶部使用 `icon.svg` 的内联 data URI 作为 favicon，不依赖 `/favicon.ico` 路由。
- 同步更新 `knowledge/artwork.md`、`knowledge/content.md`、`SKILL.md`、README、docs 与测试。

## 0.7.1

- 新增 `tags` 字段类型：值是字符串数组，每项非空且不重复；`options` / `vocabulary` 只作建议项，任何非空标签都能写入；支持 `minItems` / `maxItems`。
- 工作台字段控件新增 tags 编辑器：已选标签胶囊可移除，未选建议项可一键添加，也可自由输入回车添加；字段表与字段详情显示建议 / 词表信息，字段编辑支持项数上下限。
- `multiselect` 仍是白名单，本次不改其校验语义；文档补充 tags 与 multiselect 的区别。

## 0.7.0

- 资产表改为纯登记簿：构建、检查、预览不再为 `image` 资产生成 `mmd-art-*` 规则，也不再追加到 `sceneRules`；依赖自动规则的项目需要自己补规则，或改用 `mmd_asset action=rule` 按需生成。
- `mmd_content` 新增 `record_move`（`to` 或 `before` / `after`）：数组顺序是唯一真源，返回新顺序；工作台记录列表支持拖拽排序并显示真实序号，保存链路不变。
- `mmd_asset` 增加 `action`（默认 `list`）：`action=rule` 按资产名返回可直接写入 `sceneRules` 的 `{{art:名}}` 候选规则，支持 `template` / `className` / `alt` / `loading`；只读、不落盘，只接受 `image` 资产。
- 引擎新增 `assetRule(root, slug, opts)`；`mmd_build` 工具描述明确「资产表只校验、不生成规则」。
- `knowledge/artwork.md`、`SKILL.md`、`knowledge/regex.md`、README、docs 与工作台资产页提示同步为「登记簿 + 按需生成」。

## 0.6.0

- 移除 legacy 内容库运行时、旧内容编辑器与旧内容渲染器：插件只支持 schema 内容库。
- 移除旧内容迁移器、迁移预览接口与工作台迁移弹窗；删除 `lib/engine/content.mjs` 与 `lib/engine/content-migrate.mjs`。
- `mmd_content` 移除 `migrate` / `get` / `put` / `put_role` / `delete_role` / `put_misc`；工作台只保留 schema 内容页。
- `project.json` 的 `content` 必须声明 `schema`；只写 `file` / `templates` 的旧项目会被构建、检查与内容接口拒绝。
- 旧卡升级前先在 0.5.x 完成迁移；0.6.0 不再提供迁移通道。

## 0.5.0

- 工作台新增 schema 结构编辑器：类型 / 集合 / 单例 / JSON 四个页，支持增删类型与字段、字段详情、继承/fieldSets、集合 primary/defaults/presets、单例 required/defaults。
- 记录集合新增复制、上移/下移、按集合导入/导出 JSON；复制主项时自动清空 primary 字段。
- 多选引用（`ref.multiple`）加入工作台控件。
- 新增视图页：列出 `schema.views`，直接编辑 `src/views` 文件并显示每条视图的 `inject` 规则。
- legacy 内容库新增「迁移预览」：查看旧/新数量、迁移警告、schema/data 错误，并可生成候选文件。
- 新增 `GET/POST /mmd/api/project/<slug>/content-migrate`；引擎新增只读 `contentMigrationPreview`。
- legacy 适配器不再为 `界` 生成额外字段，只保留 `世界` 收敛警告。

## 0.4.0

- 内容库从固定「角色 / 字段 / 选项 / 杂项」升级为项目自己的 schema：`types` / `fields` / `collections` / `singletons` / `refs` / `constraints` / `views` / `inject`；插件只做声明校验、记录 CRUD、视图渲染与注入。
- 新增 `content.schema.json` 与 schema 数据模式；旧 `content.json` + `content-templates` 保留为 legacy，构建仍可用。
- `mmd_content` 新增 `schema_get` / `schema_set` / `record_get` / `record_put` / `record_delete` / `singleton_get` / `singleton_put` / `validate` / `migrate`；写前按 schema 校验。
- `mmd_build` 支持 `views/*.mjs` 与 `.txt/.html/.css` 视图，按 schema 的 `inject` 写入 sceneRules；不再硬编码 `CM_DATA`。
- `mmd_check` 增加 schema、数据、视图文件与注入目标校验。
- 工作台「内容数据」按 schema 动态生成集合、记录、单例与字段控件；保留 legacy 编辑器。
- 新增 legacy 内容适配器：`mmd_content action=migrate` 默认只生成候选 `content.schema.json` / `content.migrated.json`，`activate=true` 才切换并备份 `content.legacy.json`。
- 新增 `docs/content.md`、skill 的 `knowledge/content.md` 与 `templates/content/` 三套示例（最小单例 / 多角色 / 设定集）及视图示例。
- 工作台文件白名单允许 `content.schema.json` 与 `src/views` 视图文件。

## 0.3.0

- 资产表改为纯外链 / data URL：移除 `assets/` 目录、上传接口与本地资产路由；工作台按图片 / 音频 / 视频 / 其他分组，直接预览外链。
- 资产类型支持显式指定，无扩展名的 CDN 地址可手动标成图片 / 音频 / 视频；图片在构建时生成 `{{art:名}}`，其余类型只登记。
- 预览改为工作台内全屏层，不再打开宿主浏览器面板；`preview.json` 按 `regex.json` 的 mtime 缓存，二次打开走缓存，支持 `force` 重生成。
- 预览现在同时比对 build 输入（人设/开场白/世界书/SBK/内容/规则/资产）的 mtime：源文件比 `regex.json` 新时自动重建，不再静默展示旧卡。
- `mmd_preview` 设置 `DSH_WEB_URL` 或 `config.baseUrl` 时返回绝对 URL，并给出 `relativeUrl`。
- 新增 `mmd_content` 与 `mmd_worldbook`：内容库角色/杂项读写、世界书条目读写与 keys 设置、绿灯 key 启发式 lint。
- 世界书模板改为标准 `entries` 对象 map；文档修正 position 4 / selective 的口径：它们是取舍，不是平台硬门禁。
- 会话视图按 dsh-context 的做法标记 `[data-conversation-scroll]`，隐藏普通 composer（保留审批/计划确认），iframe 撑满整列；输入框不再占在下方。
- 新增场景规则工具：`mmd_project` 的 `rules` / `rule` / `patch_rule`，单条读写不碰整份 SBK 配置。
- `replaceString` 支持 `@file:rules/<name>.js`，大脚本可放 `src/rules/`，构建时读入；工作台新增「规则」页。
- build / check 用 V8 编译每条 `<script>`，语法错误进 `scriptErrors`；`patch_rule` 写前拒绝坏语法。
- build 与 check 的 WARN 同源：build 的 `warningMessages` 并入 check，两者数量一致；build 写完整 `.mmd/build.log`。
- `mmd_project inspect` 只回统计与预览，不再塞人设/开场白全文；新增分页 `read`。
- 文档按资产类型重写，明确正文 `{{art:}}` 与非正文直接引用地址的分工；修正 `validate` 不查脚本语法的说明。
- 清理根目录 Playwright 临时目录。

## 0.2.0

- 新增 `mmd_init`：在空白工作区的 `projects/<slug>/` 生成完整项目骨架，含人设、开场白、世界书、SBK 配置、SBK 运行时、素材目录与资产表。
- 工作区改为从会话 cwd 解析（工具用 `exec.agent.cwd`，工作台用会话列表），不再写死任何本机路径。
- Python 改为运行时自动探测：`python3` → `python` → `py -3`；不再提供 `config.python` / `MMD_PYTHON` 开关。
- `cordis.patch.yml` 去掉 `workspace` 与 `python` 配置。
- 抽出 `templates/project/`，脚手架不再依赖任何具体角色卡。
- 工作台：工作区候选接口 `/mmd/api/roots`、手动工作区路径、资产表上传与外链、三产物下载。
- 资产表按文件类型（image / audio / video / other）自动分组；图片生成 `{{art:名}}` 规则，音视频只登记地址。
- 知识库改为自包含：`platform` / `sbk` / `persona-opening` / `worldbook` / `regex` / `artwork` / `components` / `samples` / `quality`，移除三份旧 skill 的原样拷贝。
- 删除插件里的生图文档与工作流引用；素材改为上传或外链。
- 文档按可公开仓库重写，代码与文档不再出现本机路径。