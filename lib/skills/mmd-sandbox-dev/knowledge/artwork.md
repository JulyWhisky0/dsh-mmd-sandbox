# 立绘与素材

插件不生成图片，只负责把用户上传的图或外部链接接进卡里。

## 1. 立绘表 src/artwork.json

    {
      "items": [
        { "name": "邻居", "src": "https://example.com/neighbor.jpg" },
        { "name": "膝枕", "src": "assets/portraits/lap.png", "note": "本地预览" }
      ]
    }

| 字段 | 说明 |
| --- | --- |
| name | 图名，正文里用 {{art:图名}} 引用；同名只取第一条 |
| src | https 外链、data URL，或 assets/ 下的相对路径 |
| note | 可选备注，不参与构建 |

## 2. 构建时发生什么

mmd_build 读取 artwork.json，为每一条生成一条场景规则：

    scriptName: mmd-art-N
    findRegex: /\{\{art:图名\}\}/g
    replaceString: <img class="mmd-art" src="地址" alt="图名">

正文里写 {{art:邻居}}，构建后就变成对应的 img。

- 图名按字面进正则，构建时会转义特殊字符；图名里不要带花括号、斜杠或换行。
- 每条图占一条规则。规则总数 130，SBK 自己约 18 条；立绘建议控制在 80 条以内。
- 超过这个量级，改用一条 JS 脚本 + 图名到 URL 的映射，不要继续堆规则。
- 构建会为每条立绘规则报「匹配式在 statusbar / beginning 里找不到」的 WARN——这是正常现象，立绘标记本来就由 AI 正文输出，不在这两处。

## 3. 地址的三种形态

| 形态 | 构建后 | 适用 |
| --- | --- | --- |
| https://… | 直接用 | 正式交付首选，公网可访问 |
| data:image/…;base64,… | 直接用 | 小图、离线；受单条规则 20000 字符限制，图要很小 |
| assets/portraits/x.png | 原样写入 src | 只能在工作台预览里看到；导入平台前必须换成公网地址或 data URL |

本地路径在平台上不会解析成 /mmd/asset/...，因为那张卡已经离开工作台。交付说明要写清这一点。

## 4. 上传

工作台「资产」页可以上传：

- 支持 png / jpg / webp / gif，单张 ≤12 MB。
- 文件写到 assets/portraits/，同时加进 artwork.json。
- 上传只用于本地预览与整理；正式交付前把 src 换成公网地址，或换一张更小的图做 data URL。

## 5. 正文写法

- 正文、状态块、选项里都可以写 {{art:图名}}。
- 图名要和 artwork.json 完全一致；中文、空格都可以，但不要带 {{ }}。
- 同一图名多处引用会各自替换成同一个 img。
- 不要把 {{art:…}} 包进反引号：反引号里的内容会原样成文本。

## 6. 校验

- mmd_check 会跑构建与 validate；立绘规则本身不报 ERROR。
- 若报 replaceString 超 20000，说明 data URL 太大，换外链或压图。
- 若报规则数超 130，减少立绘数量或改用 JS 映射。
