import fs from 'node:fs'
import path from 'node:path'

function readText(p) {
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
}

function readJson(p) {
  return JSON.parse(readText(p))
}

function collectFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) collectFiles(file, out)
    else out.push(file)
  }
  return out
}

export const PLATFORM_SCAN_DEPTH = 4
export const PLATFORM_RUNTIME_CHAR_LIMIT = 20000

function parseKeyList(raw) {
  if (Array.isArray(raw)) return raw.map((x) => String(x || '').trim()).filter(Boolean)
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed.map((x) => String(x || '').trim()).filter(Boolean) : []
  } catch {
    return []
  }
}

function isFixedConstantEntry(entry) {
  if (!entry || entry.disable === true || entry.constant !== true) return false
  const probRaw = entry.probability === undefined || entry.probability === null ? '100.00' : entry.probability
  const probNum = Number(probRaw)
  return Number.isFinite(probNum) && probNum >= 100
}

function matchesKeyword(haystack, hayLower, key) {
  if (!key) return false
  return /^[\x00-\x7F]+$/.test(key) ? hayLower.includes(key.toLowerCase()) : haystack.includes(key)
}

export function worldbookEntries(data) {
  const raw = data?.entries
  if (!raw || typeof raw !== 'object') throw new Error('worldbook.json 的 entries 必须是对象或数组，空世界书请写 {"entries":{}}')
  const entries = Object.entries(raw)
  for (const [key, entry] of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('worldbook.json 的 entries[' + key + '] 必须是对象')
    }
  }
  return entries
}

function worldbookInfo(loadProject, root, slug) {
  const project = loadProject(root, slug)
  const file = path.join(project.dir, 'src', 'worldbook.json')
  const data = readJson(file)
  const entries = worldbookEntries(data)
    .map(([key, entry]) => ({ key: Number(entry && entry.uid !== undefined ? entry.uid : key), entry }))
    .sort((a, b) => (Number.isFinite(a.key) ? a.key : 0) - (Number.isFinite(b.key) ? b.key : 0))
  return { project, file, data, entries }
}

function saveWorldbook(writeProjectFile, project, entries) {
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

const WORLDBOOK_KEY_ALIASES = ['keys', 'secondary_keys', 'secondaryKeys', 'keySecondary']

function normalizeWorldbookInput(raw) {
  const out = { ...raw }
  if (out.key === undefined && out.keys !== undefined) out.key = out.keys
  if (out.keysecondary === undefined) {
    if (out.secondary_keys !== undefined) out.keysecondary = out.secondary_keys
    else if (out.secondaryKeys !== undefined) out.keysecondary = out.secondaryKeys
    else if (out.keySecondary !== undefined) out.keysecondary = out.keySecondary
  }
  for (const alias of WORLDBOOK_KEY_ALIASES) delete out[alias]
  return out
}

export function createWorldbookApi({ loadProject, writeProjectFile, contentDataPath, contentSchemaPath }) {
  function worldbookOverview(root, slug) {
    const { project, file, entries } = worldbookInfo(loadProject, root, slug)
    let constantChars = 0
    let enabledCount = 0
    const rows = entries.map(({ entry }) => {
      const chars = String(entry.content || '').length
      const disable = entry.disable === true
      const constant = entry.constant === true
      const probRaw = entry.probability === undefined || entry.probability === null ? '100.00' : entry.probability
      const probNum = Number(probRaw)
      const countsTowardFixedTransmission = !disable && constant && Number.isFinite(probNum) && probNum >= 100
      if (!disable) enabledCount += 1
      if (countsTowardFixedTransmission) constantChars += chars
      return {
        uid: entry.uid,
        comment: entry.comment,
        disable,
        constant,
        probability: probRaw,
        position: entry.position,
        depth: entry.depth,
        order: entry.order,
        key: entry.key,
        keysecondary: entry.keysecondary,
        chars,
        countsTowardFixedTransmission
      }
    })
    return {
      ok: true, slug, file: path.relative(project.dir, file).replace(/\\/g, '/'),
      total: entries.length,
      enabledCount,
      constantChars,
      entries: rows
    }
  }

  function worldbookRead(root, slug, opts = {}) {
    const { entries } = worldbookInfo(loadProject, root, slug)
    const hit = findWorldbookEntry(entries, opts)
    if (!hit) throw new Error('找不到世界书条目：' + (opts.comment || opts.uid))
    return { ok: true, entry: hit.entry }
  }

  function worldbookPut(root, slug, opts = {}) {
    const { project, entries } = worldbookInfo(loadProject, root, slug)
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
      disable: false, constant: false, position: 4, role: 0, depth: 4,
      order: 0, probability: '100.00', key: '[]', keysecondary: '[]', content: ''
    }
    const normalized = normalizeWorldbookInput(entry)
    hit.entry = { ...defaults, ...hit.entry, ...normalized, comment }
    for (const alias of WORLDBOOK_KEY_ALIASES) delete hit.entry[alias]
    if (hit.entry.key !== undefined) hit.entry.key = worldbookKeyText(hit.entry.key)
    if (hit.entry.keysecondary !== undefined) hit.entry.keysecondary = worldbookKeyText(hit.entry.keysecondary)
    const saved = saveWorldbook(writeProjectFile, project, entries)
    return { ok: true, entry: hit.entry, ...saved }
  }

  function worldbookPutMany(root, slug, rawEntries) {
    if (!Array.isArray(rawEntries) || !rawEntries.length) throw new Error('entries 必须是非空数组')
    const { project, entries } = worldbookInfo(loadProject, root, slug)
    const defaults = {
      disable: false, constant: false, position: 4, role: 0, depth: 4,
      order: 0, probability: '100.00', key: '[]', keysecondary: '[]', content: ''
    }
    let created = 0
    let updated = 0
    const items = []
    for (const [idx, raw] of rawEntries.entries()) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('entries[' + idx + '] 必须是对象')
      const comment = String(raw.comment || '').trim()
      if (!comment) throw new Error('entries[' + idx + '] 缺少 comment')
      let hit = findWorldbookEntry(entries, { comment, uid: raw.uid })
      let op = 'updated'
      if (!hit) {
        const next = entries.reduce((max, item) => Math.max(max, Number(item.entry.uid) || 0), -1) + 1
        hit = { key: next, entry: { uid: next } }
        entries.push(hit)
        created += 1
        op = 'created'
      } else {
        updated += 1
      }
      const normalized = normalizeWorldbookInput(raw)
      hit.entry = { ...defaults, ...hit.entry, ...normalized, comment }
      for (const alias of WORLDBOOK_KEY_ALIASES) delete hit.entry[alias]
      if (hit.entry.key !== undefined) hit.entry.key = worldbookKeyText(hit.entry.key)
      if (hit.entry.keysecondary !== undefined) hit.entry.keysecondary = worldbookKeyText(hit.entry.keysecondary)
      items.push({
        uid: hit.entry.uid,
        comment: hit.entry.comment,
        operation: op,
        constant: hit.entry.constant === true,
        disable: hit.entry.disable === true,
        chars: String(hit.entry.content || '').length
      })
    }
    const saved = saveWorldbook(writeProjectFile, project, entries)
    let enabledCount = 0
    let constantCount = 0
    let constantChars = 0
    for (const { entry } of entries) {
      const disabled = entry.disable === true
      if (!disabled) enabledCount += 1
      if (entry.constant === true) constantCount += 1
      const prob = Number.parseFloat(String(entry.probability === undefined ? '100' : entry.probability))
      if (!disabled && entry.constant === true && (Number.isNaN(prob) || prob >= 100)) {
        constantChars += String(entry.content || '').length
      }
    }
    return { ok: true, slug, created, updated, total: entries.length, enabledCount, constantCount, constantChars, items, ...saved }
  }

  function worldbookDelete(root, slug, opts = {}) {
    const { project, entries } = worldbookInfo(loadProject, root, slug)
    const hit = findWorldbookEntry(entries, opts)
    if (!hit) throw new Error('找不到世界书条目：' + (opts.comment || opts.uid))
    const next = entries.filter((item) => item !== hit)
    return { ok: true, deleted: hit.entry.comment, ...saveWorldbook(writeProjectFile, project, next) }
  }

  function worldbookSetKeys(root, slug, opts = {}) {
    const { project, entries } = worldbookInfo(loadProject, root, slug)
    const hit = findWorldbookEntry(entries, opts)
    if (!hit) throw new Error('找不到世界书条目：' + (opts.comment || opts.uid))
    if (opts.keys === undefined && opts.keysecondary === undefined) throw new Error('keys 至少给 keys 或 keysecondary')
    if (opts.keys !== undefined) hit.entry.key = worldbookKeyText(opts.keys)
    if (opts.keysecondary !== undefined) hit.entry.keysecondary = worldbookKeyText(opts.keysecondary)
    const saved = saveWorldbook(writeProjectFile, project, entries)
    return { ok: true, uid: hit.entry.uid, comment: hit.entry.comment, key: hit.entry.key, keysecondary: hit.entry.keysecondary, ...saved }
  }

  function worldbookLint(root, slug) {
    const { project, entries } = worldbookInfo(loadProject, root, slug)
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
      if (entry.disable !== true && entry.scanDepth !== undefined && entry.scanDepth !== null && entry.scanDepth !== '') {
        const sd = Number(entry.scanDepth)
        if (Number.isFinite(sd) && sd !== PLATFORM_SCAN_DEPTH) {
          warnings.push('条目[' + (entry.comment || entry.uid) + '] 设置了 scanDepth=' + sd + '，但 MMD 平台扫描范围固定为 ' + PLATFORM_SCAN_DEPTH + '（不可更改）')
        }
      }
    }
    return { ok: true, total: entries.length, warnings }
  }

  function worldbookIndex(root, slug) {
    const { project, entries } = worldbookInfo(loadProject, root, slug)
    const src = path.join(project.dir, 'src')
    const persona = fs.existsSync(path.join(src, 'persona.txt')) ? readText(path.join(src, 'persona.txt')) : ''
    const personaChars = persona.length
    let enabledCount = 0
    let constantChars = 0
    const constantEntries = []
    const greenEntries = []
    for (const { entry } of entries) {
      if (entry.disable === true) continue
      enabledCount += 1
      const comment = String(entry.comment || '').trim()
      const chars = String(entry.content || '').length
      if (isFixedConstantEntry(entry)) {
        constantChars += chars
        constantEntries.push({ uid: entry.uid, comment, chars })
        continue
      }
      if (entry.constant === true) continue
      const keys = [...new Set([...parseKeyList(entry.key), ...parseKeyList(entry.keysecondary)])]
      greenEntries.push({ uid: entry.uid, comment, chars, keys })
    }
    const fixedChars = personaChars + constantChars
    return {
      ok: true,
      slug,
      scanDepth: PLATFORM_SCAN_DEPTH,
      limit: PLATFORM_RUNTIME_CHAR_LIMIT,
      personaChars,
      constantChars,
      fixedChars,
      total: entries.length,
      enabledCount,
      constantEntries,
      entries: greenEntries
    }
  }

  function worldbookSimulate(root, slug, opts = {}) {
    const rawMsgs = Array.isArray(opts.messages) ? opts.messages : []
    const idx = worldbookIndex(root, slug)
    const normalized = rawMsgs
      .map((m, i) => {
        if (typeof m === 'string') return { role: 'user', content: m, opening: false, originalIndex: i }
        if (!m || typeof m !== 'object') return null
        return {
          role: String(m.role || 'user'),
          content: String(m.content || ''),
          opening: m.opening === true,
          originalIndex: i
        }
      })
      .filter((m) => m && !m.opening && m.content.trim().length > 0)
    const windowMsgs = normalized.slice(-PLATFORM_SCAN_DEPTH)
    const lowered = windowMsgs.map((m) => ({ ...m, lower: m.content.toLowerCase() }))
    const triggered = []
    let triggeredChars = 0
    for (const entry of idx.entries) {
      let hit = null
      for (let i = lowered.length - 1; i >= 0; i -= 1) {
        const msg = lowered[i]
        for (const key of entry.keys) {
          if (matchesKeyword(msg.content, msg.lower, key)) {
            hit = { uid: entry.uid, comment: entry.comment, chars: entry.chars, matchedKey: key, messageIndex: msg.originalIndex }
            break
          }
        }
        if (hit) break
      }
      if (hit) {
        triggered.push(hit)
        triggeredChars += hit.chars
      }
    }
    const totalChars = idx.fixedChars + triggeredChars
    const remaining = PLATFORM_RUNTIME_CHAR_LIMIT - totalChars
    return {
      ok: true,
      slug,
      scanDepth: PLATFORM_SCAN_DEPTH,
      limit: PLATFORM_RUNTIME_CHAR_LIMIT,
      scannedCount: windowMsgs.length,
      personaChars: idx.personaChars,
      constantChars: idx.constantChars,
      fixedChars: idx.fixedChars,
      triggeredChars,
      totalChars,
      remaining,
      overLimit: totalChars > PLATFORM_RUNTIME_CHAR_LIMIT,
      constantEntries: idx.constantEntries,
      triggered
    }
  }

  return { worldbookOverview, worldbookRead, worldbookPut, worldbookPutMany, worldbookDelete, worldbookSetKeys, worldbookLint, worldbookIndex, worldbookSimulate }
}
