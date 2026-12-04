import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { createMcpRuntime } from '../lib/mcp.mjs'
import { WORKBENCH_RESOURCE_URI } from '../lib/mcp-app.mjs'

function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
  })
}

function httpPost(url, body, headers = {}) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8')
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(payload.length),
        ...headers
      }
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

test('createMcpRuntime exposes 14 tools, MCP App resource, root routing, and workbench HTTP API', async () => {
  const wsA = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-mcp-a-'))
  const wsB = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-mcp-b-'))
  const wsC = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-mcp-c-'))
  const emitted = []
  const runtime = await createMcpRuntime({
    root: wsA,
    onMessage: (msg) => emitted.push(msg)
  })
  try {
    assert.match(runtime.origin, /^http:\/\/127\.0\.0\.1:\d+$/)

    // 1. initialize + ping
    const init = await runtime.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: { roots: { listChanged: true } },
        clientInfo: { name: 'test-client', version: '1.0.0' }
      }
    })
    assert.equal(init.result.protocolVersion, '2025-03-26')
    assert.ok(init.result.capabilities.tools)
    assert.ok(init.result.capabilities.resources)

    const ping = await runtime.handleMessage({ jsonrpc: '2.0', id: 2, method: 'ping' })
    assert.deepEqual(ping.result, {})

    // 2. notifications/initialized triggers roots/list when supported
    await runtime.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' })
    await new Promise((r) => setTimeout(r, 20))
    const rootsReq = emitted.find((m) => m.method === 'roots/list')
    assert.ok(rootsReq, 'should request roots/list when client advertises roots')
    await runtime.handleMessage({
      jsonrpc: '2.0',
      id: rootsReq.id,
      result: { roots: [{ uri: pathToFileURL(wsC).href, name: 'wsC' }] }
    })
    assert.ok(runtime.getLiveRoots().includes(fs.realpathSync(wsC)))

    // 3. tools/list
    const listRes = await runtime.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
    const tools = listRes.result.tools
    assert.equal(tools.length, 14)

    const coreTools = tools.filter((t) => t.name !== 'mmd_workbench' && t.name !== 'mmd_add_workspace')
    assert.equal(coreTools.length, 12)
    for (const tool of coreTools) {
      assert.ok(tool.inputSchema.properties.root, tool.name + ' should accept optional root')
      assert.ok(!(tool.inputSchema.required || []).includes('root'), tool.name + ' root should be optional')
    }

    const wbTool = tools.find((t) => t.name === 'mmd_workbench')
    assert.ok(wbTool)
    assert.equal(wbTool._meta.ui.resourceUri, WORKBENCH_RESOURCE_URI)
    const entrypoints = wbTool._meta['com.google.antigravity/ui'].entrypoints
    assert.ok(entrypoints.some((e) => e.type === 'aux_pane'))
    assert.ok(entrypoints.some((e) => e.type === 'global'))
    assert.equal(wbTool.inputSchema.required, undefined)

    const addWsTool = tools.find((t) => t.name === 'mmd_add_workspace')
    assert.ok(addWsTool)
    assert.deepEqual(addWsTool._meta.ui.visibility, ['app'])

    // 4. resources/list + resources/read
    const resList = await runtime.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' })
    assert.equal(resList.result.resources.length, 1)
    assert.equal(resList.result.resources[0].uri, WORKBENCH_RESOURCE_URI)
    assert.equal(resList.result.resources[0].mimeType, 'text/html;profile=mcp-app')

    const resRead = await runtime.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'resources/read',
      params: { uri: WORKBENCH_RESOURCE_URI }
    })
    const content = resRead.result.contents[0]
    assert.equal(content.mimeType, 'text/html;profile=mcp-app')
    assert.deepEqual(content._meta.ui.csp.frameDomains, [runtime.origin])
    assert.match(content.text, /ui\/initialize/)
    assert.ok(content.text.includes(runtime.origin + '/mmd/?embed=antigravity'))

    // 5. tools/call with explicit root strips `root` cleanly and registers it for HTTP workbench
    const initCall = await runtime.handleMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'mmd_init',
        arguments: { slug: 'mcp-card', name: 'MCP测试卡', root: wsB }
      }
    })
    assert.equal(initCall.result.isError, false)
    const initPayload = JSON.parse(initCall.result.content[0].text)
    assert.equal(initPayload.ok, true)
    assert.equal(initPayload.slug, 'mcp-card')

    const listCall = await runtime.handleMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'mmd_project',
        arguments: { action: 'list', root: wsB }
      }
    })
    assert.equal(listCall.result.isError, false)
    const listPayload = JSON.parse(listCall.result.content[0].text)
    assert.ok(listPayload.projects.some((p) => p.slug === 'mcp-card'))

    // 6. mmd_workbench with {}
    const wbCall = await runtime.handleMessage({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'mmd_workbench', arguments: {} }
    })
    assert.equal(wbCall.result.isError, false)
    assert.equal(wbCall.result.structuredContent.ok, true)
    assert.equal(wbCall.result.structuredContent.url, runtime.origin + '/mmd/')

    // 7. mmd_add_workspace + HTTP workbench API + POST /mmd/api/projects
    const wsD = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-mcp-d-'))
    try {
      const addWsCall = await runtime.handleMessage({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'mmd_add_workspace', arguments: { path: wsD } }
      })
      assert.equal(addWsCall.result.isError, false)
      assert.ok(addWsCall.result.structuredContent.roots.includes(fs.realpathSync(wsD)))

      const shell = await httpGet(runtime.origin + '/mmd/')
      assert.equal(shell.status, 200)
      const tokMatch = shell.text.match(/window\.__MMD_TOKEN__="([a-f0-9]+)"/)
      assert.ok(tokMatch)
      const token = tokMatch[1]

      const projB = await httpGet(runtime.origin + '/mmd/api/projects?root=' + encodeURIComponent(wsB), { 'x-mmd-token': token })
      assert.equal(projB.status, 200)
      assert.ok(projB.json.projects.some((p) => p.slug === 'mcp-card'))

      const created = await httpPost(
        runtime.origin + '/mmd/api/projects?root=' + encodeURIComponent(wsD),
        { slug: 'web-created-card', name: '网页新建卡', summary: '测试创建' },
        { 'x-mmd-token': token }
      )
      assert.equal(created.status, 200)
      assert.equal(created.json.ok, true)
      assert.equal(created.json.slug, 'web-created-card')
      assert.ok(fs.existsSync(path.join(wsD, 'projects', 'web-created-card', 'project.json')))

      const dup = await httpPost(
        runtime.origin + '/mmd/api/projects?root=' + encodeURIComponent(wsD),
        { slug: 'web-created-card', name: '重复' },
        { 'x-mmd-token': token }
      )
      assert.equal(dup.status, 400)

      const badSlug = await httpPost(
        runtime.origin + '/mmd/api/projects?root=' + encodeURIComponent(wsD),
        { slug: '../escape', name: '非法' },
        { 'x-mmd-token': token }
      )
      assert.equal(badSlug.status, 400)
    } finally {
      fs.rmSync(wsD, { recursive: true, force: true })
    }
  } finally {
    await runtime.close()
    fs.rmSync(wsA, { recursive: true, force: true })
    fs.rmSync(wsB, { recursive: true, force: true })
    fs.rmSync(wsC, { recursive: true, force: true })
  }
})

test('lib/mcp.mjs speaks newline-delimited JSON-RPC over stdio and shuts down on EOF', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-mcp-stdio-'))
  const child = spawn(process.execPath, ['lib/mcp.mjs', '--root', ws], {
    cwd: path.resolve(path.dirname(new URL('../package.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))),
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const pending = new Map()
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
  rl.on('line', (line) => {
    const msg = JSON.parse(line)
    if (msg.id !== undefined && pending.has(msg.id)) {
      const resolve = pending.get(msg.id)
      pending.delete(msg.id)
      resolve(msg)
    }
  })

  function rpc(id, method, params) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout waiting for ' + method)), 10000)
      pending.set(id, (msg) => { clearTimeout(timer); resolve(msg) })
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }

  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'stdio-test', version: '1.0' } })
    assert.equal(init.result.serverInfo.name, 'dsh-mmd-sandbox')
    const list = await rpc(2, 'tools/list', {})
    assert.equal(list.result.tools.length, 14)
    const read = await rpc(3, 'resources/read', { uri: WORKBENCH_RESOURCE_URI })
    assert.equal(read.result.contents[0].mimeType, 'text/html;profile=mcp-app')
  } finally {
    child.stdin.end()
    const exitCode = await new Promise((resolve) => child.once('exit', resolve))
    rl.close()
    fs.rmSync(ws, { recursive: true, force: true })
    assert.equal(exitCode, 0, 'stderr: ' + stderr)
  }
})
