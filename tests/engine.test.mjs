import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  initProject, readArtwork, saveArtwork, readProjectFile, writeProjectFile,
  buildProject, checkProject, artifactPath, listProjects, projectSummary,
  previewProject, previewInfo, previewAbsoluteUrl, projectRules, projectRule, patchProjectRule,
  contentOverview, contentRead, contentPutRole, contentPutMisc,
  contentSchemaSet, contentSchemaGet, contentRecordPut, contentRecordDelete,
  contentSingletonPut, contentValidate, contentMigrate, contentMigrationPreview,
  worldbookOverview, worldbookPut, worldbookSetKeys, worldbookRead, worldbookDelete, worldbookLint
} from '../lib/engine/project.mjs'
import { validateSchema, validateData, fieldsOf } from '../lib/engine/content-schema.mjs'
import { migrateLegacyContent } from '../lib/engine/content-migrate.mjs'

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

test('build produces three artifacts and art rules', { skip: !PYTHON && 'python3 not available' }, async () => {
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
  assert.equal(artRules.length, 1)
  assert.match(artRules[0].findRegex, /art:邻居/)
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

test('explicit asset type drives image rules for extensionless URLs', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'asset-card', name: '资产卡' })
  saveArtwork(root, 'asset-card', [{ name: '无扩展名', src: 'https://example.com/cdn/image', type: 'image' }])
  const build = await buildProject(root, 'asset-card', {})
  assert.equal(build.errors, 0)
  const regex = JSON.parse(fs.readFileSync(path.join(root, 'projects', 'asset-card', '.mmd', 'regex.json'), 'utf8'))
  const art = regex.regex_scripts.find((r) => r.scriptName === 'mmd-art-1')
  assert.ok(art)
  assert.match(art.findRegex, /art:无扩展名/)
})

test('content and worldbook editing go through validation', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'content-card', name: '内容卡' })
  const dir = path.join(root, 'projects', 'content-card')
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({
    name: '内容卡', codename: 'content-card', version: 'V0.1', status: 'draft',
    summary: 'test', accent: '#8b5cf6', build: { presets: [] },
    content: { file: 'content.json', templates: 'content-templates' }
  }, null, 2) + '\n')
  const content = {
    分组: [{ 名: '基础' }],
    墙行: [{ 名: '外貌' }],
    字段: [{ 名: '发色', 组: '基础', 墙行: '外貌', 墙内序: 1, 词表序: 1, 组内序: 1, 上限: 0 }],
    选项: { 发色: ['黑', '白'] },
    角色: [{ id: 'hero', 名: '主角', 类: '主角', 序: 1, 数据: { 发色: ['黑'] } }],
    杂项: {
      标签: {}, 世界: [{ 名: '世界A', 介: '介绍' }], 梦域: [{ 名: '梦A', 介: '介绍' }],
      造梦: { 场景: [{ 名: '场景A', 介: '介绍' }], 玩法: [{ 名: '玩法A', 介: '介绍' }], 规则: [{ 名: '规则A', 介: '介绍' }] },
      身材: { 身高: { 最小: 150, 默认: 160, 最大: 180 }, 罩杯: ['A'] },
      卷标: {}, 悬浮球: {}, 说明: { 引: '引', 章: [{ 题: '一', 条: ['一'] }], 问答: [], 日志: [] }
    }
  }
  writeProjectFile(root, 'content-card', 'src/content.json', JSON.stringify(content, null, 2) + '\n')
  assert.equal(contentOverview(root, 'content-card').counts.roles, 1)
  assert.equal(contentRead(root, 'content-card', { id: 'hero' }).role.名, '主角')
  const added = contentPutRole(root, 'content-card', { role: { id: 'second', 名: '配角', 类: '预设', 序: 2, 数据: {} } })
  assert.equal(added.roles, 2)
  contentPutMisc(root, 'content-card', '标签', JSON.stringify({ 额外: ['a'] }))
  assert.deepEqual(contentRead(root, 'content-card', { miscKey: '标签' }).value, { 额外: ['a'] })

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

test('legacy content migrates into valid schema data', () => {
  initProject(root, { slug: 'legacy-card', name: '旧内容卡' })
  const dir = path.join(root, 'projects', 'legacy-card')
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({
    name: '旧内容卡', codename: 'legacy-card', version: 'V0.1', status: 'draft', summary: '',
    accent: '#8b5cf6', build: { presets: [] }, content: { file: 'content.json', templates: 'content-templates' }
  }, null, 2) + '\n')
  const legacy = {
    分组: [{ 名: '基础' }],
    墙行: [],
    字段: [{ 名: '发色', 组: '基础', 组内序: 1, 词表序: 1, 上限: 1 }],
    选项: { 发色: ['黑', '白'] },
    角色: [{ id: 'hero', 名: '阿岚', 类: '主角', 序: 1, 说明: '', 数据: { 发色: ['黑'], 世界: '雨城', 界: '梦境', 立绘: 'https://example.com/a.jpg', 计数初始: { 唇舌: 0 } } }],
    杂项: {
      标签: { 主色: ['黑'] }, 世界: [{ 名: '雨城', 介: '港城' }], 梦域: [{ 名: '梦境', 介: '梦' }],
      造梦: { 场景: [{ 名: '雨夜', 介: '街' }], 玩法: [{ 名: '支配', 介: '玩法' }], 规则: [{ 名: '一', 介: '规则' }] },
      身材: { 身高: { 最小: 150, 默认: 160, 最大: 180 }, 罩杯: ['A'] },
      卷标: {}, 悬浮球: {}, 说明: { 引: '引', 章: [{ 题: '一', 条: [] }], 问答: [], 日志: [] }
    }
  }
  fs.writeFileSync(path.join(dir, 'src', 'content.json'), JSON.stringify(legacy, null, 2) + '\n')
  const preview = contentMigrationPreview(root, 'legacy-card')
  assert.equal(preview.mode, 'legacy')
  assert.equal(preview.legacy.roles, 1)
  assert.equal(preview.summary.records, 6)
  assert.ok(preview.warnings.length)
  assert.deepEqual(preview.schemaErrors, [])
  assert.deepEqual(preview.dataErrors, [])
  const migrated = contentMigrate(root, 'legacy-card', { activate: false })
  assert.equal(migrated.activated, false)
  assert.ok(fs.existsSync(path.join(dir, 'src', 'content.schema.json')))
  assert.ok(fs.existsSync(path.join(dir, 'src', 'content.migrated.json')))
  const schema = JSON.parse(fs.readFileSync(path.join(dir, 'src', 'content.schema.json'), 'utf8'))
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'src', 'content.migrated.json'), 'utf8'))
  assert.deepEqual(validateSchema(schema), [])
  assert.deepEqual(validateData(schema, data), [])
  assert.equal(data.collections.roles[0].world, '雨城')
  assert.equal(data.collections.roles[0].class, '主角')
  assert.equal(data.singletons.guide.intro, '引')
  assert.ok(migrated.warnings.some((line) => line.includes('界=梦境')))
  const unit = migrateLegacyContent(legacy)
  assert.deepEqual(unit.schemaErrors, [])
  assert.deepEqual(unit.dataErrors, [])
  const activated = contentMigrate(root, 'legacy-card', { activate: true })
  assert.equal(activated.activated, true)
  assert.ok(fs.existsSync(path.join(dir, 'src', 'content.legacy.json')))
  assert.equal(projectSummary(root, 'legacy-card').content.mode, 'schema')
  assert.equal(contentValidate(root, 'legacy-card').ok, true)
  assert.equal(contentOverview(root, 'legacy-card').mode, 'schema')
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
