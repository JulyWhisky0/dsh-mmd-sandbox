import { validateSchema, validateData } from './content-schema.mjs'

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const clone = (v) => JSON.parse(JSON.stringify(v))
const remote = (v) => /^https?:\/\/[^\s]+$/i.test(String(v || '')) || /^data:(?:image|audio|video)\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(String(v || ''))
const fieldKey = (name) => String(name || '').trim()
const safeKey = (name) => fieldKey(name).replace(/\s+/g, '_')

function uniqueId(prefix, used) {
  let index = 1
  while (used.has(prefix + index)) index += 1
  used.add(prefix + index)
  return prefix + index
}

function textField(key, label, options = {}) {
  return { key, label, type: 'text', ...options }
}
function longField(key, label, options = {}) {
  return { key, label, type: 'longtext', ...options }
}
function entryType() {
  return { label: '词条', fields: [textField('name', '名称', { required: true }), longField('summary', '简介')] }
}

export function migrateLegacyContent(legacy) {
  const warnings = []
  const source = isObj(legacy) ? legacy : {}
  const roles = Array.isArray(source.角色) ? source.角色 : []
  const fields = Array.isArray(source.字段) ? source.字段 : []
  const options = isObj(source.选项) ? source.选项 : {}
  const groups = Array.isArray(source.分组) ? source.分组 : []
  const misc = isObj(source.杂项) ? source.杂项 : {}

  const typeFields = [
    textField('name', '名字', { required: true }),
    { key: 'class', label: '定位', type: 'select', options: ['主角', '预设'], required: true },
    textField('note', '说明'),
    textField('title', '称号'),
    textField('world', '世界'),
    textField('height', '身高'),
    textField('cup', '罩杯'),
    textField('age', '年龄'),
    longField('background', '背景故事'),
    textField('dream', '梦域'),
    textField('source', '出自作品'),
    { key: 'portrait', label: '立绘', type: 'asset' },
    { key: 'counters', label: '计数初始', type: 'json' }
  ]
  const standardKeys = new Set(typeFields.map((field) => field.key))
  const standardLegacyKeys = new Set(['界', '世界', '身高', '年龄', '出自作品', '立绘', '计数初始', '罩杯', '称号', '背景故事', '梦域'])
  const legacyLabels = new Map()
  const fieldGroups = new Map()
  const groupNames = new Set(['基础', ...groups.map((group) => String(group && group.名 || '').trim()).filter(Boolean)])
  for (const group of groups) {
    const name = String(group && group.名 || '').trim()
    if (name) fieldGroups.set(name, name)
  }
  for (const field of fields) {
    const name = fieldKey(field && field.名)
    if (!name || standardKeys.has(name)) {
      if (name) warnings.push('旧字段「' + name + '」和标准字段重名，已跳过')
      continue
    }
    const key = safeKey(name)
    if (!key || standardKeys.has(key)) { warnings.push('旧字段「' + name + '」的 key 不合法，已跳过'); continue }
    const opts = Array.isArray(options[name]) ? options[name].map((value) => String(value)) : []
    const group = String(field && field.组 || '').trim()
    const item = {
      key, label: name,
      type: Number(field && field.上限) === 1 ? 'select' : 'multiselect',
      ...(opts.length ? { options: opts } : {}),
      ...(group ? { group } : {})
    }
    if (item.type === 'select' && !opts.length) {
      item.type = 'text'
      warnings.push('旧字段「' + name + '」没有选项，已转成文本字段')
    }
    typeFields.push(item)
    legacyLabels.set(key, name)
    if (group) groupNames.add(group)
  }

  // 旧角色里有些数据键不在字段表里；不丢数据，按值的形状补成通用字段。
  const extraKeys = new Map()
  for (const role of roles) {
    const data = isObj(role && role.数据) ? role.数据 : {}
    for (const [key, value] of Object.entries(data)) {
      if (standardKeys.has(key) || standardLegacyKeys.has(key) || legacyLabels.has(safeKey(key))) continue
      if (extraKeys.has(key)) continue
      let type = 'text'
      if (Array.isArray(value)) type = 'multiselect'
      else if (typeof value === 'number') type = 'number'
      else if (typeof value === 'boolean') type = 'boolean'
      else if (isObj(value)) type = 'json'
      extraKeys.set(key, type)
    }
  }
  for (const [key, type] of extraKeys) {
    if (standardKeys.has(safeKey(key))) { warnings.push('旧数据键「' + key + '」和标准字段撞名，已跳过'); continue }
    typeFields.push({ key: safeKey(key), label: key, type, ...(type === 'json' ? {} : {}) })
    warnings.push('旧角色数据里有未登记字段「' + key + '」，已按 ' + type + ' 补进 schema')
  }

  // legacy 的胶囊字段允许自由输入，选项表只是常用词。迁移时把实际用到的值补进
  // 选项，避免新 schema 的 select/multiselect 把旧自由词判成非法。
  for (const field of typeFields) {
    if (field.type !== 'select' && field.type !== 'multiselect') continue
    const seen = new Set((field.options || []).map(String))
    for (const role of roles) {
      const data = isObj(role && role.数据) ? role.数据 : {}
      const oldName = legacyLabels.get(field.key) || field.key
      const value = data[oldName] !== undefined ? data[oldName] : data[field.key]
      if (value === undefined || value === null) continue
      const values = Array.isArray(value) ? (field.type === 'select' ? value.slice(0, 1) : value) : [value]
      for (const item of values) if (item !== '' && item !== null && item !== undefined) seen.add(String(item))
    }
    field.options = [...seen]
  }
  if (Array.isArray(source.墙行) && source.墙行.length) warnings.push('旧墙行是显示层，未迁移；新卡用视图或字段分组重新设计')
  const typeGroups = [...groupNames].map((name, index) => ({ key: name, label: name, order: index + 1 }))
  const roleCollection = {
    label: '角色', type: 'role', idPrefix: 'char', titleField: 'name', order: 1,
    ...(roles.length ? {} : { min: 0 })
  }
  const primaryRoles = roles.filter((role) => role && role.类 === '主角')
  if (primaryRoles.length === 1) roleCollection.primary = { field: 'class', value: '主角' }
  else warnings.push('旧内容里有 ' + primaryRoles.length + ' 个主角，未生成 primary 约束')

  const schema = {
    version: 1,
    label: '从 legacy 内容库迁移',
    types: { role: { label: '角色', fields: typeFields, groups: typeGroups }, entry: entryType() },
    collections: {
      roles: roleCollection,
      worlds: { label: '世界', type: 'entry', idPrefix: 'world', titleField: 'name', order: 2 },
      dreams: { label: '梦域', type: 'entry', idPrefix: 'dream', titleField: 'name', order: 3 },
      dreamScenes: { label: '造梦场景', type: 'entry', idPrefix: 'scene', titleField: 'name', order: 4 },
      playstyles: { label: '造梦玩法', type: 'entry', idPrefix: 'play', titleField: 'name', order: 5 },
      gameRules: { label: '造梦规则', type: 'entry', idPrefix: 'rule', titleField: 'name', order: 6 }
    },
    singletons: {
      tags: { label: '标签', fields: [{ key: 'items', label: '标签表', type: 'json' }] },
      body: {
        label: '身材', fields: [
          { key: 'minHeight', label: '最小身高', type: 'number' },
          { key: 'defaultHeight', label: '默认身高', type: 'number' },
          { key: 'maxHeight', label: '最大身高', type: 'number' },
          { key: 'cups', label: '罩杯档位', type: 'list' }
        ]
      },
      labels: { label: '卷标', fields: [{ key: 'items', label: '卷标表', type: 'json' }] },
      orb: { label: '悬浮球', fields: [{ key: 'items', label: '悬浮球配置', type: 'json' }] },
      guide: {
        label: '说明', fields: [
          { key: 'intro', label: '引子', type: 'longtext' },
          { key: 'chapters', label: '章节', type: 'json' },
          { key: 'qa', label: '问答', type: 'json' },
          { key: 'logs', label: '日志', type: 'json' }
        ]
      }
    },
    views: {},
    inject: []
  }

  const used = new Set()
  const roleRows = roles.map((role) => {
    const data = isObj(role && role.数据) ? role.数据 : {}
    const row = {
      id: String(role && role.id || uniqueId('char', used)).replace(/[^a-z0-9_-]/gi, '').toLowerCase(),
      name: String(role && role.名 || role && role.id || '未命名'),
      class: role && role.类 === '主角' ? '主角' : '预设',
      note: role && role.说明 || '',
      title: String(data.称号 ?? ''),
      world: String(data.世界 ?? data.界 ?? ''),
      height: String(data.身高 ?? ''),
      cup: String(data.罩杯 ?? ''),
      age: String(data.年龄 ?? ''),
      background: String(data.背景故事 ?? ''),
      dream: String(data.梦域 ?? ''),
      source: String(data.出自作品 ?? ''),
      portrait: String(data.立绘 ?? ''),
      counters: isObj(data.计数初始) ? clone(data.计数初始) : {}
    }
    if (data.世界 !== undefined && data.界 !== undefined && String(data.世界) !== String(data.界)) {
      warnings.push('角色「' + (role && role.名 || row.id) + '」的 界=' + data.界 + ' 与 世界=' + data.世界 + ' 不一致，迁移取 世界')
    }
    for (const field of typeFields) {
      if (field.key === 'name' || field.key === 'class' || field.key === 'note' || field.key === 'title' || field.key === 'world' || field.key === 'height' || field.key === 'cup' || field.key === 'age' || field.key === 'background' || field.key === 'dream' || field.key === 'source' || field.key === 'portrait' || field.key === 'counters') continue
      const oldName = legacyLabels.get(field.key) || field.key
      let value = data[oldName] !== undefined ? data[oldName] : data[field.key]
      if (value === undefined) continue
      if (field.type === 'select') {
        if (Array.isArray(value)) {
          if (value.length > 1) warnings.push('角色「' + row.name + '」的字段「' + field.label + '」是多选，迁移到单选只保留 ' + value[0])
          value = value[0] ?? ''
        }
        row[field.key] = String(value ?? '')
      } else if (field.type === 'multiselect') {
        row[field.key] = Array.isArray(value) ? value.map((item) => String(item)) : (value === '' ? [] : [String(value)])
      } else {
        row[field.key] = value
      }
    }
    return row
  })
  // 修正旧 id 非法的角色：保留名字，生成新 id，并记录警告。
  const seenIds = new Set()
  for (const row of roleRows) {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(row.id) || seenIds.has(row.id)) {
      const old = row.id
      row.id = uniqueId('char', used)
      warnings.push('角色 id「' + old + '」不合法或重复，已改为 ' + row.id)
    }
    seenIds.add(row.id)
  }

  const entryRows = (label, values, prefix) => {
    if (!Array.isArray(values)) return []
    return values.map((item) => ({
      id: uniqueId(prefix, used),
      name: String(item && item.名 || '未命名'),
      summary: String(item && item.介 || '')
    }))
  }
  const dream = isObj(misc.造梦) ? misc.造梦 : {}
  const body = isObj(misc.身材) ? misc.身材 : {}
  const guide = isObj(misc.说明) ? misc.说明 : {}
  const data = {
    version: 1,
    collections: {
      roles: roleRows,
      worlds: entryRows('世界', misc.世界, 'world'),
      dreams: entryRows('梦域', misc.梦域, 'dream'),
      dreamScenes: entryRows('造梦场景', dream.场景, 'scene'),
      playstyles: entryRows('造梦玩法', dream.玩法, 'play'),
      gameRules: entryRows('造梦规则', dream.规则, 'rule')
    },
    singletons: {
      tags: { items: clone(misc.标签 || {}) },
      body: {
        minHeight: body.身高 && body.身高.最小,
        defaultHeight: body.身高 && body.身高.默认,
        maxHeight: body.身高 && body.身高.最大,
        cups: Array.isArray(body.罩杯) ? body.罩杯.map(String) : []
      },
      labels: { items: clone(misc.卷标 || {}) },
      orb: { items: clone(misc.悬浮球 || {}) },
      guide: {
        intro: String(guide.引 || ''),
        chapters: clone(guide.章 || []),
        qa: clone(guide.问答 || []),
        logs: clone(guide.日志 || [])
      }
    }
  }
  // asset 字段如果旧立绘不是外链，降级为文本，避免迁移后直接校验失败。
  if (roleRows.some((row) => row.portrait && !remote(row.portrait))) {
    const portrait = typeFields.find((field) => field.key === 'portrait')
    if (portrait) portrait.type = 'text'
    warnings.push('旧立绘里存在本地路径或非法地址，portrait 已降级为文本字段')
  }
  if (roleRows.some((row) => !/^[0-9]+$/.test(String(row.height))) && roleRows.some((row) => row.height)) {
    warnings.push('旧身高不是纯数字，仍按文本保存')
  }
  const schemaErrors = validateSchema(schema)
  const dataErrors = schemaErrors.length ? [] : validateData(schema, data)
  return { schema, data, warnings, schemaErrors, dataErrors }
}
