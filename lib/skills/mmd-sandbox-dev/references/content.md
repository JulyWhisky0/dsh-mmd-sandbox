# Schema 内容库

## 1. 先判断与三层结构

不是每张卡都需要内容库。只有**需要重复编辑、UI 展示或跨记录复用**的结构化数据才建；纯人设 + 开场白不建。

设计前先答五问：① 哪些是记录集合（角色/地点/词条/日志）？② 哪些是单例文档（说明/规则/总纲）？③ 各字段类型？④ 哪些字段引用别的集合？⑤ 如何进卡（`views` + `inject`，或脚本读取）？

```text
src/content.schema.json   结构定义
src/content.json          数据文件
src/views/*               渲染视图（.mjs/.js 动态 import；.txt/.html/.css 按文本占位）
```

在 `project.json` 中声明（缺少 `content.schema` 的 `content` 声明会被构建与检查拒绝）：

```json
{ "content": { "schema": "content.schema.json", "file": "content.json" } }
```

---

## 2. Schema 原语、字段类型与数据规范

- **顶层原语**：`types`（实体类型与 `fields`）、`fieldSets`（可复用字段组）、`collections`（记录集合）、`singletons`（单例文档）、`vocabularies`（可复用词表）、`defaults` / `presets`（默认记录）、`primary` / `min` / `max` / `unique`（集合约束）、`views` / `inject`（渲染与注入）。
- **12 种字段类型**：`text` / `longtext` / `number` / `boolean` / `select` / `multiselect` / `tags` / `list` / `ref` / `asset` / `color` / `json`。
  - `tags`：自由非空字符串数组（保存去重，`options`/`vocabulary` 仅作建议，可用 `minItems`/`maxItems` 限项数）；区别于 `select`/`multiselect`（`options` 为严格白名单）。
  - 字段 key 不能为 `id`，不能含空白。
- **数据格式**：

```json
{
  "version": 1,
  "collections": { "characters": [{ "id": "alan", "name": "阿岚", "role": "主角" }] },
  "singletons": { "guide": { "intro": "雨夜开始。" } }
}
```

- 未知字段默认报错；`json` 仅给不透明配置，不当垃圾桶；`ref` 必须存在；`primary` 在集合非空时恰好一条。
- **避免重复键（角色模板原则）**：`type.character` 与 `fields` 只定义一次，用 `collection.defaults` / `presets` 提供默认值，每条记录只填差异，用 `primary` 声明唯一主角。
- **资产引用**：`asset` 字段优先写 `@资产名`（也接受外链/`data:` URL），写入前即校验资产存在且工作台标红阻断；其他字符串或 `json` 内写 `{{asset:名}}`，构建时解析不改写 `content.json`（完整引用与资产组语法见 [artwork.md](artwork.md) §3）。

---

## 3. 读写、排序与分页检索（`mmd_content`）

```text
mmd_content(action="summary", slug=...)
mmd_content(action="schema_get", slug=...)
mmd_content(action="schema_set", slug=..., schema={...})
mmd_content(action="record_list", slug=..., collection="characters", offset=0, limit=20, fields=["id","name","role"], sort="name", order="desc", filter={role:"主角"})
mmd_content(action="record_get", slug=..., collection="characters", id="alan")
mmd_content(action="record_put", slug=..., collection="characters", record={...})
mmd_content(action="record_delete", slug=..., collection="characters", id="alan")
mmd_content(action="record_move", slug=..., collection="characters", id="alan", to=0 | before="baizhi" | after="baizhi")
mmd_content(action="singleton_get", slug=..., singleton="guide")
mmd_content(action="singleton_put", slug=..., singleton="guide", singletonValue={...})
mmd_content(action="singleton_patch", slug=..., singleton="guide", singletonPatch={...})
mmd_content(action="singleton_patch", slug=..., singleton="guide", pointer="/data/moods/-", op="add", value="雨夜", dryRun=true)
mmd_content(action="validate", slug=...)
```

- **事务化 `schema_set`**：先校验新 schema，再用现有数据按新 schema 校验；不兼容返回 `{ ok: false, written: false, dataProblems }` 且 schema、数据与 `project.json` 均不写入；兼容才原子写入三者。
- **数组顺序唯一真源（`record_move`）**：无独立 `order` 字段，新记录追加末尾；`to`（0-based 最终下标）、`before`、`after` 三选一，返回新顺序 id 列表。
- **分页与过滤（`record_list`）**：`offset` 默认 0、`limit` 默认 50（1..200）；返回 `{ total, offset, limit, items, nextOffset, fields }`；`fields` 投影自动将 `id` 置首；`sort` 支持顶层字段或 `id`（`asc`/`desc`，空值垫底、等值保序）；`filter` 等值比较（数组字段传标量表包含、传数组表全包含）；未知集合/字段或非法参数直接报错。
- **单例补丁（`singleton_patch`）**：
  - `singletonPatch`：JSON Merge Patch（对象递归合并、`null` 删键、数组整替）；`singleton_put` 为整份替换。
  - `pointer`（RFC 6901，与 `singletonPatch` 互斥）：配 `op`（`set` 默认 / `add` / `remove`），支持 `~0`/`~1` 转义、数组下标与 `-` 追加；根路径仅可替换为对象，不可 `remove`。
  - `dryRun=true`：完整归一化并校验，返回 `{ dryRun: true, wouldChange, changes, truncated }`（`changes` 最多 50 条），不落盘；任何路径或校验失败均不落盘。

---

## 4. 视图渲染、注入与问题码

```js
// src/views/data.mjs
export default function render({ schema, data, helpers }) {
  return helpers.wrapScript('window.__CARD_DATA__ = ' + helpers.json(data))
}
```

```json
{ "views": { "data": "views/data.mjs" }, "inject": [{ "rule": "card-data", "view": "data" }] }
```

- **构建顺序**：解析 `sceneRules` 与 `@file` → 展开配置 `{{asset:*}}` → 校验内容数据并解析数据内 `@名` / `{{asset:名}}` → 渲染视图（`data` 已含解析后的地址）→ 按 `inject` 写入 `sceneRules`。
- **`.mjs` `helpers`**：`json` / `esc` / `js` / `quote` / `byId` / `collection` / `singleton` / `wrapScript` / `asset` / `assetUrl` / `assetGroup(key, { optional })` / `assetGroupOptional(key)` / `import(rel)`。
- **多视图复用与防缓存**：优先推荐单数据视图模式（只写一个 `views/data.mjs` 导出 `window.__CARD_DATA__` 供多条前端规则消费）。确需多视图共享服务端辅助函数时，将公共模块放在 `src/views/`（**不要登记进 `schema.views`**，避免触发 `content-view-unused` 告警），在各视图里通过 `const shared = await helpers.import('./shared.mjs')` 加载——路径严格限制在 `src/` 内且按文件内容摘要自动失效 ESM 缓存；勿在运行中的会话里写静态 `import './shared.mjs'`，否则热编辑共享文件不刷新。
- **文本视图（`.txt`/`.html`/`.css`）占位**：`{{json}}`、`{{schema}}`、`{{data}}`、`{{collection:名字}}`、`{{singleton:名字}}`、`{{field:集合:记录id:字段}}`。
- **问题码**：内容数据问题归 `origin=content` / `code=content`，schema 问题归 `origin=schema` / `code=content-schema`，资产引用缺失归 `origin=assets` / `code=asset-ref`，未注入视图与重复注入分别报 `content-view-unused` 与 `content-inject-duplicate`。
- **内置示例**：`templates/content/minimal`、`characters`、`lexicon`、`views-example`。
