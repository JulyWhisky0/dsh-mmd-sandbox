import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { resolveInside, writeAtomic } from './fs-safe.mjs'
import { readPublish, isLocalCoverPath, resolveCoverFile } from './publish.mjs'

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

function parseHexColor(hex, fallback = [139, 92, 246]) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i)
  if (!m) return fallback
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/**
 * Generate a valid vertical RGB PNG placeholder (320x448) tinted with the
 * project's accent color so offline v2 PNG export always works cleanly without
 * external image dependencies.
 */
export function makePlaceholderPng(accentHex = '#8b5cf6', width = 320, height = 448) {
  const [ar, ag, ab] = parseHexColor(accentHex)
  const stride = 1 + width * 3
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    const row = y * stride
    raw[row] = 0 // filter: None
    const t = y / Math.max(1, height - 1)
    const accentBand = y < 8 || y >= height - 8
    const glow = Math.max(0, 1 - Math.abs(t - 0.35) * 2.2) * 0.24
    for (let x = 0; x < width; x += 1) {
      const off = row + 1 + x * 3
      if (accentBand) {
        raw[off] = ar
        raw[off + 1] = ag
        raw[off + 2] = ab
      } else {
        const edge = (x < 4 || x >= width - 4) ? 0.14 : 0
        const mix = glow + edge
        raw[off] = Math.min(255, Math.round(18 + (ar - 18) * mix))
        raw[off + 1] = Math.min(255, Math.round(19 + (ag - 19) * mix))
        raw[off + 2] = Math.min(255, Math.round(24 + (ab - 24) * mix))
      }
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const idat = zlib.deflateSync(raw, { level: 6 })
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

/**
 * Embed a Character Card V2 JSON payload into a PNG buffer inside a standard
 * tEXt "chara" chunk (base64 UTF-8 JSON), replacing any pre-existing chara
 * chunk while preserving all image chunks.
 */
export function embedCharaInPng(pngBuffer, cardObject) {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 24 || !pngBuffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('封面不是有效的 PNG 图像')
  }
  const outChunks = [PNG_SIG]
  let offset = 8
  let sawIend = false
  const payload = Buffer.from('chara\0' + Buffer.from(JSON.stringify(cardObject), 'utf8').toString('base64'), 'latin1')
  const charaChunk = pngChunk('tEXt', payload)

  while (offset + 12 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset)
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii')
    const chunkEnd = offset + 12 + length
    if (chunkEnd > pngBuffer.length) throw new Error('PNG 块长度损坏')
    const data = pngBuffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'tEXt') {
      const zero = data.indexOf(0)
      const keyword = zero >= 0 ? data.subarray(0, zero).toString('latin1') : ''
      if (keyword === 'chara' || keyword === 'ccv3') {
        offset = chunkEnd
        continue
      }
    }
    if (type === 'IEND') {
      outChunks.push(charaChunk)
      outChunks.push(pngBuffer.subarray(offset, chunkEnd))
      sawIend = true
      break
    }
    outChunks.push(pngBuffer.subarray(offset, chunkEnd))
    offset = chunkEnd
  }
  if (!sawIend) throw new Error('PNG 缺少 IEND 块')
  return Buffer.concat(outChunks)
}

/** Read and decode the embedded V2 "chara" tEXt chunk from a PNG buffer. */
export function readCardPng(pngBuffer) {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 24 || !pngBuffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('不是有效的 PNG 文件')
  }
  let offset = 8
  while (offset + 12 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset)
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii')
    const chunkEnd = offset + 12 + length
    if (chunkEnd > pngBuffer.length) throw new Error('PNG 块长度损坏')
    if (type === 'tEXt') {
      const data = pngBuffer.subarray(offset + 8, offset + 8 + length)
      const zero = data.indexOf(0)
      if (zero > 0 && data.subarray(0, zero).toString('latin1') === 'chara') {
        const b64 = data.subarray(zero + 1).toString('latin1')
        return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
      }
    }
    offset = chunkEnd
    if (type === 'IEND') break
  }
  throw new Error('PNG 中没有 chara 角色卡数据块')
}

function parseKeyArray(raw) {
  if (Array.isArray(raw)) return raw.map((x) => String(x)).filter(Boolean)
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return []
    try {
      const parsed = JSON.parse(text)
      if (Array.isArray(parsed)) return parsed.map((x) => String(x)).filter(Boolean)
    } catch {}
    return text.split(',').map((s) => s.trim()).filter(Boolean)
  }
  return []
}

const STANDARD_WB_KEYS = new Set([
  'uid', 'key', 'keysecondary', 'comment', 'content', 'constant', 'selective',
  'order', 'disable', 'position', 'depth', 'role', 'probability',
  'excludeRecursion', 'preventRecursion', 'useProbability'
])

function convertWorldbookToV2(wbDoc, cardName) {
  const raw = wbDoc && wbDoc.entries
  if (!raw || (typeof raw !== 'object' && !Array.isArray(raw))) return undefined
  const list = Array.isArray(raw) ? raw : Object.values(raw)
  const sorted = list
    .filter((entry) => entry && typeof entry === 'object')
    .sort((a, b) => (Number(a.uid) || 0) - (Number(b.uid) || 0))
  const entries = sorted.map((entry, idx) => {
    const pos = Number.isFinite(Number(entry.position)) ? Number(entry.position) : 4
    const depth = Number.isFinite(Number(entry.depth)) ? Number(entry.depth) : 4
    const role = Number.isFinite(Number(entry.role)) ? Number(entry.role) : 0
    const probability = Number.isFinite(Number(entry.probability)) ? Number(entry.probability) : 100
    const extra = {}
    for (const [k, v] of Object.entries(entry)) {
      if (!STANDARD_WB_KEYS.has(k)) extra[k] = v
    }
    const extensions = {
      position: pos,
      depth,
      role,
      probability,
      useProbability: true,
      exclude_recursion: entry.excludeRecursion !== false,
      prevent_recursion: entry.preventRecursion !== false
    }
    if (Object.keys(extra).length) extensions.mmd_extra = extra
    return {
      id: Number.isFinite(Number(entry.uid)) ? Number(entry.uid) : idx,
      keys: parseKeyArray(entry.key),
      secondary_keys: parseKeyArray(entry.keysecondary),
      comment: String(entry.comment || ''),
      content: String(entry.content || ''),
      constant: entry.constant === true,
      selective: entry.selective !== false,
      insertion_order: Number.isFinite(Number(entry.order)) ? Number(entry.order) : 0,
      enabled: entry.disable !== true,
      position: pos === 0 ? 'before_char' : 'after_char',
      extensions
    }
  })
  return { name: cardName + ' · 世界书', entries }
}

/**
 * Assemble a standard Character Card V2 JSON object from built .mmd/ artifacts
 * and src/publish.json.
 */
export function buildV2CardObject(project, assets = null) {
  const outDir = path.join(project.dir, '.mmd')
  const regexFile = path.join(outDir, 'regex.json')
  const personaFile = path.join(outDir, 'persona.txt')
  const wbFile = path.join(outDir, 'worldbook.json')
  if (!fs.existsSync(regexFile)) throw new Error('尚未构建：先运行 mmd_build 生成产物')
  const regexDoc = JSON.parse(fs.readFileSync(regexFile, 'utf8'))
  const personaText = fs.existsSync(personaFile)
    ? fs.readFileSync(personaFile, 'utf8').replace(/\r\n/g, '\n')
    : String(regexDoc.personality || '')
  const beginningText = String(regexDoc.beginning || '')
  let wbDoc = null
  if (fs.existsSync(wbFile)) {
    try { wbDoc = JSON.parse(fs.readFileSync(wbFile, 'utf8')) } catch {}
  }
  const publish = readPublish(project, assets)
  const displayName = String(project.name || publish.title || project.slug)
  const characterBook = wbDoc ? convertWorldbookToV2(wbDoc, displayName) : undefined
  const tags = [...new Set([...(publish.partitions || []), ...(publish.tags || [])])]
  const data = {
    name: displayName,
    description: personaText,
    personality: '',
    scenario: '',
    first_mes: beginningText,
    mes_example: '',
    creator_notes: publish.intro || project.summary || '',
    system_prompt: '',
    post_history_instructions: '',
    alternate_greetings: [],
    tags,
    creator: '',
    character_version: String(project.version || '0.1.0'),
    extensions: {
      regex_scripts: Array.isArray(regexDoc.regex_scripts) ? regexDoc.regex_scripts : [],
      mmd_sandbox: {
        chatVersion: 1,
        pageDepth: Number(regexDoc.pageDepth) || 2,
        statusbar: String(regexDoc.statusbar || ''),
        origin: publish.origin || 'original',
        title: publish.title || '',
        intro: publish.intro || '',
        partitions: publish.partitions || []
      }
    }
  }
  if (characterBook) data.character_book = characterBook
  return {
    card: { spec: 'chara_card_v2', spec_version: '2.0', data },
    publish
  }
}

function resolveCoverPng(project, publish, coverFile) {
  if (coverFile) {
    const abs = resolveInside(project.dir, coverFile, { mustExist: true })
    const buf = fs.readFileSync(abs)
    if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error('指定封面文件不是 PNG 格式：' + coverFile)
    return { buffer: buf, source: 'file' }
  }
  if (isLocalCoverPath(publish.cover)) {
    const hit = resolveCoverFile(project, publish.cover)
    if (hit) {
      const buf = fs.readFileSync(hit.file)
      if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG)) {
        return { buffer: buf, source: 'project-cover' }
      }
    }
  }
  const src = String(publish.coverUrl || publish.cover || '')
  const m = src.match(/^data:image\/png(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i)
  if (m) {
    const buf = Buffer.from(m[1].replace(/\s+/g, ''), 'base64')
    if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG)) {
      return { buffer: buf, source: 'data-url' }
    }
  }
  return { buffer: makePlaceholderPng(project.accent || '#8b5cf6'), source: 'placeholder' }
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

/**
 * Write v2 JSON and/or v2 PNG artifacts to .mmd/ and verify round-trip decode.
 */
export function exportV2Artifacts(project, opts = {}) {
  const format = String(opts.format || 'all').trim().toLowerCase()
  if (!['v2-json', 'v2-png', 'all'].includes(format)) {
    throw new Error('format 只能是 v2-json / v2-png / all')
  }
  const { card, publish } = buildV2CardObject(project, opts.assets)
  const outDir = path.join(project.dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const files = []
  let coverSource = null

  if (format === 'v2-json' || format === 'all') {
    const jsonBuf = Buffer.from(JSON.stringify(card, null, 2) + '\n', 'utf8')
    const jsonPath = path.join(outDir, 'card-v2.json')
    writeAtomic(jsonPath, jsonBuf)
    files.push({ name: 'card-v2.json', file: '.mmd/card-v2.json', bytes: jsonBuf.length, sha256: sha256(jsonBuf) })
  }

  if (format === 'v2-png' || format === 'all') {
    const cover = resolveCoverPng(project, publish, opts.coverFile)
    coverSource = cover.source
    const pngBuf = embedCharaInPng(cover.buffer, card)
    // Round-trip self-check so a corrupt PNG is never written to disk.
    const decoded = readCardPng(pngBuf)
    if (!decoded || decoded.spec !== 'chara_card_v2') throw new Error('PNG 导出自检失败')
    const pngPath = path.join(outDir, 'card-v2.png')
    writeAtomic(pngPath, pngBuf)
    files.push({ name: 'card-v2.png', file: '.mmd/card-v2.png', bytes: pngBuf.length, sha256: sha256(pngBuf) })
  }

  return {
    ok: true,
    slug: project.slug,
    format,
    coverSource,
    files,
    summary: {
      name: card.data.name,
      personaChars: card.data.description.length,
      beginningChars: card.data.first_mes.length,
      worldbookEntries: card.data.character_book ? card.data.character_book.entries.length : 0,
      regexScripts: card.data.extensions.regex_scripts.length,
      tags: card.data.tags
    },
    importNote: '导入整卡前须新建卡，并在首次保存前将聊天页切换为「使用新版」（chatVersion: 1）；首次保存后不可修改。'
  }
}
