# 资产与素材

`src/artwork.json` 是卡内素材地址与类型的**唯一登记簿，不是注入器**：构建/检查/预览不会为资产自动生成任何 `mmd-art-*` 规则，项目也不保存本地资产文件。卡片离开工作台后须独立运行，因此地址必须是绝对外链或 `data:` URL。封面与生图提示词不是卡内资产，不进 `artwork.json`。

---

## 1. 资产表结构与地址规则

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
| `name` | 资产名，同一项目内唯一 |
| `src` | `https://` / `http://` 外链，或 `data:image/...`、`data:audio/...`、`data:video/...` |
| `type` | `image` / `audio` / `video` / `other`；省略时按扩展名推断，无扩展名 CDN 地址应显式指定 |
| `note` | 可选备注，不参与构建 |
| `tags` | 可选自由标签（字符串数组），仅用于检索与分组，不参与构建 |

只按文件类型分，不按用途分：同一图片可同时用于正文、状态栏、图鉴、脚本或内容库。

### 地址合法性与外链避坑

- **接受**：`https://…`（公开首选）、`http://…`、`data:image|audio|video/…;base64,…`（注意单条规则 20000 字符上限）。
- **拒绝**：`assets/…`、`file://`、盘符路径、`javascript:`、`blob:`（保存时直接拒绝）。
- **勿二次编码**：地址按原文展开，脚本里直接赋值即可；**不要再套 `encodeURI`**，会把 `%20` 二次编成 `%2520` 导致 404 或 `ERR_BLOCKED_BY_ORB`。需拼查询参数时只对参数段用 `encodeURIComponent`。
- 图片 `<img>` 与音视频播放通常不要求 CORS；交付前逐条确认外链可达。

---

## 2. 标签、显式资产组与 `mmd_asset` 工具

### 自由标签（`tags`）

- 非空字符串数组，保存时 trim、去重并保序，空数组省略；无固定词表，查询时精确匹配且不区分大小写。

### 显式资产组（`groups`）

需要固定顺序、固定成员与默认项时（如立绘池、抽图池），在 `artwork.json` 顶层声明 `groups`：

```json
{
  "items": [
    { "name": "立绘A", "src": "https://example.com/a.jpg" },
    { "name": "立绘B", "src": "https://example.com/b.jpg" }
  ],
  "groups": [
    { "key": "cast", "label": "主演立绘", "default": "立绘A", "items": ["立绘A", "立绘B"] }
  ]
}
```

- `key` 非空且全表唯一；`label` 省略时取 `key`；`items` 非空、只引用已有资产名、组内不重；`default` 须在组内（省略时取第一项）；数组顺序即展示顺序；一资产可属多组。

### `mmd_asset` 读写与检索

```text
mmd_asset(action="list", slug=..., type="image", tag="背景", keyword="雨夜")
mmd_asset(action="group", slug=..., groupBy="tag"|"type"|"group")
mmd_asset(action="put", slug=..., name="雨夜", src="https://...", type="image", tags=["背景"])
mmd_asset(action="put_many", slug=..., items=[{name:"立绘01",src:"https://...",tags:["NPC立绘"]}], group={key:"npc-portraits",label:"NPC立绘池"})
mmd_asset(action="delete", slug=..., name="雨夜")
mmd_asset(action="groups_set", slug=..., groups=[...])
```

- `put_many` 原子导入整批资产，可选 `group: { key, label?, default?, replace? }` 一步建组/追加（适合导入立绘池）。
- `put` 按 `name` 增改单条并保留其余条目与 `groups`；`delete` 自动清理显式组里的失效引用；`groups_set` 只覆盖 `groups`。
- `list` 支持 `type` + `tag` + `keyword`（跨 `name`/`src`/`note`/`tags` 大小写不敏感包含）组合过滤，不分页，默认摘要超长 `data:` URL。
- `group` 先过滤再分组：`groupBy="tag"` 未打标签入 `__untagged__`；`groupBy="type"` / `"group"` 省略空组。
- 工作台「资产」页分「资产库」与「显式资产组」双子页签，支持批量粘贴、改名自动同步组引用、一键复制 `@名` / `{{asset:名}}` 与一键设为发布封面。

---

## 3. 单一引用语法（地址只维护一次）

不要把同一 URL 复制到多处，优先按所在位置写资产引用，让构建期统一解析：

| 位置 | 推荐写法 | 展开结果与规则 |
| --- | --- | --- |
| 内容库 `asset` 字段 | `@资产名` | 写入前校验名字存在（不改写源文件），构建/视图解析为 `src` |
| 内容库其他字符串、规则、`sbk.config.json` | `{{asset:名}}` | 展开为单个地址字符串；未知名字构建/检查报错 |
| 脚本/配置资产池（严格） | `{{assetGroup:组key}}` | 展开为安全 JSON 数组字面量；组不存在报错 |
| 脚本/配置资产池（可选） | `{{assetGroup?:组key}}` | 同上；组不存在展开为 `[]` |
| 脚本/配置按标签资产池 | `{{assetTag:标签}}` | 按标签展开为安全 JSON 数组字面量；无匹配为 `[]` |
| `.mjs` 内容视图（严格） | 读已解析 `data` 或 `helpers.asset(名)` / `assetUrl(名)` / `assetGroup(key)` | `asset` 返回完整摘要；`assetGroup` 返回 `{ key, label, items, default }`；未知报错 |
| `.mjs` 内容视图（可选） | `helpers.assetGroup(key, { optional: true })` 或 `helpers.assetGroupOptional(key)` | 组不存在时不抛错，返回 `{ key, label: key, items: [], default: null }`（空 key 仍报错） |
| 正文图片替换规则 | `{{art:名}}`（见 §4） | 需显式生成候选规则写入 `sceneRules` |

占位符在 `@file:rules/` 展开之后统一替换，因此外置脚本里同样生效；资产池 JSON 会自动转义 `</` 防截断 `<script>`，后续在工作台增删资产后重构建即同步，无需手改 JS：

```js
var bgm = new Audio('{{asset:BGM}}')
var pool = {{assetGroup?:npc-portraits}}   // [{"name":"…","src":"…","type":"image","tags":[…]}]
var tagged = {{assetTag:NPC立绘}}
```

HTML 中直接引用示例：

```html
<img class="bgm-cover" src="{{asset:封面图}}" alt="">
<audio controls src="{{asset:BGM}}"></audio>
<video controls playsinline src="{{asset:开场动画}}"></video>
<a href="{{asset:附件}}" download>下载</a>
```

---

## 4. 按需正文图片规则（`{{art:名}}`）

正文需要通过占位符插图时，先评估 130 条规则预算，再按需生成候选规则（仅限 `image` 资产，只返回候选、不修改项目）：

```text
mmd_asset(action="rule", slug="rainy-store", name="雨夜", className="scene-art", alt="雨夜街景", loading="lazy",
  template='<figure class="{class}"><img src="{src}" alt="{alt}" loading="{loading}"><figcaption>{name}</figcaption></figure>')
```

- 可选参数：`template`（支持 `{src}` `{name}` `{alt}` `{class}` `{loading}`，自动 HTML 属性转义）、`className`（默认 `mmd-art`）、`alt`（默认资产名）、`loading`（`lazy` | `eager`）。
- 把返回的 `scriptName`、`findRegex`、`replaceString` 写入 `sceneRules`；正文中写 `{{art:雨夜}}`（不带扩展名、不包反引号）。
- 图片数量多时不要一张图占一条规则，改用单条 JS 脚本配合 `{{assetGroup?:...}}` 按名查表。

---

## 5. 校验与问题码

- 构建与检查将资产问题归入 `origin=assets`：`asset-problem`（条目或组错误）、`asset-ref`（引用不存在的资产）、`asset-json-invalid`（JSON 损坏，构建 fail-closed 不覆盖旧产物）；`mmd_check` 另用 `artwork-groups` 报显式组违规。
- `artwork.json` 不原样进入构建产物，只有被引用的地址才进入 `regex.json`；修改已引用地址后需重新构建。
