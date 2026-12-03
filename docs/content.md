# 内容库

内容库不是固定表，也不是每张卡都必须有。它由项目自己声明 schema，插件只提供校验、记录 CRUD、视图渲染与注入。

## 什么时候需要

先回答五个问题：

1. 这张卡有没有需要重复编辑、需要 UI 展示、需要跨记录复用的数据？
2. 哪些是记录集合（角色、地点、物品、事件、日志）？
3. 哪些是单例文档（说明、规则、世界观总纲、UI 文案）？
4. 哪些字段是文本、数字、选择、引用、资产、JSON？
5. 数据要怎么进入卡：项目视图 + inject，还是脚本直接读 JSON？

如果只是一个人设加一段开场白，不需要内容库。需要一堆角色、词条、图鉴、日志时再建。

## 三层

```text
src/content.schema.json   结构：类型、字段、集合、单例、约束、视图
src/content.json          数据：collections + singletons
src/views/*.mjs           渲染：把 schema + data 变成场景规则的 replaceString
```

project.json：

```json
{
  "content": {
    "schema": "content.schema.json",
    "file": "content.json"
  }
}
```

没有 `content.schema` 的 `content` 声明会被构建与检查直接拒绝；插件只支持这一种内容库。

## Schema 原语

| 原语 | 作用 |
| --- | --- |
| types | 实体类型与字段定义 |
| fields | 字段：text / longtext / number / boolean / select / multiselect / tags / list / ref / asset / color / json |
| fieldSets | 可复用字段组 |
| collections | 记录集合：characters、terms、logs…… |
| singletons | 单例文档：说明、规则、配置 |
| vocabularies | 可复用词表 |
| defaults / presets | 类型或集合的默认记录 |
| primary / min / max / unique | 项目自己的约束 |
| views | 视图名到项目内相对路径 |
| inject | 视图名注入到哪条 sceneRule |

字段常用属性：

- required
- options（字符串数组，或 { value, label }）
- vocabulary（引用 vocabularies）
- default
- group / label / help
- min / max / step
- minLength / maxLength / pattern
- to（ref 指向的 collection）
- multiple（ref 多选）
- itemType（list 的 text / number）
- minItems / maxItems（tags / list 的项数限制）
- unique

字段 key 不能是 id，不能含空白；可以用中文，但推荐英文，视图里更好写。

tags 与 multiselect 是两种语义：tags 的值是字符串数组，options / vocabulary 只用来给工作台建议提示，任何非空字符串都能写入；multiselect 的 options 是白名单，表外值会被拒绝。tags 的元素不能为空、数组内不能重复；可用 minItems / maxItems 限制项数。

## 数据

```json
{
  "version": 1,
  "collections": {
    "worlds": [
      { "id": "rain-city", "name": "雨城", "summary": "终年下雨的港城。" }
    ],
    "characters": [
      { "id": "alan", "name": "阿岚", "role": "主角", "world": "rain-city" }
    ]
  },
  "singletons": {
    "guide": { "intro": "这是一个雨夜。" }
  }
}
```

- 记录的 id 必填、唯一，默认小写字母/数字/ - / _。
- 未知字段默认报错；不要用 json 当垃圾桶，只有真正不透明的配置才用。
- ref 必须指向已存在的记录；primary 在集合非空时要求恰好一条。
- asset 字段可以写 `@资产名`（按 artwork.json 解析），也可以继续写 http(s) / data URL。
- 记录顺序就是数组顺序：新记录追加到末尾，没有单独的 order 字段；用 `record_move` 或工作台拖拽调整。

## 资产引用

资产地址只在 `src/artwork.json` 维护一次，内容数据里写名字而不是复制 URL。

- **asset 字段**：值写 `@立绘`。构建、检查、内容写入前按当前项目的资产表解析成 `src`；名字不存在报 `引用不存在的资产`。工作台保存的仍是 `@立绘`。工作台里输入 `@名` 会即时标红缺失项，保存前还会扫描所有 asset 字段的 `@引用`，有缺失就提示并阻止保存。
- **其他字符串 / json 内部**：写 `{{asset:BGM}}`。构建 / 检查时展开成地址，未知名字直接报错，不会静默留下占位；源 `content.json` 不会被改写。
- **SBK 配置**：`sbk.config.json` 的任意字符串（含 `sceneRules` 的 `replaceString`、`statusbar`）也支持 `{{asset:名}}`。先解析 `@file` 规则与 `sceneRules`，再展开资产占位。
- **视图**：构建把已经解析过资产引用的 data 交给视图；也可以调用 `helpers.asset(name)` / `helpers.assetUrl(name)` 按名字查表，缺失会报错。`asset(name)` 返回 `{ name, src, type, note, tags }`，tags 始终是数组。

`{{asset:名}}` 只展开成地址字符串，不生成规则；正文图片的 `{{art:名}}` 仍需按需生成规则。

## 批量读取

校对大量记录时用 `record_list`，不要整读 `content.json`：

```text
mmd_content action=record_list collection=characters
mmd_content action=record_list collection=characters offset=0 limit=20 fields=[id,name,role]
mmd_content action=record_list collection=characters sort=name order=desc
mmd_content action=record_list collection=characters filter={role:"主角"}
```

返回 `{ total, offset, limit, items, nextOffset, fields }`；`total` 是过滤后的条数，`nextOffset=null` 表示末页。`offset` 默认 0，`limit` 默认 50（1..200），`fields` 投影自动包含 `id`，`sort` 支持顶层字段或 `id`。`order` 只接受 `asc` / `desc`，空值始终排在最后；`filter` 是等值过滤，数组字段传标量表示包含、传数组表示全部包含。未知 collection、字段或非法参数直接报错。

## 工具

```text
mmd_content action=schema_get
mmd_content action=schema_set schema={...}
mmd_content action=summary
mmd_content action=record_list collection=characters offset=0 limit=20
mmd_content action=record_get collection=characters id=alan
mmd_content action=record_put collection=characters record={...}
mmd_content action=record_delete collection=characters id=alan
mmd_content action=record_move collection=characters id=alan to=0
mmd_content action=record_move collection=characters id=alan before=baizhi
mmd_content action=record_move collection=characters id=alan after=baizhi
mmd_content action=singleton_get singleton=guide
mmd_content action=singleton_put singleton=guide singletonValue={...}
mmd_content action=singleton_patch singleton=guide singletonPatch={...}
mmd_content action=singleton_patch singleton=guide pointer=/data/intro value="新开场"
mmd_content action=singleton_patch singleton=guide pointer=/data/moods/- op=add value="雨夜"
mmd_content action=singleton_patch singleton=guide pointer=/data/old op=remove
mmd_content action=singleton_patch singleton=guide pointer=/data/nested/b value=20 dryRun=true
mmd_content action=validate
```

- schema_set 先校验新 schema，再用现有 `content.json` 按新 schema 校验数据。数据不兼容时返回 `{ ok:false, written:false, dataProblems:[...] }`，不写 schema、不写数据。兼容时才把 schema、data 与 `project.json` 的 `content` 作为一次事务原子写入（没有数据文件时写入空数据）。成功后 `project.json` 切到 schema 模式。
- record_put 会按类型字段默认值和集合 defaults 补齐；没有 id 时用 idPrefix 生成。
- record_put / singleton_put / singleton_patch 保存前跑 schema 校验；校验失败不落盘。
- `singleton_patch` 默认用 JSON Merge Patch：对象递归合并，`null` 删除键，数组整体替换；成功返回 `{ singleton, value, ...saved }`。`singleton_put` 仍是整份替换。
- 也可以传 RFC 6901 `pointer` 精确改一处，`op` 取 `set`（默认）/ `remove` / `add`。`pointer` 与 `singletonPatch` 二选一；`op` 只能和 `pointer` 一起用。支持 `~` 转义、数组下标、`-` 追加与根路径（根只能替换为对象，不能 remove）。
- `dryRun=true` 时完整归一化并跑 schema 校验，返回 `{ dryRun: true, wouldChange, changes, truncated }`；不返回整份单例、不写文件。`changes` 最多 50 条，`truncated=true` 表示还有更多。`changes` 的 path 用 JSON Pointer 形式。
- record_move 用 `to`（0-based 最终下标）或 `before` / `after`（另一条记录）定位，三种方式互斥；越界、记录不存在都报错，返回新顺序的 id 列表。

## 工作台

内容库有 schema 时，工作台「内容数据」提供：

- **记录集合**：集合列表、记录搜索、新增、复制、上移/下移、拖拽排序、删除；列表显示真实序号，搜索过滤后仍按完整数组定位；复制主项时会清空 primary 字段，避免两个主项。
- **导入 / 导出**：按集合导入 JSON 数组，同 id 覆盖、其余追加；导入只改当前编辑状态，点「保存数据」才落盘。
- **单例文档**：说明、规则、配置等单例表单。
- **字段控件**：asset 字段保留手动输入与 datalist，并带缩略图选择器（图片懒加载；音视频 / 其他显示图标或文字），点击写入 `@资产名`；tags 字段拆成「已选 / 建议 / 自由输入」三块，建议项点击加入，自由输入回车添加；multiselect 仍是白名单多选。
- **视图**：列出 schema.views，直接编辑 src/views 下的文件，并显示每条视图被哪些 inject 规则引用；保存后重新构建生效。
- **Schema**：类型 / 集合 / 单例 / JSON 四个页。
  - 类型：增删类型、继承、fieldSets、字段表、字段详情（类型、必填、唯一、options、vocabulary、ref、multiple、min/max、minItems/maxItems、默认值等）；tags 字段在字段表显示建议项数量或「自由」，在详情里可编辑建议项与项数上下限。
  - 集合：type、idPrefix、min/max、标题/副标题/图片字段、primary、defaults、presets。
  - 单例：label、required、fieldSets、字段、defaults。
  - JSON：表单覆盖不到的属性在这里直接改。
- **原始数据**：整份 content.json 的 JSON 逃生口。

## 视图与注入

视图是一个 .mjs 模块：

```js
// src/views/data.mjs
export default function render({ schema, data, helpers }) {
  return helpers.wrapScript('window.__CARD_DATA__ = ' + helpers.json(data))
}
```

schema：

```json
{
  "views": { "data": "views/data.mjs" },
  "inject": [{ "rule": "card-data", "view": "data" }]
}
```

构建时：

1. 解析 `@file` 规则与 `sceneRules`，展开其中的 `{{asset:名}}`；
2. 校验 schema 与数据，把 asset 字段的 `@名` 与其余字符串的 `{{asset:名}}` 解析成地址；
3. 调用每个视图，拿到完整 replaceString；
4. 按 inject 写入 sceneRules[scriptName]。

资产表只是登记簿，构建不会自动追加资产规则；需要 `{{art:名}}` 时用 `mmd_asset action=rule` 按需生成。

构建与检查返回统一的 `problems`：内容数据字段缺失或类型错误归 `origin=content`、`code=content`；schema 本身不合法归 `origin=schema`、`code=content-schema`；资产引用（`@名` / `{{asset:名}}`）不存在归 `origin=assets`、`code=asset-ref`。`mmd_check build=true` 构建失败时还会带 `build-failed`。按 `origin + code` 分支即可定位，不必匹配中文文案。

helpers 提供：

- json(value, indent)
- esc(text)
- js(text) / quote(text)
- byId(collection, id)
- collection(name) / singleton(name)
- asset(name) / assetUrl(name)：按资产名返回 `{ name, src, type, note, tags }` 或 `src`
- assetGroup(key)：按显式资产组 key 返回 `{ key, label, items, default }`；items 是资产摘要数组，default 是摘要或 null；组不存在、key 为空都直接报错
- wrapScript(text)

也可以直接写 .txt / .html / .css 视图，插件只替换：

- {{json}} / {{schema}} / {{data}}
- {{collection:名字}}
- {{singleton:名字}}
- {{field:集合:记录id:字段}}

复杂 UI 用 .mjs，简单文本用模板。

## 设计方法

不要先想「角色表怎么建」，先想数据形状：

### 最小

只有说明：

```json
{
  "version": 1,
  "singletons": {
    "about": { "fields": [{ "key": "body", "type": "longtext" }] }
  }
}
```

### 多角色

- types.character 定义一次字段；
- collections.characters 是实例集合；
- world 用 ref 指向 worlds；
- primary 声明恰好一个主角；
- presets 提供「配角」等默认值；
- 新角色只填差异字段。

### 设定集

- types.term + collections.terms；
- 不需要主角、不需要角色类型；
- singletons.about 放总说明。

### 游戏日志

- collections.logs：每条有 turn、text、tags；
- 不要塞进 singletons，日志是会增长的多条记录；
- 视图负责取最近 N 条渲染。

## 约束与取舍

- 没有 misc。说明、问答、配置、日志各自是 typed singleton 或 collection。
- 插件不内置 character / world 类型；示例只是示例，模型按卡设计。
- 不是所有卡都要内容库；默认不建。
- 视图归项目；插件不生成 UI，只把 schema/data 交给视图。
- 旧 CM_DATA 规则属于项目自己的兼容层，由项目视图重建；插件不内置旧内容库渲染器。

## 示例

插件自带：

- templates/content/minimal/
- templates/content/characters/
- templates/content/lexicon/
- templates/content/views-example/

复制 schema 与数据后，用 mmd_content schema_set 写入，再用 record_* / singleton_* / singleton_patch 编辑。