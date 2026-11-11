# 上游来源与本地改动记录

> 本文件是**本地新增**，不属于上游仓库。用途：记住这份 skill 从哪来、哪一版、哪些文件被本地改过。

## 一、上游

| 字段 | 值 |
| --- | --- |
| 仓库 | <https://github.com/rs-skills-lab/fictional-erotica> |
| 安装的可运行层 | 仓库内层 `fictional-erotica/`（README 明确：只有内层目录属于可安装运行时） |
| 版本 | v1.2.4 |
| 安装时 commit | `2c6dd6277556b2721d786e495dda2e3459fad6a8`（2026-08-27，*Remove platform-policy delegation from skill guidance*） |
| 许可 | MIT（Copyright (c) 2026 RS Skills Lab），全文见同级 `LICENSE` |
| 安装日期 | 2026-09-18 |
| 安装方式 | `codeload.github.com` 拉 tarball 解包 → 复制内层目录；本机 git 全局代理指向未启动的 `127.0.0.1:7890`，故 `git clone` / `github.com` 不通，走 `curl --noproxy` + `api.github.com` / `codeload` 可达 |
| 完整性 | 安装后逐文件 `git hash-object` 比对上游 commit 的 tree blob sha1，全部一致（复跑见 §三） |

## 二、本地改动（升级上游时保留这些，其余可整体覆盖）

| 路径 | 性质 | 说明 |
| --- | --- | --- |
| `references/local-mmd-workspace.md` | **纯新增** | MMD 工作区适配层：工作区铁律、控制项常用取值、与 `tavern-mmd` 的接口 |
| `scripts/prose_lint.py` | **纯新增** | 文风门禁：八股词 / 比喻密度 / 句长分布 / 重复片语 / 字数 |
| `scripts/test_prose_lint.py` | **纯新增** | 上面那支门禁的自检（正反样本；工作区 R18 的教训） |
| `scripts/verify-upstream.py` | **纯新增** | 用上游 commit 复核本地文件是否被改过 |
| `scripts/upstream.lock.json` | **纯新增** | 机器可读的版本锁：commit / 本地新增清单 / 已登记的本地修改。`verify-upstream.py` 读它 |
| `UPSTREAM.md` | **纯新增** | 本文件 |
| `LICENSE` | 原样复制 | 不在内层目录里，从仓库根复制进来（MIT 再分发要求保留版权声明） |
| `SKILL.md` | **已改 2 处** | ① frontmatter `description` 末尾追加「本地补充」触发词；② 中英路由列表之后插入「本地适配」两条。改动都用 `<!-- LOCAL-ADAPTER -->` 标注，升级时可整段替换 |

除上表外，`SKILL.md` 正文与 `references/` 其余 8 份、`agents/openai.yaml` 均为上游原样内容，未作任何修改。

## 三、复核命令

在 skill 根（本 skill 现在位于插件的 `lib/skills/mmd-sandbox-dev/references/fictional-erotica/`）跑 `python scripts/verify-upstream.py`。

> ⚠ 这一节原来是一段 `powershell` 代码块，里面写的是搬迁前的绝对路径。两处都改了：
> 路径得跟着搬，**代码块本身也得去掉** —— 工作区的 R29③ 规定 `.dsh/skills/` 下不许出现
> PowerShell 片段（那是「我要照着敲」的示范），而这一份现在正在那个目录里。

联网从 `api.github.com` 取该 commit 的 tree，逐文件比 blob sha1，输出四类：一致 / 已登记的本地修改 / 缺失 / 本地新增。

| 退出码 | 含义 |
| --- | --- |
| 0 | 上游文件与 commit 一致（含已登记的本地修改）——正常状态 |
| 1 | 有**未登记**的改动、或上游文件缺失——查清之后再决定要不要更新锁文件 |
| 2 | 没联网 / 加了 `--offline`——**结论未知，不等于通过** |

门禁自检：`python scripts/test_prose_lint.py`（退出码 0 = 规则会命中且干净文本不误报）。
