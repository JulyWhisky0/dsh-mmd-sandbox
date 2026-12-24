import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import vm from 'node:vm'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  initProject, readArtwork, saveArtwork, assetRule, assetList, assetGroups, assetGroupsSet, readProjectFile, writeProjectFile, treeProject,
  buildProject, checkProject, artifactPath, listProjects, projectSummary,
  previewProject, previewInfo, previewAbsoluteUrl, projectRules, projectRule, projectTestRule, patchProjectRule,
  contentOverview, contentRead, contentRecordList,
  contentSchemaSet, contentSchemaGet, contentRecordPut, contentRecordDelete, contentRecordMove,
  contentSingletonPut, contentSingletonPatch, contentValidate,
  worldbookOverview, worldbookPut, worldbookSetKeys, worldbookRead, worldbookDelete, worldbookLint,
  publishCatalog, publishGet, publishSet, publishCheck, publishUploadCover, publishCoverFile, exportCard, readCardPng,
  hostStyleCatalog, hostStyleGet, hostStyleSet, hostStyleScaffold, validateHostStyleCss
} from '../lib/engine/project.mjs'
import { validateSchema, validateData, fieldsOf, renderViews, viewPath } from '../lib/engine/content-schema.mjs'
import { loadHostContract, renderHostStyleTemplate } from '../lib/engine/host-styles.mjs'
import { scriptSyntaxErrors, hostCssProblems } from '../lib/engine/rules.mjs'
import { writeAtomic, writeAtomicMany } from '../lib/engine/fs-safe.mjs'
import { pythonCandidates } from '../lib/engine/helpers.mjs'
import { toJsonSchema, toLosslessJson, registerTools } from '../lib/tools.mjs'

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

test('python discovery prefers PATH interpreters before the Windows py launcher', () => {
  const names = platform => pythonCandidates(platform).map(({ cmd, args }) => [cmd, ...args].join(' '))
  assert.deepEqual(names('win32'), ['python3', 'python', 'py -3'])
  assert.deepEqual(names('linux'), ['python3', 'python'])
})

test('file access stays inside the project', () => {
  assert.throws(() => readProjectFile(root, 'demo-card', '../../escape.txt'), /越界/)
  assert.throws(() => writeProjectFile(root, 'demo-card', '../escape.txt', 'x'), /越界|只允许/)
  assert.throws(() => writeProjectFile(root, 'demo-card', 'src/sbk.config.json.bak', 'x'), /只允许/)
  // UI test plans live under src/tests and use the same atomic write path.
  writeProjectFile(root, 'demo-card', 'src/tests/ui.json', JSON.stringify({ steps: [{ waitFor: '.root' }] }) + '\n')
  assert.match(readProjectFile(root, 'demo-card', 'src/tests/ui.json').content, /"waitFor"/)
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

test('asset tags are optional free labels with filtering and grouping', () => {
  initProject(root, { slug: 'asset-meta', name: '资产元数据卡' })
  assert.throws(() => saveArtwork(root, 'asset-meta', [{ name: 'x', src: 'https://example.com/x.png', tags: '立绘' }]), /字符串数组/)
  assert.throws(() => saveArtwork(root, 'asset-meta', [{ name: 'x', src: 'https://example.com/x.png', tags: null }]), /字符串数组/)
  assert.throws(() => saveArtwork(root, 'asset-meta', [{ name: 'x', src: 'https://example.com/x.png', tags: ['立绘', 7] }]), /每一项必须是字符串/)
  assert.throws(() => saveArtwork(root, 'asset-meta', [{ name: 'x', src: 'https://example.com/x.png', tags: ['  '] }]), /非空/)

  const saved = saveArtwork(root, 'asset-meta', [
    { name: '立绘一', src: 'https://example.com/a.png', tags: [' 立绘 ', '立绘', '主角'], note: '女主角' },
    { name: '场景一', src: 'https://example.com/b.jpg', tags: ['场景'] },
    { name: 'BGM 一', src: 'https://example.com/c.mp3', tags: ['Music'] },
    { name: '无标签', src: 'https://example.com/d.webp', tags: [] }
  ])
  const savedItems = readArtwork(root, 'asset-meta').items
  assert.equal(savedItems[0].tags.length, 2)
  assert.deepEqual(savedItems[0].tags, ['立绘', '主角'])
  assert.equal(savedItems[3].tags, undefined)
  assert.deepEqual(savedItems[2].tags, ['Music'])

  assert.equal(projectSummary(root, 'asset-meta').ruleCounts, null)
  assert.equal(projectSummary(root, 'asset-meta').assetCount, 4)

  const all = assetList(root, 'asset-meta')
  assert.equal(all.length, 4)
  assert.deepEqual(all.find((x) => x.name === '无标签').tags, [])
  assert.deepEqual(assetList(root, 'asset-meta', { type: 'image' }).map((x) => x.name), ['立绘一', '场景一', '无标签'])
  assert.deepEqual(assetList(root, 'asset-meta', { type: 'audio' }).map((x) => x.name), ['BGM 一'])
  assert.deepEqual(assetList(root, 'asset-meta', { tag: '立绘' }).map((x) => x.name), ['立绘一'])
  assert.deepEqual(assetList(root, 'asset-meta', { tag: 'music' }).map((x) => x.name), ['BGM 一'])
  assert.deepEqual(assetList(root, 'asset-meta', { keyword: '女主角' }).map((x) => x.name), ['立绘一'])
  assert.deepEqual(assetList(root, 'asset-meta', { keyword: 'MUSIC' }).map((x) => x.name), ['BGM 一'])
  assert.deepEqual(assetList(root, 'asset-meta', { type: 'image', tag: '主角' }).map((x) => x.name), ['立绘一'])
  assert.throws(() => assetList(root, 'asset-meta', { type: 'sound' }), /type 只能是/)

  const byType = assetGroups(root, 'asset-meta', { groupBy: 'type' })
  assert.equal(byType.total, 4)
  assert.deepEqual(byType.groups.map((x) => [x.key, x.count]), [['image', 3], ['audio', 1]])
  assert.deepEqual(byType.groups[0].assets.map((x) => x.name), ['立绘一', '场景一', '无标签'])

  const byTag = assetGroups(root, 'asset-meta')
  assert.equal(byTag.groupBy, 'tag')
  assert.deepEqual(byTag.groups.map((x) => [x.key, x.label, x.count]), [
    ['立绘', '立绘', 1], ['主角', '主角', 1], ['场景', '场景', 1], ['music', 'Music', 1], ['__untagged__', '未打标签', 1]
  ])
  assert.equal(byTag.groups.find((x) => x.key === '__untagged__').assets[0].name, '无标签')
  assert.throws(() => assetGroups(root, 'asset-meta', { groupBy: 'letter' }), /groupBy/)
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

test('build reports artifact fingerprints and rule diffs without extra files', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'diff-card'
  initProject(root, { slug, name: '指纹卡' })
  const dir = path.join(root, 'projects', slug)
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const readCfg = () => JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const writeCfg = (cfg) => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

  const first = await buildProject(root, slug, {}, { diff: true })
  assert.equal(first.ok, true)
  assert.deepEqual(first.artifacts.map((item) => item.name), ['regex.json', 'worldbook.json', 'persona.txt'])
  for (const item of first.artifacts) {
    const file = path.join(dir, item.file)
    assert.equal(item.file, '.mmd/' + item.name)
    assert.equal(item.bytes, fs.statSync(file).size, item.name)
    assert.equal(item.sha256, sha(fs.readFileSync(file)), item.name)
  }
  const firstRuleCount = JSON.parse(fs.readFileSync(path.join(dir, '.mmd', 'regex.json'), 'utf8')).regex_scripts.length
  assert.equal(first.ruleDiff.firstBuild, true)
  assert.equal(first.ruleDiff.total, firstRuleCount)
  assert.equal(first.ruleDiff.added, firstRuleCount)
  assert.equal(first.ruleDiff.removed, 0)
  assert.equal(first.ruleDiff.changed, 0)
  assert.equal(first.ruleDiff.unchanged, 0)
  assert.equal(first.ruleDiff.entries.length, firstRuleCount)
  assert.ok(first.ruleDiff.entries.every((entry) => entry.kind === 'added' && /^[0-9a-f]{12}$/.test(entry.after)))
  const mmdFiles = fs.readdirSync(path.join(dir, '.mmd')).sort()
  const stored = JSON.parse(fs.readFileSync(path.join(dir, '.mmd', 'build.json'), 'utf8'))
  assert.deepEqual(stored.artifacts, first.artifacts)
  assert.equal(Object.hasOwn(stored.ruleDiff, 'entries'), false, 'entries 只属于返回值')

  const second = await buildProject(root, slug, {}, { diff: true })
  assert.equal(second.ruleDiff.firstBuild, false)
  assert.equal(second.ruleDiff.changed, 0)
  assert.equal(second.ruleDiff.unchanged, second.ruleDiff.total)
  assert.equal(second.ruleDiff.added, 0)
  assert.equal(second.ruleDiff.removed, 0)
  assert.deepEqual(second.ruleDiff.entries, [])

  const changedCfg = readCfg()
  const snap = changedCfg.sceneRules.find((rule) => rule.scriptName === 'mmd-snap')
  snap.replaceString += '<!-- changed -->'
  writeCfg(changedCfg)
  const changed = await buildProject(root, slug, {}, { diff: true })
  assert.equal(changed.ruleDiff.changed, 1)
  assert.ok(changed.ruleDiff.changedRules.includes('mmd-snap'))
  const changeEntry = changed.ruleDiff.entries.find((entry) => entry.scriptName === 'mmd-snap')
  assert.equal(changeEntry.kind, 'changed')
  assert.match(changeEntry.before, /^[0-9a-f]{12}$/)
  assert.match(changeEntry.after, /^[0-9a-f]{12}$/)

  // Keep the status shell rule: this project relies on modes.status, so removing
  // mmd-snap is a build error rather than a useful diff fixture.
  const addCfg = readCfg()
  addCfg.sceneRules.push({ scriptName: 'extra-rule', findRegex: '/extra-rule-xyz/', replaceString: 'extra' })
  writeCfg(addCfg)
  const added = await buildProject(root, slug, {}, { diff: false })
  assert.equal(added.ok, true)
  assert.equal(added.ruleDiff.added, 1)
  assert.equal(added.ruleDiff.removed, 0)
  assert.equal(added.ruleDiff.entries, undefined)

  const nextCfg = readCfg()
  nextCfg.sceneRules = nextCfg.sceneRules.filter((rule) => rule.scriptName !== 'extra-rule')
  nextCfg.sceneRules.push({ scriptName: 'extra-rule-2', findRegex: '/extra-rule-2-xyz/', replaceString: 'extra2' })
  writeCfg(nextCfg)
  const addedRemoved = await buildProject(root, slug, {}, { diff: false })
  assert.equal(addedRemoved.ok, true)
  assert.equal(addedRemoved.ruleDiff.added, 1)
  assert.equal(addedRemoved.ruleDiff.removed, 1)
  assert.equal(addedRemoved.ruleDiff.changed, 0)
  assert.ok(addedRemoved.ruleDiff.addedRules.includes('extra-rule-2'))
  assert.ok(addedRemoved.ruleDiff.removedRules.includes('extra-rule'))
  assert.equal(addedRemoved.ruleDiff.entries, undefined)
  assert.deepEqual(fs.readdirSync(path.join(dir, '.mmd')).sort(), mmdFiles)
})

test('build and check classify problems and fail closed on malformed artwork', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'problem-card'
  initProject(root, { slug, name: '问题卡' })
  const dir = path.join(root, 'projects', slug)
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = [...cfg.sceneRules,
    { scriptName: 'dead-rule', findRegex: '/never-appears-xyz/', replaceString: 'dead' },
    { scriptName: 'broken-script', findRegex: '/broken-xyz/', replaceString: '<script>function (</script>' }
  ]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  const build = await buildProject(root, slug, {})
  assert.equal(build.ok, false)
  const dead = build.problems.find((problem) => problem.code === 'rule-dead')
  assert.ok(dead, JSON.stringify(build.problems))
  assert.equal(dead.level, 'warning')
  assert.equal(dead.origin, 'rules')
  const syntax = build.problems.find((problem) => problem.code === 'rule-script-syntax')
  assert.ok(syntax, JSON.stringify(build.problems))
  assert.equal(syntax.level, 'error')
  assert.equal(syntax.origin, 'rules')
  assert.equal(syntax.rule, 'broken-script')
  assert.ok(build.errorMessages.some((message) => /脚本语法/.test(message)))

  const checked = await checkProject(root, slug, {}, { build: true })
  assert.equal(checked.ok, false)
  assert.ok(checked.problems.some((problem) => problem.code === 'build-failed' && problem.origin === 'build'))
  assert.equal(checked.problems.filter((problem) => problem.code === 'rule-script-syntax').length, 1)
  assert.ok(checked.checks.some((row) => row.code === 'build-failed' && row.level === 'error'))
  assert.ok(checked.checks.every((row) => typeof row.origin === 'string' && row.origin.length > 0))

  const contentSlug = 'content-problem-card'
  initProject(root, { slug: contentSlug, name: '内容问题卡' })
  contentSchemaSet(root, contentSlug, {
    version: 1,
    types: { note: { label: '笔记', fields: [{ key: 'title', label: '标题', type: 'text', required: true }] } },
    collections: { notes: { label: '笔记', type: 'note' } }
  })
  writeProjectFile(root, contentSlug, 'src/content.json', JSON.stringify({ version: 1, collections: { notes: [{ id: 'bad', title: '' }] } }) + '\n')
  const contentCheck = await checkProject(root, contentSlug, {}, {})
  assert.ok(contentCheck.problems.some((problem) => problem.origin === 'content' && problem.code === 'content'), JSON.stringify(contentCheck.problems))

  const badSlug = 'bad-artwork-card'
  initProject(root, { slug: badSlug, name: '坏资产卡' })
  const badDir = path.join(root, 'projects', badSlug)
  const good = await buildProject(root, badSlug, {})
  assert.equal(good.ok, true)
  const regexBefore = fs.readFileSync(path.join(badDir, '.mmd', 'regex.json'))
  writeProjectFile(root, badSlug, 'src/artwork.json', '{')
  const bad = await buildProject(root, badSlug, {})
  assert.equal(bad.ok, false)
  assert.equal(bad.errors, 1)
  assert.deepEqual(bad.artifacts, [])
  const artworkProblem = bad.problems.find((problem) => problem.code === 'asset-json-invalid')
  assert.ok(artworkProblem, JSON.stringify(bad.problems))
  assert.equal(artworkProblem.origin, 'assets')
  assert.ok(bad.errorMessages.some((message) => /artwork\.json/.test(message)))
  assert.deepEqual(fs.readFileSync(path.join(badDir, '.mmd', 'regex.json')), regexBefore)
  assert.ok(fs.existsSync(path.join(badDir, '.mmd', 'build.json')))
  const badChecked = await checkProject(root, badSlug, {}, {})
  assert.ok(badChecked.problems.some((problem) => problem.code === 'asset-json-invalid'), JSON.stringify(badChecked.problems))

  // build_sbk.py exits 1 for configuration errors. buildProject keeps rejecting,
  // but must attach the parsed ERROR lines so check(build=true) can classify them.
  const runnerSlug = 'runner-problem-card'
  initProject(root, { slug: runnerSlug, name: '构建器问题卡' })
  const runnerCfgPath = path.join(root, 'projects', runnerSlug, 'src', 'sbk.config.json')
  const runnerCfg = JSON.parse(fs.readFileSync(runnerCfgPath, 'utf8'))
  runnerCfg.assets = ['ui-typo.js']
  fs.writeFileSync(runnerCfgPath, JSON.stringify(runnerCfg, null, 2) + '\n')
  await assert.rejects(buildProject(root, runnerSlug, {}), /未知模块/)
  assert.ok(fs.existsSync(path.join(root, 'projects', runnerSlug, '.mmd', 'build.log')))
  const runnerChecked = await checkProject(root, runnerSlug, {}, { build: true })
  assert.equal(runnerChecked.ok, false)
  assert.equal(runnerChecked.problems.filter((problem) => problem.code === 'build-failed').length, 1)
  const sbkProblem = runnerChecked.problems.find((problem) => problem.code === 'sbk-problem')
  assert.ok(sbkProblem, JSON.stringify(runnerChecked.problems))
  assert.equal(sbkProblem.origin, 'sbk')
  assert.match(sbkProblem.message, /未知模块/)
})

test('failed script build restores previous artifacts and keeps classified problems', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'script-fail-card'
  initProject(root, { slug, name: '脚本失败卡' })
  const dir = path.join(root, 'projects', slug)
  const first = await buildProject(root, slug, {})
  assert.equal(first.ok, true)
  const productNames = ['regex.json', 'worldbook.json', 'persona.txt', 'sbk-runtime.json']
  const before = Object.fromEntries(productNames.map((name) => [name, fs.readFileSync(path.join(dir, '.mmd', name))]))

  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules.push({
    scriptName: 'bad-script',
    findRegex: '/<bad-script>/g',
    replaceString: '<script>function (</script>'
  })
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  const failed = await buildProject(root, slug, {})
  assert.equal(failed.ok, false)
  assert.equal(failed.errors, 1)
  assert.deepEqual(failed.artifacts, [])
  assert.equal(failed.ruleDiff, null)
  const syntax = failed.problems.find((problem) => problem.code === 'rule-script-syntax' && problem.rule === 'bad-script')
  assert.ok(syntax, JSON.stringify(failed.problems))
  assert.equal(syntax.origin, 'rules')
  assert.match(syntax.message, /脚本语法/)
  for (const name of productNames) {
    assert.deepEqual(fs.readFileSync(path.join(dir, '.mmd', name)), before[name], name + ' 必须保持旧字节')
  }
  assert.ok(fs.existsSync(path.join(dir, '.mmd', 'build.log')))
  const stored = JSON.parse(fs.readFileSync(path.join(dir, '.mmd', 'build.json'), 'utf8'))
  assert.equal(stored.ok, false)
  assert.deepEqual(stored.problems, failed.problems)

  const checked = await checkProject(root, slug, {}, { build: true })
  assert.equal(checked.ok, false)
  assert.ok(checked.problems.some((problem) => problem.code === 'rule-script-syntax' && problem.rule === 'bad-script'))
  assert.ok(checked.problems.some((problem) => problem.code === 'build-failed' && problem.origin === 'build'))
  assert.deepEqual(fs.readFileSync(path.join(dir, '.mmd', 'regex.json')), before['regex.json'], 'check(build=true) 也必须恢复旧 regex')
})

test('plugin version and runtime modules are visible from every build entry point', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'version-card'
  initProject(root, { slug, name: '版本卡' })
  const dir = path.join(root, 'projects', slug)
  const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  const build = await buildProject(root, slug, {})
  assert.equal(build.ok, true)
  assert.equal(build.pluginVersion, version)
  assert.deepEqual(build.runtimeModules, build.runtime.bundled)
  const checked = await checkProject(root, slug, {}, {})
  assert.equal(checked.pluginVersion, version)
  assert.deepEqual(checked.runtimeModules, build.runtime.bundled)
  const summary = projectSummary(root, slug)
  assert.equal(summary.pluginVersion, version)
  assert.deepEqual(summary.runtimeModules, build.runtime.bundled)
  assert.ok(!checked.problems.some((problem) => problem.code === 'runtime-version'))

  const manifestPath = path.join(dir, '.mmd', 'sbk-runtime.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  manifest.pluginVersion = '0.0.1'
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  const stale = await checkProject(root, slug, {}, {})
  const warning = stale.problems.find((problem) => problem.code === 'runtime-version')
  assert.ok(warning, JSON.stringify(stale.problems))
  assert.equal(warning.level, 'warning')
  assert.equal(warning.origin, 'runtime')
  assert.match(warning.message, /0\.0\.1/)
  assert.match(warning.message, new RegExp(version.replace(/\./g, '\\.')))

  const rebuilt = await buildProject(root, slug, {})
  assert.equal(rebuilt.pluginVersion, version)
  const fresh = await checkProject(root, slug, {}, {})
  assert.ok(!fresh.problems.some((problem) => problem.code === 'runtime-version'), JSON.stringify(fresh.problems))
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
  for (const cls of ['mmd-preview-root', 'mmd-preview-page', 'mmd-preview-tabs', 'mmd-preview-content', 'mmd-preview-messages', 'mmd-preview-composer']) {
    assert.ok(innerHtml.includes(cls), '预览缺少稳定 class：' + cls)
  }
  assert.match(innerHtml, /__MMD_PREVIEW_READY__/)
  assert.match(innerHtml, /CustomEvent\('mmd:ready'/)
  const ready = previewInfo(root, 'demo-card')
  assert.equal(ready.previewVersion, 7)
  assert.match(innerHtml, /<meta name="viewport" content="width=device-width,initial-scale=1">/)
  assert.equal(ready.readyEvent, 'mmd:ready')
  assert.deepEqual(ready.recommendedSelectors, {
    root: '.mmd-preview-root', page: '.mmd-preview-page', tabs: '.mmd-preview-tabs',
    content: '.mmd-preview-content', messages: '.mmd-preview-messages',
    composer: '.mmd-preview-composer', panel: '.mmd-preview-panel'
  })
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
  const metaPath = path.join(root, 'projects', 'demo-card', '.mmd', 'preview.json')
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  meta.previewVersion = 1
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
  assert.equal(previewInfo(root, 'demo-card').stale, true, '旧预览版本缺少就绪契约时应重建')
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
  assert.throws(() => contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: null }), /需要 patch 或 pointer/)
  assert.throws(() => contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: [] }), /对象补丁/)
  assert.deepEqual(contentSingletonPatch(root, 'patch-card', { singleton: 'guide', patch: {} }).value, patched.value)

  contentSingletonPut(root, 'patch-card', { singleton: 'guide', value: { title: '整份替换' } })
  assert.deepEqual(contentRead(root, 'patch-card', { singleton: 'guide' }).value, { title: '整份替换' })
})

test('singleton_patch pointer edits are precise, dry-run safe and validated', () => {
  initProject(root, { slug: 'pointer-card', name: '指针卡' })
  contentSchemaSet(root, 'pointer-card', {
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
  contentSingletonPut(root, 'pointer-card', {
    singleton: 'guide',
    value: { title: '根', count: 1, data: { nested: { a: 1, b: 2 }, list: [1, 2, 3], keep: 'x', 'a/b': { '~key': 1 } } }
  })
  const dataFile = path.join(root, 'projects', 'pointer-card', 'src', 'content.json')
  const beforeDryRun = fs.readFileSync(dataFile, 'utf8')
  const dry = contentSingletonPatch(root, 'pointer-card', {
    singleton: 'guide', pointer: '/data/nested/b', value: 20, dryRun: true
  })
  assert.equal(dry.dryRun, true)
  assert.equal(dry.wouldChange, true)
  assert.ok(dry.changes.some((row) => row.path === '/data/nested/b' && row.after === 20))
  assert.equal(fs.readFileSync(dataFile, 'utf8'), beforeDryRun)
  assert.deepEqual(contentRead(root, 'pointer-card', { singleton: 'guide' }).value.data.nested, { a: 1, b: 2 })

  contentSingletonPatch(root, 'pointer-card', { singleton: 'guide', pointer: '/data/list/1', value: 9 })
  assert.deepEqual(contentRead(root, 'pointer-card', { singleton: 'guide' }).value.data.list, [1, 9, 3])
  contentSingletonPatch(root, 'pointer-card', { singleton: 'guide', pointer: '/data/list/-', op: 'add', value: 4 })
  assert.deepEqual(contentRead(root, 'pointer-card', { singleton: 'guide' }).value.data.list, [1, 9, 3, 4])
  contentSingletonPatch(root, 'pointer-card', { singleton: 'guide', pointer: '/data/list/0', op: 'add', value: 0 })
  assert.deepEqual(contentRead(root, 'pointer-card', { singleton: 'guide' }).value.data.list, [0, 1, 9, 3, 4])
  contentSingletonPatch(root, 'pointer-card', { singleton: 'guide', pointer: '/data/list/2', op: 'remove' })
  assert.deepEqual(contentRead(root, 'pointer-card', { singleton: 'guide' }).value.data.list, [0, 1, 3, 4])
  contentSingletonPatch(root, 'pointer-card', { singleton: 'guide', pointer: '/data/a~1b/~0key', value: 2 })
  assert.equal(contentRead(root, 'pointer-card', { singleton: 'guide' }).value.data['a/b']['~key'], 2)

  const stable = fs.readFileSync(dataFile, 'utf8')
  const reject = (opts, pattern) => {
    assert.throws(() => contentSingletonPatch(root, 'pointer-card', { singleton: 'guide', ...opts }), pattern)
    assert.equal(fs.readFileSync(dataFile, 'utf8'), stable)
  }
  reject({ pointer: '/data/x', patch: {} }, /patch 与 pointer 只能二选一/)
  reject({}, /需要 patch 或 pointer/)
  reject({ patch: {}, op: 'remove' }, /op 只能与 pointer 一起使用/)
  reject({ pointer: '/data/x', op: 'merge' }, /op 只能是 set \/ remove \/ add/)
  reject({ pointer: 1, value: 1 }, /pointer 必须是字符串/)
  reject({ pointer: 'data/x', value: 1 }, /pointer 必须以 \/ 开头/)
  reject({ pointer: '/data/~2x', value: 1 }, /非法 JSON Pointer 转义/)
  reject({ pointer: '/data/list/01', value: 1 }, /数组下标不合法/)
  reject({ pointer: '/data/list/99', value: 1 }, /数组下标越界/)
  reject({ pointer: '/data/nope', op: 'remove' }, /目标不存在/)
  reject({ pointer: '', op: 'remove' }, /不能 remove 根/)
  reject({ pointer: '', value: 'x' }, /根替换需要对象/)
  reject({ pointer: '/data/list/0/x', value: 1 }, /无法进入非对象\/数组/)
  reject({ pointer: '/missing/x', value: 1 }, /父路径不存在/)
  reject({ pointer: '/data/list/+1', value: 1 }, /数组下标不合法/)
  reject({ pointer: '/title', value: null }, /内容数据校验失败/)

  const replaced = contentSingletonPatch(root, 'pointer-card', { singleton: 'guide', pointer: '', value: { title: '换根', data: {} } })
  assert.equal(replaced.value.title, '换根')
  assert.deepEqual(contentRead(root, 'pointer-card', { singleton: 'guide' }).value.data, {})
})

test('test_rule reports matches, captures and replacements without writing', () => {
  initProject(root, { slug: 'test-rule-card', name: '规则试跑卡' })
  const cfgPath = path.join(root, 'projects', 'test-rule-card', 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = [
    ...(cfg.sceneRules || []),
    { scriptName: 'test-slash', findRegex: '/名字[:：](.+)/', replaceString: '名字：$1（已替换）' },
    { scriptName: 'test-named', findRegex: '/(?<who>.+)/', replaceString: '[$<who>]' },
    { scriptName: 'test-literal', findRegex: 'a.b', replaceString: 'X' },
    { scriptName: 'test-upper', findRegex: '/x/i', replaceString: 'Q' },
    { scriptName: 'test-count', findRegex: '/x/g', replaceString: 'y', expectedMatches: 3 },
    { scriptName: 'test-count2', findRegex: '/x/g', replaceString: 'y', expectedMatches: 2 },
    { scriptName: 'test-lines', findRegex: '/^/gm', replaceString: '#' },
    { scriptName: 'test-many', findRegex: '/x/g', replaceString: 'y' },
    { scriptName: 'test-big', findRegex: '/Y/', replaceString: 'Z'.repeat(25000) },
    { scriptName: 'test-bad', findRegex: '/(/', replaceString: '' }
  ]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const sourceBefore = fs.readFileSync(cfgPath, 'utf8')

  const slash = projectTestRule(root, 'test-rule-card', 'test-slash', '名字：阿岚')
  assert.equal(slash.matchCount, 1)
  assert.deepEqual(slash.matches[0].groups, ['阿岚'])
  assert.equal(slash.replaced, '名字：阿岚（已替换）')
  assert.equal(slash.changed, true)
  assert.equal(slash.flags, 'g')
  const named = projectTestRule(root, 'test-rule-card', 'test-named', '阿岚')
  assert.deepEqual(named.matches[0].groups, ['阿岚'])
  assert.deepEqual(named.matches[0].named, { who: '阿岚' })
  assert.equal(named.replaced, '[阿岚]')

  const literal = projectTestRule(root, 'test-rule-card', 'test-literal', 'a.b')
  assert.equal(literal.patternKind, 'literal')
  assert.equal(literal.matchCount, 1)
  assert.equal(projectTestRule(root, 'test-rule-card', 'test-literal', 'axb').matchCount, 0)
  const upper = projectTestRule(root, 'test-rule-card', 'test-upper', 'X')
  assert.equal(upper.flags, 'ig')
  assert.equal(upper.replaced, 'Q')

  const counted = projectTestRule(root, 'test-rule-card', 'test-count', 'xxx')
  assert.equal(counted.matchCount, 3)
  assert.equal(counted.matchesExpected, true)
  assert.equal('expectedMatches' in literal, false, '未配置的 expectedMatches 不得以 undefined 出现')
  assert.equal(literal.matchesExpected, null)
  assert.equal(projectTestRule(root, 'test-rule-card', 'test-count2', 'xxx').matchesExpected, false)
  const lines = projectTestRule(root, 'test-rule-card', 'test-lines', 'a\nb')
  assert.equal(lines.matchCount, 2)
  assert.deepEqual(lines.matches.map((row) => row.index), [0, 2])
  const many = projectTestRule(root, 'test-rule-card', 'test-many', 'x'.repeat(50))
  assert.equal(many.matchCount, 50)
  assert.equal(many.matches.length, 20)
  assert.equal(many.matchesTruncated, true)
  const big = projectTestRule(root, 'test-rule-card', 'test-big', 'Y')
  assert.equal(big.replacedLength, 25000)
  assert.equal(big.replaced.length, 20000)
  assert.equal(big.replacedTruncated, true)

  assert.throws(() => projectTestRule(root, 'test-rule-card', 'nope', 'x'), /找不到规则：nope/)
  assert.throws(() => projectTestRule(root, 'test-rule-card', 'test-bad', 'x'), /正则表达式无效/)
  assert.throws(() => projectTestRule(root, 'test-rule-card', 'test-slash', 1), /需要字符串 text/)
  assert.throws(() => projectTestRule(root, 'test-rule-card', 'test-slash', 'x'.repeat(100001)), /不能超过 100000 字符/)
  cfg.sceneRules.push({ scriptName: 'test-slash', findRegex: '/dup/', replaceString: 'dup' })
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  assert.throws(() => projectTestRule(root, 'test-rule-card', 'test-slash', 'x'), /规则名重复/)
  fs.writeFileSync(cfgPath, sourceBefore)
  assert.equal(fs.readFileSync(cfgPath, 'utf8'), sourceBefore)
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
  // The inject rule above proves views do not inflate the project rule count.
  // All three entry points must report the exact same numbers for one build.
  assert.deepEqual(check.ruleCounts, build.ruleCounts)
  assert.deepEqual(projectSummary(root, 'schema-card').ruleCounts, build.ruleCounts)
  assert.equal(build.assetCount, 0)
  assert.equal(check.assetCount, 0)
  assert.equal(projectSummary(root, 'schema-card').assetCount, 0)

  // check / summary read the counts recorded by the build, not a later edit of
  // sbk.config.json: the built regex has not changed, so the numbers must not.
  const edited = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  edited.sceneRules.push({ scriptName: 'not-built-yet', findRegex: '/not-built-yet/', replaceString: 'stub' })
  fs.writeFileSync(cfgPath, JSON.stringify(edited, null, 2) + '\n')
  assert.deepEqual((await checkProject(root, 'schema-card', {}, {})).ruleCounts, build.ruleCounts)
  assert.deepEqual(projectSummary(root, 'schema-card').ruleCounts, build.ruleCounts)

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

test('explicit asset groups validate, persist, and drive grouped queries', async () => {
  initProject(root, { slug: 'group-card', name: '资产组卡' })
  const ITEMS = [
    { name: '雨巷', src: 'https://example.com/rain.jpg', note: '主角立绘', tags: ['人物', '主角'] },
    { name: '灯影', src: 'https://example.com/lamp.jpg', tags: ['人物'] },
    { name: '片尾', src: 'https://example.com/end.mp3', tags: ['音乐'] },
    { name: '旧稿', src: 'https://example.com/old.png' }
  ]
  saveArtwork(root, 'group-card', ITEMS)
  assert.equal(readArtwork(root, 'group-card').groups.length, 0)

  saveArtwork(root, 'group-card', ITEMS, [
    { key: 'cast', label: '主演', items: ['雨巷', '灯影'], default: '灯影' },
    { key: 'scene', items: ['雨巷'] }
  ])
  const art = readArtwork(root, 'group-card')
  assert.deepEqual(art.groups.map((g) => [g.key, g.label, g.items, g.default]), [
    ['cast', '主演', ['雨巷', '灯影'], '灯影'],
    ['scene', 'scene', ['雨巷'], '雨巷']
  ])
  const rawPath = path.join(root, 'projects', 'group-card', 'src', 'artwork.json')
  const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'))
  assert.deepEqual(raw.groups, [
    { key: 'cast', label: '主演', items: ['雨巷', '灯影'], default: '灯影' },
    { key: 'scene', items: ['雨巷'] }
  ])
  assert.equal(projectSummary(root, 'group-card').artwork.groups, 2)
  const checked = await checkProject(root, 'group-card', {}, {})
  assert.ok(checked.checks.some((row) => row.code === 'artwork-groups' && row.level === 'ok' && /2 组/.test(row.message)))

  const grouped = assetGroups(root, 'group-card', { groupBy: 'group' })
  assert.equal(grouped.total, 4)
  assert.deepEqual(grouped.groups.map((g) => [g.key, g.label, g.count]), [['cast', '主演', 2], ['scene', 'scene', 1]])
  assert.deepEqual(grouped.groups[0].items.map((item) => item.name), ['雨巷', '灯影'])
  assert.equal(grouped.groups[0].default.name, '灯影')
  assert.equal(grouped.groups[1].default.name, '雨巷')
  assert.deepEqual(assetGroups(root, 'group-card', { groupBy: 'group', type: 'audio' }).groups, [])
  assert.equal(assetGroups(root, 'group-card', { groupBy: 'group', tag: '人物' }).total, 2)
  assert.equal(assetGroups(root, 'group-card', { groupBy: 'group', keyword: '片尾' }).total, 1)
  assert.throws(() => assetGroups(root, 'group-card', { groupBy: 'nope' }), /tag \/ type \/ group/)

  const itemsBefore = JSON.parse(fs.readFileSync(rawPath, 'utf8')).items
  const set = assetGroupsSet(root, 'group-card', [
    { key: 'scene', label: '场景', items: ['雨巷'], default: '雨巷' },
    { key: 'cast', label: '主演', items: ['灯影', '雨巷'] }
  ])
  assert.equal(set.count, 2)
  assert.deepEqual(readArtwork(root, 'group-card').groups.map((g) => g.key), ['scene', 'cast'])
  assert.deepEqual(JSON.parse(fs.readFileSync(rawPath, 'utf8')).items, itemsBefore)
  assert.throws(() => assetGroupsSet(root, 'group-card', undefined), /groups_set 需要 groups 数组/)
  assert.throws(() => assetGroupsSet(root, 'group-card', [{ key: 'x', items: ['不存在'] }]), /引用了不存在的资产/)

  // Saving only items (tags/notes) must keep the groups and their order.
  saveArtwork(root, 'group-card', ITEMS.map((item) => item.name === '片尾' ? { ...item, tags: ['音乐', '片尾'] } : item))
  assert.deepEqual(readArtwork(root, 'group-card').groups.map((g) => [g.key, g.label, g.items, g.default]), [
    ['scene', '场景', ['雨巷'], '雨巷'],
    ['cast', '主演', ['灯影', '雨巷'], '灯影']
  ])

  const snapshot = fs.readFileSync(rawPath, 'utf8')
  const rejectSave = (groups, pattern) => assert.throws(() => saveArtwork(root, 'group-card', ITEMS, groups), pattern)
  rejectSave('x', /groups 必须是数组/)
  rejectSave([{ key: 'cast', items: ['雨巷'] }, { key: 'cast', items: ['灯影'] }], /资产组 key 重复：cast/)
  rejectSave([{ key: 'empty', items: [] }], /items 不能为空/)
  rejectSave([{ key: 'missing', items: ['不存在'] }], /引用了不存在的资产：不存在/)
  rejectSave([{ key: 'cast', items: ['雨巷'], default: '灯影' }], /default 不在组内：灯影/)
  rejectSave([{ key: 'cast', items: ['雨巷', '雨巷'] }], /items 重复：雨巷/)
  rejectSave([{ key: ' ', items: ['雨巷'] }], /缺少 key/)
  rejectSave([{ key: 'cast', items: ['雨巷'], label: 1 }], /label 必须是字符串/)
  rejectSave([{ key: 'cast', items: ['雨巷'], default: ' ' }], /default 必须是非空字符串/)
  assert.equal(fs.readFileSync(rawPath, 'utf8'), snapshot)

  // Read stays tolerant of a hand-edited duplicate; check reports the exact group.
  const broken = JSON.parse(snapshot)
  broken.groups.push({ key: 'cast', items: ['雨巷'] })
  fs.writeFileSync(rawPath, JSON.stringify(broken, null, 2) + '\n')
  assert.equal(readArtwork(root, 'group-card').groups.length, 2)
  const bad = await checkProject(root, 'group-card', {}, {})
  const groupError = bad.checks.find((row) => row.code === 'artwork-groups' && row.level === 'error')
  assert.ok(groupError)
  assert.match(groupError.message, /资产组 key 重复：cast/)
  const groupProblem = bad.problems.find((problem) => problem.code === 'artwork-groups')
  assert.ok(groupProblem)
  assert.equal(groupProblem.origin, 'assets')
  assert.equal(groupProblem.level, 'error')
  await assert.rejects(buildProject(root, 'group-card', {}), /资产组配置错误：[\s\S]*key 重复：cast/)
  fs.writeFileSync(rawPath, snapshot)

  // Deleting a referenced asset filters it out, lets a removed default fall
  // back, and drops a group that has no members left.
  saveArtwork(root, 'group-card', [ITEMS[0]])
  assert.deepEqual(readArtwork(root, 'group-card').groups.map((g) => [g.key, g.items, g.default]), [
    ['scene', ['雨巷'], '雨巷'],
    ['cast', ['雨巷'], '雨巷']
  ])
  saveArtwork(root, 'group-card', [])
  assert.deepEqual(readArtwork(root, 'group-card').groups, [])
  assert.equal('groups' in JSON.parse(fs.readFileSync(rawPath, 'utf8')), false)
})

test('assetGroup view helper resolves configured groups and fails loudly', async () => {
  const src = path.join(root, 'group-view-src')
  fs.mkdirSync(src, { recursive: true })
  fs.writeFileSync(path.join(src, 'group.mjs'), [
    'export default function render({ helpers }) {',
    '  const group = helpers.assetGroup("cast")',
    '  return JSON.stringify({ key: group.key, label: group.label, default: group.default.name, names: group.items.map((item) => item.name), tags: group.items[0].tags })',
    '}'
  ].join('\n'))
  fs.writeFileSync(path.join(src, 'missing.mjs'), 'export default ({ helpers }) => JSON.stringify(helpers.assetGroup("nope"))\n')
  fs.writeFileSync(path.join(src, 'empty.mjs'), 'export default ({ helpers }) => JSON.stringify(helpers.assetGroup(" "))\n')
  const assets = new Map([
    ['雨巷', { name: '雨巷', src: 'https://example.com/rain.jpg', type: 'image', tags: ['人物'] }],
    ['灯影', { name: '灯影', src: 'https://example.com/lamp.jpg', type: 'image' }]
  ])
  const options = {
    assets,
    assetGroups: [
      { key: 'cast', label: '主演', items: ['雨巷', '灯影'], default: '灯影' },
      { key: 'empty', label: '空组', items: [] }
    ]
  }
  const data = { collections: {}, singletons: {} }
  const out = await renderViews(src, { version: 1, views: { group: 'group.mjs' } }, data, options)
  assert.deepEqual(JSON.parse(out.group), { key: 'cast', label: '主演', default: '灯影', names: ['雨巷', '灯影'], tags: ['人物'] })
  await assert.rejects(renderViews(src, { version: 1, views: { missing: 'missing.mjs' } }, data, options), /找不到资产组：nope/)
  await assert.rejects(renderViews(src, { version: 1, views: { empty: 'empty.mjs' } }, data, options), /需要资产组 key/)
})

test('assetGroup view helper is injected by build', { skip: !PYTHON && 'python3 not available' }, async () => {
  initProject(root, { slug: 'group-render-card', name: '资产组渲染卡' })
  saveArtwork(root, 'group-render-card', [
    { name: '雨巷', src: 'https://example.com/rain.jpg', tags: ['人物'] },
    { name: '灯影', src: 'https://example.com/lamp.jpg' }
  ], [
    { key: 'cast', label: '主演', items: ['雨巷', '灯影'], default: '灯影' }
  ])
  const cfgPath = path.join(root, 'projects', 'group-render-card', 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules = [...(cfg.sceneRules || []), { scriptName: 'group-view', findRegex: '/group-view/', replaceString: 'old' }]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  writeProjectFile(root, 'group-render-card', 'src/views/group.mjs', [
    'export default function render({ helpers }) {',
    '  return helpers.wrapScript("window.__GROUP__ = " + helpers.json(helpers.assetGroup("cast")))',
    '}'
  ].join('\n'))
  contentSchemaSet(root, 'group-render-card', {
    version: 1,
    singletons: { guide: { label: '说明', fields: [{ key: 'intro', label: '引子', type: 'longtext' }] } },
    views: { group: 'views/group.mjs' },
    inject: [{ rule: 'group-view', view: 'group' }]
  })
  const build = await buildProject(root, 'group-render-card', {})
  assert.equal(build.errors, 0)
  assert.equal(build.content.views, 1)
  const regex = JSON.parse(fs.readFileSync(path.join(root, 'projects', 'group-render-card', '.mmd', 'regex.json'), 'utf8'))
  const rule = regex.regex_scripts.find((row) => row.scriptName === 'group-view')
  assert.ok(rule)
  assert.match(rule.replaceString, /__GROUP__/)
  assert.match(rule.replaceString, /主演/)
  assert.match(rule.replaceString, /灯影/)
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


test('content record_list paginates, projects, filters and sorts', () => {
  initProject(root, { slug: 'list-card', name: '批量读取卡' })
  contentSchemaSet(root, 'list-card', {
    version: 1,
    types: { item: { label: '条目', fields: [
      { key: 'name', label: '名称', type: 'text' },
      { key: 'role', label: '职业', type: 'select', options: ['mage', 'knight'] },
      { key: 'tags', label: '标签', type: 'tags' },
      { key: 'score', label: '分数', type: 'number' }
    ] } },
    collections: {
      items: { label: '条目', type: 'item', idPrefix: 'row', titleField: 'name' },
      empty: { label: '空集合', type: 'item' }
    }
  })
  const put = (id, name, role, tags, score) => contentRecordPut(root, 'list-card', {
    collection: 'items', record: score === undefined ? { id, name, role, tags } : { id, name, role, tags, score }
  })
  put('r1', 'Charlie', 'mage', ['red', 'blue'], 30)
  put('r2', 'Alpha', 'knight', ['red'], 10)
  put('r3', 'Bravo', 'mage', ['blue'], 20)
  put('r4', 'Echo', 'knight', ['red', 'blue'])
  put('r5', 'Delta', 'mage', [], 10)
  put('r6', 'Foxtrot', 'knight', ['green'], 40)

  const page = contentRecordList(root, 'list-card', { collection: 'items' })
  assert.equal(page.total, 6)
  assert.equal(page.offset, 0)
  assert.equal(page.limit, 50)
  assert.equal(page.nextOffset, null)
  assert.equal(page.fields, null)
  assert.deepEqual(page.items.map((row) => row.id), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'])
  assert.equal(page.file, 'src/content.json')

  const empty = contentRecordList(root, 'list-card', { collection: 'empty' })
  assert.deepEqual(empty.items, [])
  assert.equal(empty.total, 0)
  assert.equal(empty.nextOffset, null)

  const second = contentRecordList(root, 'list-card', { collection: 'items', offset: 2, limit: 2 })
  assert.deepEqual(second.items.map((row) => row.id), ['r3', 'r4'])
  assert.equal(second.nextOffset, 4)
  const third = contentRecordList(root, 'list-card', { collection: 'items', offset: 4, limit: 2 })
  assert.deepEqual(third.items.map((row) => row.id), ['r5', 'r6'])
  assert.equal(third.nextOffset, null)
  const tail = contentRecordList(root, 'list-card', { collection: 'items', offset: 6, limit: 2 })
  assert.deepEqual(tail.items, [])
  assert.equal(tail.total, 6)
  assert.equal(tail.nextOffset, null)

  const projected = contentRecordList(root, 'list-card', { collection: 'items', fields: ['name', 'score'], limit: 1 })
  assert.deepEqual(projected.fields, ['id', 'name', 'score'])
  assert.deepEqual(projected.items, [{ id: 'r1', name: 'Charlie', score: 30 }])

  assert.deepEqual(contentRecordList(root, 'list-card', { collection: 'items', filter: { role: 'mage' } }).items.map((row) => row.id), ['r1', 'r3', 'r5'])
  assert.deepEqual(contentRecordList(root, 'list-card', { collection: 'items', filter: { tags: 'red' } }).items.map((row) => row.id), ['r1', 'r2', 'r4'])
  assert.deepEqual(contentRecordList(root, 'list-card', { collection: 'items', filter: { tags: ['red', 'blue'] } }).items.map((row) => row.id), ['r1', 'r4'])
  assert.deepEqual(contentRecordList(root, 'list-card', { collection: 'items', filter: { role: 'mage', tags: 'blue' } }).items.map((row) => row.id), ['r1', 'r3'])
  assert.equal(contentRecordList(root, 'list-card', { collection: 'items', filter: { name: 'nobody' } }).total, 0)

  assert.deepEqual(contentRecordList(root, 'list-card', { collection: 'items', sort: 'score' }).items.map((row) => row.id), ['r2', 'r5', 'r3', 'r1', 'r6', 'r4'])
  assert.deepEqual(contentRecordList(root, 'list-card', { collection: 'items', sort: 'score', order: 'desc' }).items.map((row) => row.id), ['r6', 'r1', 'r3', 'r2', 'r5', 'r4'])
  assert.deepEqual(contentRecordList(root, 'list-card', { collection: 'items', sort: 'id', order: 'DESC', limit: 2 }).items.map((row) => row.id), ['r6', 'r5'])

  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'nope' }), /找不到 collection/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', fields: [] }), /非空数组/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', fields: ['nope'] }), /未知字段/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', filter: { nope: 1 } }), /未知字段/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', sort: 'nope' }), /未知字段/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', order: 'up' }), /order/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', offset: -1 }), /offset/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', offset: 1.5 }), /offset/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', limit: 0 }), /limit/)
  assert.throws(() => contentRecordList(root, 'list-card', { collection: 'items', limit: 201 }), /limit/)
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
  assert.equal('expectedMatches' in projectRules(root, slug).rules.find((r) => r.scriptName === 'mmd-snap'), false, '未配置的 expectedMatches 不得以 undefined 出现')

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
    'hud-render.js', 'hud-rich.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js', 'ui-fan.js', 'ui-dock.js', 'ui-bubble.js',
    'ui-feedback.js', 'ui-choices.js',
    'ui-inject.js', 'ui-codex.js', 'ui-map.js',
    'ui-splash.js', 'ui-wizard-fields.js', 'ui-wizard.js', 'ui-roster.js', 'ui-mods.js', 'ui-gallery.js', 'ui-ledger.js',
    'ui-phone-kit.js', 'ui-phone.js', 'ui-phone-chat.js', 'ui-phone-music.js', 'ui-phone-shop.js', 'ui-phone-news.js', 'ui-phone-gallery.js',
    'ui-stage.js']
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

  // 省略 assets：全量打包全部 36 个内置模块且构建结果确定。
  setCfg((cfg) => { delete cfg.assets })
  const full = await buildProject(root, slug, {})
  const fullBytes = bytes()
  assert.equal(full.errors, 0)
  assert.ok(fullBytes.length > 0)
  assert.equal(full.runtime.schemaVersion, 1)
  assert.equal(typeof full.runtime.pluginVersion, 'string')
  assert.equal(full.runtime.total, 36)
  assert.equal(full.runtime.explicit, false)
  assert.deepEqual(full.runtime.bundled, MODULES)
  assert.deepEqual(full.runtime.auto, [])
  assert.deepEqual(full.runtime.skipped, [])
  assert.deepEqual(full.runtime.restored, [])
  assert.deepEqual(full.runtime.pruned, [])
  for (const name of MODULES) {
    assert.equal(full.runtime.hashes[name], sha(fs.readFileSync(path.join(sbkDir, name))), name)
  }

  // 显式列出全部 36 个（倒序）：顺序仍取 ASSET_ORDER，产物与默认一致。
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
  assert.equal(nine.runtime.skipped.length, 27)
  // Every stub differs from the shipped runtime. Exclude it from the bundle
  // without deleting the project's source when the whitelist changes.
  assert.deepEqual(nine.runtime.pruned, [])
  assert.deepEqual(fs.readdirSync(sbkDir).filter((name) => name.endsWith('.js')).sort(), MODULES.slice().sort())
  assert.ok(nineBytes.length < fullBytes.length)
  const nineText = nineBytes.toString('utf8')
  for (const gone of ['protocol.js', 'hud.js', 'hud-render.js', 'hud-rich.js', 'ui-dock.js', 'ui-stage.js']) {
    assert.ok(!nineText.includes("var MODULE = '" + gone + "'"), gone)
  }
  // modes.status 仍开、却没打包 hud / hud-render：双模门禁提示不会渲染状态面板。
  assert.ok(nine.warningMessages.some((m) => /没有打包 hud\.js \/ hud-render\.js/.test(m)))
  // inspect 拿得到模块清单（projectSummary 读 .mmd/sbk-runtime.json）。
  assert.deepEqual(projectSummary(root, slug).runtime.bundled, NINE)
  assert.equal(projectSummary(root, slug).runtime.explicit, true)

  // Switch back to stock files to exercise pruning and missing-module repair.
  fs.cpSync(fileURLToPath(new URL('../lib/vendor/sbk/', import.meta.url)), sbkDir, { recursive: true })
  fs.unlinkSync(path.join(sbkDir, 'ui-dock.js'))
  fs.unlinkSync(path.join(sbkDir, 'ui-stage.js'))
  // 只列 ui-dock.js：依赖闭包自动补齐，并在日志里记账。
  setCfg((cfg) => { cfg.assets = ['ui-dock.js'] })
  const dock = await buildProject(root, slug, {})
  assert.equal(dock.errors, 0)
  assert.deepEqual(dock.runtime.bundled, ['core.js', 'core-boot.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js', 'ui-fan.js', 'ui-dock.js'])
  assert.deepEqual(dock.runtime.auto, ['core.js', 'core-boot.js', 'ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js', 'ui-fan.js'])
  assert.match(dock.log, /按需装配：bundled 8\/36, auto: core\.js, core-boot\.js, ui\.js/)
  // 最小构建之后，被裁掉的插件文件按需从 vendor 补齐；显式白名单仍只打包 8 个。
  // A successful build filters restored down to files that survived the prune.
  assert.ok(!dock.runtime.restored.includes('ui-stage.js'))
  assert.ok(dock.runtime.restored.includes('ui-dock.js'))
  assert.equal(dock.runtime.pruned.length, 28)
  const dockAgain = await buildProject(root, slug, {})
  assert.deepEqual(dockAgain.runtime.restored, [])
  assert.equal(dockAgain.runtime.pruned.length, 28)
  assert.ok(dockAgain.runtime.pruned.includes('ui-stage.js'))
  // 裁掉 protocol.js 时不下发 protocolTag：boot 拿不到 SBK.parse，否则每条消息
  // 都会在控制台打一条 "protocol layer not loaded" WARN。
  const bootPayload = data => JSON.parse(data).regex_scripts.find(rule => rule.scriptName === 'sbk-boot').replaceString
  assert.ok(!bootPayload(bytes()).includes('protocolTag'), 'dock 构建不应下发 protocolTag')
  assert.ok(bootPayload(fullBytes).includes('protocolTag'), '全量构建仍下发 protocolTag')

  // auto：按 modes 推导内置模块，再补依赖闭包；关掉界面后运行时规则随之缩。
  setCfg((cfg) => { cfg.assets = 'auto' })
  const auto = await buildProject(root, slug, {})
  assert.equal(auto.errors, 0)
  assert.equal(auto.runtime.explicit, true)
  assert.deepEqual(auto.runtime.bundled, [
    'core.js', 'core-store.js', 'core-boot.js', 'theme.js', 'theme-panel.js',
    'protocol.js', 'hud.js', 'hud-render.js', 'hud-rich.js', 'ui.js', 'ui-panel.js',
    'ui-nav.js', 'ui-icon.js', 'ui-fan.js', 'ui-dock.js'
  ])
  assert.deepEqual(auto.runtime.auto, ['ui.js', 'ui-panel.js', 'ui-nav.js', 'ui-icon.js', 'ui-fan.js'])
  assert.ok(auto.ruleCounts.runtime > 0)

  setCfg((cfg) => {
    cfg.assets = 'auto'
    cfg.modes = { status: false, chrome: false, pinned: false }
    cfg.sceneRules = []
  })
  const bareAuto = await buildProject(root, slug, {})
  assert.equal(bareAuto.errors, 0)
  assert.deepEqual(bareAuto.runtime.bundled, ['core.js', 'core-store.js', 'core-boot.js', 'theme.js'])
  assert.ok(bareAuto.ruleCounts.runtime > 0)
  assert.ok(bareAuto.ruleCounts.runtime < auto.ruleCounts.runtime)
  assert.ok(!bootPayload(bytes()).includes('protocolTag'))

  // 非法形态与缺文件都不静默跳过。
  setCfg((cfg) => { cfg.assets = 'ui.js' })
  await assert.rejects(buildProject(root, slug, {}), /assets 必须是模块文件名数组/)
  setCfg((cfg) => { cfg.assets = [] })
  await assert.rejects(buildProject(root, slug, {}), /assets 是空数组/)
  setCfg((cfg) => { cfg.assets = ['ui-typo.js'] })
  await assert.rejects(buildProject(root, slug, {}), /未知模块 'ui-typo\.js'/)
  fs.rmSync(path.join(sbkDir, 'ui-icon.js'))
  setCfg((cfg) => { cfg.assets = NINE })
  const repaired = await buildProject(root, slug, {})
  assert.equal(repaired.errors, 0)
  assert.ok(repaired.runtime.restored.includes('ui-icon.js'), repaired.runtime.restored.join(','))
  assert.deepEqual(repaired.runtime.bundled, NINE)
  assert.equal(repaired.runtime.pruned.length, 27)
})

test('SBK runtime restores missing modules, prunes unused ones and keeps a failed build intact', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'sbk-repair-card'
  initProject(root, { slug, name: '修复卡' })
  const dir = path.join(root, 'projects', slug)
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const sbkDir = path.join(dir, 'src', 'sbk')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const writeCfg = () => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const jsFiles = () => fs.readdirSync(sbkDir).filter((name) => name.endsWith('.js')).sort()
  const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

  // A local edit must survive the restore pass (missing files only).
  fs.appendFileSync(path.join(sbkDir, 'core.js'), '\n// local edit\n')
  const coreHash = sha(path.join(sbkDir, 'core.js'))
  for (const name of ['ui-stage.js', 'base.css']) fs.rmSync(path.join(sbkDir, name))

  cfg.assets = ['core.js']
  writeCfg()
  const first = await buildProject(root, slug, {})
  assert.equal(first.errors, 0)
  assert.deepEqual(first.runtime.restored, ['base.css'])
  // core.js pulls the boot module through the dependency closure; every other
  // vendor module is pruned, including the ui-stage.js just restored.
  assert.deepEqual(jsFiles(), first.runtime.bundled.slice().sort())
  assert.deepEqual(first.runtime.bundled.slice().sort(), ['core-boot.js', 'core.js'])
  assert.equal(first.runtime.pruned.length, 34)
  assert.ok(first.runtime.pruned.includes('ui-stage.js'))
  assert.ok(first.runtime.pruned.includes('ui.js'))
  assert.ok(!first.runtime.pruned.includes('core-boot.js'))
  assert.ok(fs.existsSync(path.join(sbkDir, 'base.css')))
  assert.equal(sha(path.join(sbkDir, 'core.js')), coreHash)
  assert.equal(first.runtime.hashes['core.js'], coreHash)

  // A later whitelist restores every missing vendor module, then prunes again.
  cfg.assets = ['ui-dock.js']
  writeCfg()
  const dock = await buildProject(root, slug, {})
  assert.equal(dock.errors, 0)
  assert.equal(dock.runtime.restored.length, 6)
  assert.ok(dock.runtime.restored.includes('ui-icon.js'))
  assert.ok(!dock.runtime.restored.includes('ui-stage.js'))
  assert.deepEqual(jsFiles(), dock.runtime.bundled.slice().sort())
  assert.equal(dock.runtime.pruned.length, 28)

  // A failing build still restores the skeleton but never prunes it.
  cfg.sceneRules = [...(cfg.sceneRules || []), { scriptName: 'broken-script', findRegex: '/broken/', replaceString: '<script>function (</script>' }]
  writeCfg()
  const failed = await buildProject(root, slug, {})
  assert.equal(failed.ok, false)
  assert.ok(failed.errors > 0)
  assert.equal(failed.runtime.restored.length, 28)
  assert.deepEqual(failed.runtime.pruned, [])
  assert.equal(jsFiles().length, 36)
  assert.deepEqual(failed.runtime.bundled, dock.runtime.bundled)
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

test('every tool parameter descriptor declares a type', () => {
  // The compact map is compiled locally before ctx.tools.register; a missing
  // type must fail here at registration instead of reaching the host.
  const source = fs.readFileSync(new URL('../lib/tools.mjs', import.meta.url), 'utf8')
  const bad = source.split('\n').map((line, index) => ({ line, number: index + 1 })).filter(({ line }) =>
    /^ {6}\w+: \{/.test(line) && !/\btype\s*:/.test(line) && !/\.\.\./.test(line))
  assert.deepEqual(bad, [], 'parameter descriptors without type:\n' + bad.map(({ line, number }) => number + ': ' + line.trim()).join('\n'))
})

test('tool layer does not depend on the host schema DSL', () => {
  const source = fs.readFileSync(new URL('../lib/tools.mjs', import.meta.url), 'utf8')
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(source.includes('@deepseek-ai/dsh-tools'), false)
  assert.equal(pkg.peerDependencies?.['@deepseek-ai/dsh-tools'], undefined)
  assert.equal(pkg.dependencies?.['@deepseek-ai/dsh-tools'], undefined)
  assert.match(pkg.dsh.engines.dsh, /^>=0\.2\.2-rc\.1$/)
})

test('tool results are lossless JSON', () => {
  assert.deepEqual(toLosslessJson({ a: 1, b: undefined, c: [undefined], d: { e: undefined, f: 2 } }), {
    a: 1,
    c: [null],
    d: { f: 2 }
  })
  assert.equal(toLosslessJson(undefined), null)
})

test('tool layer compiles to host JSON Schema and validates arguments locally', async () => {
  assert.deepEqual(toJsonSchema({ a: { type: 'string', required: true }, b: { type: 'json' } }), {
    type: 'object',
    additionalProperties: false,
    properties: { a: { type: 'string' }, b: {} },
    required: ['a']
  })
  const defs = []
  const ctx = {
    tools: { register(definition) { defs.push(definition); return () => {} } },
    effect() { return () => {} }
  }
  registerTools(ctx, {})
  assert.equal(defs.length, 12)
  for (const definition of defs) {
    assert.equal(definition.parameters.type, 'object', definition.name)
    assert.equal(definition.parameters.additionalProperties, false, definition.name)
    assert.equal(typeof definition.execute, 'function', definition.name)
  }
  const hostStyleTool = defs.find((definition) => definition.name === 'mmd_host_style')
  assert.deepEqual(hostStyleTool.parameters.required, ['action'])
  const hostCat = await hostStyleTool.execute({ action: 'catalog' }, {})
  assert.equal(hostCat.totalRoots, 21)
  const pubTool = defs.find((definition) => definition.name === 'mmd_publish')
  assert.deepEqual(pubTool.parameters.required, ['action'])
  const catRes = await pubTool.execute({ action: 'catalog' }, {})
  assert.equal(catRes.version, 'v3.5')
  assert.equal(catRes.defaultRating, 'NSFW')
  const exportTool = defs.find((definition) => definition.name === 'mmd_export')
  assert.deepEqual(exportTool.parameters.required, ['slug'])
  const content = defs.find((definition) => definition.name === 'mmd_content')
  assert.deepEqual(content.parameters.required, ['slug', 'action'])
  assert.equal(content.parameters.properties.value.type, undefined, 'json 参数是开放的 {} schema')
  await assert.rejects(() => content.execute({}, {}), /缺少参数：slug/)
  await assert.rejects(() => content.execute({ slug: 1, action: 'summary' }, {}), /类型错误/)
  await assert.rejects(() => content.execute({ slug: 'x', action: 'summary', nope: 1 }, {}), /未知参数：nope/)
  const asset = defs.find((definition) => definition.name === 'mmd_asset')
  assert.deepEqual(asset.parameters.properties.groups.items, { type: 'object', additionalProperties: true })
  const uiTest = defs.find((definition) => definition.name === 'mmd_ui_test')
  assert.deepEqual(uiTest.parameters.required, ['slug'])
  assert.equal(uiTest.parameters.properties.plan.type, 'object')
  assert.equal(uiTest.parameters.properties.planFile.type, 'string')
  assert.equal(uiTest.timeoutMs, 300000)
  const project = defs.find((definition) => definition.name === 'mmd_project')
  const listedRules = await project.execute({ slug: 'demo-card', action: 'rules' }, { agent: { cwd: root } })
  assert.deepEqual(listedRules, JSON.parse(JSON.stringify(listedRules)), 'tool result must not contain undefined values')
  assert.equal('expectedMatches' in listedRules.rules[0], false)
})

function pythonCommand() {
  const candidates = process.platform === 'win32'
    ? [['py', ['-3']], ['python3', []], ['python', []]]
    : [['python3', []], ['python', []]]
  for (const [cmd, args] of candidates) {
    try {
      if (spawnSync(cmd, [...args, '-c', 'print(1)'], { stdio: 'ignore', timeout: 20000 }).status === 0) return { cmd, args }
    } catch {}
  }
  return null
}

test('module scene rules fail with an actionable message', () => {
  const moduleErrors = scriptSyntaxErrors('<script type="module">import x from "x"</script>')
  assert.equal(moduleErrors.length, 1)
  assert.match(moduleErrors[0].message, /type=module/)
  assert.match(moduleErrors[0].message, /经典脚本/)
  assert.match(scriptSyntaxErrors('<script type="MODULE">import x from "x"</script>')[0].message, /type=module/)
  const classic = scriptSyntaxErrors('<script>const = 1</script>')
  assert.equal(classic.length, 1)
  assert.doesNotMatch(classic[0].message, /type=module/)
  assert.match(classic[0].message, /Unexpected token|Unexpected end/)
  assert.deepEqual(scriptSyntaxErrors('<script>const ok = 1</script>'), [])
})

test('filesystem access refuses junction escapes and atomic failures preserve old bytes', () => {
  const slug = 'integrity-fs'
  initProject(root, { slug, name: '完整性文件' })
  const dir = path.join(root, 'projects', slug)
  const src = path.join(dir, 'src')
  const outside = path.join(root, 'fs-outside')
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside secret')
  const link = path.join(src, 'escape')
  let linked = false
  try {
    fs.symlinkSync(outside, link, 'junction')
    linked = true
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error
  }
  if (linked) {
    assert.throws(() => readProjectFile(root, slug, 'src/escape/secret.txt'), /越界/)
    assert.throws(() => writeProjectFile(root, slug, 'src/escape/new.txt', 'x'), /越界/)
    assert.throws(() => treeProject(root, slug, 'src/escape'), /越界/)
    assert.throws(() => viewPath(src, 'escape'), /view 路径越界/)
  }

  const first = path.join(root, 'atomic-first.txt')
  fs.writeFileSync(first, 'old')
  const originalRename = fs.renameSync
  try {
    fs.renameSync = () => { throw new Error('injected') }
    assert.throws(() => writeAtomic(first, 'new'), /injected/)
  } finally {
    fs.renameSync = originalRename
  }
  assert.equal(fs.readFileSync(first, 'utf8'), 'old')
  assert.deepEqual(fs.readdirSync(root).filter((name) => name.endsWith('.tmp')), [])

  const second = path.join(root, 'atomic-second.txt')
  fs.writeFileSync(second, 'old-second')
  let calls = 0
  try {
    fs.renameSync = (from, to) => {
      calls += 1
      if (calls === 2) throw new Error('injected-second')
      return originalRename(from, to)
    }
    assert.throws(() => writeAtomicMany([
      { file: first, data: 'new-first' },
      { file: second, data: 'new-second' }
    ]), /injected-second/)
  } finally {
    fs.renameSync = originalRename
  }
  assert.equal(fs.readFileSync(first, 'utf8'), 'old')
  assert.equal(fs.readFileSync(second, 'utf8'), 'old-second')
  assert.deepEqual(fs.readdirSync(root).filter((name) => name.endsWith('.tmp')), [])
})

test('custom content paths persist and schema migrations are transactional', () => {
  const slug = 'integrity-content'
  initProject(root, { slug, name: '完整性内容' })
  const dir = path.join(root, 'projects', slug)
  const metaFile = path.join(dir, 'project.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'))
  meta.content = { schema: 'content.schema.json', file: 'data/content.json' }
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + '\n')
  const schema1 = {
    version: 1,
    types: { note: { label: '笔记', fields: [{ key: 'title', label: '标题', type: 'text', required: true }] } },
    collections: { notes: { label: '笔记', type: 'note', titleField: 'title' } }
  }
  const first = contentSchemaSet(root, slug, schema1)
  assert.equal(first.ok, true)
  assert.equal(first.file, 'data/content.json')
  const dataPath = path.join(dir, 'src', 'data', 'content.json')
  const schemaPath = path.join(dir, 'src', 'content.schema.json')
  assert.ok(fs.existsSync(dataPath))
  contentRecordPut(root, slug, { collection: 'notes', record: { id: 'n1', title: '雨夜' } })
  assert.equal(projectSummary(root, slug).content.file, 'data/content.json')
  assert.doesNotThrow(() => writeProjectFile(root, slug, 'src/data/content.json', fs.readFileSync(dataPath, 'utf8')))
  assert.throws(() => writeProjectFile(root, slug, 'src/data/other.json', 'x'), /只允许/)

  const schemaBytes = fs.readFileSync(schemaPath)
  const dataBytes = fs.readFileSync(dataPath)
  const metaBytes = fs.readFileSync(metaFile)
  const schema2 = JSON.parse(JSON.stringify(schema1))
  schema2.types.note.fields.push({ key: 'age', label: '年龄', type: 'number', required: true })
  const rejected = contentSchemaSet(root, slug, schema2)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.written, false)
  assert.ok(rejected.dataProblems.length > 0)
  assert.deepEqual(fs.readFileSync(schemaPath), schemaBytes)
  assert.deepEqual(fs.readFileSync(dataPath), dataBytes)
  assert.deepEqual(fs.readFileSync(metaFile), metaBytes)

  const schema3 = JSON.parse(JSON.stringify(schema1))
  schema3.types.note.fields.push({ key: 'age', label: '年龄', type: 'number' })
  const accepted = contentSchemaSet(root, slug, schema3)
  assert.equal(accepted.ok, true)
  assert.equal(accepted.written, true)
  assert.ok(contentSchemaGet(root, slug).schema.types.note.fields.some((field) => field.key === 'age'))
  assert.match(fs.readFileSync(metaFile, 'utf8'), /data\/content\.json/)
})

test('build_sbk rejects every project input outside src', { skip: !PYTHON && 'python3 not available' }, () => {
  const python = pythonCommand()
  assert.ok(python, 'python command')
  const slug = 'integrity-builder'
  initProject(root, { slug, name: '完整性构建器' })
  const src = path.join(root, 'projects', slug, 'src')
  const base = JSON.parse(fs.readFileSync(path.join(src, 'sbk.config.json'), 'utf8'))
  base.beginning = '开场'
  base.personality = '人设'
  base.presets = []
  const outsidePreset = path.join(root, 'outside-preset.json')
  const outsideCss = path.join(root, 'outside.css')
  fs.writeFileSync(outsidePreset, '{ this is not json')
  fs.writeFileSync(outsideCss, '.outside { color: red }')
  const outsideAssets = path.join(root, 'outside-assets')
  fs.mkdirSync(outsideAssets)
  fs.writeFileSync(path.join(outsideAssets, 'evil.js'), 'window.__LEAK__ = 1')
  const builder = fileURLToPath(new URL('../lib/vendor/build_sbk.py', import.meta.url))
  fs.writeFileSync(path.join(src, 'legal-host.css'), '[data-host="models"] .title { color: #123456; }\n')
  fs.writeFileSync(path.join(src, 'legal-preset.json'), JSON.stringify({
    name: '测试包',
    palette: {
      dark: { bg: '#101010', surface: '#202020', text: '#ffffff', accent: '#ff77aa', border: '#888888' },
      light: { bg: '#ffffff', surface: '#f5f5f5', text: '#111111', accent: '#aa3366', border: '#777777' }
    },
    layout: { dark: {}, light: {} },
    ui: { dark: {}, light: {} },
    font: { dark: {}, light: {} },
    cohesion: { dark: {}, light: {} },
    decoration: { dark: {}, light: {} }
  }, null, 2) + '\n')
  const run = (name, mutate) => {
    const cfg = JSON.parse(JSON.stringify(base))
    mutate(cfg)
    const configPath = path.join(src, 'build-case-' + name + '.json')
    const out = path.join(root, 'build-case-' + name + '.json')
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2))
    const runResult = spawnSync(python.cmd, [...python.args, builder, configPath, '--out', out], {
      encoding: 'utf8',
      timeout: 120000,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
    })
    return { status: runResult.status, text: (runResult.stdout || '') + (runResult.stderr || ''), out }
  }

  const preset = run('preset', (cfg) => { cfg.presets = ['../outside-preset.json'] })
  assert.notEqual(preset.status, 0)
  assert.match(preset.text, /越界/)
  assert.equal(fs.existsSync(preset.out), false)

  const host = run('host', (cfg) => { cfg.hostStyles = ['../outside.css'] })
  assert.notEqual(host.status, 0)
  assert.match(host.text, /越界/)
  assert.equal(fs.existsSync(host.out), false)

  const assetDir = run('assetdir', (cfg) => { cfg.assetDir = '../outside-assets' })
  assert.notEqual(assetDir.status, 0)
  assert.match(assetDir.text, /assetDir 越界/)
  assert.equal(fs.existsSync(assetDir.out), false)

  const assetItem = run('assetitem', (cfg) => { cfg.assets = ['core.js', '../outside-assets/evil.js'] })
  assert.notEqual(assetItem.status, 0)
  assert.match(assetItem.text, /assets 项越界/)
  assert.equal(fs.existsSync(assetItem.out), false)

  const legal = run('legal', (cfg) => { cfg.assets = 'auto'; cfg.hostStyles = []; cfg.presets = [] })
  assert.equal(legal.status, 0, legal.text.slice(-3000))
  assert.ok(fs.existsSync(legal.out))

  const absoluteAssetDir = run('absolute-assets', (cfg) => { cfg.assetDir = path.join(src, 'sbk') })
  assert.equal(absoluteAssetDir.status, 0, absoluteAssetDir.text.slice(-3000))
  assert.ok(fs.existsSync(absoluteAssetDir.out))

  const bundledRuntime = path.join(path.dirname(builder), 'sbk')
  const bundled = run('bundled-runtime', (cfg) => { cfg.assetDir = bundledRuntime; cfg.assets = ['core.js', 'core-boot.js'] })
  assert.equal(bundled.status, 0, bundled.text.slice(-3000))
  assert.ok(fs.existsSync(bundled.out))

  const legalHost = run('legal-host', (cfg) => { cfg.hostStyles = ['legal-host.css'] })
  assert.equal(legalHost.status, 0, legalHost.text.slice(-3000))
  assert.ok(fs.existsSync(legalHost.out))

  const legalPreset = run('legal-preset', (cfg) => { cfg.presets = ['legal-preset.json'] })
  assert.equal(legalPreset.status, 0, legalPreset.text.slice(-3000))
  assert.ok(fs.existsSync(legalPreset.out))

  const link = path.join(src, 'sbk-link')
  let linked = false
  try {
    fs.symlinkSync(outsideAssets, link, 'junction')
    linked = true
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error
  }
  if (linked) {
    const symlinkDir = run('asset-symlink', (cfg) => { cfg.assetDir = 'sbk-link' })
    assert.notEqual(symlinkDir.status, 0)
    assert.match(symlinkDir.text, /assetDir 越界/)
    assert.equal(fs.existsSync(symlinkDir.out), false)
  }
})

test('preview refuses a failed build and extracts the inner document from --inner-out', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'integrity-preview'
  initProject(root, { slug, name: '完整性预览' })
  const dir = path.join(root, 'projects', slug)
  const src = path.join(dir, 'src')
  const beginning = path.join(src, 'beginning.txt')
  fs.appendFileSync(beginning, '\n{{probe}}\n')
  const cfgPath = path.join(src, 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const snap = cfg.sceneRules[0]
  const probe = {
    scriptName: 'probe',
    findRegex: '/\\{\\{probe\\}\\}/g',
    replaceString: '<div class="probe">A & B <b>X</b></div>'
  }
  cfg.sceneRules = [snap, probe]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const empty = previewInfo(root, slug)
  assert.equal(empty.buildOk, null)
  assert.equal(empty.exists, false)

  const first = await buildProject(root, slug, {})
  assert.equal(first.ok, true)
  assert.equal(projectSummary(root, slug).built, true)
  let info = previewInfo(root, slug)
  assert.equal(info.buildOk, true)
  assert.equal(info.stale, true)
  const preview = await previewProject(root, slug, {})
  assert.equal(preview.cached, false)
  assert.equal(preview.exists, true)
  assert.equal(preview.buildOk, true)
  const innerPath = path.join(dir, '.mmd', 'preview-inner.html')
  const inner = fs.readFileSync(innerPath, 'utf8')
  assert.match(inner, /A & B <b>X<\/b>/)
  const pano = fs.readFileSync(path.join(dir, '.mmd', 'preview.html'), 'utf8')
  const embedded = pano.match(/srcdoc="([\s\S]*?)"/)
  assert.ok(embedded, 'preview.html should carry an escaped srcdoc')
  const decode = (text) => text
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
  const innerCore = inner.replace(/^<link[^\n]*\n/, '')
  const decodedFrame = decode(embedded[1])
  assert.equal(innerCore.slice(0, decodedFrame.length), decodedFrame)
  assert.ok(innerCore.slice(decodedFrame.length).startsWith('<style data-preview-host-fixture="1">'), 'inner preview should append standalone [data-host] popup fixtures after frame_doc')

  cfg.sceneRules[1].replaceString = '<script>const = 1</script>'
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const failed = await buildProject(root, slug, {})
  assert.equal(failed.ok, false)
  assert.equal(failed.errors, 1)
  assert.equal(projectSummary(root, slug).built, false)
  info = previewInfo(root, slug)
  assert.equal(info.buildOk, false)
  assert.equal(info.stale, true)
  const previousInner = fs.readFileSync(innerPath)
  await assert.rejects(() => previewProject(root, slug, {}), (error) => error.code === 'build-failed' && error.report && error.report.ok === false && Array.isArray(error.problems) && error.problems.length > 0)
  assert.deepEqual(fs.readFileSync(innerPath), previousInner, 'failed preview must keep the previous inner document')

  cfg.sceneRules = [probe]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  await assert.rejects(() => buildProject(root, slug, {}), /build_sbk|失败/)
  assert.equal(projectSummary(root, slug).built, false)
  assert.equal(previewInfo(root, slug).buildOk, false)

  cfg.sceneRules = [snap, { ...probe, replaceString: '<div class="probe">A & B <b>X</b></div>' }]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const recovered = await previewProject(root, slug, {})
  assert.equal(recovered.rebuilt, true)
  assert.equal(recovered.cached, false)
  assert.match(fs.readFileSync(innerPath, 'utf8'), /A & B <b>X<\/b>/)
})

test('innerHTML allowlist only exempts declared static tables', { skip: !PYTHON && 'python3 not available' }, async () => {
  const python = pythonCommand()
  assert.ok(python, 'python command')
  const slug = 'innerhtml-allow-card'
  initProject(root, { slug, name: 'innerHTML 白名单' })
  const built = await buildProject(root, slug, {})
  assert.equal(built.ok, true, JSON.stringify(built.problems))
  const base = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  const validator = fileURLToPath(new URL('../lib/vendor/validate.py', import.meta.url))
  const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/></svg>'
  const probe = (allow, rhs) => [
    '<script>',
    'var ICONS = { dot: ' + JSON.stringify(icon) + ' };',
    'var el = document.createElement("span");',
    'el.innerHTML = ' + rhs + ';',
    allow ? '// mmd-allow: innerHTML static-literal' : '',
    '</script>'
  ].filter(Boolean).join('\n')
  const run = (allow, rhs) => {
    const doc = JSON.parse(JSON.stringify(base))
    doc.regex_scripts[0].replaceString = probe(allow, rhs)
    const file = path.join(root, 'innerhtml-' + (allow ? 'allow' : 'plain') + '-' + Math.random().toString(36).slice(2) + '.json')
    fs.writeFileSync(file, JSON.stringify(doc))
    const r = spawnSync(python.cmd, [...python.args, validator, file, '--type', 'regex', '--platform', 'mmdsandbox'], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
    })
    return (r.stdout || '') + (r.stderr || '')
  }
  assert.doesNotMatch(run(true, 'ICONS.dot'), /用 innerHTML 赋值|白名单未生效/)
  assert.doesNotMatch(run(true, 'ICONS[name] || ICONS.dot'), /用 innerHTML 赋值|白名单未生效/)
  assert.match(run(false, 'ICONS.dot'), /用 innerHTML 赋值/)
  assert.match(run(true, 'ICONS.dot + userInput'), /白名单未生效/)
})

test('mmd_preview resolves the workbench origin like mmd_ui_test', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'preview-origin-card'
  initProject(root, { slug, name: '预览地址卡' })
  const built = await buildProject(root, slug, {})
  assert.equal(built.ok, true, JSON.stringify(built.problems))
  const defs = new Map()
  const ctx = {
    tools: { register(def) { defs.set(def.name, def); return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  const web = { getBaseUrl: () => 'http://127.0.0.1:41234' }
  registerTools(ctx, { root }, { web })
  const res = await defs.get('mmd_preview').execute({ slug }, { agent: { cwd: root } })
  assert.equal(res.ok, true, JSON.stringify(res.problems || res.error || null))
  assert.equal(res.url, 'http://127.0.0.1:41234/mmd/preview/' + slug + '/')
  assert.equal(res.relativeUrl, '/mmd/preview/' + slug + '/')
})

test('checkProject enforces worldbook content size and optional publish thresholds', async () => {
  const slug = 'publish-check-card'
  initProject(root, { slug, name: '公开检验卡' })
  const quietCheck = await checkProject(root, slug, {}, {})
  assert.equal(quietCheck.publishMetrics, null, 'unconfigured publish must not expose inRange')
  const draftCheck = await checkProject(root, slug, {}, { publish: true })
  assert.ok(draftCheck.publishMetrics)
  assert.equal(draftCheck.publishMetrics.inRange, false)
  assert.ok(draftCheck.problems.some((p) => p.code === 'publish-transmission' && p.origin === 'project'))
  assert.ok(draftCheck.problems.some((p) => p.code === 'publish-beginning' && p.origin === 'project'))

  writeProjectFile(root, slug, 'src/persona.txt', '<角色设定 名字：林澈>\n' + '甲'.repeat(1800) + '\n</角色设定>\n')
  writeProjectFile(root, slug, 'src/beginning.txt', '雨夜便利店。' + '乙'.repeat(220) + '\n\n[状态]\n时间: 第一夜\n地点: 便利店\n状态: 营业中\n内心: 平静\n[/状态]\n')
  worldbookPut(root, slug, { comment: '常驻补充', entry: { constant: true, probability: '100.00', content: '<补充>' + '丙'.repeat(300) + '</补充>' } })
  const okPublish = await checkProject(root, slug, {}, { publish: true })
  assert.equal(okPublish.publishMetrics.inRange, true)
  assert.ok(!okPublish.problems.some((p) => p.code === 'publish-transmission' || p.code === 'publish-beginning'))

  worldbookPut(root, slug, { comment: '超长条目', entry: { constant: false, key: ['超长'], content: '丁'.repeat(3001) } })
  const tooLong = await checkProject(root, slug, {}, {})
  assert.ok(tooLong.problems.some((p) => p.code === 'worldbook-content-size' && p.origin === 'project'))

  writeProjectFile(root, slug, 'src/publish.json', JSON.stringify({
    title: '公开检验卡', intro: '', partitions: [], tags: ['测试'], origin: 'original', openings: []
  }, null, 2) + '\n')
  const configured = await checkProject(root, slug, {}, {})
  assert.ok(configured.publishMetrics, 'configured publish.json should expose metrics')
  assert.equal(typeof configured.publishMetrics.inRange, 'boolean')
})

test('src/tests edits do not invalidate preview cache and missing project.build stays safe', () => {
  const slug = 'tests-cache-card'
  initProject(root, { slug, name: '测试缓存卡' })
  const dir = path.join(root, 'projects', slug)
  const metaPath = path.join(dir, 'project.json')
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  delete meta.build
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
  const summary = projectSummary(root, slug)
  assert.deepEqual(summary.config.presets, [])

  const outDir = path.join(dir, '.mmd')
  fs.mkdirSync(outDir, { recursive: true })
  const regexPath = path.join(outDir, 'regex.json')
  fs.writeFileSync(regexPath, JSON.stringify({ regex_scripts: [] }))
  const future = new Date(Date.now() + 2000)
  fs.utimesSync(regexPath, future, future)
  assert.equal(previewInfo(root, slug).sourceStale, false)

  writeProjectFile(root, slug, 'src/tests/ui.json', JSON.stringify({ steps: [{ waitFor: '.mmd-preview-root' }] }))
  const newer = new Date(Date.now() + 5000)
  fs.utimesSync(path.join(dir, 'src', 'tests', 'ui.json'), newer, newer)
  assert.equal(previewInfo(root, slug).sourceStale, false)
})

test('rule @file resolution refuses symlink escapes outside src', () => {
  const slug = 'rule-symlink-card'
  initProject(root, { slug, name: '规则防穿越' })
  const dir = path.join(root, 'projects', slug)
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-rule-escape-'))
  try {
    fs.writeFileSync(path.join(outside, 'secret.js'), '<script>var x = 1</script>')
    const linkDir = path.join(dir, 'src', 'rules-escape')
    fs.symlinkSync(outside, linkDir, process.platform === 'win32' ? 'junction' : 'dir')
    const cfgPath = path.join(dir, 'src', 'sbk.config.json')
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
    cfg.sceneRules.push({ scriptName: 'escaped', findRegex: '/escaped/', replaceString: '@file:rules-escape/secret.js' })
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
    assert.throws(() => projectRule(root, slug, 'escaped'), /越界/)
  } finally {
    fs.rmSync(outside, { recursive: true, force: true })
  }
})

test('publish catalog, set, check and v3.5 compliance rules', async () => {
  const catalog = publishCatalog()
  assert.equal(catalog.version, 'v3.5')
  assert.equal(catalog.defaultRating, 'NSFW')
  assert.equal(catalog.limits.title, 140)
  assert.equal(catalog.limits.intro, 140)
  assert.equal(catalog.categories.length, 5)
  assert.equal(catalog.categories.reduce((sum, c) => sum + c.items.length, 0), 53)
  assert.deepEqual(catalog.sensitivePartitions, ['媚黑', 'NTR', '类NTR', '重口味', 'R18G', '人兽'])

  const slug = 'publish-meta-card'
  initProject(root, { slug, name: '雨夜店员', title: '林澈', summary: '便利店夜班' })
  assert.ok(fs.existsSync(path.join(root, 'projects', slug, 'src', 'publish.json')))
  assert.equal(publishGet(root, slug).publish.title, '林澈')

  // Enforce 140-char limit and official partition catalog
  assert.throws(() => publishSet(root, slug, { title: '字'.repeat(141) }), /标题超过上限/)
  assert.throws(() => publishSet(root, slug, { intro: '字'.repeat(141) }), /简介超过上限/)
  assert.throws(() => publishSet(root, slug, { partitions: ['不存在的分区'] }), /不在官方分区目录内/)

  // SFW conflict + worldview priority + youth adult declaration + minor age + promo + legacy placeholder + persona tag balance
  publishSet(root, slug, {
    title: '林澈的深夜便利店',
    intro: '【高互动/状态栏】十七岁那年她离开这里，欢迎加QQ群交流。',
    partitions: ['SFW', '情欲肉爱', '修仙', '古风', '萝莉'],
    tags: ['#深夜', '便利店'],
    origin: 'adapted'
  })
  writeProjectFile(root, slug, 'src/persona.txt', '<角色设定 名字：林澈>\n<秘密>\n我是 {{char}}。\n</角色设定>\n')
  writeProjectFile(root, slug, 'src/beginning.txt', '她今年16岁，正在柜台后整理货架。' + '甲'.repeat(210))

  const badCheck = publishCheck(root, slug)
  assert.equal(badCheck.ok, false)
  const codes = new Set(badCheck.problems.map((p) => p.code))
  assert.ok(codes.has('publish-sfw-conflict'))
  assert.ok(codes.has('publish-worldview-priority'))
  assert.ok(codes.has('publish-youth-adult-decl'))
  assert.ok(codes.has('publish-origin-declaration'))
  assert.ok(codes.has('publish-minor-age'))
  assert.ok(codes.has('publish-promo-link'))
  assert.ok(codes.has('publish-legacy-placeholder'))
  assert.ok(codes.has('publish-persona-tags'))
  // Retrospective "十七岁那年" in intro must not trigger minor age; only "16岁" in beginning does
  const minorMsg = badCheck.problems.find((p) => p.code === 'publish-minor-age').message
  assert.match(minorMsg, /16岁/)
  assert.doesNotMatch(minorMsg, /十七岁/)

  // Pure SFW triggers homepage notice warning (not error)
  publishSet(root, slug, { partitions: ['SFW', '角色扮演'] })
  const sfwOnly = publishCheck(root, slug)
  assert.ok(sfwOnly.problems.some((p) => p.code === 'publish-sfw-notice' && p.level === 'warning'))

  // Clean public card passes completely
  publishSet(root, slug, {
    title: '雨夜便利店——高冷店员的隐藏一面',
    intro: '所有角色均已成年。【单女主/状态栏/多结局】雨夜两点，空荡的便利店里只有林澈独自理货。',
    partitions: ['情欲肉爱', '反差', '萝莉'],
    tags: ['#慢热', '便利店'],
    origin: 'original'
  })
  writeProjectFile(root, slug, 'src/persona.txt', '<角色设定 名字：林澈>\n' + '甲'.repeat(2100) + '\n</角色设定>\n')
  writeProjectFile(root, slug, 'src/beginning.txt', '雨夜两点的便利店灯光冷白，林澈抬眼看向推门而入的{{user}}。' + '乙'.repeat(220) + '\n\n[状态]\n时间: 02:00\n地点: 便利店\n状态: 值夜班\n内心: 保持冷静\n[/状态]\n')
  const cleanCheck = publishCheck(root, slug)
  assert.equal(cleanCheck.ok, true, JSON.stringify(cleanCheck.problems))
  assert.equal(cleanCheck.errors, 0)
  assert.equal(cleanCheck.warnings, 0)
  assert.match(cleanCheck.sheet, /NSFW（平台默认）/)
  assert.match(cleanCheck.sheet, /#慢热/)
})

test('hostCssProblems validates [data-host] roots, flat CSS, url(), :has() and bare selectors', async () => {
  const okCss = '<style>[data-host="conversations"] { background: #141519; color: #fff; } @media (max-width: 760px) { [data-host="model-setting"] .row { padding: 8px; } }</style>'
  assert.deepEqual(hostCssProblems(okCss), [])

  const badCss = `<style>
    [data-host="recharge"] { color: red; }
    [data-host="unknown-host-root"] { color: blue; }
    [data-host="model-setting"]:has(.foo) {
      background: url(https://example.com/a.png);
      .nested { color: #fff; }
    }
    .model-setting-scope { opacity: 0.9; }
  </style>`
  const problems = hostCssProblems(badCss)
  const codes = new Set(problems.map((p) => p.code))
  assert.ok(codes.has('host-css-root'))
  assert.ok(problems.some((p) => p.code === 'host-css-root' && /未开放区域/.test(p.message)))
  assert.ok(problems.some((p) => p.code === 'host-css-root' && /未知宿主弹窗根/.test(p.message)))
  assert.ok(codes.has('host-css-has'))
  assert.ok(codes.has('host-css-url'))
  assert.ok(codes.has('host-css-nesting'))
  assert.ok(codes.has('host-css-bare-selector'))

  // Wired into checkProject on sceneRules
  const slug = 'host-css-card'
  initProject(root, { slug, name: '换肤检验卡' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.sceneRules.push({ scriptName: 'bad-host-skin', findRegex: '/__skin__/', replaceString: badCss })
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  const checked = await checkProject(root, slug, {}, {})
  assert.ok(checked.problems.some((p) => p.code === 'host-css-root' && p.origin === 'rules' && p.rule === 'bad-host-skin'))
  assert.ok(checked.problems.some((p) => p.code === 'host-css-url' && p.origin === 'rules'))
})

test('exportCard generates Character Card V2 JSON and PNG with round-trip verification', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'v2-export-card'
  initProject(root, { slug, name: '整卡导出卡', title: '林澈', summary: '导出测试' })
  publishSet(root, slug, {
    title: '林澈 · 整卡导出测试',
    intro: '【导出测试】验证 v2 JSON 与 PNG chara 块往返一致。',
    partitions: ['角色扮演', '反差'],
    tags: ['导出测试'],
    origin: 'original'
  })
  const exported = await exportCard(root, slug, {}, { format: 'all', build: true })
  assert.equal(exported.ok, true)
  assert.equal(exported.coverSource, 'placeholder')
  assert.equal(exported.files.length, 2)

  const jsonPath = artifactPath(root, slug, 'card-v2.json').file
  const pngPath = artifactPath(root, slug, 'card-v2.png').file
  const rawJson = fs.readFileSync(jsonPath, 'utf8')
  assert.equal(/(?<!\\)<\/script\b/i.test(rawJson), false, 'card-v2.json should escape </script>')
  const jsonDoc = JSON.parse(rawJson)
  assert.equal(jsonDoc.spec, 'chara_card_v2')
  assert.equal(jsonDoc.spec_version, '2.0')
  assert.equal(jsonDoc.data.extensions.mmd_sandbox.chatVersion, 1)
  assert.ok(Array.isArray(jsonDoc.data.extensions.regex_scripts) && jsonDoc.data.extensions.regex_scripts.length > 0)
  assert.ok(jsonDoc.data.character_book && Array.isArray(jsonDoc.data.character_book.entries))
  assert.ok(jsonDoc.data.tags.includes('角色扮演') && jsonDoc.data.tags.includes('导出测试'))

  const pngBuf = fs.readFileSync(pngPath)
  const decoded = readCardPng(pngBuf)
  assert.deepEqual(decoded, jsonDoc)

  // Also test data-URL PNG cover from artwork @ref
  const tinyPngDataUrl = 'data:image/png;base64,' + pngBuf.toString('base64')
  saveArtwork(root, slug, [{ name: '封面', type: 'image', src: tinyPngDataUrl }])
  publishSet(root, slug, { cover: '@封面' })
  const withCover = await exportCard(root, slug, {}, { format: 'v2-png' })
  assert.equal(withCover.coverSource, 'data-url')
  assert.deepEqual(readCardPng(fs.readFileSync(pngPath)), jsonDoc)

  // Unknown worldbook extension fields are preserved under extensions.mmd_extra
  const wbPath = path.join(root, 'projects', slug, '.mmd', 'worldbook.json')
  const wbDoc = JSON.parse(fs.readFileSync(wbPath, 'utf8'))
  wbDoc.entries['0'].varConditions = [{ path: 'affection', op: '>=', value: 50 }]
  fs.writeFileSync(wbPath, JSON.stringify(wbDoc, null, 2) + '\n')
  await exportCard(root, slug, {}, { format: 'v2-json' })
  const jsonWithExtra = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  assert.deepEqual(jsonWithExtra.data.character_book.entries[0].extensions.mmd_extra, {
    varConditions: [{ path: 'affection', op: '>=', value: 50 }]
  })
})

test('sdk.chrome.* contract (34 capabilities) and state-variable defensive checks', { skip: !PYTHON && 'python3 not available' }, async () => {
  const contractPath = fileURLToPath(new URL('../lib/vendor/fixtures/mmdsandbox/contract.json', import.meta.url))
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
  assert.equal(contract.contractVersion, '1.3.0')
  assert.equal(contract.sdk.capabilityCount, 34)
  assert.equal(contract.sdk.topLevelKeys.length, 12)
  assert.ok(contract.sdk.topLevelKeys.includes('chrome'))

  // Run mmdsandbox-sim.js in a minimal VM for both chat and thin-preview profiles
  const simCode = fs.readFileSync(fileURLToPath(new URL('../lib/vendor/mmdsandbox-sim.js', import.meta.url)), 'utf8')
  const makeSim = (profile) => {
    const ctx = vm.createContext({
      window: {},
      document: {
        readyState: 'loading',
        addEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {} })
      },
      console,
      Promise,
      Date,
      Math,
      JSON,
      setTimeout,
      clearTimeout
    })
    ctx.window = ctx
    ctx.window.__MMD_SANDBOX_SIM_CONFIG__ = { profile, roleName: '哆来咪', roleAvatar: 'data:image/png;base64,AA==' }
    vm.runInContext(simCode, ctx)
    return { sdk: ctx.window.sdk, sim: ctx.window.__MMD_SANDBOX_SIM__ }
  }
  const chatSim = makeSim('chat')
  assert.equal(Object.keys(chatSim.sdk).length, 12)
  assert.equal(chatSim.sim.contract.capabilityCount, 34)
  assert.deepEqual({ ...chatSim.sdk.role.get() }, { name: '哆来咪', avatarUrl: 'data:image/png;base64,AA==' })
  const fav1 = await chatSim.sdk.chrome.favorite()
  assert.equal(fav1.collected, true)
  const fav2 = await chatSim.sdk.chrome.favorite()
  assert.equal(fav2.collected, false)
  await chatSim.sdk.chrome.share()
  await chatSim.sdk.chrome.comments()
  await chatSim.sdk.chrome.back()

  const { save, message } = chatSim.sdk
  const { control } = chatSim.sim
  control.boot()
  const uMsg = control.addUser('hello')
  const aMsg = control.addAI('reply')
  await assert.rejects(message.edit('greeting', 'nope'), { code: 'INVALID_ARGS' })
  await assert.rejects(message.edit(uMsg.serverId, 'nope'), { code: 'INVALID_ARGS' })
  await assert.rejects(message.edit(123, 'nope'), { code: 'INVALID_ARGS' })
  await assert.rejects(message.edit(uMsg.id, ''), { code: 'INVALID_ARGS' })
  await message.edit(uMsg.id, 'edited user')
  await message.edit(aMsg.id, 'edited ai')
  const state = { cart: [{ qty: 1 }] }
  await save.set('phone', state)
  state.cart[0].qty = 2
  assert.equal(save.get('phone').cart[0].qty, 1)
  save.get('phone').cart.pop()
  assert.equal(save.get('phone').cart.length, 1)
  const cyclic = {}
  cyclic.self = cyclic
  await assert.rejects(save.set('phone', cyclic), { code: 'INVALID_ARGS' })
  const switches = []
  chatSim.sdk.on('conversation:switch', (event) => switches.push([event, save.get('phone')?.cart[0].qty]))
  control.switchConversation('other')
  await assert.rejects(message.edit(uMsg.id, 'stale'), { code: 'INVALID_ARGS' })
  assert.equal(save.keys().length, 0)
  await save.set('phone', state)
  control.switchConversation('default')
  control.switchConversation('other')
  control.switchConversation()
  assert.deepEqual(switches, [[undefined, undefined], [undefined, 1], [undefined, 2], [undefined, undefined]])

  const thinSim = makeSim('thin-preview')
  await assert.rejects(() => thinSim.sdk.message.edit('sim-1', 'x'), (e) => e && e.code === 'NOT_SUPPORTED')
  await assert.rejects(() => thinSim.sdk.chrome.favorite(), (e) => e && e.code === 'NOT_SUPPORTED')
  await assert.rejects(() => thinSim.sdk.chrome.share(), (e) => e && e.code === 'NOT_SUPPORTED')
  await assert.rejects(() => thinSim.sdk.chrome.comments(), (e) => e && e.code === 'NOT_SUPPORTED')
  await assert.rejects(() => thinSim.sdk.chrome.back(), (e) => e && e.code === 'NOT_SUPPORTED')

  // validate.py accepts sdk.chrome.* with 0 errors and emits defensive WARNs for abc_vars / varSchema / unknown wb fields
  const validatePy = fileURLToPath(new URL('../lib/vendor/validate.py', import.meta.url))
  const pyCmd = process.platform === 'win32' ? ['py', ['-3', '-B']] : ['python3', ['-B']]
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-v13-'))
  try {
    const regexOk = path.join(tmp, 'ok.json')
    fs.writeFileSync(regexOk, JSON.stringify({
      chatVersion: 1, pageDepth: 2, statusbar: '', beginning: 'hello', personality: 'persona',
      regex_scripts: [{
        id: -1, scriptName: 'chrome-test', findRegex: '/(?!)/g',
        replaceString: '<script>window.__t = function(){ sdk.chrome.favorite(); sdk.chrome.share(); sdk.chrome.comments(); sdk.chrome.back(); };</script>'
      }]
    }))
    const rOk = spawnSync(pyCmd[0], [...pyCmd[1], validatePy, regexOk, '--type', 'regex', '--platform', 'mmdsandbox'], { encoding: 'utf8' })
    assert.equal(rOk.status, 0, rOk.stdout + rOk.stderr)
    assert.doesNotMatch(rOk.stdout, /未在契约中登记的 sdk 能力/)

    const regexWarn = path.join(tmp, 'warn.json')
    fs.writeFileSync(regexWarn, JSON.stringify({
      chatVersion: 1, pageDepth: 2, statusbar: '', beginning: 'hello', personality: 'persona',
      varSchema: { hp: { type: 'number' } },
      regex_scripts: [{
        id: -1, scriptName: 'touch-vars', findRegex: '/<abc_vars>([\\s\\S]*?)<\\/abc_vars>/g',
        replaceString: ''
      }]
    }))
    const rWarn = spawnSync(pyCmd[0], [...pyCmd[1], validatePy, regexWarn, '--type', 'regex', '--platform', 'mmdsandbox'], { encoding: 'utf8' })
    assert.match(rWarn.stdout, /varSchema/)
    assert.match(rWarn.stdout, /abc_vars/)

    const wbWarn = path.join(tmp, 'wb.json')
    fs.writeFileSync(wbWarn, JSON.stringify({
      entries: {
        '0': {
          uid: 0, key: '[]', keysecondary: '[]', comment: '状态条件测试', content: '测试内容',
          constant: true, order: 100, position: 0, disable: false, probability: '100.00', depth: 4, role: 0,
          varConditions: [{ key: 'hp', op: '>', value: 0 }]
        }
      }
    }))
    const rWb = spawnSync(pyCmd[0], [...pyCmd[1], validatePy, wbWarn, '--type', 'worldbook', '--platform', 'mmdsandbox'], { encoding: 'utf8' })
    assert.equal(rWb.status, 0, rWb.stdout + rWb.stderr)
    assert.match(rWb.stdout, /varConditions/)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('persona named tags like <NPC 名字：…>…</NPC> pass publishCheck without false positive', () => {
  const slug = 'npc-tag-card'
  initProject(root, { slug, name: 'NPC 标签卡' })
  publishSet(root, slug, {
    title: 'NPC 嵌套标签校验卡',
    intro: '【测试】验证带属性名的中文块标签不会误报未闭合。',
    partitions: ['同人', '情欲肉爱'],
    tags: ['自测'],
    origin: 'original'
  })
  writeProjectFile(root, slug, 'src/persona.txt', [
    '<世界观>',
    '甲'.repeat(1000),
    '</世界观>',
    '<NPC 名字：哆来咪·苏伊特>',
    '乙'.repeat(1200),
    '</NPC>'
  ].join('\n'))
  writeProjectFile(root, slug, 'src/beginning.txt', '开场白正文。' + '丙'.repeat(240))
  const chk = publishCheck(root, slug)
  assert.equal(chk.ok, true, JSON.stringify(chk.problems))
  assert.equal(chk.warnings, 0, JSON.stringify(chk.problems))
})

test('local cover upload validates magic bytes, feeds v2 PNG export and renders cover background in preview', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'local-cover-card'
  initProject(root, { slug, name: '本地封面卡', title: '初始名' })
  // Build once first
  const built = await buildProject(root, slug, {})
  assert.equal(built.errors, 0)

  // Invalid bytes rejected
  assert.throws(() => publishUploadCover(root, slug, { buffer: Buffer.from('not an image at all') }), /无法识别的图片格式/)

  // Use a real valid PNG produced by exportCard placeholder
  await exportCard(root, slug, {}, { format: 'v2-png' })
  const validPng = fs.readFileSync(artifactPath(root, slug, 'card-v2.png').file)
  const upPng = publishUploadCover(root, slug, { dataUrl: 'data:image/png;base64,' + validPng.toString('base64') })
  assert.equal(upPng.cover, 'src/cover.png')
  assert.equal(upPng.coverMime, 'image/png')
  assert.equal(publishCoverFile(root, slug).rel, 'src/cover.png')

  // v2 PNG export picks up local src/cover.png
  const expPng = await exportCard(root, slug, {}, { format: 'v2-png' })
  assert.equal(expPng.coverSource, 'project-cover')

  // Preview injects cover background, avatar, real publish.title, real role-intro & real openings
  publishSet(root, slug, {
    title: '春梦测试封面标题',
    intro: '这是一段真实作品简介内容',
    openings: ['先看侧边栏玩法说明', '直接开始第一夜剧情']
  })
  assert.throws(() => publishSet(root, slug, { openings: ['1', '2', '3', '4', '5', '6'] }), /开场选项最多 5 条/)

  const pv1 = await previewProject(root, slug, {})
  assert.equal(pv1.cached, false)
  const reads = []
  const read = fs.readFileSync
  try {
    fs.readFileSync = function (file, ...args) {
      if (['cover.png', 'preview-inner.html'].includes(path.basename(String(file)))) reads.push(file)
      return read(file, ...args)
    }
    assert.equal(previewInfo(root, slug).stale, false)
    assert.equal((await previewProject(root, slug, {})).cached, true)
  } finally {
    fs.readFileSync = read
  }
  assert.deepEqual(reads, [], 'cache hits must not load the cover or entire HTML')
  const innerHtml = fs.readFileSync(path.join(root, 'projects', slug, '.mmd', 'preview-inner.html'), 'utf8')
  assert.match(innerHtml, /background-repeat:repeat-x/)
  assert.match(innerHtml, /data:image\/png;base64,/)
  assert.match(innerHtml, /pano-title-avatar/)
  assert.match(innerHtml, /春梦测试封面标题/)
  assert.match(innerHtml, /这是一段真实作品简介内容/)
  assert.match(innerHtml, /先看侧边栏玩法说明/)
  assert.match(innerHtml, /直接开始第一夜剧情/)
  assert.doesNotMatch(innerHtml, /开场白示例一/)
  assert.match(innerHtml, /roleName/)

  // v2 export writes alternate_greetings from publish.openings & transcodes real GIF (frame 0) to static PNG
  const realGif1x1 = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
  await new Promise((resolve) => setTimeout(resolve, 25))
  const upGif = publishUploadCover(root, slug, { buffer: realGif1x1 })
  assert.equal(upGif.cover, 'src/cover.gif')
  assert.equal(fs.existsSync(path.join(root, 'projects', slug, 'src', 'cover.png')), false, '旧后缀封面应被自动清理')
  assert.equal(fs.existsSync(path.join(root, 'projects', slug, 'src', 'cover.gif')), true)
  const info = previewInfo(root, slug)
  assert.equal(info.sourceStale, false, '更换封面不应触发全量构建')
  assert.equal(info.stale, true, '更换封面应触发预览外壳重生成')

  const expGif = await exportCard(root, slug, {}, { format: 'all' })
  assert.equal(expGif.coverSource, 'project-cover-transcoded')
  assert.match(expGif.coverNote, /GIF/)
  assert.equal(expGif.summary.openingsCount, 2)
  const decoded = readCardPng(fs.readFileSync(artifactPath(root, slug, 'card-v2.png').file))
  assert.deepEqual(decoded.data.alternate_greetings, ['先看侧边栏玩法说明', '直接开始第一夜剧情'])
  const sheet = publishGet(root, slug).sheet
  assert.match(sheet, /【开场选项】\(2\/5/)
  assert.match(sheet, /1\. 先看侧边栏玩法说明/)
})


test('hostStyles presets cover host and persona variable names including auxiliary text', () => {
  const { standard, persona, remarks } = loadHostContract().inlineVars
  for (const preset of ['core', 'all']) {
    const css = renderHostStyleTemplate(preset)
    const validation = validateHostStyleCss(css, { strictHostOnly: true })
    assert.equal(validation.ok, true, JSON.stringify(validation.problems))
    for (const [name, keys] of [['model-setting', [...standard, ...remarks]], ['persona', persona]]) {
      const rule = css.split('}').find(block => block.split('{')[0].includes('[data-host="' + name + '"]') && block.includes('--'))
      for (const key of keys) {
        assert.match(rule, new RegExp(key + ': #[0-9a-f]+ !important;', 'i'), preset + ' ' + key)
        assert.ok(rule.includes(key + ':'), 'CSS custom properties are case sensitive')
      }
    }
    assert.doesNotMatch(css, /\{\{/)
  }
})

test('hostStyles scaffold (21 open roots), check gate, build sbk-host-css & inner preview popups', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'host-skin-card'
  initProject(root, { slug, name: '宿主换肤测试卡', accent: '#ff5588' })

  const cat = hostStyleCatalog()
  assert.equal(cat.ok, true)
  assert.equal(cat.totalRoots, 21)
  assert.equal(cat.roots.length, 21)
  assert.equal(cat.groups.reduce((sum, g) => sum + g.roots.length, 0), 21)
  assert.ok(cat.excluded.includes('recharge'))

  // Whitelist allows src/styles/*.css
  writeProjectFile(root, slug, 'src/styles/custom.css', '[data-host="summary"] { background: #101216; }\n')
  assert.match(readProjectFile(root, slug, 'src/styles/custom.css').content, /\[data-host="summary"\]/)

  // Scaffold full 21-root template and attach to sbk.config.json.hostStyles
  const scaf = hostStyleScaffold(root, slug, { preset: 'all', palette: { accent: '#ff5588' } })
  assert.equal(scaf.ok, true)
  assert.equal(scaf.enabled, true)
  assert.equal(scaf.validationOk, true, JSON.stringify(scaf.problems))
  assert.equal(scaf.styledRoots.length, 21, 'all 21 open roots should be styled')
  assert.match(scaf.css, /#ff5588/)

  // Build succeeds and emits sbk-host-css rule
  const built = await buildProject(root, slug, {})
  assert.equal(built.ok, true, JSON.stringify(built.problems))
  const regex = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  assert.ok(regex.regex_scripts.some((r) => String(r.scriptName).startsWith('sbk-host-css')), 'regex.json should include sbk-host-css rule')

  // Check passes with host-styles ok
  const chkOk = await checkProject(root, slug, {}, {})
  assert.equal(chkOk.ok, true, JSON.stringify(chkOk.problems))
  assert.ok(chkOk.checks.some((c) => c.code === 'host-styles' && c.level === 'ok' && c.message.includes('21 / 21')))

  // Preview inner HTML contains all 21 [data-host] popups, extracted host CSS, and __sbxHostPreview
  const pv = await previewProject(root, slug, {})
  assert.equal(pv.ok, true)
  const inner = fs.readFileSync(path.join(root, 'projects', slug, '.mmd', 'preview-inner.html'), 'utf8')
  assert.match(inner, /data-preview-host-style="1"/)
  assert.match(inner, /__sbxHostPreview/)
  assert.match(inner, /__sbxHostPreview=\{theme:theme,/)
  assert.doesNotMatch(inner, /__PREVIEW_PALETTES__/)
  assert.match(inner, /--model-setting-remark-color:#c5c5c5/)
  assert.match(inner, /"--model-setting-remark-color": "#5a6779"/)
  for (const r of cat.roots) {
    assert.ok(inner.includes('data-host="' + r.name + '"'), 'preview-inner.html missing data-host="' + r.name + '"')
  }

  // Strict validation rejects excluded roots, non-host CSS, url(), nesting
  const bad = validateHostStyleCss([
    '.bare { color: red; }',
    '[data-host="recharge"] { color: red; }',
    '[data-host="summary"] { background: url(https://a/b.png); }',
    '[data-host="models"] { .inner { color: #fff; } }'
  ].join('\n'), { strictHostOnly: true })
  assert.equal(bad.ok, false)
  assert.ok(bad.problems.some((p) => p.code === 'host-css-non-host'))
  assert.ok(bad.problems.some((p) => p.code === 'host-css-root'))
  assert.ok(bad.problems.some((p) => p.code === 'host-css-url'))
  assert.ok(bad.problems.some((p) => p.code === 'host-css-nesting'))

  // Saving invalid host CSS fails mmd_check
  hostStyleSet(root, slug, { css: '[data-host="login"] { color: red; }\n', enabled: true })
  const chkBad = await checkProject(root, slug, {}, {})
  assert.equal(chkBad.ok, false)
  assert.ok(chkBad.problems.some((p) => p.code === 'host-css-root' && p.origin === 'rules'))
})

test('hostStyles resolves the vendored parser next to build_sbk.py (packaged layout)', { skip: !PYTHON && 'python3 not available' }, () => {
  const python = pythonCommand()
  assert.ok(python, 'python command')
  const sourceVendor = path.dirname(fileURLToPath(new URL('../lib/vendor/build_sbk.py', import.meta.url)))
  // The npm package ships lib/vendor/ and no scripts/; keep the copy flat like the tarball.
  const vendor = path.join(root, 'packaged', 'lib', 'vendor')
  fs.rmSync(vendor, { recursive: true, force: true })
  fs.mkdirSync(path.join(vendor, 'sbk'), { recursive: true })
  fs.mkdirSync(path.join(vendor, 'fixtures', 'mmdsandbox'), { recursive: true })
  for (const name of ['build_sbk.py', 'sandbox_host_css.py']) {
    fs.copyFileSync(path.join(sourceVendor, name), path.join(vendor, name))
  }
  fs.copyFileSync(path.join(sourceVendor, 'sbk', 'theme.js'), path.join(vendor, 'sbk', 'theme.js'))
  fs.copyFileSync(path.join(sourceVendor, 'fixtures', 'mmdsandbox', 'host-contract.json'), path.join(vendor, 'fixtures', 'mmdsandbox', 'host-contract.json'))

  const roots = hostStyleCatalog().roots
  assert.equal(roots.length, 21)
  const cssFile = path.join(root, 'packaged-host.css')
  fs.writeFileSync(cssFile, roots.map((r, index) => '[data-host="' + r.name + '"] { background: #' + (0x101010 + index).toString(16).padStart(6, '0') + '; }').join('\n') + '\n')

  const probeFile = path.join(root, 'packaged-host-probe.py')
  fs.writeFileSync(probeFile, [
    'import importlib.util, json, sys',
    'from pathlib import Path',
    'vendor = Path(sys.argv[1])',
    "spec = importlib.util.spec_from_file_location('build_sbk_probe', vendor / 'build_sbk.py')",
    'mod = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(mod)',
    'class D:',
    '    def __init__(self):',
    '        self.blocked = []',
    '        self.errors = []',
    '    def block(self, where, msg):',
    '        self.blocked.append([where, msg])',
    '    def err(self, where, msg):',
    '        self.errors.append([where, msg])',
    'd = D()',
    'loaded = mod.load_host_styles([sys.argv[2]], Path(sys.argv[2]).parent, d)',
    "print(json.dumps({'blocked': d.blocked, 'errors': d.errors, 'loaded': len(loaded)}))"
  ].join('\n'))
  const runResult = spawnSync(python.cmd, [...python.args, probeFile, vendor, cssFile], {
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
  })
  assert.equal(runResult.status, 0, (runResult.stderr || '') + (runResult.stdout || ''))
  const parsed = JSON.parse(runResult.stdout.trim())
  assert.deepEqual(parsed.blocked, [])
  assert.deepEqual(parsed.errors, [])
  assert.equal(parsed.loaded, 21)
})


test('Phase 2 tool outputs are compact by default, support verbose, add asset put/delete & worldbook budget fields, and normalize domain errors', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'tool-compact-card'
  initProject(root, { slug, name: '工具精简测试卡' })
  const defs = new Map()
  registerTools({
    tools: { register(def) { defs.set(def.name, def); return () => {} } },
    effect() { return () => {} }
  }, {})
  const exec = { agent: { cwd: root } }
  const call = (name, args) => defs.get(name).execute(args, exec)

  // Compact render produces single-line JSON without 2-space indent bloat
  const rendered = defs.get('mmd_project').output.render({}, { ok: true, a: 1 })
  assert.equal(rendered[0].text, '{"ok":true,"a":1}')

  // Unified domain error envelope (schema validation still throws, runtime domain error returns { ok: false, code, message })
  const missingProj = await call('mmd_project', { action: 'inspect', slug: 'no-such-slug' })
  assert.equal(missingProj.ok, false)
  assert.equal(missingProj.tool, 'mmd_project')
  assert.equal(missingProj.code, 'not-found')
  assert.ok(missingProj.hint)

  // mmd_asset put / list (data URL summarized) / groups_set (no full artwork echo) / delete
  const dataImg = 'data:image/png;base64,' + 'A'.repeat(256)
  const put1 = await call('mmd_asset', { slug, action: 'put', name: '立绘1', src: dataImg, tags: ['女主'] })
  assert.equal(put1.ok, true)
  assert.equal(put1.operation, 'created')
  assert.equal(put1.asset.isDataUrl, true)
  assert.ok(put1.asset.src.length < 80)

  const listCompact = await call('mmd_asset', { slug, action: 'list' })
  assert.equal(listCompact.ok, true)
  assert.equal(listCompact.total, 1)
  assert.equal(listCompact.assets[0].isDataUrl, true)
  assert.ok(listCompact.assets[0].src.length < 80)

  const listVerbose = await call('mmd_asset', { slug, action: 'list', verbose: true })
  assert.equal(listVerbose.assets[0].src, dataImg)

  const grpRes = await call('mmd_asset', { slug, action: 'groups_set', groups: [{ key: 'main', items: ['立绘1'] }] })
  assert.equal(grpRes.ok, true)
  assert.equal('artwork' in grpRes, false, 'compact groups_set must not echo full artwork.items')

  const delRes = await call('mmd_asset', { slug, action: 'delete', name: '立绘1' })
  assert.equal(delRes.ok, true)
  assert.equal(delRes.deleted, '立绘1')
  assert.equal(delRes.total, 0)

  // mmd_worldbook put (no long content echo) & summary (includes disable, probability, constantChars)
  const wbPut = await call('mmd_worldbook', {
    slug, action: 'put', comment: '核心设定',
    entry: { constant: true, disable: false, probability: '100.00', content: '<核心设定>' + '甲'.repeat(120) + '</核心设定>' }
  })
  assert.equal(wbPut.ok, true)
  assert.equal('entry' in wbPut, false)
  assert.equal(wbPut.chars, 133)

  const wbSummary = await call('mmd_worldbook', { slug, action: 'summary' })
  assert.equal(wbSummary.ok, true)
  const coreEntry = wbSummary.entries.find((e) => e.comment === '核心设定')
  assert.equal(coreEntry.disable, false)
  assert.equal(coreEntry.probability, '100.00')
  assert.equal(coreEntry.countsTowardFixedTransmission, true)
  assert.ok(wbSummary.constantChars >= 131)

  // mmd_publish get omits 53-partition catalog & sheet by default
  const pubGet = await call('mmd_publish', { slug, action: 'get' })
  assert.equal(pubGet.ok, true)
  assert.equal('catalog' in pubGet, false)
  assert.equal('sheet' in pubGet, false)

  // mmd_build & mmd_check compact vs verbose
  const bCompact = await call('mmd_build', { slug })
  assert.equal(bCompact.ok, true)
  assert.equal('log' in bCompact, false)
  assert.equal('stderr' in bCompact, false)
  assert.equal('errorMessages' in bCompact, false)
  assert.equal('hashes' in (bCompact.runtime || {}), false)

  const bVerbose = await call('mmd_build', { slug, verbose: true })
  assert.equal(bVerbose.ok, true)
  assert.equal(typeof bVerbose.log, 'string')
  assert.ok(bVerbose.runtime && bVerbose.runtime.hashes)

  const cCompact = await call('mmd_check', { slug })
  assert.equal(cCompact.ok, true)
  assert.equal('checks' in cCompact, false)
  const cVerbose = await call('mmd_check', { slug, verbose: true })
  assert.ok(Array.isArray(cVerbose.checks) && cVerbose.checks.length > 0)

  // mmd_project inspect strips writeWhitelist / host paths / duplicate assetCount
  const insp = await call('mmd_project', { slug, action: 'inspect' })
  assert.equal('writeWhitelist' in insp, false)
  assert.equal('root' in insp, false)
  assert.equal('dir' in insp, false)
  assert.equal('assetCount' in insp, false)
  assert.ok(insp.artwork && typeof insp.artwork.count === 'number')

  // mmd_project test_rule compact preview vs includeReplaced
  const trCompact = await call('mmd_project', { slug, action: 'test_rule', name: 'mmd-snap', text: '[状态]\n时间: 夜\n[/状态]' })
  assert.equal(trCompact.ok, true)
  assert.equal('replaced' in trCompact, false)
  assert.equal(typeof trCompact.replacedPreview, 'string')
  const trFull = await call('mmd_project', { slug, action: 'test_rule', name: 'mmd-snap', text: '[状态]\n时间: 夜\n[/状态]', includeReplaced: true })
  assert.equal(typeof trFull.replaced, 'string')

  // mmd_content summary drops 3x duplication
  await call('mmd_content', {
    slug, action: 'schema_set',
    schema: { version: 1, types: { npc: { label: 'NPC', fields: [{ key: 'name', label: '名', type: 'text' }] } }, collections: { npcs: { label: '角色', type: 'npc' } } }
  })
  const cSum = await call('mmd_content', { slug, action: 'summary' })
  assert.equal(cSum.ok, true)
  assert.equal('counts' in cSum, false)
  assert.equal('roles' in cSum, false)
  assert.equal(cSum.records, 0)
  assert.equal(cSum.collections.length, 1)
})


test('Phase 3 SBK declarative modes.choices, components auto-assembly, and extended HUD schema pass build & check', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'sbk-phase3-card'
  initProject(root, { slug, name: 'SBK 增强卡' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.assets = 'auto'
  cfg.modes = { status: true, chrome: true, pinned: false, choices: true }
  cfg.choices = { tag: '选项', title: '下一步行动', layout: 'grid', sendMode: 'draft', collapsible: true }
  cfg.schema = {
    title: '角色状态',
    collapsible: true,
    fields: [
      { key: '好感', type: 'bar', tone: 'love' },
      { key: '羁绊', type: 'rating', max: 5, icon: 'heart', tone: 'love' },
      { key: '行动点', type: 'meter', max: 4, tone: 'sp' },
      { key: '秘密备忘', type: 'detail' }
    ]
  }
  cfg.components = {
    codex: {
      searchable: true,
      filterable: true,
      tab: { icon: 'book', label: '角色图鉴' },
      entries: [
        { id: 'c1', name: '林栖', desc: '便利店夜班店员', tags: ['主要'], detail: '雨夜总留着一盏暖灯。' },
        { id: 'c2', name: '黑猫', locked: true, lockedHint: '雨停后解锁' }
      ]
    },
    map: {
      title: '街区总图',
      tab: { icon: 'map', label: '地图' },
      src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="%23222"/></svg>',
      marks: [
        { name: '便利店', x: 30, y: 40, icon: '店', desc: '暖光玻璃窗', map: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="%23334"/></svg>', marks: [{ name: '收银台', x: 50, y: 50, icon: '台' }] }
      ]
    },
    inject: {
      tab: { icon: 'chat', label: '快捷注入' },
      presets: [{ label: '第三人称', text: '（请保持第三人称细腻描写）' }]
    }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')
  writeProjectFile(root, slug, 'src/beginning.txt', [
    '雨滴敲打着便利店的玻璃窗。',
    '[状态]',
    '好感: 68/100 (+5)',
    '羁绊: 3/5',
    '行动点: 2/4',
    '秘密备忘: 她悄悄把热可可留到了最后。',
    '[/状态]',
    '[选项]',
    'A|接过热可可|我接过热可可向她道谢|温柔',
    'B|转身离开|我收起伞准备离开便利店|冷淡',
    '[/选项]'
  ].join('\n'))

  const built = await buildProject(root, slug, {})
  assert.equal(built.ok, true, JSON.stringify(built.problems))
  assert.ok(built.runtime.bundled.includes('ui-choices.js'))
  assert.ok(built.runtime.bundled.includes('ui-feedback.js'))
  assert.ok(built.runtime.bundled.includes('ui-codex.js'))
  assert.ok(built.runtime.bundled.includes('ui-map.js'))
  assert.ok(built.runtime.bundled.includes('ui-inject.js'))

  const regex = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  assert.ok(regex.regex_scripts.some((r) => r.scriptName === 'sbk-choices'), 'build should auto-emit sbk-choices shell rule')
  for (const r of regex.regex_scripts) {
    assert.ok(String(r.replaceString || '').length <= 18000, r.scriptName + ' exceeded 18000')
  }

  const checked = await checkProject(root, slug, {}, {})
  assert.equal(checked.ok, true, JSON.stringify(checked.problems))
})

test('bulk asset/worldbook tools, put_rule/delete_rule/write, and {{assetGroup}}/{{assetTag}} pool expansion work end-to-end', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'oneshot-pool-card'
  initProject(root, { slug, name: '大世界实测' })
  const defs = []
  const ctx = { tools: { register(def) { defs.push(def); return () => {} } }, effect() {} }
  registerTools(ctx, { root })
  const call = (name, args) => defs.find((d) => d.name === name).execute(args, {})

  // 1. mmd_project write persona/beginning + read sbk_config
  const wp = await call('mmd_project', { slug, action: 'write', file: 'persona', text: '<角色设定 名字：林夕>\n核心设定内容。\n</角色设定>' })
  assert.equal(wp.ok, true)
  assert.equal(wp.withinLimit, true)
  const wbReadCfg = await call('mmd_project', { slug, action: 'read', file: 'sbk_config' })
  assert.equal(wbReadCfg.ok, true)
  assert.ok(wbReadCfg.text.includes('"sceneRules"'))

  // 2. mmd_asset put_many with explicit portrait group
  const bulkAssets = await call('mmd_asset', {
    slug,
    action: 'put_many',
    items: [
      { name: 'NPC立绘01', src: 'https://example.com/npc1.png', tags: ['NPC立绘', '御姐'], note: '职场白领' },
      { name: 'NPC立绘02', src: 'https://example.com/npc2.png', tags: ['NPC立绘', '甜美'], note: '咖啡师</script>' }
    ],
    group: { key: 'npc-portraits', label: 'NPC立绘池' }
  })
  assert.equal(bulkAssets.ok, true)
  assert.equal(bulkAssets.created, 2)
  assert.equal(bulkAssets.group.key, 'npc-portraits')
  assert.deepEqual(bulkAssets.group.items, ['NPC立绘01', 'NPC立绘02'])

  // 3. mmd_worldbook put_many with instant constantChars budget
  const bulkWb = await call('mmd_worldbook', {
    slug,
    action: 'put_many',
    entries: [
      { comment: '世界观总纲', content: '<世界观总纲>' + '世'.repeat(100) + '</世界观总纲>', constant: true },
      { comment: 'Mod规则库', content: '<Mod规则库>可切换底层规则。</Mod规则库>', constant: false, key: '["Mod","规则"]' }
    ]
  })
  assert.equal(bulkWb.ok, true)
  assert.equal(bulkWb.created, 2)
  assert.ok(bulkWb.constantChars >= 113)

  // 4. mmd_project put_rule (external @file:) using {{assetGroup}}, {{assetGroup?}}, {{assetTag}}
  const broken = await call('mmd_project', {
    slug, action: 'put_rule', name: 'bad-js', findRegex: '/bad-js/', replaceString: '<script>const = 1;</script>'
  })
  assert.equal(broken.ok, false)
  assert.equal(broken.code, 'validation-failed')

  const added = await call('mmd_project', {
    slug,
    action: 'put_rule',
    name: 'npc-pool',
    findRegex: '/npc-pool/',
    external: true,
    replaceString: '<script>(function(){window.__POOL__={{assetGroup:npc-portraits}};window.__OPT__={{assetGroup?:not-yet}};window.__TAG__={{assetTag:NPC立绘}};})();</script>'
  })
  assert.equal(added.ok, true)
  assert.equal(added.operation, 'created')
  assert.equal(added.source, 'file')
  assert.equal(added.file, 'src/rules/npc-pool.js')

  const tempRule = await call('mmd_project', {
    slug, action: 'put_rule', name: 'temp-rule', findRegex: '/temp-rule/', replaceString: '<style>.x{color:red}</style>'
  })
  assert.equal(tempRule.ok, true)
  const deleted = await call('mmd_project', { slug, action: 'delete_rule', name: 'temp-rule' })
  assert.equal(deleted.ok, true)
  assert.equal(deleted.deleted, 'temp-rule')

  // 5. build & check expand pools safely (escaping </script> inside note!)
  const built = await buildProject(root, slug, {})
  assert.equal(built.ok, true, JSON.stringify(built.problems))
  const regex = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  const poolRule = regex.regex_scripts.find((r) => r.scriptName === 'npc-pool')
  assert.ok(poolRule, 'npc-pool rule should exist in regex.json')
  assert.ok(poolRule.replaceString.includes('https://example.com/npc1.png'))
  assert.ok(poolRule.replaceString.includes('window.__OPT__=[]'))
  assert.ok(poolRule.replaceString.includes('咖啡师<\\/script>'), 'inline pool JSON must escape </script>')

  const checked = await checkProject(root, slug, {}, {})
  assert.equal(checked.ok, true, JSON.stringify(checked.problems))
})

test('registerSkills exposes Base directory and standard references/ on demand', async () => {
  const { registerSkills } = await import('../lib/skills.mjs')
  let providerFactory = null
  registerSkills({
    effect(fn) { fn() },
    skills: { registerProvider(factory) { providerFactory = factory } }
  })
  assert.equal(typeof providerFactory, 'function')
  const provider = providerFactory()
  const list = await provider.list()
  assert.equal(list.length, 1)
  assert.equal(list[0].name, 'mmd-sandbox-dev')
  assert.equal(list[0].resourceBase.kind, 'directory')
  assert.ok(fs.existsSync(path.join(list[0].resourceBase.path, 'references', 'platform.md')))

  const got = await provider.get(list[0])
  assert.ok(got && typeof got.content === 'string')
  const expectedBase = list[0].resourceBase.path.replace(/\\/g, '/')
  assert.ok(got.content.startsWith('Base directory for this skill: ' + expectedBase + '\n'))
  assert.ok(got.content.includes('References: ' + expectedBase + '/references/\n'))
  assert.ok(got.content.includes('references/creation.md'))
  assert.ok(got.content.includes('references/compliance.md'))
})

test('worldbook put/put_many normalizes keys/secondary_keys aliases without leaking unknown fields', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'wb-alias-norm-card'
  initProject(root, { slug, name: '世界书键名归一卡' })
  const defs = []
  const ctx = { tools: { register(def) { defs.push(def); return () => {} } }, effect() {} }
  registerTools(ctx, { root })
  const call = (name, args) => defs.find((d) => d.name === name).execute(args, {})

  const batch = await call('mmd_worldbook', {
    slug,
    action: 'put_many',
    entries: [
      { comment: '绿灯数组', content: '<绿灯数组>内容。</绿灯数组>', constant: false, keys: ['地铁', '早高峰'], secondary_keys: ['通勤'] },
      { comment: '绿灯逗号', content: '<绿灯逗号>内容。</绿灯逗号>', constant: false, keys: '咖啡馆,雨夜' }
    ]
  })
  assert.equal(batch.ok, true)

  const single = await call('mmd_worldbook', {
    slug,
    action: 'put',
    comment: '单条归一',
    entry: { content: '<单条归一>内容。</单条归一>', constant: false, keys: ['学校'], secondaryKeys: ['操场'] }
  })
  assert.equal(single.ok, true)

  const wb = JSON.parse(fs.readFileSync(path.join(root, 'projects', slug, 'src', 'worldbook.json'), 'utf8'))
  const byComment = Object.fromEntries(Object.values(wb.entries).map((e) => [e.comment, e]))
  assert.equal(byComment['绿灯数组'].key, '["地铁","早高峰"]')
  assert.equal(byComment['绿灯数组'].keysecondary, '["通勤"]')
  assert.equal(Object.hasOwn(byComment['绿灯数组'], 'keys'), false)
  assert.equal(Object.hasOwn(byComment['绿灯数组'], 'secondary_keys'), false)
  assert.equal(byComment['绿灯逗号'].key, '["咖啡馆","雨夜"]')
  assert.equal(byComment['单条归一'].key, '["学校"]')
  assert.equal(byComment['单条归一'].keysecondary, '["操场"]')
  assert.equal(Object.hasOwn(byComment['单条归一'], 'keys'), false)
  assert.equal(Object.hasOwn(byComment['单条归一'], 'secondaryKeys'), false)

  const checked = await checkProject(root, slug, {}, { build: true })
  assert.equal(checked.ok, true, JSON.stringify(checked.problems))
  const aliasWarn = (checked.problems || []).filter((p) => /未知扩展字段.*keys|secondary_keys/i.test(String(p.message || '')))
  assert.equal(aliasWarn.length, 0, JSON.stringify(aliasWarn))
})

test('mmd_project put_rule supports index/before/after deterministic ordering and validates conflicts', async () => {
  const slug = 'rule-order-card'
  initProject(root, { slug, name: '规则排序卡' })
  const defs = []
  const ctx = { tools: { register(def) { defs.push(def); return () => {} } }, effect() {} }
  registerTools(ctx, { root })
  const call = (name, args) => defs.find((d) => d.name === name).execute(args, {})
  const names = async () => (await call('mmd_project', { slug, action: 'rules' })).rules.map((r) => r.scriptName)

  const r1 = await call('mmd_project', { slug, action: 'put_rule', name: 'r-panel', findRegex: '/r-panel/', replaceString: '<script>window.__P=1;</script>' })
  assert.equal(r1.ok, true)
  const r2 = await call('mmd_project', { slug, action: 'put_rule', name: 'r-core', findRegex: '/r-core/', replaceString: '<script>window.__C=1;</script>', before: 'r-panel' })
  assert.equal(r2.ok, true)
  const r3 = await call('mmd_project', { slug, action: 'put_rule', name: 'r-mid', findRegex: '/r-mid/', replaceString: '<script>window.__M=1;</script>', after: 'r-core' })
  assert.equal(r3.ok, true)
  const list1 = await names()
  assert.ok(list1.indexOf('r-core') < list1.indexOf('r-mid'))
  assert.ok(list1.indexOf('r-mid') < list1.indexOf('r-panel'))

  // Reorder existing rule via index=0
  const moved = await call('mmd_project', { slug, action: 'put_rule', name: 'r-panel', replaceString: '<script>window.__P=2;</script>', index: 0 })
  assert.equal(moved.ok, true)
  assert.equal(moved.index, 0)
  assert.equal((await names())[0], 'r-panel')

  // Reject conflicting positioning params and missing target
  const conflict = await call('mmd_project', { slug, action: 'put_rule', name: 'r-bad', findRegex: '/r-bad/', replaceString: '<style>.a{}</style>', before: 'r-core', after: 'r-mid' })
  assert.equal(conflict.ok, false)
  const missing = await call('mmd_project', { slug, action: 'put_rule', name: 'r-bad2', findRegex: '/r-bad2/', replaceString: '<style>.a{}</style>', before: 'no-such-rule' })
  assert.equal(missing.ok, false)
})

test('build_sbk validates components/choices/schema statically and flags typos & unknown keys', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'sbk-schema-validate-card'
  initProject(root, { slug, name: '组件校验卡' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const baseCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))

  // 1) Typos & missing required fields must fail build loudly with clear legal-key hints
  const bad = JSON.parse(JSON.stringify(baseCfg))
  bad.assets = 'auto'
  bad.modes = { status: true, chrome: true, pinned: false, choices: true }
  bad.choices = { mode: 'confirm', layout: 'grid' }
  bad.schema = { skin: 'nonexistent-skin', collapsible: true }
  bad.components = {
    npcs: { initial: [] },
    wizard: { splash: { ms: 2000 }, steps: [] },
    roster: { npcs: [{ name: '小雪' }] },
    codex: { items: [{ name: '条目' }] },
    map: { kind: 'image', markers: [{ name: '起点', x: 50, y: 50 }] },
    mods: { items: [] }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(bad, null, 2) + '\n')
  let caught = null
  try {
    await buildProject(root, slug, {})
  } catch (err) {
    caught = err
  }
  assert.ok(caught, 'buildProject should reject invalid components/choices/schema')
  const msgs = (caught.problems || []).map((p) => String(p.message || '')).join('\n')
  assert.match(msgs, /sendMode/)
  assert.match(msgs, /schema\.skin/)
  assert.match(msgs, /未知组件键.*npcs.*roster/)
  assert.match(msgs, /ms.*duration/)
  assert.match(msgs, /steps 必须是非空数组/)
  assert.match(msgs, /npcs.*initial/)
  assert.match(msgs, /items.*entries/)
  assert.match(msgs, /markers.*marks/)

  // 2) Benign unknown extra key produces WARN (with legal keys) without silently disappearing
  const warnCfg = JSON.parse(JSON.stringify(baseCfg))
  warnCfg.assets = 'auto'
  warnCfg.components = {
    mods: {
      extraAuthorNote: 'x',
      items: [{ id: 'a', label: 'A', desc: '说明' }]
    }
  }
  fs.writeFileSync(cfgPath, JSON.stringify(warnCfg, null, 2) + '\n')
  const warnBuild = await buildProject(root, slug, {})
  assert.equal(warnBuild.ok, true, JSON.stringify(warnBuild.problems))
  assert.ok((warnBuild.problems || []).some((p) => p.level === 'warning' && /extraAuthorNote/.test(String(p.message || ''))), JSON.stringify(warnBuild.problems))

  // 3) Unified references/sbk.md (with field-level contracts) and references/custom-ui.md exist and are linked from SKILL.md
  const sbkRefPath = fileURLToPath(new URL('../lib/skills/mmd-sandbox-dev/references/sbk.md', import.meta.url))
  const customRefPath = fileURLToPath(new URL('../lib/skills/mmd-sandbox-dev/references/custom-ui.md', import.meta.url))
  const skillPath = fileURLToPath(new URL('../lib/skills/mmd-sandbox-dev/SKILL.md', import.meta.url))
  assert.ok(fs.existsSync(sbkRefPath))
  assert.ok(fs.existsSync(customRefPath))
  const sbkDoc = fs.readFileSync(sbkRefPath, 'utf8')
  assert.match(sbkDoc, /components\.wizard/)
  assert.match(sbkDoc, /components\.roster/)
  assert.match(sbkDoc, /components\.inject/)
  assert.match(fs.readFileSync(skillPath, 'utf8'), /references\/custom-ui\.md/)
})

test('assetGroup optional mode returns empty group fallback and still rejects empty keys', async () => {
  const src = path.join(root, 'group-opt-src')
  fs.mkdirSync(src, { recursive: true })
  fs.writeFileSync(path.join(src, 'opt.mjs'), [
    'export default function render({ helpers }) {',
    '  return JSON.stringify({',
    '    missingOpts: helpers.assetGroup("not-ready", { optional: true }),',
    '    missingAlias: helpers.assetGroupOptional("not-ready"),',
    '    presentAlias: helpers.assetGroupOptional("cast")',
    '  })',
    '}'
  ].join('\n'))
  fs.writeFileSync(path.join(src, 'empty-opt.mjs'), 'export default ({ helpers }) => JSON.stringify(helpers.assetGroup(" ", { optional: true }))\n')
  const assets = new Map([
    ['雨巷', { name: '雨巷', src: 'https://example.com/rain.jpg', type: 'image', tags: ['人物'] }]
  ])
  const options = {
    assets,
    assetGroups: [{ key: 'cast', label: '主演', items: ['雨巷'], default: '雨巷' }]
  }
  const out = await renderViews(src, { version: 1, views: { opt: 'opt.mjs' } }, { collections: {}, singletons: {} }, options)
  const parsed = JSON.parse(out.opt)
  assert.deepEqual(parsed.missingOpts, { key: 'not-ready', label: 'not-ready', items: [], default: null })
  assert.deepEqual(parsed.missingAlias, { key: 'not-ready', label: 'not-ready', items: [], default: null })
  assert.equal(parsed.presentAlias.key, 'cast')
  assert.equal(parsed.presentAlias.items.length, 1)
  assert.equal(parsed.presentAlias.default.name, '雨巷')
  await assert.rejects(renderViews(src, { version: 1, views: { bad: 'empty-opt.mjs' } }, { collections: {}, singletons: {} }, options), /需要资产组 key/)
})

test('ruleSizes 18k headroom, compact pruned count, and token/view/inject wiring checks work across tools', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'feedback-metrics-card'
  initProject(root, { slug, name: '指标与一致性卡' })
  const dir = path.join(root, 'projects', slug)
  const cfgPath = path.join(dir, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.assets = 'auto'
  cfg.statusbar = '{{hud}}{{user}}{{char}}{{random:晴::雨}}{{orphan-panel}}'
  const bigCss = '<style>.near-limit{content:"' + 'a'.repeat(15600) + '";}</style>'
  cfg.sceneRules.push({ scriptName: 'big-style', findRegex: '/big-style-marker/', replaceString: bigCss })
  const bigJs = '<script>\n' + Array.from({ length: 25 }, (_, i) => 'function part' + i + '() {\n  var s = "' + 'x'.repeat(600) + '";\n  return s;\n}').join('\n') + '\n</script>'
  cfg.sceneRules.push({ scriptName: 'big-js', findRegex: '/big-js-marker/', replaceString: bigJs })
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  writeProjectFile(root, slug, 'src/views/used.mjs', 'export default () => \'<div class="sbk-snap sbk-card sbk-pre sbk-snap--raw">$1</div>\'\n')
  writeProjectFile(root, slug, 'src/views/orphan.mjs', 'export default () => "<div>orphan</div>"\n')
  contentSchemaSet(root, slug, {
    version: 1,
    singletons: { guide: { label: '说明', fields: [{ key: 'intro', label: '引子', type: 'text' }] } },
    views: { used: 'views/used.mjs', orphan: 'views/orphan.mjs' },
    inject: [
      { rule: 'mmd-snap', view: 'used' },
      { rule: 'mmd-snap', view: 'used' }
    ]
  })

  const defs = new Map()
  const ctx = { tools: { register(def) { defs.set(def.name, def); return () => {} } }, effect() {} }
  registerTools(ctx, { root })
  const call = (name, args) => defs.get(name).execute(args, {})

  const listed = await call('mmd_project', { slug, action: 'rules' })
  assert.equal(listed.ok, true)
  const bigListed = listed.rules.find((r) => r.scriptName === 'big-style')
  assert.equal(bigListed.limit, 18000)
  assert.equal(bigListed.remaining, 18000 - bigListed.bytes)

  const bCompact = await call('mmd_build', { slug })
  assert.equal(bCompact.ok, true, JSON.stringify(bCompact.problems))
  assert.equal(bCompact.ruleSizes.limit, 18000)
  assert.ok(bCompact.ruleSizes.max && bCompact.ruleSizes.max.chars > 0)
  assert.ok(bCompact.ruleSizes.nearLimit.some((r) => r.scriptName === 'big-style'))
  assert.ok(Array.isArray(bCompact.ruleSizes.top) && bCompact.ruleSizes.top.length <= 10)
  assert.equal('rules' in bCompact.ruleSizes, false)
  assert.equal(bCompact.ruleSizes.statusbar.limit, 200)
  assert.equal(bCompact.ruleSizes.statusbar.placeholders, 5)
  assert.equal(bCompact.ruleSizes.statusbar.remaining, 200 - bCompact.ruleSizes.statusbar.chars)
  const bigJsRule = bCompact.ruleSizes.nearLimit.find((r) => r.scriptName === 'big-js')
  assert.ok(bigJsRule && Array.isArray(bigJsRule.topLevel) && bigJsRule.topLevel.length > 0, JSON.stringify(bCompact.ruleSizes.nearLimit))
  assert.ok(bigJsRule.topLevel.every((item) => typeof item.name === 'string' && item.name.startsWith('part') && item.chars > 0))
  assert.equal(typeof bCompact.runtime.pruned, 'number')
  assert.ok(bCompact.problems.some((p) => p.code === 'statusbar-token-unmatched' && p.message.includes('{{orphan-panel}}')), JSON.stringify(bCompact.problems))
  assert.equal(bCompact.problems.some((p) => p.code === 'statusbar-token-unmatched' && /\{\{(user|char|hud|random:)/.test(p.message)), false)
  assert.ok(bCompact.problems.some((p) => p.code === 'content-view-unused' && p.message.includes('orphan')), JSON.stringify(bCompact.problems))
  assert.ok(bCompact.problems.some((p) => p.code === 'content-inject-duplicate' && p.rule === 'mmd-snap'), JSON.stringify(bCompact.problems))

  const bVerbose = await call('mmd_build', { slug, verbose: true })
  assert.equal(bVerbose.ok, true)
  assert.ok(Array.isArray(bVerbose.ruleSizes.rules) && bVerbose.ruleSizes.rules.length === bCompact.ruleSizes.total)
  assert.ok(Array.isArray(bVerbose.runtime.pruned))

  const cCompact = await call('mmd_check', { slug })
  assert.equal(cCompact.ok, true)
  assert.ok(cCompact.ruleSizes && Array.isArray(cCompact.ruleSizes.top))
  assert.equal(cCompact.problems.filter((p) => p.code === 'statusbar-token-unmatched').length, 1)
  assert.equal(cCompact.problems.filter((p) => p.code === 'content-view-unused').length, 1)
  assert.equal(cCompact.problems.filter((p) => p.code === 'content-inject-duplicate').length, 1)

  const cVerbose = await call('mmd_check', { slug, verbose: true })
  const sizeRow = cVerbose.checks.find((c) => c.code === 'rule-size')
  assert.ok(sizeRow && sizeRow.message.includes('18000') && sizeRow.message.includes('余量'))

  const insp = await call('mmd_project', { slug, action: 'inspect' })
  assert.equal(typeof insp.runtime.pruned, 'number')

  // Over-18k build failure still surfaces ruleSizes identifying the offending rule
  const overCss = '<style>.too-big{content:"' + 'b'.repeat(18100) + '";}</style>'
  const putOver = await call('mmd_project', { slug, action: 'put_rule', name: 'over-18k', findRegex: '/over-18k/', replaceString: overCss })
  assert.equal(putOver.ok, true)
  assert.ok(putOver.remaining < 0)
  const failBuild = await call('mmd_build', { slug })
  assert.equal(failBuild.ok, false)
  assert.ok(failBuild.ruleSizes && failBuild.ruleSizes.max.scriptName === 'over-18k')
  assert.ok(failBuild.ruleSizes.max.remaining < 0)
})

test('mmd_ui_test tool wrapper uses compact output by default and syncs .mmd/test/latest/', async (t) => {
  const { findBrowser } = await import('../lib/test/browser.mjs')
  if (!PYTHON || !findBrowser() || typeof WebSocket !== 'function') {
    t.skip('Python, Chromium/Edge, or Node >=22 WebSocket not available')
    return
  }
  const http = await import('node:http')
  const { registerWeb } = await import('../lib/web/server.mjs')
  const slug = 'ui-tool-latest-card'
  initProject(root, { slug, name: 'UI 工具封装卡' })

  let handler = null
  const defs = new Map()
  const ctx = {
    webServer: { register(route) { handler = route.handler; return () => {} } },
    tools: { register(def) { defs.set(def.name, def); return () => {} } },
    effect(fn) { return fn() },
    get() { return null }
  }
  const web = registerWeb(ctx, { root })
  const server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  registerTools(ctx, { root }, { web })
  const call = (name, args) => defs.get(name).execute(args, {})

  try {
    const built = await call('mmd_build', { slug })
    assert.equal(built.ok, true, JSON.stringify(built.problems))
    // DSH exports DSH_WEB_URL (the live GUI). Pin this harness origin on every
    // call so a missing baseUrl cannot resolve to a different server.
    const baseUrl = 'http://127.0.0.1:' + port
    const compact = await call('mmd_ui_test', { slug, baseUrl })
    assert.equal(compact.ok, true, JSON.stringify(compact.failures))
    assert.equal('console' in compact, false, 'compact mmd_ui_test omits redundant console object')
    assert.equal('browser' in compact, false, 'compact mmd_ui_test omits browser path')
    assert.ok(compact.latestDir && compact.latestDir.endsWith(path.join('.mmd', 'test', 'latest')))
    assert.ok(fs.existsSync(path.join(compact.latestDir, 'smoke.png')))

    const full = await call('mmd_ui_test', { slug, verbose: true, baseUrl })
    assert.equal(full.ok, true, JSON.stringify(full.failures))
    assert.ok(full.console && full.console.counts)
    assert.ok(full.browser && full.browser.name)
    assert.ok(fs.existsSync(path.join(full.latestDir, 'smoke.png')))

    // latest accumulates: a later no-screenshot run must not wipe earlier images.
    const shotRun = await call('mmd_ui_test', {
      slug, baseUrl,
      plan: { steps: [{ waitFor: '.mmd-preview-root' }, { screenshot: 'latest-keep.png' }] }
    })
    assert.equal(shotRun.ok, true, JSON.stringify(shotRun.failures))
    assert.ok(shotRun.latestFiles.includes('latest-keep.png'))
    const noShotRun = await call('mmd_ui_test', {
      slug, baseUrl,
      plan: { steps: [{ waitFor: '.mmd-preview-root' }] }
    })
    assert.equal(noShotRun.ok, true, JSON.stringify(noShotRun.failures))
    assert.ok(fs.existsSync(path.join(noShotRun.latestDir, 'latest-keep.png')), 'latest must keep images from earlier runs')
    assert.ok(noShotRun.latestFiles.includes('latest-keep.png'))
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('helpers.import loads shared view helpers with live cache busting and enforces src containment', async () => {
  const src = path.join(root, 'view-import-src')
  const viewsDir = path.join(src, 'views')
  fs.mkdirSync(viewsDir, { recursive: true })
  const sharedFile = path.join(viewsDir, 'shared.mjs')
  fs.writeFileSync(sharedFile, 'export function format(x) { return "v1:" + x }\n')
  fs.writeFileSync(path.join(viewsDir, 'a.mjs'), [
    'export default async function render({ helpers }) {',
    '  const mod = await helpers.import("./shared.mjs")',
    '  return mod.format("alpha")',
    '}'
  ].join('\n'))
  fs.writeFileSync(path.join(viewsDir, 'b.mjs'), [
    'export default async function render({ helpers }) {',
    '  const mod = await helpers.import("views/shared.mjs")',
    '  return mod.format("beta")',
    '}'
  ].join('\n'))

  const schema = { version: 1, views: { a: 'views/a.mjs', b: 'views/b.mjs' } }
  const data = { collections: {}, singletons: {} }
  const first = await renderViews(src, schema, data)
  assert.deepEqual(first, { a: 'v1:alpha', b: 'v1:beta' })

  // Immediately overwrite shared helper without waiting for filesystem clock tick
  fs.writeFileSync(sharedFile, 'export function format(x) { return "v2:" + x }\n')
  const second = await renderViews(src, schema, data)
  assert.deepEqual(second, { a: 'v2:alpha', b: 'v2:beta' })

  // Containment & validation checks
  const makeProbe = (rel) => {
    fs.writeFileSync(path.join(viewsDir, 'probe.mjs'), 'export default async ({ helpers }) => String(await helpers.import(' + JSON.stringify(rel) + '))\n')
    return renderViews(src, { version: 1, views: { probe: 'views/probe.mjs' } }, data)
  }
  await assert.rejects(makeProbe('../../escape.mjs'), /越界/)
  await assert.rejects(makeProbe(path.join(viewsDir, 'shared.mjs')), /src 内/)
  await assert.rejects(makeProbe('views/shared.txt'), /只支持 \.mjs\/\.js/)
  await assert.rejects(makeProbe('views/missing.mjs'), /不存在/)
  await assert.rejects(makeProbe('   '), /需要相对路径/)

  // End-to-end build with shared helper NOT listed in schema.views emits 0 content-view-unused warnings
  if (PYTHON) {
    const slug = 'shared-helper-build-card'
    initProject(root, { slug, name: '共享辅助视图卡' })
    writeProjectFile(root, slug, 'src/views/shared.mjs', 'export function cls() { return "sbk-snap sbk-card sbk-pre sbk-snap--raw" }\n')
    writeProjectFile(root, slug, 'src/views/a.mjs', [
      'export default async function render({ helpers }) {',
      '  const { cls } = await helpers.import("./shared.mjs")',
      '  return "<div class=\\"" + cls() + "\\">$1</div>"',
      '}'
    ].join('\n'))
    contentSchemaSet(root, slug, {
      version: 1,
      singletons: { guide: { label: '说明', fields: [{ key: 'intro', label: '引子', type: 'text' }] } },
      views: { a: 'views/a.mjs' },
      inject: [{ rule: 'mmd-snap', view: 'a' }]
    })
    const built = await buildProject(root, slug, {})
    assert.equal(built.ok, true, JSON.stringify(built.problems))
    assert.equal(built.problems.some((p) => p.code === 'content-view-unused'), false, JSON.stringify(built.problems))
    const builtRegex = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
    const snap = builtRegex.regex_scripts.find((r) => r.scriptName === 'mmd-snap')
    assert.match(snap.replaceString, /sbk-snap--raw/)
  }
})

test('SBK-free tool scaffold builds, checks, previews and exports zero rules and an empty worldbook', { skip: !PYTHON }, async () => {
  const slug = 'no-sbk-card'
  const defs = new Map()
  registerTools({ tools: { register(def) { defs.set(def.name, def); return () => {} } }, effect() {} }, {})
  const call = (name, args) => defs.get(name).execute({ slug, ...args }, { agent: { cwd: root } })
  const init = await call('mmd_init', { name: '纯文字', sbk: false })
  assert.equal(init.ok, true)
  const src = path.join(root, 'projects', slug, 'src')
  const summary = projectSummary(root, slug)
  assert.doesNotMatch(summary.persona + summary.beginning, /<状态>|<输出格式>/)
  assert.equal(summary.config.assets, false)
  assert.equal(worldbookOverview(root, slug).constantChars, 0)
  const checked = await call('mmd_check', { build: true })
  assert.deepEqual(checked.problems, [])
  assert.deepEqual(checked.ruleCounts, { total: 0, project: 0, runtime: 0 })
  assert.deepEqual(checked.runtimeModules, [])
  assert.equal(fs.existsSync(path.join(src, 'sbk')), false)
  assert.equal((await previewProject(root, slug)).cached, false)
  const exported = await exportCard(root, slug, {}, { format: 'all', build: true })
  assert.equal(exported.ok, true)
  const card = readCardPng(fs.readFileSync(artifactPath(root, slug, 'card-v2.png').file))
  assert.deepEqual(card.data.extensions.regex_scripts, [])
  assert.deepEqual(card.data.character_book.entries, [])
  assert.equal(fs.existsSync(path.join(src, 'sbk')), false)

  const toggle = assets => call('mmd_project', { action: 'set_sbk', assets })
  assert.equal((await toggle([])).ok, false)
  assert.equal((await toggle(['core.js'])).ok, true)
  const on = await buildProject(root, slug)
  assert.deepEqual(on.runtimeModules, ['core.js', 'core-boot.js'])
  const core = path.join(src, 'sbk', 'core.js')
  fs.appendFileSync(core, '\n// authored\n')
  assert.equal((await toggle(false)).ok, true)
  assert.equal((await call('mmd_project', { action: 'put_rule', name: 'custom', findRegex: '/开场白/g', replaceString: '<b>开场白</b>' })).ok, true)
  const off = await buildProject(root, slug)
  assert.deepEqual(off.ruleCounts, { total: 1, project: 1, runtime: 0 })
  assert.deepEqual(off.runtimeModules, [])
  assert.deepEqual(off.runtime.pruned, [])
  assert.match(fs.readFileSync(core, 'utf8'), /authored/)
  assert.deepEqual((await call('mmd_project', { action: 'inspect' })).runtimeModules, [])
  hostStyleScaffold(root, slug, { preset: 'core' })
  const host = await buildProject(root, slug)
  assert.equal(host.ok, true)
  assert.deepEqual(host.runtimeModules, [])
  const rules = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file)).regex_scripts
  assert.deepEqual(rules.map(r => r.scriptName), ['sbk-host-css', 'custom'])
  assert.deepEqual(rules.map(r => r.id), [-1, -2])
})

test('turning off the default scaffold is reversible and pruning preserves edited vendor modules', { skip: !PYTHON }, async () => {
  const slug = 'sbk-switch'
  const { dir } = initProject(root, { slug })
  const file = path.join(dir, 'src/sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(file))
  const edited = path.join(dir, 'src/sbk/ui-gallery.js')
  fs.appendFileSync(edited, '\n// custom gallery\n')
  fs.writeFileSync(file, JSON.stringify({ ...cfg, assets: false }))
  const off = await checkProject(root, slug, {}, { build: true })
  assert.deepEqual(off.problems, [])
  assert.equal(off.ruleCounts.total, 0)
  assert.equal(JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file)).statusbar, '')
  assert.equal(off.ruleSizes.statusbar.chars, 0)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { ...cfg, assets: false })
  fs.writeFileSync(file, JSON.stringify(cfg))
  const on = await buildProject(root, slug)
  assert.equal(on.ruleCounts.project, 1)
  assert.ok(on.runtimeModules.includes('hud-render.js'))
  assert.match(fs.readFileSync(edited, 'utf8'), /custom gallery/)
})

test('last worldbook entry can be deleted, malformed books and empty content still fail', { skip: !PYTHON }, async () => {
  const slug = 'empty-book'
  const { dir } = initProject(root, { slug })
  const file = path.join(dir, 'src/worldbook.json')
  worldbookDelete(root, slug, { uid: 0 })
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { entries: {} })
  for (const wb of [null, {}, [], { entries: 'bad' }, { entries: [null] }, { entries: { 0: [] } }]) {
    fs.writeFileSync(file, JSON.stringify(wb))
    const invalid = await checkProject(root, slug)
    assert.ok(invalid.problems.some(p => p.code === 'worldbook' && p.origin === 'project'))
  }
  fs.writeFileSync(file, '{"entries":{}}')
  const empty = await checkProject(root, slug, {}, { build: true })
  assert.equal(empty.ok, true, JSON.stringify(empty.problems))
  assert.ok(empty.checks.some(row => row.code === 'worldbook-count' && row.level === 'ok'))
  fs.writeFileSync(file, '{"entries":[]}')
  const published = await checkProject(root, slug, {}, { publish: true, build: true })
  assert.equal(published.publishMetrics.constantWorldbookChars, 0)
  assert.ok(published.problems.some(p => p.code === 'publish-transmission'))
  assert.ok(!published.problems.some(p => p.code.includes('worldbook')))
  fs.writeFileSync(file, '{"entries":[null]}')
  await assert.rejects(buildProject(root, slug), /entries\[0\]/)
  assert.deepEqual(JSON.parse(fs.readFileSync(artifactPath(root, slug, 'worldbook.json').file)), { entries: [] })
  fs.writeFileSync(file, '{"entries":[{"content":" "}]}')
  assert.ok((await checkProject(root, slug)).problems.some(p => p.code === 'worldbook-content'))
})

test('protocolTag null cleanly opts out of status protocol warnings for custom and text-only cards while guarding invalid configs', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'protocol-null-card'
  initProject(root, { slug, name: '无文本协议卡' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const baseCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const writeCfg = (cfg) => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  // 1) statusRenderer="custom" + protocolTag: null -> 0 warnings, boot omits protocolTag
  const customCfg = JSON.parse(JSON.stringify(baseCfg))
  customCfg.statusRenderer = 'custom'
  customCfg.modes = { status: false, chrome: true, pinned: false }
  customCfg.protocolTag = null
  customCfg.sceneRules = []
  writeCfg(customCfg)

  const customBuilt = await buildProject(root, slug, {})
  assert.equal(customBuilt.ok, true, JSON.stringify(customBuilt.problems))
  assert.equal(customBuilt.warnings, 0, JSON.stringify(customBuilt.problems))
  const customRegex = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  const bootRule = customRegex.regex_scripts.find((r) => r.scriptName === 'sbk-boot')
  assert.ok(bootRule && !bootRule.replaceString.includes('"protocolTag"'), 'boot payload must omit protocolTag when null')

  const customChecked = await checkProject(root, slug, {}, {})
  assert.equal(customChecked.ok, true)
  assert.equal(customChecked.warnings, 0, JSON.stringify(customChecked.problems))

  // 2) Pure-text card (status/chrome/pinned off, statusbar empty, protocolTag: null) -> 0 warnings
  const textCfg = JSON.parse(JSON.stringify(baseCfg))
  delete textCfg.statusRenderer
  textCfg.modes = { status: false, chrome: false, pinned: false }
  textCfg.statusbar = ''
  textCfg.protocolTag = null
  textCfg.sceneRules = []
  writeCfg(textCfg)

  const textBuilt = await buildProject(root, slug, {})
  assert.equal(textBuilt.ok, true, JSON.stringify(textBuilt.problems))
  assert.equal(textBuilt.warnings, 0, JSON.stringify(textBuilt.problems))
  assert.deepEqual(textBuilt.ruleCounts, { total: 0, project: 0, runtime: 0 })
  assert.deepEqual(textBuilt.runtimeModules, [])

  // 3) Guardrails: protocolTag: null rejected when modes.status or modes.pinned is true, or non-string
  const badStatus = JSON.parse(JSON.stringify(baseCfg))
  badStatus.modes = { status: true, chrome: true, pinned: false }
  badStatus.protocolTag = null
  writeCfg(badStatus)
  await assert.rejects(buildProject(root, slug, {}), /protocolTag 设为 null/)

  const badPinned = JSON.parse(JSON.stringify(baseCfg))
  badPinned.modes = { status: false, chrome: true, pinned: true }
  badPinned.pinnedFields = ['时间']
  badPinned.protocolTag = null
  writeCfg(badPinned)
  await assert.rejects(buildProject(root, slug, {}), /protocolTag 设为 null/)

  const badType = JSON.parse(JSON.stringify(baseCfg))
  badType.protocolTag = 123
  writeCfg(badType)
  await assert.rejects(buildProject(root, slug, {}), /protocolTag 必须是/)
})

test('sandbox preview places hoisted styles before [data-chat="root"] and hoisted scripts after it', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'preview-script-order'
  initProject(root, { slug, name: '脚本时序测试卡' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  cfg.statusbar = '{{hud}}{{my-style}}{{my-script}}'
  cfg.sceneRules = [
    ...(cfg.sceneRules || []),
    {
      scriptName: 'my-style',
      findRegex: '/\\{\\{my-style\\}\\}/',
      replaceString: '<style>.demo-box{color:red}</style>'
    },
    {
      scriptName: 'my-script',
      findRegex: '/\\{\\{my-script\\}\\}/',
      replaceString: '<script>(function(){ /* <style>x</style> */ window.__ROOT_SEEN__ = !!document.querySelector("[data-chat=\\"root\\"]"); })();<\/script>'
    }
  ]
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  const pv = await previewProject(root, slug, {})
  assert.equal(pv.ok, true)
  const innerHtml = fs.readFileSync(path.join(root, 'projects', slug, '.mmd', 'preview-inner.html'), 'utf8')
  const styleIdx = innerHtml.indexOf('data-preview-hoisted="1"')
  const rootIdx = innerHtml.search(/<div\b[^>]*\bdata-chat="root"/)
  const scriptIdx = innerHtml.indexOf('data-preview-hoisted-scripts="1"')
  const readyIdx = innerHtml.indexOf('data-preview-ready="1"')
  assert.ok(styleIdx >= 0 && rootIdx > styleIdx, 'hoisted styles should appear before [data-chat="root"]')
  assert.ok(scriptIdx > rootIdx && readyIdx > scriptIdx, 'hoisted scripts should appear after [data-chat="root"] and before ready scaffold')
  const stylesChunk = innerHtml.slice(styleIdx, rootIdx)
  assert.equal(stylesChunk.includes('window.__ROOT_SEEN__'), false, 'script blocks must not remain in hoisted styles container')
  const scriptsChunk = innerHtml.slice(scriptIdx, readyIdx)
  assert.ok(scriptsChunk.includes('window.__ROOT_SEEN__'), 'hoisted scripts container must hold the full script including embedded <style> strings')
})

test('Phase 1 SBK upgrades: all modules stay <=18000 UTF-16, splash/sheet wizard/stacked gallery/pearl-blush bundle & validate cleanly', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'phase1-sbk-card'
  initProject(root, { slug, name: 'Phase1 集成测试卡' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const baseCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const writeCfg = (cfg) => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  // 1) All built rules on full runtime stay <= 18000 UTF-16 code units
  const fullCfg = JSON.parse(JSON.stringify(baseCfg))
  delete fullCfg.assets
  writeCfg(fullCfg)
  const fullBuilt = await buildProject(root, slug, {})
  assert.equal(fullBuilt.ok, true, JSON.stringify(fullBuilt.problems))
  const fullRegex = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  for (const rule of fullRegex.regex_scripts) {
    assert.ok(rule.replaceString.length <= 18000, `${rule.scriptName} exceeded 18000: ${rule.replaceString.length}`)
  }

  // 2) auto bundling for splash & wizard closure vs omitted
  const splashAutoCfg = JSON.parse(JSON.stringify(baseCfg))
  splashAutoCfg.assets = 'auto'
  splashAutoCfg.modes = { status: false, chrome: false, pinned: false, choices: false }
  splashAutoCfg.protocolTag = null
  splashAutoCfg.statusbar = ''
  splashAutoCfg.sceneRules = []
  splashAutoCfg.components = {
    splash: { title: '独立开屏', effect: 'helix', ctaLabel: '开始', duration: 0 }
  }
  writeCfg(splashAutoCfg)
  const splashBuilt = await buildProject(root, slug, {})
  assert.equal(splashBuilt.ok, true, JSON.stringify(splashBuilt.problems))
  assert.ok(splashBuilt.runtime.bundled.includes('ui-splash.js'))
  assert.ok(!splashBuilt.runtime.bundled.includes('ui-wizard.js'))
  assert.ok(!splashBuilt.runtime.bundled.includes('ui-dock.js'))

  // wizard without splash pulls ui-wizard-fields via closure, omits ui-splash
  const wizNoSplash = JSON.parse(JSON.stringify(splashAutoCfg))
  wizNoSplash.components = {
    wizard: {
      layout: 'sheet',
      fields: [{ id: 'role', label: '角色', type: 'pills', default: 'a', options: [{ id: 'a', label: '行者' }] }]
    }
  }
  writeCfg(wizNoSplash)
  const wizBuilt = await buildProject(root, slug, {})
  assert.equal(wizBuilt.ok, true, JSON.stringify(wizBuilt.problems))
  assert.ok(wizBuilt.runtime.bundled.includes('ui-wizard.js'))
  assert.ok(wizBuilt.runtime.bundled.includes('ui-wizard-fields.js'))
  assert.ok(!wizBuilt.runtime.bundled.includes('ui-splash.js'))

  // 3) Full Phase 1 showcase config: pearl-blush + splash + sheet wizard + stacked album gallery -> 0 errors, 0 warnings
  const fullPhase1 = JSON.parse(JSON.stringify(baseCfg))
  fullPhase1.assets = 'auto'
  fullPhase1.presets = ['presets/pearl-blush.json']
  fullPhase1.preset = '珍珠绯霞'
  fullPhase1.components = {
    splash: { eyebrow: 'OPENING', title: '珍珠绯霞', effect: 'rings', ctaLabel: '进入', autoOpen: true, tab: { icon: 'phone', label: '重播' } },
    wizard: {
      layout: 'sheet',
      title: '单页流捏人',
      liveOutput: true,
      tab: { icon: 'dice', label: '车卡' },
      headerFields: [
        { id: 'nm', label: '姓名', type: 'text', random: true, namePool: ['林栖', '苏晴'] },
        { id: 'age', label: '年龄', type: 'number', min: 18, max: 40, randomMin: 18, randomMax: 28, unit: '岁', random: true }
      ],
      fields: [
        { id: 'camp', section: '身世', label: '阵营', type: 'pills', default: 'a', options: [
          { id: 'a', label: '学院', tip: '熟悉书库', bind: { pace: 'slow' } },
          { id: 'cust', label: '自定', input: 'text', inputPlaceholder: '输入' }
        ] },
        { id: 'pace', section: '偏好', label: '节奏', type: 'pills', filterBy: 'camp', options: [
          { id: 'slow', label: '慢热', parent: 'a' },
          { id: 'any', label: '自由', parent: ['a', 'cust'] }
        ] }
      ]
    },
    gallery: {
      tab: { icon: 'image', label: '相册' },
      albums: [{
        id: 'alb1', name: '合集', category: '剧情',
        images: [
          { src: 'data:image/svg+xml,<svg/>', caption: '第一幕' },
          'data:image/svg+xml,<svg/>'
        ]
      }]
    }
  }
  writeCfg(fullPhase1)
  const chk = await checkProject(root, slug, {}, { build: true })
  assert.equal(chk.ok, true, JSON.stringify(chk.problems))
  assert.equal(chk.warnings, 0, JSON.stringify(chk.problems))

  // 4) Invalid splash / sheet wizard / album errors caught cleanly
  const bad = JSON.parse(JSON.stringify(fullPhase1))
  bad.components.splash.effect = 'invalid-fx'
  bad.components.wizard.layout = 'grid'
  bad.components.wizard.fields[0].options[0].bind = 'not-an-object'
  bad.components.gallery.albums[0].images = []
  writeCfg(bad)
  let err = null
  try { await buildProject(root, slug, {}) } catch (e) { err = e }
  assert.ok(err)
  const msg = (err.problems || []).map((p) => String(p.message || '')).join('\n')
  assert.match(msg, /effect 只能是/)
  assert.match(msg, /layout 只能是/)
  assert.match(msg, /bind 必须是键值对对象/)
  assert.match(msg, /images 必须是非空图片/)
})

test('Phase 2 SBK modular phone suite: size <=18k, per-app auto bundling, and static validation', { skip: !PYTHON && 'python3 not available' }, async () => {
  const slug = 'phase2-sbk-phone'
  initProject(root, { slug, name: 'Phase2 手机测试卡' })
  const cfgPath = path.join(root, 'projects', slug, 'src', 'sbk.config.json')
  const baseCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const writeCfg = (cfg) => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

  // 1) All 36 built rules on full runtime stay <= 18000 UTF-16 code units
  const fullCfg = JSON.parse(JSON.stringify(baseCfg))
  delete fullCfg.assets
  writeCfg(fullCfg)
  const fullBuilt = await buildProject(root, slug, {})
  assert.equal(fullBuilt.ok, true, JSON.stringify(fullBuilt.problems))
  assert.equal(fullBuilt.runtime.total, 36)
  const fullRegex = JSON.parse(fs.readFileSync(artifactPath(root, slug, 'regex.json').file, 'utf8'))
  for (const rule of fullRegex.regex_scripts) {
    assert.ok(rule.replaceString.length <= 18000, `${rule.scriptName} exceeded 18000: ${rule.replaceString.length}`)
  }

  // 2) Per-sub-app assets: 'auto' bundling matrix
  const autoBase = JSON.parse(JSON.stringify(baseCfg))
  autoBase.assets = 'auto'
  autoBase.modes = { status: false, chrome: false, pinned: false, choices: false }
  autoBase.protocolTag = null
  autoBase.statusbar = ''
  autoBase.sceneRules = []

  // chat only -> pulls ui-phone-kit, ui-phone, ui-phone-chat, ui-dock; omits music/shop/news/gallery
  const chatOnly = JSON.parse(JSON.stringify(autoBase))
  chatOnly.components = { phone: { apps: { chat: { contacts: [{ id: 'c1', name: '林栖' }] } } } }
  writeCfg(chatOnly)
  const chatBuilt = await buildProject(root, slug, {})
  assert.equal(chatBuilt.ok, true, JSON.stringify(chatBuilt.problems))
  for (const m of ['ui-phone-kit.js', 'ui-phone.js', 'ui-phone-chat.js', 'ui-dock.js']) {
    assert.ok(chatBuilt.runtime.bundled.includes(m), `expected ${m} in ${chatBuilt.runtime.bundled}`)
  }
  for (const gone of ['ui-phone-music.js', 'ui-phone-shop.js', 'ui-phone-news.js', 'ui-phone-gallery.js']) {
    assert.ok(!chatBuilt.runtime.bundled.includes(gone), `unexpected ${gone}`)
  }

  // music + gallery with tab:false -> omits dock, chat, shop, news
  const mgOnly = JSON.parse(JSON.stringify(autoBase))
  mgOnly.components = {
    phone: {
      tab: false,
      apps: {
        music: { tracks: [{ title: '夜航' }] },
        gallery: { albums: [{ name: '影集', images: ['data:image/svg+xml,<svg/>'] }] }
      }
    }
  }
  writeCfg(mgOnly)
  const mgBuilt = await buildProject(root, slug, {})
  assert.equal(mgBuilt.ok, true, JSON.stringify(mgBuilt.problems))
  for (const m of ['ui-phone-kit.js', 'ui-phone.js', 'ui-phone-music.js', 'ui-phone-gallery.js']) {
    assert.ok(mgBuilt.runtime.bundled.includes(m), `expected ${m}`)
  }
  for (const gone of ['ui-dock.js', 'ui-phone-chat.js', 'ui-phone-shop.js', 'ui-phone-news.js']) {
    assert.ok(!mgBuilt.runtime.bundled.includes(gone), `unexpected ${gone}`)
  }

  // wallet only (even empty balance / object) -> pulls ui-phone-shop.js
  const walletOnly = JSON.parse(JSON.stringify(autoBase))
  walletOnly.components = { phone: { apps: { wallet: {} } } }
  writeCfg(walletOnly)
  const walletBuilt = await buildProject(root, slug, {})
  assert.equal(walletBuilt.ok, true, JSON.stringify(walletBuilt.problems))
  assert.ok(walletBuilt.runtime.bundled.includes('ui-phone-shop.js'))
  for (const gone of ['ui-phone-chat.js', 'ui-phone-music.js', 'ui-phone-news.js', 'ui-phone-gallery.js']) {
    assert.ok(!walletBuilt.runtime.bundled.includes(gone), `unexpected ${gone}`)
  }

  // 3) Full 6-app showcase passes checkProject(..., { build: true }) with 0 errors and 0 warnings
  const fullPhone = JSON.parse(JSON.stringify(baseCfg))
  fullPhone.assets = 'auto'
  fullPhone.presets = ['presets/pearl-blush.json']
  fullPhone.preset = '珍珠绯霞'
  fullPhone.components = {
    phone: {
      time: '2026-12-03T20:15', weather: '晴 · 22℃', currency: '¥', decimals: 0,
      tab: { icon: 'phone', label: '手机' },
      apps: {
        chat: { contacts: [{ id: 'c1', name: '林栖', role: '星图师', unread: 2 }], messages: [{ contact: 'c1', side: 'them', text: '你好', time: '20:00' }] },
        music: { tracks: [{ title: '星港夜曲', artist: 'A. Lin', duration: '03:20' }] },
        shop: { items: [{ id: 's1', name: '热咖啡', price: 30, category: '饮品', icon: 'spark' }] },
        wallet: { balance: 200 },
        news: { items: [{ id: 'n1', title: '极光观测夜', category: '天文', body: '正文。', comments: [{ name: '甲', text: '赞' }] }] },
        gallery: { albums: [{ id: 'a1', name: '影集', images: ['data:image/svg+xml,<svg/>'] }] }
      }
    }
  }
  writeCfg(fullPhone)
  const chk = await checkProject(root, slug, {}, { build: true })
  assert.equal(chk.ok, true, JSON.stringify(chk.problems))
  assert.equal(chk.warnings, 0, JSON.stringify(chk.problems))

  // 4) Invalid phone schemas rejected cleanly
  const bad1 = JSON.parse(JSON.stringify(fullPhone))
  bad1.components.phone.apps = {}
  writeCfg(bad1)
  await assert.rejects(buildProject(root, slug, {}), /apps 必须是非空对象/)

  const bad2 = JSON.parse(JSON.stringify(fullPhone))
  bad2.components.phone.apps = { contacts: { items: [] } }
  bad2.components.phone.apps.music = { icon: 'not-an-icon', tracks: [{ title: 'x' }] }
  writeCfg(bad2)
  let err2 = null
  try { await buildProject(root, slug, {}) } catch (e) { err2 = e }
  assert.ok(err2)
  const msg2 = (err2.problems || []).map((p) => String(p.message || '')).join('\n')
  assert.match(msg2, /contacts.*chat/)
  assert.match(msg2, /not-an-icon/)
})
