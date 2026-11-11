import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  initProject, readArtwork, saveArtwork, readProjectFile, writeProjectFile,
  buildProject, checkProject, artifactPath, listProjects
} from '../lib/engine/project.mjs'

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
