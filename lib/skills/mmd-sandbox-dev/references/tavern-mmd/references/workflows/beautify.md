# 制作沙盒美化（SBK 状态栏 / 阅读主题 / 宿主弹窗换肤）

调用 tavern-mmd skill，执行美化制作流程。**本 skill 只服务 MMD 沙盒**，平台无需询问。

1. 用 AskUserQuestion 问类型：状态栏（每条消息末尾数据面板）/ 阅读主题（整体换肤）/ 宿主弹窗换肤 / 两个都要。
2. **沙盒只有一条路：SBK 基座**，不从零手写。先读：
   - 方法论 `references/beautify/sandbox-kit.md`
   - 怎么跑生成器 `assets/sandbox-kit/README.md` ＋ 协议 `assets/sandbox-kit/sbk/协议说明.md`
   - 平台事实 `references/platforms/mmd-sandbox.md`（样式变量见 §6.1）
3. **三职责选配**（不要重新制造两个重复面板）：`status` ＝ 气泡内唯一状态数据面板（默认开）·
   `chrome` ＝ 功能栏入口（默认开、不渲染业务数据）· `pinned` ＝ 可选 1–3 字段单行精简条（默认关）。
   改 `assets/sandbox-kit/sbk.config.example.json` 的 `schema.fields` 后跑 `build_sbk.py` 生成可导入 JSON。
4. **样式要点（沙盒）**：平台有 **29 个 `--chat-*`** 变量（不是 14 个）；换肤必须覆盖
   `[data-chat="root"][data-theme=*]`（特异度 (0,2,0)）才不被深浅色切换打回；页面背景是 root 上的
   **内联** `background-image`，唯一需要 `!important` 的地方；订 `theme:change` 跟随；
   常驻面板挂 `sdk.stage` 而不是气泡。
   **不要移植当前 MMD 的 runtime 主题包、雷达法、影渲法** —— 那三套的点火载体 `img onerror`
   在沙盒是官方明令禁止的（材料已归档到 `.dsh/_归档/tavern-mmd-其他平台/`）。
5. **宿主弹窗换肤**：21 个开放 `[data-host]` 根走静态 `<style>` 抽取过滤（读
   `references/beautify/sandbox-host-styles.md`），SBK 可选 `hostStyles:["path.css"]`；
   与运行时阅读主题开关分开，动态转发未验。禁区与未知内部结构不编造。
6. **选风格（只有明确要求换风格时才做）**：读 `references/beautify/style-system.md` 的 token 契约；
   要候选再看 `references/beautify/style-db/README.md`。
   ⚠ **美化口径**：卡可以自带多套皮肤，换肤入口只放卡自己的外观页；**不挂基座主题面板、不另开换肤弹窗**
   （见 SKILL.md 开头那 6 条）。**不要**用弹窗问「基调组→具体风格→混搭」。
7. 项目检查：无项目文件夹则确认项目名并建五件套；已有则读 main.md + plan.md 续作。
8. 代码草稿放 `工作/`；每条正则统计字符数（限额预检，replaceString 到 18000 即预警）。
   - `findRegex` **交付统一写 `/…/` slash 形态**，这是跨平台一致性约定、不是硬红线：
     **实测确认裸字面量也生效**，校验器对裸字面量出 WARN 不出 ERROR。
   - `id` 必须为**负数**。
   - 沙盒还有一条手册与官方校验器都漏掉的硬限制：**单条规则输出预算 `max(262144, 输入长度×4)`，
     超限整条规则回滚**（页面上完全不生效、只留告警），且**匹配式绝不能匹配空串**。
     用 `build_sbk.py` 生成时这两条会自动预检。
9. 自检：跑 `references/quality/checklist.md` 的**内容层 / 格式层 / 正则层 / 样式层 / 沙盒模式各节**。
10. 输出到 `output/`：导入正则 json（**6 键**：`chatVersion/pageDepth/statusbar/beginning/personality/regex_scripts`，
    `chatVersion` 必须为 1）＋ 手填清单 `.md`（备选）＋ **状态栏规则.md**（模型侧协议，独立交付）。
    格式见 `references/output/regex-output.md`。更新 main.md 与 plan.md。

## 交付前审核与预览（强制）

产出 json 后执行：

1. **子代理审核**（省主上下文）：派子代理跑
   `python <skill>/scripts/validate.py <文件> --platform mmdsandbox`，把完整报告写入项目 `工作/审核记录.md`
   （含时间戳、文件名、结果）。**平台一律显式写 `mmdsandbox`**（缺省是 `mmd`）。
2. **有 ERROR 时修复闭环**：主AI 读报告 → 派第二个子代理修复 → 子代理1 复审；仍 ERROR 主AI 亲自接手。
   每轮写入 `工作/审核记录.md`。
3. **主AI 交互测试**（子代理做不了）：跑
   `python <skill>/scripts/build-preview.py <文件> --platform mmdsandbox --mode both`，
   生成三面板诊断与全景预览（`--sandbox-profile chat` 可换 thin）。
   用 Preview 工具先看三面板、再看全景，并实测交互：点选项按钮、切标签页、展开/折叠面板与抽屉。
   发现问题改源码 → 回第 1 步复审。
4. **问用户预览**：能调 Preview 工具的附截图；不能的提示用户用浏览器打开那两份 HTML。
5. 无子代理的 agent：主AI 顺序自跑 validate → 修复 → preview → 交互测试。