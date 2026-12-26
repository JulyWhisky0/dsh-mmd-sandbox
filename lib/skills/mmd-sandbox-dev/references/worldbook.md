# 世界书规范

世界书是给模型的设定库：蓝灯常驻，绿灯按关键词触发。构建产物为独立文件 `.mmd/worldbook.json`（v2 整卡打包时自动转入 `character_book`）；**不得**塞进 6 键正则 JSON（出现 `entries`/`worldbook`/`lorebook`/`characterBook` 等判 ERROR）。

---

## 1. 顶层结构

独立文件根对象**只保留 `entries`**。无需世界书时写 `{"entries":{}}`，也可以删除最后一条，固定传输计 0 字。不要添加占位条目。新项目用数字字符串键的对象映射（与 `uid` 对齐），校验器也兼容 `{"entries":[]}` 等数组导出。

```json
{
  "entries": {
    "0": { "uid": 0, "...": "..." },
    "1": { "uid": 1, "...": "..." }
  }
}
```

---

## 2. 单条目字段

MMD 导入按 12 个必需字段写：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `uid` | number | 条目编号 |
| `key` | string | 主关键词，JSON 字符串形态，如 `"[]"`、`"[\"莉娅\",\"Lia\"]"` |
| `keysecondary` | string | 次关键词，JSON 字符串形态 |
| `comment` | string | 标题，≤20 字 |
| `content` | string | 注入正文，≤3000 字 |
| `constant` | boolean | `true` = 蓝灯常驻；`false` = 绿灯关键词触发 |
| `order` | number | 注入顺序权重（越大越靠后注入） |
| `position` | number | `0` before_char / `1` after_char / `2` ↑AT / `3` ↓AT / `4` at_depth（默认 4）/ `5` ↑EM / `6` ↓EM |
| `disable` | boolean | `true` = 停用 |
| `probability` | string | 两位小数字符串，如 `"100.00"` |
| `depth` | number | `position=4` 时配合使用（默认 4） |
| `role` | number | `0` system / `1` user / `2` assistant |

可选扩展字段：`selective`、`selectiveLogic`、`vectorized`、`excludeRecursion`、`preventRecursion`、`matchPersonaDescription`、`sticky`、`cooldown`、`delay`、`group`、`groupWeight`、`scanDepth`、`caseSensitive`、`matchWholeWords`、`useProbability`、`automationId`、`displayIndex`、`extensions`、`characterFilter`。

- **递归控制默认**：新建条目设 `preventRecursion: true`、`excludeRecursion: true`，防条目互触发滚雪球。

---

## 3. 蓝灯与绿灯

| 模式 | `constant` | `selective` | `key` |
| --- | --- | --- | --- |
| 蓝灯（常驻） | `true` | `false` | 可为空 |
| 绿灯（关键词） | `false` | 建议 `true`（可选） | 必须非空 |

- 校验器只对「蓝灯却 `selective=true`」告警；新项目绿灯建议显式写 `selective: true`。
- 单角色卡：该角色核心条目蓝灯常驻；多角色卡：角色速览蓝灯，各角色详情绿灯（`key` 放全名/昵称/外号）。
- 文风约束放蓝灯 `after_char`，不使用 `↑AT`。

---

## 4. 写作、单条预算与位置

- **一条一个事实**：标题写「角色：莉娅」「地点：旧港」，不写「设定1」；标题 ≤20 字（中文/标点/空格均计 1，不加 `【】·—` 装饰符，超限判 WARN）。
- **单条体量**：单条 ≤800 字为宜，总纲 ≤500 字，硬上限 3000 字（超限拆条）。
- **常驻预算**：`disable=false && constant=true && probability=100%` 的蓝灯条目计入公开固定传输预算，每加一条先确认值得常驻，否则改为绿灯。
- **平台触发与运行时字数上限（实测机制）**：
  - **扫描范围固定为 `4`（不可更改）**：平台在打包前只扫描未打包聊天记录中**最新的 4 条消息（包含用户刚发出的那条）**，即 `[AI#(N-2), User#(N-1), AI#(N-1), User#N]`；绿灯条目上的 `scanDepth` 字段不会突破该固定窗口。
  - **第一句话不参与检索**：开场白（`beginning` / `opening`）**不进入**关键词扫描范围。
  - **去重与常驻**：蓝灯（`constant=true`）无视关键词直接加入；绿灯（`constant=false`）在 4 条窗口内命中任一主/次关键词即加入，同一条目只计一次。
  - **运行时总字数上限**：`固定（人设 + 常驻 100% 世界书） + 触发的绿灯世界书` 在平台侧约 **`20,000` 字**上限（区别于公开发布静态审核的固定传输 `2,000–15,000` 门槛）。
- **长线记忆与锚点最佳实践**：
  - 若卡片把长篇历史摘要/夹笺写回旧消息，建议放进第 5 条消息之前（如 `User#(N-2)` 以外），避免旧摘要把全部无关世界书反复拉满。
  - 需要跨轮稳定触发的当前态标签（地界、在场 NPC、主角种族、当前时点/异变），改用每轮随发附带的轻量 `[锚点]...[/锚点]` 放在 `User#N` 上，并在下轮完成时用 `sdk.message.edit` 自动剥离旧轮锚点（防止场景切换后残留错位），气泡展示层静默隐藏锚点。
  - 因 `sdk.role.get()` 读不到人设与世界书正文，若需在前端提供「世界书字数明细」估算弹窗，应通过 `mmd_worldbook(action="index")` 生成轻量元数据索引（仅含标题、字数与关键词，不含正文）嵌入前端，并明确标注「按近 4 条消息估算，第一句话不参与检索，实际以平台为准」。
- **正文标签与指代**：新稿每条 `content` 用**单组同名首尾标签**包裹（如 `<世界观>…</世界观>`），内部用普通分节不再嵌套尖括号；禁 `{{char}}` / `$#char#$` / `$#user#$`。
- **修改保护**：编辑已有世界书时保留停用状态、主次关键词与未知扩展字段（含平台侧状态变量触发条件，`mmd_export` 会保留到 `extensions.mmd_extra`），不静默删字段或强行启用停用条目。
- **四问精简法**：删了这句 AI 会错吗？是信息还是装饰？列表能替代吗？不看原文能理解吗？——四问不过就删。
- **注入位置与触发**：
  - `position=0`（角色定义前）：世界观总纲、角色速览；`position=1`（角色定义后）：角色详情、场景、物品、NPC。
  - `position=4`（`at_depth`）合法可用，适合贴近当前场景注入（`depth` 越大越贴近当前消息，可能打断对话流，按需权衡）。
  - 绿灯 `key` 覆盖全名、昵称、外号，不要只写单个字；同类条目保持稳定 `order`，不要频繁重排。
- **兜底**：若独立世界书导入失败，兜底方案为压入 `personality`（会占用 10000 字上限）。

---

## 5. 工具读写与校验

优先用 `mmd_worldbook` 读写，避免手改 JSON 破坏格式：

```text
mmd_worldbook(action="summary", slug=...)
mmd_worldbook(action="index", slug=...)
mmd_worldbook(action="simulate", slug=..., messages=[{role:"ai",content:"..."},{role:"user",content:"..."}])
mmd_worldbook(action="get", slug=..., comment="角色：莉娅")
mmd_worldbook(action="put", slug=..., comment="角色：莉娅", entry={...})
mmd_worldbook(action="put_many", slug=..., entries=[{comment:"...", content:"...", constant:true}, ...])
mmd_worldbook(action="delete", slug=..., comment="角色：莉娅")
mmd_worldbook(action="keys", slug=..., comment="角色：莉娅", keys='["莉娅","Lia"]')
mmd_worldbook(action="lint", slug=...)
```

- `summary` / `put_many` 均返回 `total`、`enabledCount`、`constantCount` 与 `constantChars`（及每条 `countsTowardFixedTransmission`），便于直接核对常驻固定传输预算。
- `index` 返回不含正文的轻量元数据索引（`scanDepth: 4`、`limit: 20000`、`personaChars`、`constantChars`、`fixedChars`、`constantEntries` 与绿灯 `entries: [{ uid, comment, chars, keys }]`），供前端字数明细面板嵌入估算。
- `simulate` 按平台实测规则（排除 `opening: true`、仅扫描末尾最多 `4` 条消息、蓝灯常驻必计入、绿灯去重只计一次）计算 `fixedChars`、`triggeredChars`、`totalChars`、`remaining`、`overLimit` 及每条命中关键词与消息下标。
- `put` / `put_many` 自动按官方默认值补齐省略字段（`disable=false`、`constant=false`、`position=4`、`depth=4`、`role=0`、`probability="100.00"`、`key="[]"`、`keysecondary="[]"`、`content=""`），自动分配 `uid = max + 1`，并将 `keys` / `secondary_keys` / `secondaryKeys`（数组或英文逗号分隔串）归一到 `key` / `keysecondary` JSON 字符串。
- `lint` 为启发式检查：绿灯 `key` 未出现在人设/开场白/世界书/内容/规则文本时给 WARN（无法预知未来对话，不作为硬错误）；启用绿灯条目若显式设置了非 `4` 的 `scanDepth` 也会提示平台扫描范围固定为 `4`。
- 运行 `mmd_check(slug, build=true)`，公开发布时加 `publish=true`。缺失或类型错误的 `entries`、非对象条目、空白或超过 3000 字符的条目正文均判 ERROR。
