/**
 * Minimal Chrome DevTools Protocol client over the WebSocket implementation that
 * ships with Node. It intentionally exposes only what the UI runner needs:
 * request/response correlation, event listeners and deterministic close.
 */
export class CDPConnection {
  constructor(socket) {
    this.socket = socket
    this.nextId = 1
    this.pending = new Map()
    this.handlers = new Map()
    this.closed = false
    this.lastError = null
    this._onMessage = (event) => this.handleMessage(event)
    this._onClose = () => this.handleClose(new Error('CDP WebSocket 已关闭'))
    this._onError = (event) => {
      this.lastError = new Error('CDP WebSocket 错误：' + (event && event.message ? event.message : 'unknown'))
    }
    socket.addEventListener('message', this._onMessage)
    socket.addEventListener('close', this._onClose)
    socket.addEventListener('error', this._onError)
  }

  static async connect(wsUrl, options = {}) {
    if (typeof WebSocket !== 'function') {
      throw new Error('当前 Node 没有全局 WebSocket；UI 测试需要 Node 22 或更高版本')
    }
    const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 10000)
    const socket = new WebSocket(wsUrl)
    await new Promise((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        try { socket.close() } catch {}
        reject(new Error('连接 CDP 超时：' + wsUrl))
      }, timeoutMs)
      const done = (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (error) reject(error)
        else resolve()
      }
      socket.addEventListener('open', () => done(), { once: true })
      socket.addEventListener('error', (event) => done(new Error('连接 CDP 失败：' + (event && event.message ? event.message : wsUrl))), { once: true })
    })
    return new CDPConnection(socket)
  }

  handleMessage(event) {
    let message
    try { message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data)) } catch { return }
    if (message && Object.hasOwn(message, 'id')) {
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.error) {
        const error = new Error('CDP ' + pending.method + ' 失败：' + (message.error.message || JSON.stringify(message.error)))
        error.cdp = message.error
        pending.reject(error)
      } else {
        pending.resolve(message.result || {})
      }
      return
    }
    if (!message || typeof message.method !== 'string') return
    const list = this.handlers.get(message.method)
    if (!list) return
    for (const handler of [...list]) {
      try { handler(message.params || {}) } catch {}
    }
  }

  handleClose(error) {
    if (this.closed) return
    this.closed = true
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
  }

  on(method, handler) {
    if (typeof handler !== 'function') throw new TypeError('CDP 事件处理器必须是函数')
    if (!this.handlers.has(method)) this.handlers.set(method, new Set())
    this.handlers.get(method).add(handler)
    return () => {
      const list = this.handlers.get(method)
      if (list) list.delete(handler)
    }
  }

  send(method, params = {}, timeoutMs = 30000) {
    if (this.closed) return Promise.reject(this.lastError || new Error('CDP 连接已关闭'))
    if (typeof method !== 'string' || !method) return Promise.reject(new Error('CDP method 不能为空'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('CDP ' + method + ' 超时（' + timeoutMs + 'ms）'))
      }, Math.max(1000, Number(timeoutMs) || 30000))
      this.pending.set(id, { resolve, reject, timer, method })
      try {
        this.socket.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  close() {
    if (this.closed) return
    this.closed = true
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('CDP 连接已关闭'))
    }
    this.pending.clear()
    this.handlers.clear()
    try {
      this.socket.removeEventListener('message', this._onMessage)
      this.socket.removeEventListener('close', this._onClose)
      this.socket.removeEventListener('error', this._onError)
      this.socket.close()
    } catch {}
  }
}
