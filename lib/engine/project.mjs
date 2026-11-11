import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { renderContent, checkContent } from './content.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = path.join(HERE, '..', '..')
const VENDOR = path.join(HERE, '..', 'vendor')
const PROJECTS_DIR = 'projects'
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/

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
  for (const rel of ['src/presets', 'assets/images', 'assets/audio', 'assets/videos', 'assets/other']) {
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

function artworkItems(project) {
  try {
    const data = readJson(path.join(project.dir, 'src', 'artwork.json'))
    return Array.isArray(data.items) ? data.items : []
  } catch { return [] }
}

function artRules(project) {
  const rules = []
  artworkItems(project).forEach((item, index) => {
    const name = String(item && item.name || '').trim()
    const src = String(item && item.src || '').trim()
    if (!name || !src || assetType(src) !== 'image') return
    rules.push({
      scriptName: 'mmd-art-' + (index + 1),
      findRegex: '/' + escapeRegex('{{art:' + name + '}}') + '/g',
      replaceString: '<img class="mmd-art" src="' + escapeAttr(src) + '" alt="' + escapeAttr(name) + '">'
    })
  })
  return rules
}

function injectedConfig(project, opts = {}) {
  const src = path.join(project.dir, 'src')
  const cfg = readJson(path.join(src, 'sbk.config.json'))
  cfg.beginning = readText(path.join(src, 'beginning.txt'))
  cfg.personality = readText(path.join(src, 'persona.txt'))
  cfg.assetDir = 'sbk'
  cfg.presets = project.build.presets || []
  let contentStats = null
  if (project.content) {
    const data = readJson(path.join(src, project.content.file))
    const wrong = checkContent(data)
    if (wrong.length) throw new Error('内容数据校验失败：\n' + wrong.join('\n'))
    const rendered = renderContent(data, path.join(src, project.content.templates))
    contentStats = rendered.统计
    // 模板只产出 JS 主体。SBK 场景规则必须自带 <script> 外壳，否则构建后规则
    // 会把脚本正文当可见 HTML，statusbar 会直接显示一整段 JS 源码。
    const wrapScript = (js) => /^\s*<script\b/i.test(js) ? js : '<script>\n' + js.replace(/\s+$/, '') + '\n</script>'
    const map = { 'cm-data-base': wrapScript(rendered.基础), 'cm-data-p1': wrapScript(rendered.预设1), 'cm-data-p2': wrapScript(rendered.预设2) }
    for (const rule of cfg.sceneRules || []) if (map[rule.scriptName]) rule.replaceString = map[rule.scriptName]
  }
  const art = artRules(project)
  if (art.length) cfg.sceneRules = [...(cfg.sceneRules || []), ...art]
  if (opts.contentOnly) return { cfg, contentStats }
  return { cfg, contentStats }
}

export async function buildProject(root, slug, config = {}) {
  const project = loadProject(root, slug)
  const src = path.join(project.dir, 'src')
  const outDir = path.join(project.dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const started = Date.now()
  const { cfg, contentStats } = injectedConfig(project)
  const tempCfg = path.join(src, '.sbk.build.json')
  fs.writeFileSync(tempCfg, JSON.stringify(cfg))
  const outRegex = path.join(outDir, 'regex.json')
  try {
    const py = await pythonOf()
    const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'build_sbk.py'), tempCfg, '--out', outRegex], { cwd: src, timeout: 240000 })
    if (r.code !== 0) throw new Error('build_sbk.py 失败（exit ' + r.code + '）：\n' + ((r.stderr || '') + (r.stdout || '')).slice(-6000))
    const text = r.stdout || ''
    const errorLine = text.match(/ERROR\s+(\d+)/)
    const warnLine = text.match(/WARN\s+(\d+)/)
    fs.writeFileSync(path.join(outDir, 'worldbook.json'), readText(path.join(src, 'worldbook.json')))
    fs.writeFileSync(path.join(outDir, 'persona.txt'), readText(path.join(src, 'persona.txt')))
    const report = {
      ok: true, slug, builtAt: new Date().toISOString(), ms: Date.now() - started,
      bytes: { regex: fs.statSync(outRegex).size, worldbook: fs.statSync(path.join(outDir, 'worldbook.json')).size, persona: fs.statSync(path.join(outDir, 'persona.txt')).size },
      errors: errorLine ? Number(errorLine[1]) : null, warnings: warnLine ? Number(warnLine[1]) : null,
      content: contentStats, log: text.slice(-12000), stderr: r.stderr.slice(-4000)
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
  parse('sbk-config', path.join(src, 'sbk.config.json'))
  if (project.content) {
    const data = parse('content', path.join(src, project.content.file))
    if (data) {
      const wrong = checkContent(data)
      if (wrong.length) for (const m of wrong) add('error', 'content', m)
      else add('ok', 'content', '内容数据校验通过（' + data.角色.length + ' 角色 / ' + data.字段.length + ' 字段）')
    }
  }
  let regexPath = path.join(project.dir, '.mmd', 'regex.json')
  if (!fs.existsSync(regexPath) || opts.build) {
    if (opts.build) {
      try { await buildProject(root, slug, config); add('ok', 'build', '构建完成') }
      catch (e) { add('error', 'build', e.message) }
    } else add('error', 'build', '尚未构建：先运行 mmd_build')
  }
  if (fs.existsSync(regexPath)) {
    const py = await pythonOf()
    for (const [type, file] of [['regex', regexPath], ['worldbook', path.join(project.dir, '.mmd', 'worldbook.json')]]) {
      if (!fs.existsSync(file)) continue
      const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'validate.py'), file, '--type', type, '--platform', 'mmdsandbox'], { timeout: 120000 })
      const rows = parseValidator(r.stdout + '\n' + r.stderr)
      for (const row of rows) if (row.level !== 'ok') checks.push({ level: row.level, code: 'validate-' + type, message: row.message })
      add(r.code === 0 ? 'ok' : 'error', 'validate-' + type, type + ' 校验 exit ' + r.code + '（' + rows.filter((x) => x.level === 'error').length + ' error / ' + rows.filter((x) => x.level === 'warn').length + ' warn）')
    }
    const regex = parse('built-regex', regexPath)
    if (regex?.regex_scripts) {
      const max = Math.max(...regex.regex_scripts.map((r) => String(r.replaceString || '').length))
      add(max <= 20000 ? 'ok' : 'error', 'rule-size', '最长规则 ' + max + ' / 20000 字符')
      add(regex.regex_scripts.length <= 130 ? 'ok' : 'error', 'rule-count', '规则数 ' + regex.regex_scripts.length + ' / 130')
    }
  }
  const errors = checks.filter((c) => c.level === 'error')
  return { ok: errors.length === 0, slug, checkedAt: new Date().toISOString(), errors: errors.length, warnings: checks.filter((c) => c.level === 'warn').length, checks }
}

export async function previewProject(root, slug, config = {}) {
  const project = loadProject(root, slug)
  const outDir = path.join(project.dir, '.mmd')
  const regex = path.join(outDir, 'regex.json')
  if (!fs.existsSync(regex)) await buildProject(root, slug, config)
  const pano = path.join(outDir, 'preview.html')
  const py = await pythonOf()
  const r = await run(py.cmd, [...py.args, path.join(VENDOR, 'build-preview.py'), regex, '--platform', 'mmdsandbox', '--mode', 'panorama', '-o', pano], { timeout: 180000 })
  if (r.code !== 0 || !fs.existsSync(pano)) throw new Error('预览生成失败：\n' + (r.stderr || r.stdout).slice(-4000))
  const html = fs.readFileSync(pano, 'utf8')
  const m = html.match(/<iframe[^>]*\bsrcdoc="([\s\S]*?)"/)
  if (!m) throw new Error('预览里找不到 iframe srcdoc')
  const inner = m[1].replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  fs.writeFileSync(path.join(outDir, 'preview-inner.html'), inner)
  return { ok: true, slug, url: '/mmd/preview/' + slug + '/', bytes: Buffer.byteLength(inner), file: path.join(outDir, 'preview-inner.html'), log: (r.stdout || '').slice(-2000) }
}

const IMAGE_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg' }
const AUDIO_EXT = { 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/flac': '.flac' }
const VIDEO_EXT = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' }
const TYPE_DIR = { image: 'images', audio: 'audio', video: 'videos' }

function extToType(ext) {
  if (IMAGE_EXTS.includes(ext)) return 'image'
  if (AUDIO_EXTS.includes(ext)) return 'audio'
  if (VIDEO_EXTS.includes(ext)) return 'video'
  return 'other'
}

export function readArtwork(root, slug) {
  const project = loadProject(root, slug)
  let data = { items: [] }
  try { data = JSON.parse(fs.readFileSync(path.join(project.dir, 'src', 'artwork.json'), 'utf8')) } catch {}
  return { items: Array.isArray(data.items) ? data.items : [] }
}

export function saveArtwork(root, slug, items) {
  if (!Array.isArray(items)) throw new Error('items 必须是数组')
  const clean = items.map((item, index) => {
    const name = String(item && item.name || '').trim()
    const src = String(item && item.src || '').trim()
    const note = String(item && item.note || '').trim()
    if (!name) throw new Error('第 ' + (index + 1) + ' 条缺少名字')
    if (!src) throw new Error('第 ' + (index + 1) + ' 条缺少地址')
    const type = assetType(src)
    return note ? { name, type, src, note } : { name, type, src }
  })
  const text = JSON.stringify({ items: clean }, null, 2) + '\n'
  return writeProjectFile(root, slug, 'src/artwork.json', text)
}

export function saveUpload(root, slug, payload = {}) {
  const project = loadProject(root, slug)
  let raw = String(payload.data || '')
  let mime = String(payload.mime || '')
  const match = raw.match(/^data:([^;,]+);base64,(.*)$/s)
  if (match) { mime = mime || match[1]; raw = match[2] }
  if (!raw) throw new Error('缺少文件数据')
  const buffer = Buffer.from(raw, 'base64')
  if (!buffer.length) throw new Error('文件数据为空')
  if (buffer.length > 12 * 1024 * 1024) throw new Error('文件超过 12 MB，请压小或改用外链')
  let ext = IMAGE_EXT[mime] || AUDIO_EXT[mime] || VIDEO_EXT[mime] || path.extname(String(payload.name || '')).toLowerCase()
  if (ext === '.jpeg') ext = '.jpg'
  const type = extToType(ext)
  if (type === 'other') throw new Error('只支持图片 / 音频 / 视频的常见格式')
  const original = String(payload.name || 'asset')
  const base = (path.basename(original, path.extname(original)).replace(/[^\w.\-\u4e00-\u9fa5]+/g, '_').slice(0, 60)) || 'asset'
  const dirName = TYPE_DIR[type]
  const dir = path.join(project.dir, 'assets', dirName)
  fs.mkdirSync(dir, { recursive: true })
  let filename = base + ext
  let index = 1
  while (fs.existsSync(path.join(dir, filename))) filename = base + '-' + (index++) + ext
  fs.writeFileSync(path.join(dir, filename), buffer)
  return { path: 'assets/' + dirName + '/' + filename, name: filename, bytes: buffer.length, type }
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
  if (!/^(src[\\/](persona\.txt|beginning\.txt|worldbook\.json|content\.json|sbk\.config\.json|artwork\.json)|src[\\/]presets[\\/].+\.json)$/.test(rel)) throw new Error('只允许改人设、开场白、世界书、内容数据、素材表与预设')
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
    const data = readJson(path.join(src, project.content.file))
    content = { file: project.content.file, 角色: data.角色.length, 字段: data.字段.length, 选项: Object.values(data.选项 || {}).flat().length, 分组: data.分组.length, 墙行: data.墙行.length }
  }
  const built = fs.existsSync(path.join(project.dir, '.mmd', 'regex.json'))
  return { ...project, src, persona, beginning, worldbook: { count: entries.length }, content, built, config: { statusbar: cfg.statusbar, rules: (cfg.sceneRules || []).length, presets: project.build.presets || [] } }
}

export function assetList(root, slug) {
  const project = loadProject(root, slug)
  const rootDir = path.join(project.dir, 'assets')
  const out = []
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(png|jpe?g|webp|gif|mp4|mp3|txt)$/i.test(e.name)) out.push({ path: path.relative(project.dir, p).replace(/\\/g, '/'), bytes: fs.statSync(p).size })
    }
  }
  walk(rootDir)
  return out
}
