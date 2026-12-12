import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CDPConnection } from './cdp.mjs'
import { launchBrowser } from './browser.mjs'
import { loadHostContract } from '../engine/host-styles.mjs'
import { inspectTargets } from './targets.mjs'
import { compareScreenshot, validateVisualStep } from './visual.mjs'

export const STEP_ACTIONS = [
  'open', 'waitFor', 'waitForVisible', 'waitForStable', 'waitForGone', 'waitForText', 'click', 'tap', 'hover', 'type', 'press',
  'hostTheme', 'hostPopup', 'expectCount', 'expectText', 'expectAttr', 'expectVisible', 'expectValue', 'expectStyle',
  'expectTargets', 'reload', 'screenshot', 'expectScreenshot', 'evaluate'
]

const ACTION_SET = new Set(STEP_ACTIONS)

export const DEFAULT_SMOKE_PLAN = {
  steps: [
    { waitFor: '.mmd-preview-root', timeout: 30000 },
    { waitFor: '.mmd-preview-content', timeout: 30000 },
    { expectCount: 1, selector: '.mmd-preview-root' },
    { screenshot: 'smoke.png' }
  ]
}
const SHARED_KEYS = new Set(['selector', 'timeout', 'index', 'eq', 'gte', 'lte', 'contains', 'regex', 'name', 'fullPage', 'clear', 'note'])

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function positiveInt(value, name, fallback) {
  if (value === undefined) return fallback
  assert(Number.isInteger(value) && value > 0, name + ' 必须是正整数')
  return value
}

function normalizeViewport(input) {
  if (input === undefined) return { width: 1280, height: 800 }
  assert(isPlainObject(input), 'viewport 必须是对象')
  const width = positiveInt(input.width, 'viewport.width', 1280)
  const height = positiveInt(input.height, 'viewport.height', 800)
  assert(width <= 4096 && height <= 4096, 'viewport 最大 4096x4096')
  if (input.mobile !== undefined) assert(typeof input.mobile === 'boolean', 'viewport.mobile 必须是布尔值')
  return input.mobile ? { width, height, mobile: true } : { width, height }
}

function checkStep(step, index, unsafe) {
  assert(isPlainObject(step), 'steps[' + index + '] 必须是对象')
  const actions = Object.keys(step).filter((key) => ACTION_SET.has(key))
  assert(actions.length === 1, 'steps[' + index + '] 必须恰好有一个 action（' + STEP_ACTIONS.join(' / ') + '）')
  const action = actions[0]
  const value = step[action]
  if (action === 'expectCount') {
    assert(Number.isInteger(value) && value >= 0, 'steps[' + index + '].expectCount 必须是非负整数')
  } else {
    assert(typeof value === 'string', 'steps[' + index + '].' + action + ' 必须是字符串')
    const allowEmpty = action === 'screenshot' || action === 'reload'
      || (action === 'expectText' && (step.eq !== undefined || step.contains !== undefined || step.regex !== undefined))
    assert(value.length > 0 || allowEmpty, 'steps[' + index + '].' + action + ' 不能为空')
  }
  if (action === 'open') {
    assert(/^(https?:|data:|about:)/i.test(value), 'steps[' + index + '].open 只支持 http(s)、data: 或 about:')
  }
  if (action === 'hostTheme') {
    assert(value === 'light' || value === 'dark', 'steps[' + index + '].hostTheme 仅支持 light 或 dark')
  }
  if (action === 'reload') assert(value === '' || value === 'keep', 'reload 仅支持空字符串或 keep')
  if (action === 'expectScreenshot') validateVisualStep(step)
  if (action === 'hostPopup') {
    assert(value === 'close' || Object.hasOwn(loadHostContract().roots, value),
      'steps[' + index + '].hostPopup 需要开放的宿主根名或 close')
  }
  if (action === 'evaluate' && unsafe !== true) {
    throw new Error('steps[' + index + '] 使用了 evaluate；需要在 plan.unsafe=true 时显式开启')
  }
  for (const key of Object.keys(step)) {
    if (ACTION_SET.has(key)) continue
    if (action === 'expectTargets' && ['fontScale', 'minSize', 'singleLine'].includes(key)) continue
    if (action === 'expectScreenshot' && ['tolerance', 'maxDiffRatio'].includes(key)) continue
    assert(SHARED_KEYS.has(key), 'steps[' + index + '] 有未知字段：' + key)
  }
  if (action === 'expectTargets') {
    if (step.fontScale !== undefined) assert(Number.isFinite(step.fontScale) && step.fontScale >= 1 && step.fontScale <= 4, 'fontScale 必须在 1..4 之间')
    if (step.minSize !== undefined) assert(Number.isFinite(step.minSize) && step.minSize >= 0, 'minSize 必须是非负数')
    if (step.singleLine !== undefined) assert(typeof step.singleLine === 'boolean', 'singleLine 必须是布尔值')
  }
  if (step.timeout !== undefined) {
    assert(Number.isInteger(step.timeout) && step.timeout >= 100 && step.timeout <= 120000, 'steps[' + index + '].timeout 必须是 100..120000 的整数')
  }
  if (step.index !== undefined) {
    assert(Number.isInteger(step.index) && step.index >= 0, 'steps[' + index + '].index 必须是非负整数')
  }
  for (const key of ['eq', 'gte', 'lte']) {
    if (step[key] === undefined) continue
    assert(typeof step[key] === 'string' || (typeof step[key] === 'number' && Number.isFinite(step[key])), 'steps[' + index + '].' + key + ' 必须是字符串或数字')
  }
  if (step.contains !== undefined) assert(typeof step.contains === 'string', 'steps[' + index + '].contains 必须是字符串')
  if (step.regex !== undefined) {
    assert(typeof step.regex === 'string', 'steps[' + index + '].regex 必须是字符串')
    try { new RegExp(step.regex) } catch (error) { throw new Error('steps[' + index + '].regex 无效：' + error.message) }
  }
  if (step.name !== undefined && typeof step.name !== 'string') throw new Error('steps[' + index + '].name 必须是字符串')
  if (step.selector !== undefined && typeof step.selector !== 'string') throw new Error('steps[' + index + '].selector 必须是字符串')
  if (['type', 'expectCount'].includes(action) && !step.selector) {
    throw new Error('steps[' + index + '].' + action + ' 需要 selector')
  }
  if ((action === 'expectAttr' || action === 'expectStyle') && !step.name?.trim()) {
    throw new Error('steps[' + index + '].' + action + ' 需要 name')
  }
  if (['waitFor', 'waitForText', 'click', 'expectText', 'expectAttr', 'expectVisible', 'expectValue'].includes(action) && action !== 'waitFor') {
    // selector is optional for text/count-style reads; required checks above only
    // apply where a bare selector is part of the action value.
  }
  if (action === 'waitFor' || action === 'waitForGone' || action === 'waitForVisible' || action === 'waitForStable') {
    assert(!step.selector, 'steps[' + index + '].' + action + ' 的 selector 直接写在 ' + action + ' 值里')
  }
  return { ...step, action }
}

/** Validate and normalize a data-only UI plan. */
export function normalizePlan(input) {
  let plan = input
  if (typeof plan === 'string') {
    try { plan = JSON.parse(plan) } catch (error) { throw new Error('plan 不是合法 JSON：' + error.message) }
  }
  if (plan === undefined || plan === null) plan = {}
  assert(isPlainObject(plan), 'plan 必须是对象')
  assert(Array.isArray(plan.steps) && plan.steps.length > 0, 'plan.steps 必须是非空数组')
  assert(plan.steps.length <= 200, 'plan.steps 最多 200 步')
  const unsafe = plan.unsafe === true
  assert(plan.baselineMode === undefined, 'baselineMode 仅作为工具参数传入')
  const steps = plan.steps.map((step, index) => checkStep(step, index, unsafe))
  const visual = steps.filter(s => s.action === 'expectScreenshot').map(s => s.expectScreenshot.toLowerCase())
  assert(new Set(visual).size === visual.length, 'expectScreenshot 名称不能重复')
  const out = {
    steps,
    viewport: normalizeViewport(plan.viewport),
    unsafe,
    failOnConsoleError: plan.failOnConsoleError !== false,
    failOnConsoleWarning: plan.failOnConsoleWarning === true,
    failOnSbkWarning: plan.failOnSbkWarning === true,
    failOnPageError: plan.failOnPageError !== false,
    failOnRequestError: plan.failOnRequestError === true,
    screenshotOnFailure: plan.screenshotOnFailure !== false,
    stopOnFailure: plan.stopOnFailure !== false,
    defaultTimeout: positiveInt(plan.timeout, 'plan.timeout', 10000),
    fullPageScreenshots: plan.fullPageScreenshots === true
  }
  assert(out.defaultTimeout <= 120000, 'plan.timeout 最大 120000')
  return out
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function short(value, max = 1000) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  if (text === undefined) return String(value)
  return text.length > max ? text.slice(0, max) + '…' : text
}

function remoteValue(arg) {
  if (!arg || typeof arg !== 'object') return String(arg)
  if (Object.hasOwn(arg, 'value')) return short(arg.value)
  if (arg.unserializableValue) return String(arg.unserializableValue)
  if (arg.description) return short(arg.description)
  return short(arg.type || '')
}

async function evaluate(cdp, expression, timeoutMs = 15000) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
    includeCommandLineAPI: false
  }, timeoutMs)
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception
    const message = detail && (detail.description || detail.value) || result.exceptionDetails.text || '页面脚本抛异常'
    throw new Error('页面脚本异常：' + short(message, 1500))
  }
  return result.result ? result.result.value : undefined
}

async function waitForDocument(cdp, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let last = null
  let interactiveSince = 0
  while (Date.now() < deadline) {
    try {
      const state = await evaluate(cdp, 'document.readyState', 5000)
      if (state === 'complete') return
      // A preview can keep loading remote images for a long time; body and
      // selectors are already usable once the document is interactive. Waiting
      // for complete here would turn a slow image host into a false failure.
      if (state === 'interactive') {
        const hasBody = await evaluate(cdp, '!!document.body', 5000)
        if (hasBody) {
          if (!interactiveSince) interactiveSince = Date.now()
          if (Date.now() - interactiveSince >= 500) return
        }
      }
    } catch (error) { last = error }
    await sleep(80)
  }
  throw new Error('等待页面 load 完成超时' + (last ? '：' + last.message : ''))
}

async function navigate(cdp, url, timeoutMs) {
  const result = await cdp.send('Page.navigate', { url }, timeoutMs)
  if (result.errorText) throw new Error('打开页面失败：' + result.errorText + '（' + url + '）')
  await sleep(80)
  await waitForDocument(cdp, timeoutMs)
}

// External CDP harness queries the full DOM via documentElement (Element.prototype)
// so sandbox message-scope narrowing on Document.prototype never blinds UI assertions.
function queryAllExpr(selector) {
  const s = JSON.stringify(selector)
  return '(() => { const r = document.documentElement; if (!r) return []; const list = Array.from(r.querySelectorAll(' + s + ')); if (r.matches && r.matches(' + s + ')) list.unshift(r); return list; })()'
}

const ANCESTOR_HIDDEN_JS =
  'const isElementHidden = (el) => {' +
  '  const s = getComputedStyle(el);' +
  '  const r = el.getBoundingClientRect();' +
  '  if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0 || !(r.width > 0 && r.height > 0)) return { hidden: true, ancestorHidden: false, s, r };' +
  '  let p = el.parentElement;' +
  '  while (p) {' +
  '    const ps = getComputedStyle(p);' +
  '    if (ps.display === "none" || ps.visibility === "hidden" || Number(ps.opacity) === 0) return { hidden: true, ancestorHidden: true, s, r };' +
  '    p = p.parentElement;' +
  '  }' +
  '  return { hidden: false, ancestorHidden: false, s, r };' +
  '};'

function visibilityStateExpr(selector, index = 0) {
  return '(() => {' +
    'const list = ' + queryAllExpr(selector) + ';' +
    'const el = list[' + index + '];' +
    'if (!el) return { exists: false, count: list.length };' +
    ANCESTOR_HIDDEN_JS +
    'const res = isElementHidden(el);' +
    'return { exists: true, visible: !res.hidden, display: res.s.display, visibility: res.s.visibility, opacity: Number(res.s.opacity), width: res.r.width, height: res.r.height, ancestorHidden: res.ancestorHidden };' +
  '})()'
}

function stabilityStateExpr(selector, index = 0) {
  return '(() => {' +
    'const list = ' + queryAllExpr(selector) + ';' +
    'const el = list[' + index + '];' +
    'if (!el) return { exists: false };' +
    'const s = getComputedStyle(el);' +
    'const r = el.getBoundingClientRect();' +
    'let runningAnimations = 0;' +
    'if (typeof el.getAnimations === "function") {' +
    '  const anims = el.getAnimations({ subtree: true });' +
    '  for (let i = 0; i < anims.length; i += 1) {' +
    '    const a = anims[i];' +
    '    if (!a || a.playState !== "running") continue;' +
    '    const eff = a.effect;' +
    '    const ct = eff && typeof eff.getComputedTiming === "function" ? eff.getComputedTiming() : null;' +
    '    const rt = eff && typeof eff.getTiming === "function" ? eff.getTiming() : null;' +
    '    const infinite = (ct && (ct.iterations === Infinity || ct.endTime === Infinity || ct.activeDuration === Infinity))' +
    '      || (rt && rt.iterations === Infinity);' +
    '    if (!infinite) runningAnimations += 1;' +
    '  }' +
    '}' +
    'const sig = [Math.round(r.left * 2), Math.round(r.top * 2), Math.round(r.width * 2), Math.round(r.height * 2), s.opacity, s.visibility, s.display].join("|");' +
    'return { exists: true, runningAnimations, sig };' +
  '})()'
}

function editDistance(a, b) {
  const m = a.length
  const n = b.length
  if (!m) return n
  if (!n) return m
  const dp = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j += 1) {
      const tmp = dp[j]
      dp[j] = a[i - 1] === b[j - 1]
        ? prev
        : 1 + Math.min(prev, dp[j], dp[j - 1])
      prev = tmp
    }
  }
  return dp[n]
}

async function suggestSelectors(cdp, selector) {
  try {
    const cleaned = String(selector || '').replace(/\[[^\]]*\]/g, ' ')
    const tokens = []
    const seen = new Set()
    const re = /([.#])([a-zA-Z_-][a-zA-Z0-9_-]*)/g
    let match
    while ((match = re.exec(cleaned)) !== null) {
      const kind = match[1]
      const name = match[2]
      const key = kind + name
      if (!seen.has(key)) {
        seen.add(key)
        tokens.push({ kind, name, key })
      }
    }
    if (!tokens.length) return []
    const domTokens = await evaluate(cdp, '(() => {' +
      'const classes = []; const cSeen = new Set();' +
      'const ids = []; const iSeen = new Set();' +
      'const all = document.documentElement ? document.documentElement.querySelectorAll("*") : [];' +
      'for (let i = 0; i < all.length; i += 1) {' +
      '  const el = all[i];' +
      '  if (el.id && !iSeen.has(el.id) && ids.length < 300) { iSeen.add(el.id); ids.push(el.id); }' +
      '  if (el.classList && classes.length < 600) {' +
      '    for (let j = 0; j < el.classList.length; j += 1) {' +
      '      const c = el.classList[j];' +
      '      if (c && !cSeen.has(c) && classes.length < 600) { cSeen.add(c); classes.push(c); }' +
      '    }' +
      '  }' +
      '}' +
      'return { classes, ids };' +
    '})()', 3000)
    if (!domTokens) return []
    const classList = Array.isArray(domTokens.classes) ? domTokens.classes : []
    const idList = Array.isArray(domTokens.ids) ? domTokens.ids : []
    const classSet = new Set(classList)
    const idSet = new Set(idList)
    const suggestions = []
    const suggSeen = new Set()
    for (const token of tokens) {
      const pool = token.kind === '#' ? idList : classList
      const exactSet = token.kind === '#' ? idSet : classSet
      if (exactSet.has(token.name)) continue
      const maxDist = Math.max(2, Math.floor(token.name.length * 0.35))
      const ranked = []
      for (const cand of pool) {
        if (!cand || cand === token.name) continue
        if (Math.abs(cand.length - token.name.length) > maxDist) continue
        const dist = editDistance(token.name, cand)
        if (dist > 0 && dist <= maxDist) ranked.push({ dist, cand: token.kind + cand })
      }
      ranked.sort((a, b) => a.dist - b.dist || a.cand.localeCompare(b.cand))
      for (const item of ranked) {
        if (!suggSeen.has(item.cand)) {
          suggSeen.add(item.cand)
          suggestions.push(item.cand)
          if (suggestions.length >= 3) return suggestions
        }
      }
    }
    return suggestions
  } catch {
    return []
  }
}

async function waitForSelector(cdp, selector, index = 0, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    try {
      const found = await evaluate(cdp, '(() => { const list = ' + queryAllExpr(selector) + '; return list.length > ' + index + ' })()', 5000)
      if (found) return
    } catch (error) { last = error }
    await sleep(80)
  }
  const hints = await suggestSelectors(cdp, selector)
  throw new Error('等待元素超时：' + selector + (index ? '（index=' + index + '）' : '') + (hints.length ? '；页面存在相近选择器：' + hints.join('、') : '') + (last ? '：' + last.message : ''))
}

async function waitForVisible(cdp, selector, index = 0, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  let lastState = null
  while (Date.now() < deadline) {
    try {
      const state = await evaluate(cdp, visibilityStateExpr(selector, index), 5000)
      lastState = state
      if (state && state.exists && state.visible) return state
    } catch (error) { last = error }
    await sleep(80)
  }
  const idxLabel = index ? '（index=' + index + '）' : ''
  if (!lastState || !lastState.exists) {
    const hints = await suggestSelectors(cdp, selector)
    throw new Error('等待元素可见超时：' + selector + idxLabel + '（元素未出现在 DOM 中' +
      (hints.length ? '；页面存在相近选择器：' + hints.join('、') : '') + '）' + (last ? '：' + last.message : ''))
  }
  const summary = {
    display: lastState.display,
    visibility: lastState.visibility,
    opacity: lastState.opacity,
    width: lastState.width,
    height: lastState.height,
    ancestorHidden: lastState.ancestorHidden
  }
  throw new Error('等待元素可见超时：' + selector + idxLabel + '（元素在 DOM 中但不可见：' + JSON.stringify(summary) + '）')
}

async function waitForStable(cdp, selector, index = 0, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  try { await evaluate(cdp, 'new Promise((r) => requestAnimationFrame(() => r(true)))', Math.min(2000, timeoutMs)) } catch {}
  let last = null
  let lastState = null
  let prevSig = null
  let prevStableAt = 0
  while (Date.now() < deadline) {
    try {
      const state = await evaluate(cdp, stabilityStateExpr(selector, index), 5000)
      lastState = state
      if (state && state.exists && state.runningAnimations === 0) {
        if (prevSig !== null && state.sig === prevSig && (Date.now() - prevStableAt) >= 60) {
          return state
        }
        if (prevSig === null || state.sig !== prevSig) {
          prevSig = state.sig
          prevStableAt = Date.now()
        }
      } else {
        prevSig = null
        prevStableAt = 0
      }
    } catch (error) { last = error; prevSig = null; prevStableAt = 0 }
    await sleep(80)
  }
  const idxLabel = index ? '（index=' + index + '）' : ''
  if (!lastState || !lastState.exists) {
    const hints = await suggestSelectors(cdp, selector)
    throw new Error('等待元素稳定超时：' + selector + idxLabel + '（元素未出现在 DOM 中' +
      (hints.length ? '；页面存在相近选择器：' + hints.join('、') : '') + '）' + (last ? '：' + last.message : ''))
  }
  throw new Error('等待元素稳定超时：' + selector + idxLabel + '（' +
    (lastState.runningAnimations > 0 ? '仍有 ' + lastState.runningAnimations + ' 个有限动画/过渡在运行' : '元素几何或透明度仍在变化') + '）')
}

async function waitForGone(cdp, selector, index = undefined, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  const checkExpr = '(() => {'
    + ' const list = ' + queryAllExpr(selector) + ';'
    + ' ' + ANCESTOR_HIDDEN_JS
    + ' const hidden = (el) => isElementHidden(el).hidden;'
    + (index !== undefined
      ? (' if (list.length <= ' + index + ') return true; return hidden(list[' + index + ']);')
      : ' return list.length === 0 || list.every(hidden);')
    + ' })()'
  while (Date.now() < deadline) {
    try {
      const gone = await evaluate(cdp, checkExpr, 5000)
      if (gone) return
    } catch (error) { last = error }
    await sleep(80)
  }
  throw new Error('等待元素消失超时：' + selector + (index !== undefined ? '（index=' + index + '）' : '') + (last ? '：' + last.message : ''))
}

async function elementRect(cdp, selector, index = 0) {
  return evaluate(cdp, '(() => { const list = ' + queryAllExpr(selector) + '; const el = list[' + index + ']; if (!el) return null; el.scrollIntoView({ block: "center", inline: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height }; })()', 10000)
}

async function clickSelector(cdp, selector, index = 0, timeoutMs = 10000) {
  await waitForVisible(cdp, selector, index, timeoutMs)
  const rect = await elementRect(cdp, selector, index)
  if (!rect) throw new Error('元素不存在：' + selector)
  if (!(rect.width > 0 && rect.height > 0)) throw new Error('元素不可点击（尺寸为 0）：' + selector)
  const x = Math.round(rect.x)
  const y = Math.round(rect.y)
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
}

// Require a real hit on the control. Never fall back to el.click() under an overlay.
async function pointSelector(cdp, selector, index, timeoutMs, action) {
  const deadline = Date.now() + timeoutMs
  await waitForVisible(cdp, selector, index, timeoutMs)
  const target = queryAllExpr(selector) + "[" + index + "]"
  const probe = `(() => {
    const el = ${target}
    if (!el) return null
    el.scrollIntoView({block:"nearest", inline:"center", behavior:"instant"})
    const r = el.getBoundingClientRect()
    const x = Math.floor(r.left + r.width / 2), y = Math.floor(r.top + r.height / 2)
    const hit = document.elementFromPoint(x, y)
    return {x, y, ok: el.contains(hit), blocker: hit ? hit.tagName + "." + hit.className : "viewport"}
  })()`
  let point
  do {
    point = await evaluate(cdp, probe, timeoutMs)
    if (point?.ok) {
      const { x, y } = point
      if (action === 'hover') {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
        return
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      return
    }
    await sleep(60)
  } while (Date.now() < deadline)
  throw new Error((action === 'hover' ? '悬停位置' : '触点') + '被遮挡或已移除：' + selector + ' [' + index + '] ' + (point?.blocker || ''))
}

function normalizeKey(key) {
  const map = {
    Enter: { key: 'Enter', code: 'Enter', vk: 13 },
    Tab: { key: 'Tab', code: 'Tab', vk: 9 },
    Escape: { key: 'Escape', code: 'Escape', vk: 27 },
    Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
    Delete: { key: 'Delete', code: 'Delete', vk: 46 },
    ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
    ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
    ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
    Space: { key: ' ', code: 'Space', vk: 32 }
  }
  return map[key] || null
}

async function pressKey(cdp, key) {
  const mapped = normalizeKey(key)
  if (!mapped) throw new Error('不支持的按键：' + key + '（支持 Enter/Tab/Escape/Backspace/Delete/Arrow*/Space）')
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: mapped.key, code: mapped.code, windowsVirtualKeyCode: mapped.vk, nativeVirtualKeyCode: mapped.vk })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: mapped.key, code: mapped.code, windowsVirtualKeyCode: mapped.vk, nativeVirtualKeyCode: mapped.vk })
}

function textExpression(selector, index = 0) {
  if (!selector) return '(document.body ? (document.body.innerText || document.body.textContent || "") : "")'
  return '(() => { const el = ' + queryAllExpr(selector) + '[' + index + ']; return el ? (el.innerText || el.textContent || "") : null })()'
}

function matchesText(actual, step, defaultContains) {
  const value = actual === null || actual === undefined ? '' : String(actual)
  if (step.eq !== undefined) return value === String(step.eq)
  if (step.regex !== undefined) return new RegExp(step.regex).test(value)
  if (step.contains !== undefined) return value.includes(String(step.contains))
  return defaultContains ? value.includes(String(step.expectText || step.waitForText || '')) : value.trim().length > 0
}

async function waitForText(cdp, step, timeoutMs) {
  const expected = step.waitForText
  const selector = step.selector || null
  const index = step.index || 0
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    try {
      const text = await evaluate(cdp, textExpression(selector, index), 5000)
      if (text !== null && String(text).includes(expected)) return
    } catch (error) { last = error }
    await sleep(80)
  }
  throw new Error('等待文本超时：' + short(expected, 200) + (selector ? '（' + selector + '）' : '') + (last ? '：' + last.message : ''))
}

function resolveStepUrl(value, currentUrl) {
  if (/^(https?:|data:|about:)/i.test(value)) return value
  return new URL(value, currentUrl).href
}

function safeOutputFile(outputDir, name, fallback) {
  const raw = String(name || fallback || 'shot.png').replace(/\\/g, '/')
  assert(!raw.startsWith('/') && !/^[a-zA-Z]:/.test(raw), '截图路径必须是相对路径：' + raw)
  const parts = raw.split('/')
  assert(!parts.includes('..'), '截图路径不能包含 ..：' + raw)
  const file = path.resolve(outputDir, raw)
  const relative = path.relative(path.resolve(outputDir), file)
  assert(relative && !relative.startsWith('..' + path.sep) && relative !== '..', '截图路径越界：' + raw)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  return file
}

async function captureScreenshot(cdp, file, fullPage) {
  const params = { format: 'png', fromSurface: true }
  let width = 0
  let height = 0
  if (fullPage) {
    const metrics = await cdp.send('Page.getLayoutMetrics', {}, 10000)
    const size = metrics.cssContentSize || metrics.contentSize
    if (size) {
      width = Math.min(4096, Math.max(1, Math.ceil(size.width)))
      height = Math.min(20000, Math.max(1, Math.ceil(size.height)))
      params.captureBeyondViewport = true
      params.clip = { x: 0, y: 0, width, height, scale: 1 }
    }
  }
  const result = await cdp.send('Page.captureScreenshot', params, 30000)
  const bytes = Buffer.from(result.data || '', 'base64')
  fs.writeFileSync(file, bytes)
  return { file, bytes: bytes.length, width, height }
}

function assertValue(step, actual, label) {
  const value = actual === null || actual === undefined ? '' : String(actual)
  if (step.eq !== undefined && value !== String(step.eq)) throw new Error(label + ' 不等于 ' + short(step.eq) + '，实际 ' + short(value))
  if (step.contains !== undefined && !value.includes(String(step.contains))) throw new Error(label + ' 不包含 ' + short(step.contains) + '，实际 ' + short(value))
  if (step.regex !== undefined && !new RegExp(step.regex).test(value)) throw new Error(label + ' 不匹配 /' + step.regex + '/，实际 ' + short(value))
  if (step.eq === undefined && step.contains === undefined && step.regex === undefined && value === '') throw new Error(label + ' 为空')
}

async function runOneStep(cdp, step, context) {
  const timeout = Math.min(120000, step.timeout || context.defaultTimeout)
  const index = step.index || 0
  switch (step.action) {
    case 'open': {
      const target = resolveStepUrl(step.open, context.currentUrl)
      await navigate(cdp, target, timeout)
      context.currentUrl = target
      return {}
    }
    case 'waitFor':
      await waitForSelector(cdp, step.waitFor, index, timeout)
      return {}
    case 'waitForVisible':
      await waitForVisible(cdp, step.waitForVisible, index, timeout)
      return {}
    case 'waitForStable':
      await waitForStable(cdp, step.waitForStable, index, timeout)
      return {}
    case 'waitForGone':
      await waitForGone(cdp, step.waitForGone, step.index, timeout)
      return {}
    case 'waitForText':
      await waitForText(cdp, step, timeout)
      return {}
    case 'hostTheme':
    case 'hostPopup': {
      const value = step[step.action]
      const method = step.action === 'hostTheme' ? 'theme' : value === 'close' ? 'closeAll' : 'open'
      const ok = await evaluate(cdp, '(() => { const host = window.__sbxHostPreview; ' +
        'if (!host || typeof host.' + method + ' !== "function") return false; ' +
        'return host.' + method + '(' + JSON.stringify(value) + ') !== false })()', timeout)
      if (!ok) throw new Error('当前预览不支持 ' + step.action + ' ' + value + '，请检查宿主预览版本与弹窗名称')
      return { value }
    }
    case 'tap':
    case 'hover':
      await pointSelector(cdp, step[step.action], index, timeout, step.action)
      return {}
    case 'click':
      await clickSelector(cdp, step.click, index, timeout)
      return {}
    case 'type': {
      await clickSelector(cdp, step.selector, index, timeout)
      if (step.clear) {
        await evaluate(cdp, '(() => { const el = ' + queryAllExpr(step.selector) + '[' + index + ']; if (!el) return false; el.focus(); if ("value" in el) el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); return true })()', timeout)
      }
      await cdp.send('Input.insertText', { text: step.type }, timeout)
      return {}
    }
    case 'press': {
      if (step.selector) await clickSelector(cdp, step.selector, index, timeout)
      await pressKey(cdp, step.press)
      return {}
    }
    case 'expectCount': {
      const count = await evaluate(cdp, queryAllExpr(step.selector) + '.length', timeout)
      if (step.gte !== undefined && count < Number(step.gte)) throw new Error('元素数量 ' + count + ' 小于 ' + step.gte + '：' + step.selector)
      if (step.lte !== undefined && count > Number(step.lte)) throw new Error('元素数量 ' + count + ' 大于 ' + step.lte + '：' + step.selector)
      if (step.eq !== undefined && count !== Number(step.eq)) throw new Error('元素数量 ' + count + ' 不等于 ' + step.eq + '：' + step.selector)
      if (step.gte === undefined && step.lte === undefined && step.eq === undefined && count !== step.expectCount) throw new Error('元素数量 ' + count + ' 不等于 ' + step.expectCount + '：' + step.selector)
      return { count }
    }
    case 'expectText': {
      if (step.selector) await waitForSelector(cdp, step.selector, index, timeout)
      const text = await evaluate(cdp, textExpression(step.selector || null, index), timeout)
      if (text === null) throw new Error('元素不存在：' + step.selector)
      if (!matchesText(text, step, true)) throw new Error('文本不符合预期：' + short(text, 400))
      return { text: short(text, 200) }
    }
    case 'expectStyle':
    case 'expectAttr': {
      const selector = step[step.action]
      await waitForSelector(cdp, selector, index, timeout)
      const style = step.action === 'expectStyle'
      const name = JSON.stringify(step.name)
      const read = style ? 'getComputedStyle(el).getPropertyValue(' + name + ').trim()' : 'el.getAttribute(' + name + ')'
      const value = await evaluate(cdp, '(() => { const el = ' + queryAllExpr(selector) + '[' + index + ']; return el ? ' + read + ' : null })()', timeout)
      assertValue(step, value, (style ? '计算样式 ' : '属性 ') + step.name)
      return { value: short(value, 200) }
    }
    case 'expectVisible': {
      await waitForSelector(cdp, step.expectVisible, index, timeout)
      const state = await evaluate(cdp, visibilityStateExpr(step.expectVisible, index), timeout)
      if (!state || !state.exists) throw new Error('元素不存在：' + step.expectVisible)
      if (!state.visible) {
        throw new Error('元素不可见：' + step.expectVisible + ' ' + JSON.stringify({
          display: state.display,
          visibility: state.visibility,
          opacity: state.opacity,
          width: state.width,
          height: state.height,
          ancestorHidden: state.ancestorHidden
        }))
      }
      return { width: state.width, height: state.height }
    }
    case 'expectValue': {
      await waitForSelector(cdp, step.expectValue, index, timeout)
      const info = await evaluate(
        cdp,
        '(() => { const el = ' + queryAllExpr(step.expectValue) + '[' + index + ']; if (!el) return null; const hasValue = ("value" in el) || el.getAttribute("value") !== null; const value = "value" in el ? el.value : el.getAttribute("value"); return { value, tagName: String(el.tagName || "").toLowerCase(), hasValue }; })()',
        timeout
      )
      if (!info) throw new Error('元素不存在：' + step.expectValue)
      try {
        assertValue(step, info.value, '值')
      } catch (err) {
        if (!info.hasValue) {
          throw new Error(err.message + '（提示：<' + info.tagName + '> 不是表单控件，没有 value；若要断言展示文本请改用 expectText）')
        }
        throw err
      }
      return { value: short(info.value, 200) }
    }
    case 'expectTargets': {
      await waitForSelector(cdp, step.expectTargets, 0, timeout)
      const args = JSON.stringify([step.expectTargets, step])
      const audit = await evaluate(cdp, '(' + inspectTargets.toString() + ')(...' + args + ')', timeout)
      if (!audit.count || audit.issues.length) {
        const error = new Error('点击区域异常 ' + step.expectTargets + ' ' + JSON.stringify(audit))
        error.audit = audit
        throw error
      }
      return { count: audit.count, value: audit }
    }
    case 'reload':
      // An opaque sandbox reload can lose SameSite=Strict. Navigate directly like the first open.
      if (context.previewUrl === context.currentUrl && /^https?:\/\/[^/]+\/mmd\/preview\//.test(context.currentUrl)) {
        let restore
        try {
          if (step.reload === 'keep') {
            const url = JSON.stringify(context.currentUrl)
            const snapshot = await evaluate(cdp, 'location.href === ' + url + ' && window.__mmdSaveForReload?.(true)', timeout)
            if (!snapshot) throw new Error('预览缺少本地存储模拟，请重新生成预览')
            const source = 'if(window===top && location.href===' + url +
              ') window.__mmdPreviewLocalV1=' + JSON.stringify(snapshot)
            restore = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source }, timeout)
          }
          await navigate(cdp, context.currentUrl, timeout)
        } finally {
          if (restore) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: restore.identifier }, timeout)
        }
        return {}
      }
      if (step.reload === 'keep') throw new Error('保留偏好刷新仅支持当前 MMD 预览')
      await cdp.send('Page.reload', { ignoreCache: true }, timeout)
      await sleep(80)
      await waitForDocument(cdp, timeout)
      return {}
    case 'expectScreenshot':
    case 'screenshot': {
      const name = step.expectScreenshot ? 'visual/' + step.expectScreenshot : step.screenshot || ('shot-' + (context.stepNumber + 1) + '.png')
      const file = safeOutputFile(context.outputDir, name, 'shot.png')
      const shot = await captureScreenshot(cdp, file, step.fullPage === true || context.fullPageScreenshots)
      context.screenshots.push({ name, file, bytes: shot.bytes, fullPage: step.fullPage === true || context.fullPageScreenshots })
      if (step.expectScreenshot) await compareScreenshot(step, file, context)
      return { file, bytes: shot.bytes }
    }
    case 'evaluate': {
      const value = await evaluate(cdp, step.evaluate, timeout)
      const serialized = short(value, 4000)
      return { value: serialized }
    }
    default:
      throw new Error('未知 action：' + step.action)
  }
}

async function finalPageInfo(cdp) {
  try {
    return await evaluate(cdp, '({ url: location.href, title: document.title })', 5000)
  } catch { return null }
}

async function collectSimSbkWarnings(cdp) {
  try {
    const list = await evaluate(cdp, '(() => { const s = window.__MMD_SANDBOX_SIM__; const d = s && Array.isArray(s.debug) ? s.debug : []; return d.filter((line) => /\\[SBK\\]\\s+WARN\\b/.test(String(line))).map((line) => String(line)); })()', 5000)
    return Array.isArray(list) ? list : []
  } catch { return [] }
}

function extractSbkWarn(text) {
  const s = String(text || '')
  const m = /\[SBK\]\s+WARN\b[\s\S]*/.exec(s)
  if (m) return short(m[0].trim(), 2000)
  return null
}

/**
 * Run a plan against one URL. The browser and profile are always cleaned up;
 * assertion failures are data, launch failures are thrown for the tool wrapper.
 */
export async function runUiPlan(options = {}) {
  const plan = normalizePlan(options.plan)
  const baselineMode = options.baselineMode ?? 'compare'
  assert(['compare', 'create', 'update'].includes(baselineMode), '无效的 baselineMode')
  const url = String(options.url || '').trim()
  if (!url) throw new Error('runUiPlan 需要 url')
  // options.timeout is the per-step default; navigation still has its own
  // 30-second ceiling below. Keep plan.timeout as the fallback when omitted.
  let defaultTimeout = plan.defaultTimeout
  if (options.timeout !== undefined) {
    const value = Number(options.timeout)
    assert(Number.isInteger(value) && value >= 100 && value <= 120000, 'timeout 必须是 100..120000 的整数')
    defaultTimeout = value
  }
  const timeoutMs = Math.max(1000, Number(options.timeout) || 120000)
  const outputDir = path.resolve(options.outputDir || fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-')))
  fs.mkdirSync(outputDir, { recursive: true })
  const startedAt = new Date().toISOString()
  const started = Date.now()
  const screenshots = []
  const comparisons = []
  const steps = []
  const failures = []
  const consoleErrors = []
  const consoleWarnings = []
  const sbkWarnings = []
  const sbkWarnSeen = new Set()
  const pushSbkWarn = (raw) => {
    const msg = short(String(raw || '').trim(), 2000)
    if (!msg || sbkWarnSeen.has(msg)) return
    sbkWarnSeen.add(msg)
    sbkWarnings.push(msg)
  }
  const pageErrors = []
  const logErrors = []
  const requestUrls = new Map()
  const networkFailures = []
  const httpErrors = []
  const consoleCounts = { log: 0, info: 0, warning: 0, error: 0, debug: 0, other: 0 }
  const browser = await launchBrowser({
    executablePath: options.browserPath,
    headless: options.headed !== true,
    timeoutMs: 20000
  })
  const result = {
    ok: false,
    url,
    warmupUrl: options.warmupUrl || null,
    startedAt,
    durationMs: 0,
    viewport: plan.viewport,
    outputDir,
    steps,
    failures,
    warnings: [],
    summary: null,
    console: { counts: consoleCounts, errors: consoleErrors, warnings: consoleWarnings, sbkWarnings },
    pageErrors,
    logErrors,
    network: { failures: networkFailures, httpErrors },
    screenshots,
    comparisons,
    browser: { name: browser.name, path: browser.browserPath, headless: browser.headless },
    page: null,
    plan: { steps: plan.steps.length, unsafe: plan.unsafe, timeout: defaultTimeout }
  }
  let cdp = null
  try {
    cdp = await CDPConnection.connect(browser.wsUrl, { timeoutMs: 15000 })
    cdp.on('Runtime.consoleAPICalled', (params) => {
      const type = String(params.type || 'other')
      if (Object.hasOwn(consoleCounts, type)) consoleCounts[type] += 1
      else if (type === 'warn') consoleCounts.warning += 1
      else consoleCounts.other += 1
      const text = (params.args || []).map(remoteValue).join(' ')
      const sbkWarn = extractSbkWarn(text)
      if (sbkWarn) pushSbkWarn(sbkWarn)
      if (type === 'error') consoleErrors.push(short(text, 2000))
      else if (type === 'warning' || type === 'warn') {
        const trimmed = short(text, 2000)
        consoleWarnings.push(trimmed)
        if (!sbkWarn && /^\[SBK\]/.test(trimmed)) pushSbkWarn(trimmed)
      }
    })
    cdp.on('Runtime.exceptionThrown', (params) => {
      const detail = params.exceptionDetails || {}
      const exception = detail.exception || {}
      pageErrors.push(short(exception.description || exception.value || detail.text || '页面异常', 2000))
    })
    cdp.on('Log.entryAdded', (params) => {
      const entry = params.entry || {}
      if (entry.level === 'error') logErrors.push(short(entry.text || '', 1000) + (entry.url ? ' @ ' + entry.url : ''))
      else if (entry.level === 'warning') consoleWarnings.push(short(entry.text || '', 1000) + (entry.url ? ' @ ' + entry.url : ''))
    })
    cdp.on('Page.javascriptDialogOpening', (params) => {
      cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
      logErrors.push('自动处理对话框：' + short(params.message || '', 300))
    })
    cdp.on('Network.requestWillBeSent', (params) => {
      if (params.requestId && params.request) requestUrls.set(params.requestId, params.request.url || '')
    })
    cdp.on('Network.loadingFailed', (params) => {
      if (params.canceled) return
      const urlValue = requestUrls.get(params.requestId) || ''
      networkFailures.push({ url: urlValue, error: short(params.errorText || 'loadingFailed', 500), type: params.type || null })
    })
    cdp.on('Network.responseReceived', (params) => {
      const response = params.response || {}
      if (Number(response.status) >= 400) {
        httpErrors.push({ url: response.url || requestUrls.get(params.requestId) || '', status: response.status, type: params.type || null })
      }
    })

    await cdp.send('Page.enable', {}, 10000)
    await cdp.send('Runtime.enable', {}, 10000)
    await cdp.send('Network.enable', {}, 10000)
    try { await cdp.send('Log.enable', {}, 10000) } catch {}
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: plan.viewport.width,
      height: plan.viewport.height,
      deviceScaleFactor: 1,
      mobile: plan.viewport.mobile === true
    }, 10000)
    if (plan.viewport.mobile || plan.steps.some((step) => step.action === 'tap')) {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    }

    if (options.warmupUrl) {
      await navigate(cdp, options.warmupUrl, Math.min(30000, timeoutMs))
      await sleep(100)
    }
    await navigate(cdp, url, Math.min(30000, timeoutMs))
    let currentUrl = url
    const context = {
      previewUrl: url,
      baselineMode,
      baselineDir: options.baselineDir,
      viewport: plan.viewport,
      comparisons,
      outputDir,
      screenshots,
      stepNumber: 0,
      defaultTimeout,
      fullPageScreenshots: plan.fullPageScreenshots
    }
    for (let index = 0; index < plan.steps.length; index += 1) {
      const step = plan.steps[index]
      context.stepNumber = index
      const stepStarted = Date.now()
      const entry = { index, action: step.action, ok: false, durationMs: 0 }
      try {
        const detail = await runOneStep(cdp, step, { ...context, currentUrl })
        if (detail && detail.file) entry.file = detail.file
        if (detail && detail.bytes) entry.bytes = detail.bytes
        if (detail && detail.value !== undefined) entry.value = detail.value
        if (detail && detail.count !== undefined) entry.count = detail.count
        entry.ok = true
        entry.durationMs = Date.now() - stepStarted
        steps.push(entry)
        if (step.action === 'open') {
          currentUrl = resolveStepUrl(step.open, currentUrl)
        }
      } catch (error) {
        entry.ok = false
        entry.error = short(error && error.message ? error.message : String(error), 2000)
        entry.durationMs = Date.now() - stepStarted
        steps.push(entry)
        const failureItem = { index, action: step.action, error: entry.error }
        if (error.audit) failureItem.audit = error.audit
        if (plan.screenshotOnFailure) {
          try {
            const failureName = 'failure-step-' + (index + 1) + '.png'
            const file = safeOutputFile(outputDir, failureName, failureName)
            const shot = await captureScreenshot(cdp, file, false)
            screenshots.push({ name: failureName, file, bytes: shot.bytes, fullPage: false, failure: true, stepIndex: index })
            failureItem.screenshot = failureName
          } catch {}
        }
        failures.push(failureItem)
        if (plan.stopOnFailure) break
      }
    }
    result.page = await finalPageInfo(cdp)
    for (const line of await collectSimSbkWarnings(cdp)) {
      const extracted = extractSbkWarn(line)
      if (extracted) pushSbkWarn(extracted)
    }
  } catch (error) {
    failures.push({ index: null, action: 'setup', error: short(error && error.message ? error.message : String(error), 3000) })
  } finally {
    if (cdp) {
      try { cdp.close() } catch {}
    }
    try {
      const closed = await browser.close()
      if (closed && closed.ok === false) result.browser.cleanupWarning = short(closed.error || '', 1000)
    } catch (error) {
      result.browser.cleanupWarning = short(error.message || String(error), 1000)
    }
    result.durationMs = Date.now() - started
  }

  const stepFailures = steps.filter((step) => !step.ok)
  if (plan.failOnConsoleError && consoleErrors.length > 0) {
    failures.push({ index: null, action: 'console', error: '控制台有 ' + consoleErrors.length + ' 条 error：' + short(consoleErrors[0], 500) })
  }
  if (plan.failOnConsoleWarning && consoleWarnings.length > 0) {
    failures.push({ index: null, action: 'console-warn', error: '控制台有 ' + consoleWarnings.length + ' 条 warning：' + short(consoleWarnings[0], 500) })
  }
  if (plan.failOnSbkWarning && sbkWarnings.length > 0) {
    failures.push({ index: null, action: 'sbk-warn', error: 'SBK 运行时告警 ' + sbkWarnings.length + ' 条：' + short(sbkWarnings[0], 500) })
  }
  if (plan.failOnPageError && pageErrors.length > 0) {
    failures.push({ index: null, action: 'pageerror', error: '页面异常 ' + pageErrors.length + ' 条：' + short(pageErrors[0], 500) })
  }
  if (plan.failOnRequestError && (networkFailures.length > 0 || httpErrors.length > 0)) {
    failures.push({ index: null, action: 'network', error: '网络失败 ' + networkFailures.length + ' 条，HTTP 错误 ' + httpErrors.length + ' 条' })
  }
  result.warnings = [
    ...sbkWarnings.map((message) => ({ source: 'sbk', message })),
    ...consoleWarnings.filter((message) => !sbkWarnSeen.has(message)).map((message) => ({ source: 'console', message }))
  ]
  result.summary = {
    total: steps.length,
    passed: steps.length - stepFailures.length,
    failed: stepFailures.length,
    failures: failures.length,
    consoleErrors: consoleErrors.length,
    consoleWarnings: consoleWarnings.length,
    sbkWarnings: sbkWarnings.length,
    warnings: result.warnings.length,
    pageErrors: pageErrors.length,
    networkFailures: networkFailures.length,
    httpErrors: httpErrors.length
  }
  result.ok = failures.length === 0 && steps.length === plan.steps.length
  return result
}
