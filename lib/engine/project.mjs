import fs from 'node:fs'
import path from 'node:path'
import { summaryOf } from './content-schema.mjs'
import { listRules, readRule, patchRule, putRule, deleteRule, testRule } from './rules.mjs'
import { clientWriteWhitelist } from './whitelist.mjs'
import {
  publishCatalog, readPublish, normalizePublish, validatePublish, formatPublishSheet,
  saveProjectCover, resolveCoverFile, isLocalCoverPath
} from './publish.mjs'
import { exportV2Artifacts, readCardPng } from './export-card.mjs'
import { createWorldbookApi } from './worldbook.mjs'
import {
  PLUGIN_ROOT, VENDOR, SLUG_RE,
  workspaceOf, defaultRoot, projectsDir, listProjects, projectDir, loadProject,
  readText, readJson, contentDataRel, contentDataPath, contentSchemaPath,
  artifactPath, readProjectFile, writeProjectFile, treeProject,
  pluginVersion, readBuildState
} from './helpers.mjs'
import {
  isRemoteAsset, rawArtwork, effectiveAssetGroups, itemType, assetMap,
  assetRule, readArtwork, saveArtwork, assetGroupsSet, assetList, assetGroups, assetPut, assetPutMany, assetDelete
} from './artwork.mjs'
import {
  contentSchemaGet, contentSchemaSet, contentOverview, contentRead,
  contentRecordGet, contentRecordList, contentRecordPut, contentRecordDelete, contentRecordMove,
  contentSingletonGet, contentSingletonPut, contentSingletonPatch, contentValidate, contentPut
} from './content-ops.mjs'
import {
  originForCode, readRuleCounts, readRuntimeManifest, runtimeModulesOf,
  buildProject, checkProject
} from './build-check.mjs'
import {
  hostStyleCatalog, hostStyleGet, hostStyleSet, hostStyleScaffold, validateHostStyleCss
} from './host-styles.mjs'
import { previewAbsoluteUrl, previewInfo, previewProject } from './preview.mjs'

export {
  workspaceOf, defaultRoot, projectsDir, listProjects, projectDir, loadProject,
  artifactPath, readProjectFile, writeProjectFile, treeProject,
  isRemoteAsset, assetRule, readArtwork, saveArtwork, assetGroupsSet, assetList, assetGroups, assetPut, assetPutMany, assetDelete,
  contentSchemaGet, contentSchemaSet, contentOverview, contentRead,
  contentRecordGet, contentRecordList, contentRecordPut, contentRecordDelete, contentRecordMove,
  contentSingletonGet, contentSingletonPut, contentSingletonPatch, contentValidate, contentPut,
  originForCode, buildProject, checkProject,
  hostStyleCatalog, hostStyleGet, hostStyleSet, hostStyleScaffold, validateHostStyleCss,
  previewAbsoluteUrl, previewInfo, previewProject
}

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

// Remove only template examples, before substituting user-provided titles.
function textOnlyTemplate(name, text) {
  if (name === 'sbk.config.json') {
    return JSON.stringify({
      chatVersion: 1, pageDepth: 2, assets: false, protocolTag: null,
      modes: { status: false, chrome: false, pinned: false, choices: false },
      statusbar: '', sceneRules: []
    }, null, 2) + '\n'
  }
  if (name === 'worldbook.json') return '{ "entries": {} }\n'
  if (name === 'persona.txt') return text.replace(/\n<输出格式>[\s\S]*?<\/输出格式>\n/, '')
  if (name === 'beginning.txt') return text.split('\n<状态>')[0].trimEnd() + '\n'
  return text
}

function copyTree(src, dst, tokens, sbk) {
  const created = []
  fs.mkdirSync(dst, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name)
    const to = path.join(dst, entry.name)
    if (entry.isDirectory()) { created.push(...copyTree(from, to, tokens, sbk)); continue }
    const text = readText(from)
    fs.writeFileSync(to, applyTokens(sbk ? text : textOnlyTemplate(entry.name, text), tokens, /\.json$/i.test(entry.name)))
    created.push(to)
  }
  return created
}

/**
 * Scaffold a new card project inside the current workspace.
 * Creates <root>/projects/<slug>/ from templates/project.
 */
export function initProject(root, options = {}) {
  if (options.sbk !== undefined && typeof options.sbk !== 'boolean') throw new Error('sbk 必须是布尔值')
  const sbk = options.sbk !== false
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
  const files = copyTree(template, dir, tokens, sbk)
  if (sbk) fs.cpSync(path.join(VENDOR, 'sbk'), path.join(dir, 'src', 'sbk'), { recursive: true })
  return {
    ok: true, slug, root, dir, sbk,
    name: tokens.name, title: tokens.title,
    files: files.map((p) => path.relative(dir, p).replace(/\\/g, '/')),
    next: ['mmd_build', 'mmd_check', 'mmd_preview']
  }
}

export function projectSummary(root, slug) {
  const project = loadProject(root, slug)
  const src = path.join(project.dir, 'src')
  const cfg = readJson(path.join(src, 'sbk.config.json'))
  const persona = readText(path.join(src, 'persona.txt'))
  const beginning = readText(path.join(src, 'beginning.txt'))
  const wb = readJson(path.join(src, 'worldbook.json'))
  const entries = wb?.entries && typeof wb.entries === 'object' ? Object.values(wb.entries) : []
  let content = null
  if (project.content) {
    if (!project.content.schema) throw new Error('项目内容库缺少 content.schema；当前插件只支持 schema 内容库')
    const schema = readJson(contentSchemaPath(project))
    const data = fs.existsSync(contentDataPath(project))
      ? readJson(contentDataPath(project))
      : { version: 1, collections: {}, singletons: {} }
    const summary = summaryOf(schema, data)
    content = { mode: 'schema', file: project.content.file, schema: project.content.schema, ...summary }
  }
  const buildState = readBuildState(project)
  const built = buildState ? buildState.ok === true : fs.existsSync(path.join(project.dir, '.mmd', 'regex.json'))
  const runtime = readRuntimeManifest(project)
  const artData = rawArtwork(project)
  const art = artData.items
  const artwork = { count: art.length, groups: effectiveAssetGroups(art, artData.groups).length, image: 0, audio: 0, video: 0, other: 0 }
  for (const item of art) artwork[itemType(item)] += 1
  const assets = assetMap(project)
  const publish = readPublish(project, assets)
  const customContentFile = project.content ? 'src/' + contentDataRel(project) : null
  const outDir = path.join(project.dir, '.mmd')
  const exports = {
    json: fs.existsSync(path.join(outDir, 'card-v2.json')),
    png: fs.existsSync(path.join(outDir, 'card-v2.png'))
  }
  return {
    ...project, src, persona, beginning, worldbook: { count: entries.length }, content, artwork,
    publish, exports, writeWhitelist: clientWriteWhitelist(customContentFile),
    assetCount: art.length, ruleCounts: readRuleCounts(project, cfg), built, runtime,
    pluginVersion: pluginVersion(), runtimeModules: runtimeModulesOf(runtime),
    config: {
      assets: cfg.assets ?? 'all',
      statusbar: cfg.statusbar,
      rules: (cfg.sceneRules || []).length,
      presets: [...new Set([
        ...((project.build && Array.isArray(project.build.presets)) ? project.build.presets : []),
        ...(Array.isArray(cfg.presets) ? cfg.presets : [])
      ])]
    }
  }
}

export function setSbkAssets(cfg, assets) {
  if (assets === 'all') delete cfg.assets
  else if (assets === false || assets === 'auto' ||
           (Array.isArray(assets) && assets.length && assets.every(name => typeof name === 'string' && name.trim()))) {
    cfg.assets = assets
  } else throw new Error('assets 必须是 false、"auto"、"all" 或非空模块名数组')
}

export function projectSetSbk(root, slug, assets) {
  const rel = 'src/sbk.config.json'
  const cfg = JSON.parse(readProjectFile(root, slug, rel).content)
  setSbkAssets(cfg, assets)
  writeProjectFile(root, slug, rel, JSON.stringify(cfg, null, 2) + '\n')
  return { ok: true, slug, assets, next: ['mmd_check(build=true)'] }
}

export function projectRules(root, slug) {
  const project = loadProject(root, slug)
  return { slug, rules: listRules(project) }
}

export function projectRule(root, slug, name) {
  const project = loadProject(root, slug)
  return readRule(project, String(name || ''))
}

export function projectTestRule(root, slug, name, text, opts = {}) {
  const project = loadProject(root, slug)
  return testRule(project, String(name || ''), text, opts)
}

export function patchProjectRule(root, slug, name, replaceString, opts = {}) {
  const project = loadProject(root, slug)
  return patchRule(project, String(name || ''), replaceString, opts)
}

export function putProjectRule(root, slug, opts = {}) {
  const project = loadProject(root, slug)
  return putRule(project, opts)
}

export function deleteProjectRule(root, slug, name) {
  const project = loadProject(root, slug)
  return deleteRule(project, String(name || ''))
}

export function writeProjectText(root, slug, file, text) {
  const map = {
    persona: { rel: 'src/persona.txt', limit: 10000 },
    beginning: { rel: 'src/beginning.txt', limit: 4000 }
  }
  const spec = map[String(file || '').trim()]
  if (!spec) throw new Error('file 只能是 persona 或 beginning')
  if (typeof text !== 'string') throw new Error('write 需要字符串 text')
  const saved = writeProjectFile(root, slug, spec.rel, text)
  return {
    ok: true,
    slug,
    file: spec.rel,
    chars: text.length,
    limit: spec.limit,
    withinLimit: text.length <= spec.limit,
    bytes: saved.bytes
  }
}

const wbApi = createWorldbookApi({ loadProject, writeProjectFile, contentDataPath, contentSchemaPath })

export const {
  worldbookOverview,
  worldbookRead,
  worldbookPut,
  worldbookPutMany,
  worldbookDelete,
  worldbookSetKeys,
  worldbookLint,
  worldbookIndex,
  worldbookSimulate
} = wbApi

export { publishCatalog, readCardPng }

function readPublishContext(project) {
  const src = path.join(project.dir, 'src')
  const assets = assetMap(project)
  const persona = fs.existsSync(path.join(src, 'persona.txt')) ? readText(path.join(src, 'persona.txt')) : ''
  const beginning = fs.existsSync(path.join(src, 'beginning.txt')) ? readText(path.join(src, 'beginning.txt')) : ''
  let worldbookEntries = []
  let constantWbChars = 0
  try {
    const wb = readJson(path.join(src, 'worldbook.json'))
    worldbookEntries = wb.entries && !Array.isArray(wb.entries)
      ? Object.values(wb.entries)
      : (Array.isArray(wb.entries) ? wb.entries : [])
    for (const e of worldbookEntries) {
      if (e && e.disable !== true && e.constant === true && typeof e.content === 'string') {
        const prob = e.probability === undefined || e.probability === null ? 100 : Number(e.probability)
        if (Number.isFinite(prob) && prob >= 100) constantWbChars += e.content.length
      }
    }
  } catch {}
  const fixedTransmissionChars = persona.length + constantWbChars
  const publishMetrics = {
    fixedTransmissionChars,
    constantWorldbookChars: constantWbChars,
    personaChars: persona.length,
    beginningChars: beginning.length,
    inRange: fixedTransmissionChars >= 2000 && fixedTransmissionChars <= 15000 && beginning.length >= 200
  }
  return { assets, persona, beginning, worldbookEntries, publishMetrics }
}

export function publishGet(root, slug, opts = {}) {
  const project = loadProject(root, slug)
  const ctx = readPublishContext(project)
  const publish = readPublish(project, ctx.assets)
  const validation = validatePublish(project, publish, {
    publish: false,
    persona: ctx.persona,
    beginning: ctx.beginning,
    worldbookEntries: ctx.worldbookEntries,
    assets: ctx.assets
  })
  const out = {
    ok: true,
    slug,
    publish,
    validation,
    publishMetrics: ctx.publishMetrics
  }
  if (opts.includeCatalog !== false) out.catalog = publishCatalog()
  if (opts.includeSheet !== false) out.sheet = formatPublishSheet(publish)
  return out
}

export function publishSet(root, slug, input) {
  const project = loadProject(root, slug)
  const ctx = readPublishContext(project)
  const existing = readPublish(project, ctx.assets)
  const clean = normalizePublish(input, existing.exists && !existing.parseError ? existing : null, ctx.assets)
  const saved = writeProjectFile(root, slug, 'src/publish.json', JSON.stringify(clean, null, 2) + '\n')
  const publish = readPublish(project, ctx.assets)
  const validation = validatePublish(project, publish, {
    publish: false,
    persona: ctx.persona,
    beginning: ctx.beginning,
    worldbookEntries: ctx.worldbookEntries,
    assets: ctx.assets
  })
  return {
    ok: true,
    slug,
    publish,
    validation,
    publishMetrics: ctx.publishMetrics,
    sheet: formatPublishSheet(publish),
    ...saved
  }
}

export function publishCheck(root, slug) {
  const project = loadProject(root, slug)
  const ctx = readPublishContext(project)
  const publish = readPublish(project, ctx.assets)
  const validation = validatePublish(project, publish, {
    publish: true,
    persona: ctx.persona,
    beginning: ctx.beginning,
    worldbookEntries: ctx.worldbookEntries,
    assets: ctx.assets
  })
  const problems = validation.problems.slice()
  const pm = ctx.publishMetrics
  if (pm.fixedTransmissionChars < 2000 || pm.fixedTransmissionChars > 15000) {
    problems.push({
      level: 'error',
      origin: 'project',
      code: 'publish-transmission',
      message: '公开固定传输字符 ' + pm.fixedTransmissionChars + ' / 2000–15000（人设 ' + pm.personaChars + ' + 常驻 100% 世界书 ' + pm.constantWorldbookChars + '）'
    })
  }
  if (pm.beginningChars < 200) {
    problems.push({
      level: 'error',
      origin: 'project',
      code: 'publish-beginning',
      message: '公开开场白 ' + pm.beginningChars + ' / ≥200 字符'
    })
  }
  const errors = problems.filter((p) => p.level === 'error').length
  const warnings = problems.filter((p) => p.level === 'warning').length
  return {
    ok: errors === 0,
    slug,
    publish,
    metrics: validation.metrics,
    publishMetrics: pm,
    errors,
    warnings,
    problems,
    sheet: formatPublishSheet(publish)
  }
}

export function publishUploadCover(root, slug, input) {
  const project = loadProject(root, slug)
  const stored = saveProjectCover(project, input)
  const updated = publishSet(root, slug, { cover: stored.cover })
  return { ...updated, cover: stored.cover, coverBytes: stored.bytes, coverMime: stored.mime }
}

export function publishCoverFile(root, slug) {
  const project = loadProject(root, slug)
  const publish = readPublish(project, assetMap(project))
  if (isLocalCoverPath(publish.cover)) {
    const hit = resolveCoverFile(project, publish.cover)
    if (hit) return hit
  }
  for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']) {
    const hit = resolveCoverFile(project, 'src/cover.' + ext)
    if (hit) return hit
  }
  return null
}

export async function exportCard(root, slug, config = {}, opts = {}) {
  const project = loadProject(root, slug)
  const regexFile = path.join(project.dir, '.mmd', 'regex.json')
  if (opts.build === true || !fs.existsSync(regexFile)) {
    const report = await buildProject(root, slug, config)
    if (!report || report.ok !== true) {
      const first = report && report.errorMessages && report.errorMessages[0]
      throw new Error('导出前构建失败：' + (first || '请先修复 mmd_build 错误'))
    }
  }
  return exportV2Artifacts(project, {
    format: opts.format || 'all',
    coverFile: opts.coverFile || '',
    assets: assetMap(project)
  })
}
