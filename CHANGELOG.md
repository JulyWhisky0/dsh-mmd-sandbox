# Changelog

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