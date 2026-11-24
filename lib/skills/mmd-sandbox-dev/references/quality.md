# 交付检查

构建、检查、预览三条命令都过，有可见交互时再跑一次 UI 测试，才算交付。

## 1. 静态门禁

    mmd_check(slug, build=true)
    # 公开发布前：
    mmd_check(slug, build=true, publish=true)
    # 需要逐条 checks 明细时传 verbose=true

必须 0 error。检查项（详细上限见 [platform.md](platform.md) §10，公开细则见 [compliance.md](compliance.md)）：

- 人设 / 开场白 / `statusbar` / 世界书 / 规则数与单条 18000 余量上限。
- 公开发布（`publish=true`）：固定传输字符（2000–15000）、开场白 ≥200、标题/简介 ≤140、官方分区、SFW 冲突、幼态肉向成年声明、未成年年龄数字、站外引流、禁用占位符与人设标签闭合。
- 内容库（若声明）：按 schema 校验字段、ref、primary 与视图 / inject 目标。
- 构建成功、三产物通过 `validate.py`、规则 `<script>` 通过 V8 语法编译（`scriptErrors` 为空）。
- 含 `[data-host="…"]` 的 `<style>` 与 `sbk.config.json` 中 `hostStyles` 通过平铺 CSS 门禁（21 开放根、禁 `url()` / 嵌套、告警 `:has()` 与裸父页选择器）。
- 资产表地址为 `http(s)` 或 `data:` URL，无本地路径。

WARN 要逐条看，并且 build 与 check 的数量应一致：常见的是触发串「匹配不到」（规则可能是死规则）、裸字面量匹配式（建议改 slash）、条目标题超 20 字（沙盒不阻断）。sceneRules 里声明了合法 `dynamicTrigger` 的规则，会跳过它自己的 dead-rule WARN；这是作者断言「触发串由模型运行时产出」，不是让规则变活——误标会掩盖真正的死规则。

规则数口径：build / check 都返回 `ruleCounts {total, project, runtime}`，报告写成「规则数 N / 130（项目 P / SBK 运行时 R）」。`mmd_project rules` 仍只列 sceneRules（P 条），runtime 是 SBK css/core/ui/hud/boot 等运行时规则，不是项目里写的规则。

## 2. 构建

    mmd_build(slug)

产物在 .mmd/：persona.txt、worldbook.json、regex.json。

先读 `ok`，再看 `problems` 的 `origin` / `code`、`errors` / `warnings`、`scriptErrors`、`content` 与 `ruleCounts`（默认紧凑返回省略原始日志与模块 hashes，需要时传 `verbose=true`）。`ok=false` 时不会写入新产物，已有产物原样保留；不要用 exit code 或产物 mtime 代替 `ok`。完整日志在 `.mmd/build.log`；脚本语法错误会进 `scriptErrors`，并让构建失败（`origin=rules`、`code=rule-script-syntax`）。

## 3. 预览

    mmd_preview(slug)

改过以下任意一项，必须看一眼实际页面：statusbar、sceneRules、任何 replaceString、CSS、宿主换肤（`hostStyles`）、脚本、theme、markers、资产、封面、布局。预览是提取出的聊天页本体，工作台预览顶栏支持「桌面 / 手机 390」切换以及 21 个 `[data-host]` 宿主弹窗切换预览；源文件比 `regex.json` 新时会尝试重建，之后走缓存。**先单独 `mmd_build` 并确认 `ok=true`，再 `mmd_preview`**；不要用预览能打开来证明构建成功。构建失败时预览会返回 409，不会复用旧预览。预览的 `localStorage` 是内存 shim，刷新即清空；存档、跨设备、二次进入的持久化必须回真实聊天页验证。

### 3.1 组件级调试

整页预览不够时，在预览页开发者工具里挂一个临时测试壳验证单组件渲染：

    var root = document.querySelector('[data-chat="root"]')
    var host = document.createElement('div')
    host.id = 'mmd-test-host'
    host.style.cssText = 'position:fixed;inset:0;z-index:3000;overflow:auto;background:#0b0c0f'
    root.appendChild(host)
    host.appendChild(window.__CARD__.renderPane())   // 替换为当前项目组件挂载入口

- 测试壳的 `z-index` 必须低于真实浮层（3500–7999）；用 99999 会把大图/抽屉盖住，误判成组件写崩。
- 测完执行 `document.getElementById('mmd-test-host')?.remove()`。
- 组件依赖 SBK 事件时，先确认预览页已加载完（`html.mmd-preview-ready`）、再挂壳；不要在脚本顶层查 DOM。
- 调试 `[data-host]` 弹窗换肤可直接调用 `window.__sbxHostPreview.open('summary')`（或任何 21 个开放根名）。

### 3.2 浏览器 UI 测试

    mmd_ui_test(slug="...")

有页签、弹窗、按钮、立绘切换、表单等交互时，把真实点击链路写成 `src/tests/ui.json`；断言元素、文本、属性、数量或 input 值，不要只截图。`evaluate` 需 `plan.unsafe=true`，只用于读计算样式、图片 `naturalWidth` 等；先看 `failures` 与 `console.errors`，再看 `.mmd/test/<时间戳>/` 下的截图。完整步骤、选择器、等待和边界见 [testing.md](testing.md)；预览 storage 是内存 shim，不能拿 UI 测试当持久化证据。

## 4. 交付前逐项

- 三产物都在 .mmd/，且是本次构建时间。
- 人设里 <输出格式> 的标记与规则匹配式一致。
- 协议标记符合 platform.md §7.1：信封由规则消费，字段在剥壳后仍能按行解析。
- 每条可见 UI 的触发串都能在 statusbar / beginning / 别的规则里找到。
- 匹配式没有空串、没有重复、没有写太松。
- 脚本顶层没有碰 DOM，有幂等哨兵，sdk.on 不在 mount 回调里。
- 颜色用 var(--chat-*)，浮层 z-index 在 3500–7999。
- 图片资产 src 是公网地址或 data URL，不是本地 assets 路径；音频/视频地址由规则或配置直接引用。
- 有可见交互的卡跑过 `mmd_ui_test`：`ok=true`，关键点击链路有断言，console 0 error；`.mmd/test/` 不进 git。
- 规则总数 ≤130，单条 ≤18000（编辑器 20000 留余量）。
- 交付说明写了：新建卡 + 首次保存前选「使用新版」。
- 交付说明写了：走整卡（`mmd_export` 生成 `.mmd/card-v2.json` / `.mmd/card-v2.png`；注意 MMD 导入 PNG 不会自动设为平台封面，需在平台手动上传）还是分离式（三产物，persona 手工粘贴）。
- 公开投递卡附带 `mmd_publish(action="check")` 生成的 `sheet` 发布清单（标题/简介/分区/自定义标签）。

## 5. 常见失败

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 构建失败（ok=false 或 exit 非 0） | 配置字段缺失 / 规则超 18000 / 脚本语法错 | 读 problems，按 origin + code 逐条修 |
| 构建失败且 scriptErrors 非空 | 某条规则的 <script> 语法错 | 用 mmd_project action="rule" 读出该条，修完 patch_rule 再 build |
| validate 报 ERROR | 6 键白名单、id 非负、字段超限、重复匹配式 | 按报错改 JSON |
| 工作台预览空白 | 还没构建 / 预览文件缺失 | 先 mmd_build 再 mmd_preview |
| 页面样式全乱 | 缺 .sbk-snap / 多条 style 互相覆盖 | 补类名，加前缀排查顺序 |
| 状态面板不出现 | 缺外壳规则或 snapshot.auto | 两样都补齐 |
| 按钮没反应 | 事件绑在顶层 / 没进 message:mount | 搬进回调 |
| 中文标记匹配不到 | 模型吐的标记与规则不一致（尖括号信封被剥壳 / 方括号写错） | 对齐规则与 §7.1；要读 textContent 的块把信封改方括号 |
| mmd_ui_test 报没有浏览器 | 本机没有 Edge / Chrome / Chromium，或路径不对 | 装一个，或用 `browserPath` / `MMD_BROWSER_PATH` |
| mmd_ui_test 报 Node 版本 | Node <22，没有全局 `WebSocket` | 升级 Node 后重启 DSH |
| UI 测试截图空白 / 等元素超时 | 页面未就绪、选择器层级不对、外部图床慢 | 先等 `html.mmd-preview-ready` 与根节点；检查选择器与页签；不要用固定 sleep |

## 6. 证据分级与验收口径

交付说明必须按实际执行的最高等级如实标注，**严禁把 E2 / E3 说成 E4 / E5**：

| 等级 | 含义 | 允许表述 |
| --- | --- | --- |
| **E1** | 三产物已落盘 `.mmd/` | 已生成 |
| **E2** | `mmd_check(build=true)` 0 error（公开卡含 `publish=true`） | 静态检查通过 |
| **E3** | `mmd_preview` 检查页面 + 有交互时 `mmd_ui_test` `ok=true` | 本地预览 / UI 测试通过 |
| **E4** | 在真实 MMD 新版聊天页导入并通过 `?sdkDebug=1` 验证事件、渲染与交互 | 真站验证通过 |
| **E5** | 在实体移动设备多轮对话并验证跨设备 `sdk.save` 持久化 | 实机验证通过 |

- 未执行的层级必须明确写「未验证」及原因（如：预览 storage 是内存 shim，未上真站验证跨设备存档）。
- 交付前同步核对 [compliance.md](compliance.md)：默认 NSFW 不标 SFW，六大敏感分区按阈值强制标注。