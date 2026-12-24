import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { realpathNative, resolveInside, writeAtomic } from './fs-safe.mjs'
import { isAllowedProjectWrite } from './whitelist.mjs'

export const HERE = path.dirname(fileURLToPath(import.meta.url))
export const PLUGIN_ROOT = path.join(HERE, '..', '..')
export const VENDOR = path.join(HERE, '..', 'vendor')
export const PROJECTS_DIR = 'projects'
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/
export const CONTENT_ID_RE = /^[a-z0-9][a-z0-9_-]*$/
export const FAVICON_LINK = '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZDc5YWIwIiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIj48cGF0aCBkPSJNNCA1LjVoNi41djZINHpNMTMuNSA1LjVIMjB2NmgtNi41ek00IDEyLjVoNi41djZINHpNMTMuNSAxMi41SDIwdjZoLTYuNXoiLz48cGF0aCBkPSJNNy4zIDcuOGguMU0xNi44IDcuOGguMU03LjMgMTQuOGguMU0xNi44IDE0LjhoLjEiIHN0cm9rZS13aWR0aD0iMi40Ii8+PC9zdmc+">'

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
  return realpathNative(p)
}

export function loadProject(root, slug) {
  const dir = projectDir(root, slug)
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'))
  return { ...meta, slug, dir }
}


export function readText(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') }
export function readJson(p) { return JSON.parse(readText(p)) }
export function writeJson(p, v) { fs.mkdirSync(path.dirname(p), { recursive: true }); writeAtomic(p, JSON.stringify(v, null, 2) + '\n') }

export function contentRel(rel, fallback) {
  const value = String(rel || fallback || '').trim()
  if (!value || path.isAbsolute(value) || value.split(/[\\/]+/).includes('..')) throw new Error('内容文件路径必须位于项目 src 内：' + value)
  return value
}
export function contentDataRel(project) { return contentRel(project.content && project.content.file, 'content.json') }
export function contentSchemaRel(project) { return contentRel(project.content && project.content.schema, 'content.schema.json') }
export function contentSrcPath(project, rel, opts = {}) {
  return resolveInside(path.join(project.dir, 'src'), rel, { mustExist: false, ...opts })
}
export function contentDataPath(project) { return contentSrcPath(project, contentDataRel(project)) }
export function contentSchemaPath(project) { return contentSrcPath(project, contentSchemaRel(project)) }
export function writeProjectMeta(project) {
  const file = path.join(project.dir, 'project.json')
  const meta = readJson(file)
  meta.content = project.content
  writeJson(file, meta)
}

export function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

let pythonProbe = null


export function pythonCandidates(platform = process.platform) {
  // Prefer PATH interpreters (venvs, CI setup-python); the Windows py launcher
  // may resolve to a different interpreter that lacks the installed packages.
  const out = [{ cmd: 'python3', args: [] }, { cmd: 'python', args: [] }]
  if (platform === 'win32') out.push({ cmd: 'py', args: ['-3'] })
  return out
}

export async function pythonOf() {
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

export function run(cmd, args, opts = {}) {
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

export function pluginVersion() {
  try {
    const version = readJson(path.join(PLUGIN_ROOT, 'package.json')).version
    return version === undefined || version === null ? null : String(version)
  } catch { return null }
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

export function readBuildState(project) {
  const file = path.join(project.dir, '.mmd', 'build.json')
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!value || typeof value !== 'object' || typeof value.ok !== 'boolean') return null
    return value
  } catch { return null }
}

export function artifactPath(root, slug, name) {
  const allowed = ['persona.txt', 'worldbook.json', 'regex.json', 'card-v2.json', 'card-v2.png']
  if (!allowed.includes(name)) throw new Error('不允许下载：' + name)
  const project = loadProject(root, slug)
  const file = path.join(project.dir, '.mmd', name)
  if (!fs.existsSync(file)) throw new Error('还没有构建产物：' + name)
  return { file, name }
}

export function readProjectFile(root, slug, rel) {
  const base = projectDir(root, slug)
  const p = resolveInside(base, rel, { mustExist: true })
  if (fs.statSync(p).isDirectory()) throw new Error('是目录：' + rel)
  return { path: rel, content: fs.readFileSync(p, 'utf8'), mtimeMs: fs.statSync(p).mtimeMs }
}

function allowedProjectWrite(rel, project) {
  const customContentFile = project && project.content ? 'src/' + contentDataRel(project) : null
  return isAllowedProjectWrite(rel, customContentFile)
}

export function writeProjectFile(root, slug, rel, content) {
  const base = projectDir(root, slug)
  const project = loadProject(root, slug)
  const p = resolveInside(base, rel, { mustExist: false, write: true })
  const normalized = path.relative(base, p).replace(/\\/g, '/')
  if (!allowedProjectWrite(normalized, project)) throw new Error('只允许改人设、开场白、世界书、发布信息、内容数据、内容 schema、视图、素材表、规则文件、测试计划与预设')
  fs.mkdirSync(path.dirname(p), { recursive: true })
  writeAtomic(p, content)
  return { path: rel, bytes: Buffer.byteLength(content), mtimeMs: fs.statSync(p).mtimeMs }
}

export function treeProject(root, slug, rel = '') {
  const base = projectDir(root, slug)
  const realBase = realpathNative(base)
  const start = resolveInside(base, rel, { mustExist: true })
  if (!fs.statSync(start).isDirectory()) throw new Error('不是目录：' + rel)
  const walk = (dir, depth) => {
    const out = []
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.mmd' || e.name === '.git') continue
      const p = path.join(dir, e.name)
      const r = path.relative(realBase, p).replace(/\\/g, '/')
      if (e.isSymbolicLink()) {
        // Refuse a link that escapes the project; never traverse it either way.
        resolveInside(base, r, { mustExist: true })
        out.push({ type: 'file', name: e.name, path: r, bytes: fs.statSync(p).size })
        continue
      }
      if (e.isDirectory()) out.push({ type: 'dir', name: e.name, path: r, children: depth > 0 ? walk(p, depth - 1) : undefined })
      else out.push({ type: 'file', name: e.name, path: r, bytes: fs.statSync(p).size })
    }
    return out
  }
  return walk(start, 6)
}
