import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  initProject, readArtwork, saveArtwork, assetRule, readProjectFile, writeProjectFile,
  buildProject, checkProject, artifactPath, listProjects, projectSummary,
  previewProject, previewInfo, previewAbsoluteUrl, projectRules, projectRule, patchProjectRule,
  contentOverview, contentRead,
  contentSchemaSet, contentSchemaGet, contentRecordPut, contentRecordDelete, contentRecordMove,
  contentSingletonPut, contentSingletonPatch, contentValidate,
  worldbookOverview, worldbookPut, worldbookSetKeys, worldbookRead, worldbookDelete, worldbookLint
} from '../lib/engine/project.mjs'
import { validateSchema, validateData, fieldsOf } from '../lib/engine/content-schema.mjs'

function hasPython() {
  const candidates = process.platform === 'win32'
    ? [['py', ['-3']], ['python3', []], ['python', []]]
    : [['python3', []], ['python', []]]
  return candidates.some(([cmd, args]) => {
    try { return spawnSync(cmd, [...args, '-c', 'print(1)'], { stdio: 'ignore', timeout: 20000 }).status === 0 } catch { return false }
  })
}

const PYTHON = hasPython()
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-plugin-test-'))
after(() => { try { fs.rmSync(root, { recursive: true, force: true }) } catch {} })

test('mmd_init scaffolds a project', () => {
  const result = initProject(root, { slug: 'demo-card', name: '测试卡', title: '阿岚', summary: '测试' })
  assert.equal(result.slug, 'demo-card')
  for (const rel of ['project.json', 'src/persona.txt', 'src/beginning.txt', 'src/worldbook.json', 'src/sbk.config.json', 'src/sbk/core.js', 'src/artwork.json']) {
    assert.ok(fs.existsSync(path.join(root, 'projects', 'demo-card', rel)), rel)
  }
  assert.equal(fs.existsSync(path.join(root, 'projects', 'demo-card', 'assets')), false)
  assert.equal(listProjects(root).length, 1)
})

test('mmd_init refuses an existing slug', () => {
  assert.throws(() => initProject(root, { slug: 'demo-card', name: '再次' }), /已存在/)
})

test('mmd_init refuses traversal slugs', () => {
  assert.throws(() => initProject(root, { slug: '../escape', name: 'x' }), /slug/)
  assert.throws(() => initProject(root, { slug: 'A-Bad', name: 'x' }), /slug/)
})

test('file access stays inside the project', () => {
  assert.throws(() => readProjectFile(root, 'demo-card', '../../escape.txt'), /越界/)
  assert.throws(() => writeProjectFile(root, 'demo-card', '../escape.txt', 'x'), /越界|只允许/)
  assert.throws(() => writeProjectFile(root, 'demo-card', 'src/sbk.config.json.bak', 'x'), /只允许/)
})

test('artwork manifest infers file types', () => {
  saveArtwork(root, 'demo-card', [
    { name: '邻居', src: 'https://example.com/a.jpg' },
    { name: 'BGM', src: 'https://example.com/bgm.mp3' }
  ])
  const art = readArtwork(root, 'demo-card')
  assert.equal(art.items.length, 2)
  assert.equal(art.items[0].name, '邻居')
  assert.equal(art.items[0].type, 'image')
  assert.equal(art.items[1].type, 'audio')
})

test('build produces three artifacts and no automatic art rules', { skip: !PYTHON && 'python3 not available' }, async () => {
  saveArtwork(root, 'demo-card', [
    { name: '邻居', src: 'https://example.com/a.jpg' },
    { name: 'BGM', src: 'https://example.com/bgm.mp3' }
  ])
  const build = await buildProject(root, 'demo-card', {})
  assert.equal(build.errors, 0)
  for (const name of ['persona.txt', 'worldbook.json', 'regex.json']) {
    assert.ok(fs.existsSync(artifactPath(root, 'demo-card', name).file), name)
  }
  const regex = JSON.parse(fs.readFileSync(path.join(root, 'projects', 'demo-card', '.mmd', 'regex.json'), 'utf8'))
  const artRules = regex.regex_scripts.filter((r) => String(r.scriptName).startsWith('mmd-art-'))
  assert.equal(artRules.length, 0, '资产表不应该自动生成场景规则')
  assert.equal(projectSummary(root, 'demo-card').artwork.count, 2, '资产表仍然登记并校验')
  const check = await checkProject(root, 'demo-card', {}, {})
  assert.equal(check.errors, 0)
})

test('artwork manifest rejects local files and duplicate names', () => {
  assert.throws(() => saveArtwork(root, 'demo-card', [{ name: 'x', src: 'assets/images/a.png' }]), /外链/)
  assert.throws(() => saveArtwork(root, 'demo-card', [{ name: 'x', src: '/tmp/a.png' }]), /外链/)
  assert.throws(() => saveArtwork(root, 'demo-card', [
    { name: 'dup', src: 'https://example.com/a.jpg' },
    { name: 'dup', src: 'https://example.com/b.jpg' }
  ]), /重复/)
})

test('rules can live in src/rules and patch validates syntax', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'rule-card', name: '规则卡' })
  const ruleFile = 'src/rules/kit.js'
  const good = '<script>(function(){ var a = 1; })();</script>'
  writeProjectFile(root, 'rule-card', ruleFile, good)
  const cfgPath = path.join(root, 'projects', 'rule-card', 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = [...(cfg.sceneRules || []), { scriptName: 'kit', findRegex: '/kit/', replaceString: '@file:rules/kit.js' }]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  const listed = projectRules(root, 'rule-card').rules.find((r) => r.scriptName === 'kit')
  assert.equal(listed.source, 'file')
  assert.equal(listed.file, 'src/rules/kit.js')
  assert.equal(projectRule(root, 'rule-card', 'kit').replaceString, good)

  assert.throws(() => patchProjectRule(root, 'rule-card', 'kit', '<script>(function(){ var a = 1;</script>'), /语法检查失败/)
  assert.equal(fs.readFileSync(path.join(root, 'projects', 'rule-card', ruleFile), 'utf8'), good)

  const changed = '<script>(function(){ var a = 2; })();</script>'
  const ok = patchProjectRule(root, 'rule-card', 'kit', changed)
  assert.equal(ok.bytes, changed.length)
  const build = await buildProject(root, 'rule-card', {})
  assert.equal(build.errors, 0)
  assert.equal(build.scriptErrors.length, 0)
  const regex = JSON.parse(fs.readFileSync(path.join(root, 'projects', 'rule-card', '.mmd', 'regex.json'), 'utf8'))
  const kit = regex.regex_scripts.find((r) => r.scriptName === 'kit')
  assert.match(kit.replaceString, /var a = 2/)
})

test('preview reuses its cache and goes stale after a rebuild', { skip: !PYTHON && 'python3 not available' }, async () => {
  const first = await previewProject(root, 'demo-card', {})
  assert.equal(first.cached, false)
  const innerPath = path.join(root, 'projects', 'demo-card', '.mmd', 'preview-inner.html')
  const innerHtml = fs.readFileSync(innerPath, 'utf8')
  assert.match(innerHtml, /<link[^>]+rel="icon"/)
  assert.ok(innerHtml.startsWith('<link rel="icon"'), '无 head 的预览片段应把 favicon 放在最前面')
  const appHtml = fs.readFileSync(new URL('../lib/web/app.html', import.meta.url), 'utf8')
  assert.match(appHtml, /<link[^>]+rel="icon"/)
  fs.writeFileSync(innerPath, innerHtml.replace(/^<link[^\n]*\n/, ''))
  const repaired = await previewProject(root, 'demo-card', {})
  assert.equal(repaired.cached, true)
  assert.ok(fs.readFileSync(innerPath, 'utf8').startsWith('<link rel="icon"'), '旧缓存缺 favicon 时应修复')
  const second = await previewProject(root, 'demo-card', {})
  assert.equal(second.cached, true)
  assert.equal(previewInfo(root, 'demo-card').stale, false)
  await new Promise((resolve) => setTimeout(resolve, 20))
  await buildProject(root, 'demo-card', {})
  assert.equal(previewInfo(root, 'demo-card').stale, true)
  const forced = await previewProject(root, 'demo-card', {}, { force: true })
  assert.equal(forced.cached, false)
  const beginning = path.join(root, 'projects', 'demo-card', 'src', 'beginning.txt')
  fs.appendFileSync(beginning, '\n预览源变更\n')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(previewInfo(root, 'demo-card').sourceStale, true)
  const rebuilt = await previewProject(root, 'demo-card', {})
  assert.equal(rebuilt.rebuilt, true)
  assert.equal(rebuilt.cached, false)
})

test('image assets generate rules on demand without touching the project', () => {
  initProject(root, { slug: 'rule-asset-card', name: '按需资产卡' })
  saveArtwork(root, 'rule-asset-card', [
    { name: '雨夜', src: 'https://example.com/rain.jpg?w=800&h=600' },
    { name: 'BGM', src: 'https://example.com/night.mp3' }
  ])
  const artPath = path.join(root, 'projects', 'rule-asset-card', 'src', 'artwork.json')
  const before = fs.readFileSync(artPath, 'utf8')
  const rule = assetRule(root, 'rule-asset-card', { name: '雨夜' })
  assert.equal(rule.type, 'image')
  assert.equal(rule.src, 'https://example.com/rain.jpg?w=800&h=600')
  assert.equal(rule.scriptName, 'mmd-art-雨夜')
  assert.equal(rule.findRegex, String.raw`/\{\{art:雨夜\}\}/g`)
  assert.equal(rule.replaceString, '<img class="mmd-art" src="https://example.com/rain.jpg?w=800&amp;h=600" alt="雨夜">')
  assert.equal(fs.readFileSync(artPath, 'utf8'), before, '生成规则不应该改资产表')

  const custom = assetRule(root, 'rule-asset-card', {
    name: '雨夜',
    template: '<figure class="{class}"><img src="{src}" alt="{alt}" loading="{loading}"><figcaption>{name}</figcaption></figure>',
    className: 'scene-art',
    alt: '雨夜街景',
    loading: 'lazy'
  })
  assert.equal(custom.replaceString, '<figure class="scene-art"><img src="https://example.com/rain.jpg?w=800&amp;h=600" alt="雨夜街景" loading="lazy"><figcaption>雨夜</figcaption></figure>')

  assert.throws(() => assetRule(root, 'rule-asset-card', {}), /需要资产名/)
  assert.throws(() => assetRule(root, 'rule-asset-card', { name: '不存在' }), /没有名字/)
  assert.throws(() => assetRule(root, 'rule-asset-card', { name: 'BGM' }), /只有 image/)
  assert.throws(() => assetRule(root, 'rule-asset-card', { name: '雨夜', loading: 'fast' }), /loading/)
})

test('explicit asset type feeds on-demand rules for extensionless URLs', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'asset-card', name: '资产卡' })
  saveArtwork(root, 'asset-card', [{ name: '无扩展名', src: 'https://example.com/cdn/image', type: 'image' }])
  const rule = assetRule(root, 'asset-card', { name: '无扩展名' })
  assert.equal(rule.type, 'image')
  assert.equal(rule.findRegex, String.raw`/\{\{art:无扩展名\}\}/g`)
  assert.equal(rule.replaceString, '<img class="mmd-art" src="https://example.com/cdn/image" alt="无扩展名">')

  const first = await buildProject(root, 'asset-card', {})
  assert.equal(first.errors, 0)
  const regexPath = path.join(root, 'projects', 'asset-card', '.mmd', 'regex.json')
  let regex = JSON.parse(fs.readFileSync(regexPath, 'utf8'))
  assert.equal(regex.regex_scripts.filter((r) => String(r.scriptName).startsWith('mmd-art-')).length, 0)

  const cfgPath = path.join(root, 'projects', 'asset-card', 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = [...(cfg.sceneRules || []), { scriptName: rule.scriptName, findRegex: rule.findRegex, replaceString: rule.replaceString }]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const second = await buildProject(root, 'asset-card', {})
  assert.equal(second.errors, 0)
  regex = JSON.parse(fs.readFileSync(regexPath, 'utf8'))
  const wired = regex.regex_scripts.find((r) => r.scriptName === rule.scriptName)
  assert.ok(wired, '把候选规则写进 sceneRules 后应出现在构建产物里')
  assert.match(wired.replaceString, /example\.com\/cdn\/image/)
})

test('asset references resolve from artwork in records, views and SBK config', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'asset-ref-card', name: '资产引用卡' })
  saveArtwork(root, 'asset-ref-card', [
    { name: '立绘', src: 'https://example.com/portrait.jpg?w=900' },
    { name: 'BGM', src: 'https://example.com/bgm.mp3' }
  ])
  const dir = path.join(root, 'projects', 'asset-ref-card')
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const snap = cfg.sceneRules.find((rule) => rule.scriptName === 'mmd-snap')
  snap.replaceString = '<div class="asset-portrait">{{asset:立绘}}</div>' + snap.replaceString
  cfg.sceneRules.push({ scriptName: 'asset-view', findRegex: '/ASSET_VIEW/', replaceString: 'old' })
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const beginPath = path.join(dir, 'src', 'beginning.txt')
  fs.appendFileSync(beginPath, '\nASSET_VIEW\n')
  writeProjectFile(root, 'asset-ref-card', 'src/views/assets.mjs', [
    'export default function render({ data, helpers }) {',
    '  return helpers.wrapScript("window.__ASSET_URL__ = " + helpers.quote(helpers.assetUrl("立绘")) + "; window.__ASSET__ = " + helpers.json(helpers.asset("立绘")) + "; window.__DATA__ = " + helpers.json(data))',
    '}'
  ].join('\n'))
  const schema = {
    version: 1,
    types: {
      character: {
        fields: [
          { key: 'name', label: '名字', type: 'text', required: true },
          { key: 'portrait', label: '立绘', type: 'asset' },
          { key: 'bio', label: '简介', type: 'longtext' },
          { key: 'card', label: '卡片', type: 'json' }
        ]
      }
    },
    collections: { characters: { label: '角色', type: 'character', idPrefix: 'char', titleField: 'name' } },
    views: { assets: 'views/assets.mjs' },
    inject: [{ rule: 'asset-view', view: 'assets' }]
  }
  contentSchemaSet(root, 'asset-ref-card', schema)
  contentRecordPut(root, 'asset-ref-card', {
    collection: 'characters',
    record: {
      id: 'hero',
      name: '阿岚',
      portrait: '@立绘',
      bio: '{{asset:BGM}}',
      card: { bg: '{{asset:立绘}}', nested: { bgm: '{{asset:BGM}}' } }
    }
  })
  const sourceFile = path.join(dir, 'src', 'content.json')
  const sourceBefore = fs.readFileSync(sourceFile, 'utf8')
  const build = await buildProject(root, 'asset-ref-card', {})
  assert.equal(build.errors, 0)
  const regex = JSON.parse(fs.readFileSync(path.join(dir, '.mmd', 'regex.json'), 'utf8'))
  const viewRule = regex.regex_scripts.find((rule) => rule.scriptName === 'asset-view')
  assert.ok(viewRule)
  assert.match(viewRule.replaceString, /https:\/\/example\.com\/portrait\.jpg\?w=900/)
  assert.match(viewRule.replaceString, /"name":\s*"立绘"/)
  assert.match(viewRule.replaceString, /"bg":\s*"https:\/\/example\.com\/portrait\.jpg\?w=900"/)
  assert.match(viewRule.replaceString, /"bgm":\s*"https:\/\/example\.com\/bgm\.mp3"/)
  const snapRule = regex.regex_scripts.find((rule) => rule.scriptName === 'mmd-snap')
  assert.match(snapRule.replaceString, /class="asset-portrait"/)
  assert.match(snapRule.replaceString, /https:\/\/example\.com\/portrait\.jpg\?w=900/)
  assert.doesNotMatch(snapRule.replaceString, /\{\{asset:/)
  assert.equal(fs.readFileSync(sourceFile, 'utf8'), sourceBefore, '构建只解析，不改写源内容 data')
  const check = await checkProject(root, 'asset-ref-card', {}, {})
  assert.equal(check.errors, 0)

  assert.throws(() => contentRecordPut(root, 'asset-ref-card', {
    collection: 'characters', record: { id: 'bad', name: '坏引用', portrait: '@不存在' }
  }), /不存在的资产/)
})

test('unknown asset placeholders fail build and check', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'asset-missing-card', name: '缺失资产卡' })
  saveArtwork(root, 'asset-missing-card', [{ name: '立绘', src: 'https://example.com/portrait.jpg' }])
  contentSchemaSet(root, 'asset-missing-card', {
    version: 1,
    types: {
      note: {
        fields: [
          { key: 'title', label: '标题', type: 'text', required: true },
          { key: 'caption', label: '说明', type: 'longtext' }
        ]
      }
    },
    collections: { notes: { label: '笔记', type: 'note', idPrefix: 'note', titleField: 'title' } }
  })
  contentRecordPut(root, 'asset-missing-card', { collection: 'notes', record: { id: 'n1', title: '坏引用', caption: '{{asset:不存在}}' } })
  await assert.rejects(buildProject(root, 'asset-missing-card', {}), /引用不存在的资产/)
  const check = await checkProject(root, 'asset-missing-card', {}, {})
  assert.ok(check.checks.some((item) => /引用不存在的资产/.test(item.message)), JSON.stringify(check.checks))
})

test('singleton_patch applies JSON Merge Patch and leaves invalid patches unwritten', () => {
  initProject(root, { slug: 'patch-card', name: '补丁卡' })
  contentSchemaSet(root, 'patch-card', {
    version: 1,
    singletons: {
      guide: {
        label: '指南',
        fields: [
          { key: 'title', label: '标题', type: 'text', required: true },
          { key: 'count', label: '计数', type: 'number' },
          { key: 'data', label: '数据', type: 'json' }
        ]
      }
    }
  })
  contentSingletonPut(root, 'patch-card', {
    singleton: 'guide',
    value: { title: '旧标题', count: 1, data: { nested: { a: 1, b: 2 }, list: [1, 2, 3], remove: 'x' } }
  })
  const dataFile = path.join(root, 'projects', 'patch-card', 'src', 'content.json')
  const patched = contentSingletonPatch(root, 'patch-card', {
    singleton: 'guide',
    patch: { title: '新标题', count: 2, data: { nested: { b: 20, c: 30 }, list: [9], remove: null } }
  })
  assert.equal(patched.singleton, 'guide')
  assert.deepEqual(patched.value, { title: '新标题', count: 2, data: { nested: { a: 1, b: 20, c: 30 }, list: [9] } })
  assert.deepEqual(contentRead(root, 'patch-card', { singleton: 'guide' }).value, patched.value)
  assert.deepEqual(JSON.parse(fs.readFileSync(dataFile, 'utf8')).singletons.guide, patched.value)
  const after = fs.readFileSync(dataFile, 'utf8')

  assert.throws(() => contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: { nope: 1 } }), /未知字段/)
  assert.equal(fs.readFileSync(dataFile, 'utf8'), after)
  assert.throws(() => contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: { count: 'x' } }), /有限数字/)
  assert.equal(fs.readFileSync(dataFile, 'utf8'), after)
  assert.throws(() => contentSingletonPatch(root, 'patch-card', { singleton: 'nope', patch: {} }), /找不到 singleton/)
  assert.throws(() => contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: null }), /对象补丁/)
  assert.throws(() => contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: [] }), /对象补丁/)
  assert.deepEqual(contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: {} }).value, patched.value)

  contentSingletonPut(root, 'patch-card', { singleton: 'guide', value: { title: '整份替换' } })
  assert.deepEqual(contentRead(root, 'patch-card', { singleton: 'guide' }).value, { title: '整份替换' })
})

test('worldbook editing goes through validation', { skip: !PYTHON && 'python3 not available' }, () => {
  worldbookPut(root, 'demo-card', { entry: { comment: '测试条目', constant: false, content: '触发：测试', key: ['测试', 'Test'] } })
  const wb = worldbookRead(root, 'demo-card', { comment: '测试条目' })
  assert.equal(wb.entry.key, '["测试","Test"]')
  worldbookSetKeys(root, 'demo-card', { comment: '测试条目', keys: ['新键'] })
  assert.equal(worldbookRead(root, 'demo-card', { comment: '测试条目' }).entry.key, '["新键"]')
  const lint = worldbookLint(root, 'demo-card')
  assert.ok(lint.warnings.some((line) => line.includes('新键')))
  assert.ok(worldbookOverview(root, 'demo-card').total >= 2)
  worldbookDelete(root, 'demo-card', { comment: '测试条目' })
  assert.throws(() => worldbookRead(root, 'demo-card', { comment: '测试条目' }), /找不到/)
})

test('content library without schema is rejected', () => {
  initProject(root, { slug: 'no-schema-card', name: '旧内容卡' })
  const file = path.join(root, 'projects', 'no-schema-card', 'project.json')
  const meta = JSON.parse(fs.readFileSync(file, 'utf8'))
  meta.content = { file: 'content.json', templates: 'content-templates' }
  fs.writeFileSync(file, JSON.stringify(meta, null, 2) + '\n')
  assert.throws(() => projectSummary(root, 'no-schema-card'), /content\.schema/)
})

test('schema content supports typed records, singletons, refs, views and inject', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'schema-card', name: 'Schema 卡' })
  const dir = path.join(root, 'projects', 'schema-card')
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = [...(cfg.sceneRules || []), { scriptName: 'card-data', findRegex: '/card-data/', replaceString: 'old' }]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  writeProjectFile(root, 'schema-card', 'src/views/data.mjs', [
    'export default function render({ data, helpers }) {',
    '  return helpers.wrapScript("window.__MMD_DATA__ = " + helpers.json(data))',
    '}'
  ].join('\n'))
  const schema = {
    version: 1,
    label: '雨夜档案',
    types: {
      character: {
        label: '角色',
        groups: [{ key: 'basic', label: '基础' }, { key: 'story', label: '故事' }],
        fields: [
          { key: 'name', label: '名字', type: 'text', required: true, group: 'basic' },
          { key: 'role', label: '定位', type: 'select', options: ['主角', '配角'], group: 'basic' },
          { key: 'world', label: '世界', type: 'ref', to: 'worlds', group: 'basic' },
          { key: 'portrait', label: '立绘', type: 'asset', group: 'basic' },
          { key: 'bio', label: '背景', type: 'longtext', group: 'story' }
        ]
      },
      world: { label: '世界', fields: [{ key: 'name', label: '名称', type: 'text', required: true }, { key: 'summary', label: '简介', type: 'longtext' }] }
    },
    collections: {
      characters: { label: '角色', type: 'character', idPrefix: 'char', titleField: 'name', primary: { field: 'role', value: '主角' } },
      worlds: { label: '世界', type: 'world', idPrefix: 'world', titleField: 'name' }
    },
    singletons: {
      guide: { label: '说明', fields: [{ key: 'intro', label: '引子', type: 'longtext' }, { key: 'sections', label: '章节', type: 'json' }] }
    },
    views: { data: 'views/data.mjs' },
    inject: [{ rule: 'card-data', view: 'data' }]
  }
  assert.equal(validateSchema(schema).length, 0)
  assert.equal(fieldsOf(schema, 'character').length, 5)
  const set = contentSchemaSet(root, 'schema-card', schema)
  assert.equal(set.mode, 'schema')
  assert.equal(contentSchemaGet(root, 'schema-card').schema.label, '雨夜档案')

  contentRecordPut(root, 'schema-card', { collection: 'worlds', record: { id: 'rain-city', name: '雨城', summary: '终年下雨。' } })
  contentRecordPut(root, 'schema-card', { collection: 'characters', record: { id: 'hero', name: '阿岚', role: '主角', world: 'rain-city', bio: '在雨里等人。' } })
  contentSingletonPut(root, 'schema-card', { singleton: 'guide', value: { intro: '雨夜开始。', sections: [{ title: '一' }] } })
  assert.equal(contentOverview(root, 'schema-card').counts.records, 2)
  assert.equal(contentRead(root, 'schema-card', { collection: 'characters', id: 'hero' }).record.world, 'rain-city')
  assert.equal(contentRead(root, 'schema-card', { singleton: 'guide' }).value.intro, '雨夜开始。')
  assert.deepEqual(contentValidate(root, 'schema-card').errors, [])

  const build = await buildProject(root, 'schema-card', {})
  assert.equal(build.errors, 0)
  assert.equal(build.content.mode, 'schema')
  assert.equal(build.content.records, 2)
  assert.equal(build.content.views, 1)
  const regex = JSON.parse(fs.readFileSync(path.join(dir, '.mmd', 'regex.json'), 'utf8'))
  const dataRule = regex.regex_scripts.find((rule) => rule.scriptName === 'card-data')
  assert.ok(dataRule)
  assert.match(dataRule.replaceString, /__MMD_DATA__/)
  assert.match(dataRule.replaceString, /rain-city/)
  const check = await checkProject(root, 'schema-card', {}, {})
  assert.equal(check.errors, 0)

  assert.throws(() => contentRecordPut(root, 'schema-card', { collection: 'characters', record: { id: 'hero', role: '路人' } }), /不在选项里/)
  assert.throws(() => contentRecordPut(root, 'schema-card', { collection: 'characters', record: { id: 'bad', role: '配角', extra: 1 } }), /未知字段/)
  assert.equal(contentRead(root, 'schema-card', { collection: 'characters', id: 'hero' }).record.name, '阿岚')
})

test('tags fields accept free labels with optional suggestions', () => {
  initProject(root, { slug: 'tags-card', name: '标签卡' })
  const schema = {
    version: 1,
    vocabularies: { tones: ['克制', '锋利'] },
    types: {
      note: {
        label: '笔记',
        fields: [
          { key: 'title', label: '标题', type: 'text', required: true },
          { key: 'free', label: '自由标签', type: 'tags' },
          { key: 'moods', label: '情绪', type: 'tags', options: ['冷静', '敏锐'] },
          { key: 'voices', label: '语气', type: 'tags', vocabulary: 'tones' },
          { key: 'marks', label: '标记', type: 'tags', minItems: 1, maxItems: 3 }
        ]
      }
    },
    collections: { notes: { label: '笔记', type: 'note', idPrefix: 'note', titleField: 'title' } }
  }
  assert.deepEqual(validateSchema(schema), [])
  contentSchemaSet(root, 'tags-card', schema)
  contentRecordPut(root, 'tags-card', {
    collection: 'notes',
    record: { id: 'n1', title: '雨夜', free: ['未预设', '另一个标签'], moods: ['冷静', '表外情绪'], voices: ['呢喃'], marks: ['a'] }
  })
  const saved = contentRead(root, 'tags-card', { collection: 'notes' }).records.find((row) => row.id === 'n1')
  assert.deepEqual(saved.free, ['未预设', '另一个标签'])
  assert.deepEqual(saved.moods, ['冷静', '表外情绪'])
  assert.deepEqual(saved.voices, ['呢喃'])
  assert.deepEqual(contentValidate(root, 'tags-card').errors, [])

  const reject = (record, pattern) => assert.throws(
    () => contentRecordPut(root, 'tags-card', { collection: 'notes', record: { id: 'bad', title: '坏记录', ...record } }),
    pattern
  )
  reject({ free: [''] }, /非空字符串/)
  reject({ free: ['重复', '重复'] }, /重复项/)
  reject({ free: [1] }, /每一项必须是字符串/)
  reject({ free: '不是数组' }, /必须是数组/)
  reject({ marks: [] }, /至少 1 项/)
  reject({ marks: ['a', 'b', 'c', 'd'] }, /最多 3 项/)

  const strict = {
    version: 1,
    types: { strictNote: { label: '严格笔记', fields: [{ key: 'mode', label: '模式', type: 'multiselect', options: ['a', 'b'] }] } },
    collections: { items: { label: '条目', type: 'strictNote' } }
  }
  assert.deepEqual(validateSchema(strict), [])
  const errors = validateData(strict, { version: 1, collections: { items: [{ id: 'x', mode: ['表外'] }] } })
  assert.ok(errors.some((error) => /选项不存在/.test(error)), JSON.stringify(errors))
})

test('tags fields persist through build as arrays', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'tags-build-card', name: '标签构建卡' })
  contentSchemaSet(root, 'tags-build-card', {
    version: 1,
    types: {
      entry: {
        label: '条目',
        fields: [
          { key: 'title', label: '标题', type: 'text', required: true },
          { key: 'labels', label: '标签', type: 'tags', options: ['建议一'] }
        ]
      }
    },
    collections: { entries: { label: '条目', type: 'entry', idPrefix: 'entry', titleField: 'title' } }
  })
  contentRecordPut(root, 'tags-build-card', { collection: 'entries', record: { id: 'first', title: '第一则', labels: ['建议一', '自由标签'] } })
  const build = await buildProject(root, 'tags-build-card', {})
  assert.equal(build.errors, 0)
  assert.equal(build.content.records, 1)
  const dir = path.join(root, 'projects', 'tags-build-card')
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'src', 'content.json'), 'utf8'))
  assert.deepEqual(data.collections.entries[0].labels, ['建议一', '自由标签'])
  assert.ok(fs.existsSync(path.join(dir, '.mmd', 'regex.json')))
})

test('content record_move reorders by index or anchor and persists', () => {
  initProject(root, { slug: 'move-card', name: '排序卡' })
  contentSchemaSet(root, 'move-card', {
    version: 1,
    types: { note: { label: '条目', fields: [{ key: 'name', label: '名称', type: 'text' }] } },
    collections: { notes: { label: '条目', type: 'note', idPrefix: 'note', titleField: 'name' } }
  })
  for (const id of ['a', 'b', 'c', 'd']) contentRecordPut(root, 'move-card', { collection: 'notes', record: { id, name: id.toUpperCase() } })
  const ids = () => contentRead(root, 'move-card', { collection: 'notes' }).records.map((row) => row.id)
  const dataFile = path.join(root, 'projects', 'move-card', 'src', 'content.json')
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])

  let moved = contentRecordMove(root, 'move-card', { collection: 'notes', id: 'd', to: 0 })
  assert.equal(moved.moved, true)
  assert.equal(moved.from, 3)
  assert.equal(moved.to, 0)
  assert.deepEqual(moved.order, ['d', 'a', 'b', 'c'])
  assert.deepEqual(ids(), ['d', 'a', 'b', 'c'])

  moved = contentRecordMove(root, 'move-card', { collection: 'notes', id: 'd', to: 3 })
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])

  moved = contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', to: 2 })
  assert.deepEqual(ids(), ['b', 'c', 'a', 'd'])

  moved = contentRecordMove(root, 'move-card', { collection: 'notes', id: 'd', before: 'b' })
  assert.equal(moved.moved, true)
  assert.deepEqual(ids(), ['d', 'b', 'c', 'a'])

  moved = contentRecordMove(root, 'move-card', { collection: 'notes', id: 'd', after: 'c' })
  assert.deepEqual(ids(), ['b', 'c', 'd', 'a'])

  const noop = contentRecordMove(root, 'move-card', { collection: 'notes', id: 'c', to: 1 })
  assert.equal(noop.moved, false)
  assert.deepEqual(ids(), ['b', 'c', 'd', 'a'])
  assert.deepEqual(contentRecordMove(root, 'move-card', { collection: 'notes', id: 'c', before: 'c' }).order, ['b', 'c', 'd', 'a'])

  const saved = JSON.parse(fs.readFileSync(dataFile, 'utf8'))
  assert.deepEqual(saved.collections.notes.map((row) => row.id), ['b', 'c', 'd', 'a'])

  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', to: 4 }), /越界/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', to: -1 }), /越界/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', to: 1.5 }), /整数/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', to: 'x' }), /整数/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'zzz', to: 0 }), /找不到记录/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'nope', id: 'a', to: 0 }), /找不到 collection/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a' }), /需要 to/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', to: 0, before: 'b' }), /二选一/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', before: 'b', after: 'c' }), /二选一/)
  assert.throws(() => contentRecordMove(root, 'move-card', { collection: 'notes', id: 'a', before: 'zzz' }), /找不到用于定位/)
  assert.deepEqual(ids(), ['b', 'c', 'd', 'a'])
})


test('dynamicTrigger suppresses only dead-rule warning and stays out of artifacts', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'dynamic-trigger-card', name: '动态注记卡' })
  const slug = 'dynamic-trigger-card'
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = [...(cfg.sceneRules || []), {
    scriptName: 'runtime-note',
    findRegex: '/<动态注记>/',
    replaceString: '<div class="runtime-note">动态注记</div>'
  }]
  const writeCfg = () => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const artifactBytes = () => Object.fromEntries(['regex.json', 'worldbook.json', 'persona.txt'].map((name) =>
    [name, fs.readFileSync(artifactPath(root, slug, name).file)]))
  writeCfg()

  const plain = await buildProject(root, slug, {})
  assert.equal(plain.errors, 0)
  assert.equal(plain.warnings, 1, '未标注时仍应报告 dead-rule WARN')
  assert.ok(plain.warningMessages.some((m) => m.includes('runtime-note')), 'warning 应指向 runtime-note')
  const plainCheck = await checkProject(root, slug, {}, {})
  assert.equal(plainCheck.errors, 0)
  assert.ok(plainCheck.checks.some((c) => c.level === 'warn' && c.message.includes('runtime-note')), 'check 也应报告 dead-rule WARN')
  const plainBytes = artifactBytes()

  cfg.sceneRules[cfg.sceneRules.length - 1].dynamicTrigger = '<动态注记>'
  writeCfg()
  const annotated = await buildProject(root, slug, {})
  assert.equal(annotated.errors, 0)
  assert.equal(annotated.warnings, 0, '注记只跳过匹配规则本身的 dead-rule WARN')
  assert.deepEqual(annotated.warningMessages, [])
  assert.deepEqual(artifactBytes(), plainBytes, '注记不得改变 regex/worldbook/persona 产物字节')

  const built = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  const builtNote = built.regex_scripts.find((r) => r.scriptName === 'runtime-note')
  assert.deepEqual(Object.keys(builtNote).sort(), ['findRegex', 'id', 'replaceString', 'scriptName'])
  assert.equal('dynamicTrigger' in builtNote, false)
  assert.deepEqual(annotated.ruleCounts, {
    total: built.regex_scripts.length,
    project: cfg.sceneRules.length,
    runtime: built.regex_scripts.length - cfg.sceneRules.length
  })
  assert.equal(projectRules(root, slug).rules.length, annotated.ruleCounts.project)
  const listedNote = projectRules(root, slug).rules.find((r) => r.scriptName === 'runtime-note')
  assert.equal(listedNote.dynamicTrigger, '<动态注记>', '规则列表应回显 dynamicTrigger')
  assert.equal(projectRule(root, slug, 'runtime-note').dynamicTrigger, '<动态注记>', '规则详情应回显 dynamicTrigger')
  assert.equal('dynamicTrigger' in projectRules(root, slug).rules.find((r) => r.scriptName === 'mmd-snap'), false, '未标注的规则不伪造字段')

  const annotatedCheck = await checkProject(root, slug, {}, {})
  assert.equal(annotatedCheck.errors, 0)
  assert.equal(annotatedCheck.checks.some((c) => c.level === 'warn' && c.message.includes('runtime-note')), false, 'check 不应再报同一条 dead-rule WARN')
  assert.deepEqual(annotatedCheck.ruleCounts, annotated.ruleCounts)
  const countCheck = annotatedCheck.checks.find((c) => c.code === 'rule-count')
  assert.ok(countCheck && countCheck.message.includes('项目') && countCheck.message.includes('SBK 运行时'))

  cfg.sceneRules[cfg.sceneRules.length - 1].dynamicTrigger = ['<档案变更>', '<动态注记>']
  writeCfg()
  const arrayAnnotated = await buildProject(root, slug, {})
  assert.equal(arrayAnnotated.errors, 0)
  assert.equal(arrayAnnotated.warnings, 0)
  assert.deepEqual(artifactBytes(), plainBytes)

  for (const value of ['', 42, ['<动态注记>', '']]) {
    cfg.sceneRules[cfg.sceneRules.length - 1].dynamicTrigger = value
    writeCfg()
    await assert.rejects(buildProject(root, slug, {}), /dynamicTrigger/)
    const badCheck = await checkProject(root, slug, {}, {})
    assert.ok(badCheck.errors > 0)
    assert.ok(badCheck.checks.some((c) => c.level === 'error' && c.code === 'rule-annotation'), 'check 应报 rule-annotation error')
  }
})

test('statusRenderer=custom hands the status panel to the card', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'custom-renderer-card', name: '自管渲染卡' })
  const slug = 'custom-renderer-card'
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const writeCfg = () => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  // 声明 custom + 关掉 modes.status：B1/B2 让位给声明。模板里的 mmd-snap 仍在产出
  // .sbk-snap--raw 外壳——非 custom 时这正是 B1 的 ERROR 形态（春梦卡侧就是这么被卡的）。
  cfg.statusRenderer = 'custom'
  cfg.modes.status = false
  writeCfg()
  const off = await buildProject(root, slug, {})
  assert.equal(off.errors, 0)
  assert.deepEqual(off.warningMessages, [], 'custom+off 不应再有 B2「没有数据出口」WARN')
  assert.match(off.log, /statusRenderer=custom：跳过 SBK 面板出口检查（1 条规则匹配协议块）/)

  // custom 与 modes.status=true 互斥：两个渲染者双写。
  cfg.modes.status = true
  writeCfg()
  await assert.rejects(buildProject(root, slug, {}), /statusRenderer=custom 要求 modes\.status=false/)

  // 非法值：报错并回退 sbk（错误信息带可选值）。
  cfg.modes.status = false
  cfg.statusRenderer = 'HUD'
  writeCfg()
  await assert.rejects(buildProject(root, slug, {}), /statusRenderer 只能是 "sbk"/)

  // custom 但没有任何规则匹配协议块：WARN，构建仍成功（不新增门禁）。
  cfg.statusRenderer = 'custom'
  cfg.sceneRules = []
  writeCfg()
  const bare = await buildProject(root, slug, {})
  assert.equal(bare.errors, 0)
  assert.equal(bare.warnings, 1)
  assert.match(bare.warningMessages[0], /statusRenderer=custom，但没有任何场景规则匹配协议块/)
})

test('SBK runtime assembles only the whitelisted modules plus their closure', { skip: !PYTHON && 'python3 not available' }, async () => {
  // slug / name 固定：产物里嵌了 hostId 与人设，黄金哈希只对这套固定输入成立。
  const slug = 'stub-card'
  initProject(root, { slug, name: 'stub' })
  const dir = path.join(root, 'projects', slug)
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const base = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const sbkDir = path.join(dir, 'src', 'sbk')
  const MODULES = ['core.js', 'core-store.js', 'core-boot.js', 'theme.js', 'theme-panel.js', 'protocol.js', 'hud.js',
    'hud-render.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js', 'ui-fan.js', 'ui-dock.js', 'ui-bubble.js',
    'ui-inject.js', 'ui-codex.js', 'ui-map.js', 'ui-stage.js']
  const NINE = ['core.js', 'core-store.js', 'core-boot.js', 'theme.js', 'theme-panel.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js']
  // 定长 stub 模块：产物只由装配逻辑决定，黄金哈希与 vendor 注释改动无关。
  for (const name of fs.readdirSync(sbkDir)) if (name.endsWith('.js')) fs.rmSync(path.join(sbkDir, name))
  for (const name of MODULES) fs.writeFileSync(path.join(sbkDir, name), "(function () {\n  var MODULE = '" + name + "';\n  if (!MODULE) return;\n})();\n")
  const setCfg = (mutate) => {
    const cfg = JSON.parse(JSON.stringify(base))
    mutate(cfg)
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  }
  const bytes = () => fs.readFileSync(artifactPath(root, slug, 'regex.json').file)
  const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

  // 省略 assets：与 0.7.3 逐字节相同（黄金哈希取自改造前的工作树）。
  setCfg((cfg) => { delete cfg.assets })
  const full = await buildProject(root, slug, {})
  const fullBytes = bytes()
  assert.equal(full.errors, 0)
  assert.equal(fullBytes.length, 12150)
  assert.equal(sha(fullBytes), 'a4e2b70abade5bb4b1bdf0b6fd57c6004117d7c26c91d3bbfd0768f64fa6d8cb')
  assert.deepEqual(full.runtime, { total: 19, explicit: false, bundled: MODULES, auto: [], skipped: [] })

  // 显式列出全部 19 个（倒序）：顺序仍取 ASSET_ORDER，产物与默认一致。
  setCfg((cfg) => { cfg.assets = MODULES.slice().reverse() })
  const all = await buildProject(root, slug, {})
  assert.equal(all.errors, 0)
  assert.equal(sha(bytes()), sha(fullBytes))

  // 最小 9 模块：只打包这 9 个；没打包的模块在产物里彻底消失。
  setCfg((cfg) => { cfg.assets = NINE })
  const nine = await buildProject(root, slug, {})
  const nineBytes = bytes()
  assert.equal(nine.errors, 0)
  assert.deepEqual(nine.runtime.bundled, NINE)
  assert.deepEqual(nine.runtime.auto, [])
  assert.equal(nine.runtime.skipped.length, 10)
  assert.ok(nineBytes.length < fullBytes.length)
  const nineText = nineBytes.toString('utf8')
  for (const gone of ['protocol.js', 'hud.js', 'hud-render.js', 'ui-dock.js', 'ui-stage.js']) {
    assert.ok(!nineText.includes("var MODULE = '" + gone + "'"), gone)
  }
  // modes.status 仍开、却没打包 hud / hud-render：双模门禁提示不会渲染状态面板。
  assert.ok(nine.warningMessages.some((m) => /没有打包 hud\.js \/ hud-render\.js/.test(m)))
  // inspect 拿得到模块清单（projectSummary 读 .mmd/sbk-runtime.json）。
  assert.deepEqual(projectSummary(root, slug).runtime.bundled, NINE)
  assert.equal(projectSummary(root, slug).runtime.explicit, true)

  // 只列 ui-dock.js：依赖闭包自动补齐，并在日志里记账。
  setCfg((cfg) => { cfg.assets = ['ui-dock.js'] })
  const dock = await buildProject(root, slug, {})
  assert.equal(dock.errors, 0)
  assert.deepEqual(dock.runtime.bundled, ['core.js', 'core-boot.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js', 'ui-fan.js', 'ui-dock.js'])
  assert.deepEqual(dock.runtime.auto, ['core.js', 'core-boot.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js', 'ui-fan.js'])
  assert.match(dock.log, /按需装配：bundled 8\/19, auto: core\.js, core-boot\.js, ui\.js/)
  // 裁掉 protocol.js 时不下发 protocolTag：boot 拿不到 SBK.parse，否则每条消息
  // 都会在控制台打一条 "protocol layer not loaded" WARN。
  assert.ok(!bytes().toString('utf8').includes('protocolTag'), 'dock 构建不应下发 protocolTag')
  assert.ok(fullBytes.toString('utf8').includes('protocolTag'), '全量构建仍下发 protocolTag')

  // 非法形态与缺文件都不静默跳过。
  setCfg((cfg) => { cfg.assets = 'ui.js' })
  await assert.rejects(buildProject(root, slug, {}), /assets 必须是模块文件名数组/)
  setCfg((cfg) => { cfg.assets = [] })
  await assert.rejects(buildProject(root, slug, {}), /assets 是空数组/)
  setCfg((cfg) => { cfg.assets = ['ui-typo.js'] })
  await assert.rejects(buildProject(root, slug, {}), /未知模块 'ui-typo\.js'/)
  fs.rmSync(path.join(sbkDir, 'ui-icon.js'))
  setCfg((cfg) => { cfg.assets = NINE })
  await assert.rejects(buildProject(root, slug, {}), /ui-icon\.js 不存在/)
})

test('assets whitelist shrinks runtime rules on the real module set', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'whitelist-rules-card'
  initProject(root, { slug, name: '裁剪卡' })
  const dir = path.join(root, 'projects', slug)
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const base = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const full = await buildProject(root, slug, {})
  const fullBytes = fs.readFileSync(artifactPath(root, slug, 'regex.json').file).length
  assert.equal(full.errors, 0)
  const cfg = JSON.parse(JSON.stringify(base))
  cfg.assets = ['core.js', 'core-store.js', 'core-boot.js', 'theme.js', 'theme-panel.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js']
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const nine = await buildProject(root, slug, {})
  const file = artifactPath(root, slug, 'regex.json').file
  const nineBytes = fs.readFileSync(file).length
  const names = JSON.parse(fs.readFileSync(file, 'utf8')).regex_scripts.map((r) => r.scriptName)
  assert.equal(nine.errors, 0)
  assert.equal(nine.runtime.bundled.length, 9)
  assert.ok(nine.ruleCounts.runtime < full.ruleCounts.runtime, 'runtime rules ' + nine.ruleCounts.runtime + ' < ' + full.ruleCounts.runtime)
  assert.ok(nine.ruleCounts.total < full.ruleCounts.total)
  assert.ok(nineBytes < fullBytes)
  assert.ok(names.includes('sbk-css') && names.includes('sbk-boot'), 'sbk-css / sbk-boot 恒在')
  assert.ok(!names.some((n) => /^sbk-ui-(1[0-4])$/.test(n)), 'ui 拆分箱数应减少')
})

test('schema content can be singleton-only and validates data', () => {
  initProject(root, { slug: 'lexicon-card', name: '词条卡' })
  const schema = {
    version: 1,
    singletons: {
      glossary: {
        label: '词条',
        fields: [
          { key: 'term', label: '词', type: 'text', required: true },
          { key: 'body', label: '释义', type: 'longtext' }
        ]
      }
    }
  }
  assert.equal(validateSchema(schema).length, 0)
  contentSchemaSet(root, 'lexicon-card', schema)
  contentSingletonPut(root, 'lexicon-card', { singleton: 'glossary', value: { term: '雨城', body: '终年下雨的港城。' } })
  assert.equal(contentValidate(root, 'lexicon-card').ok, true)
  assert.throws(() => contentSingletonPut(root, 'lexicon-card', { singleton: 'glossary', value: { body: '没有词' } }), /必填/)
})

test('bundled content schema examples validate', () => {
  for (const name of ['minimal', 'characters', 'lexicon']) {
    const schema = JSON.parse(fs.readFileSync(new URL('../templates/content/' + name + '/schema.json', import.meta.url), 'utf8'))
    const data = JSON.parse(fs.readFileSync(new URL('../templates/content/' + name + '/content.json', import.meta.url), 'utf8'))
    assert.deepEqual(validateSchema(schema), [], name + ' schema')
    assert.deepEqual(validateData(schema, data), [], name + ' data')
  }
})

test('preview URL is made absolute when a base is known', () => {
  assert.equal(previewAbsoluteUrl({ baseUrl: 'http://127.0.0.1:50164' }, '/mmd/preview/x/'), 'http://127.0.0.1:50164/mmd/preview/x/')
  assert.equal(previewAbsoluteUrl({ baseUrl: 'http://host/base/' }, '/mmd/preview/x/'), 'http://host/mmd/preview/x/')
  const savedWebUrl = process.env.DSH_WEB_URL
  delete process.env.DSH_WEB_URL
  assert.equal(previewAbsoluteUrl({}, '/mmd/preview/x/'), null)
  if (savedWebUrl === undefined) delete process.env.DSH_WEB_URL
  else process.env.DSH_WEB_URL = savedWebUrl
})
