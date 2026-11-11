# 资产与素材

插件不生成图片、音频或视频。资产表只做一件事：登记地址和文件类型。卡片离开工作台后要能独立运行，所以地址必须是绝对外链，项目里不保存 `assets/` 目录。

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
| image | png / jpg / jpeg / webp / gif / svg / avif / bmp | 生成一条 `{{art:名}}` 图片规则 |
| audio | mp3 / wav / ogg / m4a / flac / aac | 只登记地址，不生成规则 |
| video | mp4 / webm / mov / m4v | 只登记地址，不生成规则 |
| other | 其余 / 无扩展名 | 只登记地址，不生成规则 |

- 图片规则会把正文里的 `{{art:名}}` 换成 `<img src="地址" alt="名">`。
- 音频、视频、其他**不会**被注入到任何地方；地址怎么用由卡自己的规则、状态栏、脚本或内容数据决定。
- 图片规则占用 130 条规则额度；图片很多时改用一条 JS 映射，不要给每张图开一条规则。

## 3. 正文图片：{{art:名}}

```
她推开门，雨声涌进来。

{{art:雨夜}}
```

- 只有 `image` 类型会生成替换规则；名字必须和资产表完全一致。
- 不要写 `{{art:雨夜.jpg}}`，也不要包进反引号。
- 想控制尺寸/圆角，在规则或全局 CSS 里给 `.mmd-art` 写样式，不要改 `{{art:}}` 本身。

## 4. 非正文位置：直接用地址

资产表是登记簿，不是注入器。图片之外的资产，以及不放在正文里的图片，都由卡自己引用：

**状态栏 / 场景规则里的图片**

```html
<img class="bgm-cover" src="https://example.com/cover.webp" alt="">
```

**音频**

```html
<audio controls src="https://example.com/night.mp3"></audio>
```

或脚本里：

```js
var bgm = new Audio('https://example.com/night.mp3')
bgm.loop = true
```

**视频**

```html
<video controls playsinline src="https://example.com/opening.mp4"></video>
```

**其他文件**

按 `<a href="地址" download>下载</a>` 或项目自己的用途使用；不要假设构建会替你插入。

如果内容数据、图鉴或角色页需要图片，那是项目自己的数据结构：可以在数据里直接存地址，也可以由项目模板按名字查资产表。插件只校验资产表本身，不规定内容结构。

## 5. 地址规则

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

## 6. 工作台

「资产」页只做三件事：

- 填名字和地址，添加外链；
- 按图片 / 音频 / 视频 / 其他分组列出；
- 点「预览」看图片、听音频、播视频，或新窗口打开。

没有上传，没有本地文件，没有 `assets/`。保存时检查名字唯一、地址是外链或 data URL。

## 7. 校验

- `mmd_check` 会解析 `artwork.json`；地址不合法、名字重复时保存就会失败。
- 图片规则超过 20000 字符通常是 data URL 太大；换外链或压图。
- 规则数超过 130 时，减少图片规则或改成 JS 映射。
- 封面、生图提示词不是卡内资产，不进资产表。
