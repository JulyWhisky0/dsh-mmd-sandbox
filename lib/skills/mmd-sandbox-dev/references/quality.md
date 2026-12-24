# 构建与验收

构建、静态门禁、隔离预览全部通过，有可见交互时再跑浏览器 UI 测试，才算完成交付。

---

## 1. 构建与静态门禁

```text
mmd_build(slug)
mmd_check(slug, build=true)                 # 私有卡
mmd_check(slug, build=true, publish=true)   # 公开发布卡
```

- **构建（`mmd_build`）**：产物输出在 `.mmd/`（`persona.txt`、`worldbook.json`、`regex.json`）。先读 `ok`（不要用 exit code 或文件 mtime 代替 `ok`），再看 `problems`（按 `origin` + `code` 分支）、`scriptErrors`、`ruleCounts`、`ruleSizes`（18,000 上限余量与 `nearLimit`）与 `ruleDiff`。`ok=false` 时 fail-closed 不写入新产物、旧产物原样保留，完整日志见 `.mmd/build.log`。
- **静态门禁（`mmd_check`）**：要求 **0 error**，统一检验平台长度与 6 键白名单、世界书与内容库、资产地址、`validate.py`、V8 脚本编译、`[data-host]` 平铺 CSS、`statusbar` token 与 `views`/`inject` 一致性，以及（`publish=true` 时）公开发布门槛与合规红线。
- **WARN 核查**：`build` 与 `check` 的 WARN 数量应一致，逐条核对死规则（`rule-dead`）、裸字面量匹配式与世界书标题超 20 字。仅当触发串确由模型运行时产出时才在 `sceneRules` 标注 `dynamicTrigger`，切勿误标掩盖真死规则。
- **规则数报告口径**：取重建后的 `ruleCounts { total, project, runtime }`。项目数按实际输出的场景规则计，自动生成的规则数含独立宿主 CSS。用 `runtimeModules` 核对装载模块。纯文字卡允许 0 条规则和 0 条世界书，人设需非空。

---

## 2. 隔离预览、组件调试与 UI 测试

```text
mmd_preview(slug)
mmd_ui_test(slug)   # 有可见交互时
```

- 改过 `statusbar`、`sceneRules`、任何 `replaceString`、CSS、`hostStyles`、脚本、`theme`、资产、封面或布局后，**先确认 `mmd_build` `ok=true`，再跑 `mmd_preview`**（不要拿预览能打开证明构建成功；构建失败预览返回 409 不复用旧预览）。
- 工作台预览顶栏内置「桌面 / 手机 390」视口切换与 21 个 `[data-host]` 宿主弹窗预览器。
- 有页签、抽屉、按钮、立绘切换、表单等交互时，把真实点击链路写成 `src/tests/ui.json` 跑 `mmd_ui_test`，断言真实状态变化与 0 console error，不要只截图（步骤 DSL 与排错见 [testing.md](testing.md)）。

### 2.1 组件级临时调试壳

整页预览定位不够细时，可在预览页控制台挂载临时测试壳验证单组件渲染（须等 `html.mmd-preview-ready` 后再挂）：

```js
var root = document.querySelector('[data-chat="root"]')
var host = document.createElement('div')
host.id = 'mmd-test-host'
host.style.cssText = 'position:fixed;inset:0;z-index:3000;overflow:auto;background:#0b0c0f'
root.appendChild(host)
host.appendChild(window.__CARD__.renderPane())   // 替换为当前项目组件挂载入口
```

- 测试壳 `z-index` 必须低于作者浮层安全带（3500–7999），否则会遮挡真实抽屉/灯箱造成误判；测完执行 `document.getElementById('mmd-test-host')?.remove()`。
- 调试 `[data-host]` 弹窗换肤可直接执行 `window.__sbxHostPreview.open('summary')`（可替换为任意 21 个开放根名）。

---

## 3. 双路线交付与人工核对

两条交付路线均要求**新建卡 + 首次保存前选「使用新版」聊天页**：

- **路线 A：v2 整卡（推荐）**：运行 `mmd_export(slug)` 输出 `.mmd/card-v2.json` 与 `.mmd/card-v2.png`（含 PNG 往返解码自检），内含人设、`character_book` 世界书、`alternate_greetings` 开场选项与 `data.extensions.regex_scripts`，免手工粘贴；**注意 MMD 导入 `card-v2.png` 不会自动应用为平台封面，需在创卡页手动上传正式封面**。
- **路线 B：分离式三产物**：`.mmd/regex.json`（走「导入正则」）+ `.mmd/persona.txt`（导入页不读 `personality`，须手工粘贴）+ `.mmd/worldbook.json`（根对象仅 `entries`，走世界书独立导入）。

静态门禁之外，交付前逐项核对：

- `.mmd/` 交付产物均为本次构建最新结果。
- 人设 `<输出格式>`、开场白首条示例块、规则匹配式与 SBK `schema` 完全对齐。
- 有可见交互的卡已跑 `mmd_ui_test` 且 `ok=true`、关键点击链路有断言、`.mmd/test/` 不进 git。
- 交付说明写清：① 新建卡且首次保存前选「使用新版」；② 所选导入路线与封面手传提醒；③ 公开卡附带 `mmd_publish(action="check")` 的 `sheet` 清单。

---

## 4. 常见失败速查

UI 测试专属故障（缺浏览器、Node 版本、选择器超时等）见 [testing.md](testing.md) §7。

| 现象                      | 原因                                               | 处理                                                                                                                  |
| ----------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 构建失败（`ok=false`）        | 配置字段缺失/拼写错、单条超 18000、资源引用缺失                      | 读 `problems`，按 `origin` + `code` 逐条修                                                                                |
| 构建失败且 `scriptErrors` 非空 | 某条规则 `<script>` 语法错或用了 `type="module"`           | 用 `mmd_project(action="rule")` 读出，修完 `patch_rule` 再构建                                                               |
| `validate.py` 报 ERROR   | 6 键白名单、id 非负、字段超限、重复/空串匹配式                       | 按报错修规则或配置                                                                                                           |
| 预览空白或返回 409             | 尚未构建或本次构建失败                                      | 先跑 `mmd_build` 确保 `ok=true` 再预览                                                                                     |
| 页面样式错乱                  | 缺 `.sbk-snap` 重置类或多条 `<style>` 互相覆盖              | 补基类，给自定义类加卡专属前缀                                                                                                     |
| 状态面板不出现                 | 缺外壳规则（`mmd-snap`）或 `modes.status` 未开             | 补齐外壳规则并确认 `modes.status=true`                                                                                       |
| 按钮点击无反应                 | 事件绑在顶层未进 `message:mount` 或被关闭态遮罩挡住               | 搬进事件回调并给关闭态浮层加 `pointer-events:none`                                                                                |
| 状态块/中文标记匹配不到            | 模型吐的格式与规则不一致、误包反引号，或自研脚本绕过规则直读被剥壳的 `textContent` | 对齐 `<输出格式>` 与 `mmd-snap` 匹配式、去反引号；绕过规则直读 `textContent` 且无 `[键=值]` 兜底时改用方括号信封（[platform-ui.md](platform-ui.md) §2.1） |
