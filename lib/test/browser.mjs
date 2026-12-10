import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

const WINDOWS_CANDIDATES = [
  ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'Edge'],
  ['C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', 'Edge'],
  ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'Chrome'],
  ['C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'Chrome'],
  ['C:\\Program Files\\Chromium\\Application\\chrome.exe', 'Chromium'],
  ['C:\\Program Files (x86)\\Chromium\\Application\\chrome.exe', 'Chromium']
]

const MAC_CANDIDATES = [
  ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', 'Edge'],
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'Chrome'],
  ['/Applications/Chromium.app/Contents/MacOS/Chromium', 'Chromium']
]

const LINUX_CANDIDATES = [
  ['/usr/bin/google-chrome', 'Chrome'],
  ['/usr/bin/google-chrome-stable', 'Chrome'],
  ['/usr/bin/chromium', 'Chromium'],
  ['/usr/bin/chromium-browser', 'Chromium'],
  ['/usr/bin/microsoft-edge', 'Edge'],
  ['/usr/bin/microsoft-edge-stable', 'Edge'],
  ['/snap/bin/chromium', 'Chromium'],
  ['/var/lib/flatpak/exports/bin/com.google.Chrome', 'Chrome']
]

const LINUX_PATH_BINS = [
  ['google-chrome', 'Chrome'],
  ['google-chrome-stable', 'Chrome'],
  ['chromium', 'Chromium'],
  ['chromium-browser', 'Chromium'],
  ['microsoft-edge', 'Edge'],
  ['microsoft-edge-stable', 'Edge']
]

function windowsCandidates() {
  const list = WINDOWS_CANDIDATES.slice()
  const localAppData = String(process.env.LOCALAPPDATA || '').trim()
  if (localAppData) {
    list.push(
      [path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), 'Edge'],
      [path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'), 'Chrome'],
      [path.join(localAppData, 'Chromium', 'Application', 'chrome.exe'), 'Chromium']
    )
  }
  return list
}

function candidates() {
  if (process.platform === 'win32') return windowsCandidates()
  if (process.platform === 'darwin') return MAC_CANDIDATES
  return LINUX_CANDIDATES
}

function findInLinuxPath() {
  for (const [bin, name] of LINUX_PATH_BINS) {
    const res = spawnSync('which', [bin], { encoding: 'utf8', timeout: 3000 })
    const found = res && res.status === 0 ? String(res.stdout || '').trim().split(/\r?\n/)[0] : ''
    if (found && fs.existsSync(found)) return { path: found, name }
  }
  return null
}

function browserName(file) {
  const lower = String(file || '').toLowerCase()
  if (lower.includes('edge')) return 'Edge'
  if (lower.includes('chromium')) return 'Chromium'
  return 'Chrome'
}

/** Find a Chromium-family browser without installing anything. */
export function findBrowser(explicit) {
  const requested = String(explicit || process.env.MMD_BROWSER_PATH || '').trim()
  if (requested) {
    if (!fs.existsSync(requested)) throw new Error('浏览器不存在：' + requested + '（可用 MMD_BROWSER_PATH 或 browserPath 指定）')
    return { path: requested, name: browserName(requested) }
  }
  for (const [file, name] of candidates()) {
    if (fs.existsSync(file)) return { path: file, name }
  }
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    const fromPath = findInLinuxPath()
    if (fromPath) return fromPath
  }
  return null
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function readDevToolsPort(userDataDir, child, timeoutMs) {
  const file = path.join(userDataDir, 'DevToolsActivePort')
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      const reason = child.exitCode !== null ? 'exit ' + child.exitCode : 'signal ' + child.signalCode
      throw new Error('浏览器提前退出（' + reason + '）')
    }
    try {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
      const port = Number(lines[0])
      if (Number.isInteger(port) && port > 0) return port
    } catch {}
    await sleep(50)
  }
  throw new Error('等待浏览器 DevToolsActivePort 超时（' + timeoutMs + 'ms）')
}

async function fetchJson(url, init) {
  const response = await fetch(url, init)
  if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + url)
  return response.json()
}

async function pageWebSocketUrl(port, timeoutMs) {
  const base = 'http://127.0.0.1:' + port
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      let pages = await fetchJson(base + '/json/list')
      if (!Array.isArray(pages)) pages = []
      let page = pages.find((item) => item && item.type === 'page' && item.webSocketDebuggerUrl)
      if (!page) {
        // Old headless may open about:blank already; a fresh profile can start
        // without a page target. PUT is the modern DevTools HTTP method.
        try {
          page = await fetchJson(base + '/json/new?about:blank', { method: 'PUT' })
        } catch {
          page = await fetchJson(base + '/json/new?about:blank')
        }
      }
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl
      lastError = new Error('DevTools 没有 page target')
    } catch (error) {
      lastError = error
    }
    await sleep(100)
  }
  throw new Error('等待浏览器 page target 超时：' + (lastError ? lastError.message : 'unknown'))
}

function killTree(child) {
  if (!child || child.exitCode !== null) return
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 5000 })
    } else {
      child.kill('SIGTERM')
    }
  } catch {}
}

function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
    return null
  } catch (error) {
    return error.message
  }
}

function shouldUseNoSandbox(options = {}) {
  if (options.noSandbox === true) return true
  if (options.noSandbox === false) return false
  if (process.env.MMD_BROWSER_NO_SANDBOX === '1' || process.env.MMD_BROWSER_NO_SANDBOX === 'true') return true
  if (process.platform === 'linux') {
    if (process.env.CI === 'true' || process.env.CI === '1') return true
    if (typeof process.getuid === 'function' && process.getuid() === 0) return true
  }
  return false
}

const LINUX_SANDBOX_ERR_RE = /SUID sandbox|No usable sandbox|zygote_host_impl_linux|Running as root without --no-sandbox/i

/**
 * Launch a headless Chromium/Edge with an isolated profile and return a CDP
 * endpoint. The caller owns the CDP connection; close() kills the browser tree
 * and removes the profile. No browser automation library is involved.
 */
export async function launchBrowser(options = {}) {
  const found = findBrowser(options.executablePath)
  if (!found) {
    throw new Error('找不到 Edge / Chrome / Chromium。请安装其中一个，或用 MMD_BROWSER_PATH（或 browserPath 参数）指定可执行文件')
  }
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 30000)
  const headless = options.headless !== false

  const launchOnce = async (noSandbox) => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-'))
    const args = [
      '--remote-debugging-port=0',
      '--remote-allow-origins=*',
      '--user-data-dir=' + userDataDir,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--password-store=basic',
      '--use-mock-keychain',
      '--window-size=1280,800',
      'about:blank'
    ]
    if (headless) args.unshift('--headless=new')
    if (noSandbox) args.unshift('--no-sandbox', '--disable-setuid-sandbox')
    if (Array.isArray(options.extraArgs)) args.push(...options.extraArgs.map(String))

    const child = spawn(found.path, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-8000) })
    const spawnError = new Promise((_, reject) => {
      child.once('error', (error) => reject(new Error('启动浏览器失败：' + error.message)))
    })

    let closed = false
    const close = async () => {
      if (closed) return { ok: true }
      closed = true
      killTree(child)
      const deadline = Date.now() + 3000
      while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) await sleep(50)
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGKILL') } catch {}
        await sleep(100)
      }
      const cleanupError = removeDir(userDataDir)
      return cleanupError ? { ok: false, error: cleanupError } : { ok: true }
    }

    try {
      const port = await Promise.race([
        readDevToolsPort(userDataDir, child, timeoutMs),
        spawnError
      ])
      const wsUrl = await pageWebSocketUrl(port, timeoutMs)
      return {
        process: child,
        pid: child.pid,
        port,
        wsUrl,
        browserPath: found.path,
        name: found.name,
        userDataDir,
        headless,
        stderr: () => stderr,
        close
      }
    } catch (error) {
      await close()
      const detail = stderr.trim()
      const err = new Error(error.message + (detail ? '\n浏览器 stderr：' + detail.slice(-2000) : ''))
      err.browserStderr = detail
      throw err
    }
  }

  const initialNoSandbox = shouldUseNoSandbox(options)
  try {
    return await launchOnce(initialNoSandbox)
  } catch (error) {
    if (!initialNoSandbox && options.noSandbox !== false && process.platform === 'linux' && LINUX_SANDBOX_ERR_RE.test(String(error && error.browserStderr || error && error.message || ''))) {
      return await launchOnce(true)
    }
    throw error
  }
}
