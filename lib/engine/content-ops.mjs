import fs from 'node:fs'
import path from 'node:path'
import {
  validateSchema, validateData, summaryOf, fieldsOf, singletonFields, fieldOptions,
  newRecordTemplate, newSingletonTemplate, normalizeRecord, normalizeSingleton,
  contentStats as schemaContentStats, viewPath
} from './content-schema.mjs'
import { writeAtomicMany } from './fs-safe.mjs'
import {
  CONTENT_ID_RE, loadProject, readJson, writeJson, cloneJson,
  contentDataRel, contentSchemaRel, contentSrcPath, contentDataPath, contentSchemaPath,
  writeProjectMeta, writeProjectFile
} from './helpers.mjs'
import { assetMap } from './artwork.mjs'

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
