import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { registerWeb, routeAuthPolicy } from '../lib/web/server.mjs'
import { initProject } from '../lib/engine/project.mjs'

// 一个真实的本机 HTTP 服务：registerWeb 只需要 ctx.effect / ctx.get /
// ctx.webServer.register 三个接口，这里用最小 fake 捕获 handler。
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-web-test-'))
const demoDir = path.join(root, 'projects', 'demo')
const previewFile = path.join(demoDir, '.mmd', 'preview-inner.html')
const previewHtml = '<!doctype html><html><head><meta charset="utf-8"><title>preview</title></head>' +
  '<body><p id="marker">preview-body</p>' +
  '<script>window.__preview_ok = true; try { localStorage.setItem("k", "v") } catch (e) { window.__storage_error = String(e) }</script>' +
  '</body></html>'

fs.mkdirSync(demoDir, { recursive: true })
fs.writeFileSync(path.join(demoDir, 'project.json'), JSON.stringify({ name: 'Demo', build: { presets: [] } }, null, 2) + '\n')
fs.mkdirSync(path.dirname(previewFile), { recursive: true })
fs.writeFileSync(previewFile, previewHtml)

let server = null
let port = 0
let token = ''
let shellHtml = ''
let cookie = ''
let webApi = null
let registeredRoute = null
const savedWebUrl = process.env.DSH_WEB_URL

function fakeCtx() {
  const box = { handler: null, route: null }
  return {
    box,
    ctx: {
      effect(fn) { fn() },
      get() { return null },
      webServer: { register(def) { box.route = def; box.handler = def.handler; return () => {} } }
    }
  }
}

async function request(pathname, options = {}) {
  const { method = 'GET', headers = {}, body } = options
  const payload = body === undefined ? null : (Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)))
  const finalHeaders = { ...headers }
  if (payload) finalHeaders['content-length'] = String(payload.length)
  const response = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: finalHeaders }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
  let json = null
  try { json = JSON.parse(response.text) } catch {}
  return { ...response, json }
}

before(async () => {
  // Isolate the last-request Host fallback from the host process environment.
  delete process.env.DSH_WEB_URL
  const { ctx, box } = fakeCtx()
  webApi = registerWeb(ctx, { root })
  registeredRoute = box.route
  server = http.createServer((req, res) => {
    Promise.resolve(box.handler(req, res)).catch((error) => {
      if (!res.headersSent) { res.writeHead(500); res.end('test handler failed') }
      else { try { res.destroy() } catch {} }
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = server.address().port
  const shell = await request('/mmd/')
  assert.equal(shell.status, 200)
  const line = (shell.headers['set-cookie'] || []).find((value) => value.startsWith('mmd_token=')) || ''
  const match = line.match(/mmd_token=([a-f0-9]+)/)
  assert.ok(match, '工作台页面必须下发 mmd_token Cookie')
  token = match[1]
  shellHtml = shell.text
  cookie = 'mmd_token=' + token
})

after(async () => {
  if (savedWebUrl === undefined) delete process.env.DSH_WEB_URL
  else process.env.DSH_WEB_URL = savedWebUrl
  if (server) await new Promise((resolve) => server.close(resolve))
  try { fs.rmSync(root, { recursive: true, force: true }) } catch {}
})

test('GET /mmd/ 下发 HttpOnly SameSite=Strict 的随机 token', async () => {
  const r = await request('/mmd/')
  assert.equal(r.status, 200)
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8')
  assert.match(r.text, /<title>MMD 沙盒工作台<\/title>/)
  const cookies = r.headers['set-cookie'] || []
  assert.ok(cookies.length === 1, '只下发一个 Cookie')
  const line = cookies[0]
  assert.match(line, /^mmd_token=[a-f0-9]{64};/)
  assert.match(line, /Path=\/mmd/)
  assert.match(line, /HttpOnly/)
  assert.match(line, /SameSite=Strict/)
  assert.doesNotMatch(line, /Secure/)
  assert.equal(line.match(/mmd_token=([a-f0-9]+)/)[1].length, 64)
  // 工作台壳是唯一免 token 的页面；token 注入进去，第三方 iframe 不依赖 Cookie。
  assert.match(shellHtml, /window\.__MMD_TOKEN__="/)
  assert.match(shellHtml, /href="\/mmd\/app\.css\?token=[a-f0-9]{64}"/)
  assert.match(shellHtml, /src="\/mmd\/app\.js\?token=[a-f0-9]{64}"/)
})

test('工作台壳提供页签语义、状态播报、弹层焦点与预览 sandbox 边界', () => {
  const html = fs.readFileSync(new URL('../lib/web/app.html', import.meta.url), 'utf8')
  const modDir = new URL('../lib/web/modules/', import.meta.url)
  const js = [
    fs.readFileSync(new URL('../lib/web/app.js', import.meta.url), 'utf8'),
    ...fs.readdirSync(modDir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(new URL(f, modDir), 'utf8'))
  ].join('\n')

  assert.match(html, /<script type="module" src="\/mmd\/app\.js"><\/script>/)
  assert.match(html, /id="pv-vp-desktop"/)
  assert.match(html, /id="pv-vp-mobile"/)
  assert.match(html, /<nav[^>]+role="tablist"/)
  assert.equal((html.match(/role="tab"/g) || []).length, 9)
  assert.equal((html.match(/aria-selected="true"/g) || []).length, 1)
  assert.equal((html.match(/aria-selected="false"/g) || []).length, 8)
  assert.match(html, /id="status"[^>]+role="status"[^>]+aria-live="polite"/)
  assert.match(html, /id="toast"[^>]+role="status"[^>]+aria-live="polite"/)

  assert.match(html, /id="modal"[^>]+role="dialog"[^>]+aria-modal="true"/)
  assert.match(html, /id="preview-overlay"[^>]+role="dialog"[^>]+aria-modal="true"/)
  assert.match(html, /id="modal-close"[^>]+aria-label="关闭对话框"/)
  assert.match(html, /id="pv-close"[^>]+aria-label="关闭预览"/)
  assert.match(html, /id="pv-open"[^>]+disabled/)

  const iframe = (html.match(/<iframe[^>]+id="pv-frame"[^>]*>/) || [])[0] || ''
  assert.match(iframe, /sandbox="allow-scripts allow-forms allow-modals allow-downloads"/)
  assert.doesNotMatch(iframe, /allow-same-origin/)

  for (const name of ['boot', 'switchRoot', 'viewState', 'syncActionButtons', 'trapDialogFocus']) {
    assert.match(js, new RegExp('function ' + name + '\\('))
  }
  assert.match(js, /viewSeq/)
  assert.match(js, /previewReturnFocus/)
})

test('API 必须带 token：缺 token 401，Cookie / x-mmd-token / query 均可用', async () => {
  const missing = await request('/mmd/api/roots')
  assert.equal(missing.status, 401)
  assert.ok(missing.json && missing.json.error)

  const viaCookie = await request('/mmd/api/roots', { headers: { cookie } })
  assert.equal(viaCookie.status, 200)
  assert.ok(viaCookie.json.roots.includes(fs.realpathSync(root)))
  assert.equal(viaCookie.json.default, fs.realpathSync(root))

  const viaHeader = await request('/mmd/api/roots', { headers: { 'x-mmd-token': token } })
  assert.equal(viaHeader.status, 200)

  // Modular frontend JS files are token-gated and rewrite relative imports with ?token=
  const noTokMod = await request('/mmd/modules/core.js')
  assert.equal(noTokMod.status, 401)
  const appJs = await request('/mmd/app.js?token=' + token)
  assert.equal(appJs.status, 200)
  assert.match(appJs.text, /from '\.\/modules\/core\.js\?token=[a-f0-9]{64}'/)
  const coreJs = await request('/mmd/modules/core.js?token=' + token)
  assert.equal(coreJs.status, 200)
  assert.match(coreJs.text, /export const app/)

  const wrong = await request('/mmd/api/roots', { headers: { 'x-mmd-token': 'f'.repeat(64) } })
  assert.equal(wrong.status, 401)

  const shortToken = await request('/mmd/api/roots', { headers: { 'x-mmd-token': 'abc' } })
  assert.equal(shortToken.status, 401)

  const staticNoToken = await request('/mmd/app.js')
  assert.equal(staticNoToken.status, 401)
  const staticWithCookie = await request('/mmd/app.js', { headers: { cookie } })
  assert.equal(staticWithCookie.status, 200)
  const staticWithQuery = await request('/mmd/app.js?token=' + token)
  assert.equal(staticWithQuery.status, 200)
  // 任一凭据正确即可；错误的 header 不应压过正确的 Cookie。
  const mixed = await request('/mmd/api/roots', { headers: { cookie, 'x-mmd-token': 'f'.repeat(64) } })
  assert.equal(mixed.status, 200)
})

test('Host 只允许回环地址', async () => {
  const evil = await request('/mmd/', { headers: { host: 'evil.example' } })
  assert.equal(evil.status, 403)
  const ipv4 = await request('/mmd/api/roots', { headers: { cookie, host: '127.0.0.1:' + port } })
  assert.equal(ipv4.status, 200)
  const localhost = await request('/mmd/api/roots', { headers: { cookie, host: 'localhost:' + port } })
  assert.equal(localhost.status, 200)
  const rebinding = await request('/mmd/api/roots', { headers: { cookie, host: '192.168.1.9:' + port } })
  assert.equal(rebinding.status, 403)
})

test('写请求的 Origin 必须与 Host 同源', async () => {
  const payload = { path: 'src/persona.txt', content: 'origin-check' }
  const evil = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, origin: 'http://evil.example' }, body: payload
  })
  assert.equal(evil.status, 403)
  const nullOrigin = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, origin: 'null' }, body: payload
  })
  assert.equal(nullOrigin.status, 403)
  const same = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json', origin: 'http://127.0.0.1:' + port }, body: payload
  })
  assert.equal(same.status, 200)
  assert.equal(same.json.ok, true)
  assert.equal(fs.readFileSync(path.join(demoDir, 'src', 'persona.txt'), 'utf8'), 'origin-check')
  // 非浏览器请求没有 Origin：允许，由 token 保护。
  const noOrigin = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: { path: 'src/persona.txt', content: 'no-origin' }
  })
  assert.equal(noOrigin.status, 200)
})

test('JSON 请求体：content-type / 解析 / 大小限制', async () => {
  const wrongType = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: 'path=src/persona.txt'
  })
  assert.equal(wrongType.status, 415)

  const badJson = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{bad json'
  })
  assert.equal(badJson.status, 400)

  const good = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json; charset=utf-8' }, body: { path: 'src/persona.txt', content: 'json-ok' }
  })
  assert.equal(good.status, 200)

  const huge = Buffer.alloc(8 * 1024 * 1024 + 1, 0x20)
  const tooLarge = await request('/mmd/api/project/demo/file', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: huge
  })
  assert.equal(tooLarge.status, 413)
})

test('?root 必须落在 live root 的 realpath 内', async () => {
  const outside = await request('/mmd/api/projects?root=' + encodeURIComponent(os.tmpdir()), { headers: { cookie } })
  assert.equal(outside.status, 403)
  // 4xx 不回声本机绝对路径。
  assert.ok(!outside.text.includes(os.tmpdir()))

  const missing = await request('/mmd/api/projects?root=' + encodeURIComponent(path.join(root, 'missing')), { headers: { cookie } })
  assert.equal(missing.status, 403)

  const inside = await request('/mmd/api/projects?root=' + encodeURIComponent(root), { headers: { cookie } })
  assert.equal(inside.status, 200)
  assert.equal(inside.json.root, fs.realpathSync(root))
  assert.ok(inside.json.projects.some((p) => p.slug === 'demo'))

  // root 的子目录同样允许（containment 是“之下或相等”）。
  const sub = await request('/mmd/api/projects?root=' + encodeURIComponent(path.join(root, 'projects')), { headers: { cookie } })
  assert.equal(sub.status, 200)
})

test('预览文档带 CSP sandbox，并注入内存 Storage shim（不落盘）', async () => {
  const r = await request('/mmd/preview/demo/', { headers: { cookie } })
  assert.equal(r.status, 200)
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8')
  const csp = String(r.headers['content-security-policy'] || '')
  assert.match(csp, /sandbox allow-scripts allow-forms allow-modals allow-downloads/)
  assert.doesNotMatch(csp, /allow-same-origin/)
  assert.match(csp, /default-src 'none'/)
  assert.equal(r.headers['x-content-type-options'], 'nosniff')
  assert.equal(r.headers['referrer-policy'], 'no-referrer')
  assert.match(r.text, /data-mmd-storage-shim/)
  assert.match(r.text, /id="marker"/)
  assert.ok(r.text.indexOf('data-mmd-storage-shim') < r.text.indexOf('window.__preview_ok'), 'shim 必须在第一个预览脚本之前')
  // 磁盘上的 preview-inner.html 保持原样，注入只发生在响应里。
  assert.equal(fs.readFileSync(previewFile, 'utf8'), previewHtml)

  const noToken = await request('/mmd/preview/demo/')
  assert.equal(noToken.status, 401)
  // iframe 无法带 Cookie 时用查询参数；工作台把 token 拼进 previewHref。
  const queryToken = await request('/mmd/preview/demo/?token=' + token)
  assert.equal(queryToken.status, 200)
  assert.match(String(queryToken.headers['content-security-policy']), /^sandbox /)
  const withRoot = await request('/mmd/preview/demo/?root=' + encodeURIComponent(root), { headers: { cookie } })
  assert.equal(withRoot.status, 200)
  assert.match(String(withRoot.headers['content-security-policy']), /^sandbox /)
  const missing = await request('/mmd/preview/no-such/', { headers: { cookie } })
  assert.equal(missing.status, 404)
})

test('500 只回 requestId，不泄露 e.message / 绝对路径', async () => {
  const r = await request('/mmd/api/project/does-not-exist', { headers: { cookie } })
  assert.equal(r.status, 500)
  assert.equal(r.json.error, '内部错误')
  assert.equal(typeof r.json.requestId, 'string')
  assert.ok(r.json.requestId.length > 10)
  assert.deepEqual(Object.keys(r.json).sort(), ['error', 'requestId'])
  assert.ok(!r.text.includes(root), '不能回显工作区绝对路径')
  assert.ok(!r.text.includes(os.tmpdir()), '不能回显系统临时目录')
  assert.ok(!/[A-Za-z]:[\\/]/.test(r.text), '不能回显盘符路径')
})

test('getBaseUrl 记住最近一次通过 Host 校验的 origin', () => {
  assert.equal(webApi.getBaseUrl(), 'http://127.0.0.1:' + port)
})

test('预览构建失败返回 409 + problems，而不是 200 或 500', async () => {
  initProject(root, { slug: 'broken-card', name: '坏卡' })
  // 让构建在读取配置时就失败（不进入 Python），错误会带 problems 数组。
  fs.writeFileSync(path.join(root, 'projects', 'broken-card', 'src', 'sbk.config.json'), '{ not-json')
  const r = await request('/mmd/api/project/broken-card/preview', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: { force: true }
  })
  assert.equal(r.status, 409)
  assert.equal(r.json.ok, false)
  assert.ok(Array.isArray(r.json.problems) && r.json.problems.length > 0)
  assert.equal(typeof r.json.problems[0].level, 'string')
  assert.equal(typeof r.json.problems[0].code, 'string')
  assert.ok(r.json.problems.some((p) => p.level === 'error'))
  assert.equal(typeof r.json.requestId, 'string')
  assert.ok(!r.text.includes(root), 'problems 里的绝对路径也要脱敏')
})

test('GET /mmd/preview 在构建失败时返回 409 且保留 warning 级别', async () => {
  const slug = 'failed-preview-get'
  initProject(root, { slug, name: '失败预览' })
  const outDir = path.join(root, 'projects', slug, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'preview-inner.html'), previewHtml)
  fs.writeFileSync(path.join(outDir, 'build.json'), JSON.stringify({
    ok: false,
    problems: [
      { level: 'error', origin: 'rules', code: 'rule-script-syntax', message: '脚本语法错误' },
      { level: 'warning', origin: 'rules', code: 'rule-dead', message: '未命中警告' }
    ]
  }))
  const r = await request('/mmd/preview/' + slug + '/', { headers: { cookie } })
  assert.equal(r.status, 409)
  assert.equal(r.json.ok, false)
  assert.match(r.json.error, /1 项错误/)
  assert.equal(r.json.problems.filter((p) => p.level === 'error').length, 1)
  assert.equal(r.json.problems.filter((p) => p.level === 'warning').length, 1)
})

test('publish / artwork-groups / export 接口与 v2 产物下载', async () => {
  const slug = 'publish-web-card'
  initProject(root, { slug, name: '发布接口卡', summary: '初始简介' })
  const headers = { cookie, 'content-type': 'application/json' }

  const got = await request('/mmd/api/project/' + slug + '/publish', { headers: { cookie } })
  assert.equal(got.status, 200)
  assert.equal(got.json.catalog.version, 'v3.5')
  assert.equal(got.json.publish.title, '发布接口卡')

  const badTitle = await request('/mmd/api/project/' + slug + '/publish', {
    method: 'POST', headers, body: { title: '超'.repeat(141) }
  })
  assert.equal(badTitle.status, 400)
  assert.match(badTitle.json.error, /140/)

  const saved = await request('/mmd/api/project/' + slug + '/publish', {
    method: 'POST', headers,
    body: {
      title: '发布接口卡 · 正式版',
      intro: '【测试】简介内容',
      partitions: ['角色扮演', '反差'],
      tags: ['自测'],
      origin: 'original',
      openings: ['先看侧边栏指南', '直接进入主线']
    }
  })
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.json.publish.partitions, ['角色扮演', '反差'])
  assert.deepEqual(saved.json.publish.openings, ['先看侧边栏指南', '直接进入主线'])

  const tooManyOpenings = await request('/mmd/api/project/' + slug + '/publish', {
    method: 'POST', headers,
    body: { openings: ['1', '2', '3', '4', '5', '6'] }
  })
  assert.equal(tooManyOpenings.status, 400)
  assert.match(tooManyOpenings.json.error, /5/)

  const checked = await request('/mmd/api/project/' + slug + '/publish?check=1', { headers: { cookie } })
  assert.equal(checked.status, 200)
  assert.equal(typeof checked.json.sheet, 'string')

  // artwork + artwork-groups
  const artSaved = await request('/mmd/api/project/' + slug + '/artwork', {
    method: 'POST', headers,
    body: { items: [{ name: '立绘A', type: 'image', src: 'https://example.com/a.png' }, { name: '立绘B', type: 'image', src: 'https://example.com/b.png' }] }
  })
  assert.equal(artSaved.status, 200)
  const grpBad = await request('/mmd/api/project/' + slug + '/artwork-groups', {
    method: 'POST', headers, body: { groups: [{ key: 'g1', items: ['不存在'] }] }
  })
  assert.equal(grpBad.status, 400)
  const grpOk = await request('/mmd/api/project/' + slug + '/artwork-groups', {
    method: 'POST', headers, body: { groups: [{ key: 'portraits', label: '立绘组', items: ['立绘B', '立绘A'], default: '立绘A' }] }
  })
  assert.equal(grpOk.status, 200)
  assert.equal(grpOk.json.groups[0].key, 'portraits')
  assert.equal(grpOk.json.groups[0].default, '立绘A')

  // Seed minimal built artifacts and export v2 JSON & PNG, then download both
  const outDir = path.join(root, 'projects', slug, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'regex.json'), JSON.stringify({ personality: '人设', beginning: '开场', pageDepth: 2, statusbar: '', regex_scripts: [] }))
  fs.writeFileSync(path.join(outDir, 'persona.txt'), '人设正文')
  fs.writeFileSync(path.join(outDir, 'worldbook.json'), JSON.stringify({ entries: {} }))

  const exp = await request('/mmd/api/project/' + slug + '/export', {
    method: 'POST', headers, body: { format: 'all' }
  })
  assert.equal(exp.status, 200)
  assert.equal(exp.json.ok, true)
  assert.equal(exp.json.files.length, 2)

  const dlJson = await request('/mmd/download/' + slug + '/card-v2.json?token=' + token)
  assert.equal(dlJson.status, 200)
  assert.match(String(dlJson.headers['content-type']), /^application\/json/)
  assert.equal(dlJson.json.spec, 'chara_card_v2')

  const dlPng = await request('/mmd/download/' + slug + '/card-v2.png?token=' + token)
  assert.equal(dlPng.status, 200)
  assert.equal(dlPng.headers['content-type'], 'image/png')
  assert.ok(dlPng.text.includes('IHDR'))

  // Local cover upload & fetch
  const noCover = await request('/mmd/api/project/' + slug + '/cover', { headers: { cookie } })
  assert.equal(noCover.status, 404)

  const badCover = await request('/mmd/api/project/' + slug + '/cover', {
    method: 'POST', headers,
    body: { dataUrl: 'data:image/png;base64,' + Buffer.from('not-a-png').toString('base64') }
  })
  assert.equal(badCover.status, 400)

  const pngBytes = fs.readFileSync(path.join(outDir, 'card-v2.png'))
  const upPng = await request('/mmd/api/project/' + slug + '/cover', {
    method: 'POST', headers,
    body: { filename: 'my-cover.png', dataUrl: 'data:image/png;base64,' + pngBytes.toString('base64') }
  })
  assert.equal(upPng.status, 200)
  assert.equal(upPng.json.cover, 'src/cover.png')

  const getPng = await request('/mmd/api/project/' + slug + '/cover?token=' + token)
  assert.equal(getPng.status, 200)
  assert.equal(getPng.headers['content-type'], 'image/png')

  const minimalJpg = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xD9])
  const upJpg = await request('/mmd/api/project/' + slug + '/cover', {
    method: 'POST', headers,
    body: { filename: 'my-cover.jpg', dataUrl: 'data:image/jpeg;base64,' + minimalJpg.toString('base64') }
  })
  assert.equal(upJpg.status, 200)
  assert.equal(upJpg.json.cover, 'src/cover.jpg')
  const getJpg = await request('/mmd/api/project/' + slug + '/cover?token=' + token)
  assert.equal(getJpg.status, 200)
  assert.equal(getJpg.headers['content-type'], 'image/jpeg')
})


test('host-styles API：查询目录、生成 21 根脚手架、实时校验与保存', async () => {
  const slug = 'host-web-card'
  initProject(root, { slug, name: '宿主样式接口卡', accent: '#33aa99' })
  const headers = { cookie, 'content-type': 'application/json' }

  const initRes = await request('/mmd/api/project/' + slug + '/host-styles', { headers: { cookie } })
  assert.equal(initRes.status, 200)
  assert.equal(initRes.json.ok, true)
  assert.equal(initRes.json.enabled, false)
  assert.equal(initRes.json.catalog.totalRoots, 21)

  const scafRes = await request('/mmd/api/project/' + slug + '/host-styles', {
    method: 'POST', headers, body: { mode: 'scaffold', preset: 'all' }
  })
  assert.equal(scafRes.status, 200)
  assert.equal(scafRes.json.enabled, true)
  assert.equal(scafRes.json.styledRoots.length, 21)

  const valBad = await request('/mmd/api/project/' + slug + '/host-styles', {
    method: 'POST', headers, body: { mode: 'validate', css: '[data-host="recharge"] { color: red; }' }
  })
  assert.equal(valBad.status, 200)
  assert.equal(valBad.json.ok, false)
  assert.ok(valBad.json.problems.some((p) => p.code === 'host-css-root'))

  const saveOff = await request('/mmd/api/project/' + slug + '/host-styles', {
    method: 'POST', headers, body: { css: '[data-host="summary"] { background: #222; }\n', enabled: false }
  })
  assert.equal(saveOff.status, 200)
  assert.equal(saveOff.json.enabled, false)
  assert.deepEqual(saveOff.json.styledRoots, ['summary'])
})


test('sbk-config API：读写 modes.choices、collapsible 与 assets 模式', async () => {
  const slug = 'sbk-cfg-web-card'
  initProject(root, { slug, name: 'SBK 配置接口卡' })
  const headers = { cookie, 'content-type': 'application/json' }

  const g1 = await request('/mmd/api/project/' + slug + '/sbk-config', { headers: { cookie } })
  assert.equal(g1.status, 200)
  assert.equal(g1.json.ok, true)
  assert.equal(g1.json.config.assets, 'auto')

  const p1 = await request('/mmd/api/project/' + slug + '/sbk-config', {
    method: 'POST', headers,
    body: {
      modes: { status: true, chrome: true, pinned: false, choices: true },
      schema: { collapsible: true, collapsed: false },
      choices: { tag: '选项', title: '可选行动', layout: 'grid', sendMode: 'confirm', collapsible: true }
    }
  })
  assert.equal(p1.status, 200)
  assert.equal(p1.json.config.modes.choices, true)
  assert.equal(p1.json.config.schema.collapsible, true)
  assert.equal(p1.json.config.choices.layout, 'grid')
  assert.equal(p1.json.config.choices.sendMode, 'confirm')
  const url = '/mmd/api/project/' + slug + '/sbk-config'
  const configPath = path.join(root, 'projects', slug, 'src/sbk.config.json')
  const cfg = p1.json.config
  Object.assign(cfg.choices, { groups: ['分组'], dock: true, appendSeparator: '/' })
  fs.writeFileSync(configPath, JSON.stringify(cfg))
  const off = await request(url, { method: 'POST', headers, body: { assets: false } })
  assert.deepEqual(off.json.config, { ...cfg, assets: false })
  const on = await request(url, {
    method: 'POST', headers, body: { assets: 'auto', choices: { sendMode: 'append' } }
  })
  assert.equal(on.json.config.assets, 'auto')
  assert.equal(on.json.config.choices.sendMode, 'append')
  assert.equal(on.json.config.choices.layout, 'grid')
  assert.equal(on.json.config.choices.dock, true)
  assert.deepEqual(on.json.config.choices.groups, ['分组'])
  assert.equal(on.json.config.choices.appendSeparator, '/')
})

test('DSH WebServer auth 策略：回环返回 anonymous，非回环返回 required', () => {
  assert.equal(registeredRoute && registeredRoute.auth, routeAuthPolicy)
  assert.equal(routeAuthPolicy({ headers: { host: '127.0.0.1' } }), 'anonymous')
  assert.equal(routeAuthPolicy({ headers: { host: '127.0.0.1:61030' } }), 'anonymous')
  assert.equal(routeAuthPolicy({ headers: { host: 'localhost' } }), 'anonymous')
  assert.equal(routeAuthPolicy({ headers: { host: 'LOCALHOST:3000' } }), 'anonymous')
  assert.equal(routeAuthPolicy({ headers: { host: '::1' } }), 'anonymous')
  assert.equal(routeAuthPolicy({ headers: { host: '[::1]' } }), 'anonymous')
  assert.equal(routeAuthPolicy({ headers: { host: '[::1]:3000' } }), 'anonymous')
  assert.equal(routeAuthPolicy({ headers: new Headers({ Host: '127.0.0.1:3080' }) }), 'anonymous')

  assert.equal(routeAuthPolicy({ headers: { host: 'dsh.example.com' } }), 'required')
  assert.equal(routeAuthPolicy({ headers: { host: '192.168.1.9:3000' } }), 'required')
  assert.equal(routeAuthPolicy({ headers: { host: '[::1].evil.com' } }), 'required')
  assert.equal(routeAuthPolicy({ headers: { host: '127.0.0.1:notaport' } }), 'required')
  assert.equal(routeAuthPolicy({ headers: new Headers({ Host: 'remote.example.com:8443' }) }), 'required')
  assert.equal(routeAuthPolicy({ headers: {} }), 'required')
  assert.equal(routeAuthPolicy(null), 'required')
})
