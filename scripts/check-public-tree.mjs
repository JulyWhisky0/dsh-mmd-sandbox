import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKIP_DIRS = new Set(['.git', 'node_modules', 'plugins', '.playwright-mcp', '.mmd'])
const TEXT_EXT = /.(md|txt|json|js|mjs|cjs|css|html|yml|yaml|py|ps1|sh|toml)$/i
const PATTERNS = [
  { name: 'Windows user directory', re: /[A-Za-z]:\\Users\\/i },
  { name: 'POSIX user directory', re: /\/Users\/[^/\s]+/ },
  { name: 'local Python install', re: /Python3\d\d\\/i },
  { name: 'workspace on Desktop', re: /Desktop[\\/]MMD/i }
]

const hits = []
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name))
      continue
    }
    if (!TEXT_EXT.test(entry.name)) continue
    const file = path.join(dir, entry.name)
    let text = ''
    try { text = fs.readFileSync(file, 'utf8') } catch { continue }
    if (text.includes('\u0000')) continue
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      for (const pattern of PATTERNS) {
        if (pattern.re.test(lines[i])) hits.push({ file: path.relative(root, file).replace(/\\/g, '/'), line: i + 1, name: pattern.name, text: lines[i].trim().slice(0, 160) })
      }
    }
  }
}
walk(root)

if (hits.length) {
  console.error('Machine-specific strings found:')
  for (const hit of hits) console.error('  ' + hit.file + ':' + hit.line + ' [' + hit.name + '] ' + hit.text)
  process.exit(1)
}
console.log('check-public-tree: clean')
