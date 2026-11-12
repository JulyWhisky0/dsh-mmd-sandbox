import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  validateSchema, validateData, summaryOf, fieldsOf, singletonFields, fieldOptions,
  newRecordTemplate, newSingletonTemplate, normalizeRecord, normalizeSingleton,
  renderViews, injectViews, contentStats as schemaContentStats, viewPath
} from './content-schema.mjs'
import { resolveSceneRules, sceneRuleAnnotations, scriptSyntaxErrors, ruleFileProblems, listRules, readRule, patchRule } from './rules.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = path.join(HERE, '..', '..')
const VENDOR = path.join(HERE, '..', 'vendor')
const PROJECTS_DIR = 'projects'
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/
const CONTENT_ID_RE = /^[a-z0-9][a-z0-9_-]*$/
const FAVICON_LINK = '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZDc5YWIwIiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIj48cGF0aCBkPSJNNCA1LjVoNi41djZINHpNMTMuNSA1LjVIMjB2NmgtNi41ek00IDEyLjVoNi41djZINHpNMTMuNSAxMi41SDIwdjZoLTYuNXoiLz48cGF0aCBkPSJNNy4zIDcuOGguMU0xNi44IDcuOGguMU03LjMgMTQuOGguMU0xNi44IDE0LjhoLjEiIHN0cm9rZS13aWR0aD0iMi40Ii8+PC9zdmc+">'

/**
 * Resolve the workspace a call belongs to: the agent's session cwd when the
 * host exposes one, then an explicit config root, then the process cwd.
 * The plugin never carries a machine path of its own.
 */
export function workspaceOf(config = {}, exec) {
  const agent = exec && exec.agent
  const candidates = [
    config.root,
    agent && agent.cwd,
    agent && agent.meta && agent.meta.cwd,
    agent && agent.session && agent.session.cwd,
    agent && agent.session && agent.session.header && agent.session.header.cwd
  ]
  for (const c of candidates) if (typeof c === 'string' && c.trim()) return path.resolve(c.trim())
  return process.cwd()
}

export function defaultRoot(config = {}, exec) {
  return workspaceOf(config, exec)
}

export function projectsDir(root) {
  return path.join(root, PROJECTS_DIR)
}

export function listProjects(root) {
  const dir = projectsDir(root)
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => {
    const p = path.join(dir, e.name)
    let meta = {}
    try { meta = JSON.parse(fs.readFileSync(path.join(p, 'project.json'), 'utf8')) } catch {}
    return { slug: e.name, ...meta, dir: p }
  })
}

export function projectDir(root, slug) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error('非法项目 slug：' + slug)
  const p = path.join(projectsDir(root), slug)
  if (!fs.existsSync(p)) throw new Error('项目不存在：' + slug)
  return p
}

export function loadProject(root, slug) {
  const dir = projectDir(root, slug)
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'))
  return { ...meta, slug, dir }
}

function readText(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') }
function readJson(p) { return JSON.parse(readText(p)) }
function writeJson(p, v) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n') }

function contentRel(rel, fallback) {
  const value = String(rel || fallback || '').trim()
  if (!value || path.isAbsolute(value) || value.split(/[\\/]+/).includes('..')) throw new Error('内容文件路径必须位于项目 src 内：' + value)
  return value
}
function contentDataRel(project) { return contentRel(project.content && project.content.file, 'content.json') }
function contentSchemaRel(project) { return contentRel(project.content && project.content.schema, 'content.schema.json') }
function contentDataPath(project) { return path.join(project.dir, 'src', contentDataRel(project)) }
function contentSchemaPath(project) { return path.join(project.dir, 'src', contentSchemaRel(project)) }
function writeProjectMeta(project) {
  const file = path.join(project.dir, 'project.json')
  const meta = readJson(file)
  meta.content = project.content
  writeJson(file, meta)
}

function jsonToken(value) {
  return JSON.stringify(String(value)).slice(1, -1)
}

function applyTokens(text, tokens, isJson) {
  let out = text
  for (const [key, value] of Object.entries(tokens)) {
    out = out.split('{{' + key + '}}').join(isJson ? jsonToken(value) : value)
  }
  return out
}

function copyTree(src, dst, tokens) {
  const created = []
  fs.mkdirSync(dst, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name)
    const to = path.join(dst, entry.name)
    if (entry.isDirectory()) { created.push(...copyTree(from, to, tokens)); continue }
    fs.writeFileSync(to, applyTokens(fs.readFileSync(from, 'utf8'), tokens, /\.json$/i.test(entry.name)))
    created.push(to)
  }
  return created
}

/**
 * Scaffold a new card project inside the current workspace.
 * Creates <root>/projects/<slug>/ from templates/project, copies the SBK
 * runtime from the plugin, and leaves empty asset folders ready for
 * uploaded files or external image URLs.
 */
export function initProject(root, options = {}) {
  const slug = String(options.slug || '').trim()
  if (!SLUG_RE.test(slug)) throw new Error('slug 只能包含小写字母、数字和连字符，且以字母或数字开头：' + (slug || '(空)'))
  const dir = path.join(projectsDir(root), slug)
  if (fs.existsSync(dir)) throw new Error('项目已存在：' + slug)
  const template = path.join(PLUGIN_ROOT, 'templates', 'project')
  if (!fs.existsSync(template)) throw new Error('插件缺少项目模板：' + template)
  const name = String(options.name || slug).trim() || slug
  const tokens = {
    slug,
    name,
    title: String(options.title || name).trim() || name,
    summary: String(options.summary || '').trim(),
    accent: String(options.accent || '#8b5cf6').trim()
  }
  fs.mkdirSync(dir, { recursive: true })
  const files = copyTree(template, dir, tokens)
  fs.cpSync(path.join(VENDOR, 'sbk'), path.join(dir, 'src', 'sbk'), { recursive: true })
  for (const rel of ['src/presets']) {
    fs.mkdirSync(path.join(dir, rel), { recursive: true })
  }
  return {
    ok: true, slug, root, dir,
    name: tokens.name, title: tokens.title,
    files: files.map((p) => path.relative(dir, p).replace(/\\/g, '/')),
    next: ['mmd_build', 'mmd_check', 'mmd_preview']
  }
}

let pythonProbe = null

function pythonCandidates() {
  const out = []
  if (process.platform === 'win32') out.push({ cmd: 'py', args: ['-3'] })
  out.push({ cmd: 'python3', args: [] }, { cmd: 'python', args: [] })
  return out
}

async function pythonOf() {
  if (pythonProbe) return pythonProbe.value
  const failures = []
  for (const cand of pythonCandidates()) {
    const r = await run(cand.cmd, [...cand.args, '-c', 'import sys; print(sys.version)'], { timeout: 20000 })
    if (r.code === 0) {
      const value = { ...cand, version: ((r.stdout || '').trim().split(/\r?\n/)[0] || '') }
      pythonProbe = { value }
      return value
    }
    failures.push(cand.cmd + ': ' + ((r.stderr || '').trim().split(/\r?\n/).pop() || 'not found'))
  }
  throw new Error('找不到可用的 Python 3。请先安装 Python 3，并确保 python3 / python / py 在 PATH 里。\n' + failures.join('\n'))
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    let stdout = '', stderr = ''
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    const timer = setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, opts.timeout ?? 240000)
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: stderr + '\n' + error.message }) })
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, stdout, stderr }) })
  })
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')
}

function escapeAttr(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp']
const AUDIO_EXTS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac']
const VIDEO_EXTS = ['.mp4', '.webm', '.mov', '.m4v']

function assetType(src) {
  const text = String(src || '').trim()
  if (/^data:image\//i.test(text)) return 'image'
  if (/^data:audio\//i.test(text)) return 'audio'
  if (/^data:video\//i.test(text)) return 'video'
  const ext = path.extname(text.split(/[?#]/)[0].toLowerCase())
  if (IMAGE_EXTS.includes(ext)) return 'image'
  if (AUDIO_EXTS.includes(ext)) return 'audio'
  if (VIDEO_EXTS.includes(ext)) return 'video'
  return 'other'
}

const REMOTE_ASSET_RE = /^https?:\/\/[^\s]+$/i
const DATA_ASSET_RE = /^data:(?:image|audio|video)\/[a-z0-9.+-]+(?:;[^,]*)?,/i

/**
 * Card assets are remote URLs or inline data URLs only. The project no longer
 * carries an assets/ directory: a card must be portable the moment it leaves
 * the workbench, so every asset address is absolute.
 */
export function isRemoteAsset(src) {
  const text = String(src || '').trim()
  return REMOTE_ASSET_RE.test(text) || DATA_ASSET_RE.test(text)
}

function artworkItems(project) {
  try {
    const data = readJson(path.join(project.dir, 'src', 'artwork.json'))
    return Array.isArray(data.items) ? data.items : []
  } catch { return [] }
}

function itemType(item) {
  const declared = String(item && item.type || '').toLowerCase()
  if (['image', 'audio', 'video', 'other'].includes(declared)) return declared
  return assetType(item && item.src)
}

// artRules() was removed: the asset table is a registry, not an injector.
// assetRule() below builds one candidate rule on demand; build never calls it.

function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

/**
 * The asset table is the single source of truth for asset URLs. A content
 * asset field can say @name instead of copying the URL, and any string can
 * carry {{asset:name}}; both are resolved from this map at build/check time.
 */
function assetMap(project) {
  const map = new Map()
  for (const item of artworkItems(project)) {
    const name = String(item && item.name || '').trim()
    if (!name || map.has(name)) continue
    map.set(name, {
      name,
      src: String(item && item.src || '').trim(),
      type: itemType(item),
      note: item && item.note ? String(item.note) : undefined
    })
  }
  return map
}

function assetSrc(assets, name, where) {
  const item = assets.get(name)
  if (!item) throw new Error(where + ' 引用不存在的资产：' + name)
  const src = String(item.src || '').trim()
  if (!src) throw new Error(where + ' 引用的资产没有地址：' + name)
  return src
}

const ASSET_TOKEN_RE = /\{\{\s*asset:([^{}]*?)\s*\}\}/g

/**
 * Expand {{asset:name}} in every string value, recursively. Objects are
 * cloned so the caller's config/data is never half-resolved when a name is
 * missing.
 */
function expandAssetStrings(value, assets, where, at = '') {
  if (typeof value === 'string') {
    return value.replace(ASSET_TOKEN_RE, (_match, rawName) => {
      const name = String(rawName || '').trim()
      if (!name) throw new Error(where + (at ? ' 的 ' + at : '') + '：{{asset:}} 缺少资产名')
      return assetSrc(assets, name, where + (at ? ' 的 ' + at : ''))
    })
  }
  if (Array.isArray(value)) return value.map((item, index) => expandAssetStrings(item, assets, where, at + '[' + index + ']'))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = expandAssetStrings(item, assets, where, at ? at + '.' + key : key)
    return out
  }
  return value
}

/**
 * Resolve content data for build/render: asset fields may use @name, and any
 * string may use {{asset:name}}. Schema field types decide where @ is legal;
 * the global pass then replaces placeholders in every string.
 */
function resolveContentAssets(schema, data, assets) {
  const out = cloneJson(data)
  const resolveFields = (fields, row, where) => {
    for (const field of fields) {
      if (field.type !== 'asset') continue
      const value = row[field.key]
      if (typeof value !== 'string') continue
      const text = value.trim()
      if (!text.startsWith('@')) continue
      const name = text.slice(1).trim()
      if (!name) throw new Error(where + '.' + field.key + '：@ 后必须是非空资产名')
      row[field.key] = assetSrc(assets, name, where + '.' + field.key)
    }
  }
  for (const [id, rows] of Object.entries(out.collections || {})) {
    const collection = (schema.collections || {})[id]
    if (!collection || !Array.isArray(rows)) continue
    const fields = fieldsOf(schema, collection.type)
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue
      resolveFields(fields, row, '内容数据.collections.' + id)
    }
  }
  for (const [id, row] of Object.entries(out.singletons || {})) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue
    resolveFields(singletonFields(schema, id), row, '内容数据.singletons.' + id)
  }
  return expandAssetStrings(out, assets, '内容数据')
}

/**
 * Build one scene rule for an image asset on demand. The asset table is a
 * registry, not an injector: build and preview never call this. A model reads
 * the asset list, then decides whether a {{art:name}} replacement is worth a
 * rule slot. The result is returned only; nothing is written to disk.
 *
 * opts: name (required), template, className, alt, loading.
 * A template understands {src} {name} {alt} {class} {loading}; every value is
 * HTML-attribute escaped before it is substituted.
 */
export function assetRule(root, slug, opts = {}) {
  const project = loadProject(root, slug)
  const name = String(opts.name || '').trim()
  if (!name) throw new Error('assetRule 需要资产名 name')
  const item = artworkItems(project).find((row) => String(row && row.name || '').trim() === name)
  if (!item) throw new Error('资产表里没有名字为「' + name + '」的资产')
  const type = itemType(item)
  if (type !== 'image') throw new Error('只有 image 资产能生成 {{art:名}} 规则：' + name + ' 的类型是 ' + type)
  const src = String(item.src || '').trim()
  if (!src) throw new Error('资产缺少地址：' + name)
  if (!isRemoteAsset(src)) throw new Error('资产地址不是 http(s) 外链或 data URL：' + name)
  const className = opts.className === undefined || opts.className === null ? 'mmd-art' : String(opts.className).trim()
  const alt = opts.alt === undefined || opts.alt === null ? name : String(opts.alt)
  const loading = String(opts.loading === undefined || opts.loading === null ? '' : opts.loading).trim()
  if (loading && loading !== 'lazy' && loading !== 'eager') throw new Error('loading 只能是 lazy 或 eager：' + loading)
  const template = String(opts.template === undefined || opts.template === null ? '' : opts.template).trim()
  let replaceString
  if (template) {
    replaceString = template
      .split('{src}').join(escapeAttr(src))
      .split('{name}').join(escapeAttr(name))
      .split('{alt}').join(escapeAttr(alt))
      .split('{class}').join(escapeAttr(className))
      .split('{loading}').join(escapeAttr(loading))
  } else {
    const attrs = []
    if (className) attrs.push('class="' + escapeAttr(className) + '"')
    attrs.push('src="' + escapeAttr(src) + '"', 'alt="' + escapeAttr(alt) + '"')
    if (loading) attrs.push('loading="' + escapeAttr(loading) + '"')
    replaceString = '<img ' + attrs.join(' ') + '>'
  }
  return {
    ok: true,
    slug,
    name,
    type,
    src,
    scriptName: 'mmd-art-' + name,
    findRegex: '/' + escapeRegex('{{art:' + name + '}}') + '/g',
    replaceString
  }
}

async function injectedConfig(project, opts = {}) {
  const src = path.join(project.dir, 'src')
  let cfg = readJson(path.join(src, 'sbk.config.json'))
  cfg.beginning = readText(path.join(src, 'beginning.txt'))
  cfg.personality = readText(path.join(src, 'persona.txt'))
  cfg.assetDir = 'sbk'
  cfg.presets = project.build.presets || []
  let contentStats = null
  const assets = assetMap(project)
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
  cfg = expandAssetStrings(cfg, assets, 'sbk.config.json')
  if (project.content) {
    if (!project.content.schema) throw new Error('项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
    const schema = readJson(contentSchemaPath(project))
    const data = readJson(contentDataPath(project))
    const wrong = [...validateSchema(schema), ...validateData(schema, data, { assets })]
    if (wrong.length) throw new Error('内容数据校验失败：\n' + wrong.join('\n'))
    const resolvedData = resolveContentAssets(schema, data, assets)
    const rendered = await renderViews(src, schema, resolvedData, { assets })
    injectViews(schema, cfg, rendered)
    contentStats = schemaContentStats(schema, resolvedData)
  }
  if (opts.contentOnly) return { cfg, contentStats, dynamicTriggerNames: annotations.names }
  return { cfg, contentStats, dynamicTriggerNames: annotations.names }
}

function parseBuildMessages(text) {
  const out = { errors: [], warnings: [] }
  let section = null
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (/^ERROR\s+\d+/.test(line)) { section = 'errors'; continue }
    if (/^WARN\s+\d+/.test(line)) { section = 'warnings'; continue }
    if (/^(说明|复核建议)/.test(line)) { section = null; continue }
    const hit = line.match(/^!\s*(.+)$/)
    if (hit && section) out[section].push(hit[1].trim())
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

// assets 白名单的落地清单（build_sbk.py --runtime-out 写出）。缺文件返回 null：
// 尚未构建过的项目、或构建失败时都不该让 inspect 抛异常。
function readRuntimeManifest(project) {
  const file = path.join(project.dir, '.mmd', 'sbk-runtime.json')
  if (!fs.existsSync(file)) return null
  try {
    const doc = readJson(file)
    if (!doc || !Array.isArray(doc.bundled)) return null
    const names = (v) => (Array.isArray(v) ? v : []).map(String)
    return {
      total: Number(doc.total) || 0,
      explicit: doc.explicit === true,
      bundled: names(doc.bundled),
      auto: names(doc.auto),
      skipped: names(doc.skipped)
    }
  } catch { return null }
}

export async function buildProject(root, slug, config = {}) {
  const project = loadProject(root, slug)
  const src = path.join(project.dir, 'src')
  const outDir = path.join(project.dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const started = Date.now()
  const { cfg, contentStats, dynamicTriggerNames } = await injectedConfig(project)
  const tempCfg = path.join(src, '.sbk.build.json')
  fs.writeFileSync(tempCfg, JSON.stringify(cfg))
  const outRegex = path.join(outDir, 'regex.json')
  // 运行时装配清单：build_sbk.py 按 src/sbk.config.json 的可选 assets 白名单算出
  // bundled / auto（依赖闭包补齐）/ skipped，落盘成 .mmd/sbk-runtime.json，
  // 供 build.json、mmd_build 返回值与 mmd_project inspect 共用。
  const runtimeFile = path.join(outDir, 'sbk-runtime.json')
  try {
    const py = await pythonOf()
    const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'build_sbk.py'), tempCfg, '--out', outRegex, '--runtime-out', runtimeFile], { cwd: src, timeout: 240000 })
    if (r.code !== 0) throw new Error('build_sbk.py 失败（exit ' + r.code + '）：\n' + ((r.stderr || '') + (r.stdout || '')).slice(-6000))
    const text = r.stdout || ''
    const messages = parseBuildMessages(text)
    const warnings = messages.warnings.filter((message) => !isDynamicDeadRuleWarning(message, dynamicTriggerNames))
    const builderErrors = Number((text.match(/ERROR\s+(\d+)/) || [0, 0])[1])
    const scriptErrors = []
    for (const rule of cfg.sceneRules || []) {
      for (const error of scriptSyntaxErrors(rule.replaceString)) {
        scriptErrors.push({ scriptName: rule.scriptName, ...error })
      }
    }
    fs.writeFileSync(path.join(outDir, 'worldbook.json'), readText(path.join(src, 'worldbook.json')))
    fs.writeFileSync(path.join(outDir, 'persona.txt'), readText(path.join(src, 'persona.txt')))
    const logFile = path.join(outDir, 'build.log')
    fs.writeFileSync(logFile, text)
    const built = readJson(outRegex)
    const total = Array.isArray(built.regex_scripts) ? built.regex_scripts.length : 0
    const projectCount = Math.min(Array.isArray(cfg.sceneRules) ? cfg.sceneRules.length : 0, total)
    const ruleCounts = { total, project: projectCount, runtime: total - projectCount }
    // 注意 ruleCounts.runtime 是「运行时规则条数」，与这里的 runtime（模块装配清单）
    // 不是一回事：前者按规则算，后者按 src/sbk 下的模块算。
    const runtime = readRuntimeManifest(project)
    const report = {
      ok: r.code === 0 && builderErrors === 0 && scriptErrors.length === 0,
      slug, builtAt: new Date().toISOString(), ms: Date.now() - started,
      bytes: { regex: fs.statSync(outRegex).size, worldbook: fs.statSync(path.join(outDir, 'worldbook.json')).size, persona: fs.statSync(path.join(outDir, 'persona.txt')).size },
      errors: builderErrors + scriptErrors.length,
      builderErrors,
      warnings: warnings.length,
      warningMessages: warnings,
      errorMessages: messages.errors,
      ruleCounts,
      runtime,
      scriptErrors,
      content: contentStats,
      logFile,
      log: text.slice(-12000),
      stderr: r.stderr.slice(-4000)
    }
    writeJson(path.join(outDir, 'build.json'), report)
    return report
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
  const add = (level, code, message) => checks.push({ level, code, message })
  const parse = (name, p) => {
    try { const v = readJson(p); add('ok', name, 'JSON 可解析'); return v }
    catch (e) { add('error', name, 'JSON 解析失败：' + e.message); return null }
  }
  const persona = readText(path.join(src, 'persona.txt'))
  const beginning = readText(path.join(src, 'beginning.txt'))
  add(persona.length <= 10000 ? 'ok' : 'error', 'persona-size', '人设 ' + persona.length + ' / 10000 字符')
  add(beginning.length <= 4000 ? 'ok' : 'error', 'beginning-size', '开场白 ' + beginning.length + ' / 4000 字符')
  const wb = parse('worldbook', path.join(src, 'worldbook.json'))
  if (wb) {
    const entries = wb.entries && !Array.isArray(wb.entries) ? Object.values(wb.entries) : (Array.isArray(wb.entries) ? wb.entries : [])
    add(entries.length ? 'ok' : 'error', 'worldbook-count', '世界书 ' + entries.length + ' 条')
    for (const e of entries) {
      if (typeof e.comment === 'string' && e.comment.length > 20) add('error', 'worldbook-comment', '条目标题超过 20 字符：' + e.comment)
      if (typeof e.content !== 'string' || !e.content.trim()) add('error', 'worldbook-content', '条目内容为空：' + (e.comment || e.uid))
    }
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
      })
      add('ok', 'artwork', '资产表 ' + (Array.isArray(art.items) ? art.items.length : 0) + ' 条')
    }
  }
  const sbkConfig = parse('sbk-config', path.join(src, 'sbk.config.json'))
  const dynamicTriggerNames = new Set()
  if (sbkConfig) {
    const annotations = sceneRuleAnnotations(sbkConfig)
    for (const problem of annotations.problems) add('error', 'rule-annotation', problem)
    for (const name of annotations.names) dynamicTriggerNames.add(name)
    for (const problem of ruleFileProblems(project, sbkConfig)) add('error', 'rule-file', problem)
    try {
      const resolved = JSON.parse(JSON.stringify(sbkConfig))
      resolveSceneRules(project, resolved)
      expandAssetStrings(resolved, assets, 'sbk.config.json')
      for (const rule of resolved.sceneRules || []) {
        for (const error of scriptSyntaxErrors(rule.replaceString)) {
          add('error', 'script-syntax', '规则[' + rule.scriptName + '] 脚本语法：' +
            (error.line ? '第 ' + error.line + ' 行 ' : '') + error.message)
        }
      }
    } catch (e) {
      add('error', 'rule-file', String(e.message || e))
    }
  }
  if (project.content) {
    if (!project.content.schema) {
      add('error', 'content', '项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
    } else {
      const schema = parse('content-schema', contentSchemaPath(project))
      const data = parse('content-data', contentDataPath(project))
      if (schema && data) {
        const wrong = validateData(schema, data, { assets })
        if (wrong.length) for (const m of wrong) add('error', 'content', m)
        else {
          const summary = summaryOf(schema, data)
          add('ok', 'content', '内容数据校验通过（' + summary.records + ' 条记录 / ' + summary.collections.length + ' 个集合 / ' + summary.singletons.length + ' 个单例）')
        }
        try { resolveContentAssets(schema, data, assets) }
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
  if (!fs.existsSync(regexPath) || opts.build) {
    if (opts.build) {
      try { await buildProject(root, slug, config); add('ok', 'build', '构建完成') }
      catch (e) { add('error', 'build', e.message) }
    } else add('error', 'build', '尚未构建：先运行 mmd_build')
  }
  let ruleCounts = null
  if (fs.existsSync(regexPath)) {
    const py = await pythonOf()
    for (const [type, file] of [['regex', regexPath], ['worldbook', path.join(project.dir, '.mmd', 'worldbook.json')]]) {
      if (!fs.existsSync(file)) continue
      const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'validate.py'), file, '--type', type, '--platform', 'mmdsandbox'], { timeout: 120000 })
      const rows = parseValidator(r.stdout + '\n' + r.stderr)
      const shown = rows.filter((row) => !(row.level === 'warn' && isDynamicDeadRuleWarning(row.message, dynamicTriggerNames)))
      for (const row of shown) if (row.level !== 'ok') checks.push({ level: row.level, code: 'validate-' + type, message: row.message })
      add(r.code === 0 ? 'ok' : 'error', 'validate-' + type, type + ' 校验 exit ' + r.code + '（' + shown.filter((x) => x.level === 'error').length + ' error / ' + shown.filter((x) => x.level === 'warn').length + ' warn）')
    }
    const regex = parse('built-regex', regexPath)
    if (regex?.regex_scripts) {
      const max = Math.max(...regex.regex_scripts.map((r) => String(r.replaceString || '').length))
      add(max <= 20000 ? 'ok' : 'error', 'rule-size', '最长规则 ' + max + ' / 20000 字符')
      const total = regex.regex_scripts.length
      const projectCount = Math.min(Array.isArray(sbkConfig?.sceneRules) ? sbkConfig.sceneRules.length : total, total)
      ruleCounts = { total, project: projectCount, runtime: total - projectCount }
      add(total <= 130 ? 'ok' : 'error', 'rule-count', '规则数 ' + total + ' / 130（项目 ' + ruleCounts.project + ' / SBK 运行时 ' + ruleCounts.runtime + '）')
    }
  }
  const buildJson = path.join(project.dir, '.mmd', 'build.json')
  if (fs.existsSync(buildJson)) {
    try {
      const report = JSON.parse(fs.readFileSync(buildJson, 'utf8'))
      for (const message of report.warningMessages || []) {
        if (!isDynamicDeadRuleWarning(message, dynamicTriggerNames)) add('warn', 'build-warn', message)
      }
      for (const message of report.errorMessages || []) add('error', 'build-error', message)
    } catch {}
  }
  const errors = checks.filter((c) => c.level === 'error')
  return { ok: errors.length === 0, slug, checkedAt: new Date().toISOString(), errors: errors.length, warnings: checks.filter((c) => c.level === 'warn').length, ruleCounts, checks }
}

function collectFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) collectFiles(file, out)
    else out.push(file)
  }
  return out
}

/**
 * Every file buildProject can read. Preview freshness must follow the build
 * inputs, not only regex.json: editing persona/beginning/SBK/content/rules and
 * forgetting mmd_build otherwise shows the previous card without any warning.
 */
function buildInputMtimeMs(project) {
  const src = path.join(project.dir, 'src')
  const files = [
    path.join(project.dir, 'project.json'),
    path.join(src, 'persona.txt'),
    path.join(src, 'beginning.txt'),
    path.join(src, 'worldbook.json'),
    path.join(src, 'sbk.config.json'),
    path.join(src, 'artwork.json')
  ]
  for (const rel of project.build?.presets || []) files.push(path.resolve(src, rel))
  if (project.content) {
    files.push(contentDataPath(project))
    if (project.content.schema) files.push(contentSchemaPath(project))
  }
  collectFiles(path.join(src, 'rules'), files)
  collectFiles(path.join(src, 'presets'), files)
  collectFiles(path.join(src, 'sbk'), files)
  collectFiles(src, files)
  let newest = 0
  for (const file of files) {
    try {
      const st = fs.statSync(file)
      if (st.isFile() && st.mtimeMs > newest) newest = st.mtimeMs
    } catch {}
  }
  return newest
}

/**
 * Read-only preview status. The workbench uses this to decide between an
 * instant cached open and a full regeneration, so a second click never pays
 * the 10–20 s build-preview cost again.
 */
export function previewAbsoluteUrl(config, url) {
  const base = String((config && config.baseUrl) || process.env.DSH_WEB_URL || '').trim()
  if (!base) return null
  try { return new URL(url, base.endsWith('/') ? base : base + '/').href } catch { return null }
}

export function previewInfo(root, slug) {
  const project = loadProject(root, slug)
  const outDir = path.join(project.dir, '.mmd')
  const inner = path.join(outDir, 'preview-inner.html')
  const regex = path.join(outDir, 'regex.json')
  const metaPath = path.join(outDir, 'preview.json')
  const exists = fs.existsSync(inner)
  let meta = {}
  try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) } catch {}
  const regexMtimeMs = fs.existsSync(regex) ? fs.statSync(regex).mtimeMs : 0
  const sourceMtimeMs = buildInputMtimeMs(project)
  const sourceStale = regexMtimeMs > 0 && sourceMtimeMs > regexMtimeMs
  const stale = !exists || Number(meta.regexMtimeMs || 0) < regexMtimeMs || sourceStale
  return {
    ok: true, slug, url: '/mmd/preview/' + slug + '/', exists, stale, sourceStale,
    bytes: exists ? fs.statSync(inner).size : 0,
    generatedAt: typeof meta.generatedAt === 'string' ? meta.generatedAt : null,
    regexMtimeMs, sourceMtimeMs
  }
}

function injectFavicon(html) {
  const text = String(html || '')
  if (/<link[^>]+rel=["'](?:shortcut )?icon/i.test(text)) return text
  const head = text.match(/<head\b[^>]*>/i)
  if (head) {
    const at = head.index + head[0].length
    return text.slice(0, at) + '\n' + FAVICON_LINK + text.slice(at)
  }
  return FAVICON_LINK + '\n' + text
}

// Cache hits from older versions may predate the favicon injection. Repair the
// existing file instead of regenerating a 10–20 s preview.
function ensurePreviewFavicon(file) {
  if (!fs.existsSync(file)) return false
  const html = fs.readFileSync(file, 'utf8')
  const next = injectFavicon(html)
  if (next === html) return false
  fs.writeFileSync(file, next)
  return true
}

export async function previewProject(root, slug, config = {}, opts = {}) {
  const project = loadProject(root, slug)
  const outDir = path.join(project.dir, '.mmd')
  const regex = path.join(outDir, 'regex.json')
  let info = previewInfo(root, slug)
  let rebuilt = false
  if (!fs.existsSync(regex) || info.sourceStale) {
    await buildProject(root, slug, config)
    rebuilt = true
    info = previewInfo(root, slug)
  }
  if (info.exists && !info.stale && opts.force !== true) {
    if (ensurePreviewFavicon(path.join(outDir, 'preview-inner.html'))) info = previewInfo(root, slug)
    return { ...info, cached: true, rebuilt, log: rebuilt ? '源文件已更新，已重建后命中缓存' : '命中预览缓存' }
  }
  const pano = path.join(outDir, 'preview.html')
  const py = await pythonOf()
  const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'build-preview.py'), regex, '--platform', 'mmdsandbox', '--mode', 'panorama', '-o', pano], { timeout: 180000 })
  if (r.code !== 0 || !fs.existsSync(pano)) throw new Error('预览生成失败：\n' + (r.stderr || r.stdout).slice(-4000))
  const html = fs.readFileSync(pano, 'utf8')
  const m = html.match(/<iframe[^>]*\bsrcdoc="([\s\S]*?)"/)
  if (!m) throw new Error('预览里找不到 iframe srcdoc')
  const decoded = m[1].replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const inner = injectFavicon(decoded)
  fs.writeFileSync(path.join(outDir, 'preview-inner.html'), inner)
  const meta = {
    generatedAt: new Date().toISOString(),
    regexMtimeMs: fs.statSync(regex).mtimeMs,
    sourceMtimeMs: buildInputMtimeMs(project),
    bytes: Buffer.byteLength(inner)
  }
  writeJson(path.join(outDir, 'preview.json'), meta)
  info = previewInfo(root, slug)
  return { ...info, cached: false, rebuilt, log: (r.stdout || '').slice(-2000) }
}

export function readArtwork(root, slug) {
  const project = loadProject(root, slug)
  let data = { items: [] }
  try { data = JSON.parse(fs.readFileSync(path.join(project.dir, 'src', 'artwork.json'), 'utf8')) } catch {}
  return { items: Array.isArray(data.items) ? data.items : [] }
}

export function saveArtwork(root, slug, items) {
  if (!Array.isArray(items)) throw new Error('items 必须是数组')
  const seen = new Set()
  const clean = items.map((item, index) => {
    const name = String(item && item.name || '').trim()
    const src = String(item && item.src || '').trim()
    const note = String(item && item.note || '').trim()
    if (!name) throw new Error('第 ' + (index + 1) + ' 条缺少名字')
    if (!src) throw new Error('第 ' + (index + 1) + ' 条缺少地址')
    if (seen.has(name)) throw new Error('资产名重复：' + name)
    seen.add(name)
    if (!isRemoteAsset(src)) {
      throw new Error('第 ' + (index + 1) + ' 条地址不是外链：' + src +
        '\n资产只接受 http(s):// 外链或 data:image|audio|video URL；项目不再保存 assets/ 本地文件。')
    }
    const declared = String(item && item.type || '').toLowerCase()
    const type = ['image', 'audio', 'video', 'other'].includes(declared) ? declared : assetType(src)
    return note ? { name, type, src, note } : { name, type, src }
  })
  const text = JSON.stringify({ items: clean }, null, 2) + '\n'
  return writeProjectFile(root, slug, 'src/artwork.json', text)
}

export function artifactPath(root, slug, name) {
  const allowed = ['persona.txt', 'worldbook.json', 'regex.json']
  if (!allowed.includes(name)) throw new Error('不允许下载：' + name)
  const project = loadProject(root, slug)
  const file = path.join(project.dir, '.mmd', name)
  if (!fs.existsSync(file)) throw new Error('还没有构建产物：' + name)
  return { file, name }
}

export function readProjectFile(root, slug, rel) {
  const base = projectDir(root, slug)
  const p = path.resolve(base, rel)
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('路径越界')
  if (!fs.existsSync(p)) throw new Error('文件不存在：' + rel)
  if (fs.statSync(p).isDirectory()) throw new Error('是目录：' + rel)
  return { path: rel, content: fs.readFileSync(p, 'utf8'), mtimeMs: fs.statSync(p).mtimeMs }
}

export function writeProjectFile(root, slug, rel, content) {
  const base = projectDir(root, slug)
  const p = path.resolve(base, rel)
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('路径越界')
  if (!/^(src[\\/](persona\.txt|beginning\.txt|worldbook\.json|content\.json|content\.schema\.json|sbk\.config\.json|artwork\.json)|src[\\/]presets[\\/].+\.json|src[\\/]rules[\\/].+\.(js|css|html|txt)|src[\\/](views|content\.views)[\\/].+\.(mjs|js|txt|html|css))$/.test(rel)) throw new Error('只允许改人设、开场白、世界书、内容数据、内容 schema、视图、素材表、规则文件与预设')
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, content)
  return { path: rel, bytes: Buffer.byteLength(content), mtimeMs: fs.statSync(p).mtimeMs }
}

export function treeProject(root, slug, rel = '') {
  const base = projectDir(root, slug)
  const start = path.resolve(base, rel)
  if (start !== base && !start.startsWith(base + path.sep)) throw new Error('路径越界')
  const walk = (dir, depth) => {
    const out = []
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.mmd' || e.name === '.git') continue
      const p = path.join(dir, e.name)
      const r = path.relative(base, p).replace(/\\/g, '/')
      if (e.isDirectory()) out.push({ type: 'dir', name: e.name, path: r, children: depth > 0 ? walk(p, depth - 1) : undefined })
      else out.push({ type: 'file', name: e.name, path: r, bytes: fs.statSync(p).size })
    }
    return out
  }
  return walk(start, 6)
}

export function projectSummary(root, slug) {
  const project = loadProject(root, slug)
  const src = path.join(project.dir, 'src')
  const cfg = readJson(path.join(src, 'sbk.config.json'))
  const persona = readText(path.join(src, 'persona.txt'))
  const beginning = readText(path.join(src, 'beginning.txt'))
  const wb = readJson(path.join(src, 'worldbook.json'))
  const entries = wb.entries && !Array.isArray(wb.entries) ? Object.values(wb.entries) : (wb.entries || [])
  let content = null
  if (project.content) {
    if (!project.content.schema) throw new Error('项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
    const schema = readJson(contentSchemaPath(project))
    const data = fs.existsSync(contentDataPath(project))
      ? readJson(contentDataPath(project))
      : { version: 1, collections: {}, singletons: {} }
    const summary = summaryOf(schema, data)
    content = { mode: 'schema', file: project.content.file, schema: project.content.schema, ...summary }
  }
  const built = fs.existsSync(path.join(project.dir, '.mmd', 'regex.json'))
  const runtime = readRuntimeManifest(project)
  const art = artworkItems(project)
  const artwork = { count: art.length, image: 0, audio: 0, video: 0, other: 0 }
  for (const item of art) artwork[itemType(item)] += 1
  return { ...project, src, persona, beginning, worldbook: { count: entries.length }, content, artwork, built, runtime, config: { statusbar: cfg.statusbar, rules: (cfg.sceneRules || []).length, presets: project.build.presets || [] } }
}

export function assetList(root, slug) {
  return readArtwork(root, slug).items.map((item) => ({
    name: String(item.name || ''),
    type: itemType(item),
    src: String(item.src || ''),
    note: item.note ? String(item.note) : undefined
  }))
}
export function projectRules(root, slug) {
  const project = loadProject(root, slug)
  return { slug, rules: listRules(project) }
}

export function projectRule(root, slug, name) {
  const project = loadProject(root, slug)
  return readRule(project, String(name || ''))
}

export function patchProjectRule(root, slug, name, replaceString, opts = {}) {
  const project = loadProject(root, slug)
  return patchRule(project, String(name || ''), replaceString, opts)
}
function schemaContentInfo(root, slug, opts = {}) {
  const project = loadProject(root, slug)
  if (!project.content) throw new Error('项目没有声明内容库：project.json 缺 content')
  if (!project.content.schema) throw new Error('项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
  const schemaFile = contentSchemaPath(project)
  const dataFile = contentDataPath(project)
  if (!fs.existsSync(schemaFile)) throw new Error('内容 schema 不存在：' + project.content.schema)
  const schema = readJson(schemaFile)
  let data = { version: 1, collections: {}, singletons: {} }
  if (fs.existsSync(dataFile)) data = readJson(dataFile)
  else if (!opts.allowMissingData) { writeJson(dataFile, data) }
  return { project, schema, data, schemaFile, dataFile }
}

function writeSchemaContent(project, schema, data) {
  const wrong = validateData(schema, data, { assets: assetMap(project) })
  if (wrong.length) throw new Error('内容数据校验失败：\n' + wrong.join('\n'))
  writeJson(contentSchemaPath(project), schema)
  const saved = writeProjectFile(path.dirname(path.dirname(project.dir)), project.slug, 'src/' + contentDataRel(project), JSON.stringify(data, null, 2) + '\n')
  return { ok: true, ...schemaContentStats(schema, data), ...saved }
}

export function contentSchemaGet(root, slug) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  return { ok: true, slug, mode: 'schema', file: project.content.file, schemaFile: project.content.schema, schema, summary: summaryOf(schema, data) }
}

export function contentSchemaSet(root, slug, schema, opts = {}) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new Error('schema 必须是对象')
  const wrong = validateSchema(schema)
  if (wrong.length) throw new Error('内容 schema 校验失败：\n' + wrong.join('\n'))
  const project = loadProject(root, slug)
  if (project.content && !project.content.schema) throw new Error('项目 content 缺少 schema；当前插件只支持 schema 内容库')
  const schemaRel = project.content && project.content.schema ? contentSchemaRel(project) : 'content.schema.json'
  const dataRel = project.content && project.content.schema ? contentDataRel(project) : 'content.json'
  const dataFile = path.join(project.dir, 'src', dataRel)
  let data = { version: 1, collections: {}, singletons: {} }
  if (fs.existsSync(dataFile)) data = readJson(dataFile)
  else fs.mkdirSync(path.dirname(dataFile), { recursive: true })
  writeJson(path.join(project.dir, 'src', schemaRel), schema)
  if (!fs.existsSync(dataFile)) writeJson(dataFile, data)
  project.content = { ...(project.content || {}), schema: schemaRel, file: dataRel }
  writeProjectMeta(project)
  return {
    ok: true, slug, mode: 'schema', schemaFile: schemaRel, file: dataRel,
    summary: summaryOf(schema, data),
    dataProblems: validateData(schema, data, { assets: assetMap(project) })
  }
}

export function contentOverview(root, slug) {
  const project = loadProject(root, slug)
  if (!project.content) throw new Error('项目没有声明内容库：project.json 缺 content')
  const { schema, data } = schemaContentInfo(root, slug)
  const summary = summaryOf(schema, data)
  const roles = summary.collections.map((item) => ({ id: item.id, label: item.label, count: item.count }))
  return { ok: true, slug, mode: 'schema', file: project.content.file, schema: project.content.schema, counts: summary, collections: summary.collections, singletons: summary.singletons, roles }
}

export function contentRead(root, slug, opts = {}) {
  const { schema, data, project } = schemaContentInfo(root, slug)
  const rel = path.relative(project.dir, contentDataPath(project)).replace(/\\/g, '/')
  if (opts.collection !== undefined) {
    const collection = opts.collection
    if (!(schema.collections || {})[collection]) throw new Error('找不到 collection：' + collection)
    const rows = (data.collections || {})[collection] || []
    if (opts.id !== undefined && opts.id !== null && opts.id !== '') {
      const record = rows.find((item) => String(item.id) === String(opts.id))
      if (!record) throw new Error('找不到记录：' + collection + '/' + opts.id)
      return { ok: true, slug, mode: 'schema', file: rel, collection, record }
    }
    return { ok: true, slug, mode: 'schema', file: rel, collection, records: rows }
  }
  if (opts.singleton !== undefined) {
    if (!(schema.singletons || {})[opts.singleton]) throw new Error('找不到 singleton：' + opts.singleton)
    return { ok: true, slug, mode: 'schema', file: rel, singleton: opts.singleton, value: (data.singletons || {})[opts.singleton] ?? null }
  }
  if (opts.full === true) return { ok: true, slug, mode: 'schema', file: rel, schema, data, summary: summaryOf(schema, data) }
  return contentOverview(root, slug)
}

export function contentRecordGet(root, slug, opts = {}) {
  return contentRead(root, slug, opts)
}

export function contentRecordPut(root, slug, opts = {}) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  const collectionId = String(opts.collection || '').trim()
  if (!(schema.collections || {})[collectionId]) throw new Error('找不到 collection：' + collectionId)
  if (!data.collections || typeof data.collections !== 'object' || Array.isArray(data.collections)) data.collections = {}
  if (!Array.isArray(data.collections[collectionId])) data.collections[collectionId] = []
  const rows = data.collections[collectionId]
  const incoming = opts.record
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('record 必须是对象')
  let id = String(opts.id || incoming.id || '').trim()
  if (!id) {
    const prefix = (schema.collections[collectionId].idPrefix || collectionId.replace(/s$/, '') || 'rec').replace(/[^a-z0-9_-]/g, '') || 'rec'
    let n = rows.length + 1
    while (rows.some((row) => String(row.id) === prefix + n)) n++
    id = prefix + n
  }
  if (!CONTENT_ID_RE.test(id)) throw new Error('记录 id 不合法：' + id)
  const index = rows.findIndex((row) => String(row.id) === id)
  const base = index >= 0 ? rows[index] : newRecordTemplate(schema, collectionId, id)
  const next = normalizeRecord(schema, collectionId, { ...base, ...incoming, id })
  if (index >= 0) rows[index] = next
  else rows.push(next)
  const saved = writeSchemaContent(project, schema, data)
  return { ...saved, id, collection: collectionId, record: next }
}

export function contentRecordDelete(root, slug, opts = {}) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  const collectionId = String(opts.collection || '').trim()
  const rows = ((data.collections || {})[collectionId] || [])
  if (!(schema.collections || {})[collectionId]) throw new Error('找不到 collection：' + collectionId)
  const index = rows.findIndex((row) => String(row.id) === String(opts.id))
  if (index < 0) throw new Error('找不到记录：' + collectionId + '/' + opts.id)
  rows.splice(index, 1)
  const saved = writeSchemaContent(project, schema, data)
  return { ...saved, id: opts.id, collection: collectionId }
}

/**
 * Reorder one record inside a collection. The JSON array is the only source of
 * truth: new records append, build writes the array as-is, and view/UI code
 * reads it in order. `to` is the final 0-based index; `before` / `after`
 * name an anchor record instead. Exactly one of those forms is required.
 */
export function contentRecordMove(root, slug, opts = {}) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  const collectionId = String(opts.collection || '').trim()
  if (!(schema.collections || {})[collectionId]) throw new Error('找不到 collection：' + collectionId)
  const rows = (data.collections || {})[collectionId]
  if (!Array.isArray(rows)) throw new Error('collection 没有记录数组：' + collectionId)
  const id = String(opts.id || '').trim()
  const from = rows.findIndex((row) => String(row.id) === id)
  if (from < 0) throw new Error('找不到记录：' + collectionId + '/' + id)
  const hasTo = opts.to !== undefined && opts.to !== null && opts.to !== ''
  const before = opts.before === undefined || opts.before === null ? '' : String(opts.before).trim()
  const after = opts.after === undefined || opts.after === null ? '' : String(opts.after).trim()
  if (hasTo && (before || after)) throw new Error('record_move 的 to 与 before/after 只能二选一')
  if (!hasTo && !before && !after) throw new Error('record_move 需要 to，或 before/after 之一')
  if (before && after) throw new Error('record_move 的 before 与 after 只能二选一')
  const order = () => rows.map((row) => String(row.id))
  let target
  if (hasTo) {
    const to = Number(opts.to)
    if (!Number.isInteger(to)) throw new Error('to 必须是整数索引：' + opts.to)
    if (to < 0 || to >= rows.length) throw new Error('to 越界：' + to + '，当前范围 0..' + (rows.length - 1))
    target = to
  } else {
    const anchorId = before || after
    if (anchorId === id) return { ok: true, slug, collection: collectionId, id, from, to: from, moved: false, order: order() }
    const anchor = rows.findIndex((row) => String(row.id) === anchorId)
    if (anchor < 0) throw new Error('找不到用于定位的记录：' + collectionId + '/' + anchorId)
    const anchorAfterRemoval = anchor > from ? anchor - 1 : anchor
    target = before ? anchorAfterRemoval : anchorAfterRemoval + 1
  }
  if (target === from) return { ok: true, slug, collection: collectionId, id, from, to: from, moved: false, order: order() }
  const [item] = rows.splice(from, 1)
  rows.splice(target, 0, item)
  const saved = writeSchemaContent(project, schema, data)
  return { ...saved, ok: true, slug, collection: collectionId, id, from, to: target, moved: true, order: order() }
}

export function contentSingletonGet(root, slug, opts = {}) {
  return contentRead(root, slug, { singleton: opts.singleton })
}

export function contentSingletonPut(root, slug, opts = {}) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  const id = String(opts.singleton || '').trim()
  if (!(schema.singletons || {})[id]) throw new Error('找不到 singleton：' + id)
  if (!data.singletons || typeof data.singletons !== 'object') data.singletons = {}
  data.singletons[id] = normalizeSingleton(schema, id, opts.value)
  const saved = writeSchemaContent(project, schema, data)
  return { ...saved, singleton: id, value: data.singletons[id] }
}

/**
 * JSON Merge Patch (RFC 7386): objects merge recursively, null removes a key,
 * arrays and scalar values replace. The merged singleton is normalized and the
 * whole data file is validated before anything is written, so a bad patch
 * leaves content.json untouched. singleton_put keeps whole-document replace
 * semantics.
 */
function mergePatchValue(target, patch) {
  if (patch === null) return undefined
  if (Array.isArray(patch)) return cloneJson(patch)
  if (patch && typeof patch === 'object') {
    const out = target && typeof target === 'object' && !Array.isArray(target) ? cloneJson(target) : {}
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) { delete out[key]; continue }
      Object.defineProperty(out, key, {
        value: mergePatchValue(out[key], value),
        enumerable: true,
        writable: true,
        configurable: true
      })
    }
    return out
  }
  return patch
}

export function contentSingletonPatch(root, slug, opts = {}) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  const id = String(opts.singleton || '').trim()
  if (!(schema.singletons || {})[id]) throw new Error('找不到 singleton：' + id)
  const patch = opts.patch
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('singleton_patch 需要对象补丁 singletonPatch')
  if (!data.singletons || typeof data.singletons !== 'object' || Array.isArray(data.singletons)) data.singletons = {}
  const base = data.singletons[id]
  const merged = mergePatchValue(base && typeof base === 'object' && !Array.isArray(base) ? base : {}, patch)
  data.singletons[id] = normalizeSingleton(schema, id, merged)
  const saved = writeSchemaContent(project, schema, data)
  return { ...saved, singleton: id, value: data.singletons[id] }
}

export function contentValidate(root, slug) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  const errors = validateData(schema, data, { assets: assetMap(project) })
  return { ok: errors.length === 0, slug, mode: 'schema', errors, summary: summaryOf(schema, data) }
}

export function contentPut(root, slug, content) {
  const project = loadProject(root, slug)
  if (!project.content) throw new Error('项目没有声明内容库：project.json 缺 content')
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('content 必须是对象')
  const { schema } = schemaContentInfo(root, slug)
  return writeSchemaContent(project, schema, content)
}

function worldbookInfo(root, slug) {
  const project = loadProject(root, slug)
  const file = path.join(project.dir, 'src', 'worldbook.json')
  const data = readJson(file)
  const raw = data && data.entries
  if (!raw || (typeof raw !== 'object' && !Array.isArray(raw))) throw new Error('worldbook.json 缺 entries 对象')
  const entries = (Array.isArray(raw) ? raw.map((entry, index) => [index, entry]) : Object.entries(raw))
    .map(([key, entry]) => ({ key: Number(entry && entry.uid !== undefined ? entry.uid : key), entry }))
    .sort((a, b) => (Number.isFinite(a.key) ? a.key : 0) - (Number.isFinite(b.key) ? b.key : 0))
  return { project, file, data, entries }
}

function saveWorldbook(project, entries) {
  const out = {}
  for (const item of entries.slice().sort((a, b) => (Number(a.entry.uid) || 0) - (Number(b.entry.uid) || 0))) {
    const uid = Number.isFinite(Number(item.entry.uid)) ? Number(item.entry.uid) : item.key
    item.entry.uid = uid
    out[String(uid)] = item.entry
  }
  const text = JSON.stringify({ entries: out }, null, 2) + '\n'
  return writeProjectFile(project.root || path.dirname(path.dirname(project.dir)), project.slug, 'src/worldbook.json', text)
}

function findWorldbookEntry(entries, opts = {}) {
  if (opts.uid !== undefined && opts.uid !== null && opts.uid !== '') {
    return entries.find((item) => Number(item.entry.uid) === Number(opts.uid))
  }
  const comment = String(opts.comment || '').trim()
  if (!comment) throw new Error('需要 comment 或 uid')
  return entries.find((item) => String(item.entry.comment || '') === comment)
}

function worldbookKeyText(value) {
  if (Array.isArray(value)) return JSON.stringify(value)
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return '[]'
    try {
      const parsed = JSON.parse(text)
      return JSON.stringify(Array.isArray(parsed) ? parsed : [String(parsed)])
    } catch {
      return JSON.stringify(text.split(',').map((x) => x.trim()).filter(Boolean))
    }
  }
  return '[]'
}

export function worldbookOverview(root, slug) {
  const { project, file, entries } = worldbookInfo(root, slug)
  return {
    ok: true, slug, file: path.relative(project.dir, file).replace(/\\/g, '/'),
    total: entries.length,
    entries: entries.map(({ entry }) => ({
      uid: entry.uid, comment: entry.comment, constant: entry.constant,
      position: entry.position, depth: entry.depth, order: entry.order,
      key: entry.key, keysecondary: entry.keysecondary, chars: String(entry.content || '').length
    }))
  }
}

export function worldbookRead(root, slug, opts = {}) {
  const { entries } = worldbookInfo(root, slug)
  const hit = findWorldbookEntry(entries, opts)
  if (!hit) throw new Error('找不到世界书条目：' + (opts.comment || opts.uid))
  return { ok: true, entry: hit.entry }
}

export function worldbookPut(root, slug, opts = {}) {
  const { project, entries } = worldbookInfo(root, slug)
  const entry = opts.entry
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('entry 必须是对象')
  const comment = String(opts.comment || entry.comment || '').trim()
  if (!comment) throw new Error('put 需要 comment（或 entry.comment）')
  let hit = findWorldbookEntry(entries, { comment, uid: opts.uid })
  if (!hit) {
    const next = entries.reduce((max, item) => Math.max(max, Number(item.entry.uid) || 0), -1) + 1
    hit = { key: next, entry: { uid: next } }
    entries.push(hit)
  }
  const defaults = {
    disable: false, constant: false, position: 0, role: 0, depth: 0,
    order: 0, probability: '100.00', key: '[]', keysecondary: '[]', content: ''
  }
  hit.entry = { ...defaults, ...hit.entry, ...entry, comment }
  if (hit.entry.key !== undefined) hit.entry.key = worldbookKeyText(hit.entry.key)
  if (hit.entry.keysecondary !== undefined) hit.entry.keysecondary = worldbookKeyText(hit.entry.keysecondary)
  const saved = saveWorldbook(project, entries)
  return { ok: true, entry: hit.entry, ...saved }
}

export function worldbookDelete(root, slug, opts = {}) {
  const { project, entries } = worldbookInfo(root, slug)
  const hit = findWorldbookEntry(entries, opts)
  if (!hit) throw new Error('找不到世界书条目：' + (opts.comment || opts.uid))
  const next = entries.filter((item) => item !== hit)
  return { ok: true, deleted: hit.entry.comment, ...saveWorldbook(project, next) }
}

export function worldbookSetKeys(root, slug, opts = {}) {
  const { project, entries } = worldbookInfo(root, slug)
  const hit = findWorldbookEntry(entries, opts)
  if (!hit) throw new Error('找不到世界书条目：' + (opts.comment || opts.uid))
  if (opts.keys === undefined && opts.keysecondary === undefined) throw new Error('keys 至少给 keys 或 keysecondary')
  if (opts.keys !== undefined) hit.entry.key = worldbookKeyText(opts.keys)
  if (opts.keysecondary !== undefined) hit.entry.keysecondary = worldbookKeyText(opts.keysecondary)
  const saved = saveWorldbook(project, entries)
  return { ok: true, uid: hit.entry.uid, comment: hit.entry.comment, key: hit.entry.key, keysecondary: hit.entry.keysecondary, ...saved }
}

export function worldbookLint(root, slug) {
  const { project, entries } = worldbookInfo(root, slug)
  const src = path.join(project.dir, 'src')
  let corpus = [
    readText(path.join(src, 'persona.txt')),
    readText(path.join(src, 'beginning.txt'))
  ].join('\n')
  for (const { entry } of entries) corpus += '\n' + String(entry.content || '')
  try { corpus += '\n' + fs.readFileSync(path.join(src, 'sbk.config.json'), 'utf8') } catch {}
  try { corpus += '\n' + fs.readFileSync(path.join(src, 'artwork.json'), 'utf8') } catch {}
  if (project.content) {
    try { corpus += '\n' + fs.readFileSync(contentDataPath(project), 'utf8') } catch {}
    if (project.content.schema) try { corpus += '\n' + fs.readFileSync(contentSchemaPath(project), 'utf8') } catch {}
    try { for (const file of collectFiles(path.join(src, 'views'))) corpus += '\n' + fs.readFileSync(file, 'utf8') } catch {}
  }
  const warnings = []
  for (const { entry } of entries) {
    if (entry.constant === true) continue
    let keys = []
    try { keys = JSON.parse(entry.key || '[]') } catch {}
    if (!Array.isArray(keys) || !keys.length) {
      warnings.push('条目[' + (entry.comment || entry.uid) + '] 是绿灯但 key 为空')
      continue
    }
    const hits = keys.filter((key) => typeof key === 'string' && key.trim() && corpus.includes(key))
    if (!hits.length) warnings.push('条目[' + (entry.comment || entry.uid) + '] 的 key 没有出现在人设/开场白/世界书/内容/规则文本里：' + keys.join('、'))
  }
  return { ok: true, total: entries.length, warnings }
}
