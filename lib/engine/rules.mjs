import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const FILE_PREFIX = '@file:'
const JS_TYPES = /^(?:text|application)\/(?:javascript|ecmascript)$/i

function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now()
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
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
  const file = path.resolve(srcDir, ref)
  if (file !== srcDir && !file.startsWith(srcDir + path.sep)) {
    throw new Error('规则 ' + (rule.scriptName || '?') + ' 的 @file: 越出 src/：' + ref)
  }
  if (!fs.existsSync(file)) throw new Error('规则 ' + (rule.scriptName || '?') + ' 引用的文件不存在：' + ref)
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
export function scriptSyntaxErrors(text) {
  const out = []
  const source = String(text || '')
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
  let m
  while ((m = re.exec(source)) !== null) {
    const attrs = m[1] || ''
    const typeMatch = attrs.match(/\btype\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i)
    const type = typeMatch ? typeMatch[1].replace(/^["']|["']$/g, '').trim() : ''
    if (type && type !== 'module' && !JS_TYPES.test(type)) continue
    const body = m[2] || ''
    if (!body.trim()) continue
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
      kind: ruleKind(source.text),
      source: source.source,
      file: source.file,
      expectedMatches: rule.expectedMatches
    }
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
    kind: ruleKind(source.text),
    source: source.source,
    file: source.file,
    expectedMatches: rule.expectedMatches
  }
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
    writeAtomic(path.join(project.dir, source.file), replaceString)
  } else {
    for (const item of rules) if (item === rule) item.replaceString = replaceString
    writeAtomic(configPath, JSON.stringify(config, null, 2) + '\n')
  }
  return {
    ok: true, scriptName: name, source: source.source, file: source.file,
    bytes: replaceString.length, scriptErrors: errors
  }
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
