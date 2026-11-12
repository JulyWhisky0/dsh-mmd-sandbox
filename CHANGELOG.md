# Changelog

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