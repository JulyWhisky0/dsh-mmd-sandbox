import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  defaultRoot, listProjects, projectSummary, buildProject, checkProject, previewProject, assetList, initProject
} from './engine/project.mjs'

const text = (v) => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }]
const output = { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => text(v) }
const slugParam = { type: 'string', required: true, description: '项目目录名，小写字母、数字和连字符，如 my-card' }

export function registerTools(ctx, config = {}) {
  const rootOf = (exec) => defaultRoot(config, exec)
  const disposers = []

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_init',
    description: '在当前工作区创建一张 MMD 沙盒角色卡的项目骨架：projects/<slug>/ 下的人设、开场白、世界书、SBK 配置、素材目录与构建产物目录。已存在的 slug 不会被覆盖。',
    parameters: {
      slug: { ...slugParam, description: '项目目录名，小写字母、数字和连字符，如 my-card' },
      name: { type: 'string', required: true, description: '角色卡显示名，如「雨夜便利店」' },
      title: { type: 'string', description: '主角色名；省略时用 name' },
      summary: { type: 'string', description: '一句话简介' },
      accent: { type: 'string', description: '强调色，十六进制，如 #8b5cf6' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => initProject(rootOf(exec), args)
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_project',
    description: '列出或查看 MMD 角色卡项目。action=list 列出工作区 projects/ 下的全部项目与概况；action=inspect 读取一个项目的人设、开场白、世界书统计与内容数据统计。只读。',
    parameters: {
      action: { type: 'string', required: true, description: 'list 或 inspect' },
      slug: { type: 'string', description: 'action=inspect 时必填' }
    },
    output,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      if (args.action === 'list') return { root, projects: listProjects(root) }
      if (args.action === 'inspect') {
        if (!args.slug) throw new Error('inspect 需要 slug')
        const s = projectSummary(root, args.slug)
        return { ...s, persona: s.persona.slice(0, 8000), beginning: s.beginning.slice(0, 4000) }
      }
      throw new Error('action 只能是 list 或 inspect')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_build',
    description: '构建一个 MMD 沙盒项目：注入人设/开场白，渲染内容数据，生成 .mmd/persona.txt、.mmd/worldbook.json 与 .mmd/regex.json。产物可直接导入 MMD 沙盒模式。',
    parameters: { slug: slugParam },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => buildProject(rootOf(exec), args.slug, config)
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_check',
    description: '对 MMD 项目跑静态门禁：人设/开场白长度、世界书结构、内容数据规则、SBK 构建结果、官方沙盒校验器。默认只检查已有产物，传 build=true 先重建。',
    parameters: { slug: slugParam, build: { type: 'boolean', description: '是否先重新构建' } },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => checkProject(rootOf(exec), args.slug, config, { build: args.build === true })
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_preview',
    description: '构建 MMD 沙盒全景预览并返回可打开的 URL（/mmd/preview/<slug>/）。预览是提取出的聊天页本体，不含诊断外壳。',
    parameters: { slug: slugParam },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => previewProject(rootOf(exec), args.slug, config)
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_asset',
    description: '列出一个项目的图片、音乐与提示词资产，路径可直接拼到 /mmd/asset/<slug>/ 下查看。',
    parameters: { slug: slugParam },
    output,
    execute: async (args, exec) => ({ slug: args.slug, assets: assetList(rootOf(exec), args.slug) })
  })))

  ctx.effect(() => () => { for (const d of disposers) try { d() } catch {} }, 'dsh-mmd-sandbox: tools')
}
