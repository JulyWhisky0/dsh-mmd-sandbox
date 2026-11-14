import {
  defaultRoot, listProjects, projectSummary, buildProject, checkProject, previewProject, assetList, assetGroups, assetGroupsSet, assetRule, initProject,
  readProjectFile, projectRules, projectRule, projectTestRule, patchProjectRule, previewAbsoluteUrl,
  contentOverview, contentRead, contentSchemaGet, contentSchemaSet,
  contentRecordList, contentRecordPut, contentRecordDelete, contentRecordMove, contentSingletonPut, contentSingletonPatch, contentValidate,
  worldbookOverview, worldbookRead, worldbookPut, worldbookDelete, worldbookSetKeys, worldbookLint
} from './engine/project.mjs'

const text = (v) => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }]
const output = { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => text(v) }
const slugParam = { type: 'string', required: true, description: '项目目录名，小写字母、数字和连字符，如 my-card' }

const valueType = (value) => {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * PTC validates every tool result with a lossless-JSON check. JSON.stringify
 * drops undefined object properties but turns array holes into null; doing the
 * same round-trip at the tool boundary keeps engine objects with optional
 * fields (for example a rule without expectedMatches) valid for the host.
 */
export function toLosslessJson(value) {
  if (value === undefined) return null
  return JSON.parse(JSON.stringify(value))
}

function paramSchema(spec, path) {
  if (!isPlainObject(spec)) throw new TypeError('参数 ' + path + ' 的 schema 必须是对象')
  const type = spec.type
  if (!type) throw new TypeError('参数 ' + path + ' 的 schema 缺少 type')
  if (type === 'json') {
    const node = {}
    if (spec.description) node.description = spec.description
    return node
  }
  const node = { type }
  if (spec.description) node.description = spec.description
  if (spec.enum !== undefined) node.enum = spec.enum
  if (spec.default !== undefined) node.default = spec.default
  if (type === 'array' && spec.items !== undefined) node.items = paramSchema(spec.items, path + '[]')
  if (type === 'object') node.additionalProperties = spec.additionalProperties === true
  return node
}

/** Compile the plugin's compact parameter map into one JSON Schema object. */
export function toJsonSchema(parameters) {
  const properties = {}
  const required = []
  for (const [key, spec] of Object.entries(parameters || {})) {
    properties[key] = paramSchema(spec, key)
    if (spec && spec.required === true) required.push(key)
  }
  const schema = { type: 'object', additionalProperties: false, properties }
  if (required.length > 0) schema.required = required
  return schema
}

function validateValue(spec, value, path, errors) {
  if (value === undefined) return
  const type = spec.type
  if (type !== 'json') {
    let ok = true
    switch (type) {
      case 'string': ok = typeof value === 'string'; break
      case 'number': ok = typeof value === 'number' && Number.isFinite(value); break
      case 'integer': ok = Number.isInteger(value); break
      case 'boolean': ok = typeof value === 'boolean'; break
      case 'null': ok = value === null; break
      case 'array':
        ok = Array.isArray(value)
        if (ok && spec.items !== undefined) {
          value.forEach((item, index) => validateValue(spec.items, item, path + '[' + index + ']', errors))
        }
        break
      case 'object': ok = isPlainObject(value); break
      default: ok = false
    }
    if (!ok) {
      errors.push('参数 ' + path + ' 类型错误（需要 ' + type + '，收到 ' + valueType(value) + '）')
      return
    }
  }
  if (spec.enum !== undefined && !spec.enum.includes(value)) {
    errors.push('参数 ' + path + ' 只能是 ' + spec.enum.join(' / '))
  }
}

/** Validate one argument object against the compact parameter map. */
export function validateArgs(name, parameters, args) {
  const errors = []
  if (!isPlainObject(args)) throw new Error(name + '：参数必须是对象')
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(parameters || {}, key)) errors.push('未知参数：' + key)
  }
  for (const [key, spec] of Object.entries(parameters || {})) {
    const value = args[key]
    if (value === undefined) {
      if (spec && spec.required === true) errors.push('缺少参数：' + key)
      continue
    }
    validateValue(spec, value, key, errors)
  }
  if (errors.length > 0) throw new Error(name + '：' + errors.join('；'))
}

// The host's defineTool schema DSL is convenient but version-coupled: a new
// host release can tighten it at registration time and take every plugin tool
// down with one throw. Keep the compact map above, compile it to plain JSON
// Schema here, and register through the stable ctx.tools.register contract.
function defineTool(definition) {
  if (!isPlainObject(definition)) throw new TypeError('tool definition 必须是对象')
  if (typeof definition.execute !== 'function') throw new TypeError('tool ' + definition.name + ' 缺少 execute')
  const parameters = definition.parameters || {}
  return {
    ...definition,
    parameters: toJsonSchema(parameters),
    execute: async (args, exec) => {
      validateArgs(definition.name, parameters, args)
      return toLosslessJson(await definition.execute(args, exec))
    }
  }
}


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
    description: '查看 MMD 角色卡项目。action=list 列项目；inspect 只回统计（含与 build/check 同源的 ruleCounts、assetCount、pluginVersion、runtimeModules，以及 SBK 运行时模块清单 runtime：bundled/auto/skipped），不回正文；read 按 offset/limit 读人设、开场白、世界书或内容文件；rules 列场景规则；rule 只读一条规则；test_rule 用 text 试跑一条规则的 findRegex 与 replaceString（返回匹配、捕获组、替换结果和 expectedMatches 对账，不写文件）；已标注的规则返回 dynamicTrigger（未标注省略）；patch_rule 按 scriptName 替换一条规则的 replaceString（文件型规则直接改 src/rules 下的文件）。',
    parameters: {
      action: { type: 'string', required: true, description: 'list | inspect | read | rules | rule | test_rule | patch_rule' },
      slug: { type: 'string', description: '项目 slug；除 list 外必填' },
      file: { type: 'string', description: 'action=read：persona | beginning | worldbook | content' },
      offset: { type: 'number', description: 'action=read：起始字符，默认 0' },
      limit: { type: 'number', description: 'action=read：最多返回字符，默认 6000' },
      name: { type: 'string', description: 'action=rule / test_rule / patch_rule：scriptName' },
      text: { type: 'string', description: 'action=test_rule：要试跑的文本，最长 100000 字符' },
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
      if (args.action === 'test_rule') {
        if (!args.name) throw new Error('test_rule 需要 name')
        if (typeof args.text !== 'string') throw new Error('test_rule 需要字符串 text')
        return projectTestRule(root, args.slug, args.name, args.text)
      }
      if (args.action === 'patch_rule') {
        if (!args.name) throw new Error('patch_rule 需要 name')
        if (typeof args.replaceString !== 'string') throw new Error('patch_rule 需要 replaceString')
        return patchProjectRule(root, args.slug, args.name, args.replaceString, { allowBroken: args.allowBroken === true })
      }
      throw new Error('action 只能是 list / inspect / read / rules / rule / test_rule / patch_rule')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_build',
    description: '构建一个 MMD 沙盒项目：注入人设/开场白，按内容 schema 校验数据、渲染 views 并按 inject 写回 sceneRules，生成 .mmd/persona.txt、.mmd/worldbook.json 与 .mmd/regex.json。资产表只校验、不生成任何规则；需要 {{art:名}} 时用 mmd_asset action=rule 拿候选规则再写进 sceneRules。报告返回 artifacts（三个产物的文件、字节数、sha256）、ruleDiff（相对上一次构建的 added/removed/changed/unchanged；firstBuild 表示首次构建）、problems（稳定错误分类：level/origin/code/message，origin 为 project/schema/content/assets/rules/sbk/build/runtime/preview）、ruleCounts（total/project/runtime，与 check/inspect 同源）、assetCount、pluginVersion、runtimeModules 与 runtime（SBK 实际打包的模块清单 bundled/auto/skipped）。diff=true 时 ruleDiff 额外给出每条的 entries（最多 50 条，before/after 为指纹前 12 位）；diff 只影响返回值，不写文件、不改产物。sceneRules 的 dynamicTrigger 只抑制对应 dead-rule WARN，不改变产物。配置/注入错误、脚本语法错误与构建器失败会返回 ok=false 与 problems（不写新产物；已有的旧 regex/worldbook/persona/sbk-runtime 会原样保留），无法分类的环境错误仍抛出。产物可直接导入 MMD 沙盒模式。',
    parameters: {
      slug: slugParam,
      diff: { type: 'boolean', description: '是否在 ruleDiff 中返回逐条 entries，默认 false' }
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      try {
        return await buildProject(root, args.slug, config, { diff: args.diff === true })
      } catch (e) {
        // build_sbk.py 配置错误与注入期校验错误带 problems；返回结构化失败，
        // 让模型直接读到 origin/code，而不是只看到一条异常字符串。
        if (!Array.isArray(e.problems) || !e.problems.length) throw e
        let summary = null
        try { summary = projectSummary(root, args.slug) } catch {}
        const errors = e.problems.filter((problem) => problem.level === 'error')
        const warnings = e.problems.filter((problem) => problem.level === 'warning')
        return {
          ok: false, slug: args.slug, builtAt: new Date().toISOString(),
          errors: errors.length, warnings: warnings.length,
          errorMessages: errors.map((problem) => problem.message),
          warningMessages: warnings.map((problem) => problem.message),
          problems: e.problems,
          artifacts: [], ruleDiff: null,
          ruleCounts: summary ? summary.ruleCounts : null,
          assetCount: summary ? summary.assetCount : null,
          runtime: summary ? summary.runtime : null,
          runtimeModules: summary ? summary.runtimeModules : [],
          pluginVersion: summary ? summary.pluginVersion : null,
          logFile: e.logFile || null
        }
      }
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_check',
    description: '对 MMD 项目跑静态门禁：人设/开场白长度、世界书结构、schema 内容数据/视图/注入目标、SBK 构建结果、官方沙盒校验器。默认只检查已有产物，传 build=true 先重建；构建失败会返回 build-failed 并合并构建器 problems，不会把失败报成成功。返回 checks（每项带 origin）与 problems（稳定分类 level/origin/code/message，origin 为 project/schema/content/assets/rules/sbk/build/runtime/preview）、ruleCounts（total/project/runtime，与 build/inspect 同源）、assetCount、pluginVersion、runtimeModules；.mmd/sbk-runtime.json 的插件版本与当前不一致时给 runtime-version warn。dynamicTrigger 只抑制对应 dead-rule WARN，不跳过 error。',
    parameters: { slug: slugParam, build: { type: 'boolean', description: '是否先重新构建' } },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => checkProject(rootOf(exec), args.slug, config, { build: args.build === true })
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_preview',
    description: '构建 MMD 沙盒全景预览并返回可打开的 URL。检测到源文件比 regex.json 新时会先自动重建；已有缓存直接返回；force=true 只强制重生成预览。设置了 DSH_WEB_URL 或 config.baseUrl 时返回绝对 URL。返回值带 readyEvent="mmd:ready" 与 recommendedSelectors（.mmd-preview-content / -tabs / -messages / -composer / -panel 等稳定 class）。0.7.5 起 preview-inner 由工作台直接作为顶层文档提供：内容区、页签、消息、输入框、面板等稳定 class 都在顶层文档，不在 iframe 内；等 mmd:ready 后 html.mmd-preview-ready=true 且 window.__MMD_PREVIEW_READY__=true。preview.html 只是带外层 iframe 的下载包装，工作台自动化不要进 frame。预览由 /mmd/preview/<slug>/ 以 CSP sandbox（allow-scripts/forms/modals/downloads，不含 allow-same-origin）返回，工作台内嵌 iframe 同样隔离；页面注入内存版 localStorage/sessionStorage，刷新或重开即清空，不会读写工作台存储。最近一次构建失败时不会用旧 preview-inner 冒充成功，而是返回带 problems 的失败。',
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
    description: '资产表是登记簿，构建不会自动生成任何资产规则。action=list（默认）列出外链资产（名字、类型、地址、note、tags），可用 type / tag / keyword 过滤；action=group 按 tag（默认）或 type 分组，groupBy=group 返回 artwork.json 里显式、有序、可设默认的资产组，tag 组里一个资产可属于多个组，未打标签归入 __untagged__；action=rule 为一张图片资产按需生成可直接写进 sceneRules 的 {{art:名}} 候选规则（可自定义模板），只读、不落盘；action=groups_set 用 groups 数组覆盖显式资产组并保留 items。tags 是自由字符串，仅供模型检索与分组，不参与校验枚举。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', description: 'list（默认）| group | rule | groups_set' },
      name: { type: 'string', description: 'action=rule：资产名，必须与资产表一致' },
      type: { type: 'string', description: 'action=list / group：image | audio | video | other' },
      tag: { type: 'string', description: 'action=list / group：先按标签过滤（大小写不敏感），group 再按 groupBy 分组' },
      keyword: { type: 'string', description: 'action=list / group：在名字、地址、note、tags 里做包含匹配' },
      groupBy: { type: 'string', description: 'action=group：tag（默认）| type | group' },
      groups: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'action=groups_set：有序资产组 [{key,label?,default?,items:[资产名...]}]；key 唯一，items 非空且引用已有资产，default 缺省为第一项' },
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
      const filters = { type: args.type, tag: args.tag, keyword: args.keyword }
      if (action === 'list') return { slug: args.slug, assets: assetList(root, args.slug, filters) }
      if (action === 'group') return assetGroups(root, args.slug, { ...filters, groupBy: args.groupBy })
      if (action === 'groups_set') {
        if (!Array.isArray(args.groups)) throw new Error('action=groups_set 需要 groups 数组')
        return assetGroupsSet(root, args.slug, args.groups)
      }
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
      throw new Error('action 只能是 list / group / rule / groups_set')
    }
  })))


  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_content',
    description: '读写项目内容库。schema_get/schema_set 设计结构，record_list 分页读取集合（fields 投影、sort/order 排序、filter 等值过滤，数组字段按包含匹配），record_get/record_put/record_delete 管集合记录，record_move 调整记录顺序（数组顺序是唯一真源，新记录追加到末尾），singleton_get/singleton_put 管单例文档，singleton_patch 默认按 JSON Merge Patch 局部合并（对象递归、null 删除、数组替换），也可用 RFC 6901 pointer + op=set/remove/add 精确改一处；dryRun=true 完整计算与校验但不写文件，失败不落盘；validate 按 schema 校验，summary 看结构统计。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', required: true, description: 'summary | schema_get | schema_set | record_list | record_get | record_put | record_delete | record_move | singleton_get | singleton_put | singleton_patch | validate' },
      collection: { type: 'string', description: 'record_*：collection id，如 characters' },
      id: { type: 'string', description: 'record_get / record_delete / record_move：记录 id；record_put 不填则自动生成' },
      record: { type: 'object', additionalProperties: true, description: 'record_put：记录对象；省略字段按类型默认值补齐' },
      fields: { type: 'array', items: { type: 'string' }, description: 'record_list：只返回这些字段（自动包含 id）' },
      offset: { type: 'number', description: 'record_list：起始下标，默认 0' },
      limit: { type: 'number', description: 'record_list：每页条数，默认 50，范围 1..200' },
      sort: { type: 'string', description: 'record_list：排序字段（顶层字段或 id）' },
      order: { type: 'string', description: 'record_list：asc（默认）| desc' },
      filter: { type: 'object', additionalProperties: true, description: 'record_list：等值过滤；数组字段传标量表示包含，传数组表示全部包含' },
      to: { type: 'number', description: 'record_move：目标下标（0-based，移动后的最终位置），与 before/after 二选一' },
      before: { type: 'string', description: 'record_move：移到这条记录之前；与 to 二选一' },
      after: { type: 'string', description: 'record_move：移到这条记录之后；与 to 二选一' },
      singleton: { type: 'string', description: 'singleton_get / singleton_put / singleton_patch：单例 id，如 guide' },
      singletonValue: { type: 'object', additionalProperties: true, description: 'singleton_put：整份替换的单例对象' },
      singletonPatch: { type: 'object', additionalProperties: true, description: 'singleton_patch：JSON Merge Patch 对象；对象递归合并、null 删除键、数组整体替换；与 pointer 二选一' },
      pointer: { type: 'string', description: 'singleton_patch：RFC 6901 JSON Pointer（"" 为根，/a/b，数组用下标，~0/~1 转义）；与 singletonPatch 二选一' },
      value: { type: 'json', description: 'singleton_patch：pointer 写入/追加的值，set / add 时必填，可为任意 JSON 值' },
      op: { type: 'string', description: 'singleton_patch：set（默认，创建或覆盖）| remove（删除末端）| add（数组可用 - 追加）；只能与 pointer 一起使用' },
      dryRun: { type: 'boolean', description: 'singleton_patch：true 时只计算并返回 wouldChange/changes，不写文件' },
      schema: { type: 'object', additionalProperties: true, description: 'schema_set：完整 content.schema.json 对象' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      if (args.action === 'summary') return contentOverview(root, args.slug)
      if (args.action === 'schema_get') return contentSchemaGet(root, args.slug)
      if (args.action === 'schema_set') return contentSchemaSet(root, args.slug, args.schema)
      if (args.action === 'record_list') {
        return contentRecordList(root, args.slug, {
          collection: args.collection, fields: args.fields, offset: args.offset, limit: args.limit,
          sort: args.sort, order: args.order, filter: args.filter
        })
      }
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
        return contentSingletonPatch(root, args.slug, {
          singleton: args.singleton,
          patch: args.singletonPatch,
          pointer: args.pointer,
          value: args.value,
          op: args.op,
          dryRun: args.dryRun === true
        })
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
