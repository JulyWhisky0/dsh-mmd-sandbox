import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { resolveInside, writeAtomic } from './fs-safe.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const HOST_CONTRACT_FILE = path.join(HERE, '..', 'vendor', 'fixtures', 'mmdsandbox', 'host-contract.json')
const FILE_PREFIX = '@file:'
const JS_TYPES = /^(?:text|application)\/(?:javascript|ecmascript)$/i
export const RULE_SIZE_LIMIT = 18000

let cachedHostContract = null
function hostContract() {
  if (cachedHostContract) return cachedHostContract
  try {
    const doc = JSON.parse(fs.readFileSync(HOST_CONTRACT_FILE, 'utf8'))
    cachedHostContract = {
      roots: new Set(Object.keys(doc && doc.roots || {})),
      excluded: new Set(Array.isArray(doc && doc.excluded) ? doc.excluded : [])
    }
  } catch {
    cachedHostContract = { roots: new Set(), excluded: new Set() }
  }
  return cachedHostContract
}

function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

export function sceneRulesOf(config) {
  return Array.isArray(config && config.sceneRules) ? config.sceneRules : []
}

/**
 * Read optional dynamicTrigger annotations from sceneRules. The value does not
 * enter the built regex JSON; it only tells build/check that a visible rule is
 * expected to be triggered by text the model produces at runtime. Keeping the
 * parser here means the CLI bridge and the workbench use the same rules.
 */
export function sceneRuleAnnotations(config) {
  const names = new Set()
  const problems = []
  for (const [index, rule] of sceneRulesOf(config).entries()) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) continue
    if (!Object.prototype.hasOwnProperty.call(rule, 'dynamicTrigger')) continue
    const name = typeof rule.scriptName === 'string' ? rule.scriptName : ''
    const where = name.trim() ? '规则[' + name + ']' : 'sceneRules[' + index + ']'
    const value = rule.dynamicTrigger
    if (typeof value !== 'string' && !Array.isArray(value)) {
      problems.push(where + ' 的 dynamicTrigger 必须是字符串或字符串数组')
      continue
    }
    const values = Array.isArray(value) ? value : [value]
    let valid = true
    for (const [itemIndex, item] of values.entries()) {
      const prefix = Array.isArray(value) ? 'dynamicTrigger 第 ' + (itemIndex + 1) + ' 项' : 'dynamicTrigger '
      if (typeof item !== 'string') {
        problems.push(where + ' 的 ' + prefix + '必须是字符串')
        valid = false
      } else if (!item.trim()) {
        problems.push(where + ' 的 ' + prefix + '不能是空字符串')
        valid = false
      }
    }
    if (valid && values.length && name.trim()) names.add(name)
  }
  return { names, problems }
}

/** Resolve the on-disk source of one rule: inline replaceString or @file: pointer. */
export function ruleSource(project, rule) {
  const value = String(rule && rule.replaceString || '')
  if (!value.startsWith(FILE_PREFIX)) {
    return { text: value, source: 'inline', file: null, ref: null }
  }
  const ref = value.slice(FILE_PREFIX.length).trim()
  if (!ref) throw new Error('规则 ' + (rule.scriptName || '?') + ' 的 @file: 为空')
  const srcDir = path.resolve(project.src || path.join(project.dir, 'src'))
  let file
  try {
    file = resolveInside(srcDir, ref, { mustExist: true })
  } catch (error) {
    const msg = String(error && error.message || error)
    if (/越界|越出/.test(msg)) throw new Error('规则 ' + (rule.scriptName || '?') + ' 的 @file: 路径越界：' + ref)
    if (/文件不存在/.test(msg)) throw new Error('规则 ' + (rule.scriptName || '?') + ' 引用的文件不存在：' + ref)
    throw error
  }
  if (fs.statSync(file).isDirectory()) throw new Error('规则 ' + (rule.scriptName || '?') + ' 引用的路径是目录：' + ref)
  return { text: readText(file), source: 'file', file: path.relative(project.dir, file).replace(/\\/g, '/'), ref }
}

export function ruleKind(text) {
  const value = String(text || '')
  const script = /<script\b/i.test(value)
  const style = /<style\b/i.test(value)
  if (script && style) return 'mixed'
  if (script) return 'script'
  if (style) return 'style'
  if (/<[a-z][\s\S]*>/i.test(value)) return 'html'
  return 'text'
}

/**
 * Compile every classic <script> block with V8 without executing it.
 * validate.py and build_sbk.py only check import/export shape, so this is the
 * one place a stray parenthesis is caught before the card reaches the host.
 */
const ASSET_POOL_PLACEHOLDER_RE = /\{\{\s*asset(?:Group\??|Tag):[^{}]*\}\}/g

export function scriptSyntaxErrors(text, opts = {}) {
  const out = []
  const source = String(text || '')
  const allowPlaceholders = opts.allowPlaceholders !== false
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
  let m
  while ((m = re.exec(source)) !== null) {
    const attrs = m[1] || ''
    const typeMatch = attrs.match(/\btype\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i)
    const type = typeMatch ? typeMatch[1].replace(/^["']|["']$/g, '').trim().toLowerCase() : ''
    if (type && type !== 'module' && !JS_TYPES.test(type)) continue
    const rawBody = m[2] || ''
    if (!rawBody.trim()) continue
    const body = allowPlaceholders ? rawBody.replace(ASSET_POOL_PLACEHOLDER_RE, '[]') : rawBody
    if (type === 'module') {
      out.push({
        message: '平台把 type=module 当经典脚本执行，不支持 import/export；请改成经典脚本或删掉 type=module',
        line: 1,
        column: 1
      })
      continue
    }
    try {
      new vm.Script(body, { filename: 'rule-script' })
    } catch (error) {
      const stack = String(error && error.stack || '')
      const at = stack.match(/rule-script:(\d+)(?::(\d+))?/)
      out.push({
        message: String(error && error.message || error),
        line: at ? Number(at[1]) : null,
        column: at && at[2] ? Number(at[2]) : null
      })
    }
  }
  return out
}

export function listRules(project) {
  const config = JSON.parse(readText(path.join(project.dir, 'src', 'sbk.config.json')))
  return sceneRulesOf(config).map((rule, index) => {
    const source = ruleSource(project, rule)
    const item = {
      index,
      scriptName: String(rule.scriptName || ''),
      findRegex: String(rule.findRegex || ''),
      bytes: source.text.length,
      limit: RULE_SIZE_LIMIT,
      remaining: RULE_SIZE_LIMIT - source.text.length,
      kind: ruleKind(source.text),
      source: source.source,
      file: source.file
    }
    // PTC tool results must be lossless JSON: omit absent optional keys instead
    // of carrying an own property whose value is undefined.
    if (Object.prototype.hasOwnProperty.call(rule, 'expectedMatches')) item.expectedMatches = rule.expectedMatches
    if (Object.prototype.hasOwnProperty.call(rule, 'dynamicTrigger')) item.dynamicTrigger = rule.dynamicTrigger
    return item
  })
}

export function readRule(project, name) {
  const config = JSON.parse(readText(path.join(project.dir, 'src', 'sbk.config.json')))
  const matches = sceneRulesOf(config).filter((rule) => String(rule.scriptName || '') === name)
  if (!matches.length) throw new Error('找不到规则：' + name)
  if (matches.length > 1) throw new Error('规则名重复，先改名再读取：' + name)
  const rule = matches[0]
  const source = ruleSource(project, rule)
  const out = {
    scriptName: name,
    findRegex: String(rule.findRegex || ''),
    replaceString: source.text,
    bytes: source.text.length,
    limit: RULE_SIZE_LIMIT,
    remaining: RULE_SIZE_LIMIT - source.text.length,
    kind: ruleKind(source.text),
    source: source.source,
    file: source.file
  }
  if (Object.prototype.hasOwnProperty.call(rule, 'expectedMatches')) out.expectedMatches = rule.expectedMatches
  if (Object.prototype.hasOwnProperty.call(rule, 'dynamicTrigger')) out.dynamicTrigger = rule.dynamicTrigger
  return out
}

export function patchRule(project, name, replaceString, opts = {}) {
  if (typeof replaceString !== 'string' || !replaceString.length) throw new Error('replaceString 不能为空')
  const configPath = path.join(project.dir, 'src', 'sbk.config.json')
  const config = JSON.parse(readText(configPath))
  const rules = sceneRulesOf(config)
  const matches = rules.filter((rule) => String(rule.scriptName || '') === name)
  if (!matches.length) throw new Error('找不到规则：' + name)
  if (matches.length > 1) throw new Error('规则名重复，先改名再写入：' + name)
  const rule = matches[0]
  const source = ruleSource(project, rule)
  const errors = scriptSyntaxErrors(replaceString)
  if (errors.length && opts.allowBroken !== true) {
    const detail = errors.slice(0, 3).map((e) => (e.line ? '第 ' + e.line + ' 行：' : '') + e.message).join('\n')
    throw new Error('脚本语法检查失败，未写入：\n' + detail)
  }
  if (source.source === 'file') {
    const target = resolveInside(project.dir, source.file, { mustExist: false, write: true })
    writeAtomic(target, replaceString, { mkdir: true })
  } else {
    for (const item of rules) if (item === rule) item.replaceString = replaceString
    const target = resolveInside(project.dir, 'src/sbk.config.json', { mustExist: false, write: true })
    writeAtomic(target, JSON.stringify(config, null, 2) + '\n', { mkdir: true })
  }
  return {
    ok: true, scriptName: name, source: source.source, file: source.file,
    bytes: replaceString.length, limit: RULE_SIZE_LIMIT, remaining: RULE_SIZE_LIMIT - replaceString.length,
    scriptErrors: errors
  }
}

function defaultRuleExt(text) {
  const kind = ruleKind(text)
  if (kind === 'script') return '.js'
  if (kind === 'style') return '.css'
  if (kind === 'html' || kind === 'mixed') return '.html'
  return '.txt'
}

function safeRuleFileName(scriptName, text) {
  const base = String(scriptName || '').trim().replace(/[^a-zA-Z0-9._\u4e00-\u9fa5-]+/g, '-').replace(/^-+|-+$/g, '') || 'rule'
  return 'rules/' + base + defaultRuleExt(text)
}

/**
 * Create or update a sceneRule in src/sbk.config.json, validating any <script>
 * blocks with V8 before writing. When external=true (or file is given, or the
 * existing rule already uses @file:), stores the body under src/rules/ cleanly.
 */
export function putRule(project, opts = {}) {
  const name = String(opts.scriptName || opts.name || '').trim()
  if (!name) throw new Error('put_rule 需要规则名 name')
  const replaceString = opts.replaceString
  if (typeof replaceString !== 'string' || !replaceString.length) throw new Error('replaceString 不能为空')
  const configPath = path.join(project.dir, 'src', 'sbk.config.json')
  const config = JSON.parse(readText(configPath))
  if (!Array.isArray(config.sceneRules)) config.sceneRules = []
  const rules = config.sceneRules
  const matches = rules.filter((r) => String(r && r.scriptName || '') === name)
  if (matches.length > 1) throw new Error('规则名重复，先改名再写入：' + name)
  const existing = matches[0] || null

  const findRegex = opts.findRegex !== undefined
    ? String(opts.findRegex || '').trim()
    : (existing ? String(existing.findRegex || '').trim() : '')
  if (!findRegex) throw new Error('新增规则需要 findRegex（建议 /pattern/flags 形态）')
  const compiled = compileFindRegex(findRegex)
  if (compiled.error) throw new Error('findRegex 无效：' + compiled.error)

  const errors = scriptSyntaxErrors(replaceString)
  if (errors.length && opts.allowBroken !== true) {
    const detail = errors.slice(0, 3).map((e) => (e.line ? '第 ' + e.line + ' 行：' : '') + e.message).join('\n')
    throw new Error('脚本语法检查失败，未写入：\n' + detail)
  }

  let existingRef = null
  if (existing && String(existing.replaceString || '').startsWith(FILE_PREFIX)) {
    existingRef = String(existing.replaceString).slice(FILE_PREFIX.length).trim()
  }
  let fileRef = null
  if (typeof opts.file === 'string' && opts.file.trim()) {
    const rawRef = opts.file.trim().replace(/\\/g, '/').replace(/^src\//, '')
    if (!/^rules\/[^/]+\.(?:js|css|html|txt)$/i.test(rawRef)) {
      throw new Error('外置规则文件路径必须在 rules/ 下且后缀为 .js/.css/.html/.txt：' + rawRef)
    }
    fileRef = rawRef
  } else if (opts.external === true) {
    fileRef = existingRef || safeRuleFileName(name, replaceString)
  } else if (opts.external !== false && existingRef) {
    fileRef = existingRef
  }

  const hasIndex = opts.index !== undefined && opts.index !== null
  const hasBefore = opts.before !== undefined && opts.before !== null && String(opts.before).trim() !== ''
  const hasAfter = opts.after !== undefined && opts.after !== null && String(opts.after).trim() !== ''
  if ([hasIndex, hasBefore, hasAfter].filter(Boolean).length > 1) {
    throw new Error('put_rule 的 index / before / after 不能同时指定')
  }
  let targetPos = null
  const baseRules = existing ? rules.filter((r) => r !== existing) : rules.slice()
  if (hasIndex) {
    if (!Number.isInteger(opts.index) || opts.index < 0) throw new Error('put_rule 的 index 必须是非负整数')
    targetPos = Math.min(opts.index, baseRules.length)
  } else if (hasBefore) {
    const refName = String(opts.before).trim()
    if (refName === name) throw new Error('put_rule 的 before 不能指向规则自身：' + name)
    const refIdx = baseRules.findIndex((r) => String(r && r.scriptName || '') === refName)
    if (refIdx < 0) throw new Error('找不到目标规则（before）：' + refName)
    targetPos = refIdx
  } else if (hasAfter) {
    const refName = String(opts.after).trim()
    if (refName === name) throw new Error('put_rule 的 after 不能指向规则自身：' + name)
    const refIdx = baseRules.findIndex((r) => String(r && r.scriptName || '') === refName)
    if (refIdx < 0) throw new Error('找不到目标规则（after）：' + refName)
    targetPos = refIdx + 1
  }

  const ruleObj = existing ? { ...existing } : { scriptName: name, findRegex }
  ruleObj.scriptName = name
  ruleObj.findRegex = findRegex
  if (opts.expectedMatches !== undefined) {
    if (opts.expectedMatches === null) delete ruleObj.expectedMatches
    else ruleObj.expectedMatches = opts.expectedMatches
  }
  if (opts.dynamicTrigger !== undefined) {
    if (opts.dynamicTrigger === null || (Array.isArray(opts.dynamicTrigger) && !opts.dynamicTrigger.length)) {
      delete ruleObj.dynamicTrigger
    } else {
      ruleObj.dynamicTrigger = opts.dynamicTrigger
    }
  }
  if (fileRef) {
    const srcDir = path.resolve(project.src || path.join(project.dir, 'src'))
    const targetFile = resolveInside(srcDir, fileRef, { mustExist: false, write: true })
    writeAtomic(targetFile, replaceString, { mkdir: true })
    ruleObj.replaceString = FILE_PREFIX + fileRef
  } else {
    ruleObj.replaceString = replaceString
  }

  const checkCopy = { sceneRules: [ruleObj] }
  const ann = sceneRuleAnnotations(checkCopy)
  if (ann.problems.length) throw new Error(ann.problems.join('；'))

  let finalIndex
  if (targetPos !== null) {
    baseRules.splice(targetPos, 0, ruleObj)
    config.sceneRules = baseRules
    finalIndex = targetPos
  } else if (existing) {
    const idx = rules.indexOf(existing)
    rules[idx] = ruleObj
    finalIndex = idx
  } else {
    rules.push(ruleObj)
    finalIndex = rules.length - 1
  }
  const targetCfg = resolveInside(project.dir, 'src/sbk.config.json', { mustExist: false, write: true })
  writeAtomic(targetCfg, JSON.stringify(config, null, 2) + '\n', { mkdir: true })
  return {
    ok: true,
    operation: existing ? 'updated' : 'created',
    scriptName: name,
    index: finalIndex,
    findRegex,
    source: fileRef ? 'file' : 'inline',
    file: fileRef ? 'src/' + fileRef : null,
    bytes: replaceString.length,
    limit: RULE_SIZE_LIMIT,
    remaining: RULE_SIZE_LIMIT - replaceString.length,
    totalRules: config.sceneRules.length,
    scriptErrors: errors
  }
}

/** Delete a sceneRule by scriptName from src/sbk.config.json. */
export function deleteRule(project, name) {
  const key = String(name || '').trim()
  if (!key) throw new Error('delete_rule 需要规则名 name')
  const configPath = path.join(project.dir, 'src', 'sbk.config.json')
  const config = JSON.parse(readText(configPath))
  const rules = sceneRulesOf(config)
  const next = rules.filter((r) => String(r && r.scriptName || '') !== key)
  if (next.length === rules.length) throw new Error('找不到规则：' + key)
  config.sceneRules = next
  const targetCfg = resolveInside(project.dir, 'src/sbk.config.json', { mustExist: false, write: true })
  writeAtomic(targetCfg, JSON.stringify(config, null, 2) + '\n', { mkdir: true })
  return { ok: true, deleted: key, removedCount: rules.length - next.length, totalRules: next.length }
}

/** Replace every @file: pointer in a build copy with the file body. */
export function resolveSceneRules(project, config) {
  const rules = sceneRulesOf(config)
  for (const rule of rules) {
    const source = ruleSource(project, rule)
    if (source.source === 'file') rule.replaceString = source.text
  }
  return config
}

export function ruleFileProblems(project, config) {
  const problems = []
  for (const rule of sceneRulesOf(config)) {
    if (!String(rule.replaceString || '').startsWith(FILE_PREFIX)) continue
    try { ruleSource(project, rule) } catch (error) { problems.push(String(error.message || error)) }
  }
  return problems
}

function escapeRegexLiteral(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
}

/**
 * Parse one findRegex the way the SBK worker does: trim, strip one pair of
 * surrounding backticks, accept /pattern/flags or a bare literal. A bare
 * literal is escaped, and any pattern without the g flag gets it appended.
 */
export function compileFindRegex(value) {
  const raw = String(value === undefined || value === null ? '' : value).trim()
  let source = raw
  if (source.length >= 2 && source.startsWith('`') && source.endsWith('`')) source = source.slice(1, -1).trim()
  let patternKind = 'literal'
  let pattern = ''
  let flags = ''
  if (source.startsWith('/')) {
    let closing = -1
    for (let i = source.length - 1; i > 0; i -= 1) {
      if (source[i] !== '/') continue
      let slashes = 0
      for (let j = i - 1; j >= 0 && source[j] === '\\'; j -= 1) slashes += 1
      if (slashes % 2 === 0) { closing = i; break }
    }
    if (closing > 0) {
      patternKind = 'slash'
      pattern = source.slice(1, closing)
      flags = source.slice(closing + 1)
    }
  }
  if (patternKind === 'literal') {
    pattern = escapeRegexLiteral(source)
    flags = ''
  }
  if (!flags.includes('g')) flags += 'g'
  let regex
  try { regex = new RegExp(pattern, flags) }
  catch (error) { throw new Error('正则表达式无效：' + String(error && error.message || error)) }
  return { raw, source, patternKind, pattern, flags, regex }
}

function captureGroups(match) {
  const groups = match.slice(1).map((value) => (value === undefined ? null : value))
  let named = null
  if (match.groups) {
    named = {}
    for (const [key, value] of Object.entries(match.groups)) named[key] = value === undefined ? null : value
  }
  return { groups, named }
}

/** Test one rule against a sample text without writing anything. */
export function testRule(project, name, text, opts = {}) {
  if (typeof text !== 'string') throw new Error('test_rule 需要字符串 text')
  const limit = Number.isInteger(opts.maxText) && opts.maxText > 0 ? opts.maxText : 100000
  if (text.length > limit) throw new Error('text 不能超过 ' + limit + ' 字符（当前 ' + text.length + '）')
  const rule = readRule(project, name)
  const compiled = compileFindRegex(rule.findRegex)
  const matches = []
  let matchCount = 0
  let match
  compiled.regex.lastIndex = 0
  while ((match = compiled.regex.exec(text)) !== null) {
    matchCount += 1
    if (matches.length < 20) {
      const { groups, named } = captureGroups(match)
      matches.push({ index: match.index, length: match[0].length, text: match[0], groups, named })
    }
    if (match[0].length === 0) compiled.regex.lastIndex += 1
    if (compiled.regex.lastIndex > text.length) break
  }
  compiled.regex.lastIndex = 0
  const fullReplaced = text.replace(compiled.regex, rule.replaceString)
  const maxReplaced = 20000
  const replacedTruncated = fullReplaced.length > maxReplaced
  const hasExpected = Object.prototype.hasOwnProperty.call(rule, 'expectedMatches')
  const expected = rule.expectedMatches
  const matchesExpected = expected === undefined || expected === null
    ? null
    : (Number.isFinite(Number(expected)) && Number(expected) === matchCount)
  const out = {
    ok: true,
    scriptName: rule.scriptName,
    source: rule.source,
    file: rule.file,
    findRegex: compiled.raw,
    patternKind: compiled.patternKind,
    pattern: compiled.pattern,
    flags: compiled.flags,
    matchCount,
    matches,
    matchesTruncated: matchCount > matches.length,
    replaced: replacedTruncated ? fullReplaced.slice(0, maxReplaced) : fullReplaced,
    replacedLength: fullReplaced.length,
    replacedTruncated,
    changed: fullReplaced !== text,
    matchesExpected
  }
  if (hasExpected) out.expectedMatches = expected
  return out
}

const BARE_HOST_SELECTORS = ['.sandbox-host', '.model-setting-scope', '.model-switch-scope', '.role-profile-modal']

function stripCssComments(css) {
  return String(css || '').replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * Inspect <style> blocks (or raw CSS) for MMD sandbox [data-host] host-popup
 * filtering constraints: only the 21 documented open roots are allowed, rules
 * must be flat CSS (no native nesting, no url(, no :has()), and bare parent
 * page selectors outside [data-host="..."] are flagged.
 */
export function hostCssProblems(text, opts = {}) {
  const raw = String(text || '')
  const blocks = opts.rawCss === true
    ? [raw]
    : [...raw.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1] || '')
  if (!blocks.length) return []
  const contract = hostContract()
  const out = []
  const push = (level, code, message) => {
    if (!out.some((item) => item.code === code && item.message === message)) {
      out.push({ level, code, message })
    }
  }
  for (const block of blocks) {
    const css = stripCssComments(block)
    // Check bare parent-page class selectors when not scoped under [data-host=...]
    for (const bare of BARE_HOST_SELECTORS) {
      let from = 0
      while (from < css.length) {
        const idx = css.indexOf(bare, from)
        if (idx < 0) break
        from = idx + bare.length
        const prevBrace = Math.max(css.lastIndexOf('}', idx), css.lastIndexOf('{', idx))
        const before = css.slice(prevBrace + 1, idx)
        if (!/\[data-host\s*=/.test(before)) {
          push('warning', 'host-css-bare-selector', '发现裸父页面选择器 ' + bare + '：跨源 iframe 中无效，须改用精确开放的 [data-host="…"] 根')
          break
        }
      }
    }
    if (!css.includes('data-host')) continue
    // Check every [data-host="..."] root name against host-contract.json
    for (const m of css.matchAll(/\[data-host\s*=\s*["']?([^"'\]]+)["']?\s*\]/g)) {
      const rootName = String(m[1] || '').trim()
      if (!rootName) continue
      if (contract.excluded.has(rootName)) {
        push('error', 'host-css-root', '宿主弹窗根 [data-host="' + rootName + '"] 属于平台明确未开放区域')
      } else if (contract.roots.size && !contract.roots.has(rootName)) {
        push('error', 'host-css-root', '未知宿主弹窗根 [data-host="' + rootName + '"]（不在已开放的 21 个根目录内）')
      }
    }
    // Parse top-level / @media rule blocks containing [data-host=...]
    let i = 0
    while (i < css.length) {
      const open = css.indexOf('{', i)
      if (open < 0) break
      const header = css.slice(i, open).trim()
      let depth = 1
      let j = open + 1
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth += 1
        else if (css[j] === '}') depth -= 1
        j += 1
      }
      const body = css.slice(open + 1, Math.max(open + 1, j - 1))
      i = j
      const checkRule = (sel, decl) => {
        if (!/\[data-host\s*=/.test(sel)) return
        if (/:has\s*\(/i.test(sel)) {
          push('warning', 'host-css-has', '宿主 [data-host] 选择器包含 :has()，当前平台宿主过滤会丢弃该规则')
        }
        if (/url\s*\(/i.test(decl)) {
          push('error', 'host-css-url', '宿主 [data-host] 样式声明包含 url()，会被平台宿主过滤器丢弃')
        }
        if (decl.includes('{') || /(^|[;\s])&/.test(decl)) {
          push('error', 'host-css-nesting', '宿主 [data-host] 样式不能使用原生 CSS 嵌套，请改为平铺选择器')
        }
      }
      if (/^@media\b/i.test(header)) {
        let k = 0
        while (k < body.length) {
          const innerOpen = body.indexOf('{', k)
          if (innerOpen < 0) break
          const innerSel = body.slice(k, innerOpen).trim()
          let innerDepth = 1
          let p = innerOpen + 1
          while (p < body.length && innerDepth > 0) {
            if (body[p] === '{') innerDepth += 1
            else if (body[p] === '}') innerDepth -= 1
            p += 1
          }
          checkRule(innerSel, body.slice(innerOpen + 1, Math.max(innerOpen + 1, p - 1)))
          k = p
        }
      } else {
        checkRule(header, body)
      }
    }
  }
  return out
}
