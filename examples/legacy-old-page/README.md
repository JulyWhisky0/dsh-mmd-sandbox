# 旧页成品卡样本

三份社区成品卡的 regex_scripts 原文件，来自 [mmd-card-dev](https://github.com/1213211101-cyber/mmd-card-dev)（MIT）。样本版权归原作者，仅作结构参考。

| 文件 | 规则数 | 说明 |
| --- | --- | --- |
| 鲨鱼卡-角色卡正则数据.json | 13 | 旧页：日夜切换、角色图鉴、配角状态栏、选项栏 |
| 补梦卡-正则数据.json | 29 | 旧页：样式拆条、委托单、状态头尾、功能栏 |
| 舞台3D能力台_v0.6.2.json | 8 | 新页：舞台探测骨架、外链通道、MUV 模板 |

## 用法

只读。不要直接导入沙盒：

- 前两份是**旧页规则**，选择器、GC 总线、img onerror 引擎在沙盒全部不适用。
- 第三份带 chatVersion，但它是工具卡骨架，生命周期纪律要另守沙盒红线。

拆解与可复用点见 lib/skills/mmd-sandbox-dev/knowledge/samples.md。

这些文件不随 npm 包发布，只在本仓库阅读。
