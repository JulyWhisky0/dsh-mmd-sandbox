#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""prose_lint.py 的冒烟测试（本地新增）。

工作区 R18 的教训：自建门禁必须有自检，否则「写了但从未生效」不会报错。
本文件用正反两个样本验证规则确实会命中、干净文本确实不会误报。

用法：python scripts/test_prose_lint.py
退出码：0 = 全部通过；1 = 有失败项。
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from prose_lint import lint  # noqa: E402

try:  # 输出被管道/重定向时按 UTF-8 写，避免中文按本地编码写出后变乱码
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

BAD = """---
title: 测试
---

她似乎有些犹豫。他嘴角微微上扬，眼中闪过一丝笑意。

这不是拒绝，而是邀请。电流般的感觉窜过脊背，大脑一片空白。

他带着哄小孩的口吻说：「别怕。」她说不出话，只是娇喘。

某城市的这场雨下了一整夜。她在桜花树下抬头看他。

他不由地握紧了她的手，心中一片混乱。
"""

CLEAN = """---
title: 干净样本
---

雨停之后，她把湿掉的头发从颈侧拨开，手指在耳后停了一下才放下。

「你冷吗。」他问。

「不冷。」她说完，自己也觉得这话站不住，就往他那边挪了半个身位。他肩膀的布料是干的，
体温透过来的时候她才发现自己一直在抖。他把外套的一角搭到她背上，没有搂她，
也没有说别的话。她低头看着两个人影在人行道上叠成的形状，等他开口。
"""

EXPECT_HITS = {
    "八股·模糊词": "她似乎有些犹豫",
    "八股·微表情": "嘴角微微上扬",
    "八股·语气声线": "带着哄小孩的口吻",
    "八股·对举句式": "不是拒绝，而是邀请",
    "八股·身体反应套话": "不由地",
    "八股·极端情绪词": None,          # 样本故意不含，验证「不该报的不报」
    "情色八股": "电流般",
    "情色套词": "娇喘",
    "占位符": "某城市",
    "日文汉字/繁体残留": "桜",
}


def main() -> int:
    bad = lint(BAD, 1000, 2000)
    clean = lint(CLEAN, 10, 4000)
    names_bad = {f["name"] for f in bad["findings"]}
    names_clean = {f["name"] for f in clean["findings"]}

    failures = []
    for name, evidence in EXPECT_HITS.items():
        if evidence is None:
            if name in names_bad:
                failures.append("不该命中却命中：%s" % name)
            continue
        if name not in names_bad:
            failures.append("该命中却漏掉：%s（样本含「%s」）" % (name, evidence))

    clean_errors = [f for f in clean["findings"] if f["severity"] == "E"]
    if clean_errors:
        failures.append("干净样本误报 ERROR：%s"
                        % ", ".join("%s(%s)" % (f["name"], f["hit"]) for f in clean_errors))

    if not bad["findings"]:
        failures.append("脏样本一条都没查出来——脚本可能没跑起来")

    print("脏样本：%d 字，ERROR %d / WARN %d"
          % (bad["chars_with_punct"],
             len([f for f in bad["findings"] if f["severity"] == "E"]),
             len([f for f in bad["findings"] if f["severity"] == "W"])))
    print("干净样本：%d 字，ERROR %d（应为 0）"
          % (clean["chars_with_punct"], len(clean_errors)))

    if failures:
        print("\n失败 %d 项：" % len(failures))
        for item in failures:
            print("  ✗ %s" % item)
        return 1
    print("\n全部通过：规则会命中，干净文本不误报。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
