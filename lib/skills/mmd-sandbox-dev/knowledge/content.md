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

没有 schema 的 content 是 legacy；新卡不要再写「角色/字段/选项/杂项」。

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

text / longtext / number / boolean / select / multiselect / list / ref / asset / color / json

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

未知字段默认报错。json 只给真正不透明的配置，不当垃圾桶。ref 必须存在；primary 在集合非空时恰好一条；asset 必须是外链或 data URL。

## 工具

```text
mmd_content action=schema_set schema={...}
mmd_content action=schema_get
mmd_content action=summary
mmd_content action=record_get collection=characters id=alan
mmd_content action=record_put collection=characters record={...}
mmd_content action=record_delete collection=characters id=alan
mmd_content action=singleton_put singleton=guide singletonValue={...}
mmd_content action=validate
mmd_content action=migrate activate=false
```

写前校验，失败不落盘。schema_set 会创建空数据文件并切换 project.json。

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

构建时先校验 schema/数据，再渲染视图，按 inject 写入 sceneRules，最后追加资产规则。

helpers：json / esc / js / quote / byId / collection / singleton / wrapScript。

.txt / .html / .css 视图支持 {{json}}、{{schema}}、{{data}}、{{collection:名字}}、{{singleton:名字}}、{{field:集合:记录id:字段}}。

## 角色模板

不要让 32 个角色重复 26 个键：

- type.character 定义一次；
- fields 只写一次；
- collection.defaults / presets 给默认值；
- 角色记录只填差异；
- primary 声明唯一主角，不硬编码业务。

## 迁移

旧卡先冻结基线（commit + tag）。legacy 内容用：

```text
mmd_content action=migrate activate=false
```

默认只生成 content.schema.json 与 content.migrated.json；确认 schema/data 后再 activate=true。迁移只改数据形状，旧 CM_DATA 规则需要兼容视图。

## 示例

templates/content/minimal、characters、lexicon、views-example。