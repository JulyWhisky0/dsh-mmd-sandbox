import path from 'node:path'
import {
  defaultRoot, listProjects, projectSummary, buildProject, checkProject, previewProject, assetList, assetGroups, assetGroupsSet, assetRule, initProject, projectDir,
  readProjectFile, projectRules, projectRule, projectTestRule, patchProjectRule, previewAbsoluteUrl,
  contentOverview, contentRead, contentSchemaGet, contentSchemaSet,
  contentRecordList, contentRecordPut, contentRecordDelete, contentRecordMove, contentSingletonPut, contentSingletonPatch, contentValidate,
  worldbookOverview, worldbookRead, worldbookPut, worldbookDelete, worldbookSetKeys, worldbookLint,
  publishCatalog, publishGet, publishSet, publishCheck, exportCard
} from './engine/project.mjs'
import { DEFAULT_SMOKE_PLAN, runUiPlan } from './test/runner.mjs'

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


export function registerTools(ctx, config = {}, options = {}) {
  const rootOf = (exec) => defaultRoot(config, exec)
  const web = options.web || null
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
    description: '查看或单条修改 MMD 项目。action：list 列项目；inspect 看摘要统计（含 ruleCounts、assetCount、pluginVersion、runtime）；read 分页读正文；rules 列场景规则；rule 读单条规则；test_rule 试跑单条规则（不落盘）；patch_rule 改写单条规则的 replaceString（写前做脚本语法检查）。',
    parameters: {
      action: { type: 'string', required: true, description: 'list | inspect | read | rules | rule | test_rule | patch_rule' },
      slug: { type: 'string', description: '项目 slug；除 list 外必填' },
      file: { type: 'string', description: 'action=read：persona | beginning | worldbook | publish | content' },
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
          publish: 'src/publish.json',
          content: s.content ? 'src/' + s.content.file : null
        }
        const rel = map[args.file]
        if (!rel) throw new Error('file 只能是 persona / beginning / worldbook / publish / content，且 content 需要项目声明内容库')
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
    description: '构建 MMD 沙盒项目：注入人设与开场白、按内容 schema 校验并渲染 views 注入 sceneRules、展开 @资产名 / {{asset:名}}、生成 .mmd/persona.txt、worldbook.json、regex.json。返回 ok、artifacts（路径/字节/sha256）、ruleDiff（diff=true 附逐条 entries）、problems（level/origin/code/message）、ruleCounts、assetCount、pluginVersion 与 runtime 模块清单。可分类失败返回 ok=false 且保留旧产物。',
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
    description: '对 MMD 项目运行静态门禁：人设/开场白/世界书上限、资产与内容库、SBK 与官方沙盒校验器。build=true 先重建；publish=true 额外校验公开发布门槛（固定传输字符 2000–15000、开场白 ≥200）。返回 ok、checks、problems、ruleCounts、assetCount、publishMetrics、pluginVersion 与 runtimeModules。',
    parameters: {
      slug: slugParam,
      build: { type: 'boolean', description: '是否先重新构建' },
      publish: { type: 'boolean', description: '公开发布前检查：校验固定传输字符（2000–15000）与开场白 ≥200' }
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => checkProject(rootOf(exec), args.slug, config, { build: args.build === true, publish: args.publish === true })
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_preview',
    description: '生成 MMD 沙盒隔离预览并返回 URL（配置了 DSH_WEB_URL 或 config.baseUrl 时返回绝对 URL）。源文件更新自动重建，未变走缓存，force=true 强制重生成。返回 readyEvent="mmd:ready" 与 recommendedSelectors（.mmd-preview-*，顶层文档）。预览以 CSP sandbox（不含 allow-same-origin）与内存 storage shim 隔离；最近一次构建失败时报错不复用旧预览。',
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
    name: 'mmd_ui_test',
    description: '用本机 Edge/Chrome/Chromium 的 CDP（需 Node ≥22）运行数据驱动 UI 测试。默认读 src/tests/ui.json，缺失时跑 smoke。支持 open/waitFor/waitForText/click/type/press/expectCount/expectText/expectAttr/expectVisible/expectValue/reload/screenshot/evaluate（evaluate 需 plan.unsafe=true）。默认将控制台 error 与页面异常判为失败，截图输出到 .mmd/test/<时间戳>/。',
    parameters: {
      slug: slugParam,
      plan: { type: 'object', additionalProperties: true, description: '内联测试计划；省略时读 src/tests/ui.json，再省略时跑通用 smoke' },
      planFile: { type: 'string', description: '项目内计划文件，默认 src/tests/ui.json；显式给出时文件不存在会报错' },
      baseUrl: { type: 'string', description: '工作台 origin，如 http://127.0.0.1:61030；省略时优先 config.baseUrl / DSH_WEB_URL，最后用最近一次工作台请求的 Host' },
      headed: { type: 'boolean', description: '是否显示浏览器窗口，默认 headless' },
      browserPath: { type: 'string', description: 'Edge/Chrome/Chromium 可执行文件；省略时自动探测，也可用 MMD_BROWSER_PATH' },
      force: { type: 'boolean', description: '是否强制重建预览，默认复用缓存' },
      timeout: { type: 'number', description: '单步默认超时毫秒，默认 10000，范围 100..120000' }
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      const dir = projectDir(root, args.slug)
      let plan = null
      let planSource = 'inline'
      if (args.plan !== undefined) {
        plan = args.plan
      } else {
        const rel = args.planFile || 'src/tests/ui.json'
        try {
          plan = JSON.parse(readProjectFile(root, args.slug, rel).content)
          planSource = 'file'
        } catch (error) {
          if (args.planFile || !/文件不存在/.test(String(error && error.message || error))) throw error
          plan = DEFAULT_SMOKE_PLAN
          planSource = 'smoke'
        }
      }

      let preview = null
      try {
        preview = await previewProject(root, args.slug, config, { force: args.force === true })
      } catch (error) {
        if (error && error.code === 'build-failed') {
          return { ok: false, slug: args.slug, phase: 'preview', code: 'build-failed', error: error.message, problems: error.problems || [] }
        }
        throw error
      }

      const base = String(
        args.baseUrl ||
        (web && typeof web.getBaseUrl === 'function' ? web.getBaseUrl() : '') ||
        (config && config.baseUrl) ||
        process.env.DSH_WEB_URL ||
        ''
      ).trim()
      if (!base) {
        return {
          ok: false, slug: args.slug, phase: 'url',
          error: '缺少工作台地址：先在 DSH 里打开一次 MMD 工作台，或传 baseUrl / 设置 DSH_WEB_URL'
        }
      }
      let previewUrl = null
      let warmupUrl = null
      try {
        previewUrl = new URL(preview.url, base.endsWith('/') ? base : base + '/').href
        warmupUrl = new URL('/mmd/', base.endsWith('/') ? base : base + '/').href
      } catch (error) {
        return { ok: false, slug: args.slug, phase: 'url', error: '工作台地址无效：' + error.message }
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const outputDir = path.join(dir, '.mmd', 'test', stamp)
      let result
      try {
        result = await runUiPlan({
          url: previewUrl,
          warmupUrl,
          plan,
          outputDir,
          browserPath: args.browserPath,
          headed: args.headed === true,
          timeout: args.timeout
        })
      } catch (error) {
        return {
          ok: false, slug: args.slug, phase: 'browser',
          error: error.message,
          outputDir,
          preview: { url: previewUrl, relativeUrl: preview.url, cached: preview.cached, rebuilt: preview.rebuilt, buildOk: preview.buildOk, buildAt: preview.buildAt }
        }
      }
      return {
        ...result,
        slug: args.slug,
        planSource,
        outputDir,
        preview: {
          url: previewUrl,
          relativeUrl: preview.url,
          cached: preview.cached === true,
          rebuilt: preview.rebuilt === true,
          buildOk: preview.buildOk,
          buildAt: preview.buildAt,
          bytes: preview.bytes
        }
      }
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_asset',
    description: '查询或管理外链资产表 src/artwork.json（构建不自动注入规则）。action：list 按 type/tag/keyword 过滤；group 按 tag/type/group 分组；groups_set 覆盖显式有序资产组；rule 为单张图片生成 {{art:名}} 候选规则（只读不落盘）。',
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
    description: '读写 schema 内容库。action：summary / schema_get / schema_set / record_list（分页投影排序过滤）/ record_get / record_put / record_delete / record_move / singleton_get / singleton_put / singleton_patch（JSON Merge Patch 或 RFC 6901 pointer，支持 dryRun）/ validate。写前校验，失败不落盘。',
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

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_publish',
    description: '设计、读写并按平台 v3.5 细则校验 MMD 公开投递信息（src/publish.json）：标题（上限 140 字符）、简介（上限 140 字符）、53 个官方分区（含 6 个必选敏感分区；平台默认 NSFW，仅纯全年龄选 SFW）、自定义标签、原创属性、封面与开场选项（最多 5 条，显示于首屏「你可以选择开场」并导出至 v2 alternate_greetings）。action：catalog 查官方分区目录与规则；get 读当前发布信息与合规状态；set 更新并校验落盘；check 按公开发布标准跑完整合规门禁并输出可直接粘贴的发布清单。',
    parameters: {
      action: { type: 'string', required: true, description: 'catalog | get | set | check' },
      slug: { type: 'string', description: '项目 slug；除 catalog 外必填' },
      title: { type: 'string', description: 'action=set：作品标题（≤140 字符；首页双行截断约前 24 个中文字符）' },
      intro: { type: 'string', description: 'action=set：作品简介（≤140 字符；首页三行截断约前 46 字，常用开头【卖点/版本/特性】）' },
      partitions: { type: 'array', items: { type: 'string' }, description: 'action=set：官方分区名数组（用 action=catalog 查看完整列表；默认 NSFW 勿勾选 SFW）' },
      tags: { type: 'array', items: { type: 'string' }, description: 'action=set：自定义补充标签数组（最多 20 个，不带 #）' },
      origin: { type: 'string', enum: ['original', 'repost', 'adapted'], description: 'action=set：原创属性 original（原创）| repost（转载）| adapted（授权改编）' },
      cover: { type: 'string', description: 'action=set：封面引用（本地封面 src/cover.<ext>、@资产名、http(s):// 外链或 data:image URL，传空字符串清除）' },
      openings: { type: 'array', items: { type: 'string' }, description: 'action=set：开场选项数组（最多 5 条；既可作真正开场选项，也可作游玩说明与指引；对应平台编辑页「开场白 1..N」与 v2 alternate_greetings，传 [] 清空）' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const action = String(args.action || '').trim()
      if (action === 'catalog') return publishCatalog()
      if (!args.slug) throw new Error(action + ' 需要 slug')
      const root = rootOf(exec)
      if (action === 'get') return publishGet(root, args.slug)
      if (action === 'set') {
        const patch = {}
        for (const k of ['title', 'intro', 'partitions', 'tags', 'origin', 'cover', 'openings']) {
          if (args[k] !== undefined) patch[k] = args[k]
        }
        return publishSet(root, args.slug, patch)
      }
      if (action === 'check') return publishCheck(root, args.slug)
      throw new Error('action 只能是 catalog / get / set / check')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_export',
    description: '将已构建的 MMD 项目打包导出为标准 Character Card V2 整卡产物：.mmd/card-v2.json 与带 chara tEXt 块的 .mmd/card-v2.png（自动做 PNG 往返解码自检）。支持将本地 JPG/WebP/GIF（取首帧）自动转为静态 PNG 写入整卡。导入整卡前须在平台新建卡并在首次保存前切换为「使用新版」（chatVersion: 1）。',
    parameters: {
      slug: slugParam,
      format: { type: 'string', enum: ['all', 'v2-json', 'v2-png'], description: '导出格式：all（默认，同时输出 JSON 与 PNG）| v2-json | v2-png' },
      build: { type: 'boolean', description: '是否在导出前强制重新执行 mmd_build，默认仅在尚未构建时自动构建' },
      coverFile: { type: 'string', description: '可选：项目内图片封面相对路径（支持 PNG，非 PNG 静态图/GIF 首帧会自动转码为 PNG）；省略时优先使用 src/publish.json 中的本地封面或 data URL，否则生成带强调色的标准占位 PNG' }
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => exportCard(rootOf(exec), args.slug, config, {
      format: args.format || 'all',
      build: args.build === true,
      coverFile: args.coverFile || ''
    })
  })))

  ctx.effect(() => () => { for (const d of disposers) try { d() } catch {} }, 'dsh-mmd-sandbox: tools')
}
