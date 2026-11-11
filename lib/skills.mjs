import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SKILLS_DIR = join(HERE, 'skills')
const RANK = 600
const INVOCATION = { modelInvocable: true, userInvocable: true }
const PROVIDER = 'dsh-mmd-sandbox'

function parse(file) {
  const text = readFileSync(file, 'utf8')
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) return null
  const field = (k) => (m[1].match(new RegExp('^' + k + ':\\s*(.+)$', 'm')) || [])[1]?.trim().replace(/^(["'])(.*)\1$/, '$2')
  const name = field('name')
  const description = field('description')
  return name && description ? { name, description, body: text.slice(m[0].length) } : null
}

function skillDir(name) { return join(SKILLS_DIR, name) }

function createProvider() {
  const list = () => {
    if (!existsSync(SKILLS_DIR)) return []
    const out = []
    for (const name of ['mmd-sandbox-dev']) {
      const dir = skillDir(name)
      const file = join(dir, 'SKILL.md')
      if (!existsSync(file)) continue
      const parsed = parse(file)
      if (!parsed) continue
      out.push({ ...parsed, dir, file })
    }
    return out
  }
  const candidate = (s) => ({
    name: s.name,
    description: s.description,
    path: s.file,
    invocation: INVOCATION,
    source: 'bundled',
    provider: PROVIDER,
    rank: RANK,
    locator: s.dir,
    resourceBase: { kind: 'directory', path: s.dir }
  })
  return {
    name: PROVIDER,
    async list() { return list().map(candidate) },
    async get(c) {
      const s = list().find((x) => x.dir === c.locator && x.name === c.name)
      if (!s) return undefined
      const { rank, locator, ...summary } = candidate(s)
      return { ...summary, content: s.body }
    }
  }
}

export function registerSkills(ctx) {
  ctx.effect(() => ctx.skills.registerProvider(() => createProvider()))
}
