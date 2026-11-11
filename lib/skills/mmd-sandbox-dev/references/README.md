# references 索引

本目录保存旧 skill 全文，供 mmd-sandbox-dev 查阅；不注册成独立 skill。当前入口是上一级 SKILL.md。

## tavern-mmd

旧 MMD 沙盒 skill，原 79 files（已去掉 __pycache__，保留 76）。入口：tavern-mmd/SKILL.legacy.md。

- references/platforms/mmd-sandbox.md：平台能力、上限、选择器、事件、净化、存档
- references/platforms/real-page-contract.md：真实聊天页契约
- references/creation/：character / worldbook / opening / style / sandbox-same-layer-card
- references/beautify/：sandbox-kit / sandbox-host-styles / style-system / regex-rules / style-db
- references/output/：card-json / worldbook-json / regex-output
- references/quality/checklist.md：交付检查
- references/workflows/：cardplan / cardplanmax / worldbook / beautify / mmdsandbox
- scripts/：旧脚本与 scripts/README.md
- assets/sandbox-kit/：SBK 基座、build_sbk.py、协议、预设
- assets/sandbox-host-styles/：宿主弹窗样式配方

## generating-role-card

旧做卡 skill，89 files。入口：generating-role-card/SKILL.legacy.md。

- authoring/：01-style / 02-script / 03-dom / 04-sdk / contract.json / fixtures
- references/：acceptance / frameworks-and-effects / full-example / host-theme-bridge / official-doc-sync / persona-format / role-import / stage-game-brief / ui-reference-sources / workflows / worldbook-import
- kits/rpg.md、recipes.md
- scripts/：worldbook 规范化、打包、校验

## fictional-erotica

旧文笔 skill，17 files。入口：fictional-erotica/SKILL.legacy.md。

- references/：canon-grounding-and-fanfiction / core-calibration / craft-controls / language-and-dialogue / local-mmd-workspace / persona-and-continuity / play-and-props / sexual-roles / speculative-anatomy
- scripts/prose_lint.py：文笔检查

## 使用方式

1. 先读上一级 SKILL.md 的路由表。
2. 只打开与当前任务直接相关的分册。
3. 旧手册里的路径是旧 skill 根目录相对路径；落到本仓库时改成 projects/<slug>/src/ 或插件内对应文件。
4. 旧手册的平台数字若与 references/tavern-mmd/references/platforms/mmd-sandbox.md 冲突，以该平台真源为准。
