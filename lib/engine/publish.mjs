import fs from 'node:fs'
import path from 'node:path'
import { resolveInside, writeAtomic } from './fs-safe.mjs'

/**
 * MMD (魅魔岛) public listing metadata, official v3.5 partition catalog, and
 * compliance validation. Lives in src/publish.json as the single source of
 * truth for title, intro, partitions, custom tags, origin type and cover.
 */

export const PUBLISH_LIMITS = {
  title: 140,
  intro: 140,
  titleVisibleHint: 24,
  introVisibleHint: 46,
  maxTags: 20,
  maxTagLength: 24,
  // 平台角色卡编辑页「开场白 1..N」最多 5 条；插件统一称为「开场选项」，导出到 v2 alternate_greetings。
  maxOpenings: 5,
  transmissionMin: 2000,
  transmissionMax: 15000,
  beginningMin: 200
}

export const PUBLISH_ORIGINS = [
  { id: 'original', label: '原创' },
  { id: 'repost', label: '转载' },
  { id: 'adapted', label: '授权改编' }
]

const ORIGIN_SET = new Set(PUBLISH_ORIGINS.map((o) => o.id))

export const SENSITIVE_PARTITIONS = ['媚黑', 'NTR', '类NTR', '重口味', 'R18G', '人兽']
const SENSITIVE_SET = new Set(SENSITIVE_PARTITIONS)

export const SENSITIVE_PRIORITY = {
  '媚黑': 1,
  'NTR': 1,
  '类NTR': 1,
  '重口味': 2,
  'R18G': 2,
  '人兽': 2
}

export const PARTITION_CATEGORIES = [
  {
    id: 'worldview',
    label: '世界观类',
    note: '优先级：修仙 > 武侠 > 西幻 > 玄幻&科幻 > 古风（超自然体系为核心时不得以古风兜底）',
    items: ['修仙', '武侠', '西幻', '玄幻&科幻', '古风', '校园']
  },
  {
    id: 'format',
    label: '内容形式类',
    note: '「角色扮演」为通用兜底；具备生成/辅助/扩写设定的工具卡禁止公开投递',
    items: ['角色扮演', '剧情', '世界模拟器', '玩法模拟器', '模拟经营', '系统', '游戏', '悬疑', '唯美', '救赎', '同人', '抽象', '工具']
  },
  {
    id: 'character',
    label: '角色类型类',
    note: '「人兽」为敏感分区（原始动物形态，不含福瑞）；「萝莉 / 正太」若开场即肉向须带成年声明',
    items: ['萝莉', '正太', '御姐', '熟女', '男娘', '假小子', '性转', '扶她', '福瑞', '异种族', '人兽']
  },
  {
    id: 'relation',
    label: '关系结构类',
    note: 'BL / 4i / 双男主归「女频」；「NTR / 类NTR」为敏感分区，存在固定第三者介入风险即须标注',
    items: ['恋爱&攻略', '后宫', '百合', '女生视角', '女频', '伦理', '母系', 'NTR', '类NTR', 'NTL']
  },
  {
    id: 'rating',
    label: '尺度 / 倾向类',
    note: '平台默认 NSFW；仅纯全年龄才选「SFW」（选 SFW 不会在默认首页推送，仅切换 SFW 模式可见）',
    items: ['SFW', '情欲肉爱', '重口味', 'R18G', '调教&强迫', '顺从', '羞辱', '催眠', '媚黑', '露出', '隐奸', '恋足', '反差']
  }
]

const ALL_PARTITIONS = new Set(PARTITION_CATEGORIES.flatMap((c) => c.items))
const WORLDVIEW_HIGHER = new Set(['修仙', '武侠', '西幻', '玄幻&科幻'])
const NSFW_CONFLICT_WITH_SFW = new Set([
  '情欲肉爱', '重口味', 'R18G', '调教&强迫', '羞辱', '催眠',
  '媚黑', '露出', '隐奸', '恋足', 'NTR', '类NTR', 'NTL', '人兽', '扶她'
])

export const PUBLISH_SNIPPETS = [
  { id: 'feature', label: '卖点标签框', text: '【卖点/版本/特性】' },
  { id: 'adult', label: '成年声明', text: '所有角色均已成年。' },
  { id: 'ref-card', label: '借鉴声明', text: '创作声明：本角色卡的核心设定参考自 XXX，作者 XXX。' },
  { id: 'ref-ui', label: '美化声明', text: '创作声明：本角色卡的美化结构参考了 XXX，作者 XXX。' },
  { id: 'adapted', label: '改编声明', text: '创作声明：本角色卡基于 XXX 授权改编，原作者 XXX。' }
]

const REMOTE_COVER_RE = /^https?:\/\/[^\s]+$/i
const DATA_IMAGE_RE = /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i
export const LOCAL_COVER_RE = /^src\/cover\.(png|jpe?g|webp|gif|avif)$/i
const MAX_COVER_BYTES = 12 * 1024 * 1024

const COVER_MIMES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif'
}

export function isLocalCoverPath(value) {
  return LOCAL_COVER_RE.test(String(value || '').trim().replace(/\\/g, '/'))
}

function detectImageFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return { ext: 'png', mime: 'image/png' }
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' }
  }
  // GIF: GIF87a / GIF89a
  const head6 = buf.subarray(0, 6).toString('ascii')
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    return { ext: 'gif', mime: 'image/gif' }
  }
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' }
  }
  // AVIF: ....ftypavif / ....ftypavis
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii')
    if (brand === 'avif' || brand === 'avis') return { ext: 'avif', mime: 'image/avif' }
  }
  return null
}

export function resolveCoverFile(project, cover) {
  const rel = String(cover || '').trim().replace(/\\/g, '/')
  if (!isLocalCoverPath(rel)) return null
  try {
    const file = resolveInside(project.dir, rel, { mustExist: true })
    const st = fs.statSync(file)
    if (!st.isFile()) return null
    const ext = path.extname(file).toLowerCase()
    return { file, rel, mime: COVER_MIMES[ext] || 'application/octet-stream', bytes: st.size, mtimeMs: st.mtimeMs }
  } catch {
    return null
  }
}

export function saveProjectCover(project, input = {}) {
  let buf = null
  if (Buffer.isBuffer(input.buffer)) {
    buf = input.buffer
  } else {
    const raw = String(input.dataUrl || '').trim()
    const m = raw.match(/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i)
    if (!m) throw new Error('封面必须是有效的 base64 图片数据（PNG / JPG / WebP / GIF / AVIF）')
    buf = Buffer.from(m[1].replace(/\s+/g, ''), 'base64')
  }
  if (!buf.length) throw new Error('封面图片为空')
  if (buf.length > MAX_COVER_BYTES) throw new Error('封面图片不能超过 12 MB（当前 ' + (buf.length / 1024 / 1024).toFixed(1) + ' MB）')
  const fmt = detectImageFormat(buf)
  if (!fmt) throw new Error('无法识别的图片格式：仅支持 PNG / JPEG / WebP / GIF / AVIF')

  const rel = 'src/cover.' + fmt.ext
  const dest = resolveInside(project.dir, rel, { mustExist: false, write: true })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  // Clean up any older cover.<other-ext> so only one local cover exists at a time.
  const srcDir = path.join(project.dir, 'src')
  for (const oldExt of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']) {
    if (oldExt === fmt.ext) continue
    const oldFile = path.join(srcDir, 'cover.' + oldExt)
    if (fs.existsSync(oldFile)) {
      try { fs.unlinkSync(oldFile) } catch {}
    }
  }
  writeAtomic(dest, buf)
  return { cover: rel, ext: fmt.ext, mime: fmt.mime, bytes: buf.length, mtimeMs: fs.statSync(dest).mtimeMs }
}

export function resolveCoverDataUrl(project, publish, assets = null) {
  const data = publish || readPublish(project, assets)
  const cover = String(data.cover || '').trim()
  if (!cover) return ''
  if (isLocalCoverPath(cover)) {
    const hit = resolveCoverFile(project, cover)
    if (!hit) return ''
    return 'data:' + hit.mime + ';base64,' + fs.readFileSync(hit.file).toString('base64')
  }
  if (cover.startsWith('@') && assets instanceof Map) {
    const found = assets.get(cover.slice(1).trim())
    return found && found.src ? String(found.src) : ''
  }
  if (REMOTE_COVER_RE.test(cover) || DATA_IMAGE_RE.test(cover)) return cover
  return ''
}

export function publishCatalog() {
  return {
    version: 'v3.5',
    defaultRating: 'NSFW',
    sfwNote: '平台默认 NSFW 成人向，普通成人向无需标注；选择 SFW 后不会在默认首页推送，仅切换 SFW 模式可见。',
    limits: { ...PUBLISH_LIMITS },
    origins: PUBLISH_ORIGINS.map((o) => ({ ...o })),
    sensitivePartitions: SENSITIVE_PARTITIONS.slice(),
    sensitivePriority: '媚黑 = NTR & 类NTR > 重口味 & R18G & 人兽 > 其他普通分区',
    categories: PARTITION_CATEGORIES.map((c) => ({ ...c, items: c.items.slice() })),
    snippets: PUBLISH_SNIPPETS.map((s) => ({ ...s }))
  }
}

export function defaultPublish(project = {}) {
  return {
    title: '',
    intro: '',
    partitions: [],
    tags: [],
    origin: 'original',
    cover: '',
    openings: [],
    exists: false,
    fallbackTitle: String(project.name || project.slug || ''),
    fallbackIntro: String(project.summary || '')
  }
}

/** 开场选项：保留顺序与原文换行，去掉首尾空白与空项；不去重（作者可能故意重复）。 */
function cleanOpenings(arr) {
  const out = []
  if (!Array.isArray(arr)) return out
  for (const item of arr) {
    if (typeof item !== 'string') continue
    const v = item.replace(/\r\n/g, '\n').trim()
    if (v) out.push(v)
  }
  return out
}

function cleanStringArray(arr) {
  const out = []
  if (!Array.isArray(arr)) return out
  for (const item of arr) {
    if (typeof item !== 'string') continue
    const v = item.trim()
    if (v && !out.includes(v)) out.push(v)
  }
  return out
}

export function readPublish(project, assets = null) {
  const file = path.join(project.dir, 'src', 'publish.json')
  const base = defaultPublish(project)
  if (!fs.existsSync(file)) return { ...base, coverUrl: '' }
  let raw = null
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')) }
  catch (e) {
    return { ...base, exists: true, parseError: String(e && e.message || e), coverUrl: '' }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...base, exists: true, parseError: 'src/publish.json 必须是 JSON 对象', coverUrl: '' }
  }
  const title = typeof raw.title === 'string' ? raw.title : ''
  const intro = typeof raw.intro === 'string' ? raw.intro : ''
  const partitions = cleanStringArray(raw.partitions)
  const tags = cleanStringArray(raw.tags).map((t) => t.replace(/^#+/, '').trim()).filter(Boolean)
  const uniqueTags = [...new Set(tags)]
  const origin = ORIGIN_SET.has(raw.origin) ? raw.origin : 'original'
  const cover = typeof raw.cover === 'string' ? raw.cover.trim().replace(/\\/g, '/') : ''
  let coverUrl = ''
  let coverIsLocal = false
  let coverMissing = false
  if (isLocalCoverPath(cover)) {
    coverIsLocal = true
    const hit = resolveCoverFile(project, cover)
    if (hit) coverUrl = '/mmd/api/project/' + encodeURIComponent(project.slug) + '/cover?v=' + Math.floor(hit.mtimeMs)
    else coverMissing = true
  } else if (cover.startsWith('@') && assets instanceof Map) {
    const found = assets.get(cover.slice(1).trim())
    if (found && found.src) coverUrl = found.src
  } else if (REMOTE_COVER_RE.test(cover) || DATA_IMAGE_RE.test(cover)) {
    coverUrl = cover
  }
  return {
    title,
    intro,
    partitions,
    tags: uniqueTags,
    origin,
    cover,
    coverUrl,
    coverIsLocal,
    coverMissing,
    openings: cleanOpenings(raw.openings),
    exists: true,
    fallbackTitle: base.fallbackTitle,
    fallbackIntro: base.fallbackIntro
  }
}

/**
 * Strict write-side normalization for src/publish.json.
 * Throws a clear Chinese error if any hard structural constraint is violated.
 */
export function normalizePublish(input, existing = null, assets = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('publish 数据必须是对象')
  }
  const prev = existing && typeof existing === 'object' ? existing : {}
  const titleRaw = input.title !== undefined ? input.title : (prev.title || '')
  const introRaw = input.intro !== undefined ? input.intro : (prev.intro || '')
  if (typeof titleRaw !== 'string') throw new Error('title 必须是字符串')
  if (typeof introRaw !== 'string') throw new Error('intro 必须是字符串')
  const title = titleRaw.replace(/\r\n/g, '\n').trim()
  const intro = introRaw.replace(/\r\n/g, '\n').trim()
  if (title.length > PUBLISH_LIMITS.title) {
    throw new Error('标题超过上限：' + title.length + ' / ' + PUBLISH_LIMITS.title + ' 字符')
  }
  if (intro.length > PUBLISH_LIMITS.intro) {
    throw new Error('简介超过上限：' + intro.length + ' / ' + PUBLISH_LIMITS.intro + ' 字符')
  }

  const rawParts = input.partitions !== undefined ? input.partitions : (prev.partitions || [])
  if (!Array.isArray(rawParts)) throw new Error('partitions 必须是字符串数组')
  const partitions = []
  const unknown = []
  for (const item of rawParts) {
    if (typeof item !== 'string') throw new Error('partitions 的每一项必须是字符串')
    const name = item.trim()
    if (!name) continue
    if (!ALL_PARTITIONS.has(name)) unknown.push(name)
    else if (!partitions.includes(name)) partitions.push(name)
  }
  if (unknown.length) {
    throw new Error('包含不在官方分区目录内的分区：' + unknown.join('、') + '（可用 mmd_publish action=catalog 查看全部官方分区）')
  }

  const rawTags = input.tags !== undefined ? input.tags : (prev.tags || [])
  if (!Array.isArray(rawTags)) throw new Error('tags 必须是字符串数组')
  const tags = []
  for (const item of rawTags) {
    if (typeof item !== 'string') throw new Error('tags 的每一项必须是字符串')
    const tag = item.trim().replace(/^#+/, '').trim()
    if (!tag) continue
    if (tag.length > PUBLISH_LIMITS.maxTagLength) {
      throw new Error('自定义标签过长（上限 ' + PUBLISH_LIMITS.maxTagLength + ' 字符）：' + tag)
    }
    if (!tags.includes(tag)) tags.push(tag)
  }
  if (tags.length > PUBLISH_LIMITS.maxTags) {
    throw new Error('自定义标签最多 ' + PUBLISH_LIMITS.maxTags + ' 个，当前 ' + tags.length)
  }

  const originRaw = input.origin !== undefined ? input.origin : (prev.origin || 'original')
  const origin = String(originRaw || 'original').trim()
  if (!ORIGIN_SET.has(origin)) {
    throw new Error('origin 只能是 original / repost / adapted：' + origin)
  }

  const coverRaw = input.cover !== undefined ? input.cover : (prev.cover || '')
  if (typeof coverRaw !== 'string') throw new Error('cover 必须是字符串')
  const cover = coverRaw.trim().replace(/\\/g, '/')
  if (cover) {
    if (isLocalCoverPath(cover)) {
      // Local cover uploaded via POST /cover or saved at src/cover.<ext>.
    } else if (cover.startsWith('@')) {
      const refName = cover.slice(1).trim()
      if (!refName) throw new Error('cover 的 @ 后必须是非空资产名')
      if (assets instanceof Map && !assets.has(refName)) {
        throw new Error('cover 引用了资产表里不存在的资产：' + refName)
      }
    } else if (!REMOTE_COVER_RE.test(cover) && !DATA_IMAGE_RE.test(cover)) {
      throw new Error('cover 必须是本地封面 src/cover.<ext>、@资产名、http(s):// 外链或 data:image URL：' + cover)
    }
  }

  const out = { title, intro, partitions, tags, origin }
  if (cover) out.cover = cover

  const rawOpenings = input.openings !== undefined ? input.openings : (prev.openings || [])
  if (!Array.isArray(rawOpenings)) throw new Error('openings（开场选项）必须是字符串数组')
  for (const item of rawOpenings) {
    if (typeof item !== 'string') throw new Error('openings（开场选项）的每一项必须是字符串')
  }
  const openings = cleanOpenings(rawOpenings)
  if (openings.length > PUBLISH_LIMITS.maxOpenings) {
    throw new Error('开场选项最多 ' + PUBLISH_LIMITS.maxOpenings + ' 条，当前 ' + openings.length + ' 条')
  }
  if (openings.length) out.openings = openings
  return out
}

function checkClosedPersonaTags(text) {
  const problems = []
  const stack = []
  const lines = String(text || '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\s*<([^<>]+)>\s*$/.exec(lines[i])
    if (!m) continue
    const body = m[1].trim()
    if (!body || body.startsWith('!') || body.startsWith('?')) continue
    if (body.startsWith('/')) {
      const closing = body.slice(1).trim()
      const expected = stack.pop()
      if (!expected) problems.push('人设第 ' + (i + 1) + ' 行出现多余闭合标签 </' + closing + '>')
      else if (closing !== expected) problems.push('人设第 ' + (i + 1) + ' 行闭合标签 </' + closing + '> 与 <' + expected + '> 不匹配')
      continue
    }
    if (body.endsWith('/')) continue
    const namedMatch = /^([^\s=]+)\s+[\u4e00-\u9fa5A-Za-z0-9_-]+[：:=]/.exec(body)
    const name = namedMatch ? namedMatch[1] : body
    stack.push(name)
  }
  if (stack.length) {
    problems.push('人设章节标签未闭合：' + stack.map((n) => '<' + n + '>').join('、'))
  }
  return problems
}

const MINOR_AGE_RE = /(?<![0-9.])(1[0-7]|[1-9])\s*岁/g
const RETROSPECTIVE_RE = /(?:那年|当年|以前|曾经|时曾|年前|回忆|小时候|幼时|少年时|少女时)/
const PROMO_RE = /(?:QQ群|ＱＱ群|加群|微信群|微信号|微信搜索|关注公众号|t\.me\/|telegram\.me\/|discord\.gg\/|邀请码|二维码)/i
const LEGACY_PLACEHOLDER_RE = /(?:\{\{\s*char\s*\}\}|\$#char#\$|\$#user#\$)/i

function findMinorAgeHits(label, text) {
  const hits = []
  const value = String(text || '')
  let m
  MINOR_AGE_RE.lastIndex = 0
  while ((m = MINOR_AGE_RE.exec(value)) !== null) {
    const start = Math.max(0, m.index - 8)
    const end = Math.min(value.length, m.index + m[0].length + 8)
    const snippet = value.slice(start, end).replace(/\s+/g, ' ')
    if (RETROSPECTIVE_RE.test(snippet)) continue
    hits.push(label + '出现「' + m[0] + '」（…' + snippet + '…）')
    if (hits.length >= 3) break
  }
  return hits
}

/**
 * Validate listing metadata & run MMD v3.5 compliance heuristics.
 * Returns { ok, metrics, sensitiveOrdered, problems }.
 */
export function validatePublish(project, publishData, opts = {}) {
  const data = publishData || readPublish(project, opts.assets)
  const problems = []
  const add = (level, code, message) => {
    problems.push({ level, origin: 'publish', code, message })
  }

  if (data.parseError) {
    add('error', 'publish-json-invalid', 'src/publish.json 解析失败：' + data.parseError)
  }

  const title = String(data.title || '')
  const intro = String(data.intro || '')
  const partitions = Array.isArray(data.partitions) ? data.partitions : []
  const tags = Array.isArray(data.tags) ? data.tags : []
  const origin = String(data.origin || 'original')
  const cover = String(data.cover || '')
  const openings = Array.isArray(data.openings) ? data.openings.map((x) => String(x || '')) : []

  if (title.length > PUBLISH_LIMITS.title) {
    add('error', 'publish-title-size', '标题超过上限：' + title.length + ' / ' + PUBLISH_LIMITS.title + ' 字符')
  }
  if (intro.length > PUBLISH_LIMITS.intro) {
    add('error', 'publish-intro-size', '简介超过上限：' + intro.length + ' / ' + PUBLISH_LIMITS.intro + ' 字符')
  }
  if (openings.length > PUBLISH_LIMITS.maxOpenings) {
    add('error', 'publish-openings-count', '开场选项最多 ' + PUBLISH_LIMITS.maxOpenings + ' 条，当前 ' + openings.length + ' 条')
  }

  const invalidParts = partitions.filter((p) => !ALL_PARTITIONS.has(p))
  if (invalidParts.length) {
    add('error', 'publish-partition-invalid', '存在非官方分区名：' + invalidParts.join('、'))
  }

  if (cover) {
    if (isLocalCoverPath(cover)) {
      if (!resolveCoverFile(project, cover)) {
        add('error', 'publish-cover-ref', '本地封面文件不存在：' + cover)
      }
    } else if (cover.startsWith('@')) {
      const refName = cover.slice(1).trim()
      if (!refName) add('error', 'publish-cover-ref', '封面 @ 后缺少资产名')
      else if (opts.assets instanceof Map && !opts.assets.has(refName)) {
        add('error', 'publish-cover-ref', '封面引用了不存在的资产：' + refName)
      }
    } else if (!REMOTE_COVER_RE.test(cover) && !DATA_IMAGE_RE.test(cover)) {
      add('error', 'publish-cover-ref', '封面地址必须是本地封面 src/cover.<ext>、@资产名、http(s):// 外链或 data:image URL')
    }
  }

  const hasSfw = partitions.includes('SFW')
  const sfwConflicts = hasSfw ? partitions.filter((p) => NSFW_CONFLICT_WITH_SFW.has(p)) : []
  if (sfwConflicts.length) {
    add('error', 'publish-sfw-conflict', '已选 SFW 分区，与成人/敏感分区冲突：' + sfwConflicts.join('、'))
  } else if (hasSfw) {
    add('warning', 'publish-sfw-notice', '已选 SFW：该卡不会在平台默认首页推送，仅切换 SFW 模式可见（默认成人向请勿勾选 SFW）')
  }

  if (partitions.includes('古风')) {
    const higher = partitions.filter((p) => WORLDVIEW_HIGHER.has(p))
    if (higher.length) {
      add('warning', 'publish-worldview-priority', '世界观优先级为 修仙 > 武侠 > 西幻 > 玄幻&科幻 > 古风：已选「' + higher.join(' / ') + '」，通常无需再叠「古风」')
    }
  }

  if (partitions.includes('工具')) {
    add('warning', 'publish-tool-warning', '已选「工具」分区：注意任何具备生成/辅助/扩写角色、世界观或剧情功能的工具卡均不得公开投递')
  }

  const sensitiveHit = partitions
    .filter((p) => SENSITIVE_SET.has(p))
    .sort((a, b) => (SENSITIVE_PRIORITY[a] || 9) - (SENSITIVE_PRIORITY[b] || 9))

  const hasYouth = partitions.includes('萝莉') || partitions.includes('正太')
  const isDirectNsfw = partitions.includes('情欲肉爱')
  if (hasYouth && isDirectNsfw) {
    const head = (title + '\n' + intro).slice(0, 60)
    if (!head.includes('所有角色均已成年')) {
      add('warning', 'publish-youth-adult-decl', '涉及幼态类型且偏肉向（情欲肉爱）：按 v3.5 第 2.8 条，须在标题或简介开头注明「所有角色均已成年」')
    }
  }

  const beginning = typeof opts.beginning === 'string' ? opts.beginning : ''
  const persona = typeof opts.persona === 'string' ? opts.persona : ''
  const worldbookEntries = Array.isArray(opts.worldbookEntries) ? opts.worldbookEntries : []

  if (origin === 'adapted') {
    if (!/创作声明[：:]/.test(intro + '\n' + beginning)) {
      add('warning', 'publish-origin-declaration', '原创属性为「授权改编」，建议在简介或开场白补齐「创作声明：…」授权来源说明')
    }
  }

  if (opts.publish === true) {
    if (!title.trim()) add('error', 'publish-title-empty', '公开发布缺少标题（请在 src/publish.json 或工作台「发布信息」填写，上限 140 字符）')
    if (!intro.trim()) add('error', 'publish-intro-empty', '公开发布缺少简介（上限 140 字符）')
    if (!partitions.length) add('error', 'publish-partitions-empty', '公开发布至少选择一个官方分区')
  }

  // Content compliance checks (title / intro / beginning / openings / persona / worldbook)
  const openingTargets = openings.map((text, i) => ['开场选项' + (i + 1), text])
  const ageHits = [
    ...findMinorAgeHits('标题', title),
    ...findMinorAgeHits('简介', intro),
    ...findMinorAgeHits('开场白', beginning),
    ...openingTargets.flatMap(([label, text]) => findMinorAgeHits(label, text))
  ]
  if (ageHits.length) {
    add('warning', 'publish-minor-age', '疑似出现未满 18 岁具体年龄数字（v3.5 第 2.7 条红线）：' + ageHits.slice(0, 3).join('；'))
  }

  const promoTargets = [['标题', title], ['简介', intro], ['开场白', beginning], ...openingTargets, ['人设', persona]]
  for (const [label, text] of promoTargets) {
    const hit = String(text || '').match(PROMO_RE)
    if (hit) {
      add('warning', 'publish-promo-link', label + '包含疑似站外引流词「' + hit[0] + '」（v3.5 第 2.11 条禁止非官方平台/社群引流）')
    }
  }

  if (opts.checkContent !== false) {
    const placeholderTargets = [['人设', persona], ['开场白', beginning], ...openingTargets]
    for (const [label, text] of placeholderTargets) {
      const hit = String(text || '').match(LEGACY_PLACEHOLDER_RE)
      if (hit) {
        add('error', 'publish-legacy-placeholder', label + '包含禁用占位符「' + hit[0] + '」：角色直接写真名，玩家只写 {{user}}')
      }
    }
    for (const entry of worldbookEntries) {
      const hit = String(entry && entry.content || '').match(LEGACY_PLACEHOLDER_RE)
      if (hit) {
        add('error', 'publish-legacy-placeholder', '世界书条目[' + (entry.comment || entry.uid) + ']包含禁用占位符「' + hit[0] + '」')
        break
      }
    }
    if (persona.trim()) {
      for (const msg of checkClosedPersonaTags(persona)) {
        add('warning', 'publish-persona-tags', msg)
      }
    }
  }

  const errors = problems.filter((p) => p.level === 'error')
  const warnings = problems.filter((p) => p.level === 'warning')
  return {
    ok: errors.length === 0,
    errors: errors.length,
    warnings: warnings.length,
    metrics: {
      titleChars: title.length,
      titleMax: PUBLISH_LIMITS.title,
      titleExceedsHomePreview: title.length > PUBLISH_LIMITS.titleVisibleHint,
      introChars: intro.length,
      introMax: PUBLISH_LIMITS.intro,
      introExceedsHomePreview: intro.length > PUBLISH_LIMITS.introVisibleHint,
      partitionsCount: partitions.length,
      sensitivePartitions: sensitiveHit,
      isSfw: hasSfw,
      tagsCount: tags.length,
      openingsCount: openings.length,
      openingsMax: PUBLISH_LIMITS.maxOpenings
    },
    problems
  }
}

export function formatPublishSheet(data) {
  const originLabel = (PUBLISH_ORIGINS.find((o) => o.id === data.origin) || PUBLISH_ORIGINS[0]).label
  const lines = [
    '【标题】(' + (data.title || '').length + '/140)',
    data.title || '（未填写）',
    '',
    '【简介】(' + (data.intro || '').length + '/140)',
    data.intro || '（未填写）',
    '',
    '【原创属性】' + originLabel,
    '【尺度模式】' + ((data.partitions || []).includes('SFW') ? 'SFW（仅 SFW 模式可见，不上默认首页）' : 'NSFW（平台默认）'),
    '【分区】' + ((data.partitions || []).length ? data.partitions.join(' / ') : '（未选择）'),
    '【自定义标签】' + ((data.tags || []).length ? data.tags.map((t) => '#' + t).join(' ') : '（无）')
  ]
  const openings = Array.isArray(data.openings) ? data.openings : []
  lines.push('', '【开场选项】(' + openings.length + '/' + PUBLISH_LIMITS.maxOpenings + '，平台编辑页「开场白 1..N」)')
  if (openings.length) openings.forEach((text, i) => lines.push((i + 1) + '. ' + text))
  else lines.push('（无）')
  return lines.join('\n')
}
