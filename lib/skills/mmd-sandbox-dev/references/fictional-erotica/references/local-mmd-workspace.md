<!-- LOCAL-ADAPTER: 本地新增文件，不属于上游 rs-skills-lab/fictional-erotica。升级上游时保留本文件。 -->

# 本地适配层：MMD 工作区

> 上游 skill 是**通用**虚构情色写作引擎（中英双语、面向任意模型）。本文件只补它在**本工作区**运行所必需的三类约束：工作区铁律、控制项取值口径、与 `tavern-mmd` 的接口。
>
> 上游已有的东西不在这里重复。**本文件不复制 `tavern-mmd` 的内容**——平台标记形态、字段格式、字数门槛一律回 `tavern-mmd` 查，避免两处各说各话。

## 一、工作区铁律（真源：`AGENTS.md`）

| 条目 | 对本 skill 的具体要求 |
| --- | --- |
| ** 不使用子代理** | 正文一律主 agent 亲手写。不拆给 subagent——风格一分包就断。 |
| ** 会话简洁、文档详细** | 正文写进文件；会话里只回「写了什么、多长、卡在哪、要你拍板什么」。 |
| ** 交付文档一律 md** | 正文与清单只交 `.md`，不额外产 csv/xlsx。 |
| ** 一次只专注一个项目** | 未经允许不读、不动其他项目文件；要跨项目的信息先问。 |
| ** 正文长度** | 单轮正文通常 **1000–2000 中文字**；**每轮至少 3 处身体描写**。用户原话：「一般往往可以上千字，身体描写一处也远远不够」。 |
| **题材雷区** | NTR（苦主视角）、R18G、人兽、虫奸**默认不做**；取材其他小众 XP 前先问用户。 |
| **文件落位** | 按 `AGENTS.md`。 |

## 二、控制项在本工作区的取值口径

上游的 `scene_controls` 未填时按「用户明确要求 → 既定人物事实 → 关系历史 → 当前状态 → 类型语境」推断。本工作区再叠一层常用默认：

| 控制项 | 常用取值 | 口径 |
| --- | --- | --- |
| `explicitness` | 用户说「正文 / 写正文 / 接着写」→ `explicit` | 卡的对象就是限制级正文，不需要再问一遍 |
| `lexical_register` | 默认 `direct-neutral`；用户指定或卡的人设已定档才升到 `direct-colloquial` / `direct-raw` | **跨轮不跳档**——上一轮用了哪一档，这一轮沿用，除非剧情事件让它变 |
| `scene_focus` | 默认 `balanced` | 关系侧的变化要能被正文写实，状态栏才有东西可读 |
| `embodied_realism` | 默认 `selective` | 卡是角色扮演，不是生理教材 |
| 输出语言 | **简体中文** | 日文汉字必须转换（桜→樱、宮→宫…），同 `tavern-mmd` 的 `references/creation/character.md` |
| `canon_position` | 用项目/用户**既有设定**，不自动套 AU | 东方 IP 等既有角色的口径以项目文档为准，fandom 惯例不得静默混入 |

## 三、与 `tavern-mmd` 的接口

| 交界处 | 谁说了算 |
| --- | --- |
| 人设里的 `<写作要求>`、文风条目 —— **文本质量** | 本 skill（文笔红线与词表见 §五）。条目该写在哪、多长、什么形态 → `tavern-mmd`（`references/creation/style.md`） |
| 开场白 `first_mes` / `alternate_greetings` | `tavern-mmd`（`references/creation/opening.md`）管结构与钩子；本 skill 管文本质量。三段式与「不替 {{user}} 发言」两条同时适用 |
| 正文末尾的状态数据块 | 本 skill 负责**写对**（数值必须由本轮正文事件驱动）；**标记形态**归 `tavern-mmd` 的平台文档（当前 MMD / 沙盒 / 本地酒馆各不相同）。不要在本文件里记标记形态——会过期 |
| 卡字段、世界书、正则、美化、SDK、舞台 | 全部回 `tavern-mmd`。本 skill **不产出 json** |
| 人设的标签格式与玩家指代（`{{user}}` / 裸「你」） | `generating-role-card/references/persona-format.md`（2026-10-11 起）。本 skill 只保证**正文**里的指代与它一致（不替玩家发言、不写裸「你」） |

## 四、上游没写、但本工作区必须先做的三件事

1. **先对齐再落笔**。视角 / 词汇档位 / 这一场必须发生的三件事 / 结束时的关系状态——四项没定不写。用户已经交代清楚的**不要重复问**，直接写进场景简报（`references/craft-controls.md` 的用法）。
2. **不替 {{user}} 发言、行动、决定心理活动**，写到「轮到用户」为止。上游要求「视角人物要有当下内在生活」——这条**只作用于卡的 NPC（AI 扮演那一侧）**，不要把它用到玩家角色身上。
3. **交付前过文风门禁**：

   ```powershell
   python "<skill-dir>/scripts/prose_lint.py" <正文文件.md>
   ```

   ERROR 不清零不算交付；WARN 只在正文里确实重复成灾时才改，不为了跑绿而改。

## 五、写作红线的唯一家（2026-10-11 起）

**八股词表 / 比喻密度 / 句长 / 重复片语 —— 唯一真源是本 skill 的 `scripts/prose_lint.py` 规则表**
（可跑、有自测 `scripts/test_prose_lint.py`）。阈值与正则就在那张表里，本文件不抄第二份。

- **卡侧的那些 skill 只留指针**：`tavern-mmd/references/creation/character.md`《写作红线》、
  `tavern-mmd/references/creation/style.md`、`tavern-mmd/references/quality/checklist.md`、
  `generating-role-card/references/persona-format.md` —— 都不再抄词表。
- **要改红线**：先改 `prose_lint.py` 的规则表 → 再跑 `test_prose_lint.py` → 卡侧指针不动。
- **为什么必须一份**：2026-10-11 之前同一套红线写在四个文档里，「改一处漏一处」真的交出去过一份
  带裸「你」和「不是…而是…」的人设（`项目/永远的春梦` 第十一遍）。
- **例外**：`tavern-mmd/references/creation/style.md` 的《文风条目模板》里那句 `禁止:` 是卡里的
  **模板占位**，可以留；但它写的是「见 prose_lint 规则表」，不再列词。
