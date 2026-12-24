#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""build_sbk.py —— SBK 3.0 构建器（将声明式 sbk.config.json 编译为 MMD 沙盒 6 键正则 JSON）。

用法：
  python build_sbk.py sbk.config.json --out dist/regex.json
  python build_sbk.py sbk.config.json --out dist/regex.json --verbose
  python build_sbk.py sbk.config.json --out dist/regex.json --no-strip-comments

构建约定：
  · 按 ASSET_ORDER 与 ASSET_DEPS 解析模块闭包（支持 assets: "auto" 或显式白名单，共 36 个 JS 模块 + base.css）。
  · 单条规则（含模块、sbk-boot、hostStyles、sceneRules）经剥注释与标签包裹后严格执行 MAX_SOURCE_RULE = 18000（UTF-16 码元）上限；脚本组超 splitThreshold 时按完整 IIFE 文件边界自动拆分为 sbk-core-N / sbk-ui-N。
  · 主题由 theme.js 单一接管（base.css 仅提供结构骨架，theme / presets / preset 通过 boot 信封下发）；hostStyles 经 [data-host] 白名单校验后独立产出静态样式规则。
  · 退出码：0 成功 / 1 校验失败（不写文件） / 2 参数或 IO 错误。
"""

import argparse
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

# ---------------------------------------------------------------- 常量
# 源码归一观察值。超过时为防裁切或拒存保守判 ERROR；只有 content 的导入路径已确认到 100000。
HARD = {
    "beginning": 4000,
    "statusbar": 200,
    "imageUrl": 2048,
    "name": 200,          # scriptName
    "regex": 4096,        # findRegex
    "content": 100000,    # replaceString
    "regexList": 130,
}
# UI 显示/维护安全值。content 超过 20000 的编辑器拒存已确证；name/regex 仅作保守 WARN。
UI_SOFT = {
    "name": 20,
    "regex": 1000,
    "content": 20000,
}

# 输出预算：budget = max(262144, 输入文本长度 × 4)，按条规则累计所有匹配。
# 超限 → 整条规则回滚（页面上完全不生效，只留告警）。
BUDGET_FLOOR = 262144

# worker 侧标签白名单（逐字清单）。非白名单标签被正则剥壳，文字保留。
WORKER_TAGS = set("""
p b a div span h1 h2 h3 h4 h5 h6 ul li ol strong em br img pre font i button
table th tr td input textarea label select option video script user summary
details code blockquote hr del thead tbody s
svg g path circle ellipse rect line polyline polygon text tspan defs use
linearGradient radialGradient stop clipPath title style
""".split())
# `user` 在 worker 白名单里但不是真 HTML 元素，DOMPurify 默认白名单不含它 → 取交集后仍被剥。
DOMPURIFY_MISSING = {"user"}

# SAFE_FOR_XML：属性值命中即【整条属性被删】，且早于 forceKeepAttr。
# 实测 title="a[0] > 1"（有空格）完整保留 → 只拦无空格的危险形态。
SAFE_FOR_XML_RE = re.compile(r"((--!?|\])>)|</(style|script|title|xmp|textarea|noscript|iframe|noembed|noframes)", re.I)

# CSP：作者开这三类被 meta frame-src/form-action/object-src 'none' 封死。
CSP_BANNED_TAGS = ("iframe", "form", "object", "embed")

DEFAULT_MARKERS = {
    "css": "{{sbk-css}}",
    "core": "{{sbk-core}}",
    "ui": "{{sbk-ui}}",
    "hud": "{{hud}}",
    "boot": "{{sbk-boot}}",
}
# 顺序就是运行时装载顺序，装箱只能按该顺序取连续完整 IIFE，绝不重排或切开单文件。
# core.js 建 SBK；core-store/core-boot 依赖它；theme-panel 依赖 theme 的私有门面。
# protocol 在 HUD 前；hud-render 复用 hud 的同一 TYPES；ui-panel 复用 ui kit；ui-stage 最后。
#
# 侧边栏一族的依赖方向（都必须早于 ui-dock）：
#   · ui-nav  —— dock 的抽屉面与 ui-bubble 的气泡面都调 SBK.ui.nav 建可选导航栏
#   · ui-icon —— 页签图标取 SBK.ui.icon，晚到只会得到一个字符兜底
#   · ui-fan  —— 扇形第二层的坐标与样式取 SBK.ui.fan，晚到退化成等距竖列
# ui-dock 又必须晚于 ui-panel：chrome() 读 SBK.ui.dock 决定入口形态，晚到会静默回落
# 成旧的功能栏按钮排（正是「设置按钮镶嵌在页面里」那个观感问题）。
# 三个扩展组件（inject/codex/map）只依赖 core + ui kit(+nav/icon)，互不依赖，可单独裁剪。
CORE_ASSETS = ("core.js", "core-store.js", "core-boot.js", "theme.js", "theme-panel.js")
UI_ASSETS = ("protocol.js", "hud.js", "hud-render.js", "hud-rich.js", "ui.js", "ui-panel.js",
             "ui-nav.js", "ui-icon.js", "ui-fan.js", "ui-dock.js", "ui-bubble.js",
             "ui-feedback.js", "ui-choices.js",
             "ui-inject.js", "ui-codex.js", "ui-map.js",
             "ui-splash.js", "ui-wizard-fields.js", "ui-wizard.js", "ui-roster.js", "ui-mods.js", "ui-gallery.js", "ui-ledger.js",
             "ui-phone-kit.js", "ui-phone.js", "ui-phone-chat.js", "ui-phone-music.js", "ui-phone-shop.js", "ui-phone-news.js", "ui-phone-gallery.js",
             "ui-stage.js")
ASSET_ORDER = CORE_ASSETS + UI_ASSETS

# "auto" 装配的最低集合：只覆盖内置 modes 与声明式 components 实际会走到的模块。
AUTO_BASE_ASSETS = ("core.js", "core-store.js", "core-boot.js", "theme.js")
AUTO_STATUS_ASSETS = ("protocol.js", "hud.js", "hud-render.js", "hud-rich.js")
AUTO_PINNED_ASSETS = ("protocol.js",)
AUTO_CHROME_ASSETS = ("theme-panel.js", "ui-dock.js")
AUTO_CHOICES_ASSETS = ("ui-choices.js", "ui-feedback.js")

# ---------------------------------------------------------------- 依赖闭包
# 每个模块「少了就跑不起来 / 只剩空壳」的直接依赖。这张表是手工维护的显式契约，依据是各
# 模块【文件顶层的守卫代码】（缺依赖就 console.warn + return，或主出口取不到门面），
# 构建期不执行任何模块，所以只能靠表 + 注释维持准确。
#
# assets 白名单写多少都行：resolve_assets 沿这张表反复展开到不动点，把补齐的模块记进
# 「bundled N/36, auto: …」。新增/删除模块时必须同步本表，否则 check_asset_table() 直接
# 抛错，构建起不来。
#
# 收录口径（重要，别把表撑成全量）：
#   · 只收「缺了模块就失去存在意义」的依赖：顶层守卫 + 主出口必需的门面；
#   · 不收「有明示降级」的可选增强：缺了会 warn / 退回可用形态的（如 ui-dock 缺 ui-bubble
#     退回抽屉面、theme.js 缺 core-store 只是不落存档），这类让作者按需显式列出；
#   · 不收「反向晚到」依赖：ui-panel 只在 form=dock 时看 SBK.ui.dock，而 dock 必须晚于
#     panel 装载，把它写进 panel 的依赖只会让闭包自我膨胀（panel→dock→panel）。
ASSET_DEPS = {
    # core.js 是唯一的根：建 SBK 命名空间（含 SBK.ui={}）与 claim/state/dom/schedule 门面。
    "core.js": (),
    # core-store.js —— 顶层 _coreKit(core.js) 守卫，缺 core 直接 return。
    "core-store.js": ("core.js",),
    # core-boot.js —— claim/state/dom/schedule 全取自 core.js；SBK.boot 本体。
    "core-boot.js": ("core.js",),
    # theme.js —— claim 顶层守卫；core-store 走 try/catch 降级（不落存档但仍能换主题），不收。
    "theme.js": ("core.js",),
    # theme-panel.js —— 顶层守卫 SBK.theme.prefs + SBK._themeKit（theme.js 导出，缺则
    # console.warn + return）；panel() 要 SBK.ui.panel，缺了只 warn 并返回 null，
    # 而设置抽屉正是该模块的主出口，故收 ui-panel。
    "theme-panel.js": ("core.js", "theme.js", "ui-panel.js"),
    # protocol.js —— 覆写 core.js 的 SBK.parse 占位实现，是 hud / hud-render 的解析源。
    "protocol.js": ("core.js",),
    # hud.js —— 字段解析全走 SBK.parse.value/struct；缺 protocol 只剩 core 的占位实现
    # （warn + null），状态面板会渲染成空壳，属「失去存在意义」而非可选增强。
    "hud.js": ("core.js", "protocol.js"),
    # hud-render.js —— 顶层守卫 SBK._hudKit（hud.js 导出）。
    "hud-render.js": ("core.js", "hud.js"),
    # hud-rich.js —— 3.0 富状态控件（hero/gauge/quote/choices/checklist/grid）。
    "hud-rich.js": ("core.js", "hud.js", "hud-render.js"),
    # ui.js —— 只依赖 core，负责建 SBK._uiKit（后面所有 ui-* 的门面）。
    "ui.js": ("core.js",),
    # ui-panel.js —— 顶层守卫 SBK._uiKit。
    "ui-panel.js": ("core.js", "ui.js"),
    # ui-nav.js —— 顶层守卫 SBK._uiKit。
    "ui-nav.js": ("core.js", "ui.js"),
    # ui-icon.js —— 自带 CSS 与 SVG 字形表，不取 _uiKit；只要 core 的 SBK.dom.h。
    "ui-icon.js": ("core.js",),
    # ui-fan.js —— 顶层守卫 SBK._uiKit。
    "ui-fan.js": ("core.js", "ui.js"),
    # ui-bubble.js —— 顶层守卫 SBK._uiKit。
    "ui-bubble.js": ("core.js", "ui.js"),
    # ui-feedback.js —— 轻提示 toast 与底部操作表 sheet，依赖 core + ui。
    "ui-feedback.js": ("core.js", "ui.js"),
    # ui-choices.js —— 气泡内选项栏，依赖 core + ui（ui-feedback 为可选增强）。
    "ui-choices.js": ("core.js", "ui.js"),
    # ui-inject.js —— 顶层守卫 SBK._uiKit。
    "ui-inject.js": ("core.js", "ui.js"),
    # ui-codex.js —— _uiKit + ui-nav（layout=nav 时取 SBK.ui.nav；缺了 warn 并退平铺网格）。
    "ui-codex.js": ("core.js", "ui.js", "ui-nav.js"),
    # ui-map.js —— _uiKit；实测全文不引用 SBK.ui.nav（旧文档说法已更正），不收 nav。
    "ui-map.js": ("core.js", "ui.js"),
    # 3.0 扩展组件：独立开屏 / 向导（含字段引擎）/ NPC 花名册 / 世界 Mod 控台 / CG 画廊 / 多页签账本。
    "ui-splash.js": ("core.js", "ui.js"),
    "ui-wizard-fields.js": ("core.js", "ui.js"),
    "ui-wizard.js": ("core.js", "ui.js", "ui-feedback.js", "ui-wizard-fields.js"),
    "ui-roster.js": ("core.js", "ui.js", "ui-feedback.js"),
    "ui-mods.js": ("core.js", "ui.js", "ui-feedback.js"),
    "ui-gallery.js": ("core.js", "ui.js"),
    "ui-ledger.js": ("core.js", "ui.js", "ui-feedback.js"),
    # 3.0 手机外壳与按需子应用：kit/phone 互不强绑 dock/sub-app；子应用按 components.phone.apps 逐个裁剪。
    "ui-phone-kit.js": ("core.js", "ui.js"),
    "ui-phone.js": ("core.js", "ui.js", "ui-phone-kit.js"),
    "ui-phone-chat.js": ("core.js", "ui.js", "ui-phone.js"),
    "ui-phone-music.js": ("core.js", "ui.js", "ui-phone.js"),
    "ui-phone-shop.js": ("core.js", "ui.js", "ui-phone.js"),
    "ui-phone-news.js": ("core.js", "ui.js", "ui-phone.js"),
    "ui-phone-gallery.js": ("core.js", "ui.js", "ui-phone.js"),
    # ui-stage.js —— 顶层守卫 SBK._uiKit。
    "ui-stage.js": ("core.js", "ui.js"),
    # ui-dock.js —— 顶层守卫 SBK._uiKit；抽屉面要 SBK.ui.panel（缺 → surface 为 null，
    # dock 不成立）、页签要 ui-nav（缺 → 只铺第一个 pane）、图标要 ui-icon（缺 → 字符
    # 兜底）、第二层要 ui-fan（缺 → 等距竖列）。这四项是 dock 的可见形态本身，收。
    # ui-bubble 不收：surface=bubble 时有 warn + 退回抽屉的明示降级，且只有作者显式配置才用。
    "ui-dock.js": ("core.js", "ui.js", "ui-panel.js", "ui-nav.js", "ui-icon.js", "ui-fan.js"),
}
# 启用运行时时，sbk-boot 规则只做一件事——调 SBK.boot(...)。
# 所以任何显式白名单都会自动并入 core-boot.js（记进 auto），否则 boot 会 console.warn 后空转。
BOOT_ASSET = "core-boot.js"


def check_asset_table():
    """表自检：键覆盖全部模块、依赖都是已知模块、不自引用。表写坏就别想构建。"""
    unknown = sorted(set(ASSET_DEPS) - set(ASSET_ORDER))
    missing = [n for n in ASSET_ORDER if n not in ASSET_DEPS]
    bad = sorted({(n, d) for n, deps in ASSET_DEPS.items()
                  for d in deps if d == n or d not in ASSET_ORDER})
    if unknown or missing or bad:
        raise RuntimeError("ASSET_DEPS 自检失败：未登记模块 %s；未覆盖模块 %s；非法依赖 %s"
                           % (unknown or "无", missing or "无", bad or "无"))
    if BOOT_ASSET not in ASSET_DEPS:
        raise RuntimeError("ASSET_DEPS 缺少 BOOT_ASSET=%r" % BOOT_ASSET)


check_asset_table()


class Diag:
    """诊断收集器。error 阻止写出；warn 只提示。"""

    def __init__(self):
        self.errors = []
        self.hard_errors = []
        self.warns = []
        self.notes = []
        # 运行时装配清单（build() 里填）——main() 据此写 --runtime-out，
        # 工具层的 inspect 再读它。默认全量时也有值。
        self.runtime = None

    def err(self, where, msg):
        self.errors.append("%s: %s" % (where, msg))

    def block(self, where, msg):
        """明确的交付硬门禁，调试用 --force 也不能绕过。"""
        self.err(where, msg)
        self.hard_errors.append(self.errors[-1])

    def warn(self, where, msg):
        self.warns.append("%s: %s" % (where, msg))

    def note(self, msg):
        self.notes.append(msg)

    @property
    def ok(self):
        return not self.errors


class BuildError(Exception):
    """配置/IO 级致命错误，直接退出码 2。"""


def utf16_len(text):
    """平台 JavaScript String.length：非 BMP 字符计两个 UTF-16 单位。"""
    return len(text.encode("utf-16-le", errors="surrogatepass")) // 2


# 项目输入 containment。构建器自身随插件分发；assetDir 允许指向随插件的
# lib/vendor/sbk（内置运行时的只读来源），其余项目输入必须留在项目 src 内。
PLUGIN_SBK_DIR = Path(__file__).resolve().parent / "sbk"


def _resolved(path):
    try:
        return Path(path).resolve(strict=False)
    except (OSError, RuntimeError):
        return None


def _within(root, target):
    try:
        Path(target).relative_to(Path(root))
        return True
    except (ValueError, TypeError):
        return False


def _project_label(base, candidate):
    """项目相对形式；不把绝对路径带进诊断。"""
    try:
        rel = os.path.relpath(os.path.abspath(str(candidate)), os.path.abspath(str(base)))
    except (ValueError, OSError):
        rel = Path(str(candidate)).name
    return rel.replace("\\", "/")


def _safe_project_input(raw, base_dir, diag, where, label, roots=None, require_file=True):
    """Resolve a config-supplied path and prove it stays inside the project src.

    Symlinks are resolved before the check, so a link inside the project cannot
    read an external JSON/JS file. The plugin's own vendored runtime is the one
    explicit exception for assetDir; callers pass it in roots.
    """
    base = Path(base_dir).resolve()
    raw_path = Path(str(raw))
    candidate = raw_path if raw_path.is_absolute() else base / raw_path
    resolved = _resolved(candidate)
    allowed = [base]
    for root in roots or []:
        if root is not None:
            allowed.append(Path(root).resolve())
    if resolved is None or not any(_within(root, resolved) for root in allowed):
        diag.err(where, "%s 越界：%s 必须位于项目 src 内。"
                 % (label, _project_label(base, candidate)))
        return None
    if require_file and not candidate.is_file():
        diag.err(where, "%s 文件不存在：%s。"
                 % (label, _project_label(base, candidate)))
        return None
    return candidate


# ---------------------------------------------------------------- 剥注释
# 生成时剥注释，仓库保留带注释源码。
# 最终 18000 门禁独立于平台宽路径，确保生成规则可在编辑器中维护。

_REGEX_OK_AFTER = re.compile(r"[(,=:\[!&|?{};+\-*%~^<>]$")
_REGEX_OK_KEYWORD = re.compile(r"\b(return|typeof|case|in|of|new|delete|void|instanceof|do|else|yield|await)$")


def _regex_allowed(prev):
    """判断 `/` 处于正则字面量位置而非除号位置。"""
    s = prev.rstrip()
    if not s:
        return True
    if _REGEX_OK_AFTER.search(s):
        return True
    return bool(_REGEX_OK_KEYWORD.search(s))


def strip_js_comments(src):
    """剥 JS 注释，保留行号（块注释内换行原样保留）。

    状态机必须认得**模板字符串与正则字面量**，否则会把 `http://` 或 `/\\/*/` 里的内容误删。
    """
    out = []
    i, n = 0, len(src)
    # 模板字符串里的 ${...} 允许嵌套，用栈记录 brace 深度
    tpl_stack = []
    while i < n:
        c = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if c == "/" and nxt == "/":
            j = src.find("\n", i)
            i = n if j < 0 else j          # 保留换行本身
            continue
        if c == "/" and nxt == "*":
            j = src.find("*/", i + 2)
            body = src[i:n] if j < 0 else src[i:j + 2]
            out.append("\n" * body.count("\n"))   # 保住行号
            i = n if j < 0 else j + 2
            continue
        if c in "'\"":
            j = i + 1
            while j < n:
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == c:
                    j += 1
                    break
                j += 1
            out.append(src[i:j])
            i = j
            continue
        if c == "`":
            j = i + 1
            while j < n:
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == "`":
                    j += 1
                    break
                if src[j] == "$" and j + 1 < n and src[j + 1] == "{":
                    # 进入插值：交回主循环处理（可能含注释/嵌套模板）
                    tpl_stack.append(1)
                    j += 2
                    break
                j += 1
            out.append(src[i:j])
            i = j
            continue
        if c == "/" and _regex_allowed("".join(out)):
            j, in_cls, closed = i + 1, False, False
            while j < n:
                ch = src[j]
                if ch == "\\":
                    j += 2
                    continue
                if ch == "\n":
                    break                      # 正则不能跨行 → 判定失败，按除号处理
                if ch == "[":
                    in_cls = True
                elif ch == "]":
                    in_cls = False
                elif ch == "/" and not in_cls:
                    j += 1
                    closed = True
                    break
                j += 1
            if closed:
                while j < n and src[j] in "gimsuyd":
                    j += 1
                out.append(src[i:j])
                i = j
                continue
        out.append(c)
        i += 1
    text = "".join(out)
    # 行尾空白 + 连续空行压掉（纯代码区，模板字符串已原样保留在 out 里，
    # 这里只削行尾空格与全空行，不动行内内容 → 不会破坏模板字符串的可见字符）
    lines = [ln.rstrip() for ln in text.split("\n")]
    return "\n".join([ln for ln in lines if ln.strip()])


def strip_css_comments(src):
    """剥 CSS 注释并压掉空行。CSS 只有 /*…*/ 一种注释，但要避开字符串与 url()。"""
    out = []
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if c == "/" and i + 1 < n and src[i + 1] == "*":
            j = src.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c in "'\"":
            j = i + 1
            while j < n:
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == c:
                    j += 1
                    break
                j += 1
            out.append(src[i:j])
            i = j
            continue
        out.append(c)
        i += 1
    lines = [ln.rstrip() for ln in "".join(out).split("\n")]
    return "\n".join([ln for ln in lines if ln.strip()])


def node_check(js, diag, where):
    """剥完注释必须仍语法有效 → 有 node 就跑一次 `node --check`（经典脚本模式）。"""
    exe = shutil.which("node")
    if not exe:
        diag.note("未找到 node，跳过 %s 的语法校验（建议装 node 后复跑）" % where)
        return None
    # 通过 stdin 校验，避免临时目录的 package.json、权限或模块类型影响结果。
    try:
        r = subprocess.run([exe, "--check", "--input-type=commonjs"],
                           input=js, capture_output=True, encoding="utf-8",
                           errors="replace", timeout=60)
        if r.returncode != 0:
            out = (r.stderr or r.stdout or "").strip()
            # node --check 把版本号打在最后一行，取 tail[-1] 只会拿到 "Node.js vXX"。
            # 真正有用的是 SyntaxError 那行 + 它上面的位置行。
            lines = [ln for ln in out.splitlines() if ln.strip()]
            pick = [ln.strip() for ln in lines if "Error" in ln]
            detail = pick[0] if pick else (lines[0] if lines else "unknown")
            reason = "剥注释后语法无效" if "SyntaxError" in out else "语法检查执行失败"
            diag.err(where, "%s（node --check）：%s" % (reason, detail))
            return False
        return True
    except (OSError, subprocess.SubprocessError) as exc:
        diag.note("node --check 执行失败（%s），跳过 %s 语法校验" % (exc, where))
        return None


# ---------------------------------------------------------------- 单项校验器

def check_module_syntax(text, diag, where):
    """内联脚本经 (0,eval) 按经典脚本执行，type=module 被接受但仍按经典跑
    → 顶层 import/export 必报错。"""
    if re.search(r"^\s*import\s+[\w{*'\"]", text, re.M) or re.search(r"^\s*import\s*\(", text, re.M):
        diag.err(where, "含 import 语句——内联脚本按经典脚本执行（§3），import 必报错。改用 IIFE。")
    if re.search(r"^\s*export\s+(default|const|let|var|function|class|\{)", text, re.M):
        diag.err(where, "含 export 语句——经典脚本不支持（§3）。")


def check_csp(text, diag, where):
    """CSP 边界。注意：图片外链 https 是允许的（img-src https:），不要误报。"""
    # 外部样式表 / 外部字体：style-src 无 https:、font-src 交集后仅 'self' → 封死
    if re.search(r"@import\s+(url\()?['\"]?https?:", text, re.I):
        diag.err(where, "含 @import 外部样式表——CSP style-src 无 https:（§2），封死。")
    for m in re.finditer(r"<link\b[^>]*>", text, re.I):
        tag = m.group(0)
        if re.search(r"rel\s*=\s*['\"]?stylesheet", tag, re.I):
            diag.err(where, "含 <link rel=stylesheet>——外部样式表被 CSP 封死（§2）。样式必须内联。")
    # 外部字体：@font-face 里的远程 url()
    for m in re.finditer(r"@font-face[^{]*\{[^}]*\}", text, re.I | re.S):
        if re.search(r"url\(\s*['\"]?https?:", m.group(0), re.I):
            diag.err(where, "@font-face 指向外部字体——font-src 交集后仅 'self'（§2），封死。用系统字体栈。")
    # 外部请求：connect-src 'self'
    if re.search(r"\bfetch\s*\(\s*['\"`]https?:", text, re.I) or \
       re.search(r"\.open\s*\(\s*['\"][A-Z]+['\"]\s*,\s*['\"`]https?:", text, re.I):
        diag.warn(where, "含指向外部的 fetch/XHR——connect-src 'self'（§2）会拦截，请求必失败。")
    elif re.search(r"\b(fetch|XMLHttpRequest)\b", text) and not re.search(r"//.*fetch", text):
        diag.warn(where, "出现 fetch/XMLHttpRequest——若目标是外部域名会被 connect-src 'self' 拦（§2）。")
    # 作者开 iframe/form/object
    for tag in CSP_BANNED_TAGS:
        if re.search(r"<%s\b" % tag, text, re.I):
            diag.err(where, "含 <%s>——meta frame-src/form-action/object-src 'none' 封死（§2）。" % tag)


def check_sanitize(text, diag, where):
    """DOMPurify 关键行为。"""
    # 自写 data-* 全删（实测 data-mine → null）。平台自己的 data-chat/data-slot 由 Vue 创建，
    # 从未进净化器 → 作为【选择器】读它们是合法的，只有【自己写属性】才被删。
    for m in re.finditer(r"<[a-zA-Z][^>]*?\s(data-[\w-]+)\s*=", text):
        diag.err(where, "HTML 里自写 %s——作者 data-* 全被净化删除（§5.5 实测 data-mine=null），改用 class/id。" % m.group(1))
    for m in re.finditer(r"setAttribute\s*\(\s*['\"](data-[\w-]+)['\"]", text):
        diag.err(where, "setAttribute('%s')——作者 data-* 全被删（§5.5），改用 class/id。" % m.group(1))
    # aria-* 与 role：ALLOW_ARIA_ATTR:!1 → 被删（平台限制，非基座缺陷）
    hits = set(re.findall(r"<[a-zA-Z][^>]*?\s(aria-[\w-]+)\s*=", text))
    if re.search(r"<[a-zA-Z][^>]*?\srole\s*=", text):
        hits.add("role")
    hits |= set(re.findall(r"setAttribute\s*\(\s*['\"](aria-[\w-]+)['\"]", text))
    if hits:
        diag.warn(where, "含 %s——ALLOW_ARIA_ATTR:!1，aria-*/role 被删（§5.5）。无障碍在此平台受限。"
                  % "/".join(sorted(hits)))
    # SAFE_FOR_XML：属性值命中即整条属性被删，且早于 forceKeepAttr
    for m in re.finditer(r"""\s[\w:-]+\s*=\s*(?:"([^"]*)"|'([^']*)')""", text):
        val = m.group(1) if m.group(1) is not None else m.group(2)
        hit = SAFE_FOR_XML_RE.search(val or "")
        if hit:
            diag.err(where, "属性值含危险序列 %r——SAFE_FOR_XML 默认开，【整条属性被删】（§5.5）。"
                     "比较运算符两侧留空格，如 a[0] > 1（实测该写法完整保留）。" % hit.group(0))
    # SVG 内 on*：实测 <circle onclick> STRIPPED；HTML 元素上任意 on* 均保留 → 不要误报
    for m in re.finditer(r"<svg\b.*?</svg\s*>", text, re.I | re.S):
        for t in re.finditer(r"<([a-zA-Z][\w-]*)\b([^>]*)>", m.group(0)):
            name, attrs = t.group(1).lower(), t.group(2)
            if name == "svg":
                continue
            on = re.search(r"\s(on[a-z]+)\s*=", attrs, re.I)
            if on:
                diag.err(where, "<%s %s> 在 SVG 内——SVG 元素上 on* 被删（§5.5 实测 circle onclick STRIPPED），"
                         "交互必须挂 HTML 壳。" % (name, on.group(1)))
    # 反引号里的 HTML 会原样成文本（§5.4 代码围栏/行内代码先抽占位符再还原）
    for m in re.finditer(r"`([^`\n]{0,400}?)`", text):
        if re.search(r"<[a-zA-Z][^>]*>", m.group(1)):
            diag.warn(where, "replaceString 里有反引号包裹的 HTML——代码围栏与行内代码受保护，"
                      "反引号内 HTML 会原样成文本而非渲染（§5.4 / 硬约束 16）。")
            break


def check_tags(text, diag, where, allow_non_whitelist=False):
    """worker 白名单 ∩ DOMPurify 才是真相。非白名单标签被正则剥壳，文字保留。"""
    if allow_non_whitelist:
        return
    # <style>/<script> 装卡时被抽走，不参与标签检查
    body = re.sub(r"<(style|script)\b.*?</\1\s*>", "", text, flags=re.I | re.S)
    bad = set()
    for m in re.finditer(r"</?([a-zA-Z][\w-]*)\b", body):
        name = m.group(1).lower()
        if name not in WORKER_TAGS:
            bad.add(name)
        elif name in DOMPURIFY_MISSING:
            bad.add(name)
    for name in sorted(bad):
        if name in DOMPURIFY_MISSING:
            diag.warn(where, "<%s> 在 worker 白名单但 DOMPurify 默认白名单不含它——取交集后仍被剥壳（§5.4）。" % name)
        else:
            diag.warn(where, "<%s> 不在 worker 标签白名单——会被正则剥壳，文字保留（§5.4）。" % name)


def classify_pattern(find_regex):
    """复刻worker 的 p()：trim → 剥首尾反引号 → /…/flags 否则字面量。

    返回 (kind, body, flags)，kind ∈ {'empty','slash','literal','bad-regex'}。
    """
    t = (find_regex or "").strip()
    t = re.sub(r"^`|`$", "", t)
    if not t:
        return ("empty", "", "")
    m = re.match(r"^/([\s\S]+)/([gimsuy]*)$", t)
    if not m:
        return ("literal", t, "g")
    body, flags = m.group(1), m.group(2) or ""
    if "g" not in flags:
        flags += "g"          # worker 缺 g 自动补
    return ("slash", body, flags)


def _js_re_to_py(body, flags):
    """把 JS 正则体粗略转成 Python 可编译形态，仅用于"能否匹配空串"的探测。"""
    py = body.replace(r"\d", "[0-9]").replace(r"\w", "[0-9A-Za-z_]")
    py = re.sub(r"\(\?<([A-Za-z_]\w*)>", r"(?P<\1>", py)   # 命名组语法差异
    f = 0
    if "i" in flags:
        f |= re.I
    if "s" in flags:
        f |= re.S
    if "m" in flags:
        f |= re.M
    return re.compile(py, f)


# 空的否定环视：`(?!)` / `(?<!)` 恒失败，即【永不匹配】而非匹配空串。
_NEVER_MATCH_RE = re.compile(r"\(\?<?!\)")


def zero_width_hazard(find_regex):
    """返回 (code, detail) 或 None。code ∈ {'empty-match','degenerate','unknown'}。

    两类隐患要分开说，因为成因不同：
    - empty-match：匹配式**能匹配空串** → replace() 在每个位置都插一次 → 输出爆量 →
      `i.length>a` 成立 → 整条规则回滚并打 `empty-match` 标签（§5.2 逐字逻辑）。
    - degenerate：`/(?!)/` 这类**恒失败**的零宽写法。与硬约束明令禁止拿它当
      「永不匹配」。⚠ 按 worker 源码它其实一次都不匹配、不会触发回滚，
      但仍统一按 ERROR 拦：约定是用「正文里不会出现的字面标记」，
      可读性与可校验性都更好，且不必赌宿主侧那一层额外处理的行为。
    """
    if _NEVER_MATCH_RE.search(find_regex or ""):
        return ("degenerate", "含恒失败的空否定环视 (?!)")
    r = matches_empty(find_regex)
    if r is True:
        return ("empty-match", "能匹配空串")
    if r is None:
        return ("unknown", "无法静态判定")
    return None


def matches_empty(find_regex):
    """匹配式能匹配空串 → 每个位置都插一次 → empty-match 告警 → 整条规则回滚。

    返回 True/False/None（None = 无法判定）。
    """
    kind, body, flags = classify_pattern(find_regex)
    if kind == "empty":
        return True
    if kind == "literal":
        return False          # 非空字面量被转义后必然有长度
    try:
        rx = _js_re_to_py(body, flags)
    except re.error:
        return None
    try:
        m = rx.search("")
        if m is not None:
            return True
        # 空串搜不到也可能在非空文本上产生零宽匹配（如 /a*/ 在 "b" 上）
        for probe in ("x", "\n", " ", "0", "<div>x</div>"):
            m2 = rx.search(probe)
            if m2 is not None and m2.start() == m2.end():
                return True
    except re.error:
        return None
    return False


def estimate_budget(rule, input_len, expected_matches, diag, where):
    """输出预算估算。

    budget = max(262144, 输入文本长度 × 4)；按条规则**累计所有匹配**的输出。
    超限 → 整条规则回滚（页面上完全不生效，只留告警）。三种形态：
      replacement-alone  替换文本本身 > budget
      volume             次数 × 长度 > budget
      empty-match        匹配式能匹配空串
    """
    rs = rule["replaceString"]
    budget = max(BUDGET_FLOOR, input_len * 4)
    rlen = utf16_len(rs)

    hazard = zero_width_hazard(rule["findRegex"])
    if hazard and hazard[0] == "empty-match":
        diag.err(where, "匹配式能匹配空串——触发 worker 的 empty-match 判定，【整条规则被撤销】（§5.2）。"
                 "改用正文里不会出现的字面标记，包在 slash 里。")
    elif hazard and hazard[0] == "degenerate":
        diag.err(where, "匹配式用了 /(?!)/ 这类零宽写法当「永不匹配」——明令禁止。"
                 "纯 CSS/JS 规则的 <style>/<script> 在装卡时就被抽走，与是否匹配解耦（§5.6），"
                 "所以只要用正文里不会出现的【字面标记】（包在 slash 里）即可。")
    elif hazard and hazard[0] == "unknown":
        diag.warn(where, "匹配式无法静态判定是否匹配空串，请人工确认不会零宽匹配（§5.2）。")

    if rlen > budget:
        diag.err(where, "replaceString %d 字符 > 预算 %d——replacement-alone，【整条规则回滚】（§5.2）。"
                 % (rlen, budget))
    total = rlen * max(1, expected_matches)
    if total > budget:
        diag.err(where, "预计输出 %d 字符（%d × %d 次）> 预算 %d——volume，【整条规则回滚】（§5.2）。"
                 % (total, rlen, expected_matches, budget))
    elif total > budget * 0.5:
        diag.warn(where, "预计输出 %d 字符已过预算 %d 的一半——匹配次数再多就会 volume 回滚（§5.2）。"
                  % (total, budget))
    return {"budget": budget, "replaceLen": rlen, "estOutput": total,
            "expectedMatches": max(1, expected_matches)}


def check_lengths(rule, diag, where):
    """UI 显示值保守告警；源码观察值外保守报错。"""
    pairs = (("scriptName", "name"), ("findRegex", "regex"), ("replaceString", "content"))
    for field, key in pairs:
        v = rule[field]
        n = utf16_len(v)
        if n > HARD[key]:
            if key == "content":
                diag.err(where, "%s %d 字符 > 已确认导入上限 %d——请拆条（§6）。"
                         % (field, n, HARD[key]))
            else:
                diag.err(where, "%s %d 字符 > 源码归一观察值 %d——录入路径失败语义待验证，"
                         "为防裁切或拒存保守判 ERROR（§6）。" % (field, n, HARD[key]))
        elif n > UI_SOFT[key]:
            if key == "content":
                diag.warn(where, "%s %d 字符 > 创卡页编辑器上限 %d（导入已确认可到 %d）——"
                          "编辑器保存会静默拒绝整次修改，不是截断；建议拆条（§6）。"
                          % (field, n, UI_SOFT[key], HARD[key]))
            else:
                diag.warn(where, "%s %d 字符 > UI 显示值 %d；源码归一观察值为 %d。"
                          "双路径与超限语义待验证，交付仍建议按 UI 值控制（§6）。"
                          % (field, n, UI_SOFT[key], HARD[key]))


def check_slash_form(rule, diag, where):
    """findRegex 形态检查：裸字面量实机生效，故只 WARN
    建议统一写 /…/ slash 形态；空值仍判 ERROR（worker p() 返回 'empty' 会跳过规则）。

    worker 源码 p() 有 literal 分支（`if(!n)return new RegExp(m(t),'g')`），宿主包只把
    pattern 原样转发、不做形态分类 → 裸字面量在真机上会被匹配替换。写斜杠无害、更统一。
    """
    kind, body, flags = classify_pattern(rule["findRegex"])
    if kind == "empty":
        diag.err(where, "findRegex 为空——worker p() 返回 'empty'，规则被跳过（§5.1）。")
        return
    if kind == "literal":
        diag.warn(where, "findRegex %r 是裸字面量——实机生效，但建议统一写成 /…/ slash 形态"
                  "（与 /mmd 一致、也符合官方校验文案；写斜杠无害）。"
                  % rule["findRegex"])
        return
    try:
        _js_re_to_py(body, flags)
    except re.error as exc:
        diag.warn(where, "findRegex 体 %r 在 Python 侧无法编译（%s）；JS 语法可能仍有效，请人工确认。"
                  % (body, exc))


def dumps_sbk(doc, indent=2):
    """序列化产出。§6.10 官方要求：JSON 里 </script> 写成 <\\/script>，避免宿主页提前截断。

    这是【JSON 层的转义】——`\\/` 是 JSON 规范里 `/` 的合法转义，解析回来仍是 `</script>`，
    所以脚本抽取不受影响。若把反斜杠写进字符串【值】里反而会破坏 <script> 闭合，
    因为 HTML 不认 `<\\/script>` 为结束标签。故只在文本序列化后替换，不动 doc 本身。
    """
    text = json.dumps(doc, ensure_ascii=False, indent=indent)
    return re.sub(r"</(script)\b", r"<\\/\1", text, flags=re.I)


def check_script_close(text, diag, where):
    """自检：序列化后不应再有未转义的 </script（§6.10）。"""
    if re.search(r"(?<!\\)</script\b", text, re.I):
        diag.err(where, "序列化文本仍含未转义的 </script>——必须写成 <\\/script>，否则宿主页提前截断（§6.10）。")


# ---------------------------------------------------------------- 资源装配

def load_assets(asset_dir, names, diag, strip, required=False, project_root=None):
    """存在则合并，缺失则跳过并告警（WP-2/WP-3 可能还没交付）。

    `names` 的顺序就是装载顺序。每项必须是完整经典脚本模块；本函数只读取、剥注释和
    记录缺失项，不排序、不切文件。跨模块依赖由 ASSET_DEPS 的闭包保证。

    required=True（作者显式写了 assets）时缺失升级为 ERROR：白名单是作者的契约，
    静默跳过会产出一张「规则还在、模块没了」的卡。每个名字都必须留在 assetDir 内；
    `../`、绝对路径与越界 symlink 一律报错，绝不读取项目外的文件。
    """
    parts, loaded, missing = [], [], []
    base = Path(asset_dir).resolve()
    label_base = Path(project_root).resolve() if project_root is not None else base
    for name in names:
        raw_name = str(name)
        p = Path(raw_name) if Path(raw_name).is_absolute() else base / raw_name
        resolved = _resolved(p)
        if resolved is None or not _within(base, resolved):
            diag.err("assets", "assets 项越界：%s 必须位于资源目录内。"
                     % _project_label(label_base, p))
            continue
        p = resolved
        if not p.is_file():
            missing.append(name)
            continue
        raw = p.read_text(encoding="utf-8")
        body = strip_js_comments(raw) if (strip and name.endswith(".js")) else \
               (strip_css_comments(raw) if (strip and name.endswith(".css")) else raw)
        parts.append(body)
        loaded.append({"name": name, "raw": utf16_len(raw), "out": utf16_len(body), "text": body})
    for name in missing:
        if required:
            diag.err("assets", "assets 指定的模块 %s 不存在：%s"
                     "——显式白名单不静默跳过；补回文件，或从 assets 里删掉它。"
                     % (name, _project_label(label_base, base / str(name))))
        else:
            diag.warn("assets", "%s 缺失——跳过（WP-2/WP-3 交付后重跑生成器即可合并）。" % name)
    return "\n".join(parts), loaded, missing


def auto_asset_plan(cfg):
    """按已归一化的 modes 与声明式 components 推导本次实际启用的内置模块。

    只推导入口模块；依赖闭包由 resolve_assets 统一补齐。返回按 ASSET_ORDER
    排好序的模块名，因此调用方拿到的 requested 是稳定顺序。
    """
    modes = cfg.get("modes") if isinstance(cfg.get("modes"), dict) else {}
    names = list(AUTO_BASE_ASSETS)
    status = bool(modes.get("status")) and cfg.get("statusRenderer") != "custom"
    if status:
        names.extend(AUTO_STATUS_ASSETS)
    elif modes.get("pinned"):
        names.extend(AUTO_PINNED_ASSETS)
    if modes.get("chrome"):
        names.extend(AUTO_CHROME_ASSETS)
    if modes.get("choices"):
        names.extend(AUTO_CHOICES_ASSETS)
    comps = cfg.get("components") if isinstance(cfg.get("components"), dict) else {}
    if comps.get("splash"):
        names.append("ui-splash.js")
        if isinstance(comps["splash"], dict) and comps["splash"].get("tab"):
            names.append("ui-dock.js")
    if comps.get("codex"):
        names.extend(("ui-codex.js", "ui-dock.js"))
    if comps.get("map"):
        names.extend(("ui-map.js", "ui-dock.js"))
    if comps.get("inject"):
        names.extend(("ui-inject.js", "ui-dock.js"))
    if comps.get("wizard"):
        names.extend(("ui-wizard.js", "ui-dock.js"))
        if isinstance(comps["wizard"], dict) and comps["wizard"].get("splash"):
            names.append("ui-splash.js")
    if comps.get("roster"):
        names.extend(("ui-roster.js", "ui-dock.js"))
    if comps.get("mods"):
        names.extend(("ui-mods.js", "ui-dock.js"))
    if comps.get("gallery"):
        names.extend(("ui-gallery.js", "ui-dock.js"))
    if comps.get("ledger"):
        names.extend(("ui-ledger.js", "ui-dock.js"))
    if comps.get("phone"):
        names.append("ui-phone.js")
        ph_cfg = comps["phone"] if isinstance(comps["phone"], dict) else {}
        if ph_cfg.get("tab") is not False:
            names.append("ui-dock.js")
        ph_apps = ph_cfg.get("apps") if isinstance(ph_cfg.get("apps"), dict) else {}
        if ph_apps.get("chat") not in (None, False):
            names.append("ui-phone-chat.js")
        if ph_apps.get("music") not in (None, False):
            names.append("ui-phone-music.js")
        if ph_apps.get("shop") not in (None, False) or ph_apps.get("wallet") not in (None, False):
            names.append("ui-phone-shop.js")
        if ph_apps.get("news") not in (None, False):
            names.append("ui-phone-news.js")
        if ph_apps.get("gallery") not in (None, False):
            names.append("ui-phone-gallery.js")
    if comps.get("feedback"):
        names.append("ui-feedback.js")
    if comps.get("stage"):
        names.append("ui-stage.js")
    if comps.get("bubble"):
        names.append("ui-bubble.js")
    wanted = set(names)
    return [n for n in ASSET_ORDER if n in wanted]


def resolve_assets(cfg, diag):
    """把可选的 assets 配置展开成「本次真正打包的模块清单」。

    · assets 为 false → 不装载运行时。
    · 省略 assets（None）→ 全量 ASSET_ORDER，explicit=False（全量打包 36 个内置模块）。
    · assets 是 "auto" → 按 modes 推导内置模块，再补依赖闭包；
      等价于自动写出一份与实际装配一致的白名单。
    · assets 是数组 → 白名单 ∪ 依赖闭包 ∪ {core-boot.js}，按 ASSET_ORDER 排序。

    返回 {"explicit", "requested", "bundled", "auto", "skipped"}：
      requested 作者显式列出或 auto 推导出的入口（去重保序）；auto 闭包自动补齐（装载顺序）；
      skipped 内置模块中没进本次打包的。配置错误一律 diag.err("config", …)：中文、带模块名、
      不抛异常——让同一轮把其余问题一起报出来。
    """
    raw = cfg.get("assets")
    if raw is False:
        return {"explicit": True, "requested": [], "bundled": [],
                "auto": [], "skipped": list(ASSET_ORDER)}
    if raw is None:
        return {"explicit": False, "requested": [],
                "bundled": list(ASSET_ORDER), "auto": [], "skipped": []}

    requested = []
    if raw == "auto":
        requested = auto_asset_plan(cfg)
    elif isinstance(raw, str):
        diag.err("config", "assets 必须是模块文件名数组（即使只有一个也要写成 [%r]）"
                 "、false 或字符串 \"auto\"；当前是其他字符串。省略该字段即全量打包；"
                 "\"auto\" 会按 modes 自动推导本次启用的模块。" % raw)
    elif not isinstance(raw, list):
        diag.err("config", "assets 必须是模块文件名数组（例如 "
                 "[\"core.js\",\"ui.js\",\"ui-panel.js\"]）、false 或 \"auto\"；当前是 %s。"
                 "省略该字段即全量打包。"
                 % type(raw).__name__)
    elif not raw:
        diag.err("config", "assets 是空数组——没有任何模块可打包。要全量请删掉该字段；"
                 "要裁剪请至少列出 core.js；要完全关闭 SBK 请设 assets: false。")
    else:
        asset_base = Path(cfg.get("assetDir") or ".").resolve()
        for index, item in enumerate(raw):
            if not isinstance(item, str) or not item.strip():
                diag.err("config", "assets 的每一项都必须是模块文件名（如 \"ui.js\"），"
                         "当前有 %r。" % (item,))
                continue
            name = item.strip()
            # Explicit assets are still project-supplied paths. Reject ../,
            # absolute paths and symlink escapes before the known-module check.
            candidate = Path(name) if Path(name).is_absolute() else asset_base / name
            resolved = _resolved(candidate)
            if resolved is None or not _within(asset_base, resolved):
                diag.err("config", "assets 项越界：%s 必须位于资源目录内。"
                         % _project_label(asset_base, candidate))
                continue
            if name not in ASSET_DEPS:
                near = difflib.get_close_matches(name, list(ASSET_ORDER), n=1)
                diag.err("config", "assets 里有未知模块 %r%s。可用模块（共 %d 个）：%s。"
                         % (name, ("；是不是想写 %r" % near[0]) if near else "",
                            len(ASSET_ORDER), ", ".join(ASSET_ORDER)))
                continue
            if name not in requested:
                requested.append(name)
        if not requested:
            # 条目全非法：错误已报，按全量收尾，免得后面 KeyError 把真正的报错冲掉。
            return {"explicit": True, "requested": [], "bundled": list(ASSET_ORDER),
                    "auto": [], "skipped": []}

    # 闭包：从「白名单 + 卡的启动依赖」出发，沿 ASSET_DEPS 反复展开到不动点。
    # 用集合收敛，天然容忍环（当前表无环，check_asset_table 也不强制无环）。
    queued = list(requested) + [BOOT_ASSET]
    seen = set()
    while queued:
        name = queued.pop()
        if name in seen:
            continue
        seen.add(name)
        queued.extend(ASSET_DEPS[name])
    bundled = [n for n in ASSET_ORDER if n in seen]
    return {"explicit": True, "requested": requested, "bundled": bundled,
            "auto": [n for n in bundled if n not in requested],
            "skipped": [n for n in ASSET_ORDER if n not in seen]}


# ---------------------------------------------------------------- 自动拆条
# 脚本合计超编辑器显示上限 20000 就自动拆条。
# regexList 上限 130 条（§6），额度极充裕，拆条成本可忽略。

SCRIPT_WRAPPER = "<script>\n%s\n</script>"
# 包裹开销："<script>\n" + "\n</script>" —— 打包时必须预留，否则贴着阈值会溢出
STYLE_WRAPPER = "<style>\n%s\n</style>"
WRAPPER_OVERHEAD = utf16_len(SCRIPT_WRAPPER % "")
MAX_SOURCE_RULE = 18000          # 不可绕过：所有 SBK 源模块规则含 <script> 包装后的硬预算
DEFAULT_SPLIT_THRESHOLD = MAX_SOURCE_RULE


def pack_by_file(loaded, threshold, wrapper=SCRIPT_WRAPPER):
    """按完整条目边界贪心装箱，保持原始顺序。

    脚本条目是完整 IIFE 文件；宿主 CSS 条目是解析后的完整规则（含 media 包装）。
    若单个文件自身就超阈值，允许它独占一条——这比切开它安全得多。
    返回 [[entry, ...], ...]，箱内与箱间顺序均与 `loaded` 一致。
    """
    room = max(1, threshold - utf16_len(wrapper % ""))
    bins, cur, cur_len = [], [], 0
    for e in loaded:
        n = utf16_len(e["text"])
        # 已有内容且再加就超 → 先封箱（+1 是 join 的换行）
        if cur and cur_len + 1 + n > room:
            bins.append(cur)
            cur, cur_len = [], 0
        cur.append(e)
        cur_len += (1 if cur_len else 0) + n
    if cur:
        bins.append(cur)
    return bins


def _suffix_marker(marker, n):
    """`{{sbk-ui}}` → `{{sbk-ui-1}}`；非 {{}} 形态则直接追加 `-N`。"""
    m = re.match(r"^(\{\{)(.*?)(\}\})$", marker)
    if m:
        return "%s%s-%d%s" % (m.group(1), m.group(2), n, m.group(3))
    return "%s-%d" % (marker, n)


def emit_script_rules(rid, base_name, base_marker, loaded, threshold, diag, strip):
    """把一组脚本资源编成 1..N 条规则。返回 (rules, next_rid, layout)。

    layout: [{scriptName, marker, files:[...], chars}]，供构建报告展示。
    单箱时沿用基名与基标记（`sbk-ui` / `{{sbk-ui}}`），多箱时才加 `-N` 后缀，
    避免没超限的卡白白改名。
    """
    if not loaded:
        return [], rid, []
    bins = pack_by_file(loaded, threshold)
    multi = len(bins) > 1
    rules, layout = [], []
    for i, box in enumerate(bins, 1):
        name = "%s-%d" % (base_name, i) if multi else base_name
        marker = _suffix_marker(base_marker, i) if multi else base_marker
        body = "\n".join(e["text"] for e in box)
        # 每箱都是若干完整 IIFE 的拼接 → 单独校验语法
        if strip:
            node_check(body, diag, "%s（剥注释后）" % name)
        rules.append(_rule(rid, name, marker, SCRIPT_WRAPPER % body))
        layout.append({"scriptName": name, "marker": marker,
                       "files": [e["name"] for e in box],
                       "chars": utf16_len(body) + WRAPPER_OVERHEAD})
        rid -= 1
    if multi:
        diag.note("%s 合计 %d 字符超阈值 %d，已按文件边界自动拆成 %d 条（顺序保持 %s）"
                  % (base_name, sum(utf16_len(e["text"]) for e in loaded) + WRAPPER_OVERHEAD,
                     threshold, len(bins), " → ".join(e["name"] for e in loaded)))
    for item in layout:
        if item["chars"] > MAX_SOURCE_RULE:
            diag.err(item["scriptName"],
                     "%d 字符 > SBK 源模块安全上限 %d，且按完整 IIFE 文件边界已无法再拆（%s）。"
                     "必须在源码侧拆成新的完整模块；不能提高 splitThreshold、不能任意切字符串，"
                     "否则创卡页保存会静默拒绝或脚本语法损坏。"
                     % (item["chars"], MAX_SOURCE_RULE, "/".join(item["files"])))
        elif item["chars"] > threshold:
            # 自定义阈值可低于安全上限；完整单模块无法再装箱，只提示，不把低阈值冒充平台硬限。
            diag.warn(item["scriptName"],
                      "%d 字符 > 自定义拆条阈值 %d，且 %s 是完整单模块，已独占一条。"
                      "仍低于固定安全上限 %d。"
                      % (item["chars"], threshold, "/".join(item["files"]), MAX_SOURCE_RULE))
    return rules, rid, layout


# ==================================================== 主题所有权与风格 bundle
# 单一运行时所有权：这里【不再】把 config.theme 编译进静态
#    sbk-css。
#     sbk-css 只装 base.css 骨架；config.theme 改由 boot 载荷作为【作者基线】下发，
#    与 preset、per-mode overrides 在 theme.js 里合成同一个 <style>。
#    ⚠ 故本文件不再有 theme→CSS 的编译函数。要断言「静态通道已拆除」，测试应检查
#      sbk-css 规则的 replaceString 里不含 [data-theme= 覆写块。

# 风格 bundle 六维（美化决策「风格 bundle」冻结）。键名恰好这六个，多一个少一个都 ERROR：
#   palette    配色 → 落 29 个平台 --chat-* 语义令牌 + --sbk-on-accent
#   layout     骨架节奏 → --sbk-gap / --sbk-pad / --sbk-radius
#   ui         控件质感 → --sbk-shadow / --sbk-lift / --sbk-ball / --sbk-drw-w
#   font       字号行距 → --sbk-fs / --sbk-fs-sm + 结构化 tune(fontSize/lineHeight)
#   cohesion   一致性元信息 → 【只校验、不输出任何 CSS】
#   decoration 装饰 → --sbk-glow + 四条语义色 --sbk-hp/mp/sp/xp
BUNDLE_DIMS = ("palette", "layout", "ui", "font", "cohesion", "decoration")

# cohesion 只承载「这套包的设计意图」，供生成期校验与文档用，绝不编译成声明。
# 未知键只 WARN（元信息不影响运行），但值必须是标量——塞对象进来说明作者误当样式维用了。
COHESION_KEYS = ("contrast", "density", "motion", "mood", "note", "pairing")

# 可微调项：编译进 tune（结构化数字），不进 tokens。
# 🚨 这三项是 theme.js FIELDS 里 kind!=color 的那几个，两侧必须一致 ——
#    值域漂移会让生成期放行的包在运行时被 okField 逐字段丢弃（静默失效）。
#    test_build_sbk 有一条测试直接从 theme.js 读 FIELDS 比对本表。
TUNE_FIELDS = {
    "fontSize": {"kind": "int", "min": 12, "max": 22},      # 是 CSS px，不再是 rpx
    "lineHeight": {"kind": "num", "min": 1.1, "max": 2.6},
    "opacity": {"kind": "int", "min": 40, "max": 100},
}

# 包名：与 theme.js 的 NAME_OK 同口径（中日韩汉字 + ASCII 字母数字 空格 _ -，1..32）
PRESET_NAME_RE = re.compile(
    r"^[0-9A-Za-z_\-\u3040-\u30ff\u4e00-\u9fa5]"
    r"[0-9A-Za-z_\- \u3040-\u30ff\u4e00-\u9fa5]{0,31}$")

# 危险值闸门：与 theme.js 的 DANGER 逐条对齐（同样有一条测试比对两侧）。
# 前两条会截断样式块；url(/@import 是外部资源（§2 CSP 封死且风格包一律零外部依赖）；
# expression( 是可执行 CSS；`;`/`{` 让单个令牌值凭空多写声明 = 绕过令牌白名单。
THEME_DANGER_RE = re.compile(
    r"\}|\{|;|</style|</script|url\s*\(|@import|expression\s*\(|javascript\s*:", re.I)

# palette 必须逐侧显式给全的五个核心键：对比度是【可证明】而非「大概能读」，
# 缺一个就没有基准可算。其余 palette 键可选，且允许 rgba()（只是不参与严格对比度检查）。
PALETTE_CORE = ("bg", "surface", "text", "accent", "border")

_HEX_FULL_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_HEX_SHORT_RE = re.compile(r"^#[0-9a-fA-F]{3}$")


def norm_hex(v):
    """#abc → #aabbcc；已是 6 位则小写归一。不是可解析 hex 返回 None。

    归一是对比度检查的前提，也让「等于默认值就删 override」在两侧口径一致
    （theme.js 的 sameAsDefault 同样做大小写归一）。
    """
    if not isinstance(v, str):
        return None
    s = v.strip()
    if _HEX_FULL_RE.match(s):
        return s.lower()
    if _HEX_SHORT_RE.match(s):
        return ("#" + s[1] * 2 + s[2] * 2 + s[3] * 2).lower()
    return None


def _lin(c):
    """sRGB 分量 → 线性值（WCAG 2.x 相对亮度公式）。"""
    c = c / 255.0
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def luminance(hex6):
    r = int(hex6[1:3], 16)
    g = int(hex6[3:5], 16)
    b = int(hex6[5:7], 16)
    return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)


def contrast(a, b):
    """WCAG 对比度 (L1+0.05)/(L2+0.05)，1.0..21.0。入参须是归一后的 #rrggbb。"""
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


# WCAG 2.1 阈值。正文 4.5:1（1.4.3 AA 普通文本）；非文本图形与大号/次要前景 3:1（1.4.11）。
CONTRAST_TEXT = 4.5
CONTRAST_GRAPHIC = 3.0


# theme.js 的 SBK_OK 镜像，【只在读不到 theme.js 时兜底】。
# 🚨 真源是 theme.js（_sbk_whitelist_from_theme_js 会去读）。这里留一份是为了让「读不到」
#    走【严格】路径而不是放行一切：放行一切等于生成期不校验私有令牌，作者写错一个名字
#    （--sbk-wobble）会静默无效，正是本轮要消灭的一类缺陷。
#    test_build_sbk 有一条测试断言两侧完全相等，漂移立刻红。
SBK_PRIVATE_FALLBACK = frozenset({
    "gap", "pad", "radius", "fs", "fs-sm", "lh", "on-accent",
    "shadow", "lift", "ball", "drw-w", "glow", "hp", "mp", "sp", "xp",
    "fs-xs", "love", "warn", "danger", "info",
})


def _sbk_whitelist_from_theme_js(asset_dir, diag=None):
    """从 theme.js 的 SBK_OK 表【读出】私有令牌白名单，不在生成器里写死一份副本。

    真值只有一处（theme.js）。运行时拒绝的令牌，生成期就该拒绝；两边各写一份必然漂移成
    「生成期放行、运行时静默丢弃」——那正是本轮要消灭的一类缺陷。
    读不到（文件缺失／写法变了）时返回 None，调用方据此降级为只按平台令牌校验并告警。
    """
    p = Path(asset_dir) / "theme.js"
    src = p.read_text(encoding="utf-8") if p.is_file() else ""
    m = re.search(r"var SBK_OK = \{(.*?)\};", src, re.S) if src else None
    if not m:
        if diag is not None:
            diag.warn("theme", "没能从 %s 读出 SBK_OK 私有令牌白名单——"
                               "本次按内置镜像 SBK_PRIVATE_FALLBACK 校验（仍是严格路径，"
                               "不会放行未知 --sbk-* 名）。若 theme.js 改了写法，"
                               "请同步 _sbk_whitelist_from_theme_js 与该镜像。" % p)
        return set(SBK_PRIVATE_FALLBACK)
    return set(re.findall(r"'([a-z0-9-]+)'\s*:\s*1", m.group(1)))


def theme_var(k):
    """语义名 / 平台后缀 / 直给变量名 → 最终 CSS 变量名。与 theme.js 的 toVar 同口径。"""
    if k.startswith("--"):
        return k
    if k in _THEME_MAP:
        return "--chat-" + _THEME_MAP[k]
    if k in _PLATFORM_VARS:
        return "--chat-" + k
    return "--sbk-" + re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", k).lower()


def ok_token(k, sbk_ok=None):
    """令牌名白名单。与 theme.js 的 okToken 同口径。

    sbk_ok 省略/None 时用内置镜像 SBK_PRIVATE_FALLBACK ——【始终严格】。
    🚨 曾经的写法是「读不到白名单就放行一切 --sbk-*」，那等于生成期不校验私有令牌：
       作者写错一个名字（--sbk-wobble）会静默无效，正是本轮要消灭的一类缺陷。
    🚨 --chat-* 只认平台真实存在的那 29 个：平台没定义的变量写了不报错也不生效，
       同样是静默失效，必须生成期拦住。
    """
    if not isinstance(k, str) or not k:
        return False
    wl = SBK_PRIVATE_FALLBACK if sbk_ok is None else sbk_ok
    if k in _PAGE_KEYS:
        return True
    if k.startswith("--chat-"):
        return k[len("--chat-"):] in _PLATFORM_VARS
    if k.startswith("--sbk-"):
        return k[len("--sbk-"):] in wl
    if k.startswith("--"):
        return False
    if k in _THEME_MAP or k in _PLATFORM_VARS:
        return True
    return re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", k).lower() in wl


# theme.js 的 PAGE 表：需要 !important 的页面级属性名（不是变量）。
# 风格包里出现它们是合法的，但 url() 会被 THEME_DANGER_RE 拦下（零外部资源）。
_PAGE_KEYS = ("pageBg", "pageBgImage", "pageBgSize", "pageBgPosition", "pageBgRepeat")


def _ok_tune(k, v):
    """tune 值域校验。与 theme.js 的 okField 同口径（越界即拒，不夹取）。"""
    spec = TUNE_FIELDS.get(k)
    if spec is None:
        return False
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return False
    if spec["kind"] == "int" and int(v) != v:
        return False
    return spec["min"] <= v <= spec["max"]


def compile_bundle(name, bundle, diag, sbk_ok=None):
    """六维风格包 → theme.register 可消费的 {dark:{tokens,tune},light:{tokens,tune}}。

    编译规则（美化决策「风格 bundle」）：
      · 六维键恰好 BUNDLE_DIMS，未知维 ERROR（写错一个字就整维静默不生效）。
      · 每维必须【同时】给 dark 与 light：平台强制两套主题都存在（玩家随时可能切），
        单侧包切过去会「整卡失效」或更糟的「浅色下显示深色配色」（盘点 E.3）。
      · cohesion 是元信息，只校验不输出——它绝不能产出任何声明。
      · 维内条目里，命中 TUNE_FIELDS 的进 tune（结构化数字），其余进 tokens（CSS 值）。
    返回 (compiled|None, 是否成功)。失败一律 None，绝不产出半成品包。
    """
    where = "presets[%s]" % name
    if not PRESET_NAME_RE.match(name or ""):
        diag.err(where, "风格包名 %r 不合法：需 1..32 个汉字/字母/数字/空格/_/-，"
                        "且首字符不是空格。包名会进 <option>、进存档、进 select.value，"
                        "放开引号尖括号只会多一个静默失败面。" % (name,))
        return None, False
    if not isinstance(bundle, dict):
        diag.err(where, "风格包必须是对象（六维：%s）。" % list(BUNDLE_DIMS))
        return None, False

    unknown = sorted(k for k in bundle if not k.startswith("_") and k not in BUNDLE_DIMS)
    if unknown:
        diag.err(where, "未知六维键 %s——合法键恰好 %s。写错的维【整维静默不生效】，"
                        "实机看不出少了什么，故此处报错而非告警。"
                 % (unknown, list(BUNDLE_DIMS)))
        return None, False

    missing_dims = [k for k in BUNDLE_DIMS if k not in bundle]
    if missing_dims:
        diag.err(where, "缺少六维键 %s——完整风格包必须恰好声明 %s。即使某一维暂不输出令牌，"
                        "也要显式给 {\"dark\":{},\"light\":{}}，让双侧设计意图可审计。"
                 % (missing_dims, list(BUNDLE_DIMS)))
        return None, False

    out = {"dark": {"tokens": {}, "tune": {}}, "light": {"tokens": {}, "tune": {}}}
    ok = True
    for dim in BUNDLE_DIMS:
        side = bundle[dim]
        if not isinstance(side, dict):
            diag.err(where, "%s 必须是对象，形如 {\"dark\":{…},\"light\":{…}}。" % dim)
            ok = False
            continue
        missing = [m for m in ("dark", "light") if not isinstance(side.get(m), dict)]
        if missing:
            diag.err(where, "%s 缺 %s ——风格包必须【双侧完整】。平台强制两套主题都存在，"
                            "玩家随时可能切；只给一侧时另一侧回落平台原生令牌，"
                            "实机现象是「切到浅色整卡失效」（盘点 E.3）。"
                     % (dim, "/".join(missing)))
            ok = False
            continue
        if dim == "cohesion":
            # 🚨 返回值必须并进 ok：cohesion 只记 diag 不影响成败的话，
            #    「六维里塞错一维」会在 ERROR 里报出来却仍产出一个包（半成品注册进运行时）。
            if not _check_cohesion(where, side, diag):
                ok = False
            continue
        for mode in ("dark", "light"):
            if not _compile_dim(where, dim, mode, side[mode], out[mode], diag, sbk_ok):
                ok = False

    if not ok:
        return None, False
    for mode in ("dark", "light"):
        if not out[mode]["tokens"]:
            diag.err(where, "%s 侧编译后没有任何令牌——注册进去也只是个空包，"
                            "玩家在面板里挑到它等于什么都没发生。" % mode)
            return None, False
    return out, True


def _check_cohesion(where, side, diag):
    """cohesion：只校验、绝不输出 CSS。值必须是标量（对象说明作者误当样式维用了）。

    返回是否全部合法 —— 调用方必须把它并进整体成败，否则会「报了 ERROR 还照样产出包」。
    """
    ok = True
    for mode in ("dark", "light"):
        for k, v in side[mode].items():
            if k.startswith("_"):
                continue
            if isinstance(v, (dict, list)):
                diag.err(where, "cohesion.%s.%s 的值是 %s——cohesion 是【一致性元信息】，"
                                "只参与生成期校验与文档，不产出任何 CSS 声明。"
                                "想调样式请写 palette/layout/ui/font/decoration。"
                         % (mode, k, type(v).__name__))
                ok = False
            elif k not in COHESION_KEYS:
                diag.warn(where, "cohesion.%s 不是已知元信息键（已知：%s）——"
                                 "已保留但不参与校验，也不会输出 CSS。"
                          % (k, list(COHESION_KEYS)))
    return ok


def _compile_dim(where, dim, mode, src, dst, diag, sbk_ok):
    """把一维一侧编译进 dst（{tokens,tune}）。返回是否全部合法。"""
    ok = True
    for k, v in src.items():
        if k.startswith("_"):
            continue
        if k in TUNE_FIELDS:
            if not _ok_tune(k, v):
                spec = TUNE_FIELDS[k]
                diag.err(where, "%s.%s.%s = %r 越界或类型错——合法区间 %s..%s（%s）。"
                                "运行时 okField 会逐字段丢弃越界值，生成期放行等于静默失效。"
                         % (dim, mode, k, v, spec["min"], spec["max"], spec["kind"]))
                ok = False
            else:
                dst["tune"][k] = v
            continue
        if not ok_token(k, sbk_ok):
            diag.err(where, "%s.%s 里的令牌名 %r 不在白名单内——合法范围：平台 29 个语义名/"
                            "后缀名、--chat-* 里真实存在的那 29 个、theme.js SBK_OK 列出的 "
                            "--sbk-* 私有名、以及页面级属性 %s。平台没定义的变量写了不报错"
                            "也不生效，是典型静默失效。" % (dim, mode, k, list(_PAGE_KEYS)))
            ok = False
            continue
        if v is None or v == "":
            diag.err(where, "%s.%s.%s 是空值——空令牌不会产生任何效果，"
                            "更可能是配置写漏了。" % (dim, mode, k))
            ok = False
            continue
        sv = str(v)
        if THEME_DANGER_RE.search(sv):
            diag.err(where, "%s.%s.%s 的值含危险片段（} { ; </style url( @import expression( "
                            "javascript:）——已拒绝。前两类会截断整个样式块；url(/@import 是"
                            "外部资源（§2 CSP 封死，且风格包一律零外部依赖）；`;`/`{` 让单个"
                            "令牌值凭空多写声明，等于绕过令牌白名单。" % (dim, mode, k))
            ok = False
            continue
        dst["tokens"][k] = sv
    return ok


def check_bundle_contrast(name, compiled, diag):
    """生成期对比度校验（WCAG 2.1）。只对【可解析 hex】做严格检查，不可解析一律 ERROR。

    🚨 「不可解析就跳过」是假通过：作者把 text 写成 var(--x) 或 rgba(…)，检查静默放行，
       实机可能是白底白字。故 PALETTE_CORE 五键要求逐侧显式 hex —— 有基准才算得出比值。
    阈值（WCAG 2.1）：
      · 正文 text 对 bg / surface ≥ 4.5:1（1.4.3 AA 普通文本）
      · accent 作前景（链接/强调文字/按钮底色）对 bg / surface ≥ 3:1（1.4.11 非文本对比）
      · border 作控件边界/焦点环这类关键图形，对 bg ≥ 3:1（1.4.11）
      · onAccent 对 accent ≥ 4.5:1（按钮上的字是正文级可读性），仅在两者都给了 hex 时查
    """
    ok = True
    where = "presets[%s]" % name
    for mode in ("dark", "light"):
        tok = compiled[mode]["tokens"]
        core = {}
        for k in PALETTE_CORE:
            raw = tok.get(k)
            if raw is None:
                diag.err(where, "%s 侧缺 palette.%s ——对比度是【可证明】而非「大概能读」，"
                                "缺基准色就算不出比值。palette 必须逐侧显式给全 %s。"
                         % (mode, k, list(PALETTE_CORE)))
                ok = False
                continue
            h = norm_hex(raw)
            if h is None:
                diag.err(where, "%s 侧 palette.%s = %r 不是可解析的 #RGB/#RRGGBB——"
                                "无法执行对比度检查。这里【不能】跳过：静默放行的后果"
                                "可能是实机白底白字。核心五键请写 hex 字面量。"
                         % (mode, k, raw))
                ok = False
                continue
            core[k] = h
        if len(core) < len(PALETTE_CORE):
            continue

        pairs = [
            ("text", "bg", CONTRAST_TEXT, "正文对页面底"),
            ("text", "surface", CONTRAST_TEXT, "正文对卡片底"),
            ("accent", "bg", CONTRAST_GRAPHIC, "强调色作前景对页面底"),
            ("accent", "surface", CONTRAST_GRAPHIC, "强调色作前景对卡片底"),
            ("border", "bg", CONTRAST_GRAPHIC, "控件边界/焦点环对页面底"),
        ]
        for fg, bg, need, label in pairs:
            r = contrast(core[fg], core[bg])
            if r < need - 0.005:      # 容差只吸收浮点噪声，不放宽阈值
                diag.err(where, "%s 侧对比度不足：%s（%s %s vs %s %s）实际 %.2f:1 < %.1f:1。"
                                "WCAG 2.1 %s。修法：压暗/提亮其中一方。"
                         % (mode, label, fg, core[fg], bg, core[bg], r, need,
                            "1.4.3 AA 普通文本" if need == CONTRAST_TEXT else "1.4.11 非文本对比"))
                ok = False

        on_accent = norm_hex(tok.get("onAccent") or tok.get("--sbk-on-accent") or "")
        if on_accent:
            r = contrast(on_accent, core["accent"])
            if r < CONTRAST_TEXT - 0.005:
                diag.err(where, "%s 侧对比度不足：accent 上的前景色（onAccent %s vs accent %s）"
                                "实际 %.2f:1 < %.1f:1。按钮上的字是正文级可读性，按 1.4.3 AA 判。"
                         % (mode, on_accent, core["accent"], r, CONTRAST_TEXT))
                ok = False
    return ok


def load_presets(raw, base_dir, diag):
    """config.presets → {包名: 六维源包}。

    两种写法（选最简单可维护的一组，不再多造语法）：
      "presets": ["presets/素雅阅读.json", …]   相对 config 所在目录的 JSON 路径数组
      "presets": {"包名": {六维…}, …}            内联对象（小改动/单元测试用）
    路径指向的 JSON 可以是：
      · 单个包：{"name":"素雅阅读","palette":{…},…}（无 name 时取文件名）
      · 包映射：{"素雅阅读":{六维…}, "密集状态":{…}}
    """
    out = {}
    if raw is None:
        return out
    if isinstance(raw, dict):
        for k, v in raw.items():
            if k.startswith("_"):
                continue
            if k in out:
                diag.err("presets", "风格包名 %r 重复。" % k)
            out[k] = v
        return out
    if not isinstance(raw, list):
        diag.err("config", "presets 必须是路径数组或包映射对象，当前 %s。" % type(raw).__name__)
        return out

    for i, item in enumerate(raw):
        if isinstance(item, dict):
            # 数组里直接内联一个包：必须自带 name（否则没有键可挂）
            nm = item.get("name")
            if not isinstance(nm, str) or not nm:
                diag.err("presets[%d]" % i, "内联风格包必须带 name 字段。")
                continue
            out[nm] = {k: v for k, v in item.items() if k != "name"}
            continue
        if not isinstance(item, str) or not item.strip():
            diag.err("presets[%d]" % i, "每项必须是 JSON 路径字符串或内联包对象。")
            continue
        p = _safe_project_input(item, base_dir, diag, "presets[%d]" % i,
                                "风格包文件", require_file=True)
        if p is None:
            continue
        try:
            doc = json.loads(p.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            diag.err("presets[%d]" % i, "%s 不是合法 JSON：%s" % (p, exc))
            continue
        if not isinstance(doc, dict):
            diag.err("presets[%d]" % i, "%s 顶层必须是对象。" % p)
            continue
        # 判形：含任一六维键 → 单个包；否则视为「包名 → 包」映射
        if any(k in doc for k in BUNDLE_DIMS):
            nm = doc.get("name")
            if not isinstance(nm, str) or not nm:
                nm = p.stem
            out[nm] = {k: v for k, v in doc.items() if k != "name"}
        else:
            for k, v in doc.items():
                if k.startswith("_"):
                    continue
                if k in out:
                    diag.err("presets", "风格包名 %r 重复（%s）。" % (k, p))
                out[k] = v
    return out


def build_presets(cfg, diag):
    """编译 + 校验全部风格包 → {包名: {dark:{tokens,tune},light:{…}}}。

    只编译【本卡配置里列出的】包。绝不把整个 style-db 打包进产物：
    每个包都要进 boot 载荷的 replaceString，全量搬运会直接顶到 §6 的长度上限，
    而玩家一次只用得上一套。
    """
    src = cfg.get("presetSources") or {}
    if not src:
        return {}
    sbk_ok = _sbk_whitelist_from_theme_js(cfg["assetDir"], diag)
    out = {}
    for name in sorted(src):
        compiled, ok = compile_bundle(name, src[name], diag, sbk_ok)
        if not ok:
            continue
        if not check_bundle_contrast(name, compiled, diag):
            continue
        out[name] = compiled
    return out


def _platform_registry_from_theme_js():
    """平台变量和语义别名只在随附 theme.js 的纯 JSON MAP 表注册。"""
    path = Path(__file__).resolve().parent / "sbk" / "theme.js"
    match = re.search(r"var MAP = (\{.*?\});", path.read_text(encoding="utf-8"), re.S)
    if not match:
        raise BuildError("theme.js 缺少平台变量 JSON MAP 注册表。")
    registry = json.loads(match.group(1))
    if not registry or not all(isinstance(k, str) and isinstance(v, str)
                               for k, v in registry.items()):
        raise BuildError("theme.js 平台变量 MAP 注册表格式无效。")
    return registry


_THEME_MAP = _platform_registry_from_theme_js()
_PLATFORM_VARS = set(_THEME_MAP.values())

_AUTHOR_COLOR_VARS = {
    "--chat-bg": "bg", "--chat-surface": "surface", "--chat-text": "text",
    "--chat-accent": "accent", "--chat-border": "border", "--sbk-on-accent": "onAccent",
}


def _check_author_contrast(mode, tokens, diag):
    """对作者基线实际提供的核心色做可证明的局部对比度检查。"""
    where = "config.theme.%s" % mode
    colors = {}
    for k, v in tokens.items():
        final = theme_var(k)
        name = _AUTHOR_COLOR_VARS.get(final)
        if not name:
            continue
        h = norm_hex(v)
        if h is None:
            diag.err(where, "%s = %r 不是可解析的 #RGB/#RRGGBB，无法验证作者基线对比度。"
                            "核心颜色请使用 hex 字面量；其它非颜色 token 仍可使用合法 CSS 值。"
                     % (k, v))
            continue
        colors[name] = h
    pairs = [
        ("text", "bg", CONTRAST_TEXT, "正文对页面底"),
        ("text", "surface", CONTRAST_TEXT, "正文对卡片底"),
        ("accent", "bg", CONTRAST_GRAPHIC, "强调色对页面底"),
        ("accent", "surface", CONTRAST_GRAPHIC, "强调色对卡片底"),
        ("border", "bg", CONTRAST_GRAPHIC, "边界对页面底"),
        ("onAccent", "accent", CONTRAST_TEXT, "强调底上的正文"),
    ]
    for fg, bg, need, label in pairs:
        if fg not in colors or bg not in colors:
            continue
        ratio = contrast(colors[fg], colors[bg])
        if ratio < need - 0.005:
            diag.err(where, "对比度不足：%s（%s %s vs %s %s）实际 %.2f:1 < %.1f:1。"
                     % (label, fg, colors[fg], bg, colors[bg], ratio, need))


def normalize_author_theme(raw, asset_dir, diag):
    """校验并规范化 config.theme 作者基线；局部覆写合法，坏字段构建期报错。"""
    if raw is None or raw == {}:
        return {}
    if not isinstance(raw, dict):
        diag.err("config.theme", "theme 必须是对象。")
        return {}

    explicit = "dark" in raw or "light" in raw
    if explicit:
        missing = [m for m in ("dark", "light") if not isinstance(raw.get(m), dict)]
        extra = [k for k in raw if not k.startswith("_") and k not in ("dark", "light")]
        if missing:
            diag.err("config.theme", "显式分侧写法必须同时给 dark/light 对象，当前缺 %s。" % missing)
        if extra:
            diag.err("config.theme", "分侧写法含未知顶层键 %s；token 应放进 dark/light。" % extra)
        if missing or extra:
            return {}
        sides = {"dark": raw["dark"], "light": raw["light"]}
    else:
        sides = {"dark": raw, "light": raw}       # 旧扁平写法：两侧同值

    sbk_ok = _sbk_whitelist_from_theme_js(asset_dir, diag)
    out = {"dark": {"tokens": {}, "tune": {}}, "light": {"tokens": {}, "tune": {}}}
    for mode in ("dark", "light"):
        side = sides[mode]
        structured = "tokens" in side or "tune" in side
        if structured:
            extra = [k for k in side if not k.startswith("_") and k not in ("tokens", "tune")]
            if extra:
                diag.err("config.theme.%s" % mode,
                         "结构化写法含未知键 %s；只允许 tokens/tune。" % extra)
            tok = side.get("tokens", {})
            tune = side.get("tune", {})
            if not isinstance(tok, dict):
                diag.err("config.theme.%s.tokens" % mode, "必须是对象。")
                tok = {}
            if not isinstance(tune, dict):
                diag.err("config.theme.%s.tune" % mode, "必须是对象。")
                tune = {}
        else:
            tok = {k: v for k, v in side.items() if not k.startswith("_")}
            tune = {}

        for k, v in tok.items():
            where = "config.theme.%s.%s" % (mode, k)
            if not ok_token(k, sbk_ok):
                diag.err(where, "令牌名不在平台 29 个或 theme.js SBK_OK 白名单内。")
                continue
            if v is None or v == "":
                diag.err(where, "主题令牌不能为空。")
                continue
            if isinstance(v, (dict, list)):
                diag.err(where, "主题令牌值必须是 CSS 标量，不能是 %s。" % type(v).__name__)
                continue
            if THEME_DANGER_RE.search(str(v)):
                diag.err(where, "主题令牌值含危险片段（样式截断、多声明或外部资源）。")
                continue
            out[mode]["tokens"][k] = v
        for k, v in tune.items():
            if not _ok_tune(k, v):
                diag.err("config.theme.%s.tune.%s" % (mode, k),
                         "不是合法可微调项或值越界。")
                continue
            out[mode]["tune"][k] = v
        _check_author_contrast(mode, out[mode]["tokens"], diag)
    return out


def _theme_var(k):
    if k.startswith("--"):
        return k
    if k in _THEME_MAP:
        return "--chat-" + _THEME_MAP[k]
    if k in _PLATFORM_VARS:
        return "--chat-" + k
    return "--sbk-" + re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", k).lower()


def hud_host_html(host_id):
    """HUD 宿主容器。currentScript 恒 null → 靠固定 id 约定定位。
    §5.5 自写 data-* 被删 → 只用 class/id。"""
    return '<div id="%s" class="sbk-host"></div>' % host_id


def theme_envelope(cfg):
    """boot 载荷的 theme 字段 = 主题信封 {v:2, base, presets, preset}。

    🚨 为什么是信封而不是三个顶层键：core.js 的 boot 只有
         if (o.theme) SBK.theme.apply(o.theme)
       这一条主题接线，而 WP-2 不改 core.js（另包所有）。故作者基线、风格包、默认包名
       只能搭 o.theme 这趟车进来，由 theme.js 的 apply() 按 v:2 判形拆开。
       信封自带 v:2 与 base/presets 判别键，与 1.0 的 {dark,light} / 扁平写法不会混淆。

    🚨 【总是】返回非空对象（至少 {v:2,base:null,presets:{},preset:''}）：
       这正是「theme 初始化与 chrome 解耦」的落点 —— o.theme 恒为真值，于是无论
       modes.chrome 真假，boot 都会走到 apply() 并把主题层 start 一次。
       1.0 只有 modes.chrome=true 时 ui.chrome 才调 theme.start，关掉 chrome 就
       完全没人读偏好存档：玩家上次存的字号/配色开局不生效。
    """
    envelope = {
        "v": 2,
        # 制作期 config.theme（旧配置照旧可用）→ 运行时的【作者基线】，不再是永久覆写
        "base": cfg.get("theme") or None,
        # 只下发本卡配置的包，绝不搬整个 style-db（会顶到 §6 长度上限，且玩家一次只用一套）
        "presets": cfg.get("presets") or {},
        "preset": cfg.get("preset") or "",
    }
    if cfg.get("hostStyleRules"):
        envelope["staticHostStyles"] = True
    return envelope


def boot_script(cfg, diag, protocol_loaded=True, theme_loaded=True):
    """启动调用。任何 DOM 写入必须在事件回调内：作者脚本早于 DOM 执行。

    冷启动挂 message:mount/done——ready 最后到且无补发。
    这里只做参数投喂 + SBK.boot()，真正的订阅在 core.js 里。
    protocol_loaded=False 时不下发 protocolTag；theme_loaded=False 时不下发 theme 信封，
    避免按需裁剪 protocol.js / theme.js 后在运行期打印无害但刺眼的启动 WARN。
    """
    payload = {
        "hostId": cfg["hostId"],
        "schema": cfg.get("schema") or {},
        "modes": cfg["modes"],
        # 精简条字段名（modes.pinned 开启时 boot 才用它）。始终下发：值已归一化，
        # 空数组也无害，且让实机 payload 形状稳定，便于对着 sbk.json 自查。
        "pinnedFields": cfg.get("pinnedFields") or [],
    }
    if protocol_loaded and cfg["protocolTag"] is not None:
        payload["protocolTag"] = cfg["protocolTag"]
    if theme_loaded:
        payload["theme"] = theme_envelope(cfg)
    elif cfg.get("theme") or cfg.get("presets") or cfg.get("preset"):
        diag.warn("theme", "配置里声明了 theme/presets/preset，但 assets 未包含 theme.js——"
                           "已跳过下发主题信封；如需主题层请将 theme.js 加入 assets，否则可移除冗余配置。")
    # chrome 入口形态（dock 默认 / bar 旧形态）。只在作者显式配了才下发，
    # 省 payload 且让「没配过」与「配成默认值」在产物里可区分。
    chrome_cfg = cfg.get("chrome")
    if chrome_cfg:
        payload["chrome"] = chrome_cfg
    choices_cfg = cfg.get("choices")
    if choices_cfg:
        payload["choices"] = choices_cfg
    components_cfg = cfg.get("components")
    if components_cfg:
        payload["components"] = components_cfg
    js = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    # 内联脚本里出现 </script 会【真的】提前闭合 <script>（这与 §6.10 的 JSON 层转义是两件事）。
    # 配置来自作者，此处按 JS 字符串转义拆开，闭合序列不再成形。
    if re.search(r"</script", js, re.I):
        js = re.sub(r"</(script)", r"<\\/\1", js, flags=re.I)
        diag.warn("boot payload", "配置值里含 </script——已按 JS 转义拆开（避免提前闭合 <script>）。")
    return (
        "(function(W){'use strict';var S=W.SBK;"
        "if(!S||!S.boot){(W.console&&W.console.warn)&&W.console.warn('[SBK] boot before core');return;}"
        "S.boot(%s);})(typeof window!=='undefined'?window:globalThis);" % js
    )


# ---------------------------------------------------------------- 配置读取

def _need_str(cfg, key, diag, default=None):
    v = cfg.get(key, default)
    if v is None:
        diag.err("config", "缺少必填字段 %s。" % key)
        return ""
    if not isinstance(v, str):
        diag.err("config", "%s 必须是字符串，当前 %s。" % (key, type(v).__name__))
        return ""
    return v


# ------------------------------------------------------- modes
# 设计文档第二节：三者【职责不同】，不是同一份 schema 的多个渲染器。
#   status = 气泡内状态面板（唯一的状态数据渲染器，1.0 叫 snapshot）
#   chrome = 功能栏入口按钮组，不渲染业务数据
#   pinned = 功能栏常驻精简条，只显示 pinnedFields 的 1..PIN_MAX 项，默认关
# 1.0 的 {hud, snapshot} 语义是「两个渲染器渲染同一份 schema」，示例配置两个都开
# → 实机截图里同时出现两个一模一样的状态面板。这就是本次重构要修的真实缺陷。
DEFAULT_MODES = {"status": True, "chrome": True, "pinned": False, "choices": False}
PIN_MAX = 3          # 与 core.js 的 PIN_MAX 一致：精简条最多 3 项（形态强制区分的一部分）


def _alias_modes(m, modes, diag):
    """旧键归一化：snapshot→status，hud=true→pinned。老 config 不报错，但必须告警。

    返回被别名【间接】开启的键集合。调用方据此把「pinned 开着却没配 pinnedFields」
    从 error 降级为 warn —— 1.0 的老配置本来就不可能有 pinnedFields 这个字段，
    对它报错等于「老 config 直接跑不过」，违反兼容要求。
    """
    aliased = set()
    if "snapshot" in m and "status" not in m:
        modes["status"] = bool(m["snapshot"])
        diag.warn("modes", "modes.snapshot 是 1.0 的名字，已归一化为 modes.status"
                           "（语义不变：气泡内状态面板）。请更新配置。")
    if "hud" in m and "pinned" not in m:
        if m["hud"]:
            modes["pinned"] = True
            aliased.add("pinned")
            # 🚨 必须讲清楚这【不是】等价替换，否则做卡人以为面板还在，实机只看到一行条
            diag.warn("modes", "modes.hud 在 2.0 已移除，已映射到 modes.pinned——"
                               "🚨 但语义【变了】：旧 hud 是功能栏里的【完整面板】"
                               "（分组/标签/进度条），新 pinned 是【单行精简条】，"
                               "只显示 pinnedFields 指定的 1..%d 项，且必须显式配 pinnedFields。"
                               "状态数据面板现在在【气泡内】（modes.status，默认开）。"
                               "若你原本要的是完整面板，改开 modes.status 而不是 pinned。" % PIN_MAX)
        else:
            diag.warn("modes", "modes.hud 在 2.0 已移除；它本来就是 false，已忽略。"
                               "新语义见 modes.status / chrome / pinned。")
    return aliased


def normalize_modes(cfg, diag):
    """-> (modes, pinnedFields)。modes 三键齐全；pinnedFields 去空去重后截到 PIN_MAX。"""
    modes = dict(DEFAULT_MODES)
    aliased = set()
    m = cfg.get("modes")
    if m is None:
        m = {}
    if isinstance(m, dict):
        aliased = _alias_modes(m, modes, diag)
        for k in DEFAULT_MODES:
            if k in m:
                modes[k] = bool(m[k])
        unknown = sorted(set(m) - set(DEFAULT_MODES) - {"hud", "snapshot"}
                         - {k for k in m if k.startswith("_")})
        if unknown:
            diag.warn("modes", "无法识别的 modes 键 %s——已忽略。合法键：%s。"
                      % (unknown, sorted(DEFAULT_MODES)))
    else:
        diag.err("config", "modes 必须是对象，如 "
                           "{\"status\":true,\"chrome\":true,\"pinned\":false}。")

    raw_pins = cfg.get("pinnedFields")
    if isinstance(raw_pins, str):
        raw_pins = [raw_pins]
    pins = []
    if raw_pins is None:
        raw_pins = []
    elif not isinstance(raw_pins, list):
        diag.err("config", "pinnedFields 必须是数组（1..%d 个字段名）。" % PIN_MAX)
        raw_pins = []
    for v in raw_pins:
        if not isinstance(v, str) or not v.strip():
            diag.err("config", "pinnedFields 每项必须是非空字符串，当前 %r。" % (v,))
            continue
        s = v.strip()
        if s not in pins:
            pins.append(s)
    if len(pins) > PIN_MAX:
        diag.err("config", "pinnedFields 有 %d 项 > 上限 %d——精简条是【单行】形态，"
                           "项数多了会挤爆功能栏，也就和气泡面板没区别了"
                           "（设计文档第二节：形态必须与气泡面板不同）。已截取前 %d 项。"
                           % (len(pins), PIN_MAX, PIN_MAX))
        pins = pins[:PIN_MAX]

    _check_pins(cfg, modes, pins, diag, aliased)
    return modes, pins


def _check_pins(cfg, modes, pins, diag, aliased=()):
    """pinned 与 pinnedFields 的一致性，以及字段名是否真在 schema 里。"""
    if modes["pinned"] and not pins:
        # 少了这个校验，boot 只会 warn 一句然后整个模式静默不启动 —— 生成期就该拦住。
        # 但若 pinned 是【旧 hud 别名间接开的】，报错就等于老 config 直接跑不过 → 降级为 warn。
        msg = ("精简条不知道该显示什么，SBK.boot 会跳过整个模式，功能栏上什么都不会出现。"
               "修法：加 \"pinnedFields\": [\"体力\"]（1..%d 项，取 schema.fields 里的 key）。"
               % PIN_MAX)
        if "pinned" in aliased:
            diag.warn("config", "modes.pinned 由旧键 modes.hud 映射而来，但没有 pinnedFields——"
                                + msg + "（本次不算错误：1.0 的配置里本就没有这个字段。"
                                        "精简条这一轮不会渲染，气泡内状态面板不受影响。）")
        else:
            diag.err("config", "modes.pinned 已开，但 pinnedFields 为空——" + msg)
    if pins and not modes["pinned"]:
        diag.warn("config", "配了 pinnedFields %s 但 modes.pinned 是 false——"
                            "精简条不会渲染，该字段被忽略。要么开 modes.pinned，要么删掉它。"
                            % pins)
    if not pins:
        return
    schema = cfg.get("schema")
    fields = schema.get("fields") if isinstance(schema, dict) else None
    if not isinstance(fields, list) or not fields:
        return          # 没有 schema.fields 可比对（合法：靠模型输出顺序全渲染）→ 不猜
    keys = [f.get("key") for f in fields
            if isinstance(f, dict) and isinstance(f.get("key"), str)]
    for p in pins:
        if p not in keys:
            diag.err("config", "pinnedFields 里的 %r 不在 schema.fields 的 key 里"
                               "（现有：%s）——精简条按 key 从状态仓取值，取不到就整项不渲染，"
                               "实机现象是那一项凭空消失。修法：改成已有 key，或在 schema.fields 里补上。"
                     % (p, keys))


# hostId 是会派生 `-pin` / `-chr` 的配置基名。最终 DOM id 上限 64，后缀各占 4 字符，
# 因此配置基名总长最多 60；字符集仍取 HTML id、CSS 选择器与 JS 字符串无需转义的交集。
HOST_ID_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,59}$")


def check_host_id(host_id, diag):
    """hostId 字符集校验。不合法时报错并回落默认，绝不把脏值拼进 HTML/CSS。

    🚨 它同时出现在两个注入面：
      1) `<div id="…">`（hud_host_html）—— 含引号/尖括号可以闭合属性甚至开新标签；
      2) core.js / ui.js 的 `#…` 与属性选择器 —— 含空格或 `]` 会让选择器整条失效
         （静默：宿主找不到，功能栏什么都不出现）。
    """
    if not isinstance(host_id, str) or not HOST_ID_RE.match(host_id):
        diag.err("config", "hostId %r 不合法：需匹配 %s（首字符为字母，其后字母/数字/_/-，"
                           "配置基名最长 60；基座会追加 -pin/-chr，使最终 DOM id 仍不超过 64）。"
                           "它会同时进入 <div id=…> 与宿主查找逻辑——含引号尖括号可闭合属性，"
                           "含空格或 ] 会让选择器失效。已回落默认 \"sbk-hud\"。"
                 % (host_id, HOST_ID_RE.pattern))
        return "sbk-hud"
    return host_id


# chrome 入口形态。dock = 侧边图标导轨（默认）；bar = 旧的功能栏内按钮排。
#
# ⚠ 边界：config 只表达【单入口的基础设置】这一种常见情形（一枚图标 → 阅读设置抽屉）。
#   多页签、气泡面、导航栏分页那套富形态需要 pane 内容（DOM 节点或工厂函数），
#   JSON 配置表达不了 —— 那条路是作者自己写一条只放 <script> 的规则、直接调
#   SBK.ui.dock({tabs:[…]})。方法论与选型规则见 references/beautify/sandbox-kit.md。
CHROME_KEYS = {"form", "side", "icon", "label", "dockLabel", "hoverOpen", "settings"}
CHROME_FORMS = ("dock", "bar")
CHROME_SIDES = ("left", "right")
# 与 sbk/ui-icon.js 的 ICONS 表逐字对齐。写错图标名运行时会告警并回落 gear，
# 但生成期就拦住更省事（真机上没有控制台，只有开 ?sdkDebug=1 才看得见告警）。
CHROME_ICONS = ("gear", "wrench", "tools", "sliders", "map", "book", "spark", "dots")


def normalize_chrome(raw, diag):
    """chrome 入口形态校验。返回 {} 表示作者没配（运行时取默认 dock）。

    🚨 这里不做「静默丢弃未知键」：把 form 拼错成 forms 的后果是入口形态悄悄回到
       旧 bar 形态，而作者以为自己已经切成 dock —— 与本轮要修的观感问题正面冲突，
       故未知键一律 WARN 点名。
    """
    if raw is None or raw == "":
        return {}
    if not isinstance(raw, dict):
        diag.err("config.chrome", "chrome 必须是对象（可含 %s），当前 %r。"
                 % (sorted(CHROME_KEYS), raw))
        return {}
    out, unknown = {}, sorted(k for k in raw if k not in CHROME_KEYS)
    if unknown:
        diag.warn("config.chrome", "未知键 %s 会被忽略；合法键为 %s。"
                                   "拼错 form 的表现是入口静默回到旧 bar 形态。"
                  % (unknown, sorted(CHROME_KEYS)))
    form = raw.get("form")
    if form is not None:
        if form in CHROME_FORMS:
            out["form"] = form
        else:
            diag.err("config.chrome", "form 只能是 %s，当前 %r。dock 是侧边图标导轨，"
                                      "bar 是旧的功能栏内按钮排。" % (list(CHROME_FORMS), form))
    side = raw.get("side")
    if side is not None:
        if side in CHROME_SIDES:
            out["side"] = side
        else:
            diag.err("config.chrome", "side 只能是 %s，当前 %r。" % (list(CHROME_SIDES), side))
    icon = raw.get("icon")
    if icon is not None:
        if icon in CHROME_ICONS:
            out["icon"] = icon
        else:
            diag.err("config.chrome", "icon 只能是 %s，当前 %r。运行时会回落成 gear 并只在 "
                                      "?sdkDebug=1 里留一行告警，故在生成期直接拦住。"
                     % (list(CHROME_ICONS), icon))
    for k in ("label", "dockLabel"):
        v = raw.get(k)
        if v is None:
            continue
        if not isinstance(v, str) or not v.strip():
            diag.err("config.chrome", "%s 必须是非空字符串，当前 %r。" % (k, v))
        elif len(v) > 6:
            # 文案只进 title 悬浮提示，但过长的 title 在窄屏上会截断得莫名其妙。
            diag.err("config.chrome", "%s 最长 6 字，当前 %d 字（%r）。" % (k, len(v), v))
        else:
            out[k] = v
    for k in ("hoverOpen", "settings"):
        v = raw.get(k)
        if v is None:
            continue
        if not isinstance(v, bool):
            diag.err("config.chrome", "%s 必须是布尔值，当前 %r。" % (k, v))
        else:
            out[k] = v
    return out


# hud.js 真实支持的 schema type。九个数据类型 + 版面项 section（1.0 十种），
# 本轮按美化决策「控件范围」补三种纯展示项：time / summary / turn。
# 🚨 未知 type 在 hud.js 里走 `TYPES[type] || TYPES.text` 静默回落成 text ——
#    多实体表渲染不出来却不报错，极难排查，故生成期直接 ERROR。
SCHEMA_TYPES = ("bar", "num", "text", "tags", "entities", "path", "level", "stats",
                "kvlist", "section", "time", "summary", "turn",
                "rating", "meter", "detail",
                "hero", "gauge", "quote", "choices", "grid", "checklist")
SCHEMA_SKINS = ("glass", "velvet", "editorial", "cyber", "rpg", "minimal")
SCHEMA_KEYS = {"skin", "title", "collapsible", "collapsed", "gaugeLayout", "extra", "fields", "rows"}
SCHEMA_TONES = ("hp", "mp", "sp", "xp", "love", "warn", "danger", "info")
RATING_ICONS = ("star", "heart", "dot")

# 与 sbk/ui-icon.js 49 枚图标逐字对齐，供 components.*.tab.icon 与 phone 子应用 icon 静态门禁使用。
UI_ICONS = (
    "gear", "wrench", "tools", "sliders", "map", "book", "spark", "dots",
    "heart", "user", "users", "bag", "music", "mute", "eye", "eye-off",
    "clock", "list", "choice", "search", "back", "close", "check", "alert",
    "star", "chat", "image", "dice",
    "download", "refresh", "send", "up", "down", "next",
    "phone", "cart", "wallet", "news", "play", "pause",
    "prev", "skip", "shuffle", "repeat", "plus", "minus", "signal", "wifi", "battery",
)

CHOICES_KEYS = {"tag", "title", "layout", "sendMode", "collapsible", "collapsed", "dock", "groups", "appendSeparator"}
COMPONENT_KEYS = ("splash", "wizard", "roster", "mods", "gallery", "ledger", "codex", "map", "inject", "phone", "feedback", "stage", "bubble")
COMPONENT_FLAG_KEYS = ("feedback", "stage", "bubble")


def _check_keys(obj, valid, where, diag, typos=None):
    """检查未知键：命中已知高频拼写错误直接 ERROR，其余未知键 WARN 并附合法键表。"""
    typos = typos or {}
    other = []
    for k in sorted(obj.keys()):
        if k in valid:
            continue
        if k in typos:
            diag.err(where, "未知键 %r（疑似拼写/键名误用，应为 %s）；合法键：%s。"
                     % (k, typos[k], sorted(valid)))
        else:
            other.append(k)
    if other:
        diag.warn(where, "未知键 %s 会被运行时静默忽略；合法键：%s。" % (other, sorted(valid)))


def _check_bool(obj, key, where, diag):
    if key in obj and obj[key] is not None and not isinstance(obj[key], bool):
        diag.err(where, "%s 必须是布尔值，当前 %r。" % (key, obj[key]))


def _check_str(obj, key, where, diag, non_empty=False):
    if key not in obj or obj[key] is None:
        return
    v = obj[key]
    if not isinstance(v, str) or (non_empty and not v.strip()):
        diag.err(where, "%s 必须是%s字符串，当前 %r。" % (key, "非空" if non_empty else "", v))


def _check_enum(obj, key, choices_vals, where, diag):
    if key not in obj or obj[key] is None:
        return
    if obj[key] not in choices_vals:
        diag.err(where, "%s 只能是 %s，当前 %r。" % (key, list(choices_vals), obj[key]))


def _validate_tab(tab, where, diag, allow_false=False, wizard_mode=False):
    if tab is None:
        return
    if allow_false and tab is False:
        return
    if not isinstance(tab, dict):
        diag.err(where, "tab 必须是对象%s，当前 %r。" % ("（或 false）" if allow_false else "", tab))
        return
    valid = {"icon", "label"} if wizard_mode else {"icon", "label", "surface", "width"}
    _check_keys(tab, valid, where, diag, {"title": "label", "name": "label", "mode": "surface"})
    _check_str(tab, "label", where, diag, non_empty=True)
    if "icon" in tab and tab["icon"] is not None:
        if not isinstance(tab["icon"], str) or tab["icon"] not in UI_ICONS:
            diag.err(where, "icon %r 不受支持（运行时会回落 gear）；合法图标：%s。" % (tab["icon"], list(UI_ICONS)))
    if not wizard_mode:
        _check_enum(tab, "surface", ("drawer", "bubble"), where, diag)
        if "width" in tab and tab["width"] is not None:
            if not isinstance(tab["width"], (str, int, float)) or isinstance(tab["width"], bool):
                diag.err(where, "width 必须是字符串或数字，当前 %r。" % (tab["width"],))


def normalize_choices(raw, diag):
    """顶层 choices 配置校验，消灭 sendMode/layout 拼错导致的静默回落。"""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        diag.err("config.choices", "choices 必须是对象（可含 %s），当前 %r。" % (sorted(CHOICES_KEYS), raw))
        return None
    _check_keys(raw, CHOICES_KEYS, "config.choices", diag, {
        "mode": "sendMode",
        "style": "layout",
        "items": "（选项正文由 <选项> / [选项] 块提供，不写在 choices 配置中）",
    })
    _check_str(raw, "tag", "config.choices", diag, non_empty=True)
    _check_str(raw, "title", "config.choices", diag)
    _check_enum(raw, "layout", ("list", "grid"), "config.choices", diag)
    _check_enum(raw, "sendMode", ("draft", "append", "confirm"), "config.choices", diag)
    _check_bool(raw, "collapsible", "config.choices", diag)
    _check_bool(raw, "collapsed", "config.choices", diag)
    _check_bool(raw, "dock", "config.choices", diag)
    _check_str(raw, "appendSeparator", "config.choices", diag)
    if "groups" in raw and raw["groups"] is not None:
        if not isinstance(raw["groups"], list) or not raw["groups"]:
            diag.err("config.choices", "groups 必须是非空数组（标签字符串或 {tag, label?, tone?}）。")
        else:
            for idx, item in enumerate(raw["groups"]):
                if isinstance(item, str):
                    if not item.strip():
                        diag.err("config.choices.groups[%d]" % idx, "分组标签不能为空。")
                elif isinstance(item, dict):
                    _check_str(item, "tag", "config.choices.groups[%d]" % idx, diag, non_empty=True)
                    _check_str(item, "label", "config.choices.groups[%d]" % idx, diag)
                else:
                    diag.err("config.choices.groups[%d]" % idx, "分组项必须是字符串或对象。")
    return raw


def _validate_splash(sp, diag, where="config.components.splash", standalone=True):
    if not isinstance(sp, dict):
        diag.err(where, "splash 必须是对象。")
        return
    valid = {"eyebrow", "title", "subtitle", "lines", "prompt", "effect", "ctaLabel", "skipLabel", "duration", "onceKey", "dismissOnBackdrop"}
    if standalone:
        valid.update({"autoOpen", "tab"})
    _check_keys(sp, valid, where, diag, {
        "ms": "duration", "timeout": "duration", "text": "lines",
        "skip": "skipLabel", "cta": "ctaLabel", "fx": "effect",
    })
    for k in ("eyebrow", "title", "subtitle", "prompt", "ctaLabel", "skipLabel", "onceKey"):
        _check_str(sp, k, where, diag)
    _check_enum(sp, "effect", ("none", "dust", "helix", "stars", "rings"), where, diag)
    if "lines" in sp and sp["lines"] is not None:
        if not isinstance(sp["lines"], list) or not all(isinstance(x, str) for x in sp["lines"]):
            diag.err(where, "lines 必须是字符串数组。")
    if "duration" in sp and sp["duration"] is not None:
        dur = sp["duration"]
        if isinstance(dur, bool) or not isinstance(dur, (int, float)) or dur < 0:
            diag.err(where, "duration 必须是数字（0 或 600..15000 毫秒），当前 %r。" % (dur,))
        elif 0 < dur < 600 or dur > 15000:
            diag.warn(where, "duration=%r 超出 600..15000 毫秒范围，运行时会夹取到区间内。" % (dur,))
    _check_bool(sp, "dismissOnBackdrop", where, diag)
    if standalone:
        _check_bool(sp, "autoOpen", where, diag)
        if sp.get("tab") is not True:
            _validate_tab(sp.get("tab"), where + ".tab", diag, allow_false=True, wizard_mode=True)


def _validate_wizard_field(f, fw, diag):
    if not isinstance(f, dict):
        diag.err(fw, "字段必须是对象。")
        return
    field_types = ("text", "number", "textarea", "pills", "cards", "toggles")
    _check_keys(f, {
        "id", "label", "hint", "tip", "type", "placeholder", "default",
        "multiple", "max", "min", "random", "namePool", "randomMin", "randomMax",
        "unit", "filterBy", "section", "showWhen", "options",
    }, fw, diag, {
        "key": "id", "name": "id", "show": "showWhen", "when": "showWhen",
        "condition": "showWhen", "choices": "options", "items": "options", "multi": "multiple",
    })
    if not isinstance(f.get("id"), str) or not f["id"].strip():
        diag.err(fw, "缺少必填非空字符串 id。")
    for k in ("label", "hint", "tip", "placeholder", "unit", "filterBy", "section"):
        _check_str(f, k, fw, diag)
    _check_enum(f, "type", field_types, fw, diag)
    _check_bool(f, "multiple", fw, diag)
    _check_bool(f, "random", fw, diag)
    if "namePool" in f and f["namePool"] is not None:
        if not isinstance(f["namePool"], list) or not all(isinstance(x, str) for x in f["namePool"]):
            diag.err(fw, "namePool 必须是字符串数组。")
    for nk in ("min", "randomMin", "randomMax"):
        if nk in f and f[nk] is not None and (isinstance(f[nk], bool) or not isinstance(f[nk], (int, float))):
            diag.err(fw, "%s 必须是数字，当前 %r。" % (nk, f[nk]))
    if "max" in f and f["max"] is not None:
        if isinstance(f["max"], bool) or not isinstance(f["max"], (int, float)) or f["max"] <= 0:
            diag.err(fw, "max 必须是正数，当前 %r。" % (f["max"],))
    if "showWhen" in f and f["showWhen"] is not None and not isinstance(f["showWhen"], dict):
        diag.err(fw, "showWhen 必须是对象（{field, eq} 或 {字段id: 值}）。")
    fty = f.get("type") or "text"
    opts = f.get("options")
    if fty in ("pills", "cards", "toggles"):
        if not isinstance(opts, list) or not opts:
            diag.err(fw, "type=%r 需要非空 options 数组。" % fty)
        else:
            for oi, op in enumerate(opts):
                ow = "%s.options[%d]" % (fw, oi)
                if isinstance(op, str):
                    continue
                if not isinstance(op, dict):
                    diag.err(ow, "选项必须是字符串或对象。")
                    continue
                _check_keys(op, {
                    "id", "label", "desc", "tip", "tag", "tone", "parent", "bind",
                    "input", "inputPlaceholder", "exclusiveGroup",
                }, ow, diag, {
                    "value": "id", "name": "label", "description": "desc",
                    "badge": "tag", "exclusive": "exclusiveGroup", "mutex": "exclusiveGroup",
                })
                if not (isinstance(op.get("id"), str) and op["id"].strip()) and not (isinstance(op.get("label"), str) and op["label"].strip()):
                    diag.err(ow, "选项至少需要非空 id 或 label。")
                _check_str(op, "tip", ow, diag)
                _check_str(op, "inputPlaceholder", ow, diag)
                _check_enum(op, "tone", ("accent", "love", "warn", "danger", "info", "ok"), ow, diag)
                _check_enum(op, "input", ("text", "longtext", "textarea"), ow, diag)
                if "parent" in op and op["parent"] is not None:
                    pr = op["parent"]
                    if not (isinstance(pr, str) or (isinstance(pr, list) and all(isinstance(x, str) for x in pr))):
                        diag.err(ow, "parent 必须是字符串或字符串数组。")
                if "bind" in op and op["bind"] is not None and not isinstance(op["bind"], dict):
                    diag.err(ow, "bind 必须是键值对对象。")


def _validate_wizard(w, diag):
    where = "config.components.wizard"
    if not isinstance(w, dict):
        diag.err(where, "wizard 必须是对象。")
        return
    _check_keys(w, {
        "title", "subtitle", "storeKey", "autoOpen", "layout", "finishLabel", "resetLabel",
        "doneTitle", "promptHeader", "promptFooter", "randomAll", "liveOutput",
        "splash", "headerFields", "steps", "fields", "tab",
    }, where, diag, {
        "autoStart": "autoOpen",
        "intro": "splash",
        "pages": "steps",
        "buttonLabel": "tab.label",
        "finishText": "finishLabel",
    })
    for k in ("title", "subtitle", "storeKey", "finishLabel", "resetLabel", "doneTitle", "promptHeader", "promptFooter"):
        _check_str(w, k, where, diag)
    _check_enum(w, "layout", ("steps", "sheet"), where, diag)
    for bk in ("autoOpen", "randomAll", "liveOutput"):
        _check_bool(w, bk, where, diag)
    _validate_tab(w.get("tab"), where + ".tab", diag, allow_false=True, wizard_mode=True)

    if w.get("splash") is not None:
        _validate_splash(w.get("splash"), diag, where + ".splash", standalone=False)

    hfields = w.get("headerFields")
    if hfields is not None:
        if not isinstance(hfields, list):
            diag.err(where, "headerFields 必须是字段数组。")
        else:
            for hi, hf in enumerate(hfields):
                _validate_wizard_field(hf, "%s.headerFields[%d]" % (where, hi), diag)

    steps = w.get("steps")
    fields = w.get("fields")
    has_steps = isinstance(steps, list) and len(steps) > 0
    has_fields = isinstance(fields, list) and len(fields) > 0
    if not has_steps and not has_fields:
        diag.err(where, "steps 必须是非空数组（否则向导无内容可渲染；单页流模式可改为提供非空 fields）。")
        return
    if steps is not None:
        if not isinstance(steps, list) or not steps:
            diag.err(where, "steps 必须是非空数组（否则向导无内容可渲染）。")
        else:
            for si, st in enumerate(steps):
                stw = "%s.steps[%d]" % (where, si)
                if not isinstance(st, dict):
                    diag.err(stw, "每步必须是对象（{title, fields}）。")
                    continue
                _check_keys(st, {"title", "fields"}, stw, diag, {"name": "title", "label": "title", "items": "fields"})
                _check_str(st, "title", stw, diag)
                flds = st.get("fields")
                if not isinstance(flds, list) or not flds:
                    diag.err(stw, "fields 必须是非空数组。")
                    continue
                for fi, f in enumerate(flds):
                    _validate_wizard_field(f, "%s.fields[%d]" % (stw, fi), diag)
    if fields is not None:
        if not isinstance(fields, list) or not fields:
            diag.err(where, "fields 必须是非空数组。")
        else:
            for fi, f in enumerate(fields):
                _validate_wizard_field(f, "%s.fields[%d]" % (where, fi), diag)


def _validate_roster(r, diag):
    where = "config.components.roster"
    if not isinstance(r, dict):
        diag.err(where, "roster 必须是对象。")
        return
    _check_keys(r, {"storeKey", "portraits", "pools", "summonModes", "initial", "autoCapture", "autoPortrait", "autoPortraitType", "tab"}, where, diag, {
        "npcs": "initial",
        "characters": "initial",
        "items": "initial",
        "list": "initial",
        "avatars": "portraits",
        "modes": "summonModes",
        "pool": "pools",
    })
    _check_str(r, "storeKey", where, diag)
    _check_bool(r, "autoCapture", where, diag)
    _check_bool(r, "autoPortrait", where, diag)
    _check_str(r, "autoPortraitType", where, diag)
    _validate_tab(r.get("tab"), where + ".tab", diag)
    if "portraits" in r and r["portraits"] is not None:
        ps = r["portraits"]
        if isinstance(ps, str):
            pass  # 已展开的 {{assetGroup?:...}} JSON 串或空串
        elif isinstance(ps, list):
            for i, p in enumerate(ps):
                pw = "%s.portraits[%d]" % (where, i)
                if not isinstance(p, dict) or not (isinstance(p.get("src"), str) and p["src"].strip()):
                    diag.err(pw, "立绘项必须是含非空 src 的对象（{name?, src}）。")
        else:
            diag.err(where, "portraits 必须是立绘对象数组或 {{assetGroup?:组key}} 展开串。")
    if "pools" in r and r["pools"] is not None:
        pl = r["pools"]
        pw = where + ".pools"
        if not isinstance(pl, dict):
            diag.err(pw, "pools 必须是对象。")
        else:
            valid_pools = {"surnames", "givenNames", "names", "roles", "traits", "types"}
            _check_keys(pl, valid_pools, pw, diag, {"genders": "types", "jobs": "roles", "personalities": "traits"})
            for k in valid_pools:
                if k in pl and pl[k] is not None:
                    if not isinstance(pl[k], list) or not all(isinstance(x, str) for x in pl[k]):
                        diag.err(pw, "%s 必须是字符串数组。" % k)
    if "summonModes" in r and r["summonModes"] is not None:
        sm = r["summonModes"]
        if not isinstance(sm, list) or not all(isinstance(x, str) and x.strip() for x in sm):
            diag.err(where, "summonModes 必须是非空字符串数组。")
    if "initial" in r and r["initial"] is not None:
        ini = r["initial"]
        if not isinstance(ini, list):
            diag.err(where, "initial 必须是角色对象数组。")
        else:
            for i, c in enumerate(ini):
                cw = "%s.initial[%d]" % (where, i)
                if not isinstance(c, dict):
                    diag.err(cw, "角色项必须是对象。")
                    continue
                _check_keys(c, {"id", "name", "type", "age", "role", "trait", "favor", "note", "portrait"}, cw, diag, {
                    "avatar": "portrait",
                    "image": "portrait",
                    "gender": "type",
                    "desc": "trait",
                    "affection": "favor",
                })
                if not isinstance(c.get("name"), str) or not c["name"].strip():
                    diag.err(cw, "角色项缺少必填非空字符串 name。")


def _validate_mods(m, diag):
    where = "config.components.mods"
    if not isinstance(m, dict):
        diag.err(where, "mods 必须是对象。")
        return
    _check_keys(m, {"storeKey", "items", "allowCustom", "customPlaceholder", "syncHeader", "tab"}, where, diag, {
        "mods": "items",
        "entries": "items",
        "list": "items",
        "rules": "items",
        "custom": "allowCustom",
    })
    for k in ("storeKey", "customPlaceholder", "syncHeader"):
        _check_str(m, k, where, diag)
    _check_bool(m, "allowCustom", where, diag)
    _validate_tab(m.get("tab"), where + ".tab", diag)
    items = m.get("items")
    if not isinstance(items, list) or not items:
        diag.err(where, "items 必须是非空数组。")
        return
    for i, it in enumerate(items):
        iw = "%s.items[%d]" % (where, i)
        if not isinstance(it, dict):
            diag.err(iw, "Mod 项必须是对象。")
            continue
        _check_keys(it, {"id", "label", "desc", "tag", "group", "exclusiveGroup", "default"}, iw, diag, {
            "name": "label",
            "description": "desc",
            "category": "group",
            "exclusive": "exclusiveGroup",
            "enabled": "default",
        })
        if not (isinstance(it.get("id"), str) and it["id"].strip()) and not (isinstance(it.get("label"), str) and it["label"].strip()):
            diag.err(iw, "Mod 项至少需要非空 id 或 label。")
        _check_bool(it, "default", iw, diag)


def _validate_gallery_entry(it, iw, diag):
    if not isinstance(it, dict):
        diag.err(iw, "画廊项必须是对象。")
        return
    _check_keys(it, {
        "id", "name", "title", "src", "image", "cover", "images", "category", "tags",
        "caption", "note", "desc", "locked", "lockedHint",
    }, iw, diag, {"url": "src", "hint": "lockedHint"})
    _check_str(it, "cover", iw, diag)
    _check_bool(it, "locked", iw, diag)
    imgs = it.get("images")
    if imgs is not None:
        if not isinstance(imgs, list) or not imgs:
            diag.err(iw, "images 必须是非空图片 URL 或对象数组。")
        else:
            for si, im in enumerate(imgs):
                sw = "%s.images[%d]" % (iw, si)
                if isinstance(im, str):
                    if not im.strip():
                        diag.err(sw, "图片地址不能为空。")
                    continue
                if not isinstance(im, dict):
                    diag.err(sw, "相册图片必须是字符串或对象。")
                    continue
                _check_keys(im, {"src", "image", "name", "title", "caption", "note", "desc"}, sw, diag, {"url": "src"})
                if not (isinstance(im.get("src"), str) and im["src"].strip()) and not (isinstance(im.get("image"), str) and im["image"].strip()):
                    diag.err(sw, "相册图片缺少非空 src 或 image。")


def _validate_gallery(g, diag):
    where = "config.components.gallery"
    if not isinstance(g, dict):
        diag.err(where, "gallery 必须是对象。")
        return
    _check_keys(g, {"items", "albums", "tab"}, where, diag, {
        "entries": "items",
        "images": "items",
        "list": "items",
        "cgs": "items",
    })
    _validate_tab(g.get("tab"), where + ".tab", diag)
    items = g.get("items")
    albums = g.get("albums")
    has_items = isinstance(items, str) or (isinstance(items, list) and len(items) > 0)
    has_albums = isinstance(albums, list) and len(albums) > 0
    if not has_items and not has_albums:
        diag.err(where, "items 必须是非空数组或 {{assetGroup?:组key}} 展开串（或配置非空 albums 数组）。")
        return
    if isinstance(items, list):
        for i, it in enumerate(items):
            _validate_gallery_entry(it, "%s.items[%d]" % (where, i), diag)
    if albums is not None:
        if not isinstance(albums, list) or not albums:
            diag.err(where, "albums 必须是非空数组。")
        else:
            for i, al in enumerate(albums):
                _validate_gallery_entry(al, "%s.albums[%d]" % (where, i), diag)


def _validate_ledger(l, diag):
    where = "config.components.ledger"
    if not isinstance(l, dict):
        diag.err(where, "ledger 必须是对象。")
        return
    _check_keys(l, {
        "defaultTab", "itemsLabel", "relationsLabel", "questsLabel",
        "items", "relations", "quests", "tab",
    }, where, diag, {
        "tabDefault": "defaultTab",
        "inventory": "items",
        "bag": "items",
        "npcs": "relations",
        "tasks": "quests",
    })
    _check_enum(l, "defaultTab", ("items", "relations", "quests"), where, diag)
    for k in ("itemsLabel", "relationsLabel", "questsLabel"):
        _check_str(l, k, where, diag)
    _validate_tab(l.get("tab"), where + ".tab", diag)
    if "items" in l and l["items"] is not None:
        if not isinstance(l["items"], list):
            diag.err(where, "items 必须是数组。")
        else:
            for i, it in enumerate(l["items"]):
                iw = "%s.items[%d]" % (where, i)
                if not isinstance(it, dict):
                    diag.err(iw, "物品项必须是对象。")
                    continue
                _check_keys(it, {"name", "qty", "desc", "usable", "actionLabel", "useText"}, iw, diag, {
                    "count": "qty",
                    "description": "desc",
                })
                if not isinstance(it.get("name"), str) or not it["name"].strip():
                    diag.err(iw, "物品项缺少必填非空字符串 name。")
                _check_bool(it, "usable", iw, diag)
    if "relations" in l and l["relations"] is not None:
        if not isinstance(l["relations"], list):
            diag.err(where, "relations 必须是数组。")
        else:
            for i, r in enumerate(l["relations"]):
                rw = "%s.relations[%d]" % (where, i)
                if not isinstance(r, dict):
                    diag.err(rw, "关系项必须是对象。")
                    continue
                _check_keys(r, {"name", "value", "max", "stage", "note"}, rw, diag, {
                    "favor": "value",
                    "desc": "note",
                })
                if not isinstance(r.get("name"), str) or not r["name"].strip():
                    diag.err(rw, "关系项缺少必填非空字符串 name。")
    if "quests" in l and l["quests"] is not None:
        if not isinstance(l["quests"], list):
            diag.err(where, "quests 必须是数组。")
        else:
            for i, q in enumerate(l["quests"]):
                qw = "%s.quests[%d]" % (where, i)
                if not isinstance(q, dict):
                    diag.err(qw, "任务项必须是对象。")
                    continue
                _check_keys(q, {"title", "name", "desc", "status"}, qw, diag, {"state": "status", "description": "desc"})
                if not (isinstance(q.get("title"), str) and q["title"].strip()) and not (isinstance(q.get("name"), str) and q["name"].strip()):
                    diag.err(qw, "任务项缺少必填非空字符串 title。")
                _check_enum(q, "status", ("active", "done", "fail"), qw, diag)


def _validate_codex(c, diag):
    where = "config.components.codex"
    if not isinstance(c, dict):
        diag.err(where, "codex 必须是对象。")
        return
    _check_keys(c, {"entries", "layout", "searchable", "searchPlaceholder", "filterable", "detail", "tab"}, where, diag, {
        "items": "entries",
        "list": "entries",
        "search": "searchable",
        "filter": "filterable",
    })
    _check_enum(c, "layout", ("single", "double", "nav", "swipe"), where, diag)
    for k in ("searchable", "filterable", "detail"):
        _check_bool(c, k, where, diag)
    _check_str(c, "searchPlaceholder", where, diag)
    _validate_tab(c.get("tab"), where + ".tab", diag)
    entries = c.get("entries")
    if not isinstance(entries, list) or not entries:
        diag.err(where, "entries 必须是非空数组（注意键名是 entries 而非 items）。")
        return
    for i, e in enumerate(entries):
        ew = "%s.entries[%d]" % (where, i)
        if not isinstance(e, dict):
            diag.err(ew, "图鉴词条必须是对象。")
            continue
        _check_keys(e, {
            "id", "name", "desc", "bio", "detail", "category", "tags",
            "image", "meta", "locked", "lockedName", "lockedHint",
        }, ew, diag, {"title": "name", "src": "image", "content": "detail"})
        if not isinstance(e.get("name"), str) or not e["name"].strip():
            diag.err(ew, "图鉴词条缺少必填非空字符串 name。")
        _check_bool(e, "locked", ew, diag)
        if "tags" in e and e["tags"] is not None and not isinstance(e["tags"], list):
            diag.err(ew, "tags 必须是字符串数组。")
        if "meta" in e and e["meta"] is not None and not isinstance(e["meta"], dict):
            diag.err(ew, "meta 必须是键值对象。")


def _validate_marks(marks, where, diag, depth=0):
    if depth > 6:
        diag.warn(where, "子地图嵌套层数超过 6 层，请检查是否存在循环。")
        return
    if not isinstance(marks, list):
        diag.err(where, "marks 必须是标点对象数组。")
        return
    for i, mk in enumerate(marks):
        mw = "%s[%d]" % (where, i)
        if not isinstance(mk, dict):
            diag.err(mw, "标点必须是对象。")
            continue
        _check_keys(mk, {
            "name", "x", "y", "desc", "icon", "badge", "tone", "actionLabel", "map", "marks",
        }, mw, diag, {
            "label": "name",
            "title": "name",
            "submap": "map",
            "children": "marks",
            "markers": "marks",
        })
        if not isinstance(mk.get("name"), str) or not mk["name"].strip():
            diag.err(mw, "标点缺少必填非空字符串 name。")
        for coord in ("x", "y"):
            v = mk.get(coord)
            if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float))):
                diag.err(mw, "%s 必须是 0..100 的百分比数字，当前 %r。" % (coord, v))
            elif isinstance(v, (int, float)) and (v < 0 or v > 100):
                diag.warn(mw, "%s=%r 超出 0..100%% 范围，标点可能落在地图外。" % (coord, v))
        _check_enum(mk, "tone", ("warn", "love"), mw, diag)
        if "marks" in mk and mk["marks"] is not None:
            _validate_marks(mk["marks"], mw + ".marks", diag, depth + 1)


def _validate_map(mp, diag):
    where = "config.components.map"
    if not isinstance(mp, dict):
        diag.err(where, "map 必须是对象。")
        return
    _check_keys(mp, {
        "kind", "title", "src", "marks", "rows", "here", "height", "wheel", "showWhere", "actionLabel", "tab",
    }, where, diag, {
        "markers": "marks",
        "pins": "marks",
        "points": "marks",
        "image": "src",
        "grid": "rows",
        "current": "here",
    })
    _check_enum(mp, "kind", ("image", "grid"), where, diag)
    for k in ("title", "src", "here", "height", "actionLabel"):
        _check_str(mp, k, where, diag)
    _check_bool(mp, "wheel", where, diag)
    _check_bool(mp, "showWhere", where, diag)
    _validate_tab(mp.get("tab"), where + ".tab", diag)
    kind = mp.get("kind") or ("grid" if mp.get("rows") is not None else "image")
    if kind == "grid":
        rows = mp.get("rows")
        if not isinstance(rows, list) or not rows:
            diag.err(where, "kind=grid 需要非空 rows 数组。")
    else:
        if not mp.get("src"):
            diag.warn(where, "kind=image 未提供 src 底图 URL，运行时只会渲染标点并打 SBK.warn。")
        if "marks" in mp and mp["marks"] is not None:
            _validate_marks(mp["marks"], where + ".marks", diag)


def _validate_inject(inj, diag):
    where = "config.components.inject"
    if not isinstance(inj, dict):
        diag.err(where, "inject 必须是对象。")
        return
    _check_keys(inj, {
        "enabled", "text", "position", "separator", "maxLength", "auto",
        "label", "note", "placeholder", "presets", "tab",
    }, where, diag, {
        "default": "enabled",
        "on": "enabled",
        "pos": "position",
        "sep": "separator",
        "max": "maxLength",
    })
    _check_bool(inj, "enabled", where, diag)
    _check_bool(inj, "auto", where, diag)
    _check_enum(inj, "position", ("prefix", "suffix"), where, diag)
    for k in ("text", "separator", "label", "note", "placeholder"):
        _check_str(inj, k, where, diag)
    if "maxLength" in inj and inj["maxLength"] is not None:
        ml = inj["maxLength"]
        if isinstance(ml, bool) or not isinstance(ml, (int, float)) or ml <= 0:
            diag.err(where, "maxLength 必须是正数，当前 %r。" % (ml,))
    _validate_tab(inj.get("tab"), where + ".tab", diag)
    if "presets" in inj and inj["presets"] is not None:
        prs = inj["presets"]
        if not isinstance(prs, list):
            diag.err(where, "presets 必须是数组（[{label?, text}]）。")
        else:
            for i, pr in enumerate(prs):
                pw = "%s.presets[%d]" % (where, i)
                if not isinstance(pr, dict):
                    diag.err(pw, "预设项必须是对象（{label?, text}）。")
                    continue
                _check_keys(pr, {"label", "text"}, pw, diag, {"name": "label", "value": "text", "content": "text"})
                if not isinstance(pr.get("text"), str) or not pr["text"].strip():
                    diag.err(pw, "预设项缺少必填非空字符串 text。")


def _validate_phone_app_head(cfg, where, diag):
    _check_str(cfg, "title", where, diag)
    if "icon" in cfg and cfg["icon"] is not None:
        if not isinstance(cfg["icon"], str) or cfg["icon"] not in UI_ICONS:
            diag.err(where, "icon %r 不受支持；合法图标：%s。" % (cfg["icon"], list(UI_ICONS)))


def _validate_phone(ph, diag):
    where = "config.components.phone"
    if not isinstance(ph, dict):
        diag.err(where, "phone 必须是对象。")
        return
    _check_keys(ph, {
        "storeKey", "time", "date", "weather", "wallpaper", "currency",
        "decimals", "appOrder", "messagePrefix", "apps", "tab",
    }, where, diag, {
        "prefix": "messagePrefix",
        "order": "appOrder",
    })
    for k in ("storeKey", "time", "date", "weather", "wallpaper", "currency", "messagePrefix"):
        _check_str(ph, k, where, diag)
    if "decimals" in ph and ph["decimals"] is not None:
        dec = ph["decimals"]
        if isinstance(dec, bool) or not isinstance(dec, int) or dec < 0 or dec > 4:
            diag.err(where, "decimals 必须是 0..4 的整数，当前 %r。" % (dec,))
    if "appOrder" in ph and ph["appOrder"] is not None:
        ao = ph["appOrder"]
        if not isinstance(ao, list) or not all(isinstance(x, str) and x.strip() for x in ao):
            diag.err(where, "appOrder 必须是非空字符串数组。")
    _validate_tab(ph.get("tab"), where + ".tab", diag, allow_false=True, wizard_mode=True)

    apps = ph.get("apps")
    if not isinstance(apps, dict) or not apps:
        diag.err(where, "apps 必须是非空对象（支持 chat/music/shop/wallet/news/gallery）。")
        return
    valid_apps = {"chat", "music", "shop", "wallet", "news", "gallery"}
    _check_keys(apps, valid_apps, where + ".apps", diag, {
        "contacts": "chat",
        "messages": "chat",
        "store": "shop",
        "photos": "gallery",
        "player": "music",
    })
    for app_id, val in apps.items():
        if app_id not in valid_apps:
            continue
        aw = "%s.apps.%s" % (where, app_id)
        if not isinstance(val, dict):
            diag.err(aw, "%s 子应用配置必须是对象。" % app_id)
            continue
        _validate_phone_app_head(val, aw, diag)
        if app_id == "chat":
            _check_keys(val, {"title", "icon", "contacts", "messages"}, aw, diag)
            if "contacts" in val and val["contacts"] is not None:
                if not isinstance(val["contacts"], list):
                    diag.err(aw, "contacts 必须是数组。")
                else:
                    for i, c in enumerate(val["contacts"]):
                        cw = "%s.contacts[%d]" % (aw, i)
                        if not isinstance(c, dict):
                            diag.err(cw, "联系人项必须是对象。")
                            continue
                        _check_keys(c, {"id", "name", "avatar", "role", "relation", "bio", "tags", "unread"}, cw, diag, {
                            "image": "avatar",
                            "desc": "bio",
                        })
                        if not (isinstance(c.get("name"), str) and c["name"].strip()) and not (isinstance(c.get("id"), str) and c["id"].strip()):
                            diag.err(cw, "联系人至少需要非空 name 或 id。")
                        for sk in ("id", "name", "avatar", "role", "relation", "bio"):
                            _check_str(c, sk, cw, diag)
                        if "tags" in c and c["tags"] is not None:
                            if not isinstance(c["tags"], list) or not all(isinstance(x, str) for x in c["tags"]):
                                diag.err(cw, "tags 必须是字符串数组。")
                        if "unread" in c and c["unread"] is not None:
                            u = c["unread"]
                            if not (isinstance(u, bool) or (isinstance(u, (int, float)) and u >= 0)):
                                diag.err(cw, "unread 必须是布尔值或非负数。")
            if "messages" in val and val["messages"] is not None:
                if not isinstance(val["messages"], list):
                    diag.err(aw, "messages 必须是数组。")
                else:
                    for i, m in enumerate(val["messages"]):
                        mw = "%s.messages[%d]" % (aw, i)
                        if not isinstance(m, dict):
                            diag.err(mw, "消息项必须是对象。")
                            continue
                        _check_keys(m, {"contact", "side", "text", "time"}, mw, diag, {
                            "from": "contact",
                            "sender": "contact",
                            "content": "text",
                        })
                        _check_str(m, "contact", mw, diag, non_empty=True)
                        _check_str(m, "text", mw, diag)
                        _check_str(m, "side", mw, diag)
                        _check_str(m, "time", mw, diag)
        elif app_id == "music":
            _check_keys(val, {"title", "icon", "tracks"}, aw, diag, {"songs": "tracks", "list": "tracks"})
            if "tracks" in val and val["tracks"] is not None:
                if not isinstance(val["tracks"], list):
                    diag.err(aw, "tracks 必须是数组。")
                else:
                    for i, tr in enumerate(val["tracks"]):
                        tw = "%s.tracks[%d]" % (aw, i)
                        if not isinstance(tr, dict):
                            diag.err(tw, "曲目项必须是对象。")
                            continue
                        _check_keys(tr, {"title", "artist", "duration", "cover", "audio", "src"}, tw, diag, {
                            "name": "title",
                            "url": "audio",
                            "image": "cover",
                        })
                        if not isinstance(tr.get("title"), str) or not tr["title"].strip():
                            diag.err(tw, "曲目缺少必填非空字符串 title。")
                        for sk in ("title", "artist", "duration", "cover", "audio", "src"):
                            _check_str(tr, sk, tw, diag)
        elif app_id == "shop":
            _check_keys(val, {"title", "icon", "currency", "items"}, aw, diag, {"goods": "items", "products": "items"})
            _check_str(val, "currency", aw, diag)
            if "items" in val and val["items"] is not None:
                if not isinstance(val["items"], list):
                    diag.err(aw, "items 必须是数组。")
                else:
                    for i, it in enumerate(val["items"]):
                        iw = "%s.items[%d]" % (aw, i)
                        if not isinstance(it, dict):
                            diag.err(iw, "商品项必须是对象。")
                            continue
                        _check_keys(it, {"id", "name", "desc", "price", "category", "icon"}, iw, diag, {
                            "title": "name",
                            "description": "desc",
                        })
                        if not isinstance(it.get("name"), str) or not it["name"].strip():
                            diag.err(iw, "商品缺少必填非空字符串 name。")
                        for sk in ("id", "name", "desc", "category"):
                            _check_str(it, sk, iw, diag)
                        pr = it.get("price")
                        if pr is not None and (isinstance(pr, bool) or not isinstance(pr, (int, float)) or pr < 0):
                            diag.err(iw, "商品 price 必须是非负数字，当前 %r。" % (pr,))
                        if "icon" in it and it["icon"] is not None:
                            if not isinstance(it["icon"], str) or it["icon"] not in UI_ICONS:
                                diag.err(iw, "商品 icon %r 不受支持；合法图标：%s。" % (it["icon"], list(UI_ICONS)))
        elif app_id == "wallet":
            _check_keys(val, {"title", "icon", "currency", "balance", "orders"}, aw, diag)
            _check_str(val, "currency", aw, diag)
            if "balance" in val and val["balance"] is not None:
                bal = val["balance"]
                if isinstance(bal, bool) or not isinstance(bal, (int, float)):
                    diag.err(aw, "balance 必须是数字，当前 %r。" % (bal,))
            if "orders" in val and val["orders"] is not None:
                if not isinstance(val["orders"], list):
                    diag.err(aw, "orders 必须是数组。")
                else:
                    for i, od in enumerate(val["orders"]):
                        ow = "%s.orders[%d]" % (aw, i)
                        if not isinstance(od, dict):
                            diag.err(ow, "订单项必须是对象。")
                            continue
                        _check_keys(od, {"time", "total", "title", "items"}, ow, diag)
        elif app_id == "news":
            _check_keys(val, {"title", "icon", "items"}, aw, diag, {"articles": "items", "list": "items"})
            if "items" in val and val["items"] is not None:
                if not isinstance(val["items"], list):
                    diag.err(aw, "items 必须是数组。")
                else:
                    for i, nw in enumerate(val["items"]):
                        nw_w = "%s.items[%d]" % (aw, i)
                        if not isinstance(nw, dict):
                            diag.err(nw_w, "资讯项必须是对象。")
                            continue
                        _check_keys(nw, {"id", "title", "category", "source", "date", "body", "comments"}, nw_w, diag, {
                            "name": "title",
                            "content": "body",
                            "text": "body",
                        })
                        if not isinstance(nw.get("title"), str) or not nw["title"].strip():
                            diag.err(nw_w, "资讯缺少必填非空字符串 title。")
                        for sk in ("id", "title", "category", "source", "date", "body"):
                            _check_str(nw, sk, nw_w, diag)
                        if "comments" in nw and nw["comments"] is not None:
                            if not isinstance(nw["comments"], list):
                                diag.err(nw_w, "comments 必须是数组。")
                            else:
                                for ci, cm in enumerate(nw["comments"]):
                                    cmw = "%s.comments[%d]" % (nw_w, ci)
                                    if not isinstance(cm, dict):
                                        diag.err(cmw, "评论项必须是对象。")
                                        continue
                                    _check_keys(cm, {"name", "text"}, cmw, diag, {"author": "name", "content": "text"})
        elif app_id == "gallery":
            _check_keys(val, {"title", "icon", "albums", "items"}, aw, diag, {
                "photos": "albums",
                "images": "items",
                "list": "items",
            })
            for gk in ("albums", "items"):
                if gk in val and val[gk] is not None:
                    if not isinstance(val[gk], list):
                        diag.err(aw, "%s 必须是数组。" % gk)
                    else:
                        for i, it in enumerate(val[gk]):
                            _validate_gallery_entry(it, "%s.%s[%d]" % (aw, gk, i), diag)


_COMPONENT_VALIDATORS = {
    "splash": _validate_splash,
    "wizard": _validate_wizard,
    "roster": _validate_roster,
    "mods": _validate_mods,
    "gallery": _validate_gallery,
    "ledger": _validate_ledger,
    "codex": _validate_codex,
    "map": _validate_map,
    "inject": _validate_inject,
    "phone": _validate_phone,
}

_COMPONENT_TYPOS = {
    "opening": "splash",
    "npc": "roster",
    "npcs": "roster",
    "characters": "roster",
    "mod": "mods",
    "cg": "gallery",
    "cgs": "gallery",
    "wiki": "codex",
    "encyclopedia": "codex",
    "bag": "ledger",
    "inventory": "ledger",
    "guide": "wizard",
    "intro": "wizard",
    "creator": "wizard",
    "toast": "feedback",
    "mobile": "phone",
    "terminal": "phone",
}


def normalize_components(raw, diag):
    """顶层 components 静态 Schema 校验：拦截未知组件键、常见拼错与缺必填项，避免运行时静默空白。"""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        diag.err("config.components", "components 必须是对象（合法组件：%s），当前 %r。"
                 % (list(COMPONENT_KEYS), raw))
        return None
    for k in sorted(raw.keys()):
        if k not in COMPONENT_KEYS:
            hint = "（应为 %r）" % _COMPONENT_TYPOS[k] if k in _COMPONENT_TYPOS else ""
            diag.err("config.components", "未知组件键 %r%s——运行时不会挂载该组件。合法组件：%s。"
                     % (k, hint, list(COMPONENT_KEYS)))
            continue
        v = raw[k]
        if v is None or v is False:
            continue
        if k in COMPONENT_FLAG_KEYS:
            if not isinstance(v, bool):
                diag.err("config.components." + k, "%s 是按需打包开关，只接受布尔值 true/false，当前 %r。" % (k, v))
            continue
        fn = _COMPONENT_VALIDATORS.get(k)
        if fn:
            fn(v, diag)
    return raw


def normalize_schema(schema, diag):
    """schema 校验 + 归一化。

    · 未知 type → ERROR（静默回落 text，是本轮要消灭的一类静默失效）
    · schema.persist → WARN 并【删除】：该字段属于废弃空契约（运行时既没有加载也没有保存）。
    """
    if not isinstance(schema, dict):
        diag.err("config", "schema 必须是对象。")
        return {}
    out = {k: v for k, v in schema.items()}
    if "persist" in out:
        diag.warn("schema", "schema.persist 是【假契约】，已丢弃（不会进 boot 载荷）。"
                            "运行时既没有加载也没有保存，更没有定义作用域——留着只会让人以为存档已生效。"
                            "确实要持久化请显式调 SBK.store.save()/load()。")
        out.pop("persist", None)
    _check_keys(out, SCHEMA_KEYS, "schema", diag, {"theme": "skin", "layout": "gaugeLayout"})
    if "skin" in out and out["skin"] is not None:
        if not isinstance(out["skin"], str) or out["skin"].strip().lower() not in SCHEMA_SKINS:
            diag.err("schema", "schema.skin %r 不受支持（运行时会回落 glass）；合法皮肤：%s。"
                     % (out["skin"], list(SCHEMA_SKINS)))
    _check_enum(out, "gaugeLayout", ("stack", "grid"), "schema", diag)
    _check_bool(out, "collapsible", "schema", diag)
    _check_bool(out, "collapsed", "schema", diag)
    _check_bool(out, "extra", "schema", diag)
    fields = out.get("fields")
    if fields is None:
        return out
    if not isinstance(fields, list):
        diag.err("schema", "schema.fields 必须是数组。")
        return out
    for i, f in enumerate(fields):
        if isinstance(f, str):
            continue
        if not isinstance(f, dict):
            diag.err("schema", "fields[%d] 必须是对象。" % i)
            continue
        t = f.get("type")
        if t is not None and t not in SCHEMA_TYPES:
            diag.err("schema", "fields[%d] 的 type %r 不受支持——hud.js 走 "
                               "`TYPES[type] || TYPES.text` 会【静默回落成 text】，"
                               "该项看着像渲染了其实结构全丢。合法 type：%s。"
                     % (i, t, list(SCHEMA_TYPES)))
        if "tone" in f and f["tone"] is not None and f["tone"] != "":
            if not isinstance(f["tone"], str) or f["tone"].lower() not in SCHEMA_TONES:
                diag.err("schema", "fields[%d] 的 tone %r 不受支持；合法 tone：%s。"
                         % (i, f["tone"], list(SCHEMA_TONES)))
        if t == "rating" and "icon" in f and f["icon"] is not None:
            if f["icon"] not in RATING_ICONS:
                diag.err("schema", "fields[%d]（rating）的 icon %r 不受支持；合法值：%s。"
                         % (i, f["icon"], list(RATING_ICONS)))
        if t == "choices":
            _check_enum(f, "layout", ("list", "grid"), "schema.fields[%d]" % i, diag)
            _check_enum(f, "sendMode", ("draft", "append", "confirm"), "schema.fields[%d]" % i, diag)
        if t == "grid" and (not isinstance(f.get("keys"), list) or not f["keys"]):
            diag.err("schema", "fields[%d]（grid）需要非空 keys 数组。" % i)
    return out


def load_host_styles(raw, base_dir, diag):
    """严格导入制作期宿主 CSS；过滤诊断或普通沙盒 CSS 都阻止文件进入产物。"""
    if raw is None:
        return []
    if not isinstance(raw, list):
        diag.block("hostStyles", "必须是 CSS 文件路径数组，路径相对配置文件目录。")
        return []
    if not raw:
        return []
    # Path containment must be reported even when the optional host-CSS parser
    # is unavailable: resolve every project-supplied path before importing it.
    resolved = {}
    for index, value in enumerate(raw):
        where = "hostStyles[%d]" % index
        if not isinstance(value, str) or not value.strip():
            diag.block(where, "每项必须是非空 CSS 文件路径字符串。")
            continue
        path = _safe_project_input(value, base_dir, diag, where,
                                   "宿主 CSS 文件", require_file=True)
        if path is not None:
            resolved[index] = path
    # 与预览使用同一保守解析器；不是绕过 iframe 的运行时通道。
    # 插件安装包里 build_sbk.py 与 sandbox_host_css.py 同在 lib/vendor/（包内没有
    # scripts/）；项目里的 build_sbk 则是独立副本。按模块实际所在目录找，别只猜目录名。
    here = Path(__file__).resolve()
    scripts = None
    for cand in (
        here.parent,                                                # 安装包 lib/vendor / 旧版 scripts 副本
        here.parents[2] / "scripts",                                # 同仓 scripts（旧布局）
        here.parents[3] / ".dsh/skills/tavern-mmd/scripts",         # 工作区技能脚本
    ):
        if (cand / "sandbox_host_css.py").is_file():
            scripts = cand
            break
    if scripts is None:
        diag.block("hostStyles", "找不到 sandbox_host_css.py（插件 lib/vendor 或工作区技能脚本目录）")
        return []
    if str(scripts) not in sys.path:
        sys.path.insert(0, str(scripts))
    from sandbox_host_css import extract_host_css

    loaded = []
    for index, value in enumerate(raw):
        where = "hostStyles[%d]" % index
        path = resolved.get(index)
        if path is None:
            continue
        try:
            source = path.read_text(encoding="utf-8-sig")
        except (OSError, UnicodeError, ValueError) as exc:
            diag.block(where, "无法读取 UTF-8 CSS 文件 %s：%s" % (path, exc))
            continue
        result = extract_host_css(source)
        for item in result["diagnostics"]:
            diag.block(where, "%s [%s] %s" % (value, item["code"], item["message"]))
        local = result["sandbox_css"].strip()
        if local:
            diag.block(where, "%s 含非宿主 CSS；hostStyles 只收精确开放 data-host 根，"
                           "沙盒样式请放在沙盒资源里。" % value)
        if result["diagnostics"] or local:
            continue
        entries = []
        for n, block in enumerate(result["rules"], 1):
            size = utf16_len(STYLE_WRAPPER % block)
            if size > MAX_SOURCE_RULE:
                diag.block(where, "%s 第 %d 个完整 CSS 规则含 style 包装后 %d UTF-16 单位 > %d；"
                               "请在源码中拆分规则，不能切断声明或提高门禁。"
                         % (value, n, size, MAX_SOURCE_RULE))
            entries.append({"name": "%s#%d" % (value, n), "raw": utf16_len(block),
                            "out": utf16_len(block), "text": block})
        if any(utf16_len(STYLE_WRAPPER % e["text"]) > MAX_SOURCE_RULE for e in entries):
            continue
        loaded.extend(entries)
    return loaded


def emit_host_style_rules(rid, loaded, threshold, diag):
    """只沿解析后的完整 CSS 规则边界拆条；@media 包装与内部规则一起保留。"""
    rules = []
    boxes = pack_by_file(loaded, threshold, STYLE_WRAPPER)
    for index, entries in enumerate(boxes, 1):
        name = "sbk-host-css" + ("-%d" % index if len(boxes) > 1 else "")
        body = STYLE_WRAPPER % "\n".join(e["text"] for e in entries)
        rules.append(_rule(rid, name, "{{%s}}" % name, body))
        rid -= 1
        if utf16_len(body) > threshold:
            diag.warn(name, "完整 CSS 规则 %d UTF-16 单位超过自定义拆条阈值 %d，"
                            "已独占一条，仍须通过固定 %d 门禁。"
                      % (utf16_len(body), threshold, MAX_SOURCE_RULE))
    return rules, rid


def normalize_config(raw, config_path, diag):
    if not isinstance(raw, dict):
        raise BuildError("配置顶层必须是 JSON 对象。")
    cfg = {k: v for k, v in raw.items() if not k.startswith("_")}
    # 关闭运行时只影响本次构建。保留源配置供重新开启，独立规则与宿主 CSS 仍走完整校验。
    if cfg.get("assets") is False:
        cfg["modes"] = dict.fromkeys(DEFAULT_MODES, False)
        for key in ("theme", "presets", "preset", "components", "choices", "chrome",
                    "pinnedFields", "schema", "hostId"):
            cfg.pop(key, None)
        cfg.setdefault("protocolTag", None)
        cfg.setdefault("statusbar", "")

    cv = cfg.get("chatVersion", 1)
    if cv != 1:
        diag.err("config", "chatVersion 必须为 1（沙盒模式由它开启），当前 %r。" % cv)
    pd = cfg.get("pageDepth", 2)
    if pd != 2:
        diag.err("config", "pageDepth 固定为 2，当前 %r。" % pd)

    markers = dict(DEFAULT_MARKERS)
    user_markers = cfg.get("markers") or {}
    if not isinstance(user_markers, dict):
        diag.err("config", "markers 必须是对象。")
        user_markers = {}
    markers.update({k: v for k, v in user_markers.items() if not k.startswith("_")})
    for k, v in markers.items():
        if not isinstance(v, str) or not v.strip():
            diag.err("config", "markers.%s 必须是非空字符串。" % k)

    modes, pins = normalize_modes(cfg, diag)

    # statusRenderer 是声明，不是渲染器：只决定 check_dual_mode 走哪条分支。
    renderer = cfg.get("statusRenderer", "sbk")
    if renderer not in ("sbk", "custom"):
        diag.err("config", "statusRenderer 只能是 \"sbk\"（SBK 自己渲染气泡内状态面板）或 "
                 "\"custom\"（卡自己渲染协议块），当前 %r；已按 \"sbk\" 处理。" % (renderer,))
        renderer = "sbk"

    base = Path(config_path).resolve().parent
    asset_dir = cfg.get("assetDir", "sbk")
    if not isinstance(asset_dir, str):
        diag.err("config", "assetDir 必须是字符串。")
        asset_dir = "sbk"
    adir = Path(asset_dir)
    if not adir.is_absolute():
        adir = base / adir
    # assetDir 是项目输入；解析 symlink 后必须留在 src 内。唯一例外是随插件
    # 分发的只读内置运行时 lib/vendor/sbk（PLUGIN_SBK_DIR）。
    checked_adir = _safe_project_input(asset_dir, base, diag, "config", "assetDir",
                                       roots=[PLUGIN_SBK_DIR], require_file=False)
    if checked_adir is None:
        adir = base / ".invalid-assetdir"
    else:
        adir = checked_adir

    scenes = cfg.get("sceneRules") or []
    if not isinstance(scenes, list):
        diag.err("config", "sceneRules 必须是数组。")
        scenes = []

    if "protocolTag" in cfg:
        raw_protocol_tag = cfg.get("protocolTag")
    else:
        raw_protocol_tag = "状态"
    if raw_protocol_tag is None:
        if modes.get("status") or modes.get("pinned"):
            diag.err("config", "protocolTag 设为 null（无文本状态协议）时不能同时开启 modes.status 或 modes.pinned。")
            protocol_tag = "状态"
        else:
            protocol_tag = None
    elif isinstance(raw_protocol_tag, str):
        protocol_tag = raw_protocol_tag.strip() or "状态"
    else:
        diag.err("config", "protocolTag 必须是非空字符串，或显式设为 null（声明无文本状态协议），当前 %r。" % (raw_protocol_tag,))
        protocol_tag = "状态"

    out = {
        "chatVersion": 1,
        "pageDepth": 2,
        # 不给 default：缺失必须报错，而不是静默变成空串
        "beginning": _need_str(cfg, "beginning", diag),
        "statusbar": _need_str(cfg, "statusbar", diag),
        "personality": cfg.get("personality") or "",
        "assetDir": adir,
        "srcDir": base,
        "hostStyleRules": load_host_styles(cfg.get("hostStyles"), base, diag),
        # 作者基线走与 theme.js 一致的 token/tune/危险值校验，再进 boot 信封。
        "theme": normalize_author_theme(cfg.get("theme") or {}, adir, diag),
        # 六维风格包源（路径数组或内联映射）→ 稍后由 build_presets 编译进 cfg["presets"]
        "presetSources": load_presets(cfg.get("presets"), base, diag),
        "preset": cfg.get("preset") or "",
        "modes": modes,
        # "sbk" | "custom"；custom 时 check_dual_mode 直接让位给卡侧渲染声明。
        "statusRenderer": renderer,
        "pinnedFields": pins,
        "schema": normalize_schema(cfg.get("schema") or {}, diag),
        "protocolTag": protocol_tag,
        "chrome": normalize_chrome(cfg.get("chrome"), diag),
        "choices": normalize_choices(cfg.get("choices"), diag),
        "components": normalize_components(cfg.get("components"), diag),
        "hostId": check_host_id(cfg.get("hostId") or "sbk-hud", diag),
        "markers": markers,
        "sceneRules": scenes,
        "idBase": cfg.get("idBase", -1),
        "splitThreshold": cfg.get("splitThreshold", DEFAULT_SPLIT_THRESHOLD),
        # 运行时白名单；None = 全量。类型/名字的合法性在 resolve_assets 里判定
        # （那里能拿到完整的 ASSET_ORDER，错误信息才带得上可用模块清单）。
        "assets": cfg.get("assets"),
    }
    th = out["splitThreshold"]
    if not isinstance(th, int) or th < 1000 or th > MAX_SOURCE_RULE:
        diag.err("config", "splitThreshold 必须是 1000..%d 的整数（固定安全上限不可调高），当前 %r。"
                 % (MAX_SOURCE_RULE, th))
        out["splitThreshold"] = DEFAULT_SPLIT_THRESHOLD
    if not isinstance(out["personality"], str):
        diag.err("config", "personality 必须是字符串。")
        out["personality"] = ""
    if not isinstance(out["idBase"], int) or out["idBase"] >= 0:
        diag.err("config", "idBase 必须是负整数（规则 id 为负数），当前 %r。" % out["idBase"])
        out["idBase"] = -1
    return out


# ---------------------------------------------------------------- 构建

def escape_js_regex(s):
    """按 JS 正则语法转义字面标记。

    不能直接用 Python 的 re.escape：它还会转义 `-` 等字符，而 `\\-` 在 JS 的 unicode 模式
    （`u` 标志）下是非法 IdentityEscape。这里只转义 JS 的 SyntaxCharacter 与 `/`。
    """
    return re.sub(r"([\^\$\\\.\*\+\?\(\)\[\]\{\}\|/])", r"\\\1", s)


def _rule(rid, name, marker, body):
    """每条规则恰好四键：id/scriptName/findRegex/replaceString，id 为负数。
    findRegex 统一 slash 形态（约定；裸字面量实机也生效）。
    marker 用正文里不会出现的字面标记，绝不用 /(?!)/ 这类零宽写法当"永不匹配"——那会
    触发 empty-match 撤销整条规则（§5.2）。"""
    return {
        "id": rid,
        "scriptName": name,
        "findRegex": "/" + escape_js_regex(marker) + "/",
        "replaceString": body,
    }


# ------------------------- 气泡面板接缝一致性（诊断分类名沿用 "双模一致性"，见下方 diag 调用）
# 实机缺陷：功能栏正常，但气泡里 [状态]…[/状态] 原样暴露给用户。
# 根因是气泡内状态面板需要【两样东西同时存在】，而生成器只读了其中一样：
#   1) modes.status=true —— 让 boot 调 SBK.ui.snapshot.auto(schema) 去订阅 mount/done；
#   2) 一条场景规则 —— 把 [状态]…[/状态] 换成带 hydrate 选择器类的外壳。
# hud.js 的 hydrate() 靠 SBK.dom.all(root, '.sbk-snap--raw') 找待升级节点：
# 少了那条外壳规则，hydrate() 永远找不到东西 → 气泡面板静默失效。
# 两样都缺时反而无害（气泡面板干脆没开），所以必须做【双向】一致性校验。

HYDRATE_CLASS_FALLBACK = "sbk-snap--raw"
# hud-render.js（新拆分）或 hud.js（旧单文件兼容）里的升级选择器。
_HYDRATE_SELECTOR_RE = re.compile(
    r"""dom\.all\(\s*root\s*,\s*['"]\.([A-Za-z0-9_-]+)['"]""")


def hydrate_class(asset_dir, diag=None):
    """从 HUD 渲染模块读出升级选择器类名，不在生成器里复制真值。"""
    tried = []
    for name in ("hud-render.js", "hud.js"):
        p = Path(asset_dir) / name
        tried.append(str(p))
        if not p.is_file():
            continue
        m = _HYDRATE_SELECTOR_RE.search(p.read_text(encoding="utf-8"))
        if m:
            return m.group(1), True
    if diag is not None:
        diag.warn("双模一致性",
                  "没能从 HUD 渲染模块 %s 读出升级选择器（期望形如 "
                  "SBK.dom.all(root, '.%s')）——本次按常量 %r 校验；若类名已改，"
                  "请同步 _HYDRATE_SELECTOR_RE。"
                  % (" / ".join(tried), HYDRATE_CLASS_FALLBACK, HYDRATE_CLASS_FALLBACK))
    return HYDRATE_CLASS_FALLBACK, False


_BACKREF_RE = re.compile(r"\$(?:[1-9]|&|<[^>]+>)")
_CLASS_ATTR_RE = re.compile(r"""class\s*=\s*["']([^"']*)["']""")


def _class_tokens(rs):
    """取 replaceString 里所有 class 属性的类名 token 集合。

    必须按 token 比而不是按子串比：`class="sbk-snap--raw"` 的子串里含 `sbk-snap`，
    但 CSS 选择器 `.sbk-snap` 并不会命中它 —— 子串比会漏掉「缺基类」这种真缺陷。
    """
    toks = set()
    for m in _CLASS_ATTR_RE.finditer(rs):
        toks.update(m.group(1).split())
    return toks


def _shell_hint(cfg, cls):
    """给出可直接粘贴的修复样板：同时支持 XML <状态>…</状态> 与 [状态]…[/状态]。"""
    tag = cfg["protocolTag"]
    return ('sceneRules 里加一条：{"scriptName": "sbk-snap", "findRegex": '
            '"/[<\\\\[【]\\\\s*%s\\\\s*[>\\\\]】]([\\\\s\\\\S]*?)[<\\\\[【]\\\\s*[\\\\/／]\\\\s*%s\\\\s*[>\\\\]】]/g", '
            '"replaceString": "<div class=\\"sbk-snap sbk-card sbk-pre %s\\">$1</div>"}' % (tag, tag, cls))


def _dual_mode_on(cfg, diag, cls, base, shells, base_only):
    """modes.status=true：必须有一条产出 .<cls> 外壳的场景规则。"""
    if not shells:
        if base_only:
            # A2：排版类对了、升级类漏了。最阴的一种——外观像「渲染成卡片了」，
            # 但 hydrate() 的 SBK.dom.all(root,'.<cls>') 命中不到，结构化渲染永不接管。
            for label, _ in base_only:
                diag.err("双模一致性",
                         "modes.status 已开，场景规则 %r 的产物带了 .%s 但【缺 .%s】——"
                         "hud.js 的 hydrate() 正是靠 SBK.dom.all(root, '.%s') 找待升级节点，"
                         "少这个类 JS 升级永不触发，气泡里只会留一段纯文本。"
                         "修法：把 .%s 加进该规则根元素的 class（形如 "
                         "class=\"%s sbk-card sbk-pre %s\"）。"
                         % (label, base, cls, cls, cls, base, cls))
        else:
            # A1：两样只有一样。实机现象＝气泡里 [状态]…[/状态] 原样暴露给用户。
            diag.err("双模一致性",
                     "modes.status 已开，但 sceneRules 里没有任何一条产出 .%s 外壳的规则——"
                     "boot 会调 SBK.ui.snapshot.auto()，可 hydrate() 靠 "
                     "SBK.dom.all(root, '.%s') 找节点，永远找不到东西，状态面板静默失效："
                     "实机现象是气泡里 [%s]…[/%s] 原样暴露给用户。"
                     "修法：%s；或若本就不想要气泡内状态面板，把 modes.status 改成 false。"
                     % (cls, cls, cfg["protocolTag"], cfg["protocolTag"],
                        _shell_hint(cfg, cls)))
        return

    for label, sc in shells:
        rs, fr = sc["replaceString"], sc.get("findRegex")
        # A3：hydrate 读的是节点 textContent，壳里没有回填 → 拿到空串 → SBK.parse 解析不出
        # 字段，走「原样留着」兜底分支，等于白渲染一次。
        if not _BACKREF_RE.search(rs):
            diag.warn("双模一致性",
                      "场景规则 %r 产出了 .%s 外壳，但 replaceString 里没有 $1/$& 之类的回填——"
                      "hydrate() 读的是该节点的 textContent，壳内为空则解析不出任何字段，"
                      "会走「原样留着」的兜底分支。修法：壳内放 $1（且只放 $1，"
                      "别再套 <span>状态</span> 之类装饰，多出来的文字会被当成块体首行）。"
                      % (label, cls))
        # A4：改了 protocolTag 却忘了改外壳规则的匹配式 —— 规则装上了但永不命中。
        if isinstance(fr, str) and cfg["protocolTag"] not in fr:
            diag.warn("双模一致性",
                      "场景规则 %r 是 .%s 外壳，但它的 findRegex 里不含协议标签 %r——"
                      "改过 protocolTag 后忘了同步匹配式的话，这条规则永不命中，"
                      "气泡内状态面板（modes.status）一样不工作。"
                      "修法：把匹配式改成 /\\[%s\\]([\\s\\S]*?)\\[\\/%s\\]/"
                      "（方括号是正则元字符，必须转义）。"
                      % (label, cls, cfg["protocolTag"],
                         cfg["protocolTag"], cfg["protocolTag"]))


def _dual_mode_off(cfg, diag, cls, shells):
    """modes.status=false：不该有产出 .<cls> 外壳的规则（反向不一致）。"""
    # B1：规则把协议块换成了外壳，但 boot 不会调 snapshot.auto() → 没人订阅 mount/done →
    # hydrate() 一次都不跑，气泡里留一个永不升级的死壳（纯文本），且原始标记已被替换掉，
    # pinned 精简条从气泡文本兜底读取时也拿不到 [状态] 标记了。
    for label, _ in shells:
        diag.err("双模一致性",
                 "场景规则 %r 产出了 .%s 外壳，但 modes.status 是 false——"
                 "boot 不会调 SBK.ui.snapshot.auto()，没人订阅 mount/done，hydrate() 一次都不跑，"
                 "气泡里只会留一个永不升级的死壳。修法：把 modes.status 改成 true；"
                 "或删掉这条规则。" % (label, cls))


def _warn_no_data_outlet(cfg, diag):
    """B2：status 与 pinned 都关 → 协议块没有任何渲染出口。

    2.0 只看这两个：chrome 是入口按钮组，【不渲染业务数据】，开着也不构成出口。
    这不是「配置错」而是「基座白装」，故只告警不报错——允许有人只要主题/样式与入口。
    """
    if cfg.get("protocolTag") is None:
        diag.note("protocolTag=null：已显式声明无文本状态协议块，跳过数据出口检查。")
        return
    diag.warn("双模一致性",
              "modes.status 与 modes.pinned 双关——协议块 [%s]…[/%s] 没有任何渲染出口，"
              "状态数据整体不显示（基座只剩样式、主题与功能栏入口）。"
              "注意 modes.chrome 不算出口：它只放入口按钮，不渲染业务数据。"
              "若确实只想要样式请忽略；否则至少开 modes.status。"
              % (cfg["protocolTag"], cfg["protocolTag"]))


def check_dual_mode(cfg, diag, asset_dir=None, bundled=None):
    """气泡面板接缝一致性：modes.status 与「外壳场景规则」必须【同时】在或【同时】不在。

    函数名与诊断分类名沿用 1.0 的 dual_mode/「双模一致性」叫法（对外可见，不改）。
    bundled 是本次真正打包的模块名（None = 调用方未提供，视为全量）：按需装配可能把
    HUD 裁掉，而 status 的出口正好在 hud/hud-render 里，那种组合要单独提示。

    statusRenderer="custom" 时整块接缝检查让位：B1/B2 的前提是「hydrate 是唯一渲染者」，
    卡自己把协议块画成面板时该前提不成立。只按【声明】跳过，不猜哪条规则是自管外壳。

    返回诊断用的中间量 {cls, base, shells, baseOnly}，方便测试与 --verbose 复核。
    """
    snap_on = bool(cfg["modes"].get("status"))
    if (cfg.get("statusRenderer") or "sbk") == "custom":
        # 声明与开关必须互斥：两个渲染者写同一份状态块，实机就是两个面板。
        if snap_on:
            diag.err("双模一致性", "statusRenderer=custom 要求 modes.status=false"
                     "（否则 SBK hydrate 与卡侧渲染双写，同一条状态块会被画两遍）。")
            return {"cls": None, "base": None, "shells": [], "baseOnly": []}
        # 只按声明跳过：不猜哪条规则是「自管外壳」，只看有没有规则真的去匹配协议块。
        tag = cfg["protocolTag"]
        if tag is None:
            diag.note("statusRenderer=custom 且 protocolTag=null：已显式声明无文本状态协议块，跳过协议匹配检查。")
            return {"cls": None, "base": None, "shells": [], "baseOnly": []}
        hits = [sc for sc in cfg["sceneRules"]
                if isinstance(sc, dict) and isinstance(sc.get("findRegex"), str)
                and tag in sc["findRegex"]]
        if hits:
            diag.note("statusRenderer=custom：跳过 SBK 面板出口检查（%d 条规则匹配协议块）。"
                      % len(hits))
        else:
            diag.warn("双模一致性", "statusRenderer=custom，但没有任何场景规则匹配协议块 "
                      "<%s>…</%s>——协议块会原样留在正文里，没有渲染者。"
                      % (tag, tag))
        return {"cls": None, "base": None, "shells": [], "baseOnly": []}
    # 按需装配的新坑：status 开着，但 hud.js / hud-render.js 没打包 → SBK.ui.snapshot
    # 根本不存在，外壳规则再正确也不会被升级。这不是「外壳少了一条」而是「出口没装」。
    if snap_on and bundled is not None and not ({"hud.js", "hud-render.js"} & set(bundled)):
        diag.warn("双模一致性", "modes.status 已开，但本次装配没有打包 hud.js / hud-render.js"
                  "——SBK.ui.snapshot 不存在，sbk-boot 不会订阅 mount/done，气泡内状态面板"
                  "不会渲染。把这两个模块加进 assets，或关掉 modes.status。")
    # B2 与选择器无关，只看两个数据出口开关，故先判。chrome 不算出口。
    if not snap_on and not cfg["modes"].get("pinned"):
        _warn_no_data_outlet(cfg, diag)
    # 无可查对象时【不读 hud.js 也不告警】：status 关且没有任何场景规则 →
    # 气泡内面板干脆没开启，不存在「只开了一半」的不一致。
    scenes = [sc for sc in cfg["sceneRules"]
              if isinstance(sc, dict) and isinstance(sc.get("replaceString"), str)]
    if not snap_on and not scenes:
        return {"cls": None, "base": None, "shells": [], "baseOnly": []}

    if cfg.get("assets") is False:
        cls = HYDRATE_CLASS_FALLBACK
    else:
        cls, _ = hydrate_class(asset_dir if asset_dir is not None else cfg["assetDir"], diag)
    # 基类由升级类名推导（sbk-snap--raw → sbk-snap），同样不写死：
    # hud.js snapshot() 的根元素必须带基类，base.css 靠它重置 message-body 的
    # opacity/.white-space（硬约束 11），少了它排版必烂。
    base = cls.split("--")[0] if "--" in cls else "sbk-snap"
    shells, base_only = [], []
    for i, sc in enumerate(cfg["sceneRules"]):
        if not isinstance(sc, dict):
            continue
        rs = sc.get("replaceString")
        if not isinstance(rs, str):
            continue
        label = sc.get("scriptName") if isinstance(sc.get("scriptName"), str) \
            else "sceneRules[%d]" % i
        toks = _class_tokens(rs)
        if cls in toks:
            shells.append((label, sc))
        elif base in toks:
            base_only.append((label, sc))

    if snap_on:
        _dual_mode_on(cfg, diag, cls, base, shells, base_only)
    else:
        _dual_mode_off(cfg, diag, cls, shells)
    return {"cls": cls, "base": base,
            "shells": [n for n, _ in shells], "baseOnly": [n for n, _ in base_only]}


def build_runtime(cfg, diag, strip):
    adir, mk = cfg["assetDir"], cfg["markers"]

    # ---- 0. 运行时装配计划：assets 白名单 / auto 推导 ∪ 依赖闭包（省略 assets = 全量）----
    # 只决定「打包哪些模块」，不改变规则顺序、拆条边界或 18000 门禁：模块仍按 ASSET_ORDER
    # 装载、仍按完整 IIFE 边界装箱。
    plan = resolve_assets(cfg, diag)
    cfg["assetPlan"] = plan
    explicit = plan["explicit"]
    core_names = [n for n in plan["bundled"] if n in CORE_ASSETS]
    ui_names = [n for n in plan["bundled"] if n in UI_ASSETS]

    rules, assets_report = [], {}
    rid = cfg["idBase"]

    # ---- 1. sbk-css：【只装】base.css 骨架 ----
    # 单一运行时所有权：这里【不再】拼 config.theme 的永久覆写。
    #    1.0 把作者主题编译进这条静态规则，导致 prefs.enabled(false) 只清得掉 theme.js 的
    #    动态 <style>，静态覆写还在 → 「关闭美化＝完全跟随平台」不成立。
    #    作者基线现在走 boot 信封（theme_envelope）交给 theme.js，与 preset/overrides
    #    合成同一个 #sbk-theme-vars。动态阅读主题【只有一个写入者】，独立 hostStyles 由制作期配置管理。
    if plan["bundled"]:
        if not Path(adir).is_dir():
            diag.err("assets", "资源目录不存在：%s" % adir)
        css_src, loaded, _ = load_assets(adir, ("base.css",), diag, strip, project_root=cfg.get("srcDir"))
        assets_report["sbk-css"] = loaded
        rules.append(_rule(rid, "sbk-css", mk["css"], "<style>\n%s\n</style>" % css_src))
        rid -= 1

    # 制作期宿主皮肤独立成条，阅读主题的动态节点不拥有它。
    host_styles = cfg.get("hostStyleRules") or []
    if host_styles:
        host_rules, rid = emit_host_style_rules(rid, host_styles, cfg["splitThreshold"], diag)
        rules.extend(host_rules)
        assets_report["sbk-host-css"] = host_styles

    if not plan["bundled"]:
        diag.runtime = {"total": len(ASSET_ORDER), "explicit": True, "bundled": [],
                        "auto": [], "skipped": plan["skipped"]}
        diag.note("已关闭 SBK 运行时，仅输出项目场景规则和显式挂载的宿主 CSS。")
        return rules, assets_report, [], rid

    # ---- 1b. 风格包编译（进 boot 信封，不进 CSS）----
    cfg["presets"] = build_presets(cfg, diag)
    if cfg.get("preset") and cfg["preset"] not in cfg["presets"]:
        diag.err("config", "preset 默认包名 %r 不在已注册的风格包里（现有：%s）——"
                           "theme.js 的 apply() 只接受已注册的包名，实机会静默用「默认」"
                           "（即只有 author base，风格包等于没生效）。"
                 % (cfg["preset"], sorted(cfg["presets"])))

    threshold = cfg["splitThreshold"]
    layouts = []

    # ---- 2. sbk-core：内核/存储/编排/主题/设置，按完整模块边界自动装箱 ----
    _, core_loaded, _ = load_assets(adir, core_names, diag, strip, required=explicit, project_root=cfg.get("srcDir"))
    assets_report["sbk-core"] = core_loaded
    core_rules, rid, core_layout = emit_script_rules(
        rid, "sbk-core", mk["core"], core_loaded, threshold, diag, strip)
    rules.extend(core_rules)
    layouts.extend(core_layout)

    # ---- 3. sbk-ui：协议/HUD 渲染/UI kit/panel/stage，顺序不可变 ----
    _, ui_loaded, missing = load_assets(adir, ui_names, diag, strip, required=explicit, project_root=cfg.get("srcDir"))
    assets_report["sbk-ui"] = ui_loaded
    if ui_loaded:
        ui_rules, rid, ui_layout = emit_script_rules(
            rid, "sbk-ui", mk["ui"], ui_loaded, threshold, diag, strip)
        rules.extend(ui_rules)
        layouts.extend(ui_layout)
    elif not ui_names:
        # 白名单只列了内核模块：这是合法裁剪，不是「文件缺失」，故不按 WARN 报。
        diag.note("sbk-ui 规则已省略：本次装配没有任何 ui-* 模块。")
    elif not explicit:
        diag.warn("sbk-ui", "protocol.js/hud.js/ui.js 全部缺失——本条规则已省略（%s）。"
                  % "/".join(missing))

    # ---- 4. sbk-hud：功能栏宿主容器 HTML（chrome 与 pinned 共用一个宿主）----
    # 2.0：不再由已废除的 modes.hud 决定。chrome（入口按钮组）与 pinned（精简条）
    # 都挂在这个容器里，任一开启就必须产出它；两个都关则整条省略。
    need_host = cfg["modes"]["chrome"] or cfg["modes"]["pinned"]
    if need_host:
        rules.append(_rule(rid, "sbk-hud", mk["hud"], hud_host_html(cfg["hostId"])))
        rid -= 1
        # §5.6 功能栏静态：h_() 只在装载时跑一次，且其正则输入是 statusbar 字段自身。
        # 触发串不在 statusbar 里 → 宿主容器永远不出现 → chrome/pinned 全部失效。
        if mk["hud"] not in cfg["statusbar"]:
            on = [k for k in ("chrome", "pinned") if cfg["modes"][k]]
            diag.err("sbk-hud", "modes.%s 已启用，但 statusbar 字段里找不到触发串 %r——"
                     "功能栏正则的输入是 statusbar 自身（§5.6），宿主容器永远不会出现，"
                     "功能栏入口与精简条都不会渲染。" % ("/".join(on), mk["hud"]))

    # ---- 5. sbk-boot：启动调用，排最后确保内核已定义 ----
    rules.append(_rule(rid, "sbk-boot", mk["boot"], "<script>\n%s\n</script>"
                  % boot_script(cfg, diag, "protocol.js" in plan["bundled"], "theme.js" in plan["bundled"])))
    rid -= 1

    # ---- 5b. 声明式 choices 壳规则（modes.choices 开启且作者未手写 .sbk-choices--raw 规则时自动补齐）----
    if cfg["modes"].get("choices"):
        has_choices_shell = any(
            isinstance(sc, dict) and "sbk-choices--raw" in str(sc.get("replaceString") or "")
            for sc in cfg["sceneRules"]
        )
        if not has_choices_shell:
            ch_tag = str((cfg.get("choices") or {}).get("tag") or "选项").strip() or "选项"
            ch_esc = escape_js_regex(ch_tag)
            ch_re = "/[<\\[【]\\s*" + ch_esc + "\\s*[>\\]】]([\\s\\S]*?)[<\\[【]\\s*[\\/／]\\s*" + ch_esc + "\\s*[>\\]】]/g"
            rules.append({
                "id": rid,
                "scriptName": "sbk-choices",
                "findRegex": ch_re,
                "replaceString": '<div class="sbk-snap sbk-choices--raw">$1</div>'
            })
            rid -= 1

    # ---- 运行时装配记录：bundled / auto / skipped 进 diag，供报告与 --runtime-out ----
    # 只统计【真正打包进正则】的模块（文件缺失的已在上面报过 ERROR）。
    # 报告里是「说明」而不是 WARN：按需装配是正常配置，不是问题。
    loaded_names = [e["name"] for e in assets_report["sbk-core"]] + \
                   [e["name"] for e in assets_report["sbk-ui"]]
    skipped = [n for n in ASSET_ORDER if n not in loaded_names]
    diag.runtime = {
        "total": len(ASSET_ORDER),
        "explicit": bool(explicit),
        "bundled": loaded_names,
        "auto": [n for n in plan["auto"] if n in loaded_names],
        "skipped": skipped,
    }
    if explicit:
        diag.note("按需装配：bundled %d/%d, auto: %s, skipped: %s"
                  % (len(loaded_names), len(ASSET_ORDER),
                     ", ".join(diag.runtime["auto"]) or "无",
                     ", ".join(skipped) or "无"))
    else:
        diag.note("按需装配：bundled %d/%d（未配置 assets，默认全量）"
                  % (len(loaded_names), len(ASSET_ORDER)))

    return rules, assets_report, layouts, rid


def build(cfg, diag, strip=True):
    rules, assets_report, layouts, rid = build_runtime(cfg, diag, strip)

    # ---- 6+. 场景规则 ----
    for i, sc in enumerate(cfg["sceneRules"]):
        label = "sceneRules[%d]" % i
        if not isinstance(sc, dict):
            diag.err(label, "必须是对象。")
            continue
        name = sc.get("scriptName")
        fr = sc.get("findRegex")
        rs = sc.get("replaceString")
        if not isinstance(name, str) or not name.strip():
            diag.err(label, "scriptName 必须是非空字符串。")
            continue
        if not isinstance(fr, str) or not isinstance(rs, str):
            diag.err(label, "findRegex 与 replaceString 必须是字符串。")
            continue
        if name.startswith("__"):
            diag.err(label, "scriptName 以 __ 开头——worker 会整条丢弃（§5.6）。")
        rules.append({"id": rid, "scriptName": name, "findRegex": fr, "replaceString": rs})
        rid -= 1

    # ---- 8. 气泡面板接缝：modes.status 与外壳场景规则必须同时在/同时不在 ----
    # 放在场景规则装配之后：需要看全 cfg["sceneRules"] 才能判断外壳规则是否存在。
    # 结果只经 diag 上报，不塞进 assets_report——那个 dict 被 render_report 当
    # {规则名: [资源条目]} 遍历，塞异形值会让报告渲染崩。
    check_dual_mode(cfg, diag, cfg["assetDir"], bundled=diag.runtime["bundled"])

    return rules, assets_report, layouts


def validate_rules(rules, cfg, diag):
    """逐条跑全部校验，返回每条的度量。"""
    # regexList 上限 130 条
    if len(rules) > HARD["regexList"]:
        diag.err("rules", "共 %d 条 > 上限 %d 条（§6）。" % (len(rules), HARD["regexList"]))

    scene_meta = {}
    for i, sc in enumerate(cfg["sceneRules"]):
        if isinstance(sc, dict) and isinstance(sc.get("scriptName"), str):
            scene_meta[sc["scriptName"]] = sc

    # 输入文本长度：预算 = max(262144, 输入长度×4)。保守取 statusbar/beginning 里较短者，
    # 因为消息正文长度未知；用最小的输入长度得到最紧的预算 → 不会低估风险（§5.2）。
    input_len = max(1, min(utf16_len(cfg["statusbar"]) or 1, utf16_len(cfg["beginning"]) or 1))

    seen_ids, seen_names, metrics = set(), set(), []
    for r in rules:
        where = "规则[%s]" % r["scriptName"]
        if set(r.keys()) != {"id", "scriptName", "findRegex", "replaceString"}:
            diag.err(where, "必须恰好四键 id/scriptName/findRegex/replaceString，当前 %s。"
                     % sorted(r.keys()))
        if not isinstance(r["id"], int) or r["id"] >= 0:
            diag.err(where, "id 必须是负数，当前 %r。" % r["id"])
        if r["id"] in seen_ids:
            diag.err(where, "id %r 重复。" % r["id"])
        seen_ids.add(r["id"])
        if r["scriptName"] in seen_names:
            diag.warn(where, "scriptName 重复。")
        seen_names.add(r["scriptName"])

        check_lengths(r, diag, where)
        if utf16_len(r["replaceString"]) > MAX_SOURCE_RULE:
            diag.block(where, "replaceString %d 字符 > SBK 交付安全上限 %d。所有最终规则都必须留足"
                            "编辑器保存余量；资源脚本请拆完整 IIFE，boot/场景规则请拆配置或规则。"
                     % (utf16_len(r["replaceString"]), MAX_SOURCE_RULE))
        check_slash_form(r, diag, where)
        check_module_syntax(r["replaceString"], diag, where)
        check_csp(r["replaceString"], diag, where)
        check_sanitize(r["replaceString"], diag, where)
        meta = scene_meta.get(r["scriptName"], {})
        check_tags(r["replaceString"], diag, where,
                   allow_non_whitelist=bool(meta.get("allowNonWhitelistTags")))
        exp = meta.get("expectedMatches", 1)
        if not isinstance(exp, int) or exp < 1:
            exp = 1
        m = estimate_budget(r, input_len, exp, diag, where)
        m["scriptName"] = r["scriptName"]
        m["id"] = r["id"]
        m["nameLen"] = utf16_len(r["scriptName"])
        m["findLen"] = utf16_len(r["findRegex"])
        metrics.append(m)
    return metrics


def scene_dynamic_triggers(cfg, diag):
    """读取 sceneRules 的可选 dynamicTrigger 注记，返回规则名集合。

    注记只用于跳过“可见规则永远匹配不到”的 WARN；它不进入 regex_scripts，
    也不改变任何其他校验。空数组等同未标注。
    """
    names = set()
    for i, sc in enumerate(cfg.get("sceneRules") or []):
        if not isinstance(sc, dict) or "dynamicTrigger" not in sc:
            continue
        raw_name = sc.get("scriptName")
        name = raw_name if isinstance(raw_name, str) else ""
        where = "规则[%s]" % name if name.strip() else "sceneRules[%d]" % i
        value = sc.get("dynamicTrigger")
        if isinstance(value, str):
            values, single = [value], True
        elif isinstance(value, list):
            values, single = value, False
        else:
            diag.err(where, "dynamicTrigger 必须是字符串或字符串数组。")
            continue
        valid = True
        for j, item in enumerate(values):
            prefix = "dynamicTrigger " if single else "dynamicTrigger 第 %d 项" % (j + 1)
            if not isinstance(item, str):
                diag.err(where, prefix + "必须是字符串。")
                valid = False
            elif not item.strip():
                diag.err(where, prefix + "不能是空字符串。")
                valid = False
        if valid and values and name.strip():
            names.add(name)
    return names


def validate_top_level(doc, diag, dynamic_triggers=None):
    """顶层 6 键 + 长度硬限（§6）。"""
    keys = set(doc.keys())
    want = {"chatVersion", "pageDepth", "statusbar", "beginning", "personality", "regex_scripts"}
    if keys != want:
        diag.err("top", "顶层必须恰好 6 键 %s，当前 %s。" % (sorted(want), sorted(keys)))
    if utf16_len(doc["beginning"]) > HARD["beginning"]:
        diag.err("top", "beginning %d 字符 > 4000（§6；源码归一常量与 UI 计数器一致）。"
                 % utf16_len(doc["beginning"]))
    statusbar_chars = utf16_len(doc["statusbar"])
    if statusbar_chars > HARD["statusbar"]:
        diag.err("top", "statusbar %d/%d 字符，超出平台 §6 上限——超出的 {{token}} 规则不会挂载"
                         "（当前 %d 条规则）。请缩短占位符名（每省 1 字符可多放 1 个），"
                         "或让新规则由已有规则的 replaceString 链式触发。"
                 % (statusbar_chars, HARD["statusbar"], len(doc["regex_scripts"])))
    elif statusbar_chars >= HARD["statusbar"] - 10:
        diag.warn("top", "statusbar %d/%d 字符，余量 %d；每新增 1 条规则至少再占 5 字符（最短 {{a}}）。"
                 % (statusbar_chars, HARD["statusbar"], HARD["statusbar"] - statusbar_chars))
    # imageUrl 不是 6 键之一，但配置里若出现 URL 字段仍按 2048 硬限（§6）
    for m in re.finditer(r'"(?:imageUrl|avatarUrl)"\s*:\s*"([^"]*)"', json.dumps(doc, ensure_ascii=False)):
        if utf16_len(m.group(1)) > HARD["imageUrl"]:
            diag.err("top", "imageUrl %d 字符 > 2048（§6）。" % utf16_len(m.group(1)))
    # 可见内容规则的触发串必须能在 statusbar / beginning / 其他规则的 replaceString 里找到，
    # 否则页面上永远不出现（§5.6 功能栏正则输入是 statusbar 自身）。
    soup = [doc["statusbar"], doc["beginning"]] + [r["replaceString"] for r in doc["regex_scripts"]]
    for r in doc["regex_scripts"]:
        visible = re.sub(r"<(style|script)\b.*?</\1\s*>", "", r["replaceString"], flags=re.I | re.S).strip()
        if not visible:
            continue      # 纯 CSS/JS 规则：装卡即抽出，匹配式故意谁都不引用（§5.6）
        kind, body, flags = classify_pattern(r["findRegex"])
        if kind != "slash":
            continue
        others = [t for t in soup if t is not r["replaceString"]]
        # 真拿正则去搜，而不是抠字面量：形如 /\[状态\]([\s\S]*?)\[\/状态\]/ 的模式
        # 只有编译后才能确认它在 beginning 里命中。
        try:
            rx = _js_re_to_py(body, flags)
        except re.error:
            continue          # 编译不了就不猜，check_slash_form 已另行告警
        if any(rx.search(t) for t in others):
            continue
        if dynamic_triggers and r["scriptName"] in dynamic_triggers:
            continue      # 作者声明由模型在运行时产出触发串：只跳过这条 dead-rule WARN
        diag.warn("规则[%s]" % r["scriptName"],
                  "会产出可见内容，但匹配式 %s 在 statusbar / beginning / 其他规则的 "
                  "replaceString 里都匹配不到——页面上永远不会出现。"
                  "把触发串写进 statusbar 或 beginning（人设的输出约定也要对得上）。"
                  % r["findRegex"])


def assemble(cfg, rules):
    return {
        "chatVersion": 1,          # 必须 1：沙盒模式由它开启
        "pageDepth": 2,            # 固定 2
        "statusbar": cfg["statusbar"],
        "beginning": cfg["beginning"],
        "personality": cfg["personality"],
        "regex_scripts": rules,
    }


# ---------------------------------------------------------------- 报告

def render_report(doc, metrics, assets_report, diag, verbose=False):
    L = []
    L.append("=" * 72)
    L.append("SBK 构建报告")
    L.append("=" * 72)
    total_rules = len(doc["regex_scripts"])
    project_rules = getattr(diag, "project_rule_count", None)
    if isinstance(project_rules, int):
        project_rules = max(0, min(project_rules, total_rules))
        L.append("chatVersion=%s  pageDepth=%s  规则 %d 条（项目 %d / SBK 运行时 %d；上限 %d）"
                 % (doc["chatVersion"], doc["pageDepth"], total_rules,
                    project_rules, total_rules - project_rules, HARD["regexList"]))
    else:
        L.append("chatVersion=%s  pageDepth=%s  规则 %d 条（上限 %d）"
                 % (doc["chatVersion"], doc["pageDepth"], total_rules, HARD["regexList"]))
    L.append("statusbar %d/200  beginning %d/4000  personality %d 字符"
             % (utf16_len(doc["statusbar"]), utf16_len(doc["beginning"]), utf16_len(doc["personality"])))
    L.append("")
    L.append("%-4s %-14s %8s %8s %10s %10s" % ("id", "scriptName", "find", "replace", "估算输出", "预算"))
    L.append("-" * 72)
    for m in metrics:
        L.append("%-4s %-14s %8d %8d %10d %10d"
                 % (m["id"], m["scriptName"][:14], m["findLen"], m["replaceLen"],
                    m["estOutput"], m["budget"]))
    total = sum(m["replaceLen"] for m in metrics)
    L.append("-" * 72)
    L.append("replaceString 合计 %d 字符" % total)

    layouts = (assets_report or {}).get("__layout__") or []
    if layouts:
        L.append("")
        L.append("脚本拆条（按文件边界，顺序即装载顺序）：")
        L.append("  %-12s %-16s %7s  %s" % ("scriptName", "marker", "chars", "含源文件"))
        for it in layouts:
            L.append("  %-12s %-16s %7d  %s"
                     % (it["scriptName"], it["marker"], it["chars"], " + ".join(it["files"])))

    if verbose and assets_report:
        L.append("")
        L.append("资源合并明细（剥注释前 → 后）：")
        for rule_name, items in assets_report.items():
            if rule_name == "__layout__":
                continue
            for it in items:
                saved = it["raw"] - it["out"]
                pct = (saved * 100.0 / it["raw"]) if it["raw"] else 0
                L.append("  %-10s %-12s %6d → %6d  省 %d (%.1f%%)"
                         % (rule_name, it["name"], it["raw"], it["out"], saved, pct))

    if diag.notes:
        L.append("")
        L.append("说明 %d 条：" % len(diag.notes))
        for n in diag.notes:
            L.append("  · " + n)
    L.append("")
    L.append("WARN %d 条：" % len(diag.warns))
    for w in diag.warns:
        L.append("  ! " + w)
    L.append("ERROR %d 条：" % len(diag.errors))
    for e in diag.errors:
        L.append("  x " + e)
    L.append("")
    L.append("复核建议：python validate.py <out.json> --type regex --platform mmdsandbox")
    L.append("（长度门禁：name/regex 按 UI 显示值保守维护，content 按已确认编辑器 20000；"
             "所有生成脚本另受不可调高的 18000 最终门禁）")
    return "\n".join(L)


def check_split_base_markers(cfg, layouts, diag):
    """多箱时原始基名 marker 不再对应任何规则；残留在可见字段会原样泄漏。"""
    sources = [cfg.get("statusbar", ""), cfg.get("beginning", ""), cfg.get("personality", "")]
    sources.extend(sc.get("replaceString", "") for sc in cfg.get("sceneRules", []) if isinstance(sc, dict))
    for group, base in (("sbk-core", cfg["markers"]["core"]), ("sbk-ui", cfg["markers"]["ui"])):
        boxes = [it for it in layouts if it["scriptName"].startswith(group + "-")]
        if len(boxes) < 2 or not any(base in text for text in sources):
            continue
        diag.warn(group, "资源已拆成 %d 条，原始基名 marker %r 不再对应任何规则，却仍残留在"
                         "statusbar/beginning/personality/场景替换内容中，会原样显示。删除它；脚本/样式"
                         "模块装卡即抽出，不需要把生成后的 -N marker 写进正文。" % (len(boxes), base))


# ---------------------------------------------------------------- 编排

def build_document(config_path, strip=True, diag=None):
    """读配置 → 装配 → 校验。返回 (doc, metrics, assets_report, diag)。"""
    diag = diag or Diag()
    p = Path(config_path)
    if not p.is_file():
        raise BuildError("配置文件不存在：%s" % config_path)
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise BuildError("配置文件不是合法 JSON：%s" % exc)

    cfg = normalize_config(raw, p, diag)
    dynamic_triggers = scene_dynamic_triggers(cfg, diag)
    diag.project_rule_count = len(cfg.get("sceneRules") or [])
    rules, assets_report, layouts = build(cfg, diag, strip=strip)
    assets_report["__layout__"] = layouts
    check_split_base_markers(cfg, layouts, diag)
    doc = assemble(cfg, rules)
    metrics = validate_rules(rules, cfg, diag)
    validate_top_level(doc, diag, dynamic_triggers)

    # 产出必须能过 python -m json.tool：自检一次「序列化 → 回读 → 内容等价」
    text = dumps_sbk(doc)
    check_script_close(text, diag, "output")
    try:
        back = json.loads(text)
        if back != doc:
            diag.err("output", "序列化后回读与原始文档不等价——转义处理有误。")
    except (TypeError, ValueError) as exc:
        diag.err("output", "产出不是合法 JSON：%s" % exc)
    return doc, metrics, assets_report, diag


def main(argv=None):
    ap = argparse.ArgumentParser(
        prog="build_sbk.py",
        description="SBK 生成器：声明式 sbk.config.json → 可导入 MMD 创卡页的 6 键正则 JSON。",
        epilog="产出可再用 skill 校验器复核："
               "python validate.py <out.json> --type regex --platform mmdsandbox 。"
               "常规交付按 UI 显示值 name<=20 / regex<=1000 与已确认的 content<=20000 维护；"
               "生成脚本另受不可调高的 18000 最终门禁。",
        formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("config", help="sbk.config.json 路径")
    ap.add_argument("--out", required=True, help="输出 JSON 路径")
    ap.add_argument("--no-strip-comments", action="store_true",
                    help="不剥注释（默认剥：core+theme 带注释已逼近编辑器显示上限 20000）")
    ap.add_argument("--verbose", "-v", action="store_true", help="打印资源合并明细")
    ap.add_argument("--force", action="store_true", help="有普通 ERROR 仍写出（仅调试；不绕过宿主 CSS 校验及 18000 硬门禁）")
    ap.add_argument("--runtime-out", metavar="PATH",
                    help="把运行时装配清单（total/explicit/bundled/auto/skipped）写成 JSON，供工具层 inspect 读取")
    a = ap.parse_args(argv)

    try:
        doc, metrics, assets, diag = build_document(a.config, strip=not a.no_strip_comments)
    except BuildError as exc:
        sys.stderr.write("配置错误：%s\n" % exc)
        return 2

    print(render_report(doc, metrics, assets, diag, verbose=a.verbose))

    if diag.errors and (not a.force or diag.hard_errors):
        message = "宿主 CSS 校验及 18000 硬门禁不可通过 --force 绕过。" if diag.hard_errors else "修完重跑，或仅调试时加 --force 强制写出。"
        sys.stderr.write("\n有 %d 条 ERROR，未写出文件。%s\n" % (len(diag.errors), message))
        return 1

    out = Path(a.out)
    # 清单先写：它比正则小得多，先落盘不会出现「正则新了、清单还是上一版」的空窗。
    runtime_path = None
    if a.runtime_out:
        runtime_path = Path(a.runtime_out)
        try:
            if runtime_path.parent and str(runtime_path.parent) not in ("", "."):
                runtime_path.parent.mkdir(parents=True, exist_ok=True)
            with runtime_path.open("w", encoding="utf-8", newline="\n") as fh:
                fh.write(json.dumps(diag.runtime or {}, ensure_ascii=False, indent=2) + "\n")
        except OSError as exc:
            sys.stderr.write("写出运行时清单失败：%s\n" % exc)
            return 2
    try:
        if out.parent and str(out.parent) not in ("", "."):
            out.parent.mkdir(parents=True, exist_ok=True)
        with out.open("w", encoding="utf-8", newline="\n") as fh:
            fh.write(dumps_sbk(doc))
    except OSError as exc:
        sys.stderr.write("写出失败：%s\n" % exc)
        return 2
    print("\n已写出：%s（%d 字节）" % (out, out.stat().st_size))
    if runtime_path is not None:
        rt = diag.runtime or {}
        print("已写出运行时清单：%s（bundled %d/%d，auto %d 个）"
              % (runtime_path, len(rt.get("bundled") or []), len(ASSET_ORDER),
                 len(rt.get("auto") or [])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
