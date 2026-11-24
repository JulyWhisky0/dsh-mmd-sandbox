# 内容库

## 先判断

不是每张卡都要内容库。只有需要重复编辑、UI 展示、跨记录复用的数据才建。只有人设和开场白时不建。

五个问题：

1. 哪些是记录集合（角色、地点、词条、日志）？
2. 哪些是单例文档（说明、规则、总纲）？
3. 每个字段是什么类型？
4. 哪些字段引用别的集合？
5. 数据怎么进卡（views + inject，还是脚本直接读）？

## 三层

```text
src/content.schema.json   结构
src/content.json          数据
src/views/*               渲染（.mjs/.js 动态 import；.txt/.html/.css 按文本占位）
```

project.json：

```json
{ "content": { "schema": "content.schema.json", "file": "content.json" } }
```

没有 `content.schema` 的 `content` 声明会被构建与检查拒绝。

## 原语

- types：实体类型；fields 定义字段。
- fieldSets：可复用字段组。
- collections：记录集合。
- singletons：单例文档。
- vocabularies：可复用词表。
- defaults / presets：默认记录。
- primary / min / max / unique：项目约束。
- views / inject：渲染与注入。

字段类型：

text / longtext / number / boolean / select / multiselect / tags / list / ref / asset / color / json

`tags` 是字符串数组：每项非空、数组内不重复；`options` / `vocabulary` 只是建议项，任何非空标签都能写入，可用 `minItems` / `maxItems` 限制项数。`select` / `multiselect` 的 options 是白名单，两者语义不同。

字段 key 不能是 id，不能含空白。

## 数据

```json
{
  "version": 1,
  "collections": {
    "characters": [{ "id": "alan", "name": "阿岚", "role": "主角" }]
  },
  "singletons": {
    "guide": { "intro": "雨夜开始。" }
  }
}
```

未知字段默认报错。json 只给真正不透明的配置，不当垃圾桶。ref 必须存在；primary 在集合非空时恰好一条；asset 字段可以写 `@资产名` 或外链 / data URL。

## 资产引用

地址只在 `artwork.json` 里维护一次；内容数据不要复制 URL。

- asset 字段写 `@立绘`：构建、检查、内容写入前按当前项目的资产表解析成 `src`；未知名字报 `引用不存在的资产`。工作台保存的仍是 `@立绘`；输入 `@名` 时即时标红，保存内容数据前会扫描所有 asset 字段（含单例），有缺失就提示并阻止保存。
  工作台资产选择器带缩略图（图片懒加载，音视频 / 其他用图标或文字），点击写入 `@资产名`；手动输入 URL 仍保留。
- 其他字符串或 json 内部写 `{{asset:BGM}}`：构建 / 检查时展开成地址；未知名字直接报错，不会留下占位。源 `content.json` 不会被改写。
- asset 字段也接受 `https://` / `http://` / `data:` 地址；有对应资产名时优先写 `@名`，保持地址单一真源。

## 顺序

数组顺序是唯一真源：新记录追加到末尾，构建与视图按数组顺序读取，没有单独的 order 字段。

```text
mmd_content action=record_move collection=characters id=alan to=0
mmd_content action=record_move collection=characters id=alan before=baizhi
mmd_content action=record_move collection=characters id=alan after=baizhi
```

`to` 是移动后的 0-based 最终下标；`before` / `after` 用另一条记录定位，三种方式互斥。返回新顺序的 id 列表。工作台记录列表可以直接拖拽，松开后只改本地顺序，点「保存数据」才写入 content.json。

## 批量读取

校对几十条记录时不要整读 `content.json`，用 `record_list` 分页：

```text
mmd_content action=record_list collection=characters
mmd_content action=record_list collection=characters offset=0 limit=20 fields=[id,name,role]
mmd_content action=record_list collection=characters sort=name order=desc
mmd_content action=record_list collection=characters filter={role:"主角"}
```

- 返回 `{ total, offset, limit, items, nextOffset, fields }`；`total` 是过滤后的条数，`nextOffset=null` 表示已到末页。
- `offset` 默认 0；`limit` 默认 50，范围 1..200。
- `fields` 是字段投影，自动把 `id` 放在第一项；不传则返回完整记录。
- `sort` 可用顶层字段或 `id`，`order` 只接受 `asc` / `desc`；空值永远排在最后，相同值保持原数组顺序。
- `filter` 做等值过滤：普通字段按字符串比较；数组字段传标量表示包含，传数组表示全部包含。不支持正则或范围查询。
- 未知 collection、未知字段、非法 `offset` / `limit` / `order` 都直接报错，不会静默忽略。

## 工具

```text
mmd_content action=schema_set schema={...}
mmd_content action=schema_get
mmd_content action=summary
mmd_content action=record_list collection=characters offset=0 limit=20
mmd_content action=record_get collection=characters id=alan
mmd_content action=record_put collection=characters record={...}
mmd_content action=record_delete collection=characters id=alan
mmd_content action=record_move collection=characters id=alan to=0
mmd_content action=record_move collection=characters id=alan before=baizhi
mmd_content action=record_move collection=characters id=alan after=baizhi
mmd_content action=singleton_put singleton=guide singletonValue={...}
mmd_content action=singleton_patch singleton=guide singletonPatch={...}
mmd_content action=singleton_patch singleton=guide pointer=/data/intro value="新开场"
mmd_content action=singleton_patch singleton=guide pointer=/data/moods/- op=add value="雨夜"
mmd_content action=singleton_patch singleton=guide pointer=/data/old op=remove
mmd_content action=singleton_patch singleton=guide pointer=/data/nested/b value=20 dryRun=true
mmd_content action=validate
```

`record_put` / `singleton_put` / `singleton_patch` 写前校验，失败不落盘并返回统一错误信封（`{ ok: false, tool, code, message, problems?, hint? }`）；`summary` 返回去重后的紧凑结构（集合数、单例名与视图摘要）。

`schema_set` 先校验新 schema，再用现有数据按新 schema 校验。不兼容时返回 `{ ok:false, written:false, dataProblems }`，schema、数据与 `project.json` 都不写；兼容时才把三者作为一次事务原子写入，没有数据文件时写空数据并切换 schema 模式。

`singleton_patch` 默认用 JSON Merge Patch：对象递归合并，`null` 删除键，数组整体替换；合并后整体校验，失败不落盘，成功返回 `{ singleton, value, ...saved }`。`singleton_put` 仍是整份替换。

也可以传 RFC 6901 `pointer` 精确改一处，`op` 取 `set`（默认）/ `remove` / `add`：

- `pointer` 与 `singletonPatch` 二选一；`op` 只能和 `pointer` 一起用。
- 支持 `~0` / `~1` 转义、数组下标与 `-` 追加；根路径只能替换为对象，不能 remove。父路径不存在、下标越界、非法转义都报错。
- `dryRun=true` 完整归一化并校验，返回 `{ dryRun: true, wouldChange, changes, truncated }`，不返回整份单例、不写文件；`changes` 最多 50 条，path 是 JSON Pointer 形式。
- 失败（路径、校验、required 等）一律不落盘。

## 视图

```js
// src/views/data.mjs
export default function render({ schema, data, helpers }) {
  return helpers.wrapScript('window.__CARD_DATA__ = ' + helpers.json(data))
}
```

```json
{
  "views": { "data": "views/data.mjs" },
  "inject": [{ "rule": "card-data", "view": "data" }]
}
```

构建时先解析 sceneRules 与 @file，并展开配置里的 `{{asset:名}}`；再校验内容数据（asset 字段的 `@名` 会检查资产是否存在），把数据里的 `@名` / `{{asset:名}}` 解析成地址，渲染视图，按 inject 写入 sceneRules。资产规则不会自动追加；需要时用 `mmd_asset action=rule` 按需生成。

构建与检查返回的 `problems` 里，内容数据问题归 `origin=content` / `code=content`，schema 问题归 `origin=schema` / `code=content-schema`，资产引用缺失归 `origin=assets` / `code=asset-ref`。`mmd_check build=true` 构建失败时另有 `build-failed`；按 `origin + code` 分支即可。

helpers：json / esc / js / quote / byId / collection / singleton / wrapScript / asset / assetUrl / assetGroup。`asset(名)` 返回 `{ name, src, type, note, tags }`，`assetUrl(名)` 返回 `src`；`assetGroup(key)` 返回显式资产组的 `{ key, label, items, default }`（items 是摘要数组，default 是摘要或 null），组不存在或 key 为空直接报错。视图拿到的 data 已经解析过资产引用。

.txt / .html / .css 视图支持 {{json}}、{{schema}}、{{data}}、{{collection:名字}}、{{singleton:名字}}、{{field:集合:记录id:字段}}。

## 角色模板

不要让大量角色记录重复同一组键：

- type.character 定义一次；
- fields 只写一次；
- collection.defaults / presets 给默认值；
- 角色记录只填差异；
- primary 声明唯一主角，不硬编码业务。

## 示例

templates/content/minimal、characters、lexicon、views-example。