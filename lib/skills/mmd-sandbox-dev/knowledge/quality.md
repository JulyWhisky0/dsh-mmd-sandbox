# 交付检查

构建、检查、预览三条命令都过，才算交付。

## 1. 静态门禁

    mmd_check(slug, build=true)

必须 0 error。检查项：

- 人设 ≤10000、开场白 ≤4000、statusbar ≤200。
- 世界书 entries 非空、标题 ≤20 字、content 非空、字段类型正确。
- 内容库（若声明）：按 schema 校验字段类型、required、options、ref、primary、min/max；视图文件与 inject 目标也要存在。
- 构建成功、regex.json 与 worldbook.json 通过 validate.py。
- 每条规则的 `<script>` 块通过 V8 语法编译；`build.json` 的 `scriptErrors` 为空。
- 单条规则 replaceString ≤20000、规则数 ≤130。
- 资产表地址是 http(s) 或 data URL，没有 assets/ 本地路径。

WARN 要逐条看，并且 build 与 check 的数量应一致：常见的是触发串「匹配不到」（规则可能是死规则）、裸字面量匹配式（建议改 slash）、条目标题超 20 字（沙盒不阻断）。sceneRules 里声明了合法 `dynamicTrigger` 的规则，会跳过它自己的 dead-rule WARN；这是作者断言「触发串由模型运行时产出」，不是让规则变活——误标会掩盖真正的死规则。

规则数口径：build / check 都返回 `ruleCounts {total, project, runtime}`，报告写成「规则数 N / 130（项目 P / SBK 运行时 R）」。`mmd_project rules` 仍只列 sceneRules（P 条），runtime 是 SBK css/core/ui/hud/boot 等运行时规则，不是项目里写的规则。

## 2. 构建

    mmd_build(slug)

产物在 .mmd/：persona.txt、worldbook.json、regex.json。

先读 `ok`，再看 `problems` 的 origin / code、`errors` / `warnings`、`scriptErrors`、`content` 与 `ruleCounts`。`ok=false` 时不会写入新产物，已有产物原样保留；不要用 exit code 或产物 mtime 代替 `ok`。完整日志在 `.mmd/build.log`；构建器失败时同时看 stderr 尾部与 `problems`。脚本语法错误会进 `scriptErrors`，并让构建失败（`origin=rules`、`code=rule-script-syntax`）。

## 3. 预览

    mmd_preview(slug)

改过以下任意一项，必须看一眼实际页面：statusbar、sceneRules、任何 replaceString、CSS、脚本、theme、markers、资产、布局。预览是提取出的聊天页本体，不含诊断外壳；源文件比 regex.json 新时会尝试重建，之后走缓存。**先单独 mmd_build 并确认 ok=true，再 mmd_preview**；不要用预览能打开来证明构建成功（构建失败时预览会返回 409，不会复用旧预览）。预览的 `localStorage` 是内存 shim，刷新即清空；存档、跨设备、二次进入的持久化必须回真实聊天页验证。

### 3.1 组件级测试

整页预览不够时，在预览页的开发者工具里把组件挂到会话根上：

    var 根 = document.querySelector('[data-chat="root"]')
    var 壳 = document.createElement('div')
    壳.id = 'mmd-test-host'
    壳.style.cssText = 'position:fixed;inset:0;z-index:3000;overflow:auto;background:#0b0c0f'
    根.appendChild(壳)
    壳.appendChild(CM.char.paneB())   // 或 CM.play.pane()

- 测试壳的 z-index 必须低于真实浮层（3500–7999）；用 99999 会把大图/抽屉盖住，误判成组件写崩。
- 测完执行 document.getElementById('mmd-test-host')?.remove()。
- 组件依赖 SBK 事件时，先确认预览页已加载完、再挂壳；不要在脚本顶层查 DOM。
- 要反复测时，刷新预览比重建整张卡便宜；改规则后仍要先 build。

## 4. 交付前逐项

- 三产物都在 .mmd/，且是本次构建时间。
- 人设里 <输出格式> 的标记与规则匹配式一致。
- 协议标记符合 platform.md §7.1：信封由规则消费，字段在剥壳后仍能按行解析。
- 每条可见 UI 的触发串都能在 statusbar / beginning / 别的规则里找到。
- 匹配式没有空串、没有重复、没有写太松。
- 脚本顶层没有碰 DOM，有幂等哨兵，sdk.on 不在 mount 回调里。
- 颜色用 var(--chat-*)，浮层 z-index 在 3500–7999。
- 图片资产 src 是公网地址或 data URL，不是本地 assets 路径；音频/视频地址由规则或配置直接引用。
- 规则总数 ≤130，单条 ≤18000（编辑器 20000 留余量）。
- 交付说明写了：新建卡 + 首次保存前选「使用新版」。
- 交付说明写了：走整卡还是分离式，persona 是否需要手工粘贴。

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

## 6. 验收口径

- 本地：mmd_check 0 error；mmd_preview 页面结构正确。
- 真机：导入新卡、选新版、看 sdkDebug 面板，确认脚本执行、事件触发、状态块渲染。
- 跨设备：存档要跨设备验证；本地仿真证明不了「存住了」。
- 不声称未经实际执行的运行结果已验证。