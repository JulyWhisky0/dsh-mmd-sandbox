import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { realpathNative, resolveInside } from './fs-safe.mjs'

const VERSION = 1
const FIELD_TYPES = new Set(['text', 'longtext', 'number', 'boolean', 'select', 'multiselect', 'tags', 'list', 'ref', 'asset', 'color', 'json'])
const SCHEMA_KEYS = new Set(['$schema', 'version', 'label', 'description', 'types', 'fieldSets', 'collections', 'singletons', 'vocabularies', 'views', 'inject'])
const REMOTE_RE = /^https?:\/\/[^\s]+$/i
const DATA_RE = /^data:(?:image|audio|video)\/[a-z0-9.+-]+(?:;[^,]*)?,/i
const ASSET_TOKEN_RE = /\{\{\s*asset:([^{}]*?)\s*\}\}/g
const ID_RE = /^[a-z0-9][a-z0-9_-]*$/
const KEY_RE = /^[^\s]+$/

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const clone = (v) => JSON.parse(JSON.stringify(v))
const asArray = (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v])
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0)

function optionItems(options) {
  return asArray(options).map((item) => {
    if (typeof item === 'string') return { value: item, label: item }
    if (isObj(item) && typeof item.value === 'string') return { value: item.value, label: typeof item.label === 'string' ? item.label : item.value }
    return null
  })
}

function vocabularyItems(schema, field) {
  const name = typeof field.vocabulary === 'string' ? field.vocabulary : (typeof field.options === 'string' ? field.options : null)
  if (!name) return optionItems(field.options)
  return optionItems((schema.vocabularies || {})[name])
}

export function fieldOptions(schema, field) {
  return vocabularyItems(schema, field)
}

function typeFields(schema, typeId, seen = new Set()) {
  const type = (schema.types || {})[typeId]
  if (!type) return []
  if (seen.has(typeId)) throw new Error('类型继承成环：' + [...seen, typeId].join(' → '))
  const next = new Set(seen).add(typeId)
  const merged = []
  const put = (field) => {
    if (!isObj(field) || typeof field.key !== 'string') return
    const index = merged.findIndex((item) => item.key === field.key)
    if (index >= 0) merged[index] = field
    else merged.push(field)
  }
  for (const parent of asArray(type.extends)) for (const field of typeFields(schema, parent, next)) put(field)
  for (const set of asArray(type.fieldSets)) for (const field of asArray((schema.fieldSets || {})[set])) put(field)
  for (const field of asArray(type.fields)) put(field)
  return merged
}

function typeGroups(schema, typeId, seen = new Set()) {
  const type = (schema.types || {})[typeId]
  if (!type) return []
  if (seen.has(typeId)) return []
  const next = new Set(seen).add(typeId)
  const out = []
  for (const parent of asArray(type.extends)) for (const group of typeGroups(schema, parent, next)) out.push(group)
  for (const group of asArray(type.groups)) out.push(group)
  return out.filter((group, index) => group && group.key && out.findIndex((g) => g && g.key === group.key) === index)
}

export function fieldsOf(schema, typeId) {
  return typeFields(schema, typeId)
}

export function groupsOf(schema, typeId) {
  return typeGroups(schema, typeId)
}

export function collectionFields(schema, collectionId) {
  const collection = (schema.collections || {})[collectionId]
  if (!collection) return []
  return typeFields(schema, collection.type)
}

export function singletonFields(schema, singletonId) {
  const singleton = (schema.singletons || {})[singletonId]
  if (!singleton) return []
  const merged = []
  const put = (field) => {
    if (!isObj(field) || typeof field.key !== 'string') return
    const index = merged.findIndex((item) => item.key === field.key)
    if (index >= 0) merged[index] = field
    else merged.push(field)
  }
  for (const set of asArray(singleton.fieldSets)) for (const field of asArray((schema.fieldSets || {})[set])) put(field)
  for (const field of asArray(singleton.fields)) put(field)
  return merged
}

function validateOptionList(label, options, errors) {
  const items = optionItems(options)
  if (items.some((item) => !item || typeof item.value !== 'string' || !item.value.trim())) errors.push(label + ' 的选项必须是非空字符串或 { value, label }')
  const values = items.filter(Boolean).map((item) => item.value)
  if (new Set(values).size !== values.length) errors.push(label + ' 的选项有重复值')
}

function validateFields(label, fields, schema, errors) {
  if (!Array.isArray(fields)) { errors.push(label + ' 的 fields 必须是数组'); return }
  const keys = new Set()
  for (const [index, field] of fields.entries()) {
    const at = label + ' 的第 ' + (index + 1) + ' 个字段'
    if (!isObj(field)) { errors.push(at + '不是对象'); continue }
    if (typeof field.key !== 'string' || !KEY_RE.test(field.key)) errors.push(at + ' 的 key 必须是连续非空字符串')
    else if (field.key === 'id') errors.push(at + ' 不能用保留字段 id')
    else if (keys.has(field.key)) errors.push(at + ' 的 key 重复：' + field.key)
    else keys.add(field.key)
    if (!FIELD_TYPES.has(field.type)) errors.push((field.key || at) + ' 的 type 不合法：' + field.type)
    if (field.type === 'select' || field.type === 'multiselect' || field.type === 'tags') {
      const needsOptions = field.type === 'select' || field.type === 'multiselect'
      if (field.options === undefined && field.vocabulary === undefined) {
        if (needsOptions) errors.push((field.key || at) + ' 是 ' + field.type + '，必须给 options 或 vocabulary')
      } else if (field.vocabulary !== undefined && typeof field.vocabulary !== 'string') errors.push((field.key || at) + ' 的 vocabulary 必须是字符串')
      else if (typeof field.vocabulary === 'string' && !(schema.vocabularies || {})[field.vocabulary]) errors.push((field.key || at) + ' 的 vocabulary 不存在：' + field.vocabulary)
      else if (typeof field.options === 'string' && !(schema.vocabularies || {})[field.options]) errors.push((field.key || at) + ' 的 options 词表不存在：' + field.options)
      else if (Array.isArray(field.options)) validateOptionList((field.key || at), field.options, errors)
    }
    if (field.type === 'ref') {
      if (typeof field.to !== 'string' || !(schema.collections || {})[field.to]) errors.push((field.key || at) + ' 的 ref.to 必须指向已存在的 collection')
    }
    if (field.type === 'number') {
      for (const key of ['min', 'max', 'step']) if (field[key] !== undefined && typeof field[key] !== 'number') errors.push((field.key || at) + ' 的 ' + key + ' 必须是数字')
    }
    if (['text', 'longtext'].includes(field.type)) {
      for (const key of ['minLength', 'maxLength']) if (field[key] !== undefined && (!Number.isInteger(field[key]) || field[key] < 0)) errors.push((field.key || at) + ' 的 ' + key + ' 必须是非负整数')
    }
    if (field.type === 'list') {
      if (field.itemType !== undefined && !['text', 'number'].includes(field.itemType)) errors.push((field.key || at) + ' 的 itemType 只能是 text/number')
    }
    if (field.type === 'list' || field.type === 'tags') {
      for (const key of ['minItems', 'maxItems']) if (field[key] !== undefined && (!Number.isInteger(field[key]) || field[key] < 0)) errors.push((field.key || at) + ' 的 ' + key + ' 必须是非负整数')
    }
    if (field.pattern !== undefined) {
      if (typeof field.pattern !== 'string') errors.push((field.key || at) + ' 的 pattern 必须是字符串')
      else { try { new RegExp(field.pattern) } catch { errors.push((field.key || at) + ' 的 pattern 不是合法正则') } }
    }
    if (field.group !== undefined && typeof field.group !== 'string') errors.push((field.key || at) + ' 的 group 必须是字符串')
  }
}

export function validateSchema(schema) {
  const errors = []
  if (!isObj(schema)) return ['内容 schema 必须是对象']
  for (const key of Object.keys(schema)) if (!SCHEMA_KEYS.has(key)) errors.push('schema 有未知顶层键：' + key)
  if (schema.version !== VERSION) errors.push('schema.version 必须是 ' + VERSION)
  if (schema.types !== undefined && !isObj(schema.types)) errors.push('schema.types 必须是对象')
  if (schema.collections !== undefined && !isObj(schema.collections)) errors.push('schema.collections 必须是对象')
  if (schema.singletons !== undefined && !isObj(schema.singletons)) errors.push('schema.singletons 必须是对象')
  if (!isObj(schema.collections) && !isObj(schema.singletons)) errors.push('schema 至少要有 collections 或 singletons')
  if (isObj(schema.collections) && !Object.keys(schema.collections).length && (!isObj(schema.singletons) || !Object.keys(schema.singletons).length)) errors.push('schema 的 collections 和 singletons 不能同时为空')
  if (schema.fieldSets !== undefined && !isObj(schema.fieldSets)) errors.push('schema.fieldSets 必须是对象')
  if (schema.vocabularies !== undefined && !isObj(schema.vocabularies)) errors.push('schema.vocabularies 必须是对象')

  for (const [name, options] of Object.entries(schema.vocabularies || {})) {
    if (!KEY_RE.test(name)) errors.push('词表名不合法：' + name)
    validateOptionList('词表[' + name + ']', options, errors)
  }
  for (const [name, fields] of Object.entries(schema.fieldSets || {})) {
    if (!KEY_RE.test(name)) errors.push('字段组名不合法：' + name)
    validateFields('fieldSets[' + name + ']', fields, schema, errors)
  }
  for (const [typeId, type] of Object.entries(schema.types || {})) {
    if (!KEY_RE.test(typeId)) errors.push('类型名不合法：' + typeId)
    if (!isObj(type)) { errors.push('类型[' + typeId + '] 必须是对象'); continue }
    validateFields('类型[' + typeId + ']', type.fields, schema, errors)
    for (const parent of asArray(type.extends)) if (!(schema.types || {})[parent]) errors.push('类型[' + typeId + '] 继承不存在的类型：' + parent)
    for (const set of asArray(type.fieldSets)) if (!has(schema.fieldSets || {}, set)) errors.push('类型[' + typeId + '] 引用不存在的 fieldSet：' + set)
    for (const group of asArray(type.groups)) {
      if (!isObj(group) || typeof group.key !== 'string' || !group.key) errors.push('类型[' + typeId + '] 的 group 需要 key')
    }
  }
  // 继承成环单独探测
  for (const typeId of Object.keys(schema.types || {})) {
    try { typeFields(schema, typeId) } catch (error) { errors.push(error.message) }
  }

  for (const [id, collection] of Object.entries(schema.collections || {})) {
    if (!KEY_RE.test(id)) errors.push('collection 名不合法：' + id)
    if (!isObj(collection)) { errors.push('collection[' + id + '] 必须是对象'); continue }
    if (!(schema.types || {})[collection.type]) errors.push('collection[' + id + '] 的 type 不存在：' + collection.type)
    if (collection.min !== undefined && (!Number.isInteger(collection.min) || collection.min < 0)) errors.push('collection[' + id + '] 的 min 必须是非负整数')
    if (collection.max !== undefined && (!Number.isInteger(collection.max) || collection.max < 0)) errors.push('collection[' + id + '] 的 max 必须是非负整数')
    if (collection.min !== undefined && collection.max !== undefined && collection.min > collection.max) errors.push('collection[' + id + '] 的 min 大于 max')
    if (collection.idPrefix !== undefined && !/^[a-z][a-z0-9_-]*$/.test(String(collection.idPrefix))) errors.push('collection[' + id + '] 的 idPrefix 必须小写字母开头')
    for (const key of ['titleField', 'subtitleField', 'imageField']) {
      if (collection[key] !== undefined && !typeFields(schema, collection.type).some((field) => field.key === collection[key])) errors.push('collection[' + id + '] 的 ' + key + ' 不存在于类型字段里：' + collection[key])
    }
    if (collection.primary !== undefined) {
      if (!isObj(collection.primary) || !typeFields(schema, collection.type).some((field) => field.key === collection.primary.field)) errors.push('collection[' + id + '] 的 primary.field 不存在')
      else if (collection.primary.value === undefined) errors.push('collection[' + id + '] 的 primary.value 不能为空')
    }
    if (collection.defaults !== undefined && !isObj(collection.defaults)) errors.push('collection[' + id + '] 的 defaults 必须是对象')
    if (collection.presets !== undefined) {
      if (!isObj(collection.presets)) errors.push('collection[' + id + '] 的 presets 必须是对象')
      else for (const [preset, value] of Object.entries(collection.presets)) if (!isObj(value)) errors.push('preset[' + id + '/' + preset + '] 必须是对象')
    }
  }

  for (const [id, singleton] of Object.entries(schema.singletons || {})) {
    if (!KEY_RE.test(id)) errors.push('singleton 名不合法：' + id)
    if (!isObj(singleton)) { errors.push('singleton[' + id + '] 必须是对象'); continue }
    validateFields('singleton[' + id + ']', singleton.fields, schema, errors)
    for (const set of asArray(singleton.fieldSets)) if (!has(schema.fieldSets || {}, set)) errors.push('singleton[' + id + '] 引用不存在的 fieldSet：' + set)
    if (singleton.defaults !== undefined && !isObj(singleton.defaults)) errors.push('singleton[' + id + '] 的 defaults 必须是对象')
  }

  if (schema.views !== undefined) {
    if (!isObj(schema.views)) errors.push('schema.views 必须是对象')
    else for (const [name, rel] of Object.entries(schema.views)) {
      if (!KEY_RE.test(name)) errors.push('view 名不合法：' + name)
      if (typeof rel !== 'string' || !rel.trim()) errors.push('view[' + name + '] 的路径不能为空')
      else if (path.isAbsolute(rel) || rel.split(/[\\/]+/).includes('..')) errors.push('view[' + name + '] 必须使用项目内相对路径：' + rel)
      else if (!/\.(mjs|js|txt|html|css)$/i.test(rel)) errors.push('view[' + name + '] 只支持 .mjs/.js/.txt/.html/.css：' + rel)
    }
  }
  if (schema.inject !== undefined) {
    if (!Array.isArray(schema.inject)) errors.push('schema.inject 必须是数组')
    else for (const [index, item] of schema.inject.entries()) {
      if (!isObj(item)) { errors.push('inject 第 ' + (index + 1) + ' 项必须是对象'); continue }
      if (typeof item.rule !== 'string' || !item.rule.trim()) errors.push('inject 第 ' + (index + 1) + ' 项缺 rule')
      if (typeof item.view !== 'string' || !has(schema.views || {}, item.view)) errors.push('inject 第 ' + (index + 1) + ' 项的 view 不存在：' + item.view)
    }
  }
  return errors
}

function checkAssetValue(value, assets, label, errors) {
  const text = value.trim()
  if (text.startsWith('@')) {
    const name = text.slice(1).trim()
    if (!name) { errors.push(label + ' 的资产引用 @ 后必须是非空名字'); return true }
    if (assets && !assets.has(name)) errors.push(label + ' 引用不存在的资产：' + name)
    return true
  }
  if (text.includes('{{')) {
    let hit = false
    for (const match of text.matchAll(ASSET_TOKEN_RE)) {
      hit = true
      const name = String(match[1] || '').trim()
      if (!name) errors.push(label + ' 的 {{asset:}} 缺少资产名')
      else if (assets && !assets.has(name)) errors.push(label + ' 引用不存在的资产：' + name)
    }
    if (hit) return true
  }
  return false
}

function checkValue(schema, field, value, at, errors, refs, assets) {
  const label = at + '.' + field.key
  if (blank(value)) {
    if (field.required === true) { errors.push(label + ' 必填'); return }
    if (Array.isArray(value) && field.minItems !== undefined && value.length < field.minItems) errors.push(label + ' 至少 ' + field.minItems + ' 项')
    return
  }
  if (field.type === 'text' || field.type === 'longtext' || field.type === 'color') {
    if (typeof value !== 'string') { errors.push(label + ' 必须是字符串'); return }
    if (field.minLength !== undefined && value.length < field.minLength) errors.push(label + ' 至少 ' + field.minLength + ' 字符')
    if (field.maxLength !== undefined && value.length > field.maxLength) errors.push(label + ' 最多 ' + field.maxLength + ' 字符')
    if (field.pattern) { try { if (!new RegExp(field.pattern).test(value)) errors.push(label + ' 不匹配 pattern') } catch {} }
    return
  }
  if (field.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) { errors.push(label + ' 必须是有限数字'); return }
    if (field.min !== undefined && value < field.min) errors.push(label + ' 不能小于 ' + field.min)
    if (field.max !== undefined && value > field.max) errors.push(label + ' 不能大于 ' + field.max)
    return
  }
  if (field.type === 'boolean') {
    if (typeof value !== 'boolean') errors.push(label + ' 必须是布尔值')
    return
  }
  if (field.type === 'select') {
    if (typeof value !== 'string') { errors.push(label + ' 必须是字符串'); return }
    const values = fieldOptions(schema, field).map((item) => item.value)
    if (values.length && !values.includes(value)) errors.push(label + ' 不在选项里：' + value)
    return
  }
  if (field.type === 'multiselect') {
    if (!Array.isArray(value)) { errors.push(label + ' 必须是数组'); return }
    if (value.some((item) => typeof item !== 'string')) { errors.push(label + ' 的每一项必须是字符串'); return }
    if (new Set(value).size !== value.length) errors.push(label + ' 有重复项')
    const values = fieldOptions(schema, field).map((item) => item.value)
    for (const item of value) if (values.length && !values.includes(item)) errors.push(label + ' 的选项不存在：' + item)
    return
  }
  if (field.type === 'tags') {
    if (!Array.isArray(value)) { errors.push(label + ' 必须是数组'); return }
    if (value.some((item) => typeof item !== 'string')) { errors.push(label + ' 的每一项必须是字符串'); return }
    if (value.some((item) => !item.trim())) { errors.push(label + ' 的每一项必须是非空字符串'); return }
    if (new Set(value).size !== value.length) errors.push(label + ' 有重复项')
    if (field.minItems !== undefined && value.length < field.minItems) errors.push(label + ' 至少 ' + field.minItems + ' 项')
    if (field.maxItems !== undefined && value.length > field.maxItems) errors.push(label + ' 最多 ' + field.maxItems + ' 项')
    return
  }
  if (field.type === 'list') {
    if (!Array.isArray(value)) { errors.push(label + ' 必须是数组'); return }
    if (field.minItems !== undefined && value.length < field.minItems) errors.push(label + ' 至少 ' + field.minItems + ' 项')
    if (field.maxItems !== undefined && value.length > field.maxItems) errors.push(label + ' 最多 ' + field.maxItems + ' 项')
    const itemType = field.itemType || 'text'
    for (const item of value) {
      if (itemType === 'number' && (typeof item !== 'number' || !Number.isFinite(item))) errors.push(label + ' 的每一项必须是数字')
      if (itemType === 'text' && (typeof item !== 'string' || !item.trim())) errors.push(label + ' 的每一项必须是非空字符串')
    }
    if (new Set(value.map((item) => JSON.stringify(item))).size !== value.length) errors.push(label + ' 有重复项')
    return
  }
  if (field.type === 'ref') {
    const target = field.to
    const values = field.multiple === true ? (Array.isArray(value) ? value : []) : [value]
    if (field.multiple === true && !Array.isArray(value)) { errors.push(label + ' 必须是数组'); return }
    for (const item of values) {
      if (typeof item !== 'string' || !item.trim()) { errors.push(label + ' 的引用必须是非空字符串'); continue }
      refs.push({ at: label, target, id: item })
    }
    return
  }
  if (field.type === 'asset') {
    if (typeof value !== 'string') { errors.push(label + ' 必须是字符串'); return }
    if (checkAssetValue(value, assets, label, errors)) return
    if (!REMOTE_RE.test(value) && !DATA_RE.test(value)) errors.push(label + ' 必须是 http(s) 外链、data URL 或 @资产名：' + value)
    return
  }
  if (field.type === 'json') return
}

function validateObjectFields(schema, fields, value, at, errors, refs, assets) {
  if (!isObj(value)) { errors.push(at + ' 必须是对象'); return }
  const known = new Set(fields.map((field) => field.key))
  for (const key of Object.keys(value)) {
    if (key === 'id') continue
    if (!known.has(key)) errors.push(at + ' 有未知字段：' + key)
  }
  for (const field of fields) checkValue(schema, field, value[field.key], at, errors, refs, assets)
}

export function validateData(schema, data, options = {}) {
  const schemaProblems = validateSchema(schema)
  if (schemaProblems.length) return schemaProblems.map((message) => 'schema: ' + message)
  const errors = []
  const assets = options && options.assets instanceof Map ? options.assets : null
  if (!isObj(data)) return ['内容数据必须是对象']
  for (const key of Object.keys(data)) if (!['version', 'meta', 'collections', 'singletons'].includes(key)) errors.push('内容数据有未知顶层键：' + key)
  if (data.version !== undefined && data.version !== VERSION) errors.push('内容数据 version 必须是 ' + VERSION)
  if (data.collections !== undefined && !isObj(data.collections)) errors.push('内容数据 collections 必须是对象')
  if (data.singletons !== undefined && !isObj(data.singletons)) errors.push('内容数据 singletons 必须是对象')
  if (data.meta !== undefined && !isObj(data.meta)) errors.push('内容数据 meta 必须是对象')
  const collections = data.collections || {}
  const singletons = data.singletons || {}
  for (const id of Object.keys(collections)) if (!(schema.collections || {})[id]) errors.push('数据里有 schema 未定义的 collection：' + id)
  for (const id of Object.keys(singletons)) if (!(schema.singletons || {})[id]) errors.push('数据里有 schema 未定义的 singleton：' + id)

  const refs = []
  const idsByCollection = {}
  for (const [id, collection] of Object.entries(schema.collections || {})) {
    const rows = collections[id] === undefined ? [] : collections[id]
    if (!Array.isArray(rows)) { errors.push('collections.' + id + ' 必须是数组'); continue }
    if (collection.min !== undefined && rows.length < collection.min) errors.push('collections.' + id + ' 至少需要 ' + collection.min + ' 条，当前 ' + rows.length)
    if (collection.max !== undefined && rows.length > collection.max) errors.push('collections.' + id + ' 最多 ' + collection.max + ' 条，当前 ' + rows.length)
    const fields = typeFields(schema, collection.type)
    const fieldMap = new Map(fields.map((field) => [field.key, field]))
    const ids = new Set()
    for (const [index, record] of rows.entries()) {
      const at = 'collections.' + id + '[' + index + ']'
      if (!isObj(record)) { errors.push(at + ' 必须是对象'); continue }
      if (typeof record.id !== 'string' || !ID_RE.test(record.id)) errors.push(at + '.id 不合法：' + record.id)
      else if (ids.has(record.id)) errors.push(at + '.id 重复：' + record.id)
      else ids.add(record.id)
      validateObjectFields(schema, fields, record, at, errors, refs, assets)
      for (const [key, field] of fieldMap) {
        if (!field.unique) continue
        const value = record[key]
        if (blank(value)) continue
        const prior = rows.slice(0, index).find((row) => JSON.stringify(row[key]) === JSON.stringify(value))
        if (prior) errors.push(at + '.' + key + ' 必须唯一，和 ' + prior.id + ' 重复')
      }
    }
    idsByCollection[id] = ids
    if (collection.primary && rows.length) {
      const hits = rows.filter((record) => isObj(record) && record[collection.primary.field] === collection.primary.value)
      if (hits.length !== 1) errors.push('collection[' + id + '] 需要恰好 1 条 primary（' + collection.primary.field + ' = ' + collection.primary.value + '），当前 ' + hits.length)
    }
  }

  for (const { at, target, id } of refs) {
    if (!(schema.collections || {})[target]) { errors.push(at + ' 的 ref.to 不存在：' + target); continue }
    if (!idsByCollection[target] || !idsByCollection[target].has(id)) errors.push(at + ' 指向不存在的记录：' + target + '/' + id)
  }

  for (const [id, singleton] of Object.entries(schema.singletons || {})) {
    const value = singletons[id]
    if (value === undefined) {
      if (singleton.required === true) errors.push('singletons.' + id + ' 必填')
      continue
    }
    validateObjectFields(schema, singletonFields(schema, id), value, 'singletons.' + id, errors, refs, assets)
  }
  // refs inside singletons need a second pass too
  for (const { at, target, id } of refs) {
    if (!idsByCollection[target] || !idsByCollection[target].has(id)) {
      if (!errors.some((message) => message.startsWith(at))) errors.push(at + ' 指向不存在的记录：' + target + '/' + id)
    }
  }
  return errors
}

export function summaryOf(schema, data) {
  const collections = (schema.collections || {})
  const rows = (data && data.collections) || {}
  const singletons = (schema.singletons || {})
  const singles = (data && data.singletons) || {}
  const collectionRows = Object.entries(collections).map(([id, collection]) => ({
    id, label: collection.label || id, type: collection.type,
    count: Array.isArray(rows[id]) ? rows[id].length : 0
  }))
  const singletonRows = Object.entries(singletons).map(([id, singleton]) => ({
    id, label: singleton.label || id, required: singleton.required === true, present: singles[id] !== undefined
  }))
  return {
    mode: 'schema', version: schema.version || VERSION,
    types: Object.keys(schema.types || {}).length,
    collections: collectionRows,
    singletons: singletonRows,
    records: collectionRows.reduce((total, item) => total + item.count, 0),
    views: Object.keys(schema.views || {}).length,
    inject: Array.isArray(schema.inject) ? schema.inject.length : 0,
    label: schema.label || ''
  }
}

function defaultValues(schema, fields) {
  const out = {}
  for (const field of fields) if (field.default !== undefined) out[field.key] = clone(field.default)
  return out
}

export function newRecordTemplate(schema, collectionId, id) {
  const collection = (schema.collections || {})[collectionId]
  if (!collection) throw new Error('找不到 collection：' + collectionId)
  const fields = typeFields(schema, collection.type)
  return { id: id || '', ...defaultValues(schema, fields), ...(collection.defaults ? clone(collection.defaults) : {}) }
}

export function newSingletonTemplate(schema, singletonId) {
  const singleton = (schema.singletons || {})[singletonId]
  if (!singleton) throw new Error('找不到 singleton：' + singletonId)
  return { ...defaultValues(schema, singletonFields(schema, singletonId)), ...(singleton.defaults ? clone(singleton.defaults) : {}) }
}

export function normalizeRecord(schema, collectionId, record) {
  const collection = (schema.collections || {})[collectionId]
  if (!collection) throw new Error('找不到 collection：' + collectionId)
  const fields = typeFields(schema, collection.type)
  const out = { ...defaultValues(schema, fields), ...(collection.defaults || {}), ...(isObj(record) ? record : {}) }
  if (!out.id && record && record.id) out.id = record.id
  return out
}

export function normalizeSingleton(schema, singletonId, value) {
  return { ...newSingletonTemplate(schema, singletonId), ...(isObj(value) ? value : {}) }
}

export function viewPath(src, rel) {
  try {
    return resolveInside(src, rel, { mustExist: false })
  } catch (error) {
    if (/越界|越出/.test(String(error && error.message))) throw new Error('view 路径越界：' + rel)
    throw error
  }
}

function fileVersionTag(file) {
  const st = fs.statSync(file)
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12)
  return st.mtimeMs + '-' + hash
}

function createViewImporter(src, baseDir) {
  let realSrc = path.resolve(src)
  try { realSrc = realpathNative(realSrc) } catch {}
  let realBaseDir = path.resolve(baseDir)
  try { realBaseDir = realpathNative(realBaseDir) } catch {}
  return async function importHelper(rel) {
    const raw = typeof rel === 'string' ? rel.trim() : ''
    if (!raw) throw new Error('helpers.import() 需要相对路径')
    if (path.isAbsolute(raw)) throw new Error('helpers.import() 必须使用项目 src 内的相对路径：' + rel)
    const relFromSrc = /^\.\.?[\\/]/.test(raw)
      ? path.relative(realSrc, path.resolve(realBaseDir, raw))
      : raw
    let checkedPath
    try {
      checkedPath = resolveInside(src, relFromSrc, { mustExist: false })
    } catch (error) {
      const msg = String(error && error.message || error)
      if (/越界|越出/.test(msg)) throw new Error('helpers.import() 路径越界：' + rel)
      throw error
    }
    if (!/\.(mjs|js)$/i.test(checkedPath)) {
      throw new Error('helpers.import() 只支持 .mjs/.js 模块：' + rel)
    }
    let resolved
    try {
      resolved = resolveInside(src, relFromSrc, { mustExist: true })
    } catch (error) {
      const msg = String(error && error.message || error)
      if (/越界|越出/.test(msg)) throw new Error('helpers.import() 路径越界：' + rel)
      if (/文件不存在/.test(msg)) throw new Error('helpers.import() 模块不存在：' + rel)
      throw error
    }
    if (!fs.statSync(resolved).isFile()) {
      throw new Error('helpers.import() 目标不是文件：' + rel)
    }
    return import(pathToFileURL(resolved).href + '?v=' + fileVersionTag(resolved))
  }
}

function textView(text, schema, data) {
  return String(text)
    .replace(/\{\{\s*json\s*\}\}/g, () => JSON.stringify({ schema, data }, null, 2))
    .replace(/\{\{\s*schema\s*\}\}/g, () => JSON.stringify(schema, null, 2))
    .replace(/\{\{\s*data\s*\}\}/g, () => JSON.stringify(data, null, 2))
    .replace(/\{\{\s*collection:([^\s}]+)\s*\}\}/g, (_m, id) => JSON.stringify((data.collections || {})[id] || [], null, 2))
    .replace(/\{\{\s*singleton:([^\s}]+)\s*\}\}/g, (_m, id) => JSON.stringify((data.singletons || {})[id] ?? null, null, 2))
    .replace(/\{\{\s*field:([^\s:}]+):([^\s:}]+):([^\s}]+)\s*\}\}/g, (_m, collection, id, key) => {
      const record = ((data.collections || {})[collection] || []).find((item) => item.id === id)
      return record ? String(record[key] ?? '') : ''
    })
}

export async function renderViews(src, schema, data, options = {}) {
  const out = {}
  const assets = options.assets instanceof Map ? options.assets : new Map()
  const assetInfo = (name) => {
    const key = String(name === undefined || name === null ? '' : name).trim()
    if (!key) throw new Error('asset() 需要资产名')
    const item = assets.get(key)
    if (!item) throw new Error('asset() 引用不存在的资产：' + key)
    const srcValue = String(item.src || '').trim()
    if (!srcValue) throw new Error('asset() 引用的资产没有地址：' + key)
    return { name: key, src: srcValue, type: item.type, note: item.note, tags: Array.isArray(item.tags) ? item.tags.slice() : [] }
  }
  const groupMap = new Map()
  for (const group of Array.isArray(options.assetGroups) ? options.assetGroups : []) {
    if (group && typeof group.key === 'string' && !groupMap.has(group.key)) groupMap.set(group.key, group)
  }
  const assetGroupInfo = (name, opts = {}) => {
    const key = String(name === undefined || name === null ? '' : name).trim()
    if (!key) throw new Error('assetGroup() 需要资产组 key')
    const optional = Boolean(opts && opts.optional === true)
    const group = groupMap.get(key)
    if (!group) {
      if (optional) return { key, label: key, items: [], default: null }
      throw new Error('assetGroup() 找不到资产组：' + key)
    }
    const items = group.items.map(assetInfo)
    const defaultName = group.default || group.items[0]
    const fallback = items.find((item) => item.name === defaultName) || items[0] || null
    return { key: group.key, label: group.label, items, default: fallback }
  }
  const helpers = {
    asset: assetInfo,
    assetUrl: (name) => assetInfo(name).src,
    assetGroup: assetGroupInfo,
    assetGroupOptional: (name) => assetGroupInfo(name, { optional: true }),
    json: (value, indent = 2) => JSON.stringify(value, null, indent),
    esc: (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    js: (value) => JSON.stringify(String(value ?? '')).slice(1, -1),
    quote: (value) => JSON.stringify(String(value ?? '')),
    byId: (collection, id) => ((data.collections || {})[collection] || []).find((item) => item.id === id) || null,
    collection: (name) => (data.collections || {})[name] || [],
    singleton: (name) => (data.singletons || {})[name] || null,
    wrapScript: (value) => /^\s*<script\b/i.test(String(value || '')) ? String(value) : '<script>\n' + String(value || '').replace(/\s+$/, '') + '\n</script>'
  }
  for (const [name, rel] of Object.entries(schema.views || {})) {
    const file = viewPath(src, rel)
    if (!fs.existsSync(file)) throw new Error('视图文件不存在：' + rel)
    const ext = path.extname(file).toLowerCase()
    if (ext === '.mjs' || ext === '.js') {
      const url = pathToFileURL(file).href + '?v=' + fileVersionTag(file)
      const mod = await import(url)
      const fn = mod.default || mod.render
      if (typeof fn !== 'function') throw new Error('视图模块必须默认导出函数或导出 render：' + rel)
      const viewHelpers = { ...helpers, import: createViewImporter(src, path.dirname(file)) }
      const value = await fn({ schema, data, helpers: viewHelpers, src, assets })
      if (typeof value !== 'string') throw new Error('视图函数应返回字符串：' + rel)
      out[name] = value
    } else {
      out[name] = textView(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), schema, data)
    }
  }
  return out
}

export function injectViews(schema, cfg, rendered) {
  for (const item of schema.inject || []) {
    const rule = (cfg.sceneRules || []).find((row) => row.scriptName === item.rule)
    if (!rule) throw new Error('内容视图注入失败：场景规则不存在 ' + item.rule)
    if (!has(rendered, item.view)) throw new Error('内容视图注入失败：没有渲染出 ' + item.view)
    rule.replaceString = rendered[item.view]
  }
  return cfg
}

export function contentStats(schema, data) {
  const summary = summaryOf(schema, data)
  return { mode: 'schema', types: summary.types, collections: summary.collections.length, records: summary.records, singletons: summary.singletons.length, views: summary.views, inject: summary.inject }
}
