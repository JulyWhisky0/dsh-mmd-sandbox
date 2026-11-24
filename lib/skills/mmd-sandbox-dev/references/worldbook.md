# 世界书

世界书是给模型的设定库：蓝灯常驻，绿灯按关键词触发。MMD 沙盒可以随 v2 整卡进 character_book，也可以走独立世界书 JSON；**不能**塞进「导入正则」那份 6 键 JSON。

## 1. 顶层结构

独立文件根对象**只保留 entries**，官方校验要求顶层恰好一个键。新项目统一写对象映射；校验器也接受数组（部分酒馆导出），但模板和文档以对象为准。空 entries 判 ERROR。

    {
      "entries": {
        "0": { "uid": 0, "...": "..." },
        "1": { "uid": 1, "...": "..." }
      }
    }

键建议用连续数字字符串，与 uid 对齐。数组形式按下标当 uid，仅用于导入兼容；新项目写对象映射。

## 2. 单条目字段

MMD 导入时按 12 个必需字段写：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| uid | number | 条目编号 |
| key | string | 主关键词，JSON 字符串形态，如 "[]"、"["莉娅","Lia"]" |
| keysecondary | string | 次关键词，JSON 字符串形态 |
| comment | string | 标题，≤20 字 |
| content | string | 注入正文，≤3000 字 |
| constant | boolean | true = 蓝灯常驻；false = 绿灯关键词触发 |
| order | number | 注入顺序权重 |
| position | number | 0 before_char / 1 after_char / 2 ↑AT / 3 ↓AT / 4 at_depth（官方新建默认 4）/ 5 ↑EM / 6 ↓EM |
| disable | boolean | true = 停用 |
| probability | string | 两位小数字符串，如 "100.00" |
| depth | number | position=4 时配合使用；官方新建默认 4 |
| role | number | 0 system / 1 user / 2 assistant |

可选字段（本地酒馆或高级用法）：selective、selectiveLogic、vectorized、excludeRecursion、preventRecursion、matchPersonaDescription、sticky、cooldown、delay、group、groupWeight、scanDepth、caseSensitive、matchWholeWords、useProbability、automationId、displayIndex、extensions、characterFilter。

**递归控制默认**：新建条目 preventRecursion: true、excludeRecursion: true，避免条目互相触发滚雪球。

## 3. 蓝灯与绿灯

| 模式 | constant | selective | key |
| --- | --- | --- | --- |
| 蓝灯（常驻） | true | false | 可为空 |
| 绿灯（关键词） | false | 建议 true，可选 | 必须非空 |

- `selective` 不是平台硬要求：校验器只对「蓝灯却 selective=true」告警；绿灯缺省 selective 也能触发。新项目建议显式写 `selective: true`。
- 单角色卡：该角色的所有条目蓝灯常驻。
- 多角色卡：角色速览蓝灯，各角色详情绿灯，`key` 放全名 / 昵称 / 外号。
- 文风约束：蓝灯，放 after_char；不使用 ↑AT。

## 4. 写作与预算

- 一条一个事实。标题写「角色：莉娅」「地点：旧港」，不写「设定1」。
- 单条 ≤800 字为宜；总纲 ≤500 字；content 硬上限 3000 字，超了拆条。
- 常驻条目全部计入公开发布固定传输字数（`人设` + `已启用、常驻、100% 概率的世界书正文` 须落在 **2000–15000 字**）；每加一条都要确认值得常驻，否则改成绿灯。
- 新稿每条 `content` 用**单组同名首尾标签**包裹（如 `<世界观>…</世界观>`），内部用普通分节，不再嵌套尖括号；不得含 `$#char#$` / `$#user#$` / `{{char}}`。
- 修改已有世界书时保留条目启用状态、主次关键词与未知扩展字段（含平台未来可能写入的状态变量触发条件），不要静默删字段或把停用条目改成启用；`mmd_export` 打包 v2 整卡时也会将未知扩展字段保留到 `extensions.mmd_extra`。
- 标题 ≤20 字，中文一字算 1，标点空格计入；不加【】·— 等装饰符。沙盒判 WARN，不阻断。
- 删了这句 AI 会错吗？是信息还是装饰？列表能替代吗？不看原文能理解吗？—— 四问不过就删。

## 5. 触发与位置

- position 0（角色定义前）：世界观总纲、角色速览。
- position 1（角色定义后）：角色详情、场景、物品、NPC。
- position 4（at_depth）可用：它把条目压到最近对话的指定深度，适合需要贴着当前场景注入的条目；代价是可能打断对话流，depth 越大越靠近当前消息。默认 depth=0；确需贴近时显式写 depth，不要把它当禁用项。
- 校验器接受 position 4 / depth 4；真正的取舍是注入位置和 token 预算，不是“MMD 不允许”。
- order 越大越靠后注入；同类条目保持稳定顺序，不要频繁重排。
- 绿灯 `key`（主关键词）覆盖全名、昵称、外号（用工具写时传数组或英文逗号分隔字符串均可，写回统一存为 JSON 字符串）；不要只写一个字。

## 6. 交付

- **随 v2 整卡**：放 character_book，字段名按卡内一侧（keys / secondary_keys / insertion_order / enabled / extensions）。
- **独立文件**：<短名>-worldbook.json，根对象只有 entries，走世界书独立导入入口。
- **不能进 6 键正则 JSON**：出现 entries / worldbook / world_book / lorebook / lore_book / characterBook / character_book → ERROR。
- 若世界书导入失败，兜底是压进 personality（会吃 10000 字额度）。

## 7. 校验与读写工具

优先通过插件工具读写并校验，避免手改 JSON 破坏格式：

     mmd_worldbook(action="summary", slug=...)
     mmd_worldbook(action="get", slug=..., comment="角色：莉娅")
     mmd_worldbook(action="put", slug=..., comment="角色：莉娅", entry={...})
     mmd_worldbook(action="put_many", slug=..., entries=[{comment:"...", content:"...", constant:true}, ...])
     mmd_worldbook(action="delete", slug=..., comment="角色：莉娅")
     mmd_worldbook(action="keys", slug=..., comment="角色：莉娅", keys='["莉娅","Lia"]')
     mmd_worldbook(action="lint", slug=...)
     mmd_check(slug=..., build=true, publish=true)

- `put_many` 一次原子写入多条世界书，并立即返回更新后的 `total`、`enabledCount`、`constantCount` 与 `constantChars`。

- `summary` 返回总条目数、`enabledCount`、`constantCount`、`constantChars`（计入公开发布固定传输的常驻有效字数）及每条的 `disable`、`probability`、`countsTowardFixedTransmission`，方便直接核算 2000–15000 预算。
- `put` / `put_many` 省略的字段按官方导出默认值补齐：`disable=false`、`constant=false`、`position=4`、`depth=4`、`role=0`、`probability="100.00"`、`key="[]"`、`keysecondary="[]"`、`content=""`（若误传 `keys`/`secondary_keys` 会自动归一到 `key`/`keysecondary`）；默认返回紧凑元数据（不回显整段长 `content`，需回显时传 `verbose=true`）。
- 新条目的 `uid` 自动取当前最大值 +1；写回统一为对象 map；`keys` 接受 JSON 数组文本或英文逗号分隔，写回统一为 JSON 字符串。
- `lint` 是启发式检查：绿灯 key 没有出现在人设/开场白/世界书/内容/规则文本里时给 WARN；它不知道未来对话，别把 WARN 当硬错误。
- `mmd_check` 内置 `validate.py` 与单条 3000 字上限校验，要求 0 error（标题超 20 字在沙盒是 WARN；`content` 空、`entries` 空、字段类型错是 ERROR）。
