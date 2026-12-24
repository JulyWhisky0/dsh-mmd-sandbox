import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_SMOKE_PLAN, normalizePlan, runUiPlan } from '../lib/test/runner.mjs'
import { findBrowser } from '../lib/test/browser.mjs'
import { initProject } from '../lib/engine/project.mjs'
import { hostStyleCatalog } from '../lib/engine/host-styles.mjs'
import { registerWeb } from '../lib/web/server.mjs'

test('normalizePlan validates the data-only step language', () => {
  const plan = normalizePlan({
    viewport: { width: 900, height: 700 },
    steps: [
      { waitFor: '.root' },
      { waitForVisible: '.root' },
      { waitForStable: '.root' },
      { waitForGone: '.splash' },
      { click: '#go', index: 0 },
      { expectText: '', selector: '#out', contains: 'done' },
      { expectAttr: '#out', name: 'data-state', eq: 'done' },
      { screenshot: 'shots/one.png' }
    ]
  })
  assert.deepEqual(plan.viewport, { width: 900, height: 700 })
  assert.equal(plan.steps.length, 8)
  assert.equal(plan.steps[1].action, 'waitForVisible')
  assert.equal(plan.steps[2].action, 'waitForStable')
  assert.equal(plan.steps[3].action, 'waitForGone')
  assert.equal(plan.steps[4].action, 'click')
  assert.equal(plan.failOnConsoleError, true)
  assert.equal(plan.defaultTimeout, 10000)

  assert.throws(() => normalizePlan({ steps: [{ waitFor: '.a', click: '.b' }] }), /恰好有一个 action/)
  assert.throws(() => normalizePlan({ steps: [{ evaluate: '1 + 1' }] }), /unsafe=true/)
  assert.throws(() => normalizePlan({ steps: [{ hostTheme: 'system' }] }), /light.*dark/)
  for (const value of ['login', 'unknown', 'constructor']) {
    assert.throws(() => normalizePlan({ steps: [{ hostPopup: value }] }), /hostPopup/)
  }
  assert.throws(() => normalizePlan({ steps: [{ expectStyle: '.x' }] }), /expectStyle 需要 name/)
  assert.throws(() => normalizePlan({ steps: [{ waitFor: '.a', nope: 1 }] }), /未知字段/)
  assert.throws(() => normalizePlan({ steps: [{ open: 'file:///etc/passwd' }] }), /只支持 http/)
  assert.throws(() => normalizePlan({ steps: [{ expectCount: -1 }] }), /非负整数/)
  assert.throws(() => normalizePlan({ steps: [{ expectText: '', selector: '#out' }] }), /不能为空/)
  assert.throws(() => normalizePlan({ steps: [{ waitForGone: '.a', selector: '.b' }] }), /直接写在 waitForGone 值里/)
  assert.throws(() => normalizePlan({ steps: [{ waitForVisible: '.a', selector: '.b' }] }), /直接写在 waitForVisible 值里/)
  assert.throws(() => normalizePlan({ steps: [{ waitForStable: '.a', selector: '.b' }] }), /直接写在 waitForStable 值里/)

  assert.throws(() => normalizePlan({ viewport: { mobile: 1 }, steps: [{ tap: 'button' }] }), /mobile/)
  const smoke = normalizePlan(DEFAULT_SMOKE_PLAN)
  assert.equal(smoke.steps.length, 4)
  assert.deepEqual(smoke.steps[2], { expectCount: 1, selector: '.mmd-preview-root', action: 'expectCount' })
})

const browser = (() => {
  try { return findBrowser() } catch { return null }
})()

function dataUrl(html) {
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
}

test('preview QA plan rejects invalid thresholds and in-plan baseline updates', () => {
  for (const step of [
    { expectTargets: 'button', fontScale: 0 }, { expectTargets: 'button', minSize: -1 },
    { expectScreenshot: '../evil.png' }, { expectScreenshot: 'c:/bad.png' },
    { expectScreenshot: 'a.png', tolerance: 256 }, { expectScreenshot: 'a.png', maxDiffRatio: 1.01 }
  ]) assert.throws(() => normalizePlan({ steps: [step] }))
  assert.throws(() => normalizePlan({ steps: [{ expectScreenshot: 'a.png' }], baselineMode: 'update' }), /baselineMode/)
})

test('preview QA detects unreachable, small, wrapped and overlapping targets without clicking', { skip: !browser }, async t => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-hits-'))
  t.after(() => fs.rmSync(outputDir, { recursive: true, force: true }))
  const url = dataUrl(`<style>
    button{font:12px monospace;width:90px;height:44px;padding:0}
    #b{margin-left:-30px} #c{width:22px} i{position:fixed;left:10px;top:9px;width:45px;height:35px;background:red}
    </style><button id="a">A</button><button id="b">B</button><button id="c">C</button><i></i>
    <p><button id="long">hello world</button></p>
    <output>untouched</output><script>document.onclick=()=>document.querySelector("output").textContent="clicked"</script>`)
  const result = await runUiPlan({ url, outputDir, plan: {
    stopOnFailure: false, screenshotOnFailure: false,
    steps: [
      { expectTargets: '#long', singleLine: true },
      { expectTargets: 'button', singleLine: true, fontScale: 2 },
      { expectStyle: '#long', name: 'font-size', eq: '12px' },
      { expectText: 'untouched', selector: 'output' }
    ]
  } })
  assert.equal(result.failures.length, 1, JSON.stringify(result.failures))
  const reasons = result.failures[0].audit.issues.map(i => i.reason)
  for (const reason of ['overlap', 'blocked', 'small', 'wrapped']) assert.ok(reasons.includes(reason), JSON.stringify(reasons))
})

test('preview QA compares pixels, retains old baselines, separates viewports and writes a diff', { skip: !browser }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-pixels-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const run = (color, baselineMode, tolerance = 0, width = 320) => runUiPlan({
    url: dataUrl('<style>body{background:' + color + '}</style><body></body>'),
    baselineDir: path.join(dir, 'baselines'), baselineMode, outputDir: fs.mkdtempSync(path.join(dir, 'shots-')),
    plan: { viewport: { width, height: 420, mobile: true }, screenshotOnFailure: false,
      steps: [{ expectScreenshot: 'day/test.png', tolerance }] }
  })
  const created = await run('#222222', 'create')
  assert.equal(created.comparisons[0].recorded, true)
  const same = await run('#222222')
  assert.equal(same.ok, true, JSON.stringify(same.failures))
  assert.equal(same.comparisons[0].ratio, 0)
  const changed = await run('#ffffff', 'create')
  assert.equal(changed.ok, false)
  assert.equal(changed.comparisons[0].ratio, 1)
  assert.ok(fs.existsSync(changed.comparisons[0].diff))
  assert.equal((await run('#232323', 'compare', 1)).ok, true)
  assert.equal((await run('#222222', 'compare', 0, 390)).ok, false)
})

test('preview QA restores only simulated local preferences for explicit reload and iframe refresh', { skip: !browser }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-reload-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  initProject(root, { slug: 'prefs', name: '偏好' })
  const dir = path.join(root, 'projects', 'prefs', '.mmd')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'preview-inner.html'), `<body><output></output><script>
    document.querySelector("output").textContent=(localStorage.getItem("choice")||"empty")+"/"+(sessionStorage.getItem("temp")||"empty");
    localStorage.setItem("choice","night");sessionStorage.setItem("temp","live");
    if(parent!==window)parent.postMessage(document.querySelector("output").textContent,"*")
    </script></body>`)
  let handler
  registerWeb({ webServer: { register(r) { handler = r.handler; return () => {} } }, effect(fn) { return fn() }, get() { return null } }, { root })
  const server = http.createServer((req, res) => {
    // Treat our minimal fixture as a fresh preview so the workbench won't regenerate it.
    if (req.method === 'GET' && req.url.split('?')[0] === '/mmd/api/project/prefs/preview') {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify({ exists: true, stale: false, url: '/mmd/preview/prefs/' }))
    }
    return handler(req, res)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const warmupUrl = 'http://127.0.0.1:' + server.address().port + '/mmd/'
  const result = await runUiPlan({ warmupUrl, url: warmupUrl + 'preview/prefs/', outputDir: dir,
    plan: { steps: [
      { expectText: 'empty/empty', selector: 'output' }, { reload: 'keep' },
      { expectText: 'night/empty', selector: 'output' }, { reload: '' },
      { expectText: 'empty/empty', selector: 'output' }
    ] }
  })
  assert.equal(result.ok, true, JSON.stringify(result.failures))
  const frame = await runUiPlan({ url: warmupUrl, outputDir: dir, plan: { unsafe: true, steps: [
    { waitForText: '偏好', selector: '#title' },
    { evaluate: `const f=document.querySelector('#pv-frame');addEventListener('message', e=>{if(e.source===f.contentWindow)document.body.dataset.reading=e.data});true` },
    { click: '#btn-preview' },
    { waitFor: 'body[data-reading="empty/empty"]' },
    { click: '#pv-keep:enabled' },
    { waitFor: 'body[data-reading="night/empty"]', timeout: 3000 }
  ] } })
  assert.equal(frame.ok, true, JSON.stringify(frame.failures))
})

test('ui runner clicks, asserts and screenshots a real page', { skip: !browser }, async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-case-'))
  const html = `<!doctype html><html><head><title>ui-test</title></head><body>
    <button id="go" type="button">go</button>
    <output id="out" data-state="idle">idle</output>
    <script>
      document.getElementById('go').addEventListener('click', () => {
        const out = document.getElementById('out');
        out.textContent = 'clicked';
        out.setAttribute('data-state', 'done');
      });
    </script>
  </body></html>`
  try {
    const result = await runUiPlan({
      url: dataUrl(html),
      outputDir,
      plan: {
        steps: [
          { waitFor: '#go' },
          { expectText: 'idle', selector: '#out', eq: 'idle' },
          { expectAttr: '#out', name: 'data-state', eq: 'idle' },
          { click: '#go' },
          { expectText: 'clicked', selector: '#out', contains: 'clicked' },
          { expectAttr: '#out', name: 'data-state', eq: 'done' },
          { expectCount: 0, selector: '.root', eq: 0 },
          { screenshot: 'ok.png' },
          { evaluate: 'document.title' }
        ],
        unsafe: true
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.summary.total, 9)
    assert.equal(result.summary.failed, 0)
    assert.equal(result.console.counts.error, 0)
    assert.ok(result.screenshots.some((shot) => shot.name === 'ok.png'))
    assert.ok(fs.existsSync(path.join(outputDir, 'ok.png')))
    assert.equal(result.steps[8].value, 'ui-test')
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('ui runner validates its timeout before launching a browser', async () => {
  await assert.rejects(
    () => runUiPlan({ url: 'data:text/html,x', plan: { steps: [{ waitFor: 'x' }] }, timeout: 50 }),
    /100\.\.120000/
  )
})

test('ui runner fails on console errors by default', { skip: !browser }, async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-error-'))
  try {
    const result = await runUiPlan({
      url: dataUrl('<html><body><div id="x">x</div><script>console.error("boom")</script></body></html>'),
      outputDir,
      plan: { steps: [{ waitFor: '#x' }] }
    })
    assert.equal(result.ok, false)
    assert.equal(result.console.counts.error, 1)
    assert.ok(result.failures.some((failure) => failure.action === 'console'))
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('ui runner respects step.index for expectText and type clear', { skip: !browser }, async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-index-'))
  const html = `<!doctype html><html><body>
    <p class="item">first</p>
    <p class="item">second</p>
    <input class="box" value="old-0">
    <input class="box" value="old-1">
  </body></html>`
  try {
    const result = await runUiPlan({
      url: dataUrl(html),
      outputDir,
      plan: {
        steps: [
          { expectText: 'second', selector: '.item', index: 1, eq: 'second' },
          { type: 'new-1', selector: '.box', index: 1, clear: true },
          { expectValue: '.box', index: 0, eq: 'old-0' },
          { expectValue: '.box', index: 1, eq: 'new-1' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('workbench creates an SBK-free project and can enable the runtime', { skip: !browser }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-workbench-sbk-'))
  let handler
  registerWeb({
    webServer: { register(route) { handler = route.handler; return () => {} } },
    effect(fn) { fn() }, get() { return null }
  }, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
  })
  const select = (label, value) => ({
    evaluate: `(() => { const el = document.querySelector('select[aria-label="${label}"]'); el.value = "${value}"; el.dispatchEvent(new Event("change")); })()`
  })
  const result = await runUiPlan({
    url: 'http://127.0.0.1:' + server.address().port + '/mmd/',
    outputDir: path.join(root, 'shots'),
    plan: {
      unsafe: true, viewport: { width: 1280, height: 820 },
      steps: [
        { waitForVisible: '#btn-new-project' },
        { click: '#btn-new-project' },
        { type: 'text-card', selector: '#modal-body input[placeholder*="rainy-store"]' },
        { type: '文字卡', selector: '#modal-body input[placeholder*="雨夜便利店"]' },
        select('项目模板', 'off'),
        { click: '#modal-body button.primary' },
        { waitForText: '文字卡', selector: '#title' },
        { click: '#tab-rules' },
        { waitForText: '暂无场景规则', selector: '#view' },
        { click: '#view .subtabs button:last-child' },
        { waitFor: 'select[aria-label="模块装配"]' },
        { expectValue: 'select[aria-label="模块装配"]', eq: 'off' },
        { waitFor: '#view input[type="checkbox"]:disabled' },
        select('模块装配', 'all'),
        { waitFor: '#view input[type="checkbox"]:enabled' },
        { click: '#view button.primary' },
        { waitForText: 'SBK 基座配置已保存', selector: '#toast' }
      ]
    }
  })
  assert.equal(result.ok, true, JSON.stringify(result.failures))
  const src = path.join(root, 'projects/text-card/src')
  assert.equal(JSON.parse(fs.readFileSync(path.join(src, 'sbk.config.json'))).assets, undefined)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(src, 'worldbook.json'))), { entries: {} })
})

test('workbench publish tab renders live MMD homepage card preview with 0 console errors', { skip: !browser }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-workbench-ui-'))
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-workbench-shot-'))
  initProject(root, { slug: 'live-preview-card', name: '实时预览卡', summary: '初始简介' })
  let handler = null
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => { handler = null } } },
    effect(fn) { fn() },
    get() { return null }
  }
  registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const result = await runUiPlan({
      url: 'http://127.0.0.1:' + port + '/mmd/',
      outputDir,
      plan: {
        viewport: { width: 1280, height: 820 },
        steps: [
          { waitFor: '#tab-publish' },
          { waitForText: '实时预览卡', selector: '#title' },
          { click: '#tab-publish' },
          { waitFor: '.mmd-home-card' },
          { expectText: '实时预览卡', selector: '.mmd-home-title', contains: '实时预览卡' },
          { click: '[data-partition="反差"]' },
          { expectText: '反差', selector: '.mmd-home-pills', contains: '反差' },
          { click: '[data-partition="SFW"]' },
          { expectText: 'SFW', selector: '.mmd-home-sfw', eq: 'SFW' },
          { click: '[data-action="add-opening"]' },
          { waitFor: '.opening-item textarea' },
          { type: '开场选项测试指引', selector: '.opening-item textarea' },
          { screenshot: 'publish-tab.png' },
          { click: '#tab-assets' },
          { waitFor: '.asset-add-card' },
          { type: '测试立绘', selector: 'input[aria-label="新资产名字"]' },
          { type: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', selector: 'input[aria-label="新资产外链地址"]' },
          { click: '.asset-add-card button.primary' },
          { waitForText: '测试立绘', selector: '.asset-card-title' },
          { screenshot: 'assets-tab.png' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.console.counts.error, 0)
    assert.ok(fs.existsSync(path.join(outputDir, 'publish-tab.png')))
    assert.ok(fs.existsSync(path.join(outputDir, 'assets-tab.png')))
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})


test('host-styles interactive preview applies [data-host] CSS on opened popups without unsafe steps', async (t) => {
  if (!findBrowser() || typeof WebSocket !== 'function') { t.skip('Chromium/Edge or Node >=22 WebSocket not available'); return }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-host-'))
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-host-out-'))
  initProject(root, { slug: 'host-ui-card', name: '宿主弹窗预览卡', accent: '#ee4477' })
  const { hostStyleSet, previewProject } = await import('../lib/engine/project.mjs')
  hostStyleSet(root, 'host-ui-card', {
    css: [
      '[data-host="summary"] { background: rgb(18, 34, 56); color: rgb(240, 244, 250); }',
      '[data-host="model-setting"] { background: rgb(30, 20, 40); color: rgb(250, 240, 245); }'
    ].join('\n'),
    enabled: true
  })
  await previewProject(root, 'host-ui-card', {})

  let handler = null
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const result = await runUiPlan({
      warmupUrl: 'http://127.0.0.1:' + port + '/mmd/',
      url: 'http://127.0.0.1:' + port + '/mmd/preview/host-ui-card/',
      outputDir,
      plan: {
        viewport: { width: 1280, height: 800 },
        steps: [
          { waitFor: '.mmd-preview-root', timeout: 30000 },
          { hostTheme: 'light' },
          { hostPopup: 'summary' },
          { expectVisible: '[data-host="summary"]' },
          { expectStyle: '[data-host="summary"]', name: 'background-color', eq: 'rgb(18, 34, 56)' },
          { screenshot: 'host-summary.png' },
          { hostPopup: 'model-setting' },
          { expectVisible: '[data-host="model-setting"]' },
          { expectStyle: '[data-host="model-setting"]', name: 'background-color', eq: 'rgb(30, 20, 40)' },
          { expectStyle: '[data-host="model-setting"]', name: '--model-setting-remark-color', eq: '#5a6779' },
          { expectAttr: '[data-host="model-setting"]', name: 'class', contains: 'theme-light' },
          { hostTheme: 'dark' },
          { expectStyle: '[data-host="model-setting"] .mp-sw-desc', name: 'color', eq: 'rgb(197, 197, 197)' },
          { expectAttr: '[data-host="model-setting"]', name: 'class', contains: 'theme-dark' },
          { hostPopup: 'close' },
          { waitForGone: '[data-host="model-setting"]' },
          ...hostStyleCatalog().roots.flatMap(({ name }) => [
            { hostPopup: name },
            { expectVisible: '[data-open="on"] [data-host="' + name + '"]' }
          ]),
          { hostPopup: 'close' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.console.counts.error, 0)
    assert.equal(result.steps[1].value, 'light')
    assert.equal(hostStyleCatalog().roots.length, 21)
    assert.equal(result.steps[4].value, 'rgb(18, 34, 56)')
    assert.equal(result.steps[8].value, 'rgb(30, 20, 40)')
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})


test('Phase 3 SBK runtime components (collapsible HUD, delta/rating/meter/detail, choices, codex, map drill-down/back, dock badge, toast/sheet) work in browser with 0 console errors', async (t) => {
  if (!findBrowser() || typeof WebSocket !== 'function') { t.skip('Chromium/Edge or Node >=22 WebSocket not available'); return }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-sbk3-'))
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-sbk3-out-'))
  const slug = 'sbk3-ui-card'
  initProject(root, { slug, name: 'SBK3 交互验证卡' })
  const { writeProjectFile, previewProject } = await import('../lib/engine/project.mjs')
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.assets = 'auto'
  cfg.modes = { status: true, chrome: true, pinned: false, choices: true }
  cfg.choices = { tag: '选项', title: '行动建议', layout: 'grid', sendMode: 'draft', collapsible: true }
  cfg.schema = {
    title: '状态面板',
    collapsible: true,
    fields: [
      { key: '好感', type: 'bar', tone: 'love' },
      { key: '羁绊', type: 'rating', max: 5, icon: 'heart', tone: 'love' },
      { key: '行动点', type: 'meter', max: 4, tone: 'sp' },
      { key: '备忘', type: 'detail' }
    ]
  }
  cfg.components = {
    codex: {
      searchable: true, filterable: true,
      tab: { icon: 'book', label: '图鉴' },
      entries: [
        { id: 'c1', name: '林栖', desc: '便利店夜班', tags: ['主角'], detail: '雨夜守灯人。' },
        { id: 'c2', name: '黑猫', locked: true, lockedHint: '待解锁' }
      ]
    },
    map: {
      title: '街区总图',
      tab: { icon: 'map', label: '地图' },
      src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="%23222"/></svg>',
      marks: [
        { name: '便利店', x: 35, y: 45, icon: '店', desc: '暖光玻璃窗', map: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="%23334"/></svg>', marks: [{ name: '收银台', x: 50, y: 50, icon: '台' }] }
      ]
    }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  writeProjectFile(root, slug, 'src/beginning.txt', [
    '雨夜便利店灯火通明。',
    '[状态]',
    '好感: 68/100 (+5)',
    '羁绊: 3/5',
    '行动点: 2/4',
    '备忘: 她悄悄留了一杯热可可。',
    '[/状态]',
    '[选项]',
    'A|接过热可可|我接过热可可向她道谢|温柔',
    'B|转身离开|我转身走向雨夜|冷淡',
    '[/选项]'
  ].join('\n'))
  await previewProject(root, slug, {})

  let handler = null
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const result = await runUiPlan({
      warmupUrl: 'http://127.0.0.1:' + port + '/mmd/',
      url: 'http://127.0.0.1:' + port + '/mmd/preview/' + slug + '/',
      outputDir,
      plan: {
        viewport: { width: 1280, height: 800 },
        unsafe: true,
        steps: [
          { waitFor: '.sbk-snap--done', timeout: 30000 },
          { waitFor: '.sbk-choices--done', timeout: 30000 },
          { expectCount: 1, selector: '.sbk-delta--up' },
          { expectText: '+5', selector: '.sbk-delta--up', eq: '+5' },
          { expectCount: 3, selector: '.sbk-rating__on' },
          { expectCount: 2, selector: '.sbk-meter__seg--on' },
          { expectCount: 1, selector: '.sbk-detail' },
          { click: '.sbk-snap__tog' },
          { expectCount: 1, selector: '.sbk-snap--collapsed' },
          { click: '.sbk-snap__tog' },
          { click: '.sbk-ch__btn', index: 0 },
          { evaluate: 'window.sdk.input.get()' },
          { expectCount: 1, selector: '.sbk-toast' },
          { evaluate: 'SBK.ui.icons().length >= 24' },
          { evaluate: '(function(){var c=SBK.ui.codex({searchable:true,filterable:true,entries:[{id:"a",name:"林栖",tags:["主"],detail:"详情"},{id:"b",name:"黑猫",locked:true}]});var u=c.unlock("b");c.openDetail({name:"林栖",detail:"详情"});var hasOv=!!document.querySelector(".sbk-cdx-ov");c.closeDetail();return JSON.stringify({u:u,hasOv:hasOv});})()' },
          { evaluate: '(function(){var m=SBK.ui.map({title:"总图",src:"data:image/svg+xml,<svg xmlns=\\"http://www.w3.org/2000/svg\\"/>",marks:[{name:"店",x:30,y:40,map:"data:image/svg+xml,<svg xmlns=\\"http://www.w3.org/2000/svg\\"/>",marks:[{name:"台",x:50,y:50}]}]});m.pins()[0].click();var d1=m.depth();var p1=m.path().join(">");var backed=m.back();var d2=m.depth();return JSON.stringify({d1:d1,p1:p1,backed:backed,d2:d2});})()' },
          { evaluate: '(function(){var dk=SBK.ui.dock();dk.setBadge(0, 3);var hasBdg=!!document.querySelector(".sbk-dk__bdg");var sh=SBK.ui.sheet({title:"确认",message:"测试",actions:[{label:"好",tone:"accent"}]});var hasSh=!!document.querySelector(".sbk-sh");sh.close();SBK.ui.toast("t1",{duration:5000});SBK.ui.toast("t2",{duration:5000});SBK.ui.toast("t3",{duration:5000});var toastCount=document.querySelectorAll(".sbk-toast").length;var toastPe=getComputedStyle(document.querySelector(".sbk-toast")).pointerEvents;dk.open(0);var drwEl=document.querySelector(".sbk-drw");var openPe=drwEl?getComputedStyle(drwEl).pointerEvents:null;dk.close();var closedPe=drwEl?getComputedStyle(drwEl).pointerEvents:null;return JSON.stringify({hasBdg:hasBdg,hasSh:hasSh,toastCount:toastCount,toastPe:toastPe,closedPe:closedPe,openPe:openPe});})()' },
          { screenshot: 'sbk3-full.png' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.console.counts.error, 0, JSON.stringify(result.console.errors))
    assert.equal(result.steps[11].value, '我接过热可可向她道谢')
    assert.equal(result.steps[13].value, 'true')
    assert.deepEqual(JSON.parse(result.steps[14].value), { u: true, hasOv: true })
    assert.deepEqual(JSON.parse(result.steps[15].value), { d1: 2, p1: '总图>店', backed: true, d2: 1 })
    assert.deepEqual(JSON.parse(result.steps[16].value), { hasBdg: true, hasSh: true, toastCount: 2, toastPe: 'none', closedPe: 'none', openPe: 'auto' })
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('ui runner supports waitForGone (removed and hidden) and empty expectText with contains/regex', { skip: !browser }, async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-gone-'))
  const html = `<!doctype html><html><body>
    <div id="splash" style="width:120px;height:40px;">loading</div>
    <div id="fade" style="width:120px;height:40px;opacity:1;">fading</div>
    <button id="go" type="button">dismiss</button>
    <p id="msg">ready: ok-42</p>
    <script>
      document.getElementById('go').addEventListener('click', () => {
        setTimeout(() => { document.getElementById('splash').remove(); }, 60);
        setTimeout(() => { document.getElementById('fade').style.opacity = '0'; }, 80);
      });
    </script>
  </body></html>`
  try {
    const result = await runUiPlan({
      url: dataUrl(html),
      outputDir,
      plan: {
        steps: [
          { expectVisible: '#splash' },
          { expectVisible: '#fade' },
          { expectText: '', selector: '#msg', contains: 'ok-42' },
          { expectText: '', selector: '#msg', regex: 'ok-\\d+' },
          { click: '#go' },
          { waitForGone: '#splash', timeout: 5000 },
          { waitForGone: '#fade', timeout: 5000 }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.summary.passed, 7)
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('SBK 3.0 XML <状态>+[键=值] (gauge/quote/inline-choices/empty-skip/velvet-skin/presets) and 5 new components (wizard/roster/mods/gallery/ledger) work in browser with 0 console errors', async (t) => {
  if (!findBrowser() || typeof WebSocket !== 'function') { t.skip('Chromium/Edge or Node >=22 WebSocket not available'); return }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-sbk30-'))
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-sbk30-out-'))
  const slug = 'sbk30-xml-card'
  initProject(root, { slug, name: 'SBK 3.0 XML 全能卡' })
  const { writeProjectFile, previewProject, checkProject } = await import('../lib/engine/project.mjs')
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.assets = 'auto'
  cfg.presets = ['presets/velvet-rose.json', 'presets/dream-nebula.json']
  cfg.preset = '丝绒玫瑰'
  cfg.schema = { skin: 'velvet', collapsible: true }
  cfg.components = {
    wizard: {
      title: '开局捏人向导',
      splash: { eyebrow: 'SBK 3.0', title: '梦世界启动', lines: ['测试开屏动画'], duration: 2000 },
      steps: [
        {
          title: '身份',
          fields: [
            { id: 'name', label: '称呼', type: 'text', default: '旅人' },
            { id: 'origin', label: '出身', type: 'pills', default: 'dream', options: [{ id: 'dream', label: '梦境行者' }, { id: 'guest', label: '误入访客' }] },
            { id: 'mods', label: '开局 Mod', type: 'toggles', options: [
              { id: 'm1', label: '纯爱慢热', exclusiveGroup: 'pace' },
              { id: 'm2', label: '快节奏', exclusiveGroup: 'pace' }
            ] }
          ]
        }
      ]
    },
    roster: {
      portraits: [{ name: '图1', src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="%23834"/></svg>' }],
      initial: [{ id: 'n1', name: '哆来咪', type: '梦境支配者', role: '摇篮守望者', trait: '温柔慵懒', favor: 60 }]
    },
    mods: {
      items: [
        { id: 'a', label: '日常化', group: '规则', exclusiveGroup: 'g1', desc: '测试 Mod A' },
        { id: 'b', label: '克制模式', group: '规则', exclusiveGroup: 'g1', desc: '测试 Mod B' }
      ]
    },
    gallery: {
      items: [
        { id: 'cg1', name: '梦之摇篮', category: '场景', src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" fill="%23324"/></svg>', caption: '晨光微亮' },
        { id: 'cg2', name: '隐藏CG', category: '剧情', locked: true, lockedHint: '触发分支解锁' }
      ]
    },
    ledger: {
      items: [{ name: '梦日记', qty: 1, desc: '记载着梦世界居民的名单。' }],
      relations: [{ name: '哆来咪', value: 68, max: 100, stage: '亲密', note: '总是笑着照顾人。' }],
      quests: [{ title: '查阅梦日记', desc: '选择今日要造访的梦境居民。', status: 'active' }]
    }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  writeProjectFile(root, slug, 'src/beginning.txt', [
    '晨光从梦境的薄雾中渗进来，空气里飘着淡淡的甜香。',
    '',
    '<状态>',
    '[轮次=0]',
    '[地点=梦世界深层·梦之摇篮]',
    '',
    '[姓名=哆来咪·苏伊特]',
    '[唇舌=38|嘴唇微肿泛着水光，保留完整中文标点，不会被拆成标签胶囊。]',
    '[心绪=76|心跳平稳而温热，眼底藏着温柔的笑意与期待。]',
    '[双手=52|右手握着自己的梦日记，指腹还残留着余温。]',
    '[内心=唔♡……今天的安排，想先听听{{user}}的想法呢。]',
    '',
    '[总结={{user}}与哆来咪在梦之摇篮苏醒，递上梦日记询问接下来的行程。]',
    '[规则=]',
    '[选项=翻开日记|查阅当前梦世界中可召唤的居民名单]',
    '[选项=提出要求|直接向哆来咪说出想要召唤的角色或玩法]',
    '[选项=交给她安排|由角色自己决定今天的节目安排]',
    '</状态>'
  ].join('\n'))

  const chk = await checkProject(root, slug, {}, { build: true })
  assert.equal(chk.ok, true, JSON.stringify(chk.problems))
  await previewProject(root, slug, {})

  let handler = null
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const result = await runUiPlan({
      warmupUrl: 'http://127.0.0.1:' + port + '/mmd/',
      url: 'http://127.0.0.1:' + port + '/mmd/preview/' + slug + '/',
      outputDir,
      plan: {
        viewport: { width: 1280, height: 860 },
        unsafe: true,
        steps: [
          { waitFor: '.sbk-snap--done', timeout: 30000 },
          { expectCount: 1, selector: '.sbk-skin--velvet' },
          { expectCount: 1, selector: '.sbk-hero' },
          { expectText: '', selector: '.sbk-hero__nm', eq: '哆来咪·苏伊特' },
          { expectCount: 3, selector: '.sbk-g' },
          { expectCount: 1, selector: '.sbk-g--high' },
          { expectText: '', selector: '.sbk-g__desc', index: 0, contains: '保留完整中文标点，不会被拆成标签胶囊。' },
          { expectCount: 1, selector: '.sbk-qt' },
          { expectCount: 1, selector: '.sbk-sum' },
          { expectCount: 0, selector: '.sbk-rules' },
          { expectCount: 3, selector: '.sbk-ic__btn' },
          { click: '.sbk-ic__btn', index: 0 },
          { evaluate: 'window.sdk.input.get()' },
          { screenshot: 'sbk30-status.png' },
          { evaluate: '(function(){var w=SBK.ui.wizard({title:"测向导",steps:[{title:"步1",fields:[{id:"m",label:"Mod",type:"toggles",options:[{id:"a",label:"A",exclusiveGroup:"x"},{id:"b",label:"B",exclusiveGroup:"x"}]}]}]});w.open(false);var opts=document.querySelectorAll(".sbk-wiz__opt");opts[0].click();opts[1].click();var v=w.values();w.close();var md=SBK.ui.mods({items:[{id:"x",label:"X",exclusiveGroup:"e"},{id:"y",label:"Y",exclusiveGroup:"e"}]});md.set("x",true);md.set("y",true);var act=md.active().map(function(i){return i.id;});var ros=SBK.ui.roster({initial:[{name:"小雪"}]});ros.roll();var gal=SBK.ui.gallery({items:[{id:"g1",name:"图",src:"data:image/svg+xml,<svg/>",locked:true}]});var un=gal.unlock("g1");var ldg=SBK.ui.ledger({items:[{name:"钥匙",qty:2}]});return JSON.stringify({wiz:v.m,mods:act,ros:ros.count(),un:un,ldg:ldg.tab()});})()' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.console.counts.error, 0, JSON.stringify(result.console.errors))
    assert.equal(result.summary.sbkWarnings, 0, JSON.stringify(result.warnings))
    assert.equal(result.steps[12].value, '翻开日记：查阅当前梦世界中可召唤的居民名单')
    assert.deepEqual(JSON.parse(result.steps[14].value), { wiz: ['b'], mods: ['y'], ros: 1, un: true, ldg: 'items' })
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('ui runner captures runtime SBK.warn into summary warnings and fails when failOnSbkWarning is enabled', async (t) => {
  if (!findBrowser() || typeof WebSocket !== 'function') { t.skip('Chromium/Edge or Node >=22 WebSocket not available'); return }
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-sbkwarn-'))
  const html = '<!doctype html><meta charset="utf-8"><div id="ok">ready</div><script>'
    + 'window.__MMD_SANDBOX_SIM__ = { debug: ["[SBK] WARN boot: unknown component key \\"npcs\\" ignored"] };'
    + 'console.log("[sdk.debug]", "[SBK]", "WARN boot: unknown component key \\"npcs\\" ignored");'
    + 'console.warn("regular browser warning");'
    + '</script>'
  const url = 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
  try {
    const soft = await runUiPlan({
      url,
      outputDir: outDir,
      plan: { steps: [{ waitFor: '#ok' }] }
    })
    assert.equal(soft.ok, true, JSON.stringify(soft.failures))
    assert.equal(soft.summary.sbkWarnings, 1, JSON.stringify(soft.summary))
    assert.equal(soft.summary.consoleWarnings, 1, JSON.stringify(soft.summary))
    assert.equal(soft.summary.warnings, 2, JSON.stringify(soft.warnings))
    assert.match(soft.console.sbkWarnings[0], /unknown component key/)
    assert.ok(soft.warnings.some((w) => w.source === 'sbk' && /unknown component key/.test(w.message)))

    const strict = await runUiPlan({
      url,
      outputDir: outDir,
      plan: { failOnSbkWarning: true, steps: [{ waitFor: '#ok' }] }
    })
    assert.equal(strict.ok, false)
    assert.ok(strict.failures.some((f) => f.action === 'sbk-warn' && /SBK 运行时告警/.test(f.error)), JSON.stringify(strict.failures))
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true })
  }
})

test('workbench preserves scroll position across content, worldbook, files and rules tabs and omits first-char avatars', async (t) => {
  if (!findBrowser() || typeof WebSocket !== 'function') { t.skip('Chromium/Edge or Node >=22 WebSocket not available'); return }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-scroll-'))
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-scroll-out-'))
  const slug = 'scroll-card'
  initProject(root, { slug, name: '滚动保持测试卡' })
  const dir = path.join(root, 'projects', slug)

  // Enable schema content with 30 records (no imageField) to test both scroll and no .char-ph avatars
  const metaPath = path.join(dir, 'project.json')
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  meta.content = { schema: 'content.schema.json', file: 'content.json' }
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
  fs.writeFileSync(path.join(dir, 'src', 'content.schema.json'), JSON.stringify({
    version: 1,
    types: {
      character: {
        label: '角色',
        fields: [
          { key: 'name', label: '姓名', type: 'text', required: true },
          { key: 'bio', label: '简介', type: 'longtext' }
        ]
      }
    },
    collections: {
      characters: { label: '角色', type: 'character', titleField: 'name' }
    }
  }, null, 2) + '\n')
  const records = Array.from({ length: 30 }, (_, i) => ({
    id: 'char_' + String(i + 1).padStart(2, '0'),
    name: '测试角色' + String(i + 1).padStart(2, '0'),
    bio: '第 ' + (i + 1) + ' 号角色的详细设定文本。'
  }))
  fs.writeFileSync(path.join(dir, 'src', 'content.json'), JSON.stringify({
    version: 1,
    collections: { characters: records },
    singletons: {}
  }, null, 2) + '\n')

  // Populate 30 worldbook entries
  const wbEntries = {}
  for (let i = 0; i < 30; i += 1) {
    wbEntries[String(i)] = {
      uid: i,
      comment: '世界书条目' + String(i + 1).padStart(2, '0'),
      disable: false,
      constant: i % 3 === 0,
      position: 4,
      role: 0,
      depth: 4,
      order: 100,
      probability: '100.00',
      key: '["关键词' + (i + 1) + '"]',
      keysecondary: '[]',
      content: '这是世界书条目 ' + (i + 1) + ' 的正文内容。'
    }
  }
  fs.writeFileSync(path.join(dir, 'src', 'worldbook.json'), JSON.stringify({ entries: wbEntries }, null, 2) + '\n')

  // Populate 25 external rule files & sceneRules so both Files tree and Rules list overflow
  const rulesDir = path.join(dir, 'src', 'rules')
  fs.mkdirSync(rulesDir, { recursive: true })
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = []
  for (let i = 0; i < 25; i += 1) {
    const id = 'rule_' + String(i + 1).padStart(2, '0')
    fs.writeFileSync(path.join(rulesDir, id + '.txt'), '规则文件内容 ' + id + '\n')
    cfg.sceneRules.push({
      scriptName: '测试规则_' + String(i + 1).padStart(2, '0'),
      findRegex: '/\\[' + id + '\\]/g',
      replaceString: '@file:rules/' + id + '.txt'
    })
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  let handler = null
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const result = await runUiPlan({
      url: 'http://127.0.0.1:' + port + '/mmd/',
      outputDir,
      plan: {
        viewport: { width: 1280, height: 720 },
        unsafe: true,
        steps: [
          { waitFor: '#tab-content[aria-hidden="false"]' },
          { waitForText: '滚动保持测试卡', selector: '#title' },

          // 1. 内容数据：无首字头像 + 选条目和保存不回顶（同时验证列表滚动与主视图滚动）
          { click: '#tab-content' },
          { waitFor: '.char-list .char' },
          { expectCount: 0, selector: '.char-ph' },
          { evaluate: '(function(){ var el = document.querySelector(".char-list"); el.scrollTop = 360; return el.scrollTop; })()' },
          { evaluate: '(function(){ var item = document.querySelectorAll(".char-list .char")[10]; item.click(); return document.querySelector(".char-list").scrollTop; })()' },
          { expectText: 'char_11', selector: '.content-grid .card .tag', eq: 'char_11' },
          { click: '.page-wide button.primary' },
          { waitForText: '内容数据已保存', selector: '#toast' },
          { evaluate: 'document.querySelector(".char-list").scrollTop' },

          // 2. 世界书：选条目和保存不回顶
          { click: '#tab-worldbook' },
          { waitFor: '.wb-list .list-item' },
          { evaluate: '(function(){ var el = document.querySelector(".wb-list"); el.scrollTop = 300; return el.scrollTop; })()' },
          { evaluate: '(function(){ var item = document.querySelectorAll(".wb-list .list-item")[12]; item.click(); return document.querySelector(".wb-list").scrollTop; })()' },
          { expectValue: '.wb-head-grid input', eq: '世界书条目13' },
          { click: '.page-wide button.primary' },
          { waitForText: '世界书已保存', selector: '#toast' },
          { evaluate: 'document.querySelector(".wb-list").scrollTop' },

          // 3. 文件：选文件不回顶，且折叠状态保持
          { click: '#tab-files' },
          { waitFor: '.tree .node' },
          { evaluate: '(function(){ var el = document.querySelector(".tree"); el.scrollTop = 240; return el.scrollTop; })()' },
          { evaluate: '(function(){ var nodes = Array.from(document.querySelectorAll(".tree .node")); var target = nodes.find(function(n){ return /rule_18\\.txt/.test(n.textContent); }); target.click(); return target.textContent.trim(); })()' },
          { waitForText: 'src/rules/rule_18.txt', selector: '.editor-head .path' },
          { evaluate: 'document.querySelector(".tree").scrollTop' },

          // 4. 规则：选规则不回顶
          { click: '#tab-rules' },
          { waitFor: '.wb-list .list-item' },
          { evaluate: '(function(){ var el = document.querySelector(".wb-list"); el.scrollTop = 240; return el.scrollTop; })()' },
          { evaluate: '(function(){ var item = document.querySelectorAll(".wb-list .list-item")[12]; item.click(); return item.textContent.trim(); })()' },
          { waitForText: '测试规则_13', selector: '.split h2' },
          { evaluate: 'document.querySelector(".wb-list").scrollTop' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.console.counts.error, 0, JSON.stringify(result.console.errors))
    const contentBefore = Number(result.steps[5].value)
    const contentAfterSelect = Number(result.steps[6].value)
    const contentAfterSave = Number(result.steps[10].value)
    assert.ok(contentBefore >= 200, 'content list should be scrollable: ' + contentBefore)
    assert.equal(contentAfterSelect, contentBefore, 'content list scroll should stay put after selecting record')
    assert.equal(contentAfterSave, contentBefore, 'content list scroll should stay put after saving data')

    const wbBefore = Number(result.steps[13].value)
    const wbAfterSelect = Number(result.steps[14].value)
    const wbAfterSave = Number(result.steps[18].value)
    assert.ok(wbBefore >= 150, 'worldbook list should be scrollable: ' + wbBefore)
    assert.equal(wbAfterSelect, wbBefore, 'worldbook list scroll should stay put after selecting entry')
    assert.equal(wbAfterSave, wbBefore, 'worldbook list scroll should stay put after saving worldbook')

    const filesBefore = Number(result.steps[21].value)
    const filesAfterSelect = Number(result.steps[24].value)
    assert.ok(filesBefore >= 120, 'files tree should be scrollable: ' + filesBefore)
    assert.equal(filesAfterSelect, filesBefore, 'files tree scroll should stay put after opening file')

    const rulesBefore = Number(result.steps[27].value)
    const rulesAfterSelect = Number(result.steps[30].value)
    assert.ok(rulesBefore >= 120, 'rules list should be scrollable: ' + rulesBefore)
    assert.equal(rulesAfterSelect, rulesBefore, 'rules list scroll should stay put after selecting rule')
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('ui runner supports waitForVisible, waitForStable (ignoring infinite animations), expectValue hint, fuzzy selector hints, and distinct failure screenshots', { skip: !browser }, async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-wait-stable-'))
  const html = `<!doctype html><html><head><style>
    @keyframes pulse { 0% { opacity: 0.4; } 50% { opacity: 1; } 100% { opacity: 0.4; } }
    .ed-ph { opacity: 0; visibility: hidden; pointer-events: none; transition: opacity 0.35s ease; width: 220px; height: 80px; }
    .ed-ph.ed-layer--phone { opacity: 1; visibility: visible; pointer-events: auto; }
    .ed-ph__view { padding: 8px; }
    .spinner { width: 12px; height: 12px; animation: pulse 1s linear infinite; }
  </style></head><body>
    <button id="open" type="button">打开</button>
    <div class="ed-ph">
      <div class="ed-ph__view">
        <span class="ed-label">已打开</span>
        <div class="spinner"></div>
      </div>
    </div>
    <script>
      document.getElementById('open').addEventListener('click', () => {
        document.querySelector('.ed-ph').classList.add('ed-layer--phone');
      });
    </script>
  </body></html>`
  try {
    const passRes = await runUiPlan({
      url: dataUrl(html),
      outputDir: path.join(outputDir, 'pass'),
      plan: {
        steps: [
          { waitFor: '.ed-ph' },
          { click: '#open' },
          { waitForVisible: '.ed-ph__view', timeout: 5000 },
          { waitForStable: '.ed-ph', timeout: 5000 },
          { expectVisible: '.ed-ph__view' },
          { expectText: '已打开', selector: 'span.ed-label', eq: '已打开' }
        ]
      }
    })
    assert.equal(passRes.ok, true, JSON.stringify(passRes.failures))
    assert.equal(passRes.summary.passed, 6)

    const failDir = path.join(outputDir, 'fail')
    const failRes = await runUiPlan({
      url: dataUrl(html),
      outputDir: failDir,
      plan: {
        stopOnFailure: false,
        steps: [
          { expectVisible: '.ed-ph__view' },
          { expectValue: 'span.ed-label', eq: '已打开' },
          { waitFor: '.ed-ph-view', timeout: 400 }
        ]
      }
    })
    assert.equal(failRes.ok, false)
    assert.equal(failRes.failures.length, 3, JSON.stringify(failRes.failures))
    assert.match(failRes.failures[0].error, /ancestorHidden/)
    assert.match(failRes.failures[1].error, /expectText/)
    assert.match(failRes.failures[2].error, /\.ed-ph__view/)
    assert.equal(failRes.failures[0].screenshot, 'failure-step-1.png')
    assert.equal(failRes.failures[1].screenshot, 'failure-step-2.png')
    assert.equal(failRes.failures[2].screenshot, 'failure-step-3.png')
    assert.ok(fs.existsSync(path.join(failDir, 'failure-step-1.png')))
    assert.ok(fs.existsSync(path.join(failDir, 'failure-step-2.png')))
    assert.ok(fs.existsSync(path.join(failDir, 'failure-step-3.png')))
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('Phase 1 SBK upgrades: ui-splash, flow-sheet ui-wizard (headerFields/dice/bind/filterBy/showWhen-clear/tip/custom-input/liveOutput), stacked ui-gallery & pearl-blush work with 0 errors', async (t) => {
  if (!findBrowser() || typeof WebSocket !== 'function') { t.skip('Chromium/Edge or Node >=22 WebSocket not available'); return }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-phase1-'))
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-phase1-out-'))
  const slug = 'sbk-phase1-ui'
  initProject(root, { slug, name: 'Phase1 UI 验证卡' })
  const { writeProjectFile, previewProject, checkProject } = await import('../lib/engine/project.mjs')
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.assets = 'auto'
  cfg.presets = ['presets/pearl-blush.json']
  cfg.preset = '珍珠绯霞'
  cfg.components = {
    splash: {
      eyebrow: 'PROLOGUE', title: '珍珠绯霞', subtitle: 'Phase 1 开屏引擎测试',
      lines: ['第一行诗意序言', '第二行世界导引'], effect: 'helix',
      ctaLabel: '进入配置', autoOpen: true, tab: { icon: 'spark', label: '开屏' }
    },
    wizard: {
      layout: 'sheet', title: '单页流车卡验证', liveOutput: true, autoOpen: false,
      tab: { icon: 'dice', label: '车卡' },
      headerFields: [
        { id: 'name', label: '姓名', type: 'text', default: '初雪', random: true, namePool: ['星野', '林栖'] },
        { id: 'age', label: '年龄', type: 'number', default: 20, min: 18, max: 40, randomMin: 19, randomMax: 24, unit: '岁', random: true }
      ],
      fields: [
        {
          id: 'camp', section: '身份设定', label: '阵营', type: 'pills', default: 'a',
          options: [
            { id: 'a', label: '学院派', tip: '学术背景深厚', bind: { pace: 'slow' } },
            { id: 'b', label: '游侠派', tip: '行动迅捷自由' },
            { id: 'cust', label: '自定义', input: 'text', inputPlaceholder: '填写自拟阵营' }
          ]
        },
        {
          id: 'role', section: '身份设定', label: '专职', type: 'pills', filterBy: 'camp', default: 'a1',
          options: [
            { id: 'a1', label: '炼金术士', parent: 'a' },
            { id: 'b1', label: '巡林客', parent: 'b' },
            { id: 'all1', label: '通用使者', parent: ['a', 'b'] }
          ]
        },
        { id: 'academyId', section: '身份设定', label: '学院编号', type: 'text', default: 'AC-01', showWhen: { field: 'camp', eq: 'a' } },
        { id: 'pace', section: '节奏偏好', label: '节奏', type: 'pills', default: 'fast', options: [{ id: 'slow', label: '慢热' }, { id: 'fast', label: '紧凑' }] }
      ]
    },
    gallery: {
      tab: { icon: 'image', label: '相册' },
      items: [
        {
          id: 'alb1', name: '夜色合集', category: '剧情',
          images: [
            'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="%23334"/></svg>',
            'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="%23534"/></svg>',
            'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="%23354"/></svg>'
          ]
        },
        {
          id: 'cg2', name: '清晨窗边', category: '日常',
          src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="%23445"/></svg>'
        }
      ]
    }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  writeProjectFile(root, slug, 'src/beginning.txt', '<状态>\n[轮次=0]\n[地点=星港]\n</状态>')

  const chk = await checkProject(root, slug, {}, { build: true })
  assert.equal(chk.ok, true, JSON.stringify(chk.problems))
  assert.equal(chk.warnings, 0, JSON.stringify(chk.problems))
  await previewProject(root, slug, {})

  let handler = null
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const result = await runUiPlan({
      warmupUrl: 'http://127.0.0.1:' + port + '/mmd/',
      url: 'http://127.0.0.1:' + port + '/mmd/preview/' + slug + '/',
      outputDir,
      plan: {
        viewport: { width: 1280, height: 860 },
        unsafe: true,
        steps: [
          { waitFor: '.sbk-spl--on', timeout: 30000 },
          { expectCount: 1, selector: 'canvas.sbk-spl__cv' },
          { click: '.sbk-spl__cta' },
          { expectCount: 0, selector: '.sbk-spl--on' },
          { waitFor: '.sbk-dk__tab', timeout: 10000 },
          { evaluate: '(function(){var tabs=document.querySelectorAll(".sbk-dk__tab");for(var i=0;i<tabs.length;i++){if(tabs[i].title==="车卡"){tabs[i].click();return true;}}return false;})()' },
          { waitFor: '.sbk-wiz--on', timeout: 5000 },
          { expectCount: 2, selector: '.sbk-wiz__hfld' },
          { expectText: '', selector: '.sbk-wiz__tip--on', contains: '✦ 学术背景深厚' },
          { evaluate: '(function(){var ps=document.querySelectorAll(".sbk-wiz__pill");for(var i=0;i<ps.length;i++){if(ps[i].textContent.indexOf("游侠派")>=0){ps[i].click();break;}}return true;})()' },
          { evaluate: '(function(){var html=document.querySelector(".sbk-wiz__body").textContent;return JSON.stringify({hasRoleA:html.indexOf("炼金术士")>=0,hasRoleB:html.indexOf("巡林客")>=0,hasAcad:html.indexOf("学院编号")>=0});})()' },
          { evaluate: '(function(){var ps=document.querySelectorAll(".sbk-wiz__pill");for(var i=0;i<ps.length;i++){if(ps[i].textContent.indexOf("学院派")>=0){ps[i].click();break;}}var ps2=document.querySelectorAll(".sbk-wiz__pill");for(var j=0;j<ps2.length;j++){if(ps2[j].textContent.indexOf("慢热")>=0){return ps2[j].classList.contains("sbk-wiz__pill--on");}}return false;})()' },
          { evaluate: '(function(){var ds=document.querySelectorAll(".sbk-wiz__dice");for(var i=0;i<ds.length;i++){if(ds[i].textContent.indexOf("随机全部")>=0){ds[i].click();break;}}var hs=document.querySelectorAll(".sbk-wiz__hfld input");return JSON.stringify({n:hs[0].value,a:Number(hs[1].value)});})()' },
          { evaluate: '(function(){var ps=document.querySelectorAll(".sbk-wiz__pill");for(var i=0;i<ps.length;i++){if(ps[i].textContent.indexOf("自定义")>=0){ps[i].click();break;}}return !!document.querySelector(".sbk-wiz__cust");})()' },
          { type: '星港孤儿', selector: '.sbk-wiz__cust' },
          { evaluate: 'document.querySelector(".sbk-wiz__out").value' },
          { click: '.sbk-wiz__ft .sbk-btn--accent' },
          { evaluate: 'window.sdk.input.get()' },
          { evaluate: '(function(){var b=document.querySelector(".sbk-sh__btn--accent, .sbk-sh__btn, .sbk-sh .sbk-x");if(b)b.click();var tabs=document.querySelectorAll(".sbk-dk__tab");for(var i=0;i<tabs.length;i++){if(tabs[i].title==="相册"){tabs[i].click();return true;}}return false;})()' },
          { expectCount: 0, selector: '.sbk-sh-wrap' },
          { waitForVisible: '.sbk-gal__card--alb', timeout: 5000 },
          { waitForStable: '.sbk-drw--on', timeout: 5000 },
          { expectText: '3P', selector: '.sbk-gal__cnt', eq: '3P' },
          { click: '.sbk-gal__card--alb' },
          { waitFor: '.sbk-gal-lb', timeout: 5000 },
          { expectCount: 3, selector: '.sbk-gal-lb__dot' },
          { expectCount: 1, selector: '.sbk-gal-lb__dl' },
          { click: '.sbk-gal-lb__arr--r' },
          { expectText: '', selector: '.sbk-gal-lb__nav', contains: '2 / 3' },
          { click: '.sbk-gal-lb .sbk-x' },
          { expectCount: 0, selector: '.sbk-gal-lb' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.console.counts.error, 0, JSON.stringify(result.console.errors))
    assert.equal(result.summary.sbkWarnings, 0, JSON.stringify(result.warnings))
    assert.equal(result.steps[5].value, 'true')
    assert.deepEqual(JSON.parse(result.steps[10].value), { hasRoleA: false, hasRoleB: true, hasAcad: false })
    assert.equal(result.steps[11].value, 'true')
    const rolled = JSON.parse(result.steps[12].value)
    assert.ok(['星野', '林栖'].includes(rolled.n), result.steps[12].value)
    assert.ok(rolled.a >= 19 && rolled.a <= 24, result.steps[12].value)
    assert.equal(result.steps[13].value, 'true')
    assert.match(result.steps[15].value, /星港孤儿/)
    assert.match(result.steps[17].value, /星港孤儿/)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('Phase 2 SBK phone suite: all 6 sub-apps (chat/music/shop/wallet/news/gallery), dock badge sync, draft-only send, and wallpaper switch work with 0 errors', async (t) => {
  if (!findBrowser() || typeof WebSocket !== 'function') { t.skip('Chromium/Edge or Node >=22 WebSocket not available'); return }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-phase2-'))
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-phase2-out-'))
  const slug = 'sbk-phase2-phone-ui'
  initProject(root, { slug, name: 'Phase2 手机 UI 验证卡' })
  const { writeProjectFile, previewProject, checkProject } = await import('../lib/engine/project.mjs')
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.assets = 'auto'
  cfg.presets = ['presets/pearl-blush.json']
  cfg.preset = '珍珠绯霞'
  cfg.components = {
    phone: {
      time: '2026-12-03T20:15',
      weather: '晴 · 22℃',
      currency: '¥',
      messagePrefix: '【手机】发给{name}：{text}',
      tab: { icon: 'phone', label: '手机' },
      apps: {
        chat: {
          title: '讯息',
          contacts: [
            { id: 'c1', name: '林栖', role: '星图师', relation: '搭档', bio: '擅长绘制深空航线', tags: ['冷静', '夜猫子'], unread: 2 },
            { id: 'c2', name: '沈夜', role: '机械师', unread: false }
          ],
          messages: [{ contact: 'c1', side: 'them', text: '港口见。', time: '20:00' }]
        },
        music: {
          title: '唱片',
          tracks: [
            { title: '星港夜曲', artist: 'A. Lin', duration: '03:20' },
            { title: '潮汐回响', artist: 'B. Shen', duration: '02:55' }
          ]
        },
        shop: {
          title: '补给站',
          items: [
            { id: 's1', name: '热咖啡', desc: '提神暖饮', price: 30, category: '饮品', icon: 'spark' },
            { id: 's2', name: '星盘模块', desc: '导航校准件', price: 120, category: '装备', icon: 'gear' }
          ]
        },
        wallet: { title: '零钱', balance: 200 },
        news: {
          title: '快报',
          items: [{
            id: 'n1', title: '极光观测窗口今夜开启', category: '天文', source: '港报', date: '今日',
            body: '第一段详情。\n\n第二段深度报道。',
            comments: [{ name: '路人甲', text: '已经架好望远镜！' }]
          }]
        },
        gallery: {
          title: '影集',
          albums: [{
            id: 'a1', name: '星港夜景',
            images: [
              'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="%23336"/></svg>',
              'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="%23633"/></svg>'
            ]
          }]
        }
      }
    }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  writeProjectFile(root, slug, 'src/beginning.txt', '<状态>\n[轮次=0]\n[地点=星港]\n</状态>')

  const chk = await checkProject(root, slug, {}, { build: true })
  assert.equal(chk.ok, true, JSON.stringify(chk.problems))
  assert.equal(chk.warnings, 0, JSON.stringify(chk.problems))
  await previewProject(root, slug, {})

  let handler = null
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const clickTile = (nm) => '(function(){var ts=document.querySelectorAll(".sbk-ph-tile");for(var i=0;i<ts.length;i++){if(ts[i].textContent.indexOf(' + JSON.stringify(nm) + ')>=0){ts[i].click();return true;}}return false;})()'
  const clickDockPhone = '(function(){var t=document.querySelector(".sbk-dk__tab[title=\\"手机\\"]");if(t){t.click();return true;}return false;})()'
  try {
    const result = await runUiPlan({
      warmupUrl: 'http://127.0.0.1:' + port + '/mmd/',
      url: 'http://127.0.0.1:' + port + '/mmd/preview/' + slug + '/',
      outputDir,
      plan: {
        viewport: { width: 1280, height: 860 },
        unsafe: true,
        steps: [
          { waitFor: '.sbk-dk__tab[title="手机"]', timeout: 15000 },
          { expectText: '3', selector: '.sbk-dk__tab[title="手机"] .sbk-dk__bdg', eq: '3' },
          { evaluate: clickDockPhone },
          { waitFor: '.sbk-ph--on', timeout: 5000 },
          { expectText: '20:15', selector: '.sbk-ph-clk', eq: '20:15' },
          { expectText: '', selector: '.sbk-ph-dt', contains: '12月3日' },
          { expectCount: 6, selector: '.sbk-ph-tile' },
          // Chat + Contact + Draft-only send + unread dock badge update
          { evaluate: clickTile('讯息') },
          { waitFor: '.sbk-phc-row', timeout: 5000 },
          { click: '.sbk-phc-row' },
          { waitFor: '.sbk-phc-bub', timeout: 5000 },
          { expectText: '港口见。', selector: '.sbk-phc-bub', eq: '港口见。' },
          { click: '.sbk-ph-hbtn[title="联系人详情"]' },
          { waitFor: '.sbk-phc-bio', timeout: 5000 },
          { expectText: '', selector: '.sbk-phc-bio', contains: '擅长绘制深空航线' },
          { click: '.sbk-ph-hbtn[title="返回"]' },
          { waitFor: '.sbk-phc-in', timeout: 5000 },
          { type: '今晚八点见', selector: '.sbk-phc-in' },
          { click: '.sbk-phc-send' },
          { waitForGone: '.sbk-ph--on', timeout: 5000 },
          { evaluate: 'window.sdk.input.get()' },
          { expectText: '1', selector: '.sbk-dk__tab[title="手机"] .sbk-dk__bdg', eq: '1' },
          // Re-open phone -> Music (shuffle/repeat mutual exclusion + track switch)
          { evaluate: clickDockPhone },
          { waitFor: '.sbk-ph--on', timeout: 5000 },
          { evaluate: clickTile('唱片') },
          { waitFor: '.sbk-phm-ti', timeout: 5000 },
          { expectText: '星港夜曲', selector: '.sbk-phm-ti', eq: '星港夜曲' },
          { click: 'button[title="随机播放"]' },
          { expectCount: 1, selector: 'button[title="随机播放"].sbk-phm-ctl--on' },
          { click: 'button[title="单曲循环"]' },
          { evaluate: 'JSON.stringify({sh:document.querySelector("button[title=\\"随机播放\\"]").classList.contains("sbk-phm-ctl--on"),rp:document.querySelector("button[title=\\"单曲循环\\"]").classList.contains("sbk-phm-ctl--on")})' },
          { click: '.sbk-phm-prow', index: 1 },
          { expectText: '潮汐回响', selector: '.sbk-phm-ti', eq: '潮汐回响' },
          { click: '.sbk-ph__hbar' },
          // Shop + Cart + Wallet checkout
          { waitFor: '.sbk-ph-tile', timeout: 5000 },
          { evaluate: clickTile('补给站') },
          { waitFor: '.sbk-phs-cat', timeout: 5000 },
          { click: '.sbk-phs-cat', index: 1 },
          { expectCount: 1, selector: '.sbk-phs-row' },
          { click: '.sbk-phs-add' },
          { click: '.sbk-phs-add' },
          { expectText: '2', selector: '.sbk-phs-hcnum', eq: '2' },
          { click: '.sbk-phs-bargo' },
          { waitFor: '.sbk-phs-pay', timeout: 5000 },
          { click: 'button[title="增加"]' },
          { expectText: '3', selector: '.sbk-phs-qn', eq: '3' },
          { click: '.sbk-phs-pay' },
          { waitFor: '.sbk-phw-v', timeout: 5000 },
          { expectText: '¥110', selector: '.sbk-phw-v', eq: '¥110' },
          { expectCount: 1, selector: '.sbk-phw-ord' },
          { click: '.sbk-ph__hbar' },
          // News unread dot clear & comments
          { waitFor: '.sbk-ph-tile', timeout: 5000 },
          { evaluate: clickTile('快报') },
          { waitFor: '.sbk-phn-row', timeout: 5000 },
          { expectCount: 1, selector: '.sbk-phn-dot' },
          { click: '.sbk-phn-row' },
          { waitFor: '.sbk-phn-cm', timeout: 5000 },
          { click: '.sbk-ph-hbtn[title="返回"]' },
          { waitFor: '.sbk-phn-row', timeout: 5000 },
          { expectCount: 0, selector: '.sbk-phn-dot' },
          { click: '.sbk-ph__hbar' },
          // Gallery stacked album + Set Wallpaper
          { waitFor: '.sbk-ph-tile', timeout: 5000 },
          { evaluate: clickTile('影集') },
          { waitFor: '.sbk-phg-card--alb', timeout: 5000 },
          { expectText: '2P', selector: '.sbk-phg-cnt', eq: '2P' },
          { click: '.sbk-phg-card--alb' },
          { waitFor: '.sbk-phg-arr--r', timeout: 5000 },
          { click: '.sbk-phg-arr--r' },
          { expectText: '', selector: '.sbk-ph-hti', contains: '(2/2)' },
          { click: '.sbk-phg-acts .sbk-btn--accent' },
          { click: '.sbk-ph__hbar' },
          { waitFor: '.sbk-ph-home', timeout: 5000 },
          { expectCount: 1, selector: '.sbk-ph__wall--on' },
          // Esc closes phone when at Home
          { evaluate: 'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))' },
          { expectCount: 0, selector: '.sbk-ph--on' }
        ]
      }
    })
    assert.equal(result.ok, true, JSON.stringify(result.failures))
    assert.equal(result.console.counts.error, 0, JSON.stringify(result.console.errors))
    assert.equal(result.summary.sbkWarnings, 0, JSON.stringify(result.warnings))
    assert.equal(result.steps[20].value, '【手机】发给林栖：今晚八点见')
    assert.deepEqual(JSON.parse(result.steps[30].value), { sh: false, rp: true })
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('hover moves the mouse over the selected control without clicking', { skip: !browser }, async () => {
  const html = '<button>one</button><button onclick="this.title=1">two</button>'
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-hover-'))
  try {
    const result = await runUiPlan({ url: dataUrl(html), outputDir, plan: {
      steps: [{ hover: 'button', index: 1 }, { waitFor: 'button:nth-of-type(2):hover:not([title])' }]
    } })
    assert.equal(result.summary.passed, 2, JSON.stringify(result.failures))
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})

test('tap dispatches a touch to a scrolled button and reports a blocked center', { skip: !browser }, async () => {
  const html = `<meta name="viewport" content="width=device-width,initial-scale=1">
    <div style="display:flex;overflow:auto;width:180px"><div style="min-width:400px"></div>
    <button style="min-width:100px;height:44px" onpointerdown="this.textContent=event.pointerType" onclick="this.title=this.textContent">ok</button></div>
    <div style="position:relative"><button id="blocked">no</button><div class="cover" style="position:absolute;inset:0"></div></div>`
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-ui-test-tap-'))
  try {
    const result = await runUiPlan({ url: dataUrl(html), outputDir, plan: {
      viewport: { width: 320, height: 568, mobile: true }, screenshotOnFailure: false,
      steps: [{ tap: 'button' }, { expectAttr: 'button', name: 'title', eq: 'touch' }, { tap: '#blocked', timeout: 300 }]
    } })
    assert.equal(result.summary.passed, 2, JSON.stringify(result.failures))
    assert.equal(result.failures.length, 1)
    assert.match(result.failures[0].error, /触点被遮挡.*cover/)
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
})
