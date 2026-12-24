import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  validateSchema, validateData, summaryOf, renderViews, injectViews,
  contentStats as schemaContentStats, viewPath
} from './content-schema.mjs'
import { RULE_SIZE_LIMIT, compileFindRegex, resolveSceneRules, sceneRuleAnnotations, scriptSyntaxErrors, ruleFileProblems, hostCssProblems } from './rules.mjs'
import { validateHostStyleCss } from './host-styles.mjs'
import { resolveInside } from './fs-safe.mjs'
import { readPublish, validatePublish } from './publish.mjs'
import { worldbookEntries } from './worldbook.mjs'
import {
  PLUGIN_ROOT, VENDOR, loadProject, readText, readJson, writeJson,
  contentDataPath, contentSchemaPath, pythonOf, run, pluginVersion, sha256File
} from './helpers.mjs'
import {
  isRemoteAsset, normalizeAssetTags,
  rawArtwork, readStrictArtwork, assetCountOf, assetGroupProblems, effectiveAssetGroups,
  assetMap, expandAssetStrings, resolveContentAssets
} from './artwork.mjs'

// Only infer a text-only card when there is no script that could use the
// implicit SBK API. Mixed/custom cards can opt out explicitly with assets:false.
function prepareRuntime(project, cfg) {
  const projectPresets = Array.isArray(project.build?.presets) ? project.build.presets : []
  const cfgPresets = Array.isArray(cfg.presets) ? cfg.presets : []
  cfg.presets = [...new Set([...projectPresets, ...cfgPresets])]
  const modes = cfg.modes
  if (cfg.assets === 'auto' && modes?.status === false && modes.chrome === false &&
      !modes.pinned && !modes.hud && !modes.choices && cfg.protocolTag === null &&
      cfg.statusbar === '' && !cfg.sceneRules?.length && !cfg.preset && !cfg.presets.length &&
      (!cfg.components || Object.values(cfg.components).every(v => v === false || v === null))) {
    cfg.assets = false
  }
  if (cfg.assets !== false) return
  // Ignore only the unedited scaffold bindings, in the build copy. Switching
  // back to auto must leave the original project (including user rules) intact.
  const template = readJson(path.join(PLUGIN_ROOT, 'templates/project/src/sbk.config.json'))
  if (Array.isArray(cfg.sceneRules)) {
    cfg.sceneRules = cfg.sceneRules.filter(rule => !isDeepStrictEqual(rule, template.sceneRules[0]))
  }
  if (cfg.statusbar === template.statusbar) {
    const customHud = Array.isArray(cfg.sceneRules) && cfg.sceneRules.some(rule => {
      try { return compileFindRegex(rule.findRegex).regex.test(cfg.statusbar) } catch { return false }
    })
    if (!customHud) cfg.statusbar = ''
  }
  if (cfg.statusRenderer !== 'custom') cfg.protocolTag = null
  // Inactive components may refer to assets the project no longer uses.
  for (const key of ['components', 'schema', 'choices', 'chrome', 'theme', 'presets', 'preset', 'pinnedFields', 'hostId']) {
    delete cfg[key]
  }
}

export async function injectedConfig(project) {
  const src = path.join(project.dir, 'src')
  let cfg = readJson(path.join(src, 'sbk.config.json'))
  cfg.beginning = readText(path.join(src, 'beginning.txt'))
  cfg.personality = readText(path.join(src, 'persona.txt'))
  cfg.assetDir = 'sbk'
  prepareRuntime(project, cfg)
  let contentStats = null
  const assets = assetMap(project)
  const artData = rawArtwork(project)
  const groupProblems = assetGroupProblems(artData.items, artData.groups)
  if (groupProblems.length) throw new Error('资产组配置错误：\n' + groupProblems.join('\n'))
  const assetGroups = effectiveAssetGroups(artData.items, artData.groups)
  // Resolve @file: rules first: content views may target a rule that itself has
  // a source file, and the injected output must win over the file pointer.
  resolveSceneRules(project, cfg)
  // dynamicTrigger is an author annotation, not generated regex output. Validate
  // it before the build copy is written; the names are only used to suppress the
  // matching dead-rule WARN, never to skip errors or reach regex.json.
  const annotations = sceneRuleAnnotations(cfg)
  if (annotations.problems.length) {
    throw new Error('规则 dynamicTrigger 配置错误：\n' + annotations.problems.join('\n'))
  }
  // The asset table is the URL source of truth. Expand only after @file rules
  // are materialized so placeholders inside those files work too.
  cfg = expandAssetStrings(cfg, assets, 'sbk.config.json', '', assetGroups)
  let schema = null
  if (project.content) {
    if (!project.content.schema) throw new Error('项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
    schema = readJson(contentSchemaPath(project))
    const data = readJson(contentDataPath(project))
    const wrong = [...validateSchema(schema), ...validateData(schema, data, { assets })]
    if (wrong.length) throw new Error('内容数据校验失败：\n' + wrong.join('\n'))
    const resolvedData = resolveContentAssets(schema, data, assets, assetGroups)
    const rendered = await renderViews(src, schema, resolvedData, { assets, assetGroups })
    injectViews(schema, cfg, rendered)
    contentStats = schemaContentStats(schema, resolvedData)
  }
  return { cfg, contentStats, dynamicTriggerNames: annotations.names, schema }
}

function parseBuildMessages(text) {
  const out = { errors: [], warnings: [] }
  let section = null
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (/^ERROR\s+\d+/.test(line)) { section = 'errors'; continue }
    if (/^WARN\s+\d+/.test(line)) { section = 'warnings'; continue }
    if (/^(说明|复核建议)/.test(line)) { section = null; continue }
    const hit = line.match(/^[!x]\s*(.+)$/)
    if (hit && section) out[section].push(hit[1].trim())
  }
  return out
}

const BUILD_ORIGINS = new Set(['project', 'publish', 'schema', 'content', 'assets', 'rules', 'sbk', 'build', 'runtime', 'preview'])

// Stable origin for every check code. checkProject attaches this to each row and
// derives the public problems array from it, so tools never have to parse text.
export function originForCode(code) {
  const key = String(code || '').trim()
  if (key === 'content-schema') return 'schema'
  if (/^(persona-size|beginning-size|persona-equals-beginning|worldbook|worldbook-count|worldbook-comment|worldbook-content|worldbook-content-size|publish-transmission|publish-beginning)$/.test(key)) return 'project'
  if (/^publish-/.test(key)) return 'publish'
  if (/^artwork|^asset-/.test(key)) return 'assets'
  if (/^content/.test(key)) return 'content'
  if (/^(rule-(annotation|file|size|count|dead|script-syntax|problem)|statusbar-token-unmatched|script-syntax|host-css-|host-styles)/.test(key)) return 'rules'
  if (/^sbk|^sbk-/.test(key)) return 'sbk'
  if (/^runtime/.test(key)) return 'runtime'
  if (/^preview/.test(key)) return 'preview'
  return 'build'
}

function buildProblem(level, origin, code, message, extra = {}) {
  const problem = { level, origin: BUILD_ORIGINS.has(origin) ? origin : 'build', code, message: String(message) }
  if (extra.rule) problem.rule = String(extra.rule)
  if (Number.isInteger(extra.line) && extra.line > 0) problem.line = extra.line
  return problem
}

function splitBuildMessage(message) {
  const raw = String(message || '').trim()
  const at = raw.indexOf(':')
  if (at <= 0) return { where: '', body: raw, message: raw }
  return { where: raw.slice(0, at).trim(), body: raw.slice(at + 1).trim(), message: raw }
}

function originForBuildMessage(where, message) {
  const w = String(where || '').trim()
  const lower = w.toLowerCase()
  if (/^规则\[/.test(w) || /^sceneRules\[/i.test(w)) return 'rules'
  if (/^assets?\b/i.test(lower) || /^资产/.test(w)) return 'assets'
  if (/^content\b/i.test(lower) || /^内容/.test(w)) return 'content'
  if (/^(config|theme|modes|schema)\b/i.test(lower) || /^boot payload/i.test(w) || /^双模/.test(w) || /^sbk[-_]/i.test(lower)) return 'sbk'
  if (/^runtime\b/i.test(lower)) return 'runtime'
  if (/^preview\b/i.test(lower)) return 'preview'
  if (/^规则\[/.test(w) || /规则\[/.test(String(message || ''))) return 'rules'
  return 'build'
}

function codeForBuildMessage(level, origin, message) {
  const text = String(message || '')
  if (origin === 'rules') {
    if (/会产出可见内容/.test(text) && (/匹配不到/.test(text) || /找不到/.test(text))) return 'rule-dead'
    if (/脚本语法|语法错误|SyntaxError|Unexpected token/i.test(text)) return 'rule-script-syntax'
    if (/字符|长度|20000|18000|上限|超出/.test(text)) return 'rule-size'
    return 'rule-problem'
  }
  if (origin === 'assets') return 'asset-problem'
  if (origin === 'content') return 'content-problem'
  if (origin === 'sbk') return 'sbk-problem'
  if (origin === 'runtime') return 'runtime-problem'
  if (origin === 'preview') return 'preview-problem'
  return 'build-problem'
}

function ruleForBuildMessage(message, where, config) {
  const hit = String(message || '').match(/规则\[([^\]]+)\]/)
  if (hit) return hit[1]
  const index = String(where || '').match(/^sceneRules\[(\d+)\]$/i)
  if (index) {
    const rule = (config && Array.isArray(config.sceneRules)) ? config.sceneRules[Number(index[1])] : null
    if (rule && rule.scriptName) return String(rule.scriptName)
  }
  return ''
}

function lineForBuildMessage(message) {
  const hit = String(message || '').match(/第\s*(\d+)\s*行/)
  return hit ? Number(hit[1]) : undefined
}

function problemsFromBuildMessages(messages, config) {
  const out = []
  for (const [section, level] of [['errors', 'error'], ['warnings', 'warning']]) {
    for (const message of messages[section] || []) {
      const { where } = splitBuildMessage(message)
      const origin = originForBuildMessage(where, message)
      out.push(buildProblem(level, origin, codeForBuildMessage(level, origin, message), message, {
        rule: ruleForBuildMessage(message, where, config),
        line: lineForBuildMessage(message)
      }))
    }
  }
  return out
}

function isDynamicDeadRuleWarning(message, names) {
  if (!names || typeof names.has !== 'function' || !names.size) return false
  const text = String(message || '')
  if (!text.includes('会产出可见内容')) return false
  if (!text.includes('匹配不到') && !text.includes('找不到')) return false
  const hit = text.match(/规则\[([^\]]+)\]/)
  return !!hit && names.has(hit[1])
}

export const RULE_SIZE_EDITOR_LIMIT = 20000
export const RULE_SIZE_WARN_THRESHOLD = 15000

export const SANDBOX_STATUSBAR_LIMIT = 200

const TOP_LEVEL_DECL = /^(?:function\s+([A-Za-z_$][\w$]*)\s*\(|(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=|window\.([A-Za-z_$][\w$]*)\s*=)/gm

/** Coarse top-level segments so a near-limit rule shows what can be extracted. */
function topLevelComposition(source) {
  const text = String(source || '')
  if (text.length < RULE_SIZE_WARN_THRESHOLD) return []
  const hits = [...text.matchAll(TOP_LEVEL_DECL)]
  if (hits.length < 2) return []
  return hits.map((hit, index) => {
    const end = index + 1 < hits.length ? hits[index + 1].index : text.length
    const kind = hit[1] ? 'function' : hit[3] ? 'global' : hit[0].startsWith('const') ? 'const' : hit[0].startsWith('let') ? 'let' : 'var'
    return { name: hit[1] || hit[2] || hit[3], kind, chars: Math.max(0, end - hit.index) }
  }).sort((a, b) => b.chars - a.chars).slice(0, 10)
}

export function summarizeStatusbar(config) {
  const statusbar = typeof (config && config.statusbar) === 'string' ? config.statusbar : ''
  const tokens = [...statusbar.matchAll(/\{\{([^{}\s]+)\}\}/g)].map((match) => match[1])
  return {
    chars: statusbar.length,
    limit: SANDBOX_STATUSBAR_LIMIT,
    remaining: SANDBOX_STATUSBAR_LIMIT - statusbar.length,
    placeholders: tokens.length,
    ruleCount: Array.isArray(config && config.sceneRules) ? config.sceneRules.length : 0
  }
}

function summarizeRuleSizeEntries(entries, config) {
  const sorted = entries.slice().sort((a, b) => b.chars - a.chars)
  return {
    limit: RULE_SIZE_LIMIT,
    editorLimit: RULE_SIZE_EDITOR_LIMIT,
    warnThreshold: RULE_SIZE_WARN_THRESHOLD,
    statusbar: summarizeStatusbar(config),
    max: sorted[0] || null,
    nearLimit: sorted.filter((r) => r.chars >= RULE_SIZE_WARN_THRESHOLD),
    rules: sorted
  }
}

export function computeRuleSizes(regex, config) {
  const sceneNames = new Set(
    (config && Array.isArray(config.sceneRules) ? config.sceneRules : [])
      .map((r) => r && typeof r.scriptName === 'string' ? r.scriptName : '')
      .filter(Boolean)
  )
  const list = Array.isArray(regex && regex.regex_scripts) ? regex.regex_scripts : []
  const entries = list.map((r) => {
    const scriptName = String(r && r.scriptName || '')
    const chars = String(r && r.replaceString || '').length
    const scope = sceneNames.has(scriptName) ? 'project' : 'runtime'
    const entry = { scriptName, chars, remaining: RULE_SIZE_LIMIT - chars, scope }
    if (scope === 'project' && chars >= RULE_SIZE_WARN_THRESHOLD) {
      const topLevel = topLevelComposition(r && r.replaceString)
      if (topLevel.length) entry.topLevel = topLevel
    }
    return entry
  })
  return summarizeRuleSizeEntries(entries, config)
}

export function computeProjectRuleSizes(config) {
  const list = Array.isArray(config && config.sceneRules) ? config.sceneRules : []
  const entries = list.map((r) => {
    const scriptName = String(r && r.scriptName || '')
    const chars = String(r && r.replaceString || '').length
    const entry = { scriptName, chars, remaining: RULE_SIZE_LIMIT - chars, scope: 'project' }
    if (chars >= RULE_SIZE_WARN_THRESHOLD) {
      const topLevel = topLevelComposition(r && r.replaceString)
      if (topLevel.length) entry.topLevel = topLevel
    }
    return entry
  })
  return summarizeRuleSizeEntries(entries, config)
}

export function collectWiringProblems(builtRegex, schema) {
  const problems = []
  if (builtRegex && typeof builtRegex === 'object') {
    const statusbar = String(builtRegex.statusbar || '')
    const rules = Array.isArray(builtRegex.regex_scripts) ? builtRegex.regex_scripts : []
    const compiledRules = []
    for (const r of rules) {
      const fr = String(r && r.findRegex || '').trim()
      if (!fr) continue
      try {
        compiledRules.push(compileFindRegex(fr).regex)
      } catch {}
    }
    const seenTokens = new Set()
    for (const match of statusbar.matchAll(/\{\{([^{}\s]+)\}\}/g)) {
      const rawToken = match[0]
      const inner = String(match[1] || '').trim()
      const lower = inner.toLowerCase()
      if (!inner || lower === 'user' || lower === 'char' || lower.startsWith('random:')) continue
      if (seenTokens.has(rawToken)) continue
      seenTokens.add(rawToken)
      const matched = compiledRules.some((re) => {
        re.lastIndex = 0
        return re.test(rawToken)
      })
      if (!matched) {
        problems.push(buildProblem(
          'warning',
          'rules',
          'statusbar-token-unmatched',
          'statusbar 中的标记 ' + rawToken + ' 没有任何规则匹配——页面功能栏会原样露出该占位符；请补充对应 sceneRule 或移除多余标记'
        ))
      }
    }
  }
  if (schema && typeof schema === 'object') {
    const views = schema.views && typeof schema.views === 'object' ? schema.views : {}
    const inject = Array.isArray(schema.inject) ? schema.inject : []
    const usedViews = new Set(inject.map((item) => item && item.view).filter(Boolean))
    for (const name of Object.keys(views)) {
      if (!usedViews.has(name)) {
        problems.push(buildProblem(
          'warning',
          'content',
          'content-view-unused',
          '视图[' + name + '] 已在 schema.views 声明，但未被 schema.inject 注入到任何 sceneRule'
        ))
      }
    }
    const seenInjectRules = new Set()
    const reportedDupRules = new Set()
    for (const item of inject) {
      const ruleName = item && typeof item.rule === 'string' ? item.rule.trim() : ''
      if (!ruleName) continue
      if (seenInjectRules.has(ruleName)) {
        if (!reportedDupRules.has(ruleName)) {
          reportedDupRules.add(ruleName)
          problems.push(buildProblem(
            'warning',
            'content',
            'content-inject-duplicate',
            '多条 schema.inject 指向同一规则[' + ruleName + ']，后项会覆盖前项',
            { rule: ruleName }
          ))
        }
      } else {
        seenInjectRules.add(ruleName)
      }
    }
  }
  return problems
}

// assets 白名单的落地清单（build_sbk.py --runtime-out 写出）。缺文件返回 null：
// 尚未构建过的项目、或构建失败时都不该让 inspect 抛异常。
function ruleCountsFrom(regex, config) {
  const total = Array.isArray(regex && regex.regex_scripts) ? regex.regex_scripts.length : 0
  const projectCount = Math.min(Array.isArray(config && config.sceneRules) ? config.sceneRules.length : 0, total)
  return { total, project: projectCount, runtime: total - projectCount }
}

// One source of truth for build / check / inspect: build.json records the counts
// from the exact cfg that produced regex.json. Fall back to the shared formula
// when build.json is absent (hand-made regex) or predates ruleCounts. A count
// whose total disagrees with the current regex is ignored rather than trusted.

export function readRuleCounts(project, config) {
  const file = path.join(project.dir, '.mmd', 'regex.json')
  if (!fs.existsSync(file)) return null
  let regex
  try { regex = readJson(file) } catch { return null }
  const computed = ruleCountsFrom(regex, config)
  const reportFile = path.join(project.dir, '.mmd', 'build.json')
  if (fs.existsSync(reportFile)) {
    try {
      const report = readJson(reportFile)
      const saved = report && report.ruleCounts
      if (saved && Number.isInteger(saved.total) && Number.isInteger(saved.project) &&
          Number.isInteger(saved.runtime) && saved.total === computed.total &&
          saved.project >= 0 && saved.project <= saved.total && saved.runtime === saved.total - saved.project) {
        return { total: saved.total, project: saved.project, runtime: saved.runtime }
      }
    } catch {}
  }
  return computed
}

export function readRuntimeManifest(project) {
  const file = path.join(project.dir, '.mmd', 'sbk-runtime.json')
  if (!fs.existsSync(file)) return null
  try {
    const doc = readJson(file)
    if (!doc || !Array.isArray(doc.bundled)) return null
    const names = (v) => (Array.isArray(v) ? v : []).map(String)
    const hashes = {}
    if (doc.hashes && typeof doc.hashes === 'object' && !Array.isArray(doc.hashes)) {
      for (const [name, hash] of Object.entries(doc.hashes)) hashes[name] = String(hash)
    }
    return {
      schemaVersion: Number.isInteger(doc.schemaVersion) && doc.schemaVersion > 0 ? doc.schemaVersion : 1,
      pluginVersion: doc.pluginVersion === undefined || doc.pluginVersion === null ? null : String(doc.pluginVersion),
      total: Number(doc.total) || 0,
      explicit: doc.explicit === true,
      bundled: names(doc.bundled),
      auto: names(doc.auto),
      skipped: names(doc.skipped),
      hashes,
      restored: names(doc.restored),
      pruned: names(doc.pruned)
    }
  } catch { return null }
}

const SBK_VENDOR_DIR = path.join(VENDOR, 'sbk')

// A project's src/sbk starts as a copy of the shipped runtime. Restore only
// files that are missing, so an older project picks up new or renamed modules
// without overwriting local edits.
function restoreSbkSkeleton(project) {
  const dir = resolveInside(project.dir, 'src/sbk', { mustExist: false, write: true })
  if (!fs.existsSync(SBK_VENDOR_DIR)) return []
  const restored = []
  for (const entry of fs.readdirSync(SBK_VENDOR_DIR, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const dest = path.join(dir, entry.name)
    if (fs.existsSync(dest)) continue
    fs.mkdirSync(dir, { recursive: true })
    fs.copyFileSync(path.join(SBK_VENDOR_DIR, entry.name), dest, fs.constants.COPYFILE_EXCL)
    restored.push(entry.name)
  }
  return restored.sort()
}

// After a successful build, keep only the vendor JS modules the build actually
// bundled. base.css and any custom file are never pruned.
function pruneSbkSkeleton(project, bundled) {
  const keep = new Set(Array.isArray(bundled) ? bundled : [])
  if (!fs.existsSync(SBK_VENDOR_DIR)) return []
  const dir = resolveInside(project.dir, 'src/sbk', { mustExist: false, write: true })
  if (!fs.existsSync(dir)) return []
  const pruned = []
  for (const entry of fs.readdirSync(SBK_VENDOR_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.js') || keep.has(entry.name)) continue
    const file = path.join(dir, entry.name)
    if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) continue
    // A locally edited module may be needed again after changing the mode.
    if (sha256File(file) !== sha256File(path.join(SBK_VENDOR_DIR, entry.name))) continue
    fs.unlinkSync(file)
    pruned.push(entry.name)
  }
  return pruned.sort()
}

function withRuntimeMetadata(project, runtime, restored) {
  const hashes = {}
  for (const name of runtime.bundled) {
    const file = path.join(project.dir, 'src', 'sbk', name)
    if (fs.existsSync(file)) hashes[name] = sha256File(file)
  }
  return {
    ...runtime,
    schemaVersion: 1,
    pluginVersion: pluginVersion(),
    hashes,
    restored: [...restored],
    pruned: []
  }
}

function artifactFingerprint(project, name) {
  const file = path.join(project.dir, '.mmd', name)
  if (!fs.existsSync(file)) return null
  const buf = fs.readFileSync(file)
  return { name, file: '.mmd/' + name, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') }
}

function artifactFingerprints(project) {
  return ['regex.json', 'worldbook.json', 'persona.txt'].map((name) => artifactFingerprint(project, name))
}

function ruleFingerprint(rule) {
  return crypto.createHash('sha256').update(JSON.stringify({
    findRegex: rule && rule.findRegex,
    replaceString: rule && rule.replaceString
  })).digest('hex')
}

// null means "no usable previous regex.json" and makes firstBuild true.
function readRuleFingerprints(file) {
  if (!fs.existsSync(file)) return null
  try {
    const doc = readJson(file)
    if (!doc || !Array.isArray(doc.regex_scripts)) return null
    const map = new Map()
    for (const rule of doc.regex_scripts) {
      if (!rule || typeof rule.scriptName !== 'string') continue
      map.set(rule.scriptName, ruleFingerprint(rule))
    }
    return map
  } catch { return null }
}

function capList(list, max = 50) {
  return list.length > max ? list.slice(0, max) : list.slice()
}

function computeRuleDiff(previous, regex) {
  const current = new Map()
  const currentOrder = []
  for (const rule of (regex && Array.isArray(regex.regex_scripts) ? regex.regex_scripts : [])) {
    if (!rule || typeof rule.scriptName !== 'string') continue
    currentOrder.push(rule.scriptName)
    current.set(rule.scriptName, ruleFingerprint(rule))
  }
  const oldOrder = previous ? [...previous.keys()] : []
  const added = []
  const changed = []
  const unchanged = []
  for (const name of currentOrder) {
    if (!previous || !previous.has(name)) added.push(name)
    else if (previous.get(name) !== current.get(name)) changed.push(name)
    else unchanged.push(name)
  }
  const removed = oldOrder.filter((name) => !current.has(name))
  return {
    firstBuild: previous === null,
    total: currentOrder.length,
    added: added.length,
    removed: removed.length,
    changed: changed.length,
    unchanged: unchanged.length,
    addedRules: capList(added),
    removedRules: capList(removed),
    changedRules: capList(changed),
    truncated: added.length > 50 || removed.length > 50 || changed.length > 50
  }
}

function ruleDiffEntries(previous, current, regex, max = 50) {
  const names = new Map()
  for (const rule of (regex && Array.isArray(regex.regex_scripts) ? regex.regex_scripts : [])) {
    if (!rule || typeof rule.scriptName !== 'string') continue
    names.set(rule.scriptName, rule)
  }
  const entries = []
  for (const name of current.addedRules) {
    const rule = names.get(name)
    entries.push({ scriptName: name, kind: 'added', after: ruleFingerprint(rule).slice(0, 12) })
  }
  for (const name of current.removedRules) {
    entries.push({ scriptName: name, kind: 'removed', before: previous.get(name).slice(0, 12) })
  }
  for (const name of current.changedRules) {
    const rule = names.get(name)
    entries.push({
      scriptName: name,
      kind: 'changed',
      before: previous.get(name).slice(0, 12),
      after: ruleFingerprint(rule).slice(0, 12)
    })
  }
  return { entries: entries.slice(0, max), entriesTruncated: entries.length > max || current.truncated === true }
}


export function runtimeModulesOf(runtime) {
  return runtime && Array.isArray(runtime.bundled) ? runtime.bundled.slice() : []
}

function problemForBuildException(error) {
  const message = String(error && error.message || error)
  let origin = 'build'
  let code = 'build-failed'
  let rule = ''
  if (/资产组配置错误/.test(message)) { origin = 'assets'; code = 'artwork-groups' }
  else if (/内容数据校验失败|引用不存在的资产/.test(message)) { origin = 'content'; code = 'content-problem' }
  else if (/dynamicTrigger/.test(message)) { origin = 'rules'; code = 'rule-annotation' }
  else if (/配置错误|statusRenderer|assets 必须|未知模块|\bconfig\b/i.test(message)) { origin = 'sbk'; code = 'sbk-problem' }
  const hit = message.match(/规则\[([^\]]+)\]/)
  if (hit) rule = hit[1]
  return buildProblem('error', origin, code, message, { rule })
}

// build_sbk.py exits 1 before writing regex.json when it has ERROR diagnostics.
// Keep build.log and attach the parsed problems to the thrown error so
// checkProject(build=true) can report the real origin/code instead of one
// opaque build-failed row.
function buildRunnerFailure(project, result, config, dynamicTriggerNames) {
  const stdout = String(result && result.stdout || '')
  const stderr = String(result && result.stderr || '')
  const text = stdout + (stdout && stderr ? '\n' : '') + stderr
  const logFile = path.join(project.dir, '.mmd', 'build.log')
  try { fs.writeFileSync(logFile, text) } catch {}
  const messages = parseBuildMessages(stdout)
  const warnings = messages.warnings.filter((message) => !isDynamicDeadRuleWarning(message, dynamicTriggerNames))
  const problems = problemsFromBuildMessages({ errors: messages.errors, warnings }, config)
  const reported = Number((stdout.match(/ERROR\s+(\d+)/) || [0, 0])[1])
  if (reported > messages.errors.length) {
    problems.push(buildProblem('error', 'build', 'build-problem', '构建器报告 ' + reported + ' 条错误（见 build.log）'))
  }
  const error = new Error('build_sbk.py 失败（exit ' + String(result && result.code) + '）：\n' + text.slice(-6000))
  if (!problems.some((problem) => problem.level === 'error')) {
    const fallback = problemForBuildException(error)
    // 日志格式缺失时也要给出可分类的 build-problem，而不是只有一条 build-failed。
    if (fallback.code === 'build-failed') {
      const count = reported > 0 ? reported : 1
      problems.push(buildProblem('error', 'build', 'build-problem', '构建器报告 ' + count + ' 条错误（见 build.log）'))
    } else problems.push(fallback)
  }
  error.problems = problems
  error.logFile = logFile
  error.ruleSizes = computeProjectRuleSizes(config)
  return error
}

function failedBuildReport(project, slug, started, error) {
  const outDir = path.join(project.dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const message = String(error && error.message || error)
  const problems = Array.isArray(error && error.problems) && error.problems.length
    ? error.problems
    : [problemForBuildException(error)]
  const runtime = readRuntimeManifest(project)
  const report = {
    ok: false,
    slug,
    builtAt: new Date().toISOString(),
    ms: Date.now() - started,
    bytes: {},
    artifacts: [],
    ruleDiff: null,
    errors: Math.max(1, problems.filter((problem) => problem.level === 'error').length),
    builderErrors: 0,
    warnings: 0,
    warningMessages: [],
    errorMessages: [message],
    problems,
    ruleCounts: null,
    ruleSizes: (error && error.ruleSizes) || null,
    assetCount: assetCountOf(project),
    runtime,
    runtimeModules: runtimeModulesOf(runtime),
    scriptErrors: [],
    content: null,
    logFile: (error && error.logFile) || null,
    log: '',
    stderr: '',
    pluginVersion: pluginVersion()
  }
  writeJson(path.join(outDir, 'build.json'), report)
  return report
}

function failedArtworkBuildReport(project, slug, started, error) {
  const outDir = path.join(project.dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const runtime = readRuntimeManifest(project)
  const message = '资产表 src/artwork.json 解析失败：' + String(error && error.message || error)
  const report = {
    ok: false,
    slug,
    builtAt: new Date().toISOString(),
    ms: Date.now() - started,
    bytes: {},
    artifacts: [],
    ruleDiff: null,
    errors: 1,
    builderErrors: 0,
    warnings: 0,
    warningMessages: [],
    errorMessages: [message],
    problems: [buildProblem('error', 'assets', 'asset-json-invalid', message)],
    ruleCounts: null,
    assetCount: null,
    runtime,
    runtimeModules: runtimeModulesOf(runtime),
    scriptErrors: [],
    content: null,
    logFile: null,
    log: '',
    stderr: '',
    pluginVersion: pluginVersion()
  }
  writeJson(path.join(outDir, 'build.json'), report)
  return report
}

function collectScriptErrors(cfg) {
  const errors = []
  for (const rule of (cfg && cfg.sceneRules) || []) {
    for (const error of scriptSyntaxErrors(rule.replaceString)) {
      errors.push({ scriptName: rule.scriptName, origin: 'rules', code: 'rule-script-syntax', ...error })
    }
  }
  return errors
}

// Build products are replaced only after the whole build is known to be good.
// Keep the previous bytes so a failed build can restore them and never leave a
// broken regex/worldbook/persona behind. build.log/build.json stay new: they
// describe the failed attempt.
const BUILD_PRODUCT_FILES = ['regex.json', 'worldbook.json', 'persona.txt', 'sbk-runtime.json']

function snapshotBuildProducts(outDir) {
  const snapshot = new Map()
  for (const name of BUILD_PRODUCT_FILES) {
    const file = path.join(outDir, name)
    snapshot.set(name, fs.existsSync(file) ? fs.readFileSync(file) : null)
  }
  return snapshot
}

function restoreBuildProducts(outDir, snapshot) {
  for (const [name, bytes] of snapshot) {
    const file = path.join(outDir, name)
    if (bytes === null) {
      try { fs.unlinkSync(file) } catch {}
    } else {
      fs.writeFileSync(file, bytes)
    }
  }
}

function readWorldbookSource(src) {
  try {
    const text = readText(path.join(src, 'worldbook.json'))
    const entries = worldbookEntries(JSON.parse(text)).map(([, entry]) => entry)
    return { text, entries }
  } catch (e) {
    const error = new Error('世界书结构错误：' + e.message)
    error.problems = [buildProblem('error', 'project', 'worldbook', error.message)]
    throw error
  }
}

export async function buildProject(root, slug, config = {}, opts = {}) {
  const project = loadProject(root, slug)
  const src = path.join(project.dir, 'src')
  const outDir = path.join(project.dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const started = Date.now()
  // 资产表损坏时先停下：绝不能把空表当成有效资产继续构建。
  try { readStrictArtwork(project) }
  catch (e) { return failedArtworkBuildReport(project, slug, started, e) }
  let worldbook, restored
  let cfg
  let contentStats
  let dynamicTriggerNames
  let contentSchema
  try {
    ({ cfg, contentStats, dynamicTriggerNames, schema: contentSchema } = await injectedConfig(project))
    worldbook = readWorldbookSource(src)
    restored = cfg.assets === false ? [] : restoreSbkSkeleton(project)
  } catch (e) {
    if (!Array.isArray(e.problems)) e.problems = [problemForBuildException(e)]
    // A failed configuration is still the latest build attempt: summary.built
    // and previewInfo.buildOk must not keep claiming the previous good build.
    try { failedBuildReport(project, slug, started, e) } catch {}
    throw e
  }
  // 预检脚本语法：即使 build_sbk.py 以后不再把这类问题写进日志，构建也必须失败。
  // 仍然继续跑构建器，因为它的 dead-rule 等 WARN 对用户有用；失败后再恢复旧产物。
  const preScriptErrors = collectScriptErrors(cfg)
  const previousProducts = snapshotBuildProducts(outDir)
  const previousRuntime = readRuntimeManifest(project)
  const tempCfg = path.join(src, '.sbk.build.json')
  fs.writeFileSync(tempCfg, JSON.stringify(cfg))
  const outRegex = path.join(outDir, 'regex.json')
  // 运行时装配清单：build_sbk.py 按 src/sbk.config.json 的可选 assets 白名单算出
  // bundled / auto（依赖闭包补齐）/ skipped，落盘成 .mmd/sbk-runtime.json，
  // 供 build.json、mmd_build 返回值与 mmd_project inspect 共用。
  const runtimeFile = path.join(outDir, 'sbk-runtime.json')
  try {
    const py = await pythonOf()
    const previousRules = readRuleFingerprints(outRegex)
    const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'build_sbk.py'), tempCfg, '--out', outRegex, '--runtime-out', runtimeFile], { cwd: src, timeout: 240000 })
    if (r.code !== 0) throw buildRunnerFailure(project, r, cfg, dynamicTriggerNames)
    const text = r.stdout || ''
    const messages = parseBuildMessages(text)
    const warnings = messages.warnings.filter((message) => !isDynamicDeadRuleWarning(message, dynamicTriggerNames))
    const reportedErrors = Number((text.match(/ERROR\s+(\d+)/) || [0, 0])[1])
    // A parsed ERROR line is enough to fail the build even if the summary line is
    // missing or unparseable; never report a file with visible errors as ok.
    const builderErrors = Math.max(reportedErrors, messages.errors.length)
    const scriptErrors = collectScriptErrors(cfg)
    if (!scriptErrors.length && preScriptErrors.length) scriptErrors.push(...preScriptErrors)
    fs.writeFileSync(path.join(outDir, 'worldbook.json'), worldbook.text)
    fs.writeFileSync(path.join(outDir, 'persona.txt'), readText(path.join(src, 'persona.txt')))
    const logFile = path.join(outDir, 'build.log')
    fs.writeFileSync(logFile, text)
    const built = readJson(outRegex)
    const ruleCounts = ruleCountsFrom(built, cfg)
    const ruleSizes = computeRuleSizes(built, cfg)
    const errorMessages = messages.errors.slice()
    const problems = problemsFromBuildMessages({ errors: messages.errors, warnings }, cfg)
    const wiringProblems = collectWiringProblems(built, contentSchema)
    for (const p of wiringProblems) {
      warnings.push(p.message)
      problems.push(p)
    }
    const knownScriptRules = new Set(problems.filter((p) => p.code === 'rule-script-syntax' && p.rule).map((p) => p.rule))
    for (const error of scriptErrors) {
      const message = '规则[' + error.scriptName + '] 脚本语法：' + (error.line ? '第 ' + error.line + ' 行 ' : '') + error.message
      if (!errorMessages.includes(message)) errorMessages.push(message)
      if (knownScriptRules.has(error.scriptName)) continue
      knownScriptRules.add(error.scriptName)
      problems.push(buildProblem('error', 'rules', 'rule-script-syntax', message, { rule: error.scriptName, line: error.line }))
    }
    if (builderErrors > messages.errors.length) {
      const generic = '构建器报告 ' + builderErrors + ' 条错误（见 build.log）'
      if (!errorMessages.length) errorMessages.push(generic)
      problems.push(buildProblem('error', 'build', 'build-problem', generic))
    }
    const seenProblems = new Set()
    const stableProblems = problems.filter((problem) => {
      const key = [problem.origin, problem.code, problem.rule || '', problem.message].join('|')
      if (seenProblems.has(key)) return false
      seenProblems.add(key)
      return true
    })
    // 注意 ruleCounts.runtime 是「运行时规则条数」，与这里的 runtime（模块装配清单）
    // 不是一回事：前者按规则算，后者按 src/sbk 下的模块算。
    let runtime = readRuntimeManifest(project)
    const ruleDiff = computeRuleDiff(previousRules, built)
    const report = {
      ok: r.code === 0 && builderErrors === 0 && scriptErrors.length === 0,
      slug, builtAt: new Date().toISOString(), ms: Date.now() - started,
      bytes: { regex: fs.statSync(outRegex).size, worldbook: fs.statSync(path.join(outDir, 'worldbook.json')).size, persona: fs.statSync(path.join(outDir, 'persona.txt')).size },
      artifacts: artifactFingerprints(project),
      ruleDiff,
      errors: builderErrors + scriptErrors.length,
      builderErrors,
      warnings: warnings.length,
      warningMessages: warnings,
      errorMessages,
      problems: stableProblems,
      ruleCounts,
      ruleSizes,
      assetCount: assetCountOf(project),
      runtime,
      runtimeModules: runtimeModulesOf(runtime),
      scriptErrors,
      content: contentStats,
      logFile,
      log: text.slice(-12000),
      stderr: r.stderr.slice(-4000),
      pluginVersion: pluginVersion()
    }
    // Any failed build keeps the last known-good artifacts. Restore them before
    // build.json is written; build.log is intentionally left as the failed
    // attempt's log so the diagnostics still point at real output.
    if (!report.ok) {
      restoreBuildProducts(outDir, previousProducts)
      // The failed run never writes a manifest or prunes src/sbk. Report the
      // previous manifest plus this run's restored list, so callers still see
      // which missing modules were copied in without pretending it was saved.
      runtime = previousRuntime ? withRuntimeMetadata(project, previousRuntime, restored) : null
      report.runtime = runtime
      report.runtimeModules = runtimeModulesOf(runtime)
      report.artifacts = []
      report.ruleDiff = null
      report.bytes = {}
      report.ruleCounts = null
      report.ruleSizes = computeProjectRuleSizes(cfg)
    }
    if (runtime) {
      if (report.ok) {
        runtime = withRuntimeMetadata(project, runtime, restored)
        const pruned = cfg.assets === false ? [] : pruneSbkSkeleton(project, runtime.bundled)
        const sbkDir = path.join(project.dir, 'src', 'sbk')
        // restored 只记录 prune 后仍然存在的文件；pruned 保留完整清单。
        runtime = { ...runtime, pruned, restored: restored.filter((name) => fs.existsSync(path.join(sbkDir, name))) }
        report.runtime = runtime
        report.runtimeModules = runtimeModulesOf(runtime)
        writeJson(runtimeFile, runtime)
      } else {
        // Failed build: never write a new manifest or prune src/sbk. Keep the
        // previous manifest (restored above) and only report it.
        runtime = { ...runtime, pruned: [] }
        report.runtime = runtime
        report.runtimeModules = runtimeModulesOf(runtime)
      }
    }
    writeJson(path.join(outDir, 'build.json'), report)
    if (opts && opts.diff === true && report.ok) {
      const extra = ruleDiffEntries(previousRules, ruleDiff, built)
      return { ...report, ruleDiff: { ...ruleDiff, ...extra } }
    }
    return report
  } catch (e) {
    restoreBuildProducts(outDir, previousProducts)
    // build_sbk.py can fail before writing a report (hard ERROR, missing
    // Python). Persist a failed build.json so built/buildOk are authoritative.
    try { failedBuildReport(project, slug, started, e) } catch {}
    throw e
  } finally {
    try { fs.unlinkSync(tempCfg) } catch {}
  }
}

function parseValidator(output) {
  const rows = []
  for (const line of output.split(/\r?\n/)) {
    const m = line.match(/^\s*\[(ERROR|WARN|OK)\]\s*(.*)$/)
    if (m) rows.push({ level: m[1].toLowerCase(), message: m[2] })
  }
  return rows
}

export async function checkProject(root, slug, config = {}, opts = {}) {
  const project = loadProject(root, slug)
  const src = path.join(project.dir, 'src')
  const assets = assetMap(project)
  const checks = []
  const add = (level, code, message, extra = {}) => {
    const row = { level, code, message, origin: extra.origin || originForCode(code) }
    if (extra.rule) row.rule = String(extra.rule)
    if (Number.isInteger(extra.line) && extra.line > 0) row.line = extra.line
    checks.push(row)
  }
  const parse = (name, p) => {
    try { const v = readJson(p); add('ok', name, 'JSON 可解析'); return v }
    catch (e) { add('error', name, 'JSON 解析失败：' + e.message); return null }
  }
  const persona = readText(path.join(src, 'persona.txt'))
  const beginning = readText(path.join(src, 'beginning.txt'))
  add(persona.length <= 10000 ? 'ok' : 'error', 'persona-size', '人设 ' + persona.length + ' / 10000 字符')
  add(beginning.length <= 4000 ? 'ok' : 'error', 'beginning-size', '开场白 ' + beginning.length + ' / 4000 字符')
  if (persona.trim() && beginning.trim() && persona.trim() === beginning.trim()) {
    add('error', 'persona-equals-beginning', 'src/persona.txt 与 src/beginning.txt 内容完全相同，疑似误覆盖；请分别编写人设与开场白')
  }
  let wbEntries = []
  let constantWbChars = 0
  try {
    wbEntries = readWorldbookSource(src).entries
    add('ok', 'worldbook', '世界书结构有效')
    add('ok', 'worldbook-count', '世界书 ' + wbEntries.length + ' 条')
    for (const e of wbEntries) {
      if (typeof e.comment === 'string' && e.comment.length > 20) add('error', 'worldbook-comment', '条目标题超过 20 字符：' + e.comment)
      if (typeof e.content !== 'string' || !e.content.trim()) add('error', 'worldbook-content', '条目内容为空：' + (e.comment || e.uid))
      else if (e.content.length > 3000) add('error', 'worldbook-content-size', '条目内容超过 3000 字符：' + (e.comment || e.uid) + '（' + e.content.length + '）')
      if (e && e.disable !== true && e.constant === true && typeof e.content === 'string') {
        const prob = e.probability === undefined || e.probability === null ? 100 : Number(e.probability)
        if (Number.isFinite(prob) && prob >= 100) constantWbChars += e.content.length
      }
    }
  } catch (e) { add('error', 'worldbook', e.message) }
  const fixedTransmissionChars = persona.length + constantWbChars
  // The publish thresholds only matter for a card that is actually prepared for
  // public release; otherwise an unconditional inRange:false reads like a failed
  // check even when errors is 0.
  const publishDoc = readPublish(project, assets)
  const publishConfigured = publishDoc.exists === true && (
    (Array.isArray(publishDoc.partitions) && publishDoc.partitions.length > 0) ||
    (Array.isArray(publishDoc.tags) && publishDoc.tags.length > 0) ||
    (Array.isArray(publishDoc.openings) && publishDoc.openings.length > 0) ||
    (typeof publishDoc.cover === 'string' && publishDoc.cover.length > 0)
  )
  const publishMetrics = (opts.publish === true || publishConfigured) ? {
    fixedTransmissionChars,
    constantWorldbookChars: constantWbChars,
    personaChars: persona.length,
    beginningChars: beginning.length,
    inRange: fixedTransmissionChars >= 2000 && fixedTransmissionChars <= 15000 && beginning.length >= 200
  } : null
  if (opts.publish === true) {
    const txOk = fixedTransmissionChars >= 2000 && fixedTransmissionChars <= 15000
    add(txOk ? 'ok' : 'error', 'publish-transmission', '公开固定传输字符 ' + fixedTransmissionChars + ' / 2000–15000（人设 ' + persona.length + ' + 常驻 100% 世界书 ' + constantWbChars + '）')
    const begOk = beginning.length >= 200
    add(begOk ? 'ok' : 'error', 'publish-beginning', '公开开场白 ' + beginning.length + ' / ≥200 字符')
  }
  const publishCheckRes = validatePublish(project, null, {
    publish: opts.publish === true,
    persona,
    beginning,
    worldbookEntries: wbEntries,
    assets
  })
  for (const p of publishCheckRes.problems) {
    add(p.level === 'warning' ? 'warn' : 'error', p.code, p.message, { origin: 'publish' })
  }
  const artPath = path.join(src, 'artwork.json')
  if (fs.existsSync(artPath)) {
    const art = parse('artwork', artPath)
    if (art) {
      const names = new Set()
      ;(Array.isArray(art.items) ? art.items : []).forEach((item, index) => {
        const name = String(item && item.name || '').trim()
        const url = String(item && item.src || '').trim()
        if (!name) add('error', 'artwork', '第 ' + (index + 1) + ' 条资产缺少名字')
        else if (names.has(name)) add('error', 'artwork', '资产名重复：' + name)
        else names.add(name)
        if (!isRemoteAsset(url)) add('error', 'artwork', '资产 ' + (name || '#' + (index + 1)) + ' 的地址不是外链：' + url)
        if (item && item.tags !== undefined) {
          try { normalizeAssetTags(item.tags, '资产 ' + (name || '#' + (index + 1)) + ' 的 tags') }
          catch (e) { add('error', 'artwork-tags', e.message) }
        }
      })
      const groupProblems = assetGroupProblems(Array.isArray(art.items) ? art.items : [], art.groups)
      for (const problem of groupProblems) add('error', 'artwork-groups', problem)
      if (Array.isArray(art.groups) && art.groups.length && !groupProblems.length) {
        add('ok', 'artwork-groups', '资产组 ' + art.groups.length + ' 组')
      }
      add('ok', 'artwork', '资产表 ' + (Array.isArray(art.items) ? art.items.length : 0) + ' 条')
    }
  }
  const artDataForCheck = rawArtwork(project)
  const assetGroups = effectiveAssetGroups(artDataForCheck.items, artDataForCheck.groups)
  const sbkConfig = parse('sbk-config', path.join(src, 'sbk.config.json'))
  const dynamicTriggerNames = new Set()
  if (sbkConfig && typeof sbkConfig === 'object' && !Array.isArray(sbkConfig)) {
    prepareRuntime(project, sbkConfig)
    const statusbar = summarizeStatusbar(sbkConfig)
    add(
      statusbar.chars > statusbar.limit ? 'error' : statusbar.chars >= statusbar.limit - 10 ? 'warn' : 'ok',
      'statusbar-capacity',
      'statusbar ' + statusbar.chars + '/' + statusbar.limit + ' 字符（' + statusbar.placeholders +
        ' 个占位符，' + statusbar.ruleCount + ' 条项目规则，余量 ' + statusbar.remaining + '）'
    )
    const annotations = sceneRuleAnnotations(sbkConfig)
    for (const problem of annotations.problems) add('error', 'rule-annotation', problem)
    for (const name of annotations.names) dynamicTriggerNames.add(name)
    for (const problem of ruleFileProblems(project, sbkConfig)) add('error', 'rule-file', problem)
    try {
      const resolved = JSON.parse(JSON.stringify(sbkConfig))
      resolveSceneRules(project, resolved)
      const expanded = expandAssetStrings(resolved, assets, 'sbk.config.json', '', assetGroups)
      for (const rule of expanded.sceneRules || []) {
        for (const error of scriptSyntaxErrors(rule.replaceString, { allowPlaceholders: false })) {
          add('error', 'rule-script-syntax', '规则[' + rule.scriptName + '] 脚本语法：' +
            (error.line ? '第 ' + error.line + ' 行 ' : '') + error.message, {
            rule: rule.scriptName, line: error.line || undefined
          })
        }
        for (const cssErr of hostCssProblems(rule.replaceString)) {
          add(cssErr.level === 'warning' ? 'warn' : 'error', cssErr.code, '规则[' + rule.scriptName + '] ' + cssErr.message, {
            origin: 'rules', rule: rule.scriptName
          })
        }
      }
    } catch (e) {
      add('error', 'rule-file', String(e.message || e))
    }
    if (sbkConfig.hostStyles !== undefined) {
      if (!Array.isArray(sbkConfig.hostStyles)) {
        add('error', 'host-styles', 'sbk.config.json 的 hostStyles 必须是 CSS 文件路径数组', { origin: 'rules' })
      } else {
        let validHostFiles = 0
        const coveredRoots = new Set()
        for (const [idx, entry] of sbkConfig.hostStyles.entries()) {
          if (typeof entry !== 'string' || !entry.trim()) {
            add('error', 'host-styles', 'hostStyles[' + idx + '] 必须是非空相对路径字符串', { origin: 'rules' })
            continue
          }
          const rel = entry.trim().replace(/\\/g, '/')
          let abs = null
          try {
            abs = resolveInside(src, rel, { mustExist: true })
          } catch (err) {
            add('error', 'host-styles', 'hostStyles[' + idx + '] 文件不可读取（' + rel + '）：' + String(err && err.message || err), { origin: 'rules', rule: rel })
            continue
          }
          if (!fs.statSync(abs).isFile()) {
            add('error', 'host-styles', 'hostStyles[' + idx + '] 不是文件：' + rel, { origin: 'rules', rule: rel })
            continue
          }
          const css = readText(abs)
          const res = validateHostStyleCss(css, { strictHostOnly: true })
          for (const p of res.problems) {
            add(p.level === 'warning' ? 'warn' : 'error', p.code, '宿主样式[' + rel + '] ' + p.message, { origin: 'rules', rule: rel })
          }
          if (res.ok) validHostFiles += 1
          for (const r of res.styledRoots) coveredRoots.add(r)
        }
        if (sbkConfig.hostStyles.length && validHostFiles === sbkConfig.hostStyles.length) {
          add('ok', 'host-styles', '宿主弹窗样式 ' + validHostFiles + ' 个文件通过（覆盖 ' + coveredRoots.size + ' / 21 个开放根）', { origin: 'rules' })
        }
      }
    }
  }
  let contentSchema = null
  if (project.content) {
    if (!project.content.schema) {
      add('error', 'content', '项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
    } else {
      const schema = parse('content-schema', contentSchemaPath(project))
      contentSchema = schema
      const data = parse('content-data', contentDataPath(project))
      if (schema && data) {
        const wrong = validateData(schema, data, { assets })
        if (wrong.length) for (const m of wrong) add('error', 'content', m)
        else {
          const summary = summaryOf(schema, data)
          add('ok', 'content', '内容数据校验通过（' + summary.records + ' 条记录 / ' + summary.collections.length + ' 个集合 / ' + summary.singletons.length + ' 个单例）')
        }
        try { resolveContentAssets(schema, data, assets, assetGroups) }
        catch (e) { if (!checks.some((item) => item.message === e.message)) add('error', 'asset-ref', e.message) }
        for (const [name, rel] of Object.entries(schema.views || {})) {
          try {
            const file = viewPath(src, rel)
            if (!fs.existsSync(file)) add('error', 'content-view', '视图[' + name + ']文件不存在：' + rel)
          } catch (e) { add('error', 'content-view', e.message) }
        }
        if (sbkConfig) for (const item of schema.inject || []) {
          if (!(sbkConfig.sceneRules || []).some((rule) => rule.scriptName === item.rule)) add('error', 'content-inject', '视图注入目标不存在：' + item.rule)
        }
      }
    }
  }
  let regexPath = path.join(project.dir, '.mmd', 'regex.json')
  let builtReport = null
  let ruleSizes = null
  const mergeBuildProblems = (report) => {
    for (const problem of (report && report.problems) || []) {
      if (problem.level !== 'error' && problem.level !== 'warning') continue
      if (problem.level === 'warning' && isDynamicDeadRuleWarning(problem.message, dynamicTriggerNames)) continue
      if (checks.some((row) => row.code === problem.code && row.message === problem.message)) continue
      if (problem.rule && checks.some((row) => row.code === problem.code && row.rule === problem.rule)) continue
      add(problem.level === 'warning' ? 'warn' : 'error', problem.code, problem.message, {
        origin: problem.origin, rule: problem.rule, line: problem.line
      })
    }
  }
  if (!fs.existsSync(regexPath) || opts.build) {
    if (opts.build) {
      try {
        builtReport = await buildProject(root, slug, config)
        if (builtReport.ruleSizes) ruleSizes = builtReport.ruleSizes
        if (builtReport.ok) {
          add('ok', 'build', '构建完成')
          mergeBuildProblems(builtReport)
        } else {
          add('error', 'build-failed', '构建失败：' + (builtReport.errors || 0) + ' 个错误', { origin: 'build' })
          mergeBuildProblems(builtReport)
        }
      } catch (e) {
        add('error', 'build-failed', String(e.message || e), { origin: 'build' })
        if (e && e.ruleSizes) ruleSizes = e.ruleSizes
        // buildRunnerFailure attaches parsed/classified problems. The catch row
        // above is already the build-failed summary; skipping a second one keeps
        // check.problems stable while still merging rule/assets/sbk detail.
        mergeBuildProblems({ problems: (e.problems || []).filter((problem) => problem.code !== 'build-failed') })
      }
    } else add('error', 'build-failed', '尚未构建：先运行 mmd_build', { origin: 'build' })
  }
  let ruleCounts = null
  let builtRegex = null
  if (fs.existsSync(regexPath)) {
    const py = await pythonOf()
    for (const [type, file] of [['regex', regexPath], ['worldbook', path.join(project.dir, '.mmd', 'worldbook.json')]]) {
      if (!fs.existsSync(file)) continue
      const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'validate.py'), file, '--type', type, '--platform', 'mmdsandbox'], { timeout: 120000 })
      const rows = parseValidator(r.stdout + '\n' + r.stderr)
      const shown = rows.filter((row) => !(row.level === 'warn' && isDynamicDeadRuleWarning(row.message, dynamicTriggerNames)))
      for (const row of shown) if (row.level !== 'ok') add(row.level, 'validate-' + type, row.message)
      add(r.code === 0 ? 'ok' : 'error', 'validate-' + type, type + ' 校验 exit ' + r.code + '（' + shown.filter((x) => x.level === 'error').length + ' error / ' + shown.filter((x) => x.level === 'warn').length + ' warn）')
    }
    const regex = parse('built-regex', regexPath)
    builtRegex = regex
    if (regex?.regex_scripts) {
      ruleSizes = computeRuleSizes(regex, sbkConfig)
      const max = ruleSizes.max ? ruleSizes.max.chars : 0
      add(
        max <= 20000 ? 'ok' : 'error',
        'rule-size',
        ruleSizes.max
          ? ('最长规则 ' + max + ' / ' + RULE_SIZE_LIMIT + ' 字符（编辑器上限 20000，最长：' + ruleSizes.max.scriptName + '，余量 ' + ruleSizes.max.remaining + '）')
          : ('无规则（0 / ' + RULE_SIZE_LIMIT + ' 字符）')
      )
      // build.json is authoritative: check and inspect must agree with the
      // build that produced this regex, even if content views changed cfg.
      ruleCounts = readRuleCounts(project, sbkConfig) || ruleCountsFrom(regex, sbkConfig)
      const total = ruleCounts.total
      add(total <= 130 ? 'ok' : 'error', 'rule-count', '规则数 ' + total + ' / 130（项目 ' + ruleCounts.project + ' / SBK 运行时 ' + ruleCounts.runtime + '）')
    }
  }
  for (const p of collectWiringProblems(builtRegex, contentSchema)) {
    if (!checks.some((row) => row.code === p.code && row.message === p.message)) {
      add('warn', p.code, p.message, { origin: p.origin, rule: p.rule })
    }
  }
  const buildJson = path.join(project.dir, '.mmd', 'build.json')
  // A fresh build already merged its problems above; never read the same report
  // twice. Old build.json files have no problems and fall back to message text.
  if (fs.existsSync(buildJson) && !builtReport) {
    try {
      const report = JSON.parse(fs.readFileSync(buildJson, 'utf8'))
      if (Array.isArray(report.problems)) {
        for (const problem of report.problems) {
          if (problem.level !== 'error' && problem.level !== 'warning') continue
          if (problem.level === 'warning' && isDynamicDeadRuleWarning(problem.message, dynamicTriggerNames)) continue
          if (checks.some((row) => row.code === problem.code && row.message === problem.message)) continue
          add(problem.level === 'warning' ? 'warn' : 'error', problem.code, problem.message, {
            origin: problem.origin, rule: problem.rule, line: problem.line
          })
        }
      } else {
        for (const message of report.warningMessages || []) {
          if (!isDynamicDeadRuleWarning(message, dynamicTriggerNames)) add('warn', 'build-warn', message)
        }
        for (const message of report.errorMessages || []) add('error', 'build-error', message)
      }
    } catch {}
  }
  const runtimeManifest = readRuntimeManifest(project)
  const currentVersion = pluginVersion()
  if (runtimeManifest && runtimeManifest.pluginVersion && currentVersion && runtimeManifest.pluginVersion !== currentVersion) {
    add('warn', 'runtime-version',
      '卡内运行时由插件 ' + runtimeManifest.pluginVersion + ' 构建，当前插件 ' + currentVersion + '；重新构建可对齐',
      { origin: 'runtime' })
  }
  const problems = checks.filter((row) => row.level !== 'ok').map((row) => {
    const problem = {
      level: row.level === 'warn' ? 'warning' : 'error',
      origin: row.origin || originForCode(row.code),
      code: row.code,
      message: row.message
    }
    if (row.rule) problem.rule = row.rule
    if (row.line) problem.line = row.line
    return problem
  })
  const errors = checks.filter((c) => c.level === 'error')
  return {
    ok: errors.length === 0, slug, checkedAt: new Date().toISOString(),
    errors: errors.length, warnings: checks.filter((c) => c.level === 'warn').length,
    ruleCounts, ruleSizes, assetCount: assetCountOf(project), publishMetrics,
    pluginVersion: currentVersion, runtimeModules: runtimeModulesOf(runtimeManifest),
    problems, checks
  }
}
