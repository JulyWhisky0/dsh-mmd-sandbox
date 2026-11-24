# 资产与素材

插件不生成图片、音频或视频，也不替资产找位置。资产表只做一件事：登记地址和文件类型。卡片离开工作台后要能独立运行，所以地址必须是绝对外链或 data URL，项目不保存本地资产文件。

**资产表是登记簿，不是注入器。** build / check / preview 都不会给资产生成任何场景规则；资产地址怎么进卡，由模型看过资产表后自己决定。

## 1. 资产表 src/artwork.json

```json
{
  "items": [
    { "name": "雨夜", "src": "https://example.com/rain.jpg", "tags": ["背景", "雨"] },
    { "name": "BGM", "src": "https://example.com/night.mp3" },
    { "name": "开场动画", "src": "https://example.com/opening.mp4" }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| name | 资产名，同一项目内唯一 |
| src | `https://` / `http://` 外链，或 `data:image/...`、`data:audio/...`、`data:video/...` 内联数据 |
| type | `image` / `audio` / `video` / `other`；省略时按地址推断，无扩展名的 CDN 地址在工作台里手动选类型 |
| note | 可选备注，不参与构建 |
| tags | 可选自由标签，字符串数组；只用于检索与分组，不参与构建 |

只按文件类型分，不按用途分：同一个图片资产可以出现在正文、状态栏、选项栏、图鉴、脚本或内容数据里，资产表不规定它属于谁。

## 2. 标签与检索

tags 是登记簿上的自由标签，不是枚举，也没有固定词表：

```json
{ "name": "雨夜", "src": "https://example.com/rain.jpg", "type": "image", "tags": ["背景", "雨"] }
```

- 必须是字符串数组；每一项 trim 后不能为空，重复项保存时去重并保留首次顺序；空数组等于没写，字段会省略。
- 不校验标签含义，也不要求项目里先定义词表；`立绘`、`主角`、`第一章` 都可以。
- 查询时 tag 精确匹配且不区分大小写，存储保留原始写法。

资产多起来以后，先过滤再分组，并用 `put` / `delete` 单项增删改，不要整份重写 `artwork.json`：

```text
mmd_asset action=list slug=... type=image tag=背景 keyword=雨夜
mmd_asset action=group slug=... groupBy=tag
mmd_asset action=group slug=... groupBy=type
mmd_asset action=put slug=... name=雨夜 src=https://example.com/rain.jpg type=image tags=["背景","雨"]
mmd_asset action=put_many slug=... items=[{name:"立绘01",src:"https://...",tags:["NPC立绘"]}] group={key:"npc-portraits",label:"NPC立绘池"}
mmd_asset action=delete slug=... name=雨夜
```

- `put_many` 一次原子写入整批资产，可选 `group: { key, label?, default?, replace? }` 直接创建或追加到显式资产组（非常适合批量导入立绘池）。

- `list` 默认返回 `{ ok, slug, total, assets }`，并对超长 `data:` URL 做摘要（如 `data:image/png;base64,... (18420 chars)`），需要完整内联正文时传 `verbose=true`。
- `put` 按 `name` 新增或更新单条资产（保留其余条目与 `groups`），写前强校验地址与 `tags`；`delete` 删除单条并自动清理显式组里的失效引用。
- `list` 的三个过滤可组合：`type` 只能是 `image` / `audio` / `video` / `other`；`tag` 精确匹配；`keyword` 在 `name`、`src`、`note`、`tags` 里做不区分大小写包含。
- `group` 先套用同样的过滤，再分组。`groupBy=tag`（默认）时一个资产可以出现在多个组，没打标签的进 `__untagged__`；`groupBy=type` 只返回非空类型组。
- 资产表不分页：通常几十条，过滤后一次返回即可。

### 显式资产组

标签是自由分类，同一个资产可以出现在多个 tag 组。需要固定顺序、固定成员、带默认项的场景（例如三张立绘选一张作封面），在 `artwork.json` 顶层写 `groups`：

```json
{
  "items": [
    { "name": "立绘A", "src": "https://example.com/a.jpg" },
    { "name": "立绘B", "src": "https://example.com/b.jpg" },
    { "name": "BGM", "src": "https://example.com/bgm.mp3" }
  ],
  "groups": [
    { "key": "cast", "label": "主演立绘", "default": "立绘A", "items": ["立绘A", "立绘B"] },
    { "key": "audio", "items": ["BGM"] }
  ]
}
```

- 每组 `{ key, label?, default?, items }`：`key` 非空且全表唯一；`label` 省略时等于 `key`。
- `items` 非空，只能引用资产表里已有的名字，组内不能重复；一个资产可以属于多个组。
- `default` 必须在组内；省略或失效时，读取结果取组内第一项。
- 数组顺序就是展示顺序；`groups` 省略表示没有显式组。
- 查询：`mmd_asset action=group groupBy=group`，先套用 type/tag/keyword 过滤，过滤后空组省略。返回 `{ total, groups: [{ key, label, default, items, count }] }`，`default` 是资产摘要或 null，`items` 是资产摘要数组。
- 写入：`mmd_asset action=groups_set groups=[...]` 只覆盖 `groups`，资产 `items` 原样写回；`saveArtwork` 显式传 `groups` 时严格校验，省略时保留现有组并过滤已删资产与空组，传 `[]` 清空。
- 校验：`mmd_check` 用 `artwork-groups` 报组错误，错误里带组 key 与资产名。

推荐的整理流程：`action=list` 读全表 → 模型按用途/章节自己分类 → 把 `tags` 写回 `artwork.json`（工作台会自动保存，引擎层是 `saveArtwork`）。没打标签的资产照常构建。

## 3. 类型与构建行为

| type | 扩展名示例 | 构建时 |
| --- | --- | --- |
| image | png / jpg / jpeg / webp / gif / svg / avif / bmp | 只登记，不生成规则 |
| audio | mp3 / wav / ogg / m4a / flac / aac | 只登记地址，不生成规则 |
| video | mp4 / webm / mov / m4v | 只登记地址，不生成规则 |
| other | 其余 / 无扩展名 | 只登记地址，不生成规则 |

- 构建不会追加任何 `mmd-art-*` 规则；`regex.json` 里的规则全部来自 `src/sbk.config.json` 与内容视图 inject。
- 资产表仍然会被校验（名字唯一、地址必须是外链或 data URL），仍然出现在工作台「资产」页。
- 资产地址怎么用，由卡自己的规则、状态栏、脚本或内容数据决定。

## 4. 单一引用：@资产名 与 {{asset:名}}

地址只在 `artwork.json` 里维护一次。卡里的字段、规则、状态栏需要地址时，优先写资产名，让构建去解析；不要把同一个 URL 抄到多处。

### 4.1 asset 字段：`@资产名`

schema 里 `type: "asset"` 的字段，值可以写 `@立绘`：

```json
{ "portrait": "@立绘" }
```

- 构建、检查会把字段值解析成 `src`；内容写入前会校验名字是否存在（不把 `@名` 改写成地址）。视图中 `data.portrait` 拿到的是地址。
- asset 字段也接受 `https://` / `http://` / `data:` 地址；有对应资产名时优先写 `@名`。
- `@` 后为空或名字不在资产表会报错；构建 / 检查还会拒绝没有地址的资产。错误里带字段位置。
- 工作台表单保存的仍是 `@立绘` 原值，预览时按当前资产表显示地址。

### 4.2 任意字符串与脚本资产池：`{{asset:名}}` / `{{assetGroup:组}}` / `{{assetTag:标签}}`

内容数据的任意字符串，以及 `sbk.config.json` / `src/rules/*` 里的字符串，都可以写：

```js
var bgm = '{{asset:BGM}}'                        // 单条资产 URL
var pool = {{assetGroup?:npc-portraits}}         // 可选资产组：展开为 JSON 数组，组不存在时展开为 []
var strictPool = {{assetGroup:cast}}             // 严格资产组：组不存在时构建/检查报错
var tagged = {{assetTag:NPC立绘}}                 // 按标签展开为 JSON 数组，无匹配时为 []
```

构建时在 `@file:rules/` 展开之后统一替换，所以外置脚本里的占位符完全生效：

- `{{asset:名}}`：替换为单个地址字符串；未知名字直接报错。
- `{{assetGroup:key}}` / `{{assetGroup?:key}}` / `{{assetTag:tag}}`：展开为安全的 JSON 数组字面量 `[{"name":"…","src":"…","type":"image","tags":[…]}]`（已转义 `</` 防破坏 `<script>`），非常适合立绘池、随机抽图或画廊——用户后续在工作台增删资产后只需重新构建，无需手改 JS。
- `{{asset:*}}` 系列不生成任何规则、不补 HTML 标签；要正文图片规则用下一节的 `{{art:名}}`。
- 内容数据里的占位在构建时解析，不会改写 `content.json` 源文件。

### 4.3 视图 helpers

`renderViews` 的 helpers 增加：

| helper | 返回 |
| --- | --- |
| `asset(name)` | `{ name, src, type, note, tags }`；tags 始终是数组 |
| `assetUrl(name)` | 资产的 `src` |
| `assetGroup(key)` | 显式组的 `{ key, label, items, default }`；items 是摘要数组，default 是摘要或 null；组不存在、key 为空都报错 |

构建会把已经解析过 `@名` / `{{asset:名}}` 的数据交给视图，通常直接读 `data` 即可；视图需要按名字查表时用 helper，名字不存在会直接报错。

### 4.4 适用位置

| 位置 | 推荐写法 | 展开时机 |
| --- | --- | --- |
| 内容库 asset 字段 | `@资产名` | 构建 / 检查解析；写入前校验名字 |
| 内容库其他字符串、json 内部 | `{{asset:名}}` | 构建 / 检查 |
| `sbk.config.json` 任意字符串 | `{{asset:名}}` | 构建 / 检查（sceneRules 解析之后） |
| `.mjs` 视图 | 直接读已解析的 `data`，或 `helpers.assetUrl(名)` | 构建渲染时 |
| 正文图片规则 | `{{art:名}}` + `mmd_asset action=rule` | 规则匹配时，见下一节 |

## 5. 正文图片：{{art:名}}（按需生成）

构建不自动生成 `{{art:名}}` 规则。正文要用图片时，先判断值不值得占一条规则，再让插件生成候选：

```
mmd_asset(action="rule", slug="rainy-store", name="雨夜")
```

返回可直接写进 `src/sbk.config.json` 的 `sceneRules`：

```json
{
  "ok": true,
  "slug": "rainy-store",
  "name": "雨夜",
  "type": "image",
  "src": "https://example.com/rain.jpg",
  "scriptName": "mmd-art-雨夜",
  "findRegex": "/\\{\\{art:雨夜\\}\\}/g",
  "replaceString": "<img class=\"mmd-art\" src=\"https://example.com/rain.jpg\" alt=\"雨夜\">"
}
```

把 `scriptName`、`findRegex`、`replaceString` 三项抄进 `sceneRules` 即可。这个动作只返回候选，不落盘、不修改项目；同一次会话里生成多条时要自己保证 scriptName 不重复（资产名唯一，按名字生成即可）。

可选参数：

| 参数 | 说明 |
| --- | --- |
| template | HTML 模板，支持 `{src}` `{name}` `{alt}` `{class}` `{loading}`；传入的值都会做 HTML 属性转义 |
| className | 默认模板的 class，默认 `mmd-art` |
| alt | 默认模板的 alt，默认资产名 |
| loading | `lazy` / `eager`，默认不加该属性 |

自定义模板示例：

```
mmd_asset(action="rule", slug="rainy-store", name="雨夜", className="scene-art", alt="雨夜街景", loading="lazy",
  template='<figure class="{class}"><img src="{src}" alt="{alt}" loading="{loading}"><figcaption>{name}</figcaption></figure>')
```

- 只有 `image` 资产能生成规则；名字不存在、类型不是图片、loading 非法都会直接报错。
- 一条规则只匹配 `{{art:名}}`；不想用这个标记就不要生成规则，直接在场景规则里写 `<img src="地址">`。
- 不要写 `{{art:雨夜.jpg}}`，也不要包进反引号。
- 想控制尺寸/圆角，在规则或全局 CSS 里给 `.mmd-art`（或模板里自定义的 class）写样式。
- 规则数有 130 条上限：一张图一条规则很容易吃光额度；图片多时改用一条 JS 映射，按名字查表。
- 引擎层同一个能力是 `assetRule(root, slug, opts)`；模型侧用 `mmd_asset` 就够。

## 6. 非正文位置：直接引用

资产表是登记簿，不是注入器。图片之外的资产，以及不放在正文里的图片，都由卡自己引用；需要地址时优先写 `{{asset:名}}`（见 §4），不要把 URL 复制到多处。

**状态栏 / 场景规则里的图片**

```html
<img class="bgm-cover" src="{{asset:封面}}" alt="">
```

**音频**

```html
<audio controls src="{{asset:BGM}}"></audio>
```

或脚本里：

```js
var bgm = new Audio('{{asset:BGM}}')
bgm.loop = true
```

**视频**

```html
<video controls playsinline src="{{asset:开场动画}}"></video>
```

**其他文件**

按 `<a href="{{asset:名}}" download>下载</a>` 或项目自己的用途使用；不要假设构建会替你插入。

内容数据、图鉴或角色页是项目自己的数据结构：asset 字段写 `@名`，其他字符串写 `{{asset:名}}`；`.mjs` 视图直接读已解析的 data，或调用 `helpers.assetUrl(名)`。插件只校验资产表本身，不规定内容结构。

## 7. 地址规则

| 形态 | 是否接受 | 说明 |
| --- | --- | --- |
| `https://…` | 是 | 正式交付首选，公网可访问 |
| `http://…` | 是 | 本地/内网可用；公开卡优先 https |
| `data:image/…;base64,…` | 是 | 小图、离线；注意单条规则 20000 字符上限 |
| `data:audio/…` / `data:video/…` | 是 | 只登记，不生成规则 |
| `assets/…`、`file://`、盘符路径 | 否 | 项目不保存本地资产文件；保存时直接拒绝 |

- 外链要允许跨域读取时，图片用 `<img>` 不受影响；音频/视频播放通常也不要求 CORS。
- 外链失效时工作台预览会显示空图/播放失败；交付前逐条打开确认。
- 不要用 `javascript:`、`blob:` 作为资产地址。
- 地址按原文展开，脚本里直接赋值即可；不要再 `encodeURI`，那会把地址里的 `%20` 二次编码成 `%2520`。服务端会 404，浏览器报 `ERR_BLOCKED_BY_ORB`，表现为载入后播放失败。需要拼参数时只对参数段用 `encodeURIComponent`。

## 8. 工作台

「资产」页分为「资产库」与「显式资产组」两个子页签：

- 顶部单行速填条添加外链或点「批量粘贴导入」按行录入；
- 按类型 / 标签 / 关键词筛选，支持网格卡片与紧凑列表切换；
- 每条支持弹窗编辑标签、就地修改名称/地址/类型/备注（改名自动同步显式组引用）、一键复制 `@名` / `{{asset:名}}`、图片一键设为发布封面；
- 「显式资产组」子页签可直接新建组、调整顺序与设默认项（模型侧同样支持 `mmd_asset(action="groups_set")`）。
- 工作台不提供「生成规则」按钮；需要正文 `{{art:名}}` 规则时用 `mmd_asset(action="rule")` 生成候选。

## 9. 校验

- `mmd_check` 会解析 `artwork.json`；地址不合法、名字重复、tags 不是字符串数组或含空项时保存就会失败；显式资产组校验 key 唯一、items 非空且引用存在、组内不重复、default 在组内。
- 构建与检查的 `problems` 里，资产表 / 资产组问题归 `origin=assets`：`asset-problem`（组或条目）、`asset-ref`（内容引用缺失）、`asset-json-invalid`（JSON 解析失败，构建直接停止且不覆盖旧产物）。资产表损坏时构建停止，并保留旧产物。
- `artwork.json` 不原样进入构建产物；资产地址只有在被规则、配置或内容引用时才进入 `regex.json`。只改资产表不会改变产物，改了引用地址才需要重建。
- 单条规则 20000 字符上限仍然适用（data URL 太大时换外链或压图）。
- 规则数超过 130 时，合并图片规则、删掉死规则，或改成 JS 映射。
- 封面、生图提示词不是卡内资产，不进资产表。用户未提供封面时**绝不要用脚本自绘纯文字海报当作 `src/cover.png`**（`mmd_export` 无封面会自动用占位 PNG）；且 MMD 整卡 PNG 导入不会自动应用封面图，正式封面仍需用户在平台手动上传。
