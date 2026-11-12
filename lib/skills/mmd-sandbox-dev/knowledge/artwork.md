# 资产与素材

插件不生成图片、音频或视频，也不替资产找位置。资产表只做一件事：登记地址和文件类型。卡片离开工作台后要能独立运行，所以地址必须是绝对外链，项目里不保存 `assets/` 目录。

**资产表是登记簿，不是注入器。** build / check / preview 都不会给资产生成任何场景规则；资产地址怎么进卡，由模型看过资产表后自己决定。

## 1. 资产表 src/artwork.json

```json
{
  "items": [
    { "name": "雨夜", "src": "https://example.com/rain.jpg" },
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

只按文件类型分，不按用途分：同一个图片资产可以出现在正文、状态栏、选项栏、图鉴、脚本或内容数据里，资产表不规定它属于谁。

## 2. 类型与构建行为

| type | 扩展名示例 | 构建时 |
| --- | --- | --- |
| image | png / jpg / jpeg / webp / gif / svg / avif / bmp | 只登记，不生成规则 |
| audio | mp3 / wav / ogg / m4a / flac / aac | 只登记地址，不生成规则 |
| video | mp4 / webm / mov / m4v | 只登记地址，不生成规则 |
| other | 其余 / 无扩展名 | 只登记地址，不生成规则 |

- 构建不会追加任何 `mmd-art-*` 规则；`regex.json` 里的规则全部来自 `src/sbk.config.json` 与内容视图 inject。
- 资产表仍然会被校验（名字唯一、地址必须是外链或 data URL），仍然出现在工作台「资产」页。
- 资产地址怎么用，由卡自己的规则、状态栏、脚本或内容数据决定。

## 3. 单一引用：@资产名 与 {{asset:名}}

地址只在 `artwork.json` 里维护一次。卡里的字段、规则、状态栏需要地址时，优先写资产名，让构建去解析；不要把同一个 URL 抄到多处。

### 3.1 asset 字段：`@资产名`

schema 里 `type: "asset"` 的字段，值可以写 `@立绘`：

```json
{ "portrait": "@立绘" }
```

- 构建、检查会把字段值解析成 `src`；内容写入前会校验名字是否存在（不把 `@名` 改写成地址）。视图中 `data.portrait` 拿到的是地址。
- 仍接受 `https://` / `http://` / `data:` 地址；已经写死的旧数据不用改。
- `@` 后为空或名字不在资产表会报错；构建 / 检查还会拒绝没有地址的资产。错误里带字段位置。
- 工作台表单保存的仍是 `@立绘` 原值，预览时按当前资产表显示地址。

### 3.2 任意字符串：`{{asset:名}}`

内容数据的任意字符串，以及 `sbk.config.json` 里的字符串（`statusbar`、`sceneRules[].replaceString`、`beginning` / `personality` 等），都可以写：

```json
{ "bgm": "{{asset:BGM}}" }
```

构建时展开为资产 `src`。解析顺序是：先解析 `@file:rules/` 与 `sceneRules`，再统一展开资产占位，所以规则文件里的占位也生效。

- 名字存在且资产有 `src` → 替换成地址。
- 空名或未知名字 → `mmd_build` / `mmd_check` 直接报错，不会静默留下占位。
- `{{asset:名}}` 只替换成地址字符串，不生成任何规则、不补 HTML 标签；要正文图片规则用下一节的 `{{art:名}}`。
- 内容数据里的占位在构建时解析，不会改写 `content.json` 源文件。

### 3.3 视图 helpers

`renderViews` 的 helpers 增加：

| helper | 返回 |
| --- | --- |
| `asset(name)` | `{ name, src, type, note }` |
| `assetUrl(name)` | 资产的 `src` |

构建会把已经解析过 `@名` / `{{asset:名}}` 的数据交给视图，通常直接读 `data` 即可；视图需要按名字查表时用 helper，名字不存在会直接报错。

### 3.4 适用位置

| 位置 | 推荐写法 | 展开时机 |
| --- | --- | --- |
| 内容库 asset 字段 | `@资产名` | 构建 / 检查解析；写入前校验名字 |
| 内容库其他字符串、json 内部 | `{{asset:名}}` | 构建 / 检查 |
| `sbk.config.json` 任意字符串 | `{{asset:名}}` | 构建 / 检查（sceneRules 解析之后） |
| `.mjs` 视图 | 直接读已解析的 `data`，或 `helpers.assetUrl(名)` | 构建渲染时 |
| 正文图片规则 | `{{art:名}}` + `mmd_asset action=rule` | 规则匹配时，见下一节 |

## 4. 正文图片：{{art:名}}（按需生成）

构建不再自动生成 `{{art:名}}` 规则。正文要用图片时，先判断值不值得占一条规则，再让插件生成候选：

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

## 5. 非正文位置：直接引用

资产表是登记簿，不是注入器。图片之外的资产，以及不放在正文里的图片，都由卡自己引用；需要地址时优先写 `{{asset:名}}`（见 §3），不要把 URL 复制到多处。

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

## 6. 地址规则

| 形态 | 是否接受 | 说明 |
| --- | --- | --- |
| `https://…` | 是 | 正式交付首选，公网可访问 |
| `http://…` | 是 | 本地/内网可用；公开卡优先 https |
| `data:image/…;base64,…` | 是 | 小图、离线；注意单条规则 20000 字符上限 |
| `data:audio/…` / `data:video/…` | 是 | 只登记，不生成规则 |
| `assets/…`、`file://`、盘符路径 | 否 | 项目不再保存本地资产；保存时直接拒绝 |

- 外链要允许跨域读取时，图片用 `<img>` 不受影响；音频/视频播放通常也不要求 CORS。
- 外链失效时工作台预览会显示空图/播放失败；交付前逐条打开确认。
- 不要用 `javascript:`、`blob:` 作为资产地址。
- 地址按原文展开，脚本里直接赋值即可；不要再 `encodeURI`，那会把地址里的 `%20` 二次编码成 `%2520`，服务端 404、浏览器报 `ERR_BLOCKED_BY_ORB`，表现为载入后播放失败。需要拼参数时只对参数段用 `encodeURIComponent`。

## 7. 工作台

「资产」页只做三件事：

- 填名字和地址，添加外链；
- 按图片 / 音频 / 视频 / 其他分组列出；
- 点「预览」看图片、听音频、播视频，或新窗口打开。

没有上传，没有本地文件，没有 `assets/`，也没有「生成规则」按钮：要正文图片规则，用 `mmd_asset(action="rule")` 或自己写规则。保存时检查名字唯一、地址是外链或 data URL。

## 8. 校验

- `mmd_check` 会解析 `artwork.json`；地址不合法、名字重复时保存就会失败。
- 资产不进入构建产物：只改资产表不会改变 `regex.json`；改了引用资产地址的规则才需要重建。
- 单条规则 20000 字符上限仍然适用（data URL 太大时换外链或压图）。
- 规则数超过 130 时，合并图片规则、删掉死规则，或改成 JS 映射。
- 封面、生图提示词不是卡内资产，不进资产表。
