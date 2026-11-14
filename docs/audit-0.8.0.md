# 0.8.0 审计报告

审计对象：插件仓库（repo 根目录），commit `b3f58fc`，版本 `0.8.0`。审计时工作树干净。  
审计方式：源码逐文件审阅、文档与实现对照、实际运行测试、临时目录探针、HTTP 只读探针。审计过程未修改插件仓库，临时目录已清理。  
验证结果：`npm test` 43/43 通过，0 失败，约 117 秒；`npm run check:public` 输出 `clean`；审计时 `git status` 干净。

## 0.8.2 处理状态

| 项 | 状态 | 落点 |
| --- | --- | --- |
| P0-1 项目视图执行 Node 代码 | 不做（用户决定） | `docs/security-model.md` 明确信任边界与剩余风险 |
| P0-2 预览同源无 sandbox | 已处理 | 预览 CSP `sandbox`、工作台 iframe sandbox、内存 storage shim、去掉 clipboard 权限 |
| P0/P1-3 API 无鉴权 / 任意 root | 已处理 | 随机 token + HttpOnly Cookie、Host / Origin 校验、realpath 工作区白名单、JSON content-type、requestId、500 脱敏 |
| P1-1 失败构建假成功 / 旧预览 | 已处理 | `build.json.ok` 为权威、构建失败返回 `ok:false` + `problems`、预览失败 409、工作台失败详情、`--inner-out` 取代 srcdoc 正则 |
| P1-2 构建器输入路径越界 | 已处理 | `build_sbk.py` 对 `assetDir` / `presets` / `hostStyles` 做 realpath containment |
| P1-3 非原子写 / symlink | 已处理 | 新增 `lib/engine/fs-safe.mjs`；源文件读写、视图路径与多文件写入接入 realpath + 原子写 |
| P1-4 schema/data 部分写入 | 已处理 | `schema_set` 先校验后写，不兼容返回 `ok:false` 且不落盘；兼容时同事务写入 |
| P1-5 `type=module` 误报 | 已处理 | 不再用 `vm.Script`，返回平台不支持 `import/export` 的明确错误 |
| P2-1 npm 包带 `__pycache__` | 已处理 | `lib/vendor/.npmignore` 排除 `*.pyc` / `*.pyo` / `__pycache__` |
| P2-2 srcdoc 正则提取脆弱 | 已处理 | `build-preview.py --inner-out` 直接输出未转义内层 |
| P2-3 工作台文件白名单不一致 | 已处理 | `WHITELIST_RE` 补 `artwork.json` 与 `src/rules` |
| P2-4 错误可观测性 | 部分处理 | requestId、500 脱敏、content-type / 413；请求日志仍未做 |
| P2-5 大文件 / 重复逻辑 | 留到 0.9 | 工程质量重构，不在 0.8.2 范围 |

## 总体结论

0.8.0 的功能完整度和测试基础都不错：构建产物指纹、`problems` 分类、`lossless JSON`、工具层不再依赖宿主 `defineTool` DSL，这些方向都正确。主要问题集中在三类：

1. **没有建立“项目代码是否可信”的边界**：内容视图是直接 `import()` 执行的 Node 代码，预览又是同源 iframe。
2. **失败状态没有贯穿到工作台和预览**：构建失败可以显示成成功，预览可以静默使用旧产物。
3. **文件系统边界只做了词法检查**：构建器的部分输入路径可以越出项目，写入也不是原子的。

---

## 一、最高优先级：信任边界

### P0-1 项目视图会在插件进程里执行任意 Node 代码

位置：[`lib/engine/content-schema.mjs:525`](lib/engine/content-schema.mjs)，构建入口在 [`lib/engine/project.mjs:1111`](lib/engine/project.mjs)。

`renderViews()` 对 `schema.views` 里的 `.mjs` / `.js` 直接：

```js
const mod = await import(url)
const fn = mod.default || mod.render
const value = await fn({ schema, data, helpers, src, assets })
```

这意味着项目视图可以 `import fs`、读用户目录、发网络请求、写文件。用户打开一个从别处复制来的 `projects/<slug>`，只要执行 `mmd_build`、`mmd_check` 或 `mmd_preview`，项目代码就会以插件进程权限运行。

文档目前只说明“视图是 `.mjs` 模块”，没有说明这是可执行代码，也没有“信任此项目”的提示。若产品定位是“只编辑自己写的卡”，这是有意设计；若允许导入、分享、下载卡，这就是未声明的信任边界，应按 P0 处理。

**建议**：

- 首次打开或构建项目时明确提示“项目视图会执行本机代码”，提供“信任 / 不信任”选择；
- 不可信项目只允许 `.txt` / `.html` 视图，或把视图放进受限 worker；
- 至少把该风险写进 README、`docs/content.md` 和工作台提示，不要让用户从代码里自行发现。

### P0-2 预览是同源、无 sandbox 的页面

位置：

- [`lib/client.js:17`](lib/client.js)：`Frame` 的 iframe 没有 `sandbox`；
- [`lib/web/app.html:65`](lib/web/app.html)：`pv-frame` 没有 `sandbox`，还带 `allow="clipboard-read; clipboard-write"`；
- [`lib/web/app.js:294`](lib/web/app.js)：概览里的预览 iframe 同样没有 `sandbox`；
- [`lib/web/server.mjs:189`](lib/web/server.mjs)：`/mmd/preview/<slug>/` 直接把 `.mmd/preview-inner.html` 当顶层文档返回；
- 生成的 `.mmd/preview.html` 中 `pano-frame` 也没有 `sandbox`。

副作用是：卡内脚本、规则脚本、作者 HTML 在预览里拥有与工作台相同的 origin，可以访问 `parent` / `top`、宿主 localStorage，调用 `/mmd/api/*`，再配合任意 `root` 读写其他项目。它比普通 XSS 更严重，因为预览本身就是插件主动提供给项目执行的页面。

**建议**：

- 预览使用独立 origin，或至少使用不带 `allow-same-origin` 的 sandbox iframe；
- 需要 localStorage 时通过 `postMessage` 桥接，不要让预览直接持有宿主 origin；
- 去掉不必要的 `clipboard-read` 权限；
- 文档明确写“预览会执行项目脚本”，不要只写“预览片段”。

### P0/P1-3 本地 HTTP API 没有鉴权，且接受任意 `root`

位置：[`lib/web/server.mjs:35`](lib/web/server.mjs)。

`resolveRoot()` 对 `?root=` 直接 `path.resolve`，只校验“存在且是目录”，没有 allowlist；`/api/roots` 还会返回绝对路径。`readJsonBody()` 不检查 `content-type`，也没有 `Origin` / `Host` 校验。所有项目 API 都使用这个 root，包括写文件、构建、内容保存、资产保存。

实际只读探针：

- `GET /mmd/api/roots` 返回 200，带 `Origin: https://evil.example` 时也没有 `Access-Control-Allow-Origin`；
- `GET /mmd/api/projects?root=C:\Windows` 返回 200，`root` 被接受；
- `GET /mmd/api/project/yongyuan-de-chunmeng/file?path=.mmd/build.json` 返回 200，`.mmd` 隐藏产物也能直接读。

服务只监听 `127.0.0.1`，不是公网暴露；但本地浏览器页面、DNS rebinding、以及同源预览里的项目代码都可以尝试访问。跨站简单 POST 即使读不到响应，也可能产生写入副作用。

**建议**：

- 启动时生成随机 token，注入工作台页面，API 必须带 token；
- 校验 `Origin` / `Host`，只允许 DSH 自己的 origin；
- `?root` 只允许配置过的 workspace 根目录，解析 `realpath` 后再比较；
- 错误响应不要回显绝对路径；
- 不要依赖“只监听 127.0.0.1”作为唯一安全边界。

---

## 二、P1：构建与数据完整性

### P1-1 构建失败会被工作台显示为成功，预览会静默使用旧产物

位置：

- [`lib/web/app.js:325`](lib/web/app.js)：`buildCard()` 无条件渲染 `构建成功`，没有判断 `report.ok`；
- [`lib/web/app.js:372`](lib/web/app.js)：`doBuild()` 只要 HTTP 200 就设置 `state.summary.built = true` 并 toast 完成；
- [`lib/web/server.mjs:138`](lib/web/server.mjs)：`buildProject` 返回 `ok:false` 时仍 `sendJson(200, r)`；
- [`lib/engine/project.mjs:1585`](lib/engine/project.mjs)：`previewProject` 不检查构建返回的 `ok`；
- [`lib/engine/project.mjs:1735`](lib/engine/project.mjs)：`projectSummary.built` 只判断 `regex.json` 是否存在，失败构建恢复旧 regex 后仍为 `true`。

我在临时项目里复现了完整链路：

1. 首次构建成功，`regex` 194857 字节；
2. 加入一条脚本语法错误的规则；
3. `buildProject` 返回 `ok:false`，`problems` 为 `rules / rule-script-syntax`；
4. 此时 `previewInfo.sourceStale = false`，因为失败构建恢复旧 regex 时刷新了它的 mtime；
5. 调用 `previewProject` 返回 `rebuilt:false, cached:false, stale:false`，写入 281883 字节的 `preview-inner.html`，没有抛错，也没有返回失败标记。

结果就是：工作台显示“构建成功”，预览也能打开，但内容是上一次的旧 regex。`mmd_preview` 返回的对象来自 `previewInfo`，带有 `ok:true`，调用方同样看不出失败。

**建议**：

- `buildCard()` 和 `doBuild()` 检查 `report.ok`，失败显示 `build-failed` 与 `problems`；
- `/build` 对 `ok:false` 返回非 2xx，或在响应体显式带 `ok:false` 并由前端处理；
- `previewProject` 在重建失败时终止，不写新预览，不清除旧错误；
- `built` 改为读取 `.mmd/build.json` 的最后一次 `ok`，不要只看 regex 是否存在；
- 增加“失败构建后预览必须报错”的测试。

### P1-2 构建器的输入路径没有 containment

位置：[`lib/vendor/build_sbk.py:773`](lib/vendor/build_sbk.py)、[`lib/vendor/build_sbk.py:1327`](lib/vendor/build_sbk.py)、[`lib/vendor/build_sbk.py:1901`](lib/vendor/build_sbk.py)、[`lib/vendor/build_sbk.py:2010`](lib/vendor/build_sbk.py)。

- `load_assets()` 用 `Path(asset_dir) / name` 直接读；
- `normalize_config()` 的 `assetDir` 允许绝对路径与 `..`；
- `load_presets()` 允许绝对路径与 `..`；
- `load_host_styles()` 同样允许绝对路径与 `..`。

临时目录探针结果：

- `load_presets([项目外 JSON])` 成功读出外部包；
- `load_assets(项目外目录, ["core.js"])` 成功把外部 `core.js` 读入，`marker: true`；
- `normalize_config` 保留绝对 `assetDir`，`presetSources` 也保留了外部包。

这意味着项目配置可以把用户机器上的 JSON / CSS / JS 带进构建产物；`assetDir` 还能指向另一个项目的 `src/sbk`。如果卡来源不可信，这是本地文件泄露与代码注入面。

**建议**：

- 所有构建输入先 `realpath`，再要求位于项目 `src/` 内；
- `assetDir`、`presets`、`hostStyles` 统一走一个 safe-path 函数；
- 明确“绝对路径只允许插件自己的运行时目录”，并在 schema / 文档里写死；
- 对越界输入报 `origin=build` 的明确错误，不要静默读取。

### P1-3 文件读写非原子，且 symlink 可以绕过词法边界

位置：[`lib/engine/project.mjs:1680`](lib/engine/project.mjs)、[`lib/engine/project.mjs:1689`](lib/engine/project.mjs)、[`lib/engine/content-schema.mjs:467`](lib/engine/content-schema.mjs)。

`readProjectFile` / `writeProjectFile` / `viewPath` 都只做 `path.resolve` + `startsWith` 字符串检查，没有解析 symlink。项目内一个指向项目外的符号链接可以绕过；`writeProjectFile` 还允许写 `src/views/*.mjs`，写进去后构建/预览会动态 import。

`writeProjectFile` 直接用 `fs.writeFileSync`，不是“临时文件 + rename”。进程中断、磁盘写满或杀进程时，`content.json`、`worldbook.json`、`artwork.json` 可能被截断。代码里已经有 `writeAtomic()`（[`lib/engine/rules.mjs:12`](lib/engine/rules.mjs)），但只用于规则，没有复用到这些写接口。

**建议**：

- 读取、写入、视图解析前统一 `realpath`，拒绝 symlink 或确保目标仍在项目根内；
- 所有源文件写入走 `writeAtomic`；
- 多文件操作（schema + data、content + metadata）做成事务：先全部校验，再临时文件写入，最后 rename；
- 失败时保留旧文件并返回可回滚错误。

### P1-4 schema 与内容数据可能部分写入

位置：[`lib/engine/project.mjs:1863`](lib/engine/project.mjs)、[`lib/engine/project.mjs:1876`](lib/engine/project.mjs)。

`contentSchemaSet()` 先写 schema，再返回 `dataProblems`，数据不合法也不会回滚 schema。`writeSchemaContent()` 先写 schema，再通过 `writeProjectFile` 写数据；而 `writeProjectFile` 只允许固定的 `src/content.json`，不支持自定义 `content.file`。如果项目声明了 `content.file: "data/content.json"`，构建读取可以工作，但保存内容数据会在 schema 已写之后失败。

**建议**：

- 先用“新 schema + 现有 data”完整校验，校验失败不写任何文件；
- schema 与 data 同一事务写入；
- 要么支持自定义 `content.file` 的写入，要么在 `loadProject` 阶段明确拒绝，避免半支持状态；
- 增加“schema 保存失败时旧文件不变”的测试。

### P1-5 `<script type="module">` 被误报为语法错误

位置：[`lib/engine/rules.mjs:99`](lib/engine/rules.mjs)。

`scriptSyntaxErrors()` 对 `type="module"` 没有跳过，而是用 `new vm.Script()` 按经典脚本编译。实际探针：

```text
Cannot use import statement outside a module
```

合法的模块脚本因此让构建失败。如果平台不支持模块脚本，应该报“不支持 module 类型”，而不是“语法错误”；如果支持，应改用 `vm.SourceTextModule` 或明确跳过模块。

---

## 三、P2：工程与发布质量

### P2-1 npm 包会带上 `__pycache__`

[`package.json:14`](package.json) 的 `files` 包含整个 `lib`，`.gitignore` 里的 `__pycache__/` 对 `npm pack` 不生效。实际 `npm pack --dry-run` 结果：

- 包大小 680781 字节，解包 1980443 字节；
- 包含 5 个 `.pyc`，合计 528528 字节：
  - `build_sbk.cpython-313.pyc`
  - `build-preview.cpython-313.pyc`
  - `sandbox_host_css.cpython-313.pyc`
  - `sandbox_host_preview.cpython-313.pyc`
  - `validate.cpython-313.pyc`

这些是 Python 3.13 的字节码，换 Python 版本或平台没有价值，还会污染发布包。

**建议**：增加 `.npmignore` 排除 `__pycache__/`、`*.pyc`，并在 CI 里跑 `npm pack --dry-run` 检查文件清单。

### P2-2 预览 `srcdoc` 提取方式脆弱

[`lib/engine/project.mjs:1599`](lib/engine/project.mjs) 用：

```js
html.match(/<iframe[^>]*\bsrcdoc="([\s\S]*?)"/)
```

只解码 `&quot;`、`&#x27;`、`&#39;`、`&lt;`、`&gt;`、`&amp;`。生成器一改引号风格、实体编码或 iframe 属性顺序，就可能取不到或取错内容。建议让 `build-preview.py` 直接输出 `preview-inner.html`，或使用 HTML 解析器并校验 sentinel，不要靠正则猜。

### P2-3 工作台的文件白名单与服务器不一致

[`lib/web/app.js:22`](lib/web/app.js) 的 `WHITELIST_RE` 不包含 `src/artwork.json` 和 `src/rules/*`，但服务器 [`lib/engine/project.mjs:1689`](lib/engine/project.mjs) 允许写这两类；工作台文件页因此把资产表和规则源标成只读，而规则页/资产页另有入口。建议抽一份共享白名单，避免前后端口径漂移。

### P2-4 错误与日志可观测性不足

- [`lib/web/server.mjs:196`](lib/web/server.mjs) 把所有异常统一成 500，并回显 `e.message`，可能带绝对路径；
- `readJsonBody()` 不检查 `content-type`；
- [`lib/engine/project.mjs:1006`](lib/engine/project.mjs) 只解析 stdout 的构建错误，stderr 只进日志，不参与分类；
- 没有请求日志、请求 ID、结构化错误码。

建议至少统一 `{ ok:false, code, message }`，路径脱敏，构建器同时解析 stderr，并为失败请求记录简短日志。

### P2-5 代码结构与重复逻辑

规模较大的文件：

- `lib/engine/project.mjs` 约 2.4k 行；
- `lib/vendor/build-preview.py` 4050 行；
- `lib/vendor/build_sbk.py` 2453 行；
- `lib/web/app.js` 2031 行；
- `tests/engine.test.mjs` 约 1.6k 行。

重复逻辑包括：

- `WHITELIST_RE` 与服务器白名单；
- JS 的 `content-schema` 与 Python 的 `validate.py`；
- JS 的 `scriptSyntaxErrors` 与 `build_sbk.py` 的 `node_check`；
- `build-preview.py` 的正则分类与 JS 引擎的分类。

这类重复已经产生了实际偏差（见 P1-5 和预览注释），建议把路径校验、规则编译、schema 校验抽成单一实现，Python 侧只调用或至少共用测试样例。

---

## 四、文档审计

文档整体质量高于同类插件：安装、项目结构、内容库、工作台、错误分类、平台限制都写得具体，`docs/troubleshooting.md` 的错误码索引尤其有用。但有四处会直接误导用户：

1. **构建失败被说成不会假成功**
   [`README.md:9`](README.md) 说“构建失败不会再被报成成功”，[`docs/workbench.md:57`](docs/workbench.md) 说“构建失败会明确显示 `build-failed`”。这在 MCP 的 `mmd_build` 路径成立，在工作台 `buildCard` 路径不成立。

2. **没有安全/信任模型章节**
   README、`docs/workbench.md`、`docs/content.md` 都没有说明：
   - 项目视图会执行本机 Node 代码；
   - 预览与工作台同源；
   - 本地 HTTP API 接受 `?root=`；
   - 手动填绝对路径会扩大可读写范围。

3. **文件白名单口径不一致**
   `docs/workbench.md:26` 说“编辑白名单文本文件”，但资产表和规则源在文件页被标只读，实际又有专门入口；文档没有说明这是有意分流。

4. **个别能力描述过强**
   - `mmd_preview` 文档写返回“绝对 URL”，但 `previewAbsoluteUrl()` 没有配置时会返回相对 URL；
   - `docs/project.md` 只写 `src/content.json`，没有说明自定义 `content.file` 的读写限制；
   - `docs/workbench.md` 没写 `type="module"` 的脚本会被拒绝；
   - `docs/roadmap.md` 的“不做”只列维护脚本、固定资产分类、生图/本地资产，没有把“安全边界/预览隔离”列为约束或后续项。

建议增加一节 `docs/security-model.md`，明确：项目代码是否可信、预览隔离方式、API 鉴权与 root 范围、哪些文件可写、失败构建如何呈现。

---

## 五、缺失能力清单

按优先级从高到低：

1. **信任提示与项目来源标记**：打开/构建前确认项目是否可信；不可信项目禁用 `.mjs` 视图。
2. **预览隔离**：独立 origin 或 sandbox iframe，去掉同源 localStorage 直接访问。
3. **API 鉴权与 root allowlist**：token、Origin/Host 校验、realpath containment。
4. **原子写入与事务**：`writeAtomic` 推广到 content/worldbook/artwork，schema + data 同事务。
5. **权威构建状态**：`built` 以 `.mmd/build.json` 的 `ok` 为准；预览失败必须显式返回。
6. **预览错误面板**：构建失败、脚本错误、控制台错误在预览层可见，而不是只写日志。
7. **Web/API 测试**：至少覆盖 `/build` 失败状态、`?root=`、路径越界、预览失败、CSRF/Origin。
8. **Python 与发布 CI**：`py_compile`、`build-preview` smoke、`npm pack` 文件清单检查。
9. **内容 API 完整性**：`record_get` 缺 `id` 时明确报错，而不是返回整集合；批量更新/事务能力。
10. **预览输出契约**：由 Python 直接产出 `preview-inner.html`，或提供结构化 `srcdoc`，不要靠正则提取。

---

## 六、建议的修复顺序

**0.8.2（已交付）：安全与数据完整性**

0.8.1 已用于 SBK `assets: "auto"`，因此安全边界与失败/数据两批合并到 0.8.2：

- 预览 sandbox/CSP、工作台 iframe 隔离与 storage shim；
- API token + Host / Origin / root allowlist；
- 视图执行的信任边界写入 `docs/security-model.md`（进程隔离 P0-1 不做）；
- 工作台/预览检查 `report.ok`，`built` 以 `build.json` 为准；
- 原子写入与 schema/data 事务；
- 构建器路径 containment；
- `type="module"` 明确报错；
- `--inner-out` 取代 srcdoc 正则提取。

**0.9：工程质量**

- Web/API 测试与 Python CI；
- `npm pack` 发布检查；
- 拆分大文件、合并重复校验逻辑；
- 补充路径、错误码、预览输出的回归测试。

**本轮审计没有修改插件仓库，临时探针目录已删除，`git status` 为空。**