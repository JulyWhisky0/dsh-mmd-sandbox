import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_SMOKE_PLAN, normalizePlan, runUiPlan } from '../lib/test/runner.mjs'
import { findBrowser } from '../lib/test/browser.mjs'
import { initProject } from '../lib/engine/project.mjs'
import { registerWeb } from '../lib/web/server.mjs'

test('normalizePlan validates the data-only step language', () => {
  const plan = normalizePlan({
    viewport: { width: 900, height: 700 },
    steps: [
      { waitFor: '.root' },
      { click: '#go', index: 0 },
      { expectText: 'done', selector: '#out', contains: 'done' },
      { expectAttr: '#out', name: 'data-state', eq: 'done' },
      { screenshot: 'shots/one.png' }
    ]
  })
  assert.deepEqual(plan.viewport, { width: 900, height: 700 })
  assert.equal(plan.steps.length, 5)
  assert.equal(plan.steps[1].action, 'click')
  assert.equal(plan.failOnConsoleError, true)
  assert.equal(plan.defaultTimeout, 10000)

  assert.throws(() => normalizePlan({ steps: [{ waitFor: '.a', click: '.b' }] }), /恰好有一个 action/)
  assert.throws(() => normalizePlan({ steps: [{ evaluate: '1 + 1' }] }), /unsafe=true/)
  assert.throws(() => normalizePlan({ steps: [{ waitFor: '.a', nope: 1 }] }), /未知字段/)
  assert.throws(() => normalizePlan({ steps: [{ open: 'file:///etc/passwd' }] }), /只支持 http/)
  assert.throws(() => normalizePlan({ steps: [{ expectCount: -1 }] }), /非负整数/)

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
