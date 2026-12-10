#!/usr/bin/env node
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { registerWeb } from './web/server.mjs'
import { registerTools } from './tools.mjs'
import { listProjects, projectSummary } from './engine/project.mjs'
import {
  WORKBENCH_RESOURCE_URI,
  WORKBENCH_TOOL_META,
  buildResourceMeta,
  renderWorkbenchShellHtml
} from './mcp-app.mjs'

const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const WORKBENCH_TABS = ['overview', 'publish', 'persona', 'beginning', 'worldbook', 'content', 'assets', 'rules', 'files']

function readPkgVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    return String(pkg && pkg.version || '0.2.0')
  } catch {
    return '0.2.0'
  }
}

function parseCliArgs(argv = []) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '')
    if (arg === '--root' && i + 1 < argv.length) {
      out.root = argv[++i]
    } else if (arg.startsWith('--root=')) {
      out.root = arg.slice('--root='.length)
    } else if (arg === '--port' && i + 1 < argv.length) {
      out.port = Number(argv[++i])
    } else if (arg.startsWith('--port=')) {
      out.port = Number(arg.slice('--port='.length))
    }
  }
  return out
}

function cloneSchemaWithRoot(schema) {
  const base = schema && typeof schema === 'object' ? JSON.parse(JSON.stringify(schema)) : { type: 'object', properties: {} }
  if (!base.properties || typeof base.properties !== 'object') base.properties = {}
  base.properties.root = {
    type: 'string',
    description: '可选：目标工作区根目录（包含 projects/ 的目录绝对路径）。省略时使用当前活跃工作区。'
  }
  if (base.additionalProperties === undefined) base.additionalProperties = false
  return base
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function existingRealDir(dir) {
  if (typeof dir !== 'string' || !dir.trim()) return null
  try {
    const abs = path.resolve(dir.trim())
    if (!fs.statSync(abs).isDirectory()) return null
    return fs.realpathSync(abs)
  } catch {
    return null
  }
}

function summarizeProjectsSafe(root) {
  return listProjects(root).map((p) => {
    try {
      const s = projectSummary(root, p.slug)
      return {
        slug: s.slug,
        name: s.name,
        version: s.version,
        status: s.status,
        summary: s.summary,
        built: s.built
      }
    } catch (e) {
      return {
        slug: p.slug,
        name: p.name || p.slug,
        error: String(e && e.message || e)
      }
    }
  })
}

export async function createMcpRuntime(options = {}) {
  const version = String(options.version || readPkgVersion())
  const explicitRootInput = options.root !== undefined ? options.root : (process.env.MMD_ROOT || '')
  const explicitRootReal = explicitRootInput ? existingRealDir(explicitRootInput) : null
  const portOption = options.port !== undefined ? Number(options.port) : (process.env.MMD_PORT ? Number(process.env.MMD_PORT) : 0)
  const port = Number.isInteger(portOption) && portOption >= 0 ? portOption : 0

  const liveRootsSet = new Set()
  let mcpClientRoots = []
  let clientSupportsRoots = false

  function registerWorkspaceRoot(dir) {
    if (typeof dir !== 'string' || !dir.trim()) {
      throw new Error('工作区路径不能为空')
    }
    const abs = path.resolve(dir.trim())
    let stat = null
    try {
      stat = fs.statSync(abs)
    } catch {
      throw new Error('工作区目录不存在：' + abs)
    }
    if (!stat.isDirectory()) {
      throw new Error('工作区路径不是目录：' + abs)
    }
    const real = fs.realpathSync(abs)
    liveRootsSet.add(real)
    return real
  }

  function seedDir(dir) {
    const real = existingRealDir(dir)
    if (real) liveRootsSet.add(real)
    return real
  }

  if (explicitRootInput) seedDir(explicitRootInput)
  const extraRoots = Array.isArray(options.roots)
    ? options.roots
    : String(process.env.MMD_ROOTS || '').split(path.delimiter).filter(Boolean)
  for (const r of extraRoots) seedDir(r)
  if (!explicitRootReal) seedDir(process.cwd())

  function resolveActiveRoot(argRoot) {
    if (typeof argRoot === 'string' && argRoot.trim()) {
      return registerWorkspaceRoot(argRoot)
    }
    for (const r of mcpClientRoots) {
      const real = existingRealDir(r)
      if (real) {
        liveRootsSet.add(real)
        return real
      }
    }
    if (explicitRootInput) {
      const real = existingRealDir(explicitRootInput)
      if (real) {
        liveRootsSet.add(real)
        return real
      }
    }
    for (const r of liveRootsSet) {
      if (fs.existsSync(path.join(r, 'projects'))) return r
    }
    for (const r of liveRootsSet) return r
    return process.cwd()
  }

  const disposers = []
  let webHandler = null
  const toolMap = new Map()

  const ctx = {
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') disposers.push(cleanup)
      return cleanup
    },
    get(name) {
      if (name === 'sessions') {
        return {
          list: () => [...liveRootsSet].map((cwd) => ({ header: { cwd } }))
        }
      }
      return null
    },
    webServer: {
      register(def) {
        webHandler = def && def.handler ? def.handler : null
        return () => { webHandler = null }
      }
    },
    tools: {
      register(def) {
        if (def && def.name) toolMap.set(def.name, def)
        return () => { if (def && def.name) toolMap.delete(def.name) }
      }
    }
  }

  const webConfig = { root: explicitRootReal || '', baseUrl: '' }
  registerWeb(ctx, webConfig)

  const server = http.createServer((req, res) => {
    if (!webHandler) {
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: 'workbench not ready' }))
      return
    }
    Promise.resolve(webHandler(req, res)).catch((err) => {
      process.stderr.write('[mmd-mcp] HTTP handler error: ' + String(err && err.stack || err) + '\n')
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: '内部错误' }))
      } else {
        try { res.destroy() } catch {}
      }
    })
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const boundPort = server.address().port
  const origin = 'http://127.0.0.1:' + boundPort
  webConfig.baseUrl = origin

  // Do NOT set toolsConfig.root here: helpers.mjs workspaceOf() checks config.root
  // before exec.agent.cwd, which would override per-call `root` arguments.
  const toolsConfig = { baseUrl: origin }
  registerTools(ctx, toolsConfig, { web: { getBaseUrl: () => origin } })

  const mcpTools = []
  for (const def of toolMap.values()) {
    mcpTools.push({
      name: def.name,
      description: def.description || '',
      inputSchema: cloneSchemaWithRoot(def.parameters),
      async call(args) {
        if (args !== undefined && !isPlainObject(args)) {
          throw new Error(def.name + '：参数必须是对象')
        }
        const { root: argRoot, ...toolArgs } = args || {}
        const resolvedRoot = resolveActiveRoot(argRoot)
        const result = await def.execute(toolArgs, { agent: { cwd: resolvedRoot } })
        const text = typeof result === 'string' ? result : JSON.stringify(result)
        return {
          content: [{ type: 'text', text }],
          isError: false
        }
      }
    })
  }

  mcpTools.push({
    name: 'mmd_workbench',
    title: 'MMD 沙盒工作台',
    description: '在侧边栏或独立界面打开 MMD 沙盒可视化工作台，支持编辑人设、开场白、世界书、发布信息、资产、规则与沙盒预览。',
    _meta: WORKBENCH_TOOL_META,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        root: { type: 'string', description: '可选：工作区根目录绝对路径。' },
        slug: { type: 'string', description: '可选：打开后自动选中的项目 slug。' },
        tab: {
          type: 'string',
          enum: WORKBENCH_TABS,
          description: '可选：打开后切换到的工作台页签。'
        }
      }
    },
    async call(args) {
      if (args !== undefined && !isPlainObject(args)) {
        throw new Error('mmd_workbench：参数必须是对象')
      }
      const a = args || {}
      const resolvedRoot = resolveActiveRoot(a.root)
      const slug = typeof a.slug === 'string' ? a.slug.trim() : ''
      const tab = typeof a.tab === 'string' && WORKBENCH_TABS.includes(a.tab) ? a.tab : ''
      const projects = summarizeProjectsSafe(resolvedRoot)
      const url = origin + '/mmd/'
      const structuredContent = {
        ok: true,
        url,
        origin,
        root: resolvedRoot,
        slug,
        tab,
        projects
      }
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            ok: true,
            url,
            root: resolvedRoot,
            slug,
            tab,
            projectCount: projects.length
          })
        }],
        structuredContent,
        isError: false
      }
    }
  })

  mcpTools.push({
    name: 'mmd_add_workspace',
    title: '注册工作区目录',
    description: '将本地工作区绝对路径注册到 MMD 工作台允许列表。',
    _meta: { ui: { visibility: ['app'] } },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['path'],
      properties: {
        path: { type: 'string', description: '本地工作区绝对路径' }
      }
    },
    async call(args) {
      if (!isPlainObject(args) || typeof args.path !== 'string') {
        throw new Error('mmd_add_workspace：缺少字符串参数 path')
      }
      const registered = registerWorkspaceRoot(args.path)
      const payload = { ok: true, root: registered, roots: [...liveRootsSet] }
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        structuredContent: payload,
        isError: false
      }
    }
  })

  const mcpToolByName = new Map(mcpTools.map((t) => [t.name, t]))

  let nextClientReqId = 1
  const pendingClientRequests = new Map()
  let emitMessage = typeof options.onMessage === 'function' ? options.onMessage : () => {}

  function setEmitter(fn) {
    emitMessage = typeof fn === 'function' ? fn : () => {}
  }

  function requestClient(method, params) {
    const id = 'mmd-srv-' + (nextClientReqId++)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingClientRequests.delete(id)
        reject(new Error('Client RPC timeout: ' + method))
      }, 10000)
      pendingClientRequests.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v) },
        reject: (e) => { clearTimeout(timer); reject(e) }
      })
      emitMessage({ jsonrpc: '2.0', id, method, params: params || {} })
    })
  }

  async function refreshClientRoots() {
    if (!clientSupportsRoots) return
    try {
      const res = await requestClient('roots/list', {})
      const next = []
      const list = Array.isArray(res && res.roots) ? res.roots : []
      for (const entry of list) {
        const uri = entry && entry.uri
        if (typeof uri !== 'string' || !uri.startsWith('file:')) continue
        try {
          const fsPath = fileURLToPath(uri)
          const real = existingRealDir(fsPath)
          if (real) {
            liveRootsSet.add(real)
            next.push(real)
          }
        } catch {}
      }
      mcpClientRoots = next
    } catch {}
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return null

    // Response to a server->client request (e.g. roots/list)
    if (msg.id !== undefined && !msg.method) {
      const pending = pendingClientRequests.get(msg.id)
      if (pending) {
        pendingClientRequests.delete(msg.id)
        if (msg.error) pending.reject(new Error(msg.error.message || 'Client error'))
        else pending.resolve(msg.result)
      }
      return null
    }

    const { id, method, params } = msg
    const hasId = id !== undefined && id !== null

    const ok = (result) => (hasId ? { jsonrpc: '2.0', id, result } : null)
    const err = (code, message) => (hasId ? { jsonrpc: '2.0', id, error: { code, message } } : null)

    try {
      if (method === 'initialize') {
        const reqVer = params && params.protocolVersion
        const protocolVersion = SUPPORTED_PROTOCOLS.includes(reqVer) ? reqVer : '2025-03-26'
        clientSupportsRoots = !!(params && params.capabilities && params.capabilities.roots)
        return ok({
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false }
          },
          serverInfo: {
            name: 'dsh-mmd-sandbox',
            version
          }
        })
      }

      if (method === 'notifications/initialized') {
        if (clientSupportsRoots) {
          refreshClientRoots().catch(() => {})
        }
        return null
      }

      if (method === 'notifications/roots/list_changed') {
        refreshClientRoots().catch(() => {})
        return null
      }

      if (method === 'notifications/cancelled') {
        return null
      }

      if (method === 'ping') {
        return ok({})
      }

      if (method === 'tools/list') {
        return ok({
          tools: mcpTools.map((t) => {
            const entry = {
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema
            }
            if (t.title) entry.title = t.title
            if (t._meta) entry._meta = t._meta
            return entry
          })
        })
      }

      if (method === 'tools/call') {
        const name = params && params.name
        const tool = typeof name === 'string' ? mcpToolByName.get(name) : null
        if (!tool) return err(-32602, '未知工具：' + String(name))
        try {
          const result = await tool.call(params && params.arguments)
          return ok(result)
        } catch (callError) {
          return ok({
            content: [{ type: 'text', text: String(callError && callError.message || callError) }],
            isError: true
          })
        }
      }

      if (method === 'resources/list') {
        return ok({
          resources: [{
            uri: WORKBENCH_RESOURCE_URI,
            name: 'MMD 沙盒工作台',
            title: 'MMD 沙盒工作台',
            description: 'MMD 角色卡开发可视化工作台界面',
            mimeType: 'text/html;profile=mcp-app',
            _meta: buildResourceMeta(origin)
          }]
        })
      }

      if (method === 'resources/templates/list') {
        return ok({ resourceTemplates: [] })
      }

      if (method === 'resources/read') {
        const uri = params && params.uri
        if (uri !== WORKBENCH_RESOURCE_URI) {
          return err(-32602, '未知资源 URI：' + String(uri))
        }
        return ok({
          contents: [{
            uri: WORKBENCH_RESOURCE_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: renderWorkbenchShellHtml({ origin, version }),
            _meta: buildResourceMeta(origin)
          }]
        })
      }

      return err(-32601, '不支持的方法：' + String(method))
    } catch (e) {
      return err(-32603, String(e && e.message || e))
    }
  }

  let closed = false
  async function close() {
    if (closed) return
    closed = true
    for (const p of pendingClientRequests.values()) {
      p.reject(new Error('Server closing'))
    }
    pendingClientRequests.clear()
    for (const d of disposers.splice(0)) {
      try { d() } catch {}
    }
    await new Promise((resolve) => server.close(() => resolve()))
  }

  return {
    origin,
    port: boundPort,
    server,
    registerWorkspaceRoot,
    resolveActiveRoot,
    getLiveRoots: () => [...liveRootsSet],
    setEmitter,
    handleMessage,
    close
  }
}

async function runStdio() {
  const cli = parseCliArgs(process.argv.slice(2))
  const runtime = await createMcpRuntime(cli)

  const writeLine = (payload) => {
    if (!payload) return
    process.stdout.write(JSON.stringify(payload) + '\n')
  }

  runtime.setEmitter(writeLine)

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity
  })

  rl.on('line', (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let parsed = null
    try {
      parsed = JSON.parse(trimmed)
    } catch (e) {
      writeLine({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: ' + String(e && e.message || e) }
      })
      return
    }
    const messages = Array.isArray(parsed) ? parsed : [parsed]
    for (const msg of messages) {
      runtime.handleMessage(msg).then((reply) => {
        if (reply) writeLine(reply)
      }).catch((err) => {
        process.stderr.write('[mmd-mcp] handleMessage error: ' + String(err && err.stack || err) + '\n')
        if (msg && msg.id !== undefined && msg.id !== null) {
          writeLine({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(err && err.message || err) } })
        }
      })
    }
  })

  const shutdown = async () => {
    try { rl.close() } catch {}
    await runtime.close()
    process.exit(0)
  }

  rl.on('close', () => {
    runtime.close().then(() => process.exit(0)).catch(() => process.exit(1))
  })
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runStdio().catch((err) => {
    process.stderr.write('[mmd-mcp] fatal: ' + String(err && err.stack || err) + '\n')
    process.exit(1)
  })
}
