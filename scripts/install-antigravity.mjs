import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..')

function parseArgs(argv = []) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '')
    if (arg === '--target' && i + 1 < argv.length) {
      out.target = argv[++i]
    } else if (arg.startsWith('--target=')) {
      out.target = arg.slice('--target='.length)
    } else if (arg === '--root' && i + 1 < argv.length) {
      out.root = argv[++i]
    } else if (arg.startsWith('--root=')) {
      out.root = arg.slice('--root='.length)
    }
  }
  return out
}

function toForwardSlash(p) {
  return String(p || '').replace(/\\/g, '/')
}

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none">
  <rect x="16" y="16" width="42" height="42" rx="10" stroke="#a855f7" stroke-width="7"/>
  <rect x="70" y="16" width="42" height="42" rx="10" stroke="#a855f7" stroke-width="7"/>
  <rect x="16" y="70" width="42" height="42" rx="10" stroke="#a855f7" stroke-width="7"/>
  <rect x="70" y="70" width="42" height="42" rx="10" stroke="#ec4899" stroke-width="7"/>
  <circle cx="37" cy="37" r="5.5" fill="#a855f7"/>
  <circle cx="91" cy="37" r="5.5" fill="#a855f7"/>
  <circle cx="37" cy="91" r="5.5" fill="#a855f7"/>
  <circle cx="91" cy="91" r="5.5" fill="#ec4899"/>
</svg>
`

function main() {
  const args = parseArgs(process.argv.slice(2))
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
  const targetDir = path.resolve(
    args.target || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'mmd-sandbox')
  )
  const defaultRoot = path.resolve(args.root || process.cwd())
  const mcpEntry = path.join(REPO_ROOT, 'lib', 'mcp.mjs')
  const skillSrc = path.join(REPO_ROOT, 'lib', 'skills', 'mmd-sandbox-dev')
  const skillDst = path.join(targetDir, 'skills', 'mmd-sandbox-dev')

  if (!fs.existsSync(mcpEntry)) {
    throw new Error('缺少 MCP 入口文件：' + mcpEntry)
  }
  if (!fs.existsSync(skillSrc)) {
    throw new Error('缺少内置 Skill 目录：' + skillSrc)
  }

  fs.mkdirSync(path.join(targetDir, 'assets'), { recursive: true })
  fs.mkdirSync(path.join(targetDir, 'skills'), { recursive: true })

  const pluginJson = {
    name: 'mmd-sandbox',
    displayName: 'MMD 沙盒工作台',
    version: String(pkg.version || '0.2.0'),
    description: 'MMD（魅魔岛）沙盒角色卡开发工具、内置开发指南 Skill 与 Antigravity 侧边栏可视化工作台。',
    logo: 'assets/logo.svg',
    homepage: 'https://github.com/JulyWhisky0/dsh-mmd-sandbox#readme',
    repository: {
      type: 'git',
      url: 'https://github.com/JulyWhisky0/dsh-mmd-sandbox.git'
    },
    suggestedPrompts: [
      '打开 MMD 沙盒工作台查看当前工作区的角色卡项目',
      '用 mmd-sandbox-dev 做一张雨夜便利店店员卡，冷淡但心软',
      '对当前 MMD 角色卡运行静态门禁检查并生成沙盒预览'
    ]
  }

  const mcpConfig = {
    mcpServers: {
      workbench: {
        command: 'node',
        args: [toForwardSlash(mcpEntry)],
        env: {
          MMD_ROOT: toForwardSlash(defaultRoot)
        }
      }
    }
  }

  fs.writeFileSync(path.join(targetDir, 'plugin.json'), JSON.stringify(pluginJson, null, 2) + '\n', 'utf8')
  fs.writeFileSync(path.join(targetDir, 'mcp_config.json'), JSON.stringify(mcpConfig, null, 2) + '\n', 'utf8')
  fs.writeFileSync(path.join(targetDir, 'assets', 'logo.svg'), LOGO_SVG, 'utf8')

  fs.rmSync(skillDst, { recursive: true, force: true })
  fs.cpSync(skillSrc, skillDst, { recursive: true })

  console.log('Installed Antigravity plugin: mmd-sandbox')
  console.log('  Plugin dir : ' + targetDir)
  console.log('  MCP entry  : ' + toForwardSlash(mcpEntry))
  console.log('  Default root: ' + toForwardSlash(defaultRoot))
  console.log('  Skill      : ' + skillDst)
  console.log('Next: reload or refresh MCP servers in Antigravity, then open "MMD 沙盒" in the sidebar or "+" aux pane.')
}

main()
