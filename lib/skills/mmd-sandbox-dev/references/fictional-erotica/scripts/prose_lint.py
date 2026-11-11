#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""prose_lint.py —— 正文文风门禁（本地新增，专为 MMD 工作区的成人向正文）。

查的是工作区 `规范/00-项目规则.md` 与 `tavern-mmd` 写作规则里已经写死的毛病，
不是「好不好看」这种没法自动判的东西：

  ERROR   工作区明令「发现即删/改写」的八股、占位符
  WARN    密度类问题（比喻、省略号、重复词、句式单调、碎段），要人判断
  INFO    字数、句长、段落、对白占比等事实数据

用法：
    python scripts/prose_lint.py 正文.md
    python scripts/prose_lint.py 正文.md --min-chars 1000 --max-chars 2000
    python scripts/prose_lint.py 正文.md --json

退出码：0 = 无 ERROR；1 = 有 ERROR（不算交付）；2 = 用法或读取错误。
"""

import argparse
import json
import re
import statistics
import sys
from pathlib import Path

try:  # 输出被管道/重定向时按 UTF-8 写，避免中文按本地编码写出后变乱码
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

CJK = r"\u4e00-\u9fff"
CJK_PUNCT = r"\u3000-\u303f\uff00-\uffef"

# ---------------------------------------------------------------- 规则表

RULES = [
    # (severity, 名称, 正则, 提示)
    ("E", "八股·模糊词", r"似乎|仿佛|宛如|好像|好似|恍若", "工作区八股清单：改直接描述"),
    ("E", "八股·微表情", r"嘴角(?:微微)?(?:上扬|勾起|翘起)|眼中闪过|眼底闪过|眸子(?:一)?暗",
     "八股微表情：换成具体动作或干脆删掉"),
    ("E", "八股·身体反应套话", r"瞳孔(?:猛地|微微)?(?:一)?(?:缩|收缩)|不由(?:得)?|不禁(?:地)?|微微一愣|心湖|心中一颤",
     "套话式反应：不写「不禁」，直接写动作"),
    ("E", "八股·语气声线", r"带着[^，。！？\n]{0,10}(?:口吻|的语气|语气)", "语气声线描写：删"),
    ("E", "八股·对举句式", r"不是[^，。\n]{1,24}，?而是|并非[^，。\n]{1,24}，?而是",
     "「不是…而是…」：解释性对举，改成具体呈现"),
    ("E", "八股·极端情绪词", r"万念俱灰|心如死灰|欣喜若狂|怒不可遏|撕心裂肺|痛彻心扉", "极端情绪词：降级成行为"),
    ("E", "情色八股", r"电流(?:般|一样)?(?:窜|流|传|划)|如潮水般|一波(?:又|接)一波|大脑一片空白|欲仙欲死|媚眼如丝|花枝乱颤",
     "情色模板句：换成这一对身体这一次的具体反应"),
    ("E", "占位符", r"某某|某城市|某组织|某公司|待定|TODO|XXX", "工作区禁止占位符：不确定就问用户"),
    ("W", "陈词比喻", r"像(?:小兽|小鹿|小猫)|如同(?:电流|潮水)|如遭雷击|跌入冰窖", "陈旧比喻：改直接描述"),
    ("W", "情色套词", r"娇喘|酥麻|淫靡|不受控制地|无法控制地|身子一软", "高频套词：确认是否在重复上一场的写法"),
    ("W", "替你发言", r"你(?:感到|觉得|意识到|决定|想起|明白|知道|发现)|你会(?:发现|觉得)",
     "疑似替 {{user}} 发言/决定心理——只对卡的 NPC 侧使用内在视角"),
    ("W", "日文汉字/繁体残留", r"桜|宮|沢|絵|発|実|気|対|図|経|説|語|學|國|說|劍|裡|麼",
     "工作区要求全文简体中文：日文汉字必须转换"),
]

SENT_SPLIT = re.compile(r"[。！？!?…]+|\n+")
FENCE = re.compile(r"^\s*```")
FRONTMATTER = re.compile(r"^---\s*$")
META_BLOCK = re.compile(r"\[(?:状态|status|Status)\][\s\S]*?\[/(?:状态|status|Status)\]|<status>[\s\S]*?</status>")
FUNC_CHARS = set("的了是在不也都很就和与有着被把等这那地得而之其所谓于以为对能会要就还又再")


def strip_noise(text: str) -> str:
    """把不该被检查的区域换成等量空行：YAML frontmatter、代码块、状态块。行号保持不变。"""
    lines = text.splitlines()
    out, in_fence, in_front = [], False, False
    for i, line in enumerate(lines):
        if i == 0 and FRONTMATTER.match(line):
            in_front = True
            continue
        if in_front:
            if FRONTMATTER.match(line):
                in_front = False
            continue
        if FENCE.match(line):
            in_fence = not in_fence
            out.append("")
            continue
        out.append("" if in_fence else line)
    body = "\n".join(out)
    return META_BLOCK.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), body)


def sentences(text: str) -> list:
    return [s.strip() for s in SENT_SPLIT.split(text) if len(s.strip()) >= 2]


def paragraphs(text: str) -> list:
    return [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]


def repeated_phrases(text: str, n_values=(3, 4), floor=4, top=8) -> list:
    """在去掉标点的 CJK 串上找高频重复片语，重叠窗口只留最长的那个。"""
    core = re.sub(r"[^" + CJK + r"]", "", text)
    counts = {}
    for n in n_values:
        for i in range(len(core) - n + 1):
            gram = core[i:i + n]
            if all(ch in FUNC_CHARS for ch in gram):
                continue
            counts[gram] = counts.get(gram, 0) + 1
    hits = sorted(((g, c) for g, c in counts.items() if c >= floor), key=lambda kv: (-kv[1], -len(kv[0])))
    picked = []
    for gram, count in hits:
        if any(gram in kept for kept, _ in picked):
            continue
        picked.append((gram, count))
        if len(picked) >= top:
            break
    return picked


def per_1k(count: int, chars: int) -> float:
    return round(count * 1000.0 / chars, 2) if chars else 0.0


def lint(raw: str, min_chars: int, max_chars: int) -> dict:
    text = strip_noise(raw)
    cjk_chars = len(re.findall(r"[" + CJK + r"]", text))
    with_punct = len(re.findall(r"[" + CJK + CJK_PUNCT + r"]", text))

    findings = []
    for lineno, line in enumerate(text.splitlines(), 1):
        for sev, name, pattern, hint in RULES:
            for m in re.finditer(pattern, line):
                findings.append({"severity": sev, "name": name, "line": lineno,
                                 "hit": m.group(0), "hint": hint})

    sents = sentences(text)
    lengths = [len(re.findall(r"[" + CJK + r"]", s)) for s in sents]
    lengths = [n for n in lengths if n > 0]
    avg = round(statistics.mean(lengths), 1) if lengths else 0.0
    sd = round(statistics.pstdev(lengths), 1) if len(lengths) > 1 else 0.0
    longest = max(lengths) if lengths else 0

    paras = paragraphs(text)
    one_sent = sum(1 for p in paras if len(SENT_SPLIT.findall(p)) <= 1)

    lines_all = [l for l in text.splitlines() if l.strip()]
    dialogue = sum(1 for l in lines_all if re.search(r"[「『“\"].+?[」』”\"]", l))

    ellipsis = len(re.findall(r"…{2,}|\.{3,}", text))
    bang = len(re.findall(r"[！!]", text))
    onoma = len(re.findall(r"[啊嗯唔呃呀哦呜]{2,}", text))
    metaphors = len(re.findall(r"像|似地|似的|如同|犹如|仿佛|宛如", text))
    repeats = repeated_phrases(text)

    for sev, name, value, hint in [
        ("W", "比喻密度", per_1k(metaphors, cjk_chars), "超过 6/千字就该删几处，或换成角色自己的比喻"),
        ("W", "省略号过密", per_1k(ellipsis, cjk_chars), "超过 8/千字：标点不能代替描写"),
        ("W", "感叹号过密", per_1k(bang, cjk_chars), "超过 10/千字：高峰段才用"),
        ("W", "拟声串过密", per_1k(onoma, cjk_chars), "超过 3/千字：呻吟写多了会盖掉动作"),
    ]:
        limit = {"比喻密度": 6, "省略号过密": 8, "感叹号过密": 10, "拟声串过密": 3}[name]
        if value > limit:
            findings.append({"severity": sev, "name": name, "line": None,
                             "hit": "%.2f/千字（阈值 %s）" % (value, limit), "hint": hint})

    for gram, count in repeats:
        findings.append({"severity": "W", "name": "重复片语", "line": None,
                         "hit": "「%s」×%d" % (gram, count), "hint": "同一说法重复：删到只剩必要的那次"})

    if lengths:
        if avg > 40:
            findings.append({"severity": "W", "name": "长句过多", "line": None,
                             "hit": "平均句长 %.1f 字" % avg, "hint": "高峰段用短句，长句留给铺垫"})
        if sd < 6:
            findings.append({"severity": "W", "name": "句式单调", "line": None,
                             "hit": "句长标准差 %.1f" % sd, "hint": "长短交错，别匀速"})
    if paras and one_sent / len(paras) > 0.6:
        findings.append({"severity": "W", "name": "碎段", "line": None,
                         "hit": "单句成段 %d/%d" % (one_sent, len(paras)),
                         "hint": "同一个身体或心理节拍不要无故切开"})
    if lines_all:
        ratio = dialogue / len(lines_all)
        if ratio < 0.15:
            findings.append({"severity": "W", "name": "对白过少", "line": None,
                             "hit": "对白行 %d/%d" % (dialogue, len(lines_all)), "hint": "确认是否全场无话"})
        elif ratio > 0.7:
            findings.append({"severity": "W", "name": "对白过多", "line": None,
                             "hit": "对白行 %d/%d" % (dialogue, len(lines_all)), "hint": "身体侧缺位"})
    if not (min_chars <= with_punct <= max_chars):
        findings.append({"severity": "W", "name": "字数出区间", "line": None,
                         "hit": "%d 字（目标 %d–%d）" % (with_punct, min_chars, max_chars),
                         "hint": "工作区口径：单轮正文通常 1000–2000 字"})

    return {
        "chars_cjk": cjk_chars,
        "chars_with_punct": with_punct,
        "sentences": len(lengths),
        "avg_sentence": avg,
        "sd_sentence": sd,
        "longest_sentence": longest,
        "paragraphs": len(paras),
        "one_sentence_paragraphs": one_sent,
        "dialogue_lines": dialogue,
        "dialogue_ratio": round(dialogue / len(lines_all), 2) if lines_all else 0.0,
        "findings": findings,
    }


def render(name: str, report: dict, min_chars: int, max_chars: int) -> str:
    errors = [f for f in report["findings"] if f["severity"] == "E"]
    warns = [f for f in report["findings"] if f["severity"] == "W"]
    out = []
    out.append("正文门禁：%s" % name)
    out.append("  字数 %d（含标点；目标 %d–%d）｜句 %d，平均 %.1f，标准差 %.1f，最长 %d"
               % (report["chars_cjk"], min_chars, max_chars, report["sentences"],
                  report["avg_sentence"], report["sd_sentence"], report["longest_sentence"]))
    out.append("  段落 %d（单句成段 %d）｜对白行占比 %.0f%%"
               % (report["paragraphs"], report["one_sentence_paragraphs"], report["dialogue_ratio"] * 100))
    for label, bucket in (("ERROR", errors), ("WARN", warns)):
        out.append("")
        out.append("%s %d 条" % (label, len(bucket)))
        if not bucket:
            out.append("  （无）")
        for f in bucket:
            where = "L%-5d" % f["line"] if f["line"] else "全篇 "
            out.append("  %s %s  %s  → %s" % (where, f["name"], f["hit"], f["hint"]))
    out.append("")
    out.append("结论：%s" % ("ERROR 未清零，不算交付。" if errors else "无 ERROR，可交付（WARN 自行判断）。"))
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser(description="正文文风门禁")
    ap.add_argument("files", nargs="+", help="正文文件（.md/.txt）")
    ap.add_argument("--min-chars", type=int, default=1000)
    ap.add_argument("--max-chars", type=int, default=2000)
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    args = ap.parse_args()

    reports, failed = {}, False
    for name in args.files:
        path = Path(name)
        if not path.is_file():
            print("读不到文件：%s" % path, file=sys.stderr)
            return 2
        report = lint(path.read_text(encoding="utf-8", errors="replace"), args.min_chars, args.max_chars)
        reports[str(path)] = report
        if not args.json:
            print(render(str(path), report, args.min_chars, args.max_chars))
            print()
        if any(f["severity"] == "E" for f in report["findings"]):
            failed = True

    if args.json:
        print(json.dumps(reports, ensure_ascii=False, indent=2))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
