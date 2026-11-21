import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  validateSchema, validateData, summaryOf, fieldsOf, singletonFields, fieldOptions,
  newRecordTemplate, newSingletonTemplate, normalizeRecord, normalizeSingleton,
  renderViews, injectViews, contentStats as schemaContentStats, viewPath
} from './content-schema.mjs'
import { resolveSceneRules, sceneRuleAnnotations, scriptSyntaxErrors, ruleFileProblems, hostCssProblems, listRules, readRule, patchRule, testRule } from './rules.mjs'
import { resolveInside, writeAtomic, writeAtomicMany } from './fs-safe.mjs'
import { isAllowedProjectWrite, clientWriteWhitelist } from './whitelist.mjs'
import { publishCatalog, readPublish, normalizePublish, validatePublish, formatPublishSheet, saveProjectCover, resolveCoverFile, resolveCoverDataUrl, isLocalCoverPath } from './publish.mjs'
import { exportV2Artifacts, readCardPng } from './export-card.mjs'
import { createWorldbookApi } from './worldbook.mjs'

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
function writeJson(p, v) { fs.mkdirSync(path.dirname(p), { recursive: true }); writeAtomic(p, JSON.stringify(v, null, 2) + '\n') }

function contentRel(rel, fallback) {
  const value = String(rel || fallback || '').trim()
  if (!value || path.isAbsolute(value) || value.split(/[\\/]+/).includes('..')) throw new Error('内容文件路径必须位于项目 src 内：' + value)
  return value
}
function contentDataRel(project) { return contentRel(project.content && project.content.file, 'content.json') }
function contentSchemaRel(project) { return contentRel(project.content && project.content.schema, 'content.schema.json') }
function contentSrcPath(project, rel, opts = {}) {
  return resolveInside(path.join(project.dir, 'src'), rel, { mustExist: false, ...opts })
}
function contentDataPath(project) { return contentSrcPath(project, contentDataRel(project)) }
function contentSchemaPath(project) { return contentSrcPath(project, contentSchemaRel(project)) }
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

/**
 * The asset table's tags are free-form hints, not a controlled vocabulary.
 * Saving normalizes (trim, drop blanks, de-duplicate keeping first order);
 * malformed shapes fail loudly so a typo never silently becomes a tag.
 */
function normalizeAssetTags(value, label = 'tags') {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error(label + ' 必须是字符串数组')
  const out = []
  for (const raw of value) {
    if (typeof raw !== 'string') throw new Error(label + ' 的每一项必须是字符串')
    const tag = raw.trim()
    if (!tag) throw new Error(label + ' 的每一项必须是非空字符串')
    if (!out.includes(tag)) out.push(tag)
  }
  return out.length ? out : undefined
}

/** Read-side view of tags: tolerate hand-edited files, never throw. */
function assetTags(item) {
  const out = []
  if (!Array.isArray(item && item.tags)) return out
  for (const raw of item.tags) {
    if (typeof raw !== 'string') continue
    const tag = raw.trim()
    if (tag && !out.includes(tag)) out.push(tag)
  }
  return out
}

function assetSummary(item) {
  const tags = assetTags(item)
  return {
    name: String(item && item.name || ''),
    type: itemType(item),
    src: String(item && item.src || ''),
    note: item && item.note ? String(item.note) : undefined,
    tags
  }
}

function rawArtwork(project) {
  try {
    const data = readJson(path.join(project.dir, 'src', 'artwork.json'))
    return {
      items: Array.isArray(data.items) ? data.items : [],
      groups: Array.isArray(data.groups) ? data.groups : []
    }
  } catch { return { items: [], groups: [] } }
}

function artworkItems(project) {
  return rawArtwork(project).items
}

// Validate the explicit, ordered asset groups stored beside artwork.items.
// Returns human-readable problems; an absent groups key means "no groups".
function assetGroupProblems(items, groups) {
  if (groups === undefined) return []
  if (!Array.isArray(groups)) return ['groups 必须是数组']
  const problems = []
  const names = new Set()
  for (const item of Array.isArray(items) ? items : []) {
    const name = String(item && item.name || '').trim()
    if (name) names.add(name)
  }
  const seenKeys = new Set()
  groups.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      problems.push('资产组 #' + (index + 1) + ' 必须是对象')
      return
    }
    const key = typeof raw.key === 'string' ? raw.key.trim() : ''
    if (!key) {
      problems.push('资产组 #' + (index + 1) + ' 缺少 key')
      return
    }
    if (seenKeys.has(key)) {
      problems.push('资产组 key 重复：' + key)
      return
    }
    seenKeys.add(key)
    const where = '资产组[' + key + ']'
    if (!Array.isArray(raw.items) || !raw.items.length) {
      problems.push(where + ' 的 items 不能为空')
      return
    }
    const groupItems = []
    const seenItems = new Set()
    for (const [itemIndex, value] of raw.items.entries()) {
      const name = typeof value === 'string' ? value.trim() : ''
      if (!name) {
        problems.push(where + ' 的 items 第 ' + (itemIndex + 1) + ' 项必须是非空字符串')
        continue
      }
      if (seenItems.has(name)) {
        problems.push(where + ' 的 items 重复：' + name)
        continue
      }
      seenItems.add(name)
      if (!names.has(name)) {
        problems.push(where + ' 引用了不存在的资产：' + name)
        continue
      }
      groupItems.push(name)
    }
    if (raw.label !== undefined && raw.label !== null) {
      if (typeof raw.label !== 'string') problems.push(where + ' 的 label 必须是字符串')
      else if (!raw.label.trim()) problems.push(where + ' 的 label 不能是空字符串')
    }
    if (raw.default !== undefined && raw.default !== null) {
      const fallback = typeof raw.default === 'string' ? raw.default.trim() : ''
      if (!fallback) problems.push(where + ' 的 default 必须是非空字符串')
      else if (!groupItems.includes(fallback)) problems.push(where + ' 的 default 不在组内：' + fallback)
    }
  })
  return problems
}

// Read-side view: keep only usable groups and derive the effective label/default.
// checkProject reports the raw problems; readArtwork stays tolerant for the UI.
function effectiveAssetGroups(items, groups) {
  if (!Array.isArray(groups)) return []
  const names = new Set()
  for (const item of Array.isArray(items) ? items : []) {
    const name = String(item && item.name || '').trim()
    if (name) names.add(name)
  }
  const out = []
  const seenKeys = new Set()
  for (const raw of groups) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const key = typeof raw.key === 'string' ? raw.key.trim() : ''
    if (!key || seenKeys.has(key) || !Array.isArray(raw.items)) continue
    const groupItems = []
    const seenItems = new Set()
    for (const value of raw.items) {
      const name = typeof value === 'string' ? value.trim() : ''
      if (!name || !names.has(name) || seenItems.has(name)) continue
      seenItems.add(name)
      groupItems.push(name)
    }
    if (!groupItems.length) continue
    seenKeys.add(key)
    const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : key
    const storedDefault = typeof raw.default === 'string' ? raw.default.trim() : ''
    out.push({ key, label, items: groupItems, default: groupItems.includes(storedDefault) ? storedDefault : groupItems[0] })
  }
  return out
}

// Strict, write-side normalization. Throws one aggregate error so a save never
// half-writes an invalid group list. Optional label/default stay optional on disk.
function cleanAssetGroups(items, groups) {
  if (groups === undefined) return []
  if (!Array.isArray(groups)) throw new Error('groups 必须是数组')
  const problems = assetGroupProblems(items, groups)
  if (problems.length) throw new Error('资产组配置错误：\n' + problems.join('\n'))
  const names = new Set((Array.isArray(items) ? items : []).map((item) => String(item && item.name || '').trim()).filter(Boolean))
  return groups.map((raw) => {
    const key = raw.key.trim()
    const groupItems = []
    const seen = new Set()
    for (const value of raw.items) {
      const name = value.trim()
      if (!names.has(name) || seen.has(name)) continue
      seen.add(name)
      groupItems.push(name)
    }
    const out = { key }
    if (typeof raw.label === 'string' && raw.label.trim()) out.label = raw.label.trim()
    out.items = groupItems
    if (typeof raw.default === 'string' && raw.default.trim()) {
      const fallback = raw.default.trim()
      out.default = groupItems.includes(fallback) ? fallback : groupItems[0]
    }
    return out
  })
}

// Keep existing groups alive when only items/tags are saved: filter deleted
// asset references, drop empty groups, and let a removed default fall back.
function preserveAssetGroups(items, groups) {
  if (!Array.isArray(groups)) return []
  const names = new Set((Array.isArray(items) ? items : []).map((item) => String(item && item.name || '').trim()).filter(Boolean))
  const out = []
  const seenKeys = new Set()
  for (const raw of groups) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const key = typeof raw.key === 'string' ? raw.key.trim() : ''
    if (!key || seenKeys.has(key) || !Array.isArray(raw.items)) continue
    const groupItems = []
    const seen = new Set()
    for (const value of raw.items) {
      const name = typeof value === 'string' ? value.trim() : ''
      if (!name || !names.has(name) || seen.has(name)) continue
      seen.add(name)
      groupItems.push(name)
    }
    if (!groupItems.length) continue
    seenKeys.add(key)
    const group = { key }
    if (typeof raw.label === 'string' && raw.label.trim()) group.label = raw.label.trim()
    group.items = groupItems
    if (typeof raw.default === 'string' && raw.default.trim() && groupItems.includes(raw.default.trim())) {
      group.default = raw.default.trim()
    }
    out.push(group)
  }
  return out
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
      note: item && item.note ? String(item.note) : undefined,
      tags: assetTags(item)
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
  cfg.presets = (project.build && project.build.presets) || []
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
  cfg = expandAssetStrings(cfg, assets, 'sbk.config.json')
  if (project.content) {
    if (!project.content.schema) throw new Error('项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
    const schema = readJson(contentSchemaPath(project))
    const data = readJson(contentDataPath(project))
    const wrong = [...validateSchema(schema), ...validateData(schema, data, { assets })]
    if (wrong.length) throw new Error('内容数据校验失败：\n' + wrong.join('\n'))
    const resolvedData = resolveContentAssets(schema, data, assets)
    const rendered = await renderViews(src, schema, resolvedData, { assets, assetGroups })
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
  if (/^(persona-size|beginning-size|worldbook|worldbook-count|worldbook-comment|worldbook-content|worldbook-content-size|publish-transmission|publish-beginning)$/.test(key)) return 'project'
  if (/^publish-/.test(key)) return 'publish'
  if (/^artwork|^asset-/.test(key)) return 'assets'
  if (/^content/.test(key)) return 'content'
  if (/^(rule-(annotation|file|size|count|dead|script-syntax|problem)|script-syntax|host-css-)/.test(key)) return 'rules'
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
function readRuleCounts(project, config) {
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

function assetCountOf(project) {
  return artworkItems(project).length
}

function readRuntimeManifest(project) {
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

function pluginVersion() {
  try {
    const version = readJson(path.join(PLUGIN_ROOT, 'package.json')).version
    return version === undefined || version === null ? null : String(version)
  } catch { return null }
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

const SBK_VENDOR_DIR = path.join(VENDOR, 'sbk')

// A project's src/sbk starts as a copy of the shipped runtime. Restore only
// files that are missing, so an older project picks up new or renamed modules
// without overwriting local edits.
function restoreSbkSkeleton(project) {
  const dir = path.join(project.dir, 'src', 'sbk')
  if (!fs.existsSync(SBK_VENDOR_DIR)) return []
  const restored = []
  for (const entry of fs.readdirSync(SBK_VENDOR_DIR, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const dest = path.join(dir, entry.name)
    if (fs.existsSync(dest)) continue
    fs.mkdirSync(dir, { recursive: true })
    fs.copyFileSync(path.join(SBK_VENDOR_DIR, entry.name), dest)
    restored.push(entry.name)
  }
  return restored.sort()
}

// After a successful build, keep only the vendor JS modules the build actually
// bundled. base.css, 协议说明.md and any custom file are never pruned.
function pruneSbkSkeleton(project, bundled) {
  const keep = new Set(Array.isArray(bundled) ? bundled : [])
  if (!fs.existsSync(SBK_VENDOR_DIR)) return []
  const dir = path.join(project.dir, 'src', 'sbk')
  if (!fs.existsSync(dir)) return []
  const pruned = []
  for (const entry of fs.readdirSync(SBK_VENDOR_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.js') || keep.has(entry.name)) continue
    const file = path.join(dir, entry.name)
    if (!fs.existsSync(file)) continue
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

function readStrictArtwork(project) {
  const file = path.join(project.dir, 'src', 'artwork.json')
  if (!fs.existsSync(file)) return { items: [], groups: [] }
  const data = readJson(file)
  return {
    items: Array.isArray(data && data.items) ? data.items : [],
    groups: Array.isArray(data && data.groups) ? data.groups : []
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

function runtimeModulesOf(runtime) {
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

export async function buildProject(root, slug, config = {}, opts = {}) {
  const project = loadProject(root, slug)
  const src = path.join(project.dir, 'src')
  const outDir = path.join(project.dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const started = Date.now()
  // 资产表损坏时先停下：绝不能把空表当成有效资产继续构建。
  try { readStrictArtwork(project) }
  catch (e) { return failedArtworkBuildReport(project, slug, started, e) }
  const restored = restoreSbkSkeleton(project)
  let cfg
  let contentStats
  let dynamicTriggerNames
  try {
    ({ cfg, contentStats, dynamicTriggerNames } = await injectedConfig(project))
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
    fs.writeFileSync(path.join(outDir, 'worldbook.json'), readText(path.join(src, 'worldbook.json')))
    fs.writeFileSync(path.join(outDir, 'persona.txt'), readText(path.join(src, 'persona.txt')))
    const logFile = path.join(outDir, 'build.log')
    fs.writeFileSync(logFile, text)
    const built = readJson(outRegex)
    const ruleCounts = ruleCountsFrom(built, cfg)
    const errorMessages = messages.errors.slice()
    const problems = problemsFromBuildMessages({ errors: messages.errors, warnings }, cfg)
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
    }
    if (runtime) {
      if (report.ok) {
        runtime = withRuntimeMetadata(project, runtime, restored)
        const pruned = pruneSbkSkeleton(project, runtime.bundled)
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
  const wb = parse('worldbook', path.join(src, 'worldbook.json'))
  let wbEntries = []
  let constantWbChars = 0
  if (wb) {
    const entries = wb.entries && !Array.isArray(wb.entries) ? Object.values(wb.entries) : (Array.isArray(wb.entries) ? wb.entries : [])
    wbEntries = entries
    add(entries.length ? 'ok' : 'error', 'worldbook-count', '世界书 ' + entries.length + ' 条')
    for (const e of entries) {
      if (typeof e.comment === 'string' && e.comment.length > 20) add('error', 'worldbook-comment', '条目标题超过 20 字符：' + e.comment)
      if (typeof e.content !== 'string' || !e.content.trim()) add('error', 'worldbook-content', '条目内容为空：' + (e.comment || e.uid))
      else if (e.content.length > 3000) add('error', 'worldbook-content-size', '条目内容超过 3000 字符：' + (e.comment || e.uid) + '（' + e.content.length + '）')
      if (e && e.disable !== true && e.constant === true && typeof e.content === 'string') {
        const prob = e.probability === undefined || e.probability === null ? 100 : Number(e.probability)
        if (Number.isFinite(prob) && prob >= 100) constantWbChars += e.content.length
      }
    }
  }
  const fixedTransmissionChars = persona.length + constantWbChars
  const publishMetrics = {
    fixedTransmissionChars,
    constantWorldbookChars: constantWbChars,
    personaChars: persona.length,
    beginningChars: beginning.length,
    inRange: fixedTransmissionChars >= 2000 && fixedTransmissionChars <= 15000 && beginning.length >= 200
  }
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
  let builtReport = null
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
        if (builtReport.ok) {
          add('ok', 'build', '构建完成')
          mergeBuildProblems(builtReport)
        } else {
          add('error', 'build-failed', '构建失败：' + (builtReport.errors || 0) + ' 个错误', { origin: 'build' })
          mergeBuildProblems(builtReport)
        }
      } catch (e) {
        add('error', 'build-failed', String(e.message || e), { origin: 'build' })
        // buildRunnerFailure attaches parsed/classified problems. The catch row
        // above is already the build-failed summary; skipping a second one keeps
        // check.problems stable while still merging rule/assets/sbk detail.
        mergeBuildProblems({ problems: (e.problems || []).filter((problem) => problem.code !== 'build-failed') })
      }
    } else add('error', 'build-failed', '尚未构建：先运行 mmd_build', { origin: 'build' })
  }
  let ruleCounts = null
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
    if (regex?.regex_scripts) {
      const max = Math.max(...regex.regex_scripts.map((r) => String(r.replaceString || '').length))
      add(max <= 20000 ? 'ok' : 'error', 'rule-size', '最长规则 ' + max + ' / 20000 字符')
      // build.json is authoritative: check and inspect must agree with the
      // build that produced this regex, even if content views changed cfg.
      ruleCounts = readRuleCounts(project, sbkConfig) || ruleCountsFrom(regex, sbkConfig)
      const total = ruleCounts.total
      add(total <= 130 ? 'ok' : 'error', 'rule-count', '规则数 ' + total + ' / 130（项目 ' + ruleCounts.project + ' / SBK 运行时 ' + ruleCounts.runtime + '）')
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
    ruleCounts, assetCount: assetCountOf(project), publishMetrics,
    pluginVersion: currentVersion, runtimeModules: runtimeModulesOf(runtimeManifest),
    problems, checks
  }
}

function collectFiles(dir, out = [], skipDirs = null) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (skipDirs && skipDirs.has(entry.name)) continue
      collectFiles(file, out, skipDirs)
    } else out.push(file)
  }
  return out
}

/**
 * Every file buildProject can read. Preview freshness must follow the build
 * inputs, not only regex.json: editing persona/beginning/SBK/content/rules and
 * forgetting mmd_build otherwise shows the previous card without any warning.
 * Test plans in src/tests/ are excluded because they do not enter artifacts.
 */
function buildInputMtimeMs(project) {
  const src = path.join(project.dir, 'src')
  const files = [path.join(project.dir, 'project.json')]
  for (const rel of (project.build && project.build.presets) || []) files.push(path.resolve(src, rel))
  if (project.content) {
    files.push(contentDataPath(project))
    if (project.content.schema) files.push(contentSchemaPath(project))
  }
  collectFiles(src, files, new Set(['tests']))
  const skipPublish = path.join(src, 'publish.json')
  let newest = 0
  for (const file of files) {
    if (file === skipPublish) continue
    if (path.dirname(file) === src && /^cover\.(png|jpe?g|webp|gif|avif)$/i.test(path.basename(file))) continue
    try {
      const st = fs.statSync(file)
      if (st.isFile() && st.mtimeMs > newest) newest = st.mtimeMs
    } catch {}
  }
  return newest
}

function previewMetaInfo(project) {
  const src = path.join(project.dir, 'src')
  const assets = assetMap(project)
  const publish = readPublish(project, assets)
  let metaMtimeMs = 0
  const publishPath = path.join(src, 'publish.json')
  try {
    const st = fs.statSync(publishPath)
    if (st.isFile() && st.mtimeMs > metaMtimeMs) metaMtimeMs = st.mtimeMs
  } catch {}
  if (isLocalCoverPath(publish.cover)) {
    const hit = resolveCoverFile(project, publish.cover)
    if (hit && hit.mtimeMs > metaMtimeMs) metaMtimeMs = hit.mtimeMs
  }
  const title = (publish.title || '').trim() || project.name || project.slug
  const cover = resolveCoverDataUrl(project, publish, assets)
  return { title, roleName: title, cover, metaMtimeMs }
}

// Bump when preview-inner.html gains markup that panels/automation rely on.
// Old caches are stale by version, so a 10–20 s regeneration is intentional.
const PREVIEW_VERSION = 3
const PREVIEW_READY_EVENT = 'mmd:ready'
const PREVIEW_SELECTORS = {
  root: '.mmd-preview-root',
  page: '.mmd-preview-page',
  tabs: '.mmd-preview-tabs',
  content: '.mmd-preview-content',
  messages: '.mmd-preview-messages',
  composer: '.mmd-preview-composer',
  panel: '.mmd-preview-panel'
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

function readBuildState(project) {
  const file = path.join(project.dir, '.mmd', 'build.json')
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!value || typeof value !== 'object' || typeof value.ok !== 'boolean') return null
    return value
  } catch { return null }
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
  const buildState = readBuildState(project)
  const buildOk = buildState ? buildState.ok === true : null
  const buildAt = buildState && typeof buildState.builtAt === 'string' ? buildState.builtAt : null
  const regexMtimeMs = fs.existsSync(regex) ? fs.statSync(regex).mtimeMs : 0
  const sourceMtimeMs = buildInputMtimeMs(project)
  const previewMeta = previewMetaInfo(project)
  const sourceStale = regexMtimeMs > 0 && sourceMtimeMs > regexMtimeMs
  const stale = !exists || Number(meta.regexMtimeMs || 0) < regexMtimeMs || sourceStale ||
    Number(meta.metaMtimeMs || 0) < previewMeta.metaMtimeMs ||
    buildOk === false || Number(meta.previewVersion || 0) < PREVIEW_VERSION
  return {
    ok: buildOk !== false, slug, url: '/mmd/preview/' + slug + '/', exists, stale, sourceStale,
    buildOk, buildAt,
    bytes: exists ? fs.statSync(inner).size : 0,
    generatedAt: typeof meta.generatedAt === 'string' ? meta.generatedAt : null,
    regexMtimeMs, sourceMtimeMs, metaMtimeMs: previewMeta.metaMtimeMs,
    previewVersion: PREVIEW_VERSION,
    readyEvent: PREVIEW_READY_EVENT,
    recommendedSelectors: PREVIEW_SELECTORS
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
  writeAtomic(file, next)
  return true
}

function previewBuildError(report, cause) {
  const first = report && report.errorMessages && report.errorMessages[0]
  const error = new Error('构建失败：' + (first || (cause && cause.message) || '未知错误'))
  error.code = 'build-failed'
  error.problems = (report && report.problems) || (cause && cause.problems) || []
  error.report = report || null
  return error
}

export async function previewProject(root, slug, config = {}, opts = {}) {
  const project = loadProject(root, slug)
  const outDir = path.join(project.dir, '.mmd')
  const regex = path.join(outDir, 'regex.json')
  let info = previewInfo(root, slug)
  let rebuilt = false
  let report = null
  if (!fs.existsSync(regex) || info.sourceStale || info.buildOk === false) {
    try {
      report = await buildProject(root, slug, config)
    } catch (error) {
      if (error && error.code === 'build-failed') throw error
      // build_sbk.py can fail before returning a report; failedBuildReport has
      // just persisted the authoritative failure. Attach it for the server.
      throw previewBuildError((error && error.report) || readBuildState(project), error)
    }
    if (!report || report.ok !== true) throw previewBuildError(report)
    rebuilt = true
    info = previewInfo(root, slug)
  }
  if (info.exists && !info.stale && opts.force !== true) {
    if (ensurePreviewFavicon(path.join(outDir, 'preview-inner.html'))) info = previewInfo(root, slug)
    return { ...info, cached: true, rebuilt, log: rebuilt ? '源文件已更新，已重建后命中缓存' : '命中预览缓存' }
  }
  const pano = path.join(outDir, 'preview.html')
  const innerTmp = path.join(outDir, '.preview-inner.tmp')
  const metaTmp = path.join(outDir, '.preview-meta.tmp.json')
  const previewMeta = previewMetaInfo(project)
  fs.writeFileSync(metaTmp, JSON.stringify({
    title: previewMeta.title,
    roleName: previewMeta.roleName,
    cover: previewMeta.cover
  }))
  const py = await pythonOf()
  let r
  try {
    r = await run(py.cmd, [...py.args, path.join(VENDOR, 'build-preview.py'), regex,
      '--platform', 'mmdsandbox', '--mode', 'panorama', '--inner-out', innerTmp, '--meta', metaTmp, '-o', pano], { timeout: 180000 })
  } finally {
    try { fs.unlinkSync(metaTmp) } catch {}
  }
  if (r.code !== 0 || !fs.existsSync(pano) || !fs.existsSync(innerTmp)) {
    try { fs.unlinkSync(innerTmp) } catch {}
    throw new Error('预览生成失败：\n' + (r.stderr || r.stdout).slice(-4000))
  }
  let inner
  try {
    inner = injectFavicon(fs.readFileSync(innerTmp, 'utf8'))
  } finally {
    try { fs.unlinkSync(innerTmp) } catch {}
  }
  writeAtomic(path.join(outDir, 'preview-inner.html'), inner)
  const buildState = readBuildState(project)
  const meta = {
    generatedAt: new Date().toISOString(),
    previewVersion: PREVIEW_VERSION,
    readyEvent: PREVIEW_READY_EVENT,
    regexMtimeMs: fs.statSync(regex).mtimeMs,
    sourceMtimeMs: buildInputMtimeMs(project),
    metaMtimeMs: previewMeta.metaMtimeMs,
    bytes: Buffer.byteLength(inner),
    buildOk: buildState ? buildState.ok === true : (info.buildOk === null ? null : info.buildOk),
    buildAt: buildState && typeof buildState.builtAt === 'string' ? buildState.builtAt : (info.buildAt || null)
  }
  writeJson(path.join(outDir, 'preview.json'), meta)
  info = previewInfo(root, slug)
  return { ...info, cached: false, rebuilt, log: (r.stdout || '').slice(-2000) }
}

export function readArtwork(root, slug) {
  const project = loadProject(root, slug)
  const data = rawArtwork(project)
  return { items: data.items, groups: effectiveAssetGroups(data.items, data.groups) }
}

export function saveArtwork(root, slug, items, groups) {
  if (!Array.isArray(items)) throw new Error('items 必须是数组')
  const project = loadProject(root, slug)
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
    const tags = normalizeAssetTags(item && item.tags, '第 ' + (index + 1) + ' 条 tags')
    const out = { name, type, src }
    if (note) out.note = note
    if (tags) out.tags = tags
    return out
  })
  const nextGroups = groups === undefined
    ? preserveAssetGroups(clean, rawArtwork(project).groups)
    : cleanAssetGroups(clean, groups)
  const data = { items: clean }
  if (nextGroups.length) data.groups = nextGroups
  return writeProjectFile(root, slug, 'src/artwork.json', JSON.stringify(data, null, 2) + '\n')
}

/**
 * Replace only artwork.groups. Existing items are written back untouched so a
 * model can organize a hand-authored table without resubmitting every asset.
 */
export function assetGroupsSet(root, slug, groups) {
  const project = loadProject(root, slug)
  const data = rawArtwork(project)
  if (groups === undefined) throw new Error('groups_set 需要 groups 数组')
  const clean = cleanAssetGroups(data.items, groups)
  const next = { items: data.items }
  if (clean.length) next.groups = clean
  const saved = writeProjectFile(root, slug, 'src/artwork.json', JSON.stringify(next, null, 2) + '\n')
  const artwork = readArtwork(root, slug)
  return { ok: true, slug, count: artwork.groups.length, groups: artwork.groups, artwork, ...saved }
}

export function artifactPath(root, slug, name) {
  const allowed = ['persona.txt', 'worldbook.json', 'regex.json', 'card-v2.json', 'card-v2.png']
  if (!allowed.includes(name)) throw new Error('不允许下载：' + name)
  const project = loadProject(root, slug)
  const file = path.join(project.dir, '.mmd', name)
  if (!fs.existsSync(file)) throw new Error('还没有构建产物：' + name)
  return { file, name }
}

export function readProjectFile(root, slug, rel) {
  const base = projectDir(root, slug)
  const p = resolveInside(base, rel, { mustExist: true })
  if (fs.statSync(p).isDirectory()) throw new Error('是目录：' + rel)
  return { path: rel, content: fs.readFileSync(p, 'utf8'), mtimeMs: fs.statSync(p).mtimeMs }
}

function allowedProjectWrite(rel, project) {
  const customContentFile = project && project.content ? 'src/' + contentDataRel(project) : null
  return isAllowedProjectWrite(rel, customContentFile)
}

export function writeProjectFile(root, slug, rel, content) {
  const base = projectDir(root, slug)
  const project = loadProject(root, slug)
  const p = resolveInside(base, rel, { mustExist: false, write: true })
  const normalized = path.relative(base, p).replace(/\\/g, '/')
  if (!allowedProjectWrite(normalized, project)) throw new Error('只允许改人设、开场白、世界书、发布信息、内容数据、内容 schema、视图、素材表、规则文件、测试计划与预设')
  fs.mkdirSync(path.dirname(p), { recursive: true })
  writeAtomic(p, content)
  return { path: rel, bytes: Buffer.byteLength(content), mtimeMs: fs.statSync(p).mtimeMs }
}

export function treeProject(root, slug, rel = '') {
  const base = projectDir(root, slug)
  const realBase = fs.realpathSync(base)
  const start = resolveInside(base, rel, { mustExist: true })
  if (!fs.statSync(start).isDirectory()) throw new Error('不是目录：' + rel)
  const walk = (dir, depth) => {
    const out = []
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.mmd' || e.name === '.git') continue
      const p = path.join(dir, e.name)
      const r = path.relative(realBase, p).replace(/\\/g, '/')
      if (e.isSymbolicLink()) {
        // Refuse a link that escapes the project; never traverse it either way.
        resolveInside(base, r, { mustExist: true })
        out.push({ type: 'file', name: e.name, path: r, bytes: fs.statSync(p).size })
        continue
      }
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
  const buildState = readBuildState(project)
  const built = buildState ? buildState.ok === true : fs.existsSync(path.join(project.dir, '.mmd', 'regex.json'))
  const runtime = readRuntimeManifest(project)
  const artData = rawArtwork(project)
  const art = artData.items
  const artwork = { count: art.length, groups: effectiveAssetGroups(art, artData.groups).length, image: 0, audio: 0, video: 0, other: 0 }
  for (const item of art) artwork[itemType(item)] += 1
  const assets = assetMap(project)
  const publish = readPublish(project, assets)
  const customContentFile = project.content ? 'src/' + contentDataRel(project) : null
  const outDir = path.join(project.dir, '.mmd')
  const exports = {
    json: fs.existsSync(path.join(outDir, 'card-v2.json')),
    png: fs.existsSync(path.join(outDir, 'card-v2.png'))
  }
  return {
    ...project, src, persona, beginning, worldbook: { count: entries.length }, content, artwork,
    publish, exports, writeWhitelist: clientWriteWhitelist(customContentFile),
    assetCount: art.length, ruleCounts: readRuleCounts(project, cfg), built, runtime,
    pluginVersion: pluginVersion(), runtimeModules: runtimeModulesOf(runtime),
    config: { statusbar: cfg.statusbar, rules: (cfg.sceneRules || []).length, presets: (project.build && project.build.presets) || [] }
  }
}

export function assetList(root, slug, opts = {}) {
  const type = String(opts && opts.type || '').trim().toLowerCase()
  if (type && !['image', 'audio', 'video', 'other'].includes(type)) {
    throw new Error('type 只能是 image / audio / video / other')
  }
  const tag = String(opts && opts.tag || '').trim().toLowerCase()
  const keyword = String(opts && opts.keyword || '').trim().toLowerCase()
  return readArtwork(root, slug).items.map(assetSummary).filter((item) => {
    if (type && item.type !== type) return false
    if (tag && !item.tags.some((value) => value.toLowerCase() === tag)) return false
    if (keyword) {
      const haystack = [item.name, item.src, item.note || '', item.tags.join(' ')].join(' ').toLowerCase()
      if (!haystack.includes(keyword)) return false
    }
    return true
  })
}

const ASSET_TYPE_LABELS = { image: '图片', audio: '音频', video: '视频', other: '其他' }

/**
 * Group assets by type or by free-form tag. A tagged asset appears in every
 * matching tag group; assets without tags land in the synthetic __untagged__
 * group. Type groups keep the fixed image/audio/video/other order.
 */
export function assetGroups(root, slug, opts = {}) {
  const groupBy = String(opts && opts.groupBy || 'tag').trim().toLowerCase()
  if (!['tag', 'type', 'group'].includes(groupBy)) throw new Error('groupBy 只能是 tag / type / group')
  const art = readArtwork(root, slug)
  const type = String(opts && opts.type || '').trim().toLowerCase()
  if (type && !['image', 'audio', 'video', 'other'].includes(type)) {
    throw new Error('type 只能是 image / audio / video / other')
  }
  const tag = String(opts && opts.tag || '').trim().toLowerCase()
  const keyword = String(opts && opts.keyword || '').trim().toLowerCase()
  const assets = art.items.map(assetSummary).filter((item) => {
    if (type && item.type !== type) return false
    if (tag && !item.tags.some((value) => value.toLowerCase() === tag)) return false
    if (keyword) {
      const haystack = [item.name, item.src, item.note || '', item.tags.join(' ')].join(' ').toLowerCase()
      if (!haystack.includes(keyword)) return false
    }
    return true
  })
  if (groupBy === 'group') {
    const byName = new Map(assets.map((item) => [item.name, item]))
    const groups = art.groups.map((group) => {
      const items = group.items.map((name) => byName.get(name)).filter(Boolean)
      if (!items.length) return null
      const fallback = byName.get(group.default)
      return { key: group.key, label: group.label, default: fallback || null, items, count: items.length }
    }).filter(Boolean)
    return { ok: true, slug, groupBy, total: assets.length, groups }
  }
  if (groupBy === 'type') {
    const groups = ['image', 'audio', 'video', 'other']
      .map((key) => ({ key, label: ASSET_TYPE_LABELS[key], assets: assets.filter((item) => item.type === key) }))
      .filter((group) => group.assets.length)
      .map((group) => ({ ...group, count: group.assets.length }))
    return { ok: true, slug, groupBy, total: assets.length, groups }
  }
  const groups = []
  const byKey = new Map()
  const untagged = []
  for (const item of assets) {
    if (!item.tags.length) { untagged.push(item); continue }
    for (const tagValue of item.tags) {
      const key = tagValue.toLowerCase()
      let group = byKey.get(key)
      if (!group) {
        group = { key, label: tagValue, assets: [] }
        byKey.set(key, group)
        groups.push(group)
      }
      group.assets.push(item)
    }
  }
  if (untagged.length) groups.push({ key: '__untagged__', label: '未打标签', assets: untagged })
  for (const group of groups) group.count = group.assets.length
  return { ok: true, slug, groupBy, total: assets.length, groups }
}
export function projectRules(root, slug) {
  const project = loadProject(root, slug)
  return { slug, rules: listRules(project) }
}

export function projectRule(root, slug, name) {
  const project = loadProject(root, slug)
  return readRule(project, String(name || ''))
}

export function projectTestRule(root, slug, name, text, opts = {}) {
  const project = loadProject(root, slug)
  return testRule(project, String(name || ''), text, opts)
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
  const schemaFile = contentSrcPath(project, contentSchemaRel(project), { write: true })
  const dataFile = contentSrcPath(project, contentDataRel(project), { write: true })
  if (schemaFile === dataFile) throw new Error('内容 schema 与数据不能是同一个文件')
  const schemaText = JSON.stringify(schema, null, 2) + '\n'
  const dataText = JSON.stringify(data, null, 2) + '\n'
  fs.mkdirSync(path.dirname(schemaFile), { recursive: true })
  fs.mkdirSync(path.dirname(dataFile), { recursive: true })
  writeAtomicMany([{ file: schemaFile, data: schemaText }, { file: dataFile, data: dataText }])
  return {
    ok: true, path: 'src/' + contentDataRel(project), bytes: Buffer.byteLength(dataText),
    mtimeMs: fs.statSync(dataFile).mtimeMs, ...schemaContentStats(schema, data)
  }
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
  const dataFile = contentSrcPath(project, dataRel, { write: true })
  let data = { version: 1, collections: {}, singletons: {} }
  if (fs.existsSync(dataFile)) data = readJson(dataFile)
  const dataProblems = validateData(schema, data, { assets: assetMap(project) })
  if (dataProblems.length) {
    // A schema migration must be all-or-nothing. Never write the schema first
    // and report later that the existing data does not fit it.
    return {
      ok: false, slug, mode: 'schema', schemaFile: schemaRel, file: dataRel,
      dataProblems, written: false
    }
  }
  const schemaFile = contentSrcPath(project, schemaRel, { write: true })
  if (schemaFile === dataFile) throw new Error('内容 schema 与数据不能是同一个文件')
  project.content = { ...(project.content || {}), schema: schemaRel, file: dataRel }
  const metaFile = path.join(project.dir, 'project.json')
  const meta = readJson(metaFile)
  meta.content = project.content
  const schemaText = JSON.stringify(schema, null, 2) + '\n'
  const dataText = JSON.stringify(data, null, 2) + '\n'
  fs.mkdirSync(path.dirname(schemaFile), { recursive: true })
  fs.mkdirSync(path.dirname(dataFile), { recursive: true })
  writeAtomicMany([
    { file: schemaFile, data: schemaText },
    { file: dataFile, data: dataText },
    { file: metaFile, data: JSON.stringify(meta, null, 2) + '\n' }
  ])
  return {
    ok: true, slug, mode: 'schema', schemaFile: schemaRel, file: dataRel,
    summary: summaryOf(schema, data), dataProblems: [], written: true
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

/**
 * Paginated read for content collections. Sorting is stable and defaults to
 * the stored array order; null-ish sort values always land last. Filtering is
 * simple equality, except array fields where a scalar means "contains". Field
 * projection always keeps id so callers can join results across pages.
 */
export function contentRecordList(root, slug, opts = {}) {
  const { project, schema, data } = schemaContentInfo(root, slug)
  const collectionId = String(opts.collection || '').trim()
  const collection = (schema.collections || {})[collectionId]
  if (!collection) throw new Error('找不到 collection：' + collectionId)
  const rows = Array.isArray((data.collections || {})[collectionId]) ? data.collections[collectionId] : []
  const fields = fieldsOf(schema, collection.type)
  const available = new Set(['id', ...fields.map((field) => field.key)])

  let projection = null
  if (opts.fields !== undefined) {
    if (!Array.isArray(opts.fields) || !opts.fields.length) throw new Error('fields 必须是非空数组')
    projection = []
    for (const raw of opts.fields) {
      const key = String(raw === undefined || raw === null ? '' : raw).trim()
      if (!key) throw new Error('fields 的每一项必须是非空字段名')
      if (!available.has(key)) throw new Error('fields 里有未知字段：' + key)
      if (!projection.includes(key)) projection.push(key)
    }
    projection = ['id', ...projection.filter((key) => key !== 'id')]
  }

  const filters = []
  if (opts.filter !== undefined) {
    if (!opts.filter || typeof opts.filter !== 'object' || Array.isArray(opts.filter)) throw new Error('filter 必须是对象')
    for (const [key, expected] of Object.entries(opts.filter)) {
      if (!available.has(key)) throw new Error('filter 里有未知字段：' + key)
      filters.push([key, expected])
    }
  }
  const same = (value, expected) => typeof value === 'string' && typeof expected === 'string'
    ? value === expected
    : String(value) === String(expected)
  const matches = (row, key, expected) => {
    const value = row[key]
    if (Array.isArray(value)) {
      const wanted = Array.isArray(expected) ? expected : [expected]
      return wanted.every((item) => value.some((entry) => same(entry, item)))
    }
    return Array.isArray(expected) ? false : same(value, expected)
  }
  let selected = filters.length ? rows.filter((row) => filters.every(([key, expected]) => matches(row, key, expected))) : rows.slice()

  let sortKey = null
  if (opts.sort !== undefined && opts.sort !== null && opts.sort !== '') {
    sortKey = String(opts.sort).trim()
    if (!available.has(sortKey)) throw new Error('sort 里有未知字段：' + sortKey)
  }
  const order = String(opts.order === undefined ? 'asc' : opts.order).trim().toLowerCase()
  if (order !== 'asc' && order !== 'desc') throw new Error('order 只能是 asc 或 desc')
  if (sortKey) {
    const isEmpty = (value) => value === undefined || value === null || value === ''
    const compare = (a, b) => {
      const av = a[sortKey]
      const bv = b[sortKey]
      if (isEmpty(av) || isEmpty(bv)) return isEmpty(av) ? (isEmpty(bv) ? 0 : 1) : -1
      let result
      if (typeof av === 'number' && typeof bv === 'number') result = av - bv
      else {
        const left = String(av)
        const right = String(bv)
        result = left < right ? -1 : left > right ? 1 : 0
      }
      return order === 'desc' ? -result : result
    }
    selected = selected.map((row, index) => ({ row, index }))
      .sort((a, b) => compare(a.row, b.row) || a.index - b.index)
      .map((entry) => entry.row)
  }

  const offset = opts.offset === undefined || opts.offset === null || opts.offset === '' ? 0 : Number(opts.offset)
  if (!Number.isInteger(offset) || offset < 0) throw new Error('offset 必须是非负整数：' + opts.offset)
  const limit = opts.limit === undefined || opts.limit === null || opts.limit === '' ? 50 : Number(opts.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('limit 必须是 1..200 的整数：' + opts.limit)
  const page = selected.slice(offset, offset + limit)
  const items = projection
    ? page.map((row) => {
        const out = {}
        for (const key of projection) if (Object.prototype.hasOwnProperty.call(row, key)) out[key] = row[key]
        return out
      })
    : page
  const nextOffset = offset + items.length < selected.length ? offset + items.length : null
  const rel = path.relative(project.dir, contentDataPath(project)).replace(/\\/g, '/')
  return {
    ok: true, slug, mode: 'schema', file: rel, collection: collectionId,
    total: selected.length, offset, limit, items, nextOffset,
    fields: projection
  }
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

function pointerText(segments) {
  return '/' + segments.map((token) => String(token).replace(/~/g, '~0').replace(/\//g, '~1')).join('/')
}

function parseJsonPointer(pointer) {
  if (typeof pointer !== 'string') throw new Error('pointer 必须是字符串')
  if (pointer === '') return []
  if (!pointer.startsWith('/')) throw new Error('pointer 必须以 / 开头：' + pointer)
  return pointer.slice(1).split('/').map((raw) => {
    let out = ''
    for (let i = 0; i < raw.length; i += 1) {
      if (raw[i] !== '~') { out += raw[i]; continue }
      const next = raw[i + 1]
      if (next === '0') { out += '~'; i += 1 }
      else if (next === '1') { out += '/'; i += 1 }
      else throw new Error('非法 JSON Pointer 转义：' + raw)
    }
    return out
  })
}

function pointerArrayIndex(token, pointer, length, allowEnd, allowDash) {
  if (token === '-') {
    if (allowDash) return length
    throw new Error('JSON Pointer 的 - 只能用于 add 到数组末尾：' + pointer)
  }
  if (!/^(0|[1-9]\d*)$/.test(token)) throw new Error('JSON Pointer 数组下标不合法：' + pointer)
  const index = Number(token)
  const max = allowEnd ? length : length - 1
  if (index > max) throw new Error('JSON Pointer 数组下标越界：' + pointer + '（长度 ' + length + '）')
  return index
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function applyJsonPointer(root, pointer, op, value) {
  const segments = parseJsonPointer(pointer)
  if (!segments.length) {
    if (op === 'remove') throw new Error('JSON Pointer 不能 remove 根')
    if (value === undefined) throw new Error('pointer 操作需要 value')
    if (!isPlainObject(value)) throw new Error('JSON Pointer 根替换需要对象')
    return cloneJson(value)
  }
  let parent = root
  for (let i = 0; i < segments.length - 1; i += 1) {
    const token = segments[i]
    const at = pointerText(segments.slice(0, i + 1))
    if (Array.isArray(parent)) {
      if (token === '-') throw new Error('JSON Pointer 的 - 只能用于 add 到数组末尾：' + pointer)
      const index = pointerArrayIndex(token, at, parent.length, false, false)
      if (index >= parent.length) throw new Error('JSON Pointer 父路径不存在：' + at)
      parent = parent[index]
    } else if (isPlainObject(parent)) {
      if (!Object.prototype.hasOwnProperty.call(parent, token)) throw new Error('JSON Pointer 父路径不存在：' + at)
      parent = parent[token]
    } else {
      throw new Error('JSON Pointer 无法进入非对象/数组：' + at)
    }
  }
  const key = segments[segments.length - 1]
  if (Array.isArray(parent)) {
    const at = pointerText(segments)
    if (op === 'remove') {
      const index = pointerArrayIndex(key, at, parent.length, false, false)
      parent.splice(index, 1)
    } else if (op === 'add') {
      if (value === undefined) throw new Error('pointer 操作需要 value')
      const index = pointerArrayIndex(key, at, parent.length, true, true)
      parent.splice(index, 0, cloneJson(value))
    } else {
      if (value === undefined) throw new Error('pointer 操作需要 value')
      const index = pointerArrayIndex(key, at, parent.length, false, false)
      parent[index] = cloneJson(value)
    }
    return root
  }
  if (!isPlainObject(parent)) throw new Error('JSON Pointer 无法进入非对象/数组：' + pointerText(segments.slice(0, -1)))
  if (op === 'remove') {
    if (!Object.prototype.hasOwnProperty.call(parent, key)) throw new Error('JSON Pointer 目标不存在：' + pointerText(segments))
    delete parent[key]
    return root
  }
  if (value === undefined) throw new Error('pointer 操作需要 value')
  Object.defineProperty(parent, key, {
    value: cloneJson(value), enumerable: true, writable: true, configurable: true
  })
  return root
}

function summarizePatchValue(value) {
  if (value === undefined) return { missing: true }
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'string') return value.length <= 120 ? value : value.slice(0, 120) + '…'
  if (Array.isArray(value)) return { type: 'array', length: value.length }
  return { type: 'object', keys: Object.keys(value).length }
}

function diffPatchValues(before, after, at, out, limit) {
  if (out.length >= limit) return
  if (JSON.stringify(before) === JSON.stringify(after)) return
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    for (const key of keys) diffPatchValues(before[key], after[key], at + '/' + String(key).replace(/~/g, '~0').replace(/\//g, '~1'), out, limit)
    return
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const max = Math.max(before.length, after.length)
    for (let i = 0; i < max; i += 1) diffPatchValues(before[i], after[i], at + '/' + i, out, limit)
    return
  }
  out.push({ path: at || '/', before: summarizePatchValue(before), after: summarizePatchValue(after) })
}

/**
 * Patch one singleton. Two shapes are accepted:
 * - patch: JSON Merge Patch (RFC 7386), objects merge recursively, null removes,
 *   arrays and scalars replace.
 * - pointer: one RFC 6901 pointer plus op set/remove/add.
 * Both shapes normalize the result and validate the whole data file before any
 * write. dryRun returns the would-be diff without touching content.json.
 */
export function contentSingletonPatch(root, slug, opts = {}) {
  const { project, schema, data } = schemaContentInfo(root, slug, { allowMissingData: true })
  const id = String(opts.singleton || '').trim()
  if (!(schema.singletons || {})[id]) throw new Error('找不到 singleton：' + id)
  const hasPointer = opts.pointer !== undefined && opts.pointer !== null
  const hasPatch = opts.patch !== undefined && opts.patch !== null
  if (hasPointer && hasPatch) throw new Error('singleton_patch 的 patch 与 pointer 只能二选一')
  if (!hasPointer && !hasPatch) throw new Error('singleton_patch 需要 patch 或 pointer')
  if (!data.singletons || typeof data.singletons !== 'object' || Array.isArray(data.singletons)) data.singletons = {}
  const raw = data.singletons[id]
  const base = isPlainObject(raw) ? cloneJson(raw) : {}
  const op = String(opts.op === undefined || opts.op === null || opts.op === '' ? 'set' : opts.op).trim()
  if (!['set', 'remove', 'add'].includes(op)) throw new Error('op 只能是 set / remove / add')
  // Snapshot after normalization but before mutation: pointer edits mutate
  // nested objects in place, so a shallow copy would lag behind the patch.
  const before = normalizeSingleton(schema, id, cloneJson(base))
  let changed
  if (hasPointer) {
    changed = applyJsonPointer(base, opts.pointer, op, opts.value)
  } else {
    if (opts.op !== undefined && opts.op !== null && opts.op !== '') throw new Error('op 只能与 pointer 一起使用')
    const patch = opts.patch
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('singleton_patch 需要对象补丁 singletonPatch')
    changed = mergePatchValue(base, patch)
  }
  const after = normalizeSingleton(schema, id, changed)
  const wouldChange = JSON.stringify(before) !== JSON.stringify(after)
  data.singletons[id] = after
  const wrong = validateData(schema, data, { assets: assetMap(project) })
  if (wrong.length) throw new Error('内容数据校验失败：\n' + wrong.join('\n'))
  if (opts.dryRun === true) {
    const changes = []
    diffPatchValues(before, after, '', changes, 50)
    return { ok: true, slug, singleton: id, dryRun: true, wouldChange, changes, truncated: changes.length >= 50 }
  }
  const saved = writeSchemaContent(project, schema, data)
  return { ...saved, singleton: id, value: after, changed: wouldChange }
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

const wbApi = createWorldbookApi({ loadProject, writeProjectFile, contentDataPath, contentSchemaPath })

export const {
  worldbookOverview,
  worldbookRead,
  worldbookPut,
  worldbookDelete,
  worldbookSetKeys,
  worldbookLint
} = wbApi

export { publishCatalog, readCardPng }

function readPublishContext(project) {
  const src = path.join(project.dir, 'src')
  const assets = assetMap(project)
  const persona = fs.existsSync(path.join(src, 'persona.txt')) ? readText(path.join(src, 'persona.txt')) : ''
  const beginning = fs.existsSync(path.join(src, 'beginning.txt')) ? readText(path.join(src, 'beginning.txt')) : ''
  let worldbookEntries = []
  let constantWbChars = 0
  try {
    const wb = readJson(path.join(src, 'worldbook.json'))
    worldbookEntries = wb.entries && !Array.isArray(wb.entries)
      ? Object.values(wb.entries)
      : (Array.isArray(wb.entries) ? wb.entries : [])
    for (const e of worldbookEntries) {
      if (e && e.disable !== true && e.constant === true && typeof e.content === 'string') {
        const prob = e.probability === undefined || e.probability === null ? 100 : Number(e.probability)
        if (Number.isFinite(prob) && prob >= 100) constantWbChars += e.content.length
      }
    }
  } catch {}
  const fixedTransmissionChars = persona.length + constantWbChars
  const publishMetrics = {
    fixedTransmissionChars,
    constantWorldbookChars: constantWbChars,
    personaChars: persona.length,
    beginningChars: beginning.length,
    inRange: fixedTransmissionChars >= 2000 && fixedTransmissionChars <= 15000 && beginning.length >= 200
  }
  return { assets, persona, beginning, worldbookEntries, publishMetrics }
}

export function publishGet(root, slug) {
  const project = loadProject(root, slug)
  const ctx = readPublishContext(project)
  const publish = readPublish(project, ctx.assets)
  const validation = validatePublish(project, publish, {
    publish: false,
    persona: ctx.persona,
    beginning: ctx.beginning,
    worldbookEntries: ctx.worldbookEntries,
    assets: ctx.assets
  })
  return {
    ok: true,
    slug,
    publish,
    validation,
    publishMetrics: ctx.publishMetrics,
    catalog: publishCatalog(),
    sheet: formatPublishSheet(publish)
  }
}

export function publishSet(root, slug, input) {
  const project = loadProject(root, slug)
  const ctx = readPublishContext(project)
  const existing = readPublish(project, ctx.assets)
  const clean = normalizePublish(input, existing.exists && !existing.parseError ? existing : null, ctx.assets)
  const saved = writeProjectFile(root, slug, 'src/publish.json', JSON.stringify(clean, null, 2) + '\n')
  const publish = readPublish(project, ctx.assets)
  const validation = validatePublish(project, publish, {
    publish: false,
    persona: ctx.persona,
    beginning: ctx.beginning,
    worldbookEntries: ctx.worldbookEntries,
    assets: ctx.assets
  })
  return {
    ok: true,
    slug,
    publish,
    validation,
    publishMetrics: ctx.publishMetrics,
    sheet: formatPublishSheet(publish),
    ...saved
  }
}

export function publishCheck(root, slug) {
  const project = loadProject(root, slug)
  const ctx = readPublishContext(project)
  const publish = readPublish(project, ctx.assets)
  const validation = validatePublish(project, publish, {
    publish: true,
    persona: ctx.persona,
    beginning: ctx.beginning,
    worldbookEntries: ctx.worldbookEntries,
    assets: ctx.assets
  })
  const problems = validation.problems.slice()
  const pm = ctx.publishMetrics
  if (pm.fixedTransmissionChars < 2000 || pm.fixedTransmissionChars > 15000) {
    problems.push({
      level: 'error',
      origin: 'project',
      code: 'publish-transmission',
      message: '公开固定传输字符 ' + pm.fixedTransmissionChars + ' / 2000–15000（人设 ' + pm.personaChars + ' + 常驻 100% 世界书 ' + pm.constantWorldbookChars + '）'
    })
  }
  if (pm.beginningChars < 200) {
    problems.push({
      level: 'error',
      origin: 'project',
      code: 'publish-beginning',
      message: '公开开场白 ' + pm.beginningChars + ' / ≥200 字符'
    })
  }
  const errors = problems.filter((p) => p.level === 'error').length
  const warnings = problems.filter((p) => p.level === 'warning').length
  return {
    ok: errors === 0,
    slug,
    publish,
    metrics: validation.metrics,
    publishMetrics: pm,
    errors,
    warnings,
    problems,
    sheet: formatPublishSheet(publish)
  }
}

export function publishUploadCover(root, slug, input) {
  const project = loadProject(root, slug)
  const stored = saveProjectCover(project, input)
  const updated = publishSet(root, slug, { cover: stored.cover })
  return { ...updated, cover: stored.cover, coverBytes: stored.bytes, coverMime: stored.mime }
}

export function publishCoverFile(root, slug) {
  const project = loadProject(root, slug)
  const publish = readPublish(project, assetMap(project))
  if (isLocalCoverPath(publish.cover)) {
    const hit = resolveCoverFile(project, publish.cover)
    if (hit) return hit
  }
  for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']) {
    const hit = resolveCoverFile(project, 'src/cover.' + ext)
    if (hit) return hit
  }
  return null
}

export async function exportCard(root, slug, config = {}, opts = {}) {
  const project = loadProject(root, slug)
  const regexFile = path.join(project.dir, '.mmd', 'regex.json')
  if (opts.build === true || !fs.existsSync(regexFile)) {
    const report = await buildProject(root, slug, config)
    if (!report || report.ok !== true) {
      const first = report && report.errorMessages && report.errorMessages[0]
      throw new Error('导出前构建失败：' + (first || '请先修复 mmd_build 错误'))
    }
  }
  return exportV2Artifacts(project, {
    format: opts.format || 'all',
    coverFile: opts.coverFile || '',
    assets: assetMap(project)
  })
}
