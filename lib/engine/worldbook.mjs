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

function worldbookInfo(loadProject, root, slug) {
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

export function createWorldbookApi({ loadProject, writeProjectFile, contentDataPath, contentSchemaPath }) {
  function worldbookOverview(root, slug) {
    const { project, file, entries } = worldbookInfo(loadProject, root, slug)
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
    hit.entry = { ...defaults, ...hit.entry, ...entry, comment }
    if (hit.entry.key !== undefined) hit.entry.key = worldbookKeyText(hit.entry.key)
    if (hit.entry.keysecondary !== undefined) hit.entry.keysecondary = worldbookKeyText(hit.entry.keysecondary)
    const saved = saveWorldbook(writeProjectFile, project, entries)
    return { ok: true, entry: hit.entry, ...saved }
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
    }
    return { ok: true, total: entries.length, warnings }
  }

  return { worldbookOverview, worldbookRead, worldbookPut, worldbookDelete, worldbookSetKeys, worldbookLint }
}
