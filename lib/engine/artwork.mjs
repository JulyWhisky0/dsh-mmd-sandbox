import fs from 'node:fs'
import path from 'node:path'
import { fieldsOf, singletonFields } from './content-schema.mjs'
import { loadProject, readJson, cloneJson, writeProjectFile } from './helpers.mjs'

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

export function normalizeAssetTags(value, label = 'tags') {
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


export function rawArtwork(project) {
  try {
    const data = readJson(path.join(project.dir, 'src', 'artwork.json'))
    return {
      items: Array.isArray(data.items) ? data.items : [],
      groups: Array.isArray(data.groups) ? data.groups : []
    }
  } catch { return { items: [], groups: [] } }
}


export function artworkItems(project) {
  return rawArtwork(project).items
}

// Validate the explicit, ordered asset groups stored beside artwork.items.
// Returns human-readable problems; an absent groups key means "no groups".

export function readStrictArtwork(project) {
  const file = path.join(project.dir, 'src', 'artwork.json')
  if (!fs.existsSync(file)) return { items: [], groups: [] }
  const data = readJson(file)
  return {
    items: Array.isArray(data && data.items) ? data.items : [],
    groups: Array.isArray(data && data.groups) ? data.groups : []
  }
}

export function assetCountOf(project) {
  return artworkItems(project).length
}

export function assetGroupProblems(items, groups) {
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

export function effectiveAssetGroups(items, groups) {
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

export function cleanAssetGroups(items, groups) {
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

export function preserveAssetGroups(items, groups) {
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


export function itemType(item) {
  const declared = String(item && item.type || '').toLowerCase()
  if (['image', 'audio', 'video', 'other'].includes(declared)) return declared
  return assetType(item && item.src)
}

/**
 * The asset table is the single source of truth for asset URLs. A content
 * asset field can say @name instead of copying the URL, and any string can
 * carry {{asset:name}}; both are resolved from this map at build/check time.
 */
export function assetMap(project) {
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
const ASSET_POOL_TOKEN_RE = /\{\{\s*(assetGroup\??|assetTag):([^{}]*?)\s*\}\}/g

function safeInlineJson(value) {
  return JSON.stringify(value).replace(/<\//g, '<\\/')
}

function poolSummary(item) {
  const out = { name: item.name, src: item.src, type: item.type, tags: Array.isArray(item.tags) ? item.tags : [] }
  if (item.note) out.note = item.note
  return out
}

/**
 * Expand {{asset:name}}, {{assetGroup:key}}, {{assetGroup?:key}} and
 * {{assetTag:tag}} in every string value, recursively. Objects are cloned so
 * the caller's config/data is never half-resolved when a name/group is missing.
 */

export function expandAssetStrings(value, assets, where, at = '', groups = []) {
  if (typeof value === 'string') {
    const withPools = value.replace(ASSET_POOL_TOKEN_RE, (_match, kind, rawKey) => {
      const key = String(rawKey || '').trim()
      const loc = where + (at ? ' 的 ' + at : '')
      if (!key) throw new Error(loc + '：{{' + kind + ':}} 缺少名称')
      if (kind === 'assetTag') {
        const lower = key.toLowerCase()
        const matched = []
        for (const item of assets.values()) {
          if (Array.isArray(item.tags) && item.tags.some((t) => String(t).toLowerCase() === lower)) {
            if (item.src) matched.push(poolSummary(item))
          }
        }
        return safeInlineJson(matched)
      }
      const optional = kind === 'assetGroup?'
      const list = Array.isArray(groups) ? groups : []
      const hit = list.find((g) => g && g.key === key)
      if (!hit) {
        if (optional) return '[]'
        throw new Error(loc + ' 引用不存在的资产组：' + key)
      }
      const resolved = []
      for (const name of hit.items || []) {
        const item = assets.get(name)
        if (item && item.src) resolved.push(poolSummary(item))
      }
      return safeInlineJson(resolved)
    })
    return withPools.replace(ASSET_TOKEN_RE, (_match, rawName) => {
      const name = String(rawName || '').trim()
      if (!name) throw new Error(where + (at ? ' 的 ' + at : '') + '：{{asset:}} 缺少资产名')
      return assetSrc(assets, name, where + (at ? ' 的 ' + at : ''))
    })
  }
  if (Array.isArray(value)) return value.map((item, index) => expandAssetStrings(item, assets, where, at + '[' + index + ']', groups))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = expandAssetStrings(item, assets, where, at ? at + '.' + key : key, groups)
    return out
  }
  return value
}

/**
 * Resolve content data for build/render: asset fields may use @name, and any
 * string may use {{asset:name}} / {{assetGroup:key}} / {{assetTag:tag}}.
 */

export function resolveContentAssets(schema, data, assets, groups = []) {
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
  return expandAssetStrings(out, assets, '内容数据', '', groups)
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

/** Add or update one asset in src/artwork.json by name, preserving valid groups. */
export function assetPut(root, slug, input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('资产参数必须是对象')
  const name = String(input.name || '').trim()
  if (!name) throw new Error('资产缺少名字 name')
  const project = loadProject(root, slug)
  const existing = rawArtwork(project).items
  const index = existing.findIndex((item) => String(item && item.name || '').trim() === name)
  const prev = index >= 0 ? existing[index] : null
  const src = input.src !== undefined ? String(input.src || '').trim() : String(prev && prev.src || '').trim()
  if (!src) throw new Error('资产缺少地址 src')
  const nextItem = {
    name,
    src,
    type: input.type !== undefined ? input.type : (prev && prev.type),
    note: input.note !== undefined ? input.note : (prev && prev.note),
    tags: input.tags !== undefined ? input.tags : (prev && prev.tags)
  }
  const nextItems = existing.slice()
  if (index >= 0) nextItems[index] = nextItem
  else nextItems.push(nextItem)
  const saved = saveArtwork(root, slug, nextItems)
  const updated = readArtwork(root, slug)
  const stored = updated.items.find((item) => item.name === name)
  return {
    ok: true,
    slug,
    operation: index >= 0 ? 'updated' : 'created',
    asset: assetSummary(stored || nextItem),
    total: updated.items.length,
    ...saved
  }
}

/** Delete one asset from src/artwork.json by name, pruning broken group refs. */
export function assetDelete(root, slug, name) {
  const key = String(name || '').trim()
  if (!key) throw new Error('delete 需要资产名 name')
  const project = loadProject(root, slug)
  const existing = rawArtwork(project).items
  const nextItems = existing.filter((item) => String(item && item.name || '').trim() !== key)
  if (nextItems.length === existing.length) throw new Error('资产表里没有名字为「' + key + '」的资产')
  const saved = saveArtwork(root, slug, nextItems)
  const updated = readArtwork(root, slug)
  return {
    ok: true,
    slug,
    deleted: key,
    total: updated.items.length,
    groupsCount: updated.groups.length,
    ...saved
  }
}

/**
 * Bulk upsert assets in one atomic write, optionally adding/updating an
 * explicit ordered asset group (e.g., an NPC portrait pool).
 */
export function assetPutMany(root, slug, rawItems, opts = {}) {
  if (!Array.isArray(rawItems) || !rawItems.length) throw new Error('items 必须是非空数组')
  const project = loadProject(root, slug)
  const current = rawArtwork(project)
  const nextItems = current.items.slice()
  const byName = new Map(nextItems.map((item, idx) => [String(item && item.name || '').trim(), idx]))
  let created = 0
  let updated = 0
  const touched = []
  for (const [idx, raw] of rawItems.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('items[' + idx + '] 必须是对象')
    const name = String(raw.name || '').trim()
    if (!name) throw new Error('items[' + idx + '] 缺少名字 name')
    const existingIdx = byName.has(name) ? byName.get(name) : -1
    const prev = existingIdx >= 0 ? nextItems[existingIdx] : null
    const src = raw.src !== undefined ? String(raw.src || '').trim() : String(prev && prev.src || '').trim()
    if (!src) throw new Error('items[' + idx + ']（' + name + '）缺少地址 src')
    const merged = {
      name,
      src,
      type: raw.type !== undefined ? raw.type : (prev && prev.type),
      note: raw.note !== undefined ? raw.note : (prev && prev.note),
      tags: raw.tags !== undefined ? raw.tags : (prev && prev.tags)
    }
    if (existingIdx >= 0) {
      nextItems[existingIdx] = merged
      updated += 1
    } else {
      byName.set(name, nextItems.length)
      nextItems.push(merged)
      created += 1
    }
    if (!touched.includes(name)) touched.push(name)
  }
  let nextGroups
  if (opts && opts.group && typeof opts.group === 'object' && !Array.isArray(opts.group)) {
    const gKey = String(opts.group.key || '').trim()
    if (!gKey) throw new Error('group 缺少 key')
    const baseGroups = preserveAssetGroups(nextItems, current.groups)
    const idx = baseGroups.findIndex((g) => g.key === gKey)
    const prevGroup = idx >= 0 ? baseGroups[idx] : null
    const mergedMembers = opts.group.replace === true || !prevGroup
      ? touched.slice()
      : [...prevGroup.items, ...touched.filter((n) => !prevGroup.items.includes(n))]
    const groupObj = { key: gKey, items: mergedMembers }
    const label = opts.group.label !== undefined ? String(opts.group.label || '').trim() : (prevGroup && prevGroup.label || '')
    if (label) groupObj.label = label
    const defName = opts.group.default !== undefined ? String(opts.group.default || '').trim() : (prevGroup && prevGroup.default || '')
    if (defName && mergedMembers.includes(defName)) groupObj.default = defName
    if (idx >= 0) baseGroups[idx] = groupObj
    else baseGroups.push(groupObj)
    nextGroups = baseGroups
  }
  const saved = saveArtwork(root, slug, nextItems, nextGroups)
  const finalArt = readArtwork(root, slug)
  const groupInfo = opts && opts.group && opts.group.key
    ? finalArt.groups.find((g) => g.key === String(opts.group.key).trim()) || null
    : null
  return {
    ok: true,
    slug,
    created,
    updated,
    names: touched,
    total: finalArt.items.length,
    groupsCount: finalArt.groups.length,
    ...(groupInfo ? { group: groupInfo } : {}),
    ...saved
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
