# 世界书

世界书是给模型的设定库：蓝灯常驻，绿灯按关键词触发。MMD 沙盒可以随 v2 整卡进 character_book，也可以走独立世界书 JSON；**不能**塞进「导入正则」那份 6 键 JSON。

## 1. 顶层结构

独立文件根对象**只保留 entries**，官方校验要求顶层恰好一个键。entries 是对象映射，不是数组；空 entries 判 ERROR。

    {
      "entries": {
        "0": { "uid": 0, "...": "..." },
        "1": { "uid": 1, "...": "..." }
      }
    }

键建议用连续数字字符串，与 uid 对齐。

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
| position | number | 0 before_char / 1 after_char / 2 ↑AT / 3 ↓AT / 4 at_depth / 5 ↑EM / 6 ↓EM |
| disable | boolean | true = 停用 |
| probability | string | 两位小数字符串，如 "100.00" |
| depth | number | position=4 时配合使用；MMD 保守用 0 |
| role | number | 0 system / 1 user / 2 assistant |

可选字段（本地酒馆或高级用法）：selective、selectiveLogic、vectorized、excludeRecursion、preventRecursion、matchPersonaDescription、sticky、cooldown、delay、group、groupWeight、scanDepth、caseSensitive、matchWholeWords、useProbability、automationId、displayIndex、extensions、characterFilter。

**递归控制默认**：新建条目 preventRecursion: true、excludeRecursion: true，避免条目互相触发滚雪球。

## 3. 蓝灯与绿灯

| 模式 | constant | selective | key |
| --- | --- | --- | --- |
| 蓝灯（常驻） | true | false | 可为空 |
| 绿灯（关键词） | false | true | 必须非空 |

- 单角色卡：该角色的所有条目蓝灯常驻。
- 多角色卡：角色速览蓝灯，各角色详情绿灯，keys 放全名 / 昵称 / 外号。
- 文风约束：蓝灯，放 after_char（MMD 不用 ↑AT）。

## 4. 写作与预算

- 一条一个事实。标题写「角色：莉娅」「地点：旧港」，不写「设定1」。
- 单条 ≤800 字为宜；总纲 ≤500 字；content 硬上限 3000 字，超了拆条。
- 常驻条目全部计入 token：多角色卡蓝灯条目数控制在 5 条以内。
- 正文用成对章节标签（如 <世界观>…</世界观>），至少一组；不得含 $#char#$ / $#user#$ / {{char}}。
- 标题 ≤20 字，中文一字算 1，标点空格计入；不加【】·— 等装饰符。沙盒判 WARN，不阻断。
- 删了这句 AI 会错吗？是信息还是装饰？列表能替代吗？不看原文能理解吗？—— 四问不过就删。

## 5. 触发与位置

- position 0（角色定义前）：世界观总纲、角色速览。
- position 1（角色定义后）：角色详情、场景、物品、NPC。
- position 4（at_depth）会打断对话流，MMD 保守不用；depth=0 只留给行为纠正指令。
- order 越大越靠后注入；同类条目保持稳定顺序，不要频繁重排。
- 绿灯 keys 用英文逗号分隔，覆盖全名、昵称、外号；不要只写一个字。

## 6. 交付

- **随 v2 整卡**：放 character_book，字段名按卡内一侧（keys / secondary_keys / insertion_order / enabled / extensions）。
- **独立文件**：<短名>-worldbook.json，根对象只有 entries，走世界书独立导入入口。
- **不能进 6 键正则 JSON**：出现 entries / worldbook / world_book / lorebook / lore_book / characterBook / character_book → ERROR。
- 若世界书导入失败，兜底是压进 personality（会吃 10000 字额度）。

## 7. 校验

    python validate.py <worldbook.json> --type worldbook --platform mmdsandbox

要求 0 error。标题超 20 字在沙盒是 WARN；content 空、entries 空、字段类型错是 ERROR。
