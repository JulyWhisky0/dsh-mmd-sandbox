import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  listProjects, initProject, projectSummary, setSbkAssets, buildProject, checkProject, previewProject, previewInfo,
  treeProject, readProjectFile, writeProjectFile, projectDir,
  readArtwork, saveArtwork, assetGroupsSet, artifactPath, projectRules, projectRule, patchProjectRule,
  contentRead, contentPut, contentSchemaGet, contentSchemaSet,
  publishGet, publishSet, publishCheck, publishUploadCover, publishCoverFile, exportCard,
  hostStyleCatalog, hostStyleGet, hostStyleSet, hostStyleScaffold, validateHostStyleCss
} from '../engine/project.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB = HERE

// ---------- 本地 HTTP 安全边界 ----------
// token 只在 registerWeb 时生成、只存在于内存与浏览器 Cookie 里；不落盘、不写进
// 静态文件。工作台页面通过 Set-Cookie 拿到它，之后所有 API/预览/下载都要求携带。
const TOKEN_COOKIE = 'mmd_token'
const TOKEN_HEADER = 'x-mmd-token'
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1']
const LOOPBACK_HOSTS = new Set(LOCAL_HOSTS)
const PREVIEW_SANDBOX = 'allow-scripts allow-forms allow-modals allow-downloads'
// 预览是不可信内容：sandbox 让 iframe 与顶层窗口都失去同源身份（没有
// allow-same-origin）。default-src 'none' 之后按预览实际需要逐项放开图片/媒体/
// 样式/脚本/字体/连接；任何一项都不要顺手加回 allow-same-origin。
const PREVIEW_CSP = [
  'sandbox ' + PREVIEW_SANDBOX,
  "default-src 'none'",
  'img-src http: https: data: blob:',
  'media-src http: https: data: blob:',
  "style-src 'unsafe-inline' http: https:",
  "script-src 'unsafe-inline' http: https:",
  'font-src http: https: data:',
  'connect-src http: https:'
].join('; ')

// 预览文档在 opaque origin 下访问 localStorage 会抛 SecurityError。这里在响应时
// 注入一个内存 Storage shim（不改磁盘上的 .mmd/preview-inner.html）：同源可用的
// 环境保持原生实现，只有被 sandbox 隔开时才替换成内存版。CSP 的 script-src 已允许
// 这段 inline 脚本。
// 沙盒 iframe 重载会丢失 history.state。仅在显式刷新时短暂借用当前帧名，初始化时即恢复。
function installPreviewStorage() {
  const slot = '__mmdPreviewLocalV1'
  const scope = location.pathname + ':' + (new URLSearchParams(location.search).get('root') || '')
  function memory(name) {
    try { if (window[name]) return null } catch {}
    let data = new Map()
    const api = {
      getItem(key) { return data.get(String(key)) ?? null },
      setItem(key, value) { data.set(String(key), String(value)) },
      removeItem(key) { data.delete(String(key)) },
      clear() { data.clear() },
      key(i) { return Array.from(data.keys())[Number(i)] ?? null },
      get length() { return data.size }
    }
    Object.defineProperty(window, name, { configurable: true, get: () => api })
    if (name === 'localStorage') {
      let saved = window[slot]
      delete window[slot]
      if (window !== parent && window.name.startsWith(slot)) {
        const payload = window.name.slice(slot.length)
        window.name = ''
        try {
          saved = JSON.parse(payload)
          window.name = saved.previous || ''
        } catch {}
      }
      if (saved?.scope === scope && Array.isArray(saved.entries) &&
          saved.entries.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === 'string'))) {
        data = new Map(saved.entries)
      }
      return (snapshotOnly = false) => {
        const entries = Array.from(data)
        if (JSON.stringify(entries).length > 262144) throw new Error('预览偏好超过 256K 字符')
        if (snapshotOnly) return { scope, entries }
        window.name = slot + JSON.stringify({ scope, entries, previous: window.name })
        return true
      }
    }
  }
  const save = memory('localStorage')
  memory('sessionStorage')
  if (save) {
    Object.defineProperty(window, '__mmdSaveForReload', { value: save })
    window.addEventListener('message', event => {
      if (window === parent || event.source !== parent || event.data?.type !== 'mmd-preview-reload') return
      const previous = window.name
      try { save(); location.reload() } catch (err) {
        window.name = previous
        parent.postMessage({ type: 'mmd-preview-reload-error' }, '*')
        console.error('无法保留预览偏好', err.message)
      }
    })
  }
}
const STORAGE_SHIM = '<script data-mmd-storage-shim>(' + installPreviewStorage.toString() + ')();</script>'

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

function realpathOrNull(p) {
  try { return fs.realpathSync(p) } catch { return null }
}

/**
 * Workspace candidates the workbench may show. The host exposes live sessions
 * through the sessions service; each session header carries its cwd. The
 * plugin never stores a machine path of its own. Everything is returned as a
 * realpath so later containment checks cannot be fooled by symlinks.
 */
function liveRoots(ctx, config = {}) {
  const out = []
  const push = (p) => {
    if (typeof p !== 'string' || !p.trim()) return
    const real = realpathOrNull(path.resolve(p.trim()))
    if (real) out.push(real)
  }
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

function isInside(child, parent) {
  const rel = path.relative(parent, child)
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
}

/**
 * ?root= is not a free-form path any more: it must resolve (through realpath)
 * to one of the live workspace roots or a directory below one. Anything else,
 * including C:\Windows or a sibling temp dir, is a 403 without echoing the
 * attempted path back.
 */
function resolveRoot(ctx, config, url) {
  const roots = liveRoots(ctx, config)
  const q = url.searchParams.get('root')
  if (q) {
    const abs = realpathOrNull(path.resolve(q))
    if (!abs || !roots.some((r) => isInside(abs, r))) {
      throw new HttpError(403, '工作区不在允许列表内：请从工作区下拉列表里选择，不要手动输入任意路径。')
    }
    let stat = null
    try { stat = fs.statSync(abs) } catch {}
    if (!stat || !stat.isDirectory()) throw new HttpError(403, '工作区不可用：目标不是目录。')
    return abs
  }
  const withProjects = roots.find((r) => fs.existsSync(path.join(r, 'projects')))
  return withProjects || roots[0] || process.cwd()
}

function bareHost(value) {
  let host = String(value || '').trim().toLowerCase()
  if (!host) return ''
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    if (end > 0) {
      const rest = host.slice(end + 1)
      if (!rest || /^:\d+$/.test(rest)) return host.slice(1, end)
    }
    return host
  }
  const first = host.indexOf(':')
  const last = host.lastIndexOf(':')
  if (first >= 0 && first === last && /^:\d+$/.test(host.slice(first))) return host.slice(0, first)
  return host
}

function readHeader(headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') return String(headers.get(name) || '')
  const direct = headers[name]
  const value = direct !== undefined ? direct : headers[name.toLowerCase()]
  if (Array.isArray(value)) return String(value[0] || '')
  return typeof value === 'string' ? value : ''
}

/**
 * Synchronous DSH WebServer route auth selector (DSH >= 0.2.3).
 * Loopback requests (127.0.0.1 / localhost / ::1) return 'anonymous' so local
 * CDP runs (mmd_ui_test) and loopback tabs reach /mmd while remaining guarded
 * by this handler's Host / Origin / mmd_token checks. Any non-loopback Host
 * returns 'required' to reuse DSH remote authentication.
 */
export function routeAuthPolicy(request) {
  const host = bareHost(readHeader(request && request.headers, 'host'))
  return LOOPBACK_HOSTS.has(host) ? 'anonymous' : 'required'
}

function allowedHostSet(config) {
  const extra = Array.isArray(config.allowedHosts) ? config.allowedHosts : []
  return new Set(LOCAL_HOSTS.concat(extra.map((h) => bareHost(h)).filter(Boolean)))
}

function hostAllowed(req, allowed) {
  return allowed.has(bareHost(req.headers.host))
}

/**
 * A mutating request that carries Origin must be same-origin with the request
 * Host (protocol included). Requests without Origin are allowed: the token and
 * SameSite=Strict cookie are the real protection there, and non-browser clients
 * do not send Origin.
 */
function originAllowed(req) {
  const origin = req.headers.origin
  if (origin === undefined || origin === '') return true
  let parsed = null
  try { parsed = new URL(String(origin)) } catch { return false }
  const secure = Boolean(req.socket && req.socket.encrypted)
  const protocol = secure ? 'https:' : 'http:'
  if (parsed.protocol !== protocol) return false
  if (bareHost(parsed.hostname) !== bareHost(req.headers.host)) return false
  const fallbackPort = secure ? '443' : '80'
  let requestPort = ''
  try { requestPort = new URL(protocol + '//' + String(req.headers.host || '')).port } catch { return false }
  return (parsed.port || fallbackPort) === (requestPort || fallbackPort)
}

function readCookie(req, name) {
  const raw = String(req.headers.cookie || '')
  for (const part of raw.split(';')) {
    const at = part.indexOf('=')
    if (at < 0) continue
    if (part.slice(0, at).trim() !== name) continue
    const value = part.slice(at + 1).trim()
    try { return decodeURIComponent(value) } catch { return value }
  }
  return ''
}

// 常量时间比较；长度不同直接失败（timingSafeEqual 要求等长 Buffer）。
function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''))
  const right = Buffer.from(String(b || ''))
  if (!left.length || left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

function authorized(req, token, url) {
  const header = req.headers[TOKEN_HEADER]
  const cookie = readCookie(req, TOKEN_COOKIE)
  const query = url && typeof url.searchParams.get === 'function' ? url.searchParams.get('token') : ''
  // 任一口令匹配即可：错误 header 不应压过正确 Cookie。查询参数只用于
  // iframe 导航/下载这类无法附加请求头的 GET。
  return [header, cookie, query].some((offered) => typeof offered === 'string' && offered && safeEqual(offered, token))
}

function tokenCookie(token) {
  return TOKEN_COOKIE + '=' + token + '; Path=/mmd; HttpOnly; SameSite=Strict'
}

// 4xx 消息里不出现本机绝对路径。成功响应不受影响。
function scrubPathText(value) {
  return String(value == null ? '' : value)
    .replace(/[A-Za-z]:[\\/][^\s"'<>|]*/g, '[本机路径]')
    .replace(/(^|[\s"'([=])\/(?:Users|home|root|tmp|var|etc|opt|private|mnt|Volumes)\/[^\s"')\]]*/g, '$1[本机路径]')
    .replace(/\\\\[^\s"'<>|]+/g, '[本机路径]')
}

function scrubProblems(problems) {
  return (Array.isArray(problems) ? problems : []).slice(0, 50).map((p) => {
    const row = {
      level: p && (p.level === 'warning' || p.level === 'warn') ? 'warning' : 'error',
      code: String(p && p.code || 'build-failed'),
      message: scrubPathText(p && p.message)
    }
    if (p && p.origin) row.origin = String(p.origin)
    if (p && p.rule) row.rule = String(p.rule)
    if (p && Number.isInteger(p.line)) row.line = p.line
    return row
  })
}

function isBuildFailure(error) {
  if (!error) return false
  if (error.code === 'build-failed') return true
  return Array.isArray(error.problems) && error.problems.some((p) => p && p.level === 'error')
}

function sendJson(res, status, value) {
  if (res.headersSent) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  })
  res.end(JSON.stringify(value))
}

function readJsonBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      try { req.resume() } catch {}
      reject(error)
    }
    const declared = Number(req.headers['content-length'] || 0)
    const hasBody = declared > 0 || Boolean(req.headers['transfer-encoding'])
    if (hasBody) {
      const type = String(req.headers['content-type'] || '')
      if (!/^application\/json\b/i.test(type)) return fail(new HttpError(415, '请求体必须是 application/json'))
      if (declared > limit) return fail(new HttpError(413, '请求体过大（上限 ' + Math.round(limit / 1024 / 1024) + ' MB）'))
    }
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) return fail(new HttpError(413, '请求体过大（上限 ' + Math.round(limit / 1024 / 1024) + ' MB）'))
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      if (!hasBody || !size) return resolve({})
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
      catch (e) { reject(new HttpError(400, 'JSON 解析失败：' + e.message)) }
    })
    req.on('error', () => fail(new HttpError(400, '读取请求体失败')))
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
  res.writeHead(200, {
    'content-type': mime(file),
    'content-length': st.size,
    'cache-control': cache,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  })
  fs.createReadStream(file).pipe(res)
}

/**
 * The workbench shell is the only unauthenticated page. Serve it with the
 * per-registration token embedded so subresources and API calls work even when
 * the shell is a third-party iframe (DSH desktop uses the dsh-app:// scheme;
 * a SameSite=Strict cookie is not sent there). Static assets stay token-gated:
 * the injected URLs carry the same token in the query string.
 */
function serveWorkbenchJs(res, file, token) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return }
  const q = '?token=' + encodeURIComponent(token)
  const raw = fs.readFileSync(file, 'utf8')
  const code = raw.replace(/(from\s+['"])(\.\.?\/[a-z0-9_/-]+\.js)(['"])/g, '$1$2' + q + '$3')
  const body = Buffer.from(code, 'utf8')
  res.writeHead(200, {
    'content-type': 'text/javascript; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  })
  res.end(body)
}

function serveWorkbench(res, token, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return }
  let html = fs.readFileSync(file, 'utf8')
  const q = '?token=' + encodeURIComponent(token)
  html = html.replace('href="/mmd/app.css"', 'href="/mmd/app.css' + q + '"')
  html = html.replace('src="/mmd/app.js"', 'src="/mmd/app.js' + q + '"')
  html = html.replace('</head>', '<script>window.__MMD_TOKEN__=' + JSON.stringify(token) + '</script></head>')
  const body = Buffer.from(html, 'utf8')
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  })
  res.end(body)
}

function injectPreviewShim(html) {
  const text = String(html || '')
  if (text.includes('data-mmd-storage-shim')) return text
  const script = text.search(/<script\b/i)
  if (script >= 0) return text.slice(0, script) + STORAGE_SHIM + '\n' + text.slice(script)
  const head = text.match(/<head\b[^>]*>/i)
  if (head) {
    const at = head.index + head[0].length
    return text.slice(0, at) + '\n' + STORAGE_SHIM + text.slice(at)
  }
  return STORAGE_SHIM + '\n' + text
}

function previewHeaders(bytes) {
  return {
    'content-type': 'text/html; charset=utf-8',
    'content-length': bytes,
    'cache-control': 'no-store',
    'content-security-policy': PREVIEW_CSP,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  }
}

export function registerWeb(ctx, config = {}) {
  // 每次注册一个随机 token；不写日志、不落盘。浏览器通过 /mmd/ 的 Set-Cookie
  // 拿到它，测试/非浏览器客户端用 x-mmd-token 头。
  const token = crypto.randomBytes(32).toString('hex')
  const allowedHosts = allowedHostSet(config)
  // Remember the origin of the last request that passed the Host check so MCP
  // tools can open the preview without requiring DSH_WEB_URL. A configured
  // baseUrl still wins; this is only a same-process convenience.
  let lastOrigin = ''
  const getBaseUrl = () => {
    const configured = String((config && config.baseUrl) || process.env.DSH_WEB_URL || '').trim()
    if (configured) return configured.replace(/\/+$/, '')
    return lastOrigin
  }
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/mmd',
    auth: routeAuthPolicy,
    handler: async (req, res) => {
      const requestId = crypto.randomUUID()
      const url = new URL(req.url || '/', 'http://mmd.local')
      const pathname = url.pathname
      try {
        // 1. Host 先于一切路由（含静态资源）校验，挡住 DNS rebinding。
        if (!hostAllowed(req, allowedHosts)) {
          return sendJson(res, 403, { error: 'Host 不被允许：只接受本机回环地址', requestId })
        }
        if (req.headers.host) {
          const scheme = req.socket && req.socket.encrypted ? 'https://' : 'http://'
          lastOrigin = scheme + req.headers.host
        }
        // 2. 带 Origin 的写请求必须同源；没有 Origin 的非浏览器请求由 token 保护。
        if (MUTATING.has(req.method) && !originAllowed(req)) {
          return sendJson(res, 403, { error: 'Origin 与请求 Host 不同源', requestId })
        }

        // 3. 工作台外壳是唯一不要求 token 的入口：它的响应负责下发 Cookie。
        if (pathname === '/mmd' || pathname === '/mmd/') {
          res.setHeader('set-cookie', tokenCookie(token))
          return serveWorkbench(res, token, path.join(WEB, 'app.html'))
        }

        // 4. 静态资源、API、预览、下载都必须带 token（Cookie 或 x-mmd-token）。
        if (!authorized(req, token, url)) {
          return sendJson(res, 401, { error: '缺少或错误的访问令牌：请从 /mmd/ 打开工作台', requestId })
        }

        if (pathname === '/mmd/app.css') return serveFile(res, path.join(WEB, 'app.css'))
        if (pathname === '/mmd/app.js') return serveWorkbenchJs(res, path.join(WEB, 'app.js'), token)
        if (/^\/mmd\/modules\/[a-z0-9-]+\.js$/.test(pathname)) {
          const modName = pathname.slice('/mmd/modules/'.length)
          return serveWorkbenchJs(res, path.join(WEB, 'modules', modName), token)
        }

        if (pathname === '/mmd/api/roots') {
          return sendJson(res, 200, { roots: liveRoots(ctx, config), default: resolveRoot(ctx, config, url) })
        }

        const root = resolveRoot(ctx, config, url)
        let m

        if (pathname === '/mmd/api/projects') {
          if (req.method === 'POST') {
            const b = await readJsonBody(req)
            try {
              const created = initProject(root, b || {})
              return sendJson(res, 200, created)
            } catch (error) {
              throw new HttpError(400, String(error && error.message || error))
            }
          }
          if (req.method === 'GET') {
            const projects = listProjects(root).map((p) => {
              try { const s = projectSummary(root, p.slug); return { slug: s.slug, name: s.name, version: s.version, status: s.status, summary: s.summary, accent: s.accent, built: s.built, worldbook: s.worldbook.count, content: s.content, rules: s.config.rules } }
              catch (e) { return { slug: p.slug, name: p.name || p.slug, error: scrubPathText(e.message) } }
            })
            return sendJson(res, 200, { projects, root })
          }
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
          if (action === 'sbk-config') {
            if (req.method === 'GET') {
              const raw = readProjectFile(root, slug, 'src/sbk.config.json')
              return sendJson(res, 200, { ok: true, slug, config: JSON.parse(raw.content) })
            }
            if (req.method === 'POST') {
              const b = await readJsonBody(req)
              try {
                const raw = readProjectFile(root, slug, 'src/sbk.config.json')
                const cfg = JSON.parse(raw.content)
                if (b.modes && typeof b.modes === 'object') {
                  cfg.modes = {
                    status: b.modes.status !== false,
                    chrome: b.modes.chrome !== false,
                    pinned: b.modes.pinned === true,
                    choices: b.modes.choices === true
                  }
                }
                if (b.statusRenderer === 'sbk' || b.statusRenderer === 'custom') {
                  if (b.statusRenderer === 'sbk') delete cfg.statusRenderer
                  else cfg.statusRenderer = 'custom'
                }
                if (b.assets !== undefined) setSbkAssets(cfg, b.assets)
                if (b.schema && typeof b.schema === 'object') {
                  cfg.schema = { ...(cfg.schema || {}), collapsible: b.schema.collapsible === true, collapsed: b.schema.collapsed === true }
                  if (!cfg.schema.collapsible) delete cfg.schema.collapsible
                  if (!cfg.schema.collapsed) delete cfg.schema.collapsed
                }
                if (b.choices && typeof b.choices === 'object') {
                  cfg.choices = { ...cfg.choices }
                  const { tag, title, layout, sendMode, collapsible } = b.choices
                  if (tag !== undefined) cfg.choices.tag = String(tag || '选项').trim() || '选项'
                  if (title !== undefined) cfg.choices.title = String(title || '').trim()
                  if (layout !== undefined) cfg.choices.layout = layout === 'grid' ? 'grid' : 'list'
                  if (sendMode !== undefined) cfg.choices.sendMode = ['confirm', 'append'].includes(sendMode) ? sendMode : 'draft'
                  if (collapsible !== undefined) cfg.choices.collapsible = collapsible === true
                  if (!cfg.choices.title) delete cfg.choices.title
                  if (!cfg.choices.collapsible) delete cfg.choices.collapsible
                }
                const saved = writeProjectFile(root, slug, 'src/sbk.config.json', JSON.stringify(cfg, null, 2) + '\n')
                return sendJson(res, 200, { ok: true, slug, config: cfg, ...saved })
              } catch (error) {
                throw new HttpError(400, String(error && error.message || error))
              }
            }
          }
          if (action === 'host-styles') {
            if (req.method === 'GET') {
              return sendJson(res, 200, hostStyleGet(root, slug, { file: url.searchParams.get('file') || undefined, includeCatalog: true }))
            }
            if (req.method === 'POST') {
              const b = await readJsonBody(req)
              try {
                if (b.mode === 'scaffold') {
                  return sendJson(res, 200, hostStyleScaffold(root, slug, {
                    file: b.file,
                    preset: b.preset || 'all',
                    attach: b.attach !== false,
                    overwrite: b.overwrite !== false,
                    dryRun: b.dryRun === true,
                    includeCatalog: true
                  }))
                }
                if (b.mode === 'validate') {
                  return sendJson(res, 200, validateHostStyleCss(String(b.css || ''), { strictHostOnly: true }))
                }
                return sendJson(res, 200, hostStyleSet(root, slug, {
                  file: b.file,
                  css: b.css,
                  enabled: b.enabled,
                  strict: b.strict === true,
                  includeCatalog: true
                }))
              } catch (error) {
                throw new HttpError(400, String(error && error.message || error))
              }
            }
          }
          if (action === 'artwork' && req.method === 'GET') return sendJson(res, 200, readArtwork(root, slug))
          if (action === 'artwork' && req.method === 'POST') {
            const b = await readJsonBody(req, 24 * 1024 * 1024)
            const saved = saveArtwork(root, slug, b.items, b.groups)
            return sendJson(res, 200, { ok: true, ...saved, artwork: readArtwork(root, slug) })
          }
          if (action === 'artwork-groups' && req.method === 'POST') {
            const b = await readJsonBody(req)
            try { return sendJson(res, 200, assetGroupsSet(root, slug, b.groups)) }
            catch (error) { throw new HttpError(400, String(error && error.message || error)) }
          }
          if (action === 'publish') {
            if (req.method === 'GET') {
              const mode = url.searchParams.get('check')
              if (mode === '1' || mode === 'true') return sendJson(res, 200, publishCheck(root, slug))
              return sendJson(res, 200, publishGet(root, slug))
            }
            if (req.method === 'POST') {
              const b = await readJsonBody(req)
              try { return sendJson(res, 200, publishSet(root, slug, b)) }
              catch (error) { throw new HttpError(400, String(error && error.message || error)) }
            }
          }
          if (action === 'cover') {
            if (req.method === 'GET') {
              const hit = publishCoverFile(root, slug)
              if (!hit) return sendJson(res, 404, { error: '该项目还没有上传本地封面' })
              return serveFile(res, hit.file, 'no-store')
            }
            if (req.method === 'POST') {
              const b = await readJsonBody(req, 16 * 1024 * 1024)
              try { return sendJson(res, 200, publishUploadCover(root, slug, b)) }
              catch (error) { throw new HttpError(400, String(error && error.message || error)) }
            }
          }
          if (action === 'export' && req.method === 'POST') {
            const b = await readJsonBody(req)
            try {
              return sendJson(res, 200, await exportCard(root, slug, config, {
                format: b.format || 'all',
                build: b.build === true
              }))
            } catch (error) {
              if (isBuildFailure(error)) throw error
              throw new HttpError(400, String(error && error.message || error))
            }
          }
          if (action === 'build' && req.method === 'POST') {
            const r = await buildProject(root, slug, config)
            return sendJson(res, 200, r)
          }
          if (action === 'check' && req.method === 'POST') {
            const b = await readJsonBody(req)
            return sendJson(res, 200, await checkProject(root, slug, config, { build: b.build === true, publish: b.publish === true }))
          }
          if (action === 'preview') {
            if (req.method === 'GET') return sendJson(res, 200, previewInfo(root, slug))
            if (req.method === 'POST') {
              const b = await readJsonBody(req)
              // previewProject 在重建失败时抛 code='build-failed' + problems；
              // 统一由外层 catch 转成 409，而不是伪装成 200 或 500。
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
            const b = await readJsonBody(req, 24 * 1024 * 1024)
            const project = projectSummary(root, slug)
            if (!project.content) return sendJson(res, 400, { error: '该项目没有内容数据' })
            if (project.content.mode !== 'schema') return sendJson(res, 400, { error: '项目内容库缺少 content.schema；当前插件只支持 schema 内容库' })
            const content = b.data || b.content
            if (!content) return sendJson(res, 400, { error: '缺少 data' })
            const saved = contentPut(root, slug, content)
            return sendJson(res, 200, { ok: true, ...saved, content: contentRead(root, slug, { full: true }) })
          }
          if (action === 'content-schema' && req.method === 'GET') return sendJson(res, 200, contentSchemaGet(root, slug))
          if (action === 'content-schema' && req.method === 'POST') {
            const b = await readJsonBody(req, 24 * 1024 * 1024)
            if (!b.schema) return sendJson(res, 400, { error: '缺少 schema' })
            return sendJson(res, 200, contentSchemaSet(root, slug, b.schema))
          }
          return sendJson(res, 404, { error: '未知接口：' + pathname })
        }

        if ((m = pathname.match(/^\/mmd\/download\/([a-z0-9-]+)\/([a-z0-9.-]+)$/))) {
          const artifact = artifactPath(root, m[1], m[2])
          res.writeHead(200, {
            'content-type': mime(artifact.file),
            'content-disposition': 'attachment; filename="' + m[2] + '"',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff'
          })
          return fs.createReadStream(artifact.file).pipe(res)
        }

        if ((m = pathname.match(/^\/mmd\/preview\/([a-z0-9-]+)\/?$/))) {
          let dir = null
          try { dir = projectDir(root, m[1]) } catch {}
          if (!dir) return sendJson(res, 404, { error: '还没有预览：先在项目页点「预览」' })
          const buildFile = path.join(dir, '.mmd', 'build.json')
          if (fs.existsSync(buildFile)) {
            try {
              const buildState = JSON.parse(fs.readFileSync(buildFile, 'utf8'))
              if (buildState && buildState.ok === false) {
                const problems = scrubProblems(buildState.problems)
                const count = problems.filter((p) => p.level === 'error').length
                return sendJson(res, 409, {
                  ok: false,
                  error: '最近一次构建失败，预览不可用（' + count + ' 项错误）',
                  problems,
                  requestId
                })
              }
            } catch {}
          }
          const file = path.join(dir, '.mmd', 'preview-inner.html')
          if (!fs.existsSync(file)) return sendJson(res, 404, { error: '还没有预览：先在项目页点「预览」' })
          const html = injectPreviewShim(fs.readFileSync(file, 'utf8'))
          const body = Buffer.from(html, 'utf8')
          res.writeHead(200, previewHeaders(body.length))
          return res.end(body)
        }

        return sendJson(res, 404, { error: 'not found' })
      } catch (e) {
        if (res.headersSent) { try { res.destroy() } catch {} ; return }
        if (e instanceof HttpError) return sendJson(res, e.status, { error: scrubPathText(e.message), requestId })
        if (e && Number.isInteger(e.status) && e.status >= 400 && e.status < 500) {
          return sendJson(res, e.status, { error: scrubPathText(e.message), requestId })
        }
        if (isBuildFailure(e)) {
          const problems = scrubProblems(e.problems)
          const count = problems.filter((p) => p.level === 'error').length
          return sendJson(res, 409, {
            ok: false,
            error: '构建失败，操作未完成（' + count + ' 项错误）',
            problems,
            requestId
          })
        }
        // 500 只回 requestId，不回 e.message / 堆栈 / 绝对路径；细节进服务端日志。
        console.error('[dsh-mmd-sandbox] ' + requestId + ' ' + req.method + ' ' + pathname + ' ' + (e && e.stack || e))
        return sendJson(res, 500, { error: '内部错误', requestId })
      }
    }
  }), 'dsh-mmd-sandbox: /mmd routes')
  return { getBaseUrl }
}
