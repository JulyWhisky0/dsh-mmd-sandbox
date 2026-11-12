import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  defaultRoot, listProjects, projectSummary, buildProject, checkProject, previewProject, assetList, assetRule, initProject,
  readProjectFile, projectRules, projectRule, patchProjectRule, previewAbsoluteUrl,
  contentOverview, contentRead, contentSchemaGet, contentSchemaSet,
  contentRecordPut, contentRecordDelete, contentRecordMove, contentSingletonPut, contentSingletonPatch, contentValidate,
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
    description: '查看 MMD 角色卡项目。action=list 列项目；inspect 只回统计（含 SBK 运行时模块清单 runtime：bundled/auto/skipped），不回正文；read 按 offset/limit 读人设、开场白、世界书或内容文件；rules 列场景规则；rule 只读一条规则；已标注的规则返回 dynamicTrigger（未标注省略）；patch_rule 按 scriptName 替换一条规则的 replaceString（文件型规则直接改 src/rules 下的文件）。',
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
    description: '构建一个 MMD 沙盒项目：注入人设/开场白，按内容 schema 校验数据、渲染 views 并按 inject 写回 sceneRules，生成 .mmd/persona.txt、.mmd/worldbook.json 与 .mmd/regex.json。资产表只校验、不生成任何规则；需要 {{art:名}} 时用 mmd_asset action=rule 拿候选规则再写进 sceneRules。报告返回 ruleCounts（total/project/runtime，按规则条数算）与 runtime（SBK 实际打包的模块清单 bundled/auto/skipped，由 sbk.config.json 的可选 assets 白名单 + 依赖闭包决定）；sceneRules 的 dynamicTrigger 只抑制对应 dead-rule WARN，不改变产物。产物可直接导入 MMD 沙盒模式。',
    parameters: { slug: slugParam },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => buildProject(rootOf(exec), args.slug, config)
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_check',
    description: '对 MMD 项目跑静态门禁：人设/开场白长度、世界书结构、schema 内容数据/视图/注入目标、SBK 构建结果、官方沙盒校验器。默认只检查已有产物，传 build=true 先重建。返回 ruleCounts（total/project/runtime）；dynamicTrigger 只抑制对应 dead-rule WARN，不跳过 error。',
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
    description: '资产表是登记簿，构建不会自动生成任何资产规则。action=list（默认）列出外链资产：名字、类型（图片/音频/视频/其他）与地址；action=rule 为一张图片资产按需生成可直接写进 sceneRules 的 {{art:名}} 候选规则（可自定义模板），只读、不落盘。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', description: 'list（默认）| rule' },
      name: { type: 'string', description: 'action=rule：资产名，必须与资产表一致' },
      template: { type: 'string', description: 'action=rule：HTML 模板，可用 {src} {name} {alt} {class} {loading}；省略时生成 <img class="mmd-art" …>' },
      className: { type: 'string', description: 'action=rule：默认模板的 class，默认 mmd-art' },
      alt: { type: 'string', description: 'action=rule：alt 文本，默认资产名' },
      loading: { type: 'string', description: 'action=rule：lazy 或 eager，默认不加' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      const action = String(args.action || 'list').trim()
      if (action === 'list') return { slug: args.slug, assets: assetList(root, args.slug) }
      if (action === 'rule') {
        if (!args.name) throw new Error('action=rule 需要 name')
        return assetRule(root, args.slug, {
          name: args.name,
          template: args.template,
          className: args.className,
          alt: args.alt,
          loading: args.loading
        })
      }
      throw new Error('action 只能是 list / rule')
    }
  })))


  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_content',
    description: '读写项目内容库。schema_get/schema_set 设计结构，record_get/record_put/record_delete 管集合记录，record_move 调整记录顺序（数组顺序是唯一真源，新记录追加到末尾），singleton_get/singleton_put 管单例文档，singleton_patch 按 JSON Merge Patch 局部合并（对象递归、null 删除、数组替换，失败不落盘），validate 按 schema 校验，summary 看结构统计。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', required: true, description: 'summary | schema_get | schema_set | record_get | record_put | record_delete | record_move | singleton_get | singleton_put | singleton_patch | validate' },
      collection: { type: 'string', description: 'record_*：collection id，如 characters' },
      id: { type: 'string', description: 'record_get / record_delete / record_move：记录 id；record_put 不填则自动生成' },
      record: { type: 'object', additionalProperties: true, description: 'record_put：记录对象；省略字段按类型默认值补齐' },
      to: { type: 'number', description: 'record_move：目标下标（0-based，移动后的最终位置），与 before/after 二选一' },
      before: { type: 'string', description: 'record_move：移到这条记录之前；与 to 二选一' },
      after: { type: 'string', description: 'record_move：移到这条记录之后；与 to 二选一' },
      singleton: { type: 'string', description: 'singleton_get / singleton_put / singleton_patch：单例 id，如 guide' },
      singletonValue: { type: 'object', additionalProperties: true, description: 'singleton_put：整份替换的单例对象' },
      singletonPatch: { type: 'object', additionalProperties: true, description: 'singleton_patch：JSON Merge Patch 对象；对象递归合并、null 删除键、数组整体替换' },
      schema: { type: 'object', additionalProperties: true, description: 'schema_set：完整 content.schema.json 对象' }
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
      if (args.action === 'record_move') return contentRecordMove(root, args.slug, { collection: args.collection, id: args.id, to: args.to, before: args.before, after: args.after })
      if (args.action === 'singleton_get') return contentRead(root, args.slug, { singleton: args.singleton })
      if (args.action === 'singleton_put') {
        if (!args.singletonValue) throw new Error('singleton_put 需要 singletonValue')
        return contentSingletonPut(root, args.slug, { singleton: args.singleton, value: args.singletonValue })
      }
      if (args.action === 'singleton_patch') {
        if (args.singletonPatch === undefined || args.singletonPatch === null) throw new Error('singleton_patch 需要 singletonPatch')
        return contentSingletonPatch(root, args.slug, { singleton: args.singleton, patch: args.singletonPatch })
      }
      if (args.action === 'validate') return contentValidate(root, args.slug)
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
