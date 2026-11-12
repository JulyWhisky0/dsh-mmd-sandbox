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
src/views/*.mjs           渲染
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

- asset 字段写 `@立绘`：构建、检查、内容写入前按当前项目的资产表解析成 `src`；未知名字报 `引用不存在的资产`。工作台保存的仍是 `@立绘`。
- 其他字符串或 json 内部写 `{{asset:BGM}}`：构建 / 检查时展开成地址；未知名字直接报错，不会留下占位。源 `content.json` 不会被改写。
- 也继续接受 `https://` / `http://` / `data:` 地址，旧数据不用改。

## 顺序

数组顺序是唯一真源：新记录追加到末尾，构建与视图按数组顺序读取，没有单独的 order 字段。

```text
mmd_content action=record_move collection=characters id=alan to=0
mmd_content action=record_move collection=characters id=alan before=baizhi
mmd_content action=record_move collection=characters id=alan after=baizhi
```

`to` 是移动后的 0-based 最终下标；`before` / `after` 用另一条记录定位，三种方式互斥。返回新顺序的 id 列表。工作台记录列表可以直接拖拽，松开后只改本地顺序，点「保存数据」才写入 content.json。

## 工具

```text
mmd_content action=schema_set schema={...}
mmd_content action=schema_get
mmd_content action=summary
mmd_content action=record_get collection=characters id=alan
mmd_content action=record_put collection=characters record={...}
mmd_content action=record_delete collection=characters id=alan
mmd_content action=record_move collection=characters id=alan to=0
mmd_content action=record_move collection=characters id=alan before=baizhi
mmd_content action=record_move collection=characters id=alan after=baizhi
mmd_content action=singleton_put singleton=guide singletonValue={...}
mmd_content action=singleton_patch singleton=guide singletonPatch={...}
mmd_content action=validate
```

写前校验，失败不落盘。schema_set 会创建空数据文件并切换 project.json。

`singleton_patch` 用 JSON Merge Patch：对象递归合并，`null` 删除键，数组整体替换；合并后整体校验，失败不落盘，成功返回 `{ singleton, value, ...saved }`。`singleton_put` 仍是整份替换。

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

构建时先解析 sceneRules 与 @file，并展开配置里的 `{{asset:名}}`；再校验内容数据（asset 字段的 `@名` 会检查资产是否存在），把数据里的 `@名` / `{{asset:名}}` 解析成地址，渲染视图，按 inject 写入 sceneRules；资产规则不会自动追加（需要时用 mmd_asset action=rule 按需生成）。

helpers：json / esc / js / quote / byId / collection / singleton / wrapScript / asset / assetUrl。`asset(名)` 返回 `{ name, src, type, note }`，`assetUrl(名)` 返回 `src`；视图拿到的 data 已经解析过资产引用。

.txt / .html / .css 视图支持 {{json}}、{{schema}}、{{data}}、{{collection:名字}}、{{singleton:名字}}、{{field:集合:记录id:字段}}。

## 角色模板

不要让 32 个角色重复 26 个键：

- type.character 定义一次；
- fields 只写一次；
- collection.defaults / presets 给默认值；
- 角色记录只填差异；
- primary 声明唯一主角，不硬编码业务。

## 示例

templates/content/minimal、characters、lexicon、views-example。