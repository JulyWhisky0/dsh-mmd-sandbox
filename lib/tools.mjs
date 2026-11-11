import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  defaultRoot, listProjects, projectSummary, buildProject, checkProject, previewProject, assetList, initProject,
  readProjectFile, projectRules, projectRule, patchProjectRule, previewAbsoluteUrl,
  contentOverview, contentRead, contentPutRole, contentDeleteRole, contentPutMisc, contentPut,
  contentSchemaGet, contentSchemaSet, contentRecordPut, contentRecordDelete,
  contentSingletonPut, contentValidate, contentMigrate,
  worldbookOverview, worldbookRead, worldbookPut, worldbookDelete, worldbookSetKeys, worldbookLint
} from './engine/project.mjs'

const text = (v) => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }]
const output = { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => text(v) }
const slugParam = { type: 'string', required: true, description: '项目目录名，小写字母、数字和连字符，如 my-card' }


export function registerTools(ctx, config = {}) {
  const rootOf = (exec) => defaultRoot(config, exec)
  const disposers = []

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_init',
    description: '在当前工作区创建一张 MMD 沙盒角色卡的项目骨架：projects/<slug>/ 下的人设、开场白、世界书、SBK 配置、资产表与构建产物目录。已存在的 slug 不会被覆盖。',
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
    description: '查看 MMD 角色卡项目。action=list 列项目；inspect 只回统计，不回正文；read 按 offset/limit 读人设、开场白、世界书或内容文件；rules 列场景规则；rule 只读一条规则；patch_rule 按 scriptName 替换一条规则的 replaceString（文件型规则直接改 src/rules 下的文件）。',
    parameters: {
      action: { type: 'string', required: true, description: 'list | inspect | read | rules | rule | patch_rule' },
      slug: { type: 'string', description: '项目 slug；除 list 外必填' },
      file: { type: 'string', description: 'action=read：persona | beginning | worldbook | content' },
      offset: { type: 'number', description: 'action=read：起始字符，默认 0' },
      limit: { type: 'number', description: 'action=read：最多返回字符，默认 6000' },
      name: { type: 'string', description: 'action=rule / patch_rule：scriptName' },
      replaceString: { type: 'string', description: 'action=patch_rule：整条替换内容' },
      allowBroken: { type: 'boolean', description: 'action=patch_rule：允许写入语法不通过的脚本，默认拒绝' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      if (args.action === 'list') return { root, projects: listProjects(root) }
      if (!args.slug) throw new Error(args.action + ' 需要 slug')
      if (args.action === 'inspect') {
        const s = projectSummary(root, args.slug)
        const { persona, beginning, ...rest } = s
        return {
          ...rest,
          personaChars: persona.length,
          beginningChars: beginning.length,
          personaPreview: persona.slice(0, 200),
          beginningPreview: beginning.slice(0, 200)
        }
      }
      if (args.action === 'read') {
        const s = projectSummary(root, args.slug)
        const map = {
          persona: 'src/persona.txt',
          beginning: 'src/beginning.txt',
          worldbook: 'src/worldbook.json',
          content: s.content ? 'src/' + s.content.file : null
        }
        const rel = map[args.file]
        if (!rel) throw new Error('file 只能是 persona / beginning / worldbook / content，且 content 需要项目声明内容库')
        const file = readProjectFile(root, args.slug, rel)
        const offset = Math.max(0, Number(args.offset) || 0)
        const limit = Math.min(24000, Math.max(1, Number(args.limit) || 6000))
        const slice = file.content.slice(offset, offset + limit)
        return { slug: args.slug, file: rel, totalChars: file.content.length, offset, limit, text: slice, truncated: offset + slice.length < file.content.length }
      }
      if (args.action === 'rules') return projectRules(root, args.slug)
      if (args.action === 'rule') {
        if (!args.name) throw new Error('rule 需要 name')
        return projectRule(root, args.slug, args.name)
      }
      if (args.action === 'patch_rule') {
        if (!args.name) throw new Error('patch_rule 需要 name')
        if (typeof args.replaceString !== 'string') throw new Error('patch_rule 需要 replaceString')
        return patchProjectRule(root, args.slug, args.name, args.replaceString, { allowBroken: args.allowBroken === true })
      }
      throw new Error('action 只能是 list / inspect / read / rules / rule / patch_rule')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_build',
    description: '构建一个 MMD 沙盒项目：注入人设/开场白，按内容 schema 校验数据、渲染 views 并按 inject 写回 sceneRules，生成 .mmd/persona.txt、.mmd/worldbook.json 与 .mmd/regex.json。产物可直接导入 MMD 沙盒模式。',
    parameters: { slug: slugParam },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => buildProject(rootOf(exec), args.slug, config)
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_check',
    description: '对 MMD 项目跑静态门禁：人设/开场白长度、世界书结构、schema 内容数据/视图/注入目标、SBK 构建结果、官方沙盒校验器。默认只检查已有产物，传 build=true 先重建。',
    parameters: { slug: slugParam, build: { type: 'boolean', description: '是否先重新构建' } },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => checkProject(rootOf(exec), args.slug, config, { build: args.build === true })
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_preview',
    description: '构建 MMD 沙盒全景预览并返回可打开的 URL。检测到源文件比 regex.json 新时会先自动重建；已有缓存直接返回；force=true 只强制重生成预览。设置了 DSH_WEB_URL 或 config.baseUrl 时返回绝对 URL。',
    parameters: { slug: slugParam, force: { type: 'boolean', description: '是否强制重新生成，默认复用缓存' } },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => {
      const result = await previewProject(rootOf(exec), args.slug, config, { force: args.force === true })
      const absolute = previewAbsoluteUrl(config, result.url)
      return absolute ? { ...result, url: absolute, relativeUrl: result.url } : result
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_asset',
    description: '列出一个项目资产表里的外链资产：名字、类型（图片/音频/视频/其他）与地址。资产不进构建；图片用 {{art:名}}，其余由规则或配置直接引用地址。',
    parameters: { slug: slugParam },
    output,
    execute: async (args, exec) => ({ slug: args.slug, assets: assetList(rootOf(exec), args.slug) })
  })))


  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_content',
    description: '读写项目内容库。schema 模式：schema_get/schema_set 设计结构，record_get/record_put/record_delete 管集合记录，singleton_get/singleton_put 管单例文档，validate 按 schema 校验，migrate 把旧 角色/字段/选项/杂项 转成 schema 内容库。legacy 模式保留 get/put_role/delete_role/put_misc。summary 两种模式都可用。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', required: true, description: 'summary | schema_get | schema_set | record_get | record_put | record_delete | singleton_get | singleton_put | validate | migrate | get | put | put_role | delete_role | put_misc' },
      collection: { type: 'string', description: 'record_*：collection id，如 characters' },
      id: { type: 'string', description: 'record_get / record_delete / get：记录 id；put 时不填则自动生成' },
      record: { type: 'object', additionalProperties: true, description: 'record_put：记录对象；省略字段按类型默认值补齐' },
      singleton: { type: 'string', description: 'singleton_get / singleton_put：单例 id，如 guide' },
      singletonValue: { type: 'object', additionalProperties: true, description: 'singleton_put：单例对象' },
      schema: { type: 'object', additionalProperties: true, description: 'schema_set：完整 content.schema.json 对象' },
      content: { type: 'object', additionalProperties: true, description: 'put：整份内容数据对象' },
      role: { type: 'object', additionalProperties: true, description: 'legacy put_role：角色对象' },
      miscKey: { type: 'string', description: 'legacy get / put_misc：杂项键' },
      value: { type: 'string', description: 'legacy put_misc：杂项值的 JSON 文本' },
      activate: { type: 'boolean', description: 'migrate：true 时写入并切换 project.json 的 content 配置；默认只生成候选文件' },
      full: { type: 'boolean', description: 'get：true 时返回完整 schema 内容数据（legacy 返回整份 content）' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      if (args.action === 'summary') return contentOverview(root, args.slug)
      if (args.action === 'schema_get') return contentSchemaGet(root, args.slug)
      if (args.action === 'schema_set') return contentSchemaSet(root, args.slug, args.schema)
      if (args.action === 'record_get') return contentRead(root, args.slug, { collection: args.collection, id: args.id })
      if (args.action === 'record_put') {
        if (!args.record) throw new Error('record_put 需要 record')
        return contentRecordPut(root, args.slug, { collection: args.collection, id: args.id, record: args.record })
      }
      if (args.action === 'record_delete') return contentRecordDelete(root, args.slug, { collection: args.collection, id: args.id })
      if (args.action === 'singleton_get') return contentRead(root, args.slug, { singleton: args.singleton })
      if (args.action === 'singleton_put') {
        if (!args.singletonValue) throw new Error('singleton_put 需要 singletonValue')
        return contentSingletonPut(root, args.slug, { singleton: args.singleton, value: args.singletonValue })
      }
      if (args.action === 'validate') return contentValidate(root, args.slug)
      if (args.action === 'migrate') return contentMigrate(root, args.slug, { activate: args.activate === true })
      if (args.action === 'get') return contentRead(root, args.slug, { id: args.id, miscKey: args.miscKey, collection: args.collection, singleton: args.singleton, full: args.full === true })
      if (args.action === 'put_role') return contentPutRole(root, args.slug, { id: args.id, role: args.role })
      if (args.action === 'delete_role') return contentDeleteRole(root, args.slug, args.id)
      if (args.action === 'put_misc') return contentPutMisc(root, args.slug, args.miscKey, args.value)
      if (args.action === 'put') return contentPut(root, args.slug, args.content)
      throw new Error('未知 action：' + args.action)
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_worldbook',
    description: '读写项目世界书 src/worldbook.json。action=summary 列条目摘要；get 按 comment 或 uid 取；put 增改条目；delete 删除；keys 设置 key/keysecondary；lint 检查绿灯 key 是否出现在项目现有文本里（启发式 WARN）。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', required: true, description: 'summary | get | put | delete | keys | lint' },
      comment: { type: 'string', description: '条目标题；get/put/delete/keys 用' },
      uid: { type: 'number', description: '条目 uid；没有 comment 时用' },
      entry: { type: 'object', additionalProperties: true, description: 'put：完整条目；省略字段按默认值补齐' },
      keys: { type: 'string', description: 'keys：JSON 数组文本，如 ["莉娅","Lia"]，或逗号分隔' },
      keysecondary: { type: 'string', description: 'keys：次关键词，JSON 数组文本或逗号分隔' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      if (args.action === 'summary') return worldbookOverview(root, args.slug)
      if (args.action === 'get') return worldbookRead(root, args.slug, { comment: args.comment, uid: args.uid })
      if (args.action === 'put') return worldbookPut(root, args.slug, { comment: args.comment, uid: args.uid, entry: args.entry })
      if (args.action === 'delete') return worldbookDelete(root, args.slug, { comment: args.comment, uid: args.uid })
      if (args.action === 'keys') return worldbookSetKeys(root, args.slug, { comment: args.comment, uid: args.uid, keys: args.keys, keysecondary: args.keysecondary })
      if (args.action === 'lint') return worldbookLint(root, args.slug)
      throw new Error('action 只能是 summary / get / put / delete / keys / lint')
    }
  })))
  ctx.effect(() => () => { for (const d of disposers) try { d() } catch {} }, 'dsh-mmd-sandbox: tools')
}
