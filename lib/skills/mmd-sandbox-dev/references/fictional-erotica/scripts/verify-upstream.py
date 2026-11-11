#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""verify-upstream.py —— 用上游 commit 复核本地 skill 文件是否被改过。

本地新增文件（见 scripts/upstream.lock.json 的 local_additions）不算异常。
被改过的上游文件会单独列出，方便升级时知道要保住什么。

用法：
    python scripts/verify-upstream.py            # 联网复核
    python scripts/verify-upstream.py --offline  # 只打印应复核的文件清单与本地 blob

退出码：0 = 上游文件全部一致；1 = 有缺失或被改；2 = 无法联网复核（结论未知，不是通过）。
"""

import argparse
import hashlib
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

try:  # 输出被管道/重定向时按 UTF-8 写，避免中文按本地编码写出后变乱码
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

SKILL_ROOT = Path(__file__).resolve().parent.parent
LOCK = SKILL_ROOT / "scripts" / "upstream.lock.json"
API = "https://api.github.com/repos/{repo}/git/trees/{commit}?recursive=1"


def git_blob_sha1(data: bytes) -> str:
    """git 的 blob 对象哈希：sha1('blob <len>\\0' + content)。"""
    header = ("blob %d\0" % len(data)).encode("ascii")
    return hashlib.sha1(header + data).hexdigest()


def load_lock() -> dict:
    if not LOCK.exists():
        sys.exit("找不到 %s —— 缺少锁文件无法复核。" % LOCK)
    return json.loads(LOCK.read_text(encoding="utf-8"))


def fetch_tree(repo: str, commit: str, timeout: int = 30) -> dict:
    """取上游 tree。显式禁用代理：本机系统代理可能指向未启动的端口。"""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    req = urllib.request.Request(
        API.format(repo=repo, commit=commit),
        headers={"User-Agent": "verify-upstream/1.0", "Accept": "application/vnd.github+json"},
    )
    with opener.open(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def local_files(root: str) -> dict:
    """本地文件：相对路径 -> blob sha1。路径按上游仓库内的形式记录（含上游根目录前缀）。"""
    out = {}
    for path in sorted(SKILL_ROOT.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(SKILL_ROOT).as_posix()
        if "scripts/__pycache__/" in rel:
            continue
        out[rel] = git_blob_sha1(path.read_bytes())
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="不联网，只列出本地 blob")
    args = ap.parse_args()

    lock = load_lock()
    root, commit, repo = lock["upstream_root"], lock["commit"], lock["repo"]
    print("上游：%s @ %s（%s）" % (repo, commit[:12], lock.get("version", "?")))
    print("安装于 %s；上游根目录 %s/" % (lock.get("installed", "?"), root))
    print()

    mine = local_files(root)
    print("本地文件 %d 个：" % len(mine))
    for rel, sha in mine.items():
        print("  %s  %s" % (sha[:12], rel))
    print()

    if args.offline:
        print("--offline：未联网，无法判定是否被改动。")
        return 2

    try:
        tree = fetch_tree(repo, commit)
    except (urllib.error.URLError, OSError, ValueError) as exc:
        print("无法访问 api.github.com：%s" % exc)
        print("本机 github.com 常不可达而 api.github.com 可达；若两者都不通，复核结论未知——")
        print("不要把“连不上”当成“通过”。")
        return 2

    theirs = {}
    for item in tree.get("tree", []):
        path = item.get("path", "")
        if item.get("type") == "blob" and path.startswith(root + "/"):
            theirs[path] = item.get("sha", "")

    # 本地文件按上游仓库内的完整路径记账，才能与 tree 直接比对。
    mine = {root + "/" + k: v for k, v in mine.items()}

    # 锁文件里登记过的本地改动算「已知」，不算漂移；没登记的才算异常。
    known = {root + "/" + k for k in lock.get("local_modifications", {})}
    declared = {root + "/" + k for k in lock.get("local_additions", [])}

    same = sorted(p for p in theirs if mine.get(p) == theirs[p])
    changed = sorted(p for p in theirs if p in mine and mine[p] != theirs[p])
    drift = [p for p in changed if p not in known]
    missing = sorted(p for p in theirs if p not in mine)
    extra = sorted(p for p in mine if p not in theirs)
    undeclared = [p for p in extra if p not in declared]

    print("一致 %d 个" % len(same))
    if changed:
        print("登记的本地修改 %d 个：" % len(changed))
        for p in changed:
            note = "已登记" if p in known else "**未登记**"
            print("  ! %s（%s；上游 %s / 本地 %s）" % (p, note, theirs[p][:12], mine[p][:12]))
        print("  → 升级上游前先把这些改动抄出来（见 UPSTREAM.md §二）。")
    if missing:
        print("缺失 %d 个：" % len(missing))
        for p in missing:
            print("  - %s" % p)
    if extra:
        print("本地新增 %d 个：" % len(extra))
        for p in extra:
            print("  %s %s" % ("+" if p in declared else "?", p))
    if undeclared:
        print("  注意：带 ? 的新增文件没写进锁文件 local_additions，补上再交付。")
    print()

    if drift or missing or undeclared:
        print("结论：本地与上游 commit 不一致（有未登记的改动）。")
        return 1
    if changed:
        print("结论：上游文件除已登记的本地修改外，与 commit %s 一致。" % commit[:12])
        return 0
    print("结论：上游文件与 commit %s 完全一致。" % commit[:12])
    return 0


if __name__ == "__main__":
    sys.exit(main())
