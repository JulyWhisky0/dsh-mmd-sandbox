# 内容库示例

这三个示例只展示 schema 的形状。先判断卡是否需要结构化内容，再把示例复制进项目，用 `mmd_content schema_set` 写入。

| 目录 | 适合什么卡 | 用到什么 |
| --- | --- | --- |
| `minimal/` | 只有一段说明/词条的小卡 | singleton，无 collection |
| `characters/` | 多角色、有世界引用、需要唯一主角 | types / collections / refs / primary / presets |
| `lexicon/` | 设定集、图鉴、没有主角的卡 | collection + singleton，无角色类型 |

不要直接照搬字段。先回答：

1. 这张卡有哪些会重复的记录？
2. 哪些字段是文本、数字、选择、引用、资产、JSON？
3. 哪些是单例文档？
4. 哪些约束是项目自己的（至少一条、恰好一个主角、唯一名字）？
5. 数据要怎么进入卡（视图 + inject，或者只在脚本里读 JSON）？

示例 schema 的 `views` 与 `inject` 默认留空；需要渲染时看 `views-example/`。
