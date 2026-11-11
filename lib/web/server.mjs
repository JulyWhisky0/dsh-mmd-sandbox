import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkContent } from '../engine/content.mjs'
import {
  listProjects, projectSummary, buildProject, checkProject, previewProject, previewInfo,
  treeProject, readProjectFile, writeProjectFile, projectDir,
  readArtwork, saveArtwork, artifactPath, projectRules, projectRule, patchProjectRule,
  contentRead, contentPut, contentSchemaGet, contentSchemaSet,
  contentMigrationPreview, contentMigrate
} from '../engine/project.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB = HERE

/**
 * Workspace candidates the workbench may show. The host exposes live sessions
 * through the sessions service; each session header carries its cwd. The
 * plugin never stores a machine path of its own.
 */
function liveRoots(ctx, config = {}) {
  const out = []
  const push = (p) => { if (typeof p === 'string' && p.trim()) out.push(path.resolve(p.trim())) }
  push(config.root)
  try {
    const sessions = ctx.get('sessions')
    if (sessions && typeof sessions.list === 'function') {
      for (const s of sessions.list()) push(s && s.header && s.header.cwd)
    }
  } catch {}
  push(process.cwd())
  return [...new Set(out)].filter((p) => {
    try { return fs.statSync(p).isDirectory() } catch { return false }
  })
}

function resolveRoot(ctx, config, url) {
  const q = url.searchParams.get('root')
  if (q) {
    const abs = path.resolve(q)
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('工作区不存在：' + abs)
    return abs
  }
  const roots = liveRoots(ctx, config)
  return roots.find((r) => fs.existsSync(path.join(r, 'projects'))) || roots[0] || process.cwd()
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

function readJsonBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (d) => {
      size += d.length
      if (size > limit) { reject(new Error('请求体过大')); req.destroy(); return }
      chunks.push(d)
    })
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) }
      catch (e) { reject(new Error('JSON 解析失败：' + e.message)) }
    })
    req.on('error', reject)
  })
}

function mime(file) {
  const ext = path.extname(file).toLowerCase()
  return ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
    '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8' })[ext] || 'application/octet-stream'
}

function serveFile(res, file, cache = 'no-cache') {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return }
  const st = fs.statSync(file)
  res.writeHead(200, { 'content-type': mime(file), 'content-length': st.size, 'cache-control': cache })
  fs.createReadStream(file).pipe(res)
}

export function registerWeb(ctx, config = {}) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/mmd',
    handler: async (req, res) => {
      const url = new URL(req.url || '/', 'http://mmd.local')
      const pathname = url.pathname
      try {
        if (pathname === '/mmd' || pathname === '/mmd/') return serveFile(res, path.join(WEB, 'app.html'))
        if (pathname === '/mmd/app.css') return serveFile(res, path.join(WEB, 'app.css'))
        if (pathname === '/mmd/app.js') return serveFile(res, path.join(WEB, 'app.js'))

        if (pathname === '/mmd/api/roots') return sendJson(res, 200, { roots: liveRoots(ctx, config), default: resolveRoot(ctx, config, url) })

        const root = resolveRoot(ctx, config, url)
        let m

        if (pathname === '/mmd/api/projects') {
          const projects = listProjects(root).map((p) => {
            try { const s = projectSummary(root, p.slug); return { slug: s.slug, name: s.name, version: s.version, status: s.status, summary: s.summary, accent: s.accent, built: s.built, worldbook: s.worldbook.count, content: s.content, rules: s.config.rules } }
            catch (e) { return { slug: p.slug, name: p.name || p.slug, error: e.message } }
          })
          return sendJson(res, 200, { projects, root })
        }

        if (pathname === '/mmd/api/project' || pathname.startsWith('/mmd/api/project/')) {
          const rest = pathname.slice('/mmd/api/project'.length).replace(/^\//, '')
          const [slug, action] = rest.split('/')
          if (!slug) return sendJson(res, 400, { error: '缺少项目 slug' })
          if (!action && req.method === 'GET') return sendJson(res, 200, projectSummary(root, slug))
          if (action === 'file') {
            if (req.method === 'GET') {
              try { return sendJson(res, 200, readProjectFile(root, slug, url.searchParams.get('path') || '')) }
              catch (error) {
                if (/文件不存在/.test(String(error.message || error))) return sendJson(res, 404, { error: error.message })
                throw error
              }
            }
            if (req.method === 'POST') { const b = await readJsonBody(req); return sendJson(res, 200, { ok: true, ...writeProjectFile(root, slug, b.path, b.content) }) }
          }
          if (action === 'tree' && req.method === 'GET') return sendJson(res, 200, { tree: treeProject(root, slug, url.searchParams.get('path') || '') })
          if (action === 'rules' && req.method === 'GET') return sendJson(res, 200, projectRules(root, slug))
          if (action === 'rule') {
            if (req.method === 'GET') return sendJson(res, 200, projectRule(root, slug, url.searchParams.get('name') || ''))
            if (req.method === 'POST') {
              const b = await readJsonBody(req)
              return sendJson(res, 200, patchProjectRule(root, slug, b.name, b.replaceString, { allowBroken: b.allowBroken === true }))
            }
          }
          if (action === 'artwork' && req.method === 'GET') return sendJson(res, 200, readArtwork(root, slug))
          if (action === 'artwork' && req.method === 'POST') {
            const b = await readJsonBody(req, 24 * 1024 * 1024)
            const saved = saveArtwork(root, slug, b.items)
            return sendJson(res, 200, { ok: true, ...saved, artwork: readArtwork(root, slug) })
          }
          if (action === 'build' && req.method === 'POST') {
            const r = await buildProject(root, slug, config)
            return sendJson(res, 200, r)
          }
          if (action === 'check' && req.method === 'POST') {
            const b = await readJsonBody(req)
            return sendJson(res, 200, await checkProject(root, slug, config, { build: b.build === true }))
          }
          if (action === 'preview') {
            if (req.method === 'GET') return sendJson(res, 200, previewInfo(root, slug))
            if (req.method === 'POST') {
              const b = await readJsonBody(req).catch(() => ({}))
              return sendJson(res, 200, await previewProject(root, slug, config, { force: b.force === true }))
            }
          }
          if (action === 'worldbook' && req.method === 'POST') {
            const b = await readJsonBody(req)
            const text = JSON.stringify(b.worldbook, null, 2) + '\n'
            return sendJson(res, 200, { ok: true, ...writeProjectFile(root, slug, 'src/worldbook.json', text) })
          }
          if (action === 'content' && req.method === 'GET') {
            const project = projectSummary(root, slug)
            if (!project.content) return sendJson(res, 400, { error: '该项目没有内容数据' })
            return sendJson(res, 200, contentRead(root, slug, { full: true }))
          }
          if (action === 'content' && req.method === 'POST') {
            const b = await readJsonBody(req)
            const project = projectSummary(root, slug)
            if (!project.content) return sendJson(res, 400, { error: '该项目没有内容数据' })
            if (project.content.mode === 'schema') {
              const content = b.data || b.content
              if (!content) return sendJson(res, 400, { error: '缺少 data' })
              const saved = contentPut(root, slug, content)
              return sendJson(res, 200, { ok: true, ...saved, content: contentRead(root, slug, { full: true }) })
            }
            const bad = checkContent(b.content)
            if (bad.length) return sendJson(res, 400, { error: '内容数据校验失败：\n' + bad.join('\n') })
            const rel = 'src/' + project.content.file
            const text = JSON.stringify(b.content, null, 2) + '\n'
            return sendJson(res, 200, { ok: true, ...writeProjectFile(root, slug, rel, text) })
          }
          if (action === 'content-schema' && req.method === 'GET') return sendJson(res, 200, contentSchemaGet(root, slug))
          if (action === 'content-schema' && req.method === 'POST') {
            const b = await readJsonBody(req)
            if (!b.schema) return sendJson(res, 400, { error: '缺少 schema' })
            return sendJson(res, 200, contentSchemaSet(root, slug, b.schema))
          }
          if (action === 'content-migrate' && req.method === 'GET') return sendJson(res, 200, contentMigrationPreview(root, slug))
          if (action === 'content-migrate' && req.method === 'POST') {
            const b = await readJsonBody(req).catch(() => ({}))
            return sendJson(res, 200, contentMigrate(root, slug, { activate: b.activate === true }))
          }
          return sendJson(res, 404, { error: '未知接口：' + pathname })
        }

        if ((m = pathname.match(/^\/mmd\/download\/([a-z0-9-]+)\/([a-z0-9.]+)$/))) {
          const artifact = artifactPath(root, m[1], m[2])
          const type = m[2].endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8'
          res.writeHead(200, { 'content-type': type, 'content-disposition': 'attachment; filename="' + m[2] + '"', 'cache-control': 'no-store' })
          return fs.createReadStream(artifact.file).pipe(res)
        }

        if ((m = pathname.match(/^\/mmd\/preview\/([a-z0-9-]+)\/?$/))) {
          const file = path.join(projectDir(root, m[1]), '.mmd', 'preview-inner.html')
          if (!fs.existsSync(file)) return sendJson(res, 404, { error: '还没有预览：先在项目页点「预览」' })
          return serveFile(res, file, 'no-cache')
        }

        return sendJson(res, 404, { error: 'not found' })
      } catch (e) {
        return sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
      }
    }
  }), 'dsh-mmd-sandbox: /mmd routes')
}
