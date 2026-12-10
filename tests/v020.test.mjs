import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { initProject, writeProjectFile } from '../lib/engine/project.mjs'
import { buildProject, checkProject } from '../lib/engine/build-check.mjs'
import { previewProject } from '../lib/engine/preview.mjs'
import { hostStyleScaffold, validateHostStyleCss } from '../lib/engine/host-styles.mjs'
import { saveProjectCover } from '../lib/engine/publish.mjs'
import { artifactPath, pythonOf } from '../lib/engine/helpers.mjs'
import { makeDocumentClass } from '../lib/vendor/fixtures/mmdsandbox/fake-dom.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SBK_DIR = path.resolve(HERE, '..', 'lib', 'vendor', 'sbk')
const PYTHON = await pythonOf().then(() => true).catch(() => false)
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6p8AAAAASUVORK5CYII=',
  'base64'
)

let root
test.before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-v020-'))
})
test.after(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

test('preview deduplicates embedded data: cover to 1x copy while preserving hydrate script', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'cover-dedupe'
  initProject(root, { slug, name: '封面去重测试' })
  saveProjectCover({ dir: path.join(root, 'projects', slug) }, { buffer: TINY_PNG })
  writeProjectFile(root, slug, 'src/publish.json', JSON.stringify({ cover: 'src/cover.png' }, null, 2) + '\n')
  const built = await buildProject(root, slug, {})
  assert.equal(built.ok, true, JSON.stringify(built.problems))
  const prev = await previewProject(root, slug, {}, { force: true })
  assert.ok(prev && prev.url)
  const inner = fs.readFileSync(path.join(root, 'projects', slug, '.mmd', 'preview-inner.html'), 'utf8')
  const matches = inner.match(/data:image\/png;base64,/g) || []
  assert.equal(matches.length, 1, 'data: cover should appear exactly once in preview-inner.html, got ' + matches.length)
  assert.match(inner, /background-repeat:repeat-x/)
  assert.match(inner, /data-preview-cover="1"/)
  assert.match(inner, /__MMD_SANDBOX_SIM_CONFIG__/)
})

test('build_sbk omits theme payload when theme.js is not bundled and warns only if theme is configured', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'no-theme-layer'
  initProject(root, { slug, name: '无主题层测试' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.assets = ['core.js', 'core-store.js', 'core-boot.js']
  cfg.modes = { status: false, chrome: false, pinned: false, choices: false }
  cfg.statusRenderer = 'custom'
  cfg.protocolTag = null
  cfg.sceneRules = []
  cfg.statusbar = ''
  delete cfg.theme
  delete cfg.presets
  delete cfg.preset
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  const clean = await buildProject(root, slug, {})
  assert.equal(clean.ok, true, JSON.stringify(clean.problems))
  assert.equal(clean.warnings, 0, JSON.stringify(clean.problems))
  const regex1 = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  const boot1 = regex1.regex_scripts.find((r) => r.scriptName === 'sbk-boot')
  assert.ok(boot1)
  assert.ok(!boot1.replaceString.includes('"theme"'), 'sbk-boot should not inject theme when theme.js is absent')

  cfg.theme = { dark: { accent: '#c084fc' }, light: { accent: '#7c3aed' } }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const warned = await buildProject(root, slug, {})
  assert.equal(warned.ok, true, JSON.stringify(warned.problems))
  assert.ok(warned.problems.some((p) => p.level === 'warning' && /theme\.js/.test(p.message)), JSON.stringify(warned.problems))
  const regex2 = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  const boot2 = regex2.regex_scripts.find((r) => r.scriptName === 'sbk-boot')
  assert.ok(!boot2.replaceString.includes('"theme"'), 'sbk-boot should still omit theme when theme.js is absent')
})

test('host-styles templates override live --* and --lo* inline vars and support light theme palettes', () => {
  const slug = 'light-host-card'
  initProject(root, { slug, name: '浅色宿主换肤' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.theme = {
    default: 'light',
    light: { bg: '#faf9f5', surface: '#ffffff', text: '#222222', border: '#dddddd', accent: '#c8553d' }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  const allRes = hostStyleScaffold(root, slug, { preset: 'all', dryRun: true })
  assert.equal(allRes.ok, true, JSON.stringify(allRes.problems))
  assert.equal(allRes.styledRoots.length, 21)
  assert.match(allRes.css, /--background-color:\s*#ffffff\s*!important/)
  assert.match(allRes.css, /--loBackground-color:\s*#ffffff\s*!important/)
  assert.match(allRes.css, /--btn-primary-bg:\s*#c8553d\s*!important/)

  const coreRes = hostStyleScaffold(root, slug, { preset: 'core', dryRun: true })
  assert.equal(coreRes.ok, true, JSON.stringify(coreRes.problems))
  assert.equal(coreRes.styledRoots.length, 9)
  assert.equal(validateHostStyleCss(coreRes.css).ok, true)
})

test('checkProject reports persona-equals-beginning error when persona and beginning are identical', async () => {
  const slug = 'dup-persona-beginning'
  initProject(root, { slug, name: '误覆盖检查' })
  const same = '<角色设定>测试同一份文本防止误覆盖。</角色设定>\n'
  writeProjectFile(root, slug, 'src/persona.txt', same)
  writeProjectFile(root, slug, 'src/beginning.txt', same)
  const chk = await checkProject(root, slug, {}, {})
  assert.equal(chk.ok, false)
  assert.ok(
    chk.problems.some((p) => p.origin === 'project' && p.code === 'persona-equals-beginning' && p.level === 'error'),
    JSON.stringify(chk.problems)
  )
})

test('SBK ui-choices (parseGroups, [短标题=正文], append, dock) and ui-roster (multi-skin) work in fake DOM', () => {
  const FakeDocument = makeDocumentClass()
  const doc = new FakeDocument()
  doc.head = doc.createElement('head')
  doc.documentElement.appendChild(doc.head)
  const listEl = doc.createElement('div')
  listEl.setAttribute('data-chat', 'list')
  doc.body.appendChild(listEl)

  let inputVal = ''
  const storeMem = {}
  const listeners = {}
  const sandbox = {
    document: doc,
    console,
    setTimeout: (fn) => { fn(); return 1 },
    clearTimeout: () => {},
    SBK: null
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox

  const ctx = vm.createContext(sandbox)
  // Minimal SBK core + _uiKit shim sufficient for unit testing ui-choices & ui-roster
  sandbox.SBK = {
    _claimed: {},
    claim(k) { if (this._claimed[k]) return false; this._claimed[k] = true; return true },
    log() {},
    warn() {},
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn) },
    emit(ev, a, b) { for (const fn of listeners[ev] || []) fn(a, b) },
    dom: {
      h(tag, attrs, kids) {
        const el = doc.createElement(tag)
        if (attrs) {
          for (const [k, v] of Object.entries(attrs)) {
            if (k === 'onclick' && typeof v === 'function') el.addEventListener('click', v)
            else if (k === 'style') el.style.cssText = String(v)
            else el.setAttribute(k, String(v))
          }
        }
        const append = (item) => {
          if (item === null || item === undefined || item === false) return
          if (Array.isArray(item)) item.forEach(append)
          else if (typeof item === 'object' && item.nodeType === 1) el.appendChild(item)
          else el.textContent = (el.textContent || '') + String(item)
        }
        append(kids)
        return el
      },
      all(r, sel) { return r && r.querySelectorAll ? r.querySelectorAll(sel) : [] }
    },
    _uiKit: { stop(e) { if (e && e.stopPropagation) e.stopPropagation() } },
    sdk: {
      input: {
        get: () => inputVal,
        set: (v) => { inputVal = String(v) },
        add: (v) => { inputVal += String(v) }
      }
    },
    store: {
      load: () => Object.assign({}, storeMem),
      merge: (p) => Object.assign(storeMem, p),
      flush: () => {}
    }
  }

  vm.runInContext(fs.readFileSync(path.join(SBK_DIR, 'ui-choices.js'), 'utf8'), ctx)
  vm.runInContext(fs.readFileSync(path.join(SBK_DIR, 'ui-roster.js'), 'utf8'), ctx)

  // 1) ui-choices: [短标题=正文], parseGroups, append, dock
  const msg = [
    '[玩家行动]',
    '[轻声试探=走近一步轻声询问她的来意]',
    '[先递热茶=倒一杯热红茶推到她手边]',
    '[/玩家行动]',
    '[NPC行动]',
    '[苏晚回应=苏晚垂眼接过茶杯，指尖微微停顿]',
    '[/NPC行动]'
  ].join('\n')
  const groups = sandbox.SBK.ui.choices.parseGroups(msg, ['玩家行动', 'NPC行动'])
  assert.equal(groups.length, 2)
  assert.equal(groups[0].items[0].label, '轻声试探')
  assert.equal(groups[0].items[0].send, '走近一步轻声询问她的来意')
  assert.equal(groups[1].items[0].label, '苏晚回应')

  const dk = sandbox.SBK.ui.choices.dock({ groups: ['玩家行动', 'NPC行动'], sendMode: 'append' })
  sandbox.SBK.emit('done', { role: 'ai', content: msg })
  assert.equal(dk.groups().length, 2)
  assert.equal(dk.el().parentNode, listEl)
  const pills = dk.el().querySelectorAll('.sbk-ch-dock__pill')
  assert.equal(pills.length, 3)
  const click = (el) => {
    const fns = (el._listeners && el._listeners.get('click')) || []
    for (const fn of fns) fn({ type: 'click', stopPropagation() {} })
  }
  click(pills[0])
  click(pills[2])
  assert.equal(inputVal, '走近一步轻声询问她的来意\n苏晚垂眼接过茶杯，指尖微微停顿')
  sandbox.SBK.emit('conversation:switch')
  assert.equal(dk.groups().length, 0)

  // 2) ui-roster: indexPortraits + multi-skin switch & persistence
  const portraits = [
    { name: '苏晚_default', src: 'https://example.com/suwan-default.png' },
    { name: '苏晚_pajamas', src: 'https://example.com/suwan-pajamas.png' },
    { name: '苏晚_swimsuit', src: 'https://example.com/suwan-swimsuit.png' }
  ]
  const idx = sandbox.SBK.ui.roster.indexPortraits(portraits)
  assert.equal(idx.byKey['苏晚'].length, 3)
  assert.deepEqual(Array.from(idx.byKey['苏晚'], (s) => s.label), ['日常', '睡衣', '泳装'])

  const ros = sandbox.SBK.ui.roster({
    portraits,
    initial: [{ name: '苏晚', role: '室友', portrait: 'https://example.com/suwan-default.png' }]
  })
  assert.equal(ros.skinsOf('苏晚').length, 3)
  assert.equal(ros.getSkin('苏晚'), 'default')
  assert.equal(ros.setSkin('苏晚', 'pajamas'), true)
  assert.equal(ros.getSkin('苏晚'), 'pajamas')
  assert.equal(ros.list()[0].portrait, 'https://example.com/suwan-pajamas.png')
  assert.equal(storeMem._sbkRosterSkins['苏晚'], 'pajamas')
})
