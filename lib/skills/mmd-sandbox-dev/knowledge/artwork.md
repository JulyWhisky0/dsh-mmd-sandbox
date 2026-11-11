# 资产与素材

插件不生成图片或音乐，只负责把用户上传的文件或外部链接接进卡里。资产按文件类型分，不按卡里的用途分。

## 1. 资产表 src/artwork.json

    {
      "items": [
        { "name": "邻居", "src": "https://example.com/neighbor.jpg" },
        { "name": "BGM", "src": "https://example.com/bgm.mp3" },
        { "name": "开场动画", "src": "assets/videos/opening.mp4" }
      ]
    }

| 字段 | 说明 |
| --- | --- |
| name | 资产名；图片在正文里用 {{art:名}} 引用 |
| src | https 外链、data URL，或 assets/ 下的相对路径 |
| type | image / audio / video / other，缺省按 src 扩展名推断 |
| note | 可选备注，不参与构建 |

类型只按文件本身判断：

- image：png / jpg / jpeg / webp / gif / svg / avif / bmp
- audio：mp3 / wav / ogg / m4a / flac / aac
- video：mp4 / webm / mov / m4v
- 其余 / 无扩展名：other
- data URL 按 data:image / data:audio / data:video 判断。

## 2. 各类型的行为

| type | 构建时 | 用途 |
| --- | --- | --- |
| image | 生成一条 {{art:名}} 图片规则 | 正文、状态栏、图鉴里的图片 |
| audio | 只登记，不生成规则 | BGM、音效；地址由规则或配置直接引用 |
| video | 只登记，不生成规则 | 背景、开场动画；地址由规则直接引用 |
| other | 只登记，不生成规则 | 其余文件 |

图片规则会占用 130 条规则额度，SBK 自己约 18 条；建议控制在 80 条以内。超过就改用一条 JS 脚本 + 名字到 URL 的映射。

## 3. 地址的三种形态

| 形态 | 构建后 | 适用 |
| --- | --- | --- |
| https://… | 直接用 | 正式交付首选，公网可访问 |
| data:image/…;base64,… | 直接用 | 小图、离线；受单条规则 20000 字符限制 |
| assets/… | 原样写入 | 只能在工作台预览里看到；导入平台前换成公网地址或 data URL |

本地路径在平台上不会解析成 /mmd/asset/...，因为卡已经离开工作台。交付说明要写清。

## 4. 上传

工作台「资产」页：

- 填名字和外链，点「添加外链」。
- 或选文件上传：图片 → assets/images，音频 → assets/audio，视频 → assets/videos。
- 单文件 ≤12 MB；类型按扩展名自动判断，工作台按图片 / 音频 / 视频 / 其他分组。
- 上传只用于本地预览与整理；交付前把 src 换成公网地址，或换一张更小的图做 data URL。

封面、生图提示词不是卡内资产，不进资产表。

## 5. 正文写法

- 只有 image 会被 {{art:名}} 替换成 img；音频、视频、其他类型由你在规则、状态栏或配置里直接引用地址。
- 名字要和资产表一致；不要带 {{ }}。
- 不要把 {{art:…}} 包进反引号：反引号里的内容会原样成文本。

## 6. 校验

- mmd_check 会跑构建与 validate；资产表本身不报 ERROR。
- 若报 replaceString 超 20000，说明 data URL 太大，换外链或压图。
- 若报规则数超 130，减少图片数量或改用 JS 映射。
