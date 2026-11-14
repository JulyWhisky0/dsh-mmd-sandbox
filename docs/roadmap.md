# 路线图

本文记录插件已交付的能力与下一步计划。计划按「卡侧真实问题 → 插件能力」推进，不预设卡的业务结构；一次性工作不固化进插件。

## 已交付

| 版本 | 内容 |
| --- | --- |
| 0.7.0 | 资产表改为纯登记簿，构建不再自动生成 `{{art:名}}` 规则；`mmd_asset action=rule` 按需生成；`mmd_content action=record_move` 与工作台拖拽排序 |
| 0.7.1 | `tags` 字段类型：值为字符串数组，options / vocabulary 只是建议，不是白名单 |
| 0.7.2 | `@资产名` 与 `{{asset:名}}` 单一引用、内容渲染 helpers 的 `asset()` / `assetUrl()`、`singleton_patch`、内置 favicon |
| 0.7.3 | `dynamicTrigger` 注记（只抑制对应 dead-rule WARN）、`ruleCounts` 拆分为项目规则 / SBK 运行时规则 |
| 0.7.4 | SBK 运行时 `assets` 按需装配（依赖闭包自动补齐、装配清单进构建报告）、`statusRenderer` 自管状态面板声明、SBK 模块注释契约化 |
| 0.7.5 | 资产 `tags` 与 `list` / `group` 查询、`record_list` 分页投影排序过滤、build / check / inspect 统一 `ruleCounts` + `assetCount`、预览稳定 class 与 `mmd:ready` |
| 0.7.6 | SBK 运行时自动补缺与按装配裁剪、显式资产组（`groups` / `groups_set` / `assetGroup`）、`singleton_patch` 的 `pointer` / `dryRun`、`mmd_project action=test_rule` |
| 0.8.0 | 构建产物指纹 `artifacts` 与 `ruleDiff`（可选逐条 `entries`）、稳定错误分类 `problems`（origin / code，含 `build-failed` 与 `asset-json-invalid` 收口）、工作台 asset 前置校验与缩略图选择器、`pluginVersion` / `runtimeModules` 与 `runtime-version` 警告 |
| 0.8.1 | SBK `assets: "auto"`：按 `modes` / `statusRenderer` 推导内置运行时模块并补依赖闭包；新项目模板默认 auto，无界面卡自动缩到基础模块；skill 内容创作手册扩展到卡型、车卡、状态栏、判定、群像、档案 / CG 与交付前终检 |
| 0.8.2 | 安全与数据完整性：预览 sandbox/CSP 与 storage shim；HTTP token / Host / Origin / 工作区白名单；构建失败预览返回 409 + `problems`；项目文件与构建器输入 realpath containment、原子事务写；`--inner-out` 取代 srcdoc 正则提取；`type=module` 明确报错；npm 包排除 `__pycache__` |

## 计划

### P0 资产元数据与查询（0.7.5 已交付）

资产表目前只有 `type`（image / audio / video / other，按文件类型分）。卡侧需要「用途」维度（立绘、表情差分、场景、Logo、BGM…），但各卡维度不同，插件不预置分类法。

- 资产条目新增可选 `tags: string[]` 与 `note`；tags 是自由字符串，不做枚举校验，缺省表示未分类。
- `mmd_asset action=list` 支持按 `type` / `tag` / 关键词过滤；`action=group` 按标签或类型分组返回。
- 工作台资产条目加标签编辑；文档写明「模型读清单 → 自行分类 → 写回 tags」的流程。
- 验收：未打标签的资产照常构建；按标签能筛出目标资产；分类由模型判断。

### P0 内容批量读取（0.7.5 已交付）

- `mmd_content action=record_list`：`collection` + `offset` / `limit` + `fields` 投影 + `sort` / `order` + 简单过滤，返回 `total` / `items` / `nextOffset`。
- 验收：批量核对几十条记录时不再整份读 `content.json`；分页边界与空集合有测试。

### P0 统计口径统一（0.7.5 已交付）

- `mmd_project action=inspect` 返回与 `build` / `check` 同源的 `ruleCounts`（total / project / runtime），并补 `assetCount`。
- 验收：同一项目三个入口的规则数完全一致。

### P0 预览可测试性（0.7.5 已交付）

预览是唯一能验证渲染与交互的入口，但自动化只能靠 DOM 结构猜层级（如 `sbk-dk__tab` 与 `.cm-tab` 同名不同层）。

- 预览侧没有额外的 `document.querySelector` 补丁；`mmdsandbox-sim.js` 里的是平台 message scope 模拟，保留。给内容区、页签、面板加按角色命名的稳定 class。
- boot 完成后派发 `mmd:ready` 事件；`mmd_preview` 返回就绪事件名与推荐选择器。
- 净化会删除自写 `data-*`，只约定 class 与事件。
- 验收：自动化脚本无需 `document.body.querySelector` 兜底；稳定 class 在各分区可用。

### P1 运行时按装配结果落盘（0.7.6 已交付）

- `src/sbk/` 只保留 `assets` 闭包内的模块；缺失模块在构建时从插件补入（不覆盖本地修改），成功构建后裁剪未打包的 `.js`，失败不裁剪；`runtime` 记录每个 bundled 模块的 sha256 与本次 restored / pruned。
- 验收：默认构建字节不变；`src/sbk/` 从 19 个文件降到实际模块数；给 `assets` 加一个模块能自动补文件并成功构建。

### P1 资产组（0.7.6 已交付）

- `artwork.json` 顶层 `groups` 支持有序组（`key` / 可选 `label` / 可选 `default` / `items`），视图 helper `assetGroup(key)` 返回 `{ key, label, items, default }`，切换逻辑留在卡侧。
- `mmd_asset action=group groupBy=group` 查询，`action=groups_set` 只改 `groups`；`saveArtwork` 省略 `groups` 时保留并过滤。
- 验收：三张以上立绘不改 schema；现有两槽写法保持兼容。

### P1 `singleton_patch` 精确路径与 dry run（0.7.6 已交付）

- 支持 RFC 6901 `pointer` 与 `op=set|remove|add`；`dryRun: true` 返回 `wouldChange` / `changes` 但不落盘。
- 验收：非法路径与校验失败时文件不变；dry run 结果与真实写入一致。

### P1 规则样例验证（0.7.6 已交付）

- `mmd_project action=test_rule`：传入样例文本，返回匹配区间、捕获组、全量 matchCount 与替换后可见内容，并对账 expectedMatches；可与 `dynamicTrigger` 注记配合。
- 验收：普通规则与运行时规则都能给出可复现结果，不改产物。

### P2 构建报告补产物指纹（0.8.0 已交付）

- `mmd_build` 返回 `artifacts`（路径、字节数、sha256）与规则变更摘要；可选 `diff` 只报告变化，不重写产物。
- 0.7.6 元数据收口：成功构建后 `runtime.restored` 只记录 prune 后仍存在的文件，`pruned` 保持完整；失败构建保留完整 `restored`、`pruned=[]`。

### P2 错误分类（0.8.0 已交付）

- errors / warnings 增加稳定的 `origin`（schema / content / sbk / rules / assets）与 `code`，自动化不再靠匹配中文文案。

### P2 工作台前置校验（0.8.0 已交付）

- asset 字段输入 `@名` 时即时查资产表；资产选择器带缩略图；标签编辑与 `vocabularies` 建议分离。

### P2 版本可见（0.8.0 已交付）

- build / check 返回 `pluginVersion` 与实际装配的模块清单；卡内运行时与插件版本不一致时给一条 warn，只提示，不自动改卡。

### 建议节奏

- **0.7.5（已交付）**：资产元数据与查询、内容批量读取、统计口径统一、预览可测试性。
- **0.7.6（已交付）**：运行时按装配落盘、资产组、`singleton_patch` 精确路径、规则样例验证。
- **0.8.0（已交付）**：构建报告、错误分类、工作台前置校验、版本可见。
- **0.8.2（已交付）**：安全与数据完整性收口；详见 [security-model.md](security-model.md) 与 [audit-0.8.0.md](audit-0.8.0.md) 的处理状态。
- **0.9**：工程质量：Web/API 与 Python 发布流程测试、`npm pack` 清单校验、拆大文件与合并重复校验逻辑；P0-1 的项目视图进程隔离不在本轮范围。

## 不做

- **项目一次性维护脚本**。按项目当期情况写临时脚本，跑完即弃；不进入插件的工具面与文档，插件只负责让 `build` / `check` 的报错本身准确。
- **固定资产分类法**。分类维度随卡而异，插件只提供 `tags` 与查询能力，分类由模型判断。
- **生图与本地资产**。插件不生成图片、不保存本地文件，地址一律外链或 data URL。
