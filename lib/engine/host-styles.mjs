import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveInside, writeAtomic } from './fs-safe.mjs'
import { PLUGIN_ROOT, loadProject, readText, readJson } from './helpers.mjs'
import { hostCssProblems } from './rules.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const HOST_CONTRACT_FILE = path.join(HERE, '..', 'vendor', 'fixtures', 'mmdsandbox', 'host-contract.json')
const HOST_TEMPLATES_DIR = path.join(PLUGIN_ROOT, 'templates', 'host-styles')

const GROUP_DEFS = [
  { id: 'conversations', label: '会话管理', roots: ['conversations', 'conv-delete', 'conv-rename', 'conv-limit'] },
  { id: 'model-chat', label: '模型与对话设置', roots: ['models', 'model-setting', 'style', 'instructions', 'background', 'assistant-intro'] },
  { id: 'persona', label: '人设与补充设定', roots: ['persona', 'persona-confirm', 'extra'] },
  { id: 'messages', label: '消息与重置操作', roots: ['message-edit', 'message-delete', 'message-backtrack', 'reset'] },
  { id: 'share', label: '分享', roots: ['share-role', 'share-records'] },
  { id: 'summary', label: '总结记忆', roots: ['summary', 'summary-confirm'] }
]

const ROOT_NOTES = {
  'persona-confirm': '树外确认层，不继承 [data-host="persona"] 样式',
  'summary': '根直接挂在 .summary-sheet 上；正文编辑与添加锚点在根内',
  'summary-confirm': '树外确认层，涵盖删除/还原/档位/超限/提示词介绍/执行确认'
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const HOST_STYLE_REL_RE = /^styles\/[A-Za-z0-9._/-]+\.css$/
const ROOT_PREFIX_RE = /^\[data-host\s*=\s*(?:"([a-z-]+)"|'([a-z-]+)'|([a-z-]+))\]/
const BAD_DECL_VALUE_RE = /url\s*\(|expression\s*\(|javascript\s*:|@import/i

let cachedContract = null
export function loadHostContract() {
  if (cachedContract) return cachedContract
  const doc = JSON.parse(fs.readFileSync(HOST_CONTRACT_FILE, 'utf8'))
  cachedContract = doc
  return doc
}

export function hostStyleCatalog() {
  const contract = loadHostContract()
  const rootsMap = contract.roots || {}
  const groups = GROUP_DEFS.map((g) => ({
    id: g.id,
    label: g.label,
    roots: g.roots
      .filter((name) => Object.prototype.hasOwnProperty.call(rootsMap, name))
      .map((name) => ({
        name,
        title: String(rootsMap[name]),
        note: ROOT_NOTES[name] || undefined
      }))
  }))
  const roots = Object.entries(rootsMap).map(([name, title]) => ({
    name,
    title: String(title),
    note: ROOT_NOTES[name] || undefined
  }))
  return {
    ok: true,
    version: contract.version || '',
    totalRoots: roots.length,
    groups,
    roots,
    excluded: Array.isArray(contract.excluded) ? contract.excluded.slice() : [],
    documentedFilters: Array.isArray(contract.documentedFilters) ? contract.documentedFilters.slice() : [],
    templates: [
      { id: 'core', label: '核心常用版（9 根）', file: 'templates/host-styles/core.css' },
      { id: 'all', label: '完整分组版（21 根）', file: 'templates/host-styles/all-21.css' }
    ]
  }
}

function safeColor(value, fallback) {
  const text = String(value || '').trim()
  return HEX_COLOR_RE.test(text) ? text : fallback
}

function parseHexRgb(hex) {
  const clean = String(hex || '').replace(/^#/, '')
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16)
    ]
  }
  if (clean.length === 6 || clean.length === 8) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ]
  }
  return null
}

function toHexRgb(rgb) {
  return '#' + rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')
}

function mixHex(a, b, ratio, fallback) {
  const ra = parseHexRgb(a)
  const rb = parseHexRgb(b)
  if (!ra || !rb) return fallback
  const t = Math.max(0, Math.min(1, Number(ratio)))
  return toHexRgb([
    ra[0] + (rb[0] - ra[0]) * t,
    ra[1] + (rb[1] - ra[1]) * t,
    ra[2] + (rb[2] - ra[2]) * t
  ])
}

function hexLuminance(hex) {
  const rgb = parseHexRgb(hex)
  if (!rgb) return 0
  return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255
}

function projectPalette(project, mode = 'auto') {
  const wantLight = String(mode || 'auto').trim().toLowerCase() === 'light'
  const wantDark = String(mode || 'auto').trim().toLowerCase() === 'dark'
  const darkDefaults = {
    bg: '#121318',
    surface: '#1b1d24',
    text: '#eef0f5',
    border: '#323643',
    accent: safeColor(project && project.accent, '#8b5cf6')
  }
  const lightDefaults = {
    bg: '#f4f5f8',
    surface: '#ffffff',
    text: '#1f232b',
    border: '#d6dbe6',
    accent: safeColor(project && project.accent, '#6366f1')
  }
  const defaults = wantLight ? lightDefaults : darkDefaults
  if (!project) return defaults
  try {
    const cfg = readJson(path.join(project.dir, 'src', 'sbk.config.json'))
    const theme = cfg && cfg.theme
    if (theme && typeof theme === 'object') {
      const useLight = wantLight || (!wantDark && (theme.default === 'light' || (!theme.dark && !!theme.light)))
      const pick = useLight ? (theme.light || theme) : (theme.dark || theme)
      const base = useLight ? lightDefaults : darkDefaults
      if (pick && typeof pick === 'object') {
        return {
          bg: safeColor(pick.bg, base.bg),
          surface: safeColor(pick.surface || pick.panel, base.surface),
          text: safeColor(pick.text, base.text),
          muted: safeColor(pick.muted || pick.textMuted, ''),
          border: safeColor(pick.border, base.border),
          accent: safeColor(pick.accent || pick.primary, base.accent),
          cardBg: safeColor(pick.cardBg || pick.surfaceAlt || pick.card, ''),
          inputBg: safeColor(pick.inputBg, '')
        }
      }
    }
  } catch {}
  return defaults
}

export function renderHostStyleTemplate(preset = 'all', palette = {}) {
  const id = String(preset || 'all').trim().toLowerCase()
  if (id !== 'core' && id !== 'all') throw new Error('模板 preset 只能是 core 或 all')
  const file = path.join(HOST_TEMPLATES_DIR, id === 'core' ? 'core.css' : 'all-21.css')
  const raw = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const bg = safeColor(palette.bg, '#121318')
  const surface = safeColor(palette.surface, '#1b1d24')
  const text = safeColor(palette.text, '#eef0f5')
  const border = safeColor(palette.border, '#323643')
  const accent = safeColor(palette.accent, '#8b5cf6')
  const muted = safeColor(palette.muted, mixHex(text, surface, 0.42, '#9ca3af'))
  const cardBg = safeColor(palette.cardBg, mixHex(surface, bg, 0.5, bg))
  const inputBg = safeColor(palette.inputBg, bg)
  const accentText = safeColor(palette.accentText, hexLuminance(accent) > 0.72 ? '#111111' : '#ffffff')
  return raw
    .replace(/\{\{bg\}\}/g, bg)
    .replace(/\{\{surface\}\}/g, surface)
    .replace(/\{\{text\}\}/g, text)
    .replace(/\{\{muted\}\}/g, muted)
    .replace(/\{\{border\}\}/g, border)
    .replace(/\{\{accent\}\}/g, accent)
    .replace(/\{\{accentText\}\}/g, accentText)
    .replace(/\{\{cardBg\}\}/g, cardBg)
    .replace(/\{\{inputBg\}\}/g, inputBg)
}

function stripCommentsStrict(css) {
  const text = String(css || '')
  let out = ''
  let i = 0
  let quote = ''
  while (i < text.length) {
    const ch = text[i]
    if (quote) {
      out += ch
      if (ch === '\\' && i + 1 < text.length) {
        i += 1
        out += text[i]
      } else if (ch === quote) {
        quote = ''
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
      out += ch
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) throw new Error('未闭合 CSS 注释')
      i = end + 1
    } else {
      out += ch
    }
    i += 1
  }
  if (quote) throw new Error('未闭合 CSS 字符串')
  return out
}

function splitTopLevel(text, delimiter) {
  const out = []
  let quote = ''
  let escaped = false
  const stack = []
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (escaped) { escaped = false; continue }
    if (ch === '\\') { escaped = true; continue }
    if (quote) { if (ch === quote) quote = ''; continue }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[') stack.push(ch)
    else if (ch === ')' || ch === ']') {
      const expected = ch === ')' ? '(' : '['
      if (!stack.length || stack.pop() !== expected) throw new Error('不匹配的 CSS 括号')
    } else if (!stack.length && ch === delimiter) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  if (quote || stack.length || escaped) throw new Error('未闭合 CSS 字符串或括号')
  out.push(text.slice(start))
  return out
}

function parseRules(text) {
  const rules = []
  let quote = ''
  let escaped = false
  const stack = []
  let depth = 0
  let start = 0
  let open = -1
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (escaped) { escaped = false; continue }
    if (ch === '\\') { escaped = true; continue }
    if (quote) { if (ch === quote) quote = ''; continue }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[') stack.push(ch)
    else if (ch === ')' || ch === ']') {
      const expected = ch === ')' ? '(' : '['
      if (!stack.length || stack.pop() !== expected) throw new Error('不匹配的 CSS 括号')
    } else if (!stack.length) {
      if (ch === '{') {
        if (depth === 0) open = i
        depth += 1
      } else if (ch === '}') {
        depth -= 1
        if (depth < 0) throw new Error('多余的 CSS 闭合花括号')
        if (depth === 0) {
          rules.push({ head: text.slice(start, open).trim(), body: text.slice(open + 1, i), raw: text.slice(start, i + 1) })
          start = i + 1
          open = -1
        }
      } else if (ch === ';' && depth === 0) {
        rules.push({ head: text.slice(start, i + 1).trim(), body: null, raw: text.slice(start, i + 1) })
        start = i + 1
      }
    }
  }
  if (quote || stack.length || escaped) throw new Error('未闭合 CSS 字符串或括号')
  if (depth !== 0 || text.slice(start).trim()) throw new Error('不完整的 CSS 规则')
  return rules
}

/**
 * Validate standalone [data-host] host-style CSS against the same conservative
 * subset enforced by sandbox_host_css.py and build_sbk.py hostStyles.
 */
export function validateHostStyleCss(css, opts = {}) {
  const strictHostOnly = opts.strictHostOnly !== false
  const contract = loadHostContract()
  const allowed = new Set(Object.keys(contract.roots || {}))
  const excluded = new Set(Array.isArray(contract.excluded) ? contract.excluded : [])
  const problems = []
  const styledRoots = []
  let ruleCount = 0
  const push = (level, code, message) => {
    if (!problems.some((item) => item.code === code && item.message === message)) {
      problems.push({ level, origin: 'rules', code, message })
    }
  }
  for (const p of hostCssProblems(css, { rawCss: true })) {
    push(p.level === 'warning' ? 'warning' : 'error', p.code, p.message)
  }
  let clean = ''
  try {
    clean = stripCommentsStrict(css)
  } catch (err) {
    push('error', 'host-css-malformed', String(err && err.message || err))
    return { ok: false, styledRoots: [], ruleCount: 0, problems }
  }
  const checkBlockList = (text) => {
    let rules
    try {
      rules = parseRules(text)
    } catch (err) {
      push('error', 'host-css-malformed', String(err && err.message || err))
      return
    }
    for (const rule of rules) {
      if (!rule.head && !rule.body) continue
      if (rule.head.startsWith('@')) {
        if (rule.body !== null && /^@media(?:\s+|(?=\())[^{};\\]+$/i.test(rule.head) && !BAD_DECL_VALUE_RE.test(rule.head)) {
          checkBlockList(rule.body)
        } else {
          push('error', 'host-css-at-rule', '宿主 CSS 仅支持 @media，不支持其他 at-rule：' + rule.head.slice(0, 60))
        }
        continue
      }
      if (rule.raw.includes('<') || rule.head.includes('\\')) {
        push('error', 'host-css-syntax', '宿主 CSS 不接受转义选择器或 HTML 标记')
        continue
      }
      let selectors
      try {
        selectors = splitTopLevel(rule.head, ',').map((s) => s.trim()).filter(Boolean)
      } catch (err) {
        push('error', 'host-css-malformed', String(err && err.message || err))
        continue
      }
      let ruleValid = selectors.length > 0 && rule.body !== null
      const names = []
      for (const selector of selectors) {
        const match = ROOT_PREFIX_RE.exec(selector)
        const name = match ? (match[1] || match[2] || match[3] || '') : ''
        const tail = match ? selector.slice(match[0].length) : selector
        if (!match) {
          if (strictHostOnly) {
            push('error', 'host-css-non-host', 'hostStyles 文件只能包含精确开放的 [data-host="…"] 规则：' + selector)
          }
          ruleValid = false
        } else if (excluded.has(name)) {
          push('error', 'host-css-root', '宿主弹窗根 [data-host="' + name + '"] 属于平台明确未开放区域')
          ruleValid = false
        } else if (!allowed.has(name)) {
          push('error', 'host-css-root', '未知宿主弹窗根 [data-host="' + name + '"]（不在已开放的 21 个根目录内）')
          ruleValid = false
        } else if (tail && (!(/^[\s>]/.test(tail)) || /^[+~|]/.test(tail.trimStart()))) {
          push('error', 'host-css-scope', '宿主根后仅支持后代关系，不能选择树外兄弟：' + selector)
          ruleValid = false
        } else if (/:(?:has|is|where)\s*\(/i.test(selector) || selector.includes('&')) {
          if (!/:has\s*\(/i.test(selector)) {
            push('error', 'host-css-selector', '宿主复杂选择器不受支持，请改写为平铺选择器：' + selector)
          }
          ruleValid = false
        } else {
          names.push(name)
        }
      }
      if (!ruleValid || rule.body === null) continue
      if (rule.body.includes('{') || rule.body.includes('}')) {
        push('error', 'host-css-nesting', '宿主 [data-host] 样式不能使用原生 CSS 嵌套，请改为平铺选择器')
        continue
      }
      let decls
      try {
        decls = splitTopLevel(rule.body, ';')
      } catch (err) {
        push('error', 'host-css-malformed', String(err && err.message || err))
        continue
      }
      let validDecls = 0
      for (const rawDecl of decls) {
        const trimmed = rawDecl.trim()
        if (!trimmed) continue
        const colon = trimmed.indexOf(':')
        const prop = colon > 0 ? trimmed.slice(0, colon).trim() : ''
        const val = colon > 0 ? trimmed.slice(colon + 1).trim() : ''
        if (colon <= 0 || !/^(?:--)?[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(prop) || !val) {
          push('error', 'host-css-declaration', '不支持的 CSS 声明：' + trimmed)
        } else if (val.includes('\\') || BAD_DECL_VALUE_RE.test(val) || /^(?:content|behavior|-moz-binding)$/i.test(prop)) {
          if (!/url\s*\(/i.test(val)) {
            push('error', 'host-css-filtered-declaration', '宿主声明会被平台过滤：' + prop)
          }
        } else {
          validDecls += 1
        }
      }
      if (validDecls > 0) {
        ruleCount += 1
        for (const name of names) {
          if (!styledRoots.includes(name)) styledRoots.push(name)
        }
      }
    }
  }
  checkBlockList(clean)
  const errors = problems.filter((p) => p.level === 'error').length
  return { ok: errors === 0, styledRoots, ruleCount, problems }
}

function normalizeHostStyleRel(file) {
  let rel = String(file || 'styles/host.css').trim().replace(/\\/g, '/')
  if (rel.startsWith('src/')) rel = rel.slice(4)
  if (rel.startsWith('./')) rel = rel.slice(2)
  if (!HOST_STYLE_REL_RE.test(rel) || rel.includes('..')) {
    throw new Error('宿主样式路径必须位于 src/styles/ 下且以 .css 结尾，如 styles/host.css')
  }
  return rel
}

export function hostStyleGet(root, slug, opts = {}) {
  const project = loadProject(root, slug)
  const srcDir = path.join(project.dir, 'src')
  const cfg = readJson(path.join(srcDir, 'sbk.config.json'))
  const configured = Array.isArray(cfg.hostStyles)
    ? cfg.hostStyles.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim().replace(/\\/g, '/'))
    : []
  const activeRel = opts.file
    ? normalizeHostStyleRel(opts.file)
    : (configured[0] || 'styles/host.css')
  const enabled = configured.includes(activeRel)
  let exists = false
  let css = ''
  try {
    const abs = resolveInside(srcDir, activeRel, { mustExist: true })
    if (fs.statSync(abs).isFile()) {
      exists = true
      css = readText(abs)
    }
  } catch {}
  const validation = css.trim()
    ? validateHostStyleCss(css, { strictHostOnly: true })
    : { ok: true, styledRoots: [], ruleCount: 0, problems: [] }
  const out = {
    ok: true,
    slug,
    enabled,
    files: configured,
    activeFile: 'src/' + activeRel,
    configEntry: activeRel,
    exists,
    css,
    styledRoots: validation.styledRoots,
    ruleCount: validation.ruleCount,
    validationOk: validation.ok,
    problems: validation.problems
  }
  if (opts.includeCatalog === true) out.catalog = hostStyleCatalog()
  return out
}

export function hostStyleSet(root, slug, opts = {}) {
  const project = loadProject(root, slug)
  const srcDir = path.join(project.dir, 'src')
  const rel = normalizeHostStyleRel(opts.file || 'styles/host.css')
  const abs = resolveInside(srcDir, rel, { mustExist: false, write: true })
  const hasCss = typeof opts.css === 'string'
  let css = hasCss ? opts.css.replace(/\r\n/g, '\n') : (fs.existsSync(abs) ? readText(abs) : '')
  const validation = css.trim()
    ? validateHostStyleCss(css, { strictHostOnly: true })
    : { ok: true, styledRoots: [], ruleCount: 0, problems: [] }
  if (opts.strict === true && !validation.ok) {
    return {
      ok: false,
      written: false,
      slug,
      activeFile: 'src/' + rel,
      styledRoots: validation.styledRoots,
      ruleCount: validation.ruleCount,
      problems: validation.problems
    }
  }
  if (hasCss) {
    writeAtomic(abs, css.endsWith('\n') || !css ? css : css + '\n', { mkdir: true })
  }
  const cfgPath = path.join(srcDir, 'sbk.config.json')
  const cfg = readJson(cfgPath)
  if (typeof opts.enabled === 'boolean') {
    const list = Array.isArray(cfg.hostStyles)
      ? cfg.hostStyles.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim().replace(/\\/g, '/'))
      : []
    const next = opts.enabled
      ? (list.includes(rel) ? list : [...list, rel])
      : list.filter((item) => item !== rel)
    if (next.length) cfg.hostStyles = next
    else delete cfg.hostStyles
    writeAtomic(cfgPath, JSON.stringify(cfg, null, 2) + '\n', { mkdir: true })
  }
  return {
    ...hostStyleGet(root, slug, { file: rel, includeCatalog: opts.includeCatalog === true }),
    written: hasCss || typeof opts.enabled === 'boolean',
    bytes: Buffer.byteLength(css, 'utf8')
  }
}

export function hostStyleScaffold(root, slug, opts = {}) {
  const project = loadProject(root, slug)
  const preset = opts.preset || 'all'
  const palette = { ...projectPalette(project, opts.mode || 'auto'), ...(opts.palette || {}) }
  const css = renderHostStyleTemplate(preset, palette)
  const rel = normalizeHostStyleRel(opts.file || 'styles/host.css')
  if (opts.dryRun === true) {
    const validation = validateHostStyleCss(css, { strictHostOnly: true })
    return {
      ok: validation.ok,
      slug,
      preset,
      activeFile: 'src/' + rel,
      written: false,
      css,
      styledRoots: validation.styledRoots,
      ruleCount: validation.ruleCount,
      problems: validation.problems
    }
  }
  const abs = resolveInside(path.join(project.dir, 'src'), rel, { mustExist: false, write: true })
  if (opts.overwrite === false && fs.existsSync(abs)) {
    throw new Error('宿主样式文件已存在（传 overwrite=true 可覆盖）：src/' + rel)
  }
  return hostStyleSet(root, slug, {
    file: rel,
    css,
    enabled: opts.attach !== false,
    includeCatalog: opts.includeCatalog === true
  })
}
