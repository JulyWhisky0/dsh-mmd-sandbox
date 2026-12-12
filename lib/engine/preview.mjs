import fs from 'node:fs'
import path from 'node:path'
import { writeAtomic } from './fs-safe.mjs'
import { readPublish, isLocalCoverPath, resolveCoverFile, resolveCoverDataUrl } from './publish.mjs'
import {
  VENDOR, FAVICON_LINK, loadProject, writeJson, contentDataPath, contentSchemaPath, pythonOf, run, readBuildState
} from './helpers.mjs'
import { assetMap } from './artwork.mjs'
import { buildProject } from './build-check.mjs'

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

function previewMetaInfo(project, includeCover = false) {
  const src = path.join(project.dir, 'src')
  const assets = assetMap(project)
  const publish = readPublish(project, assets)
  let metaMtimeMs = 0
  const publishPath = path.join(src, 'publish.json')
  try {
    const st = fs.statSync(publishPath)
    if (st.isFile() && st.mtimeMs > metaMtimeMs) metaMtimeMs = st.mtimeMs
  } catch {}
  let coverStamp = ''
  if (isLocalCoverPath(publish.cover)) {
    const hit = resolveCoverFile(project, publish.cover)
    if (hit) {
      metaMtimeMs = Math.max(metaMtimeMs, hit.mtimeMs)
      coverStamp = [hit.rel, hit.bytes, hit.mtimeMs].join('|')
    }
  }
  const title = (publish.title || '').trim() || project.name || project.slug
  const intro = (publish.intro || '').trim()
  const openings = Array.isArray(publish.openings) ? publish.openings.slice() : []
  // Status polling only needs file metadata. Encode the cover once on a cache miss.
  const cover = includeCover ? resolveCoverDataUrl(project, publish, assets) : ''
  return { title, roleName: title, intro, openings, cover, metaMtimeMs, coverStamp }
}

// Bump when preview-inner.html gains markup that panels/automation rely on.
// Old caches are stale by version, so a 10–20 s regeneration is intentional.
const PREVIEW_VERSION = 7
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
export function previewAbsoluteUrl(config, url, fallbackBase = '') {
  // Same precedence as mmd_ui_test: configured baseUrl → same-process workbench
  // origin (getBaseUrl) → DSH_WEB_URL. Never guess a host from the relative path.
  const base = String((config && config.baseUrl) || fallbackBase || process.env.DSH_WEB_URL || '').trim()
  if (!base) return null
  try { return new URL(url, base.endsWith('/') ? base : base + '/').href } catch { return null }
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
    Number(meta.metaMtimeMs || 0) !== previewMeta.metaMtimeMs || (meta.coverStamp || '') !== previewMeta.coverStamp ||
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
  // Newly generated fragments have their icon before the embedded assets.
  const fd = fs.openSync(file, 'r')
  try {
    const prefix = Buffer.alloc(4096)
    const n = fs.readSync(fd, prefix, 0, prefix.length, 0)
    if (/<link[^>]+rel=["'](?:shortcut )?icon/i.test(prefix.toString('utf8', 0, n))) return false
  } finally {
    fs.closeSync(fd)
  }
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
  const previewMeta = previewMetaInfo(project, true)
  fs.writeFileSync(metaTmp, JSON.stringify({
    title: previewMeta.title,
    roleName: previewMeta.roleName,
    intro: previewMeta.intro,
    openings: previewMeta.openings,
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
    coverStamp: previewMeta.coverStamp,
    bytes: Buffer.byteLength(inner),
    buildOk: buildState ? buildState.ok === true : (info.buildOk === null ? null : info.buildOk),
    buildAt: buildState && typeof buildState.builtAt === 'string' ? buildState.builtAt : (info.buildAt || null)
  }
  writeJson(path.join(outDir, 'preview.json'), meta)
  info = previewInfo(root, slug)
  return { ...info, cached: false, rebuilt, log: (r.stdout || '').slice(-2000) }
}
