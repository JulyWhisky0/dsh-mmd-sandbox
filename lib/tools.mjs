import fs from 'node:fs'
import path from 'node:path'
import {
  defaultRoot, listProjects, projectSummary, projectSetSbk, buildProject, checkProject, previewProject,
  assetList, assetGroups, assetGroupsSet, assetPut, assetPutMany, assetDelete, assetRule, initProject, projectDir,
  readProjectFile, writeProjectText, projectRules, projectRule, projectTestRule, patchProjectRule, putProjectRule, deleteProjectRule, previewAbsoluteUrl,
  contentOverview, contentRead, contentSchemaGet, contentSchemaSet,
  contentRecordList, contentRecordPut, contentRecordDelete, contentRecordMove, contentSingletonPut, contentSingletonPatch, contentValidate,
  worldbookOverview, worldbookRead, worldbookPut, worldbookPutMany, worldbookDelete, worldbookSetKeys, worldbookLint, worldbookIndex, worldbookSimulate,
  publishCatalog, publishGet, publishSet, publishCheck, exportCard,
  hostStyleCatalog, hostStyleGet, hostStyleSet, hostStyleScaffold, validateHostStyleCss
} from './engine/project.mjs'
import { DEFAULT_SMOKE_PLAN, runUiPlan } from './test/runner.mjs'
import { resolveInside } from './engine/fs-safe.mjs'

const text = (v) => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }]
const output = { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => text(v) }
const slugParam = { type: 'string', required: true, description: '项目目录名，小写字母、数字和连字符，如 my-card' }
const verboseParam = { type: 'boolean', description: '是否返回完整原始明细/日志，默认 false（紧凑输出）' }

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

function classifyToolError(error) {
  if (error && typeof error.code === 'string' && error.code) return error.code
  const msg = String(error && error.message || error || '')
  if (/不存在|找不到|没有名字为/.test(msg)) return 'not-found'
  if (/已存在|重复/.test(msg)) return 'conflict'
  if (/校验失败|语法检查失败|必须|不能|只能是|无效|格式/.test(msg)) return 'validation-failed'
  if (/构建失败|build_sbk\.py 失败/.test(msg)) return 'build-failed'
  if (/缺少参数|需要\s+\w+/.test(msg)) return 'invalid-args'
  return 'tool-error'
}

function hintForToolError(code, message) {
  if (code === 'not-found' && /项目/.test(message)) return '先用 mmd_project(action="list") 核对已有项目 slug，或用 mmd_init 创建新项目。'
  if (code === 'build-failed') return '先查看 problems 里的 origin/code 修复源码错误，再重新运行 mmd_build。'
  if (code === 'validation-failed' && /语法/.test(message)) return '检查脚本语法或改用 mmd_project(action="rule") 读出原文修正后再写入。'
  return undefined
}

export function formatToolError(toolName, error, slug) {
  const message = String(error && error.message || error || '未知错误')
  const code = classifyToolError(error)
  const out = { ok: false, tool: toolName, code, message }
  if (slug) out.slug = slug
  if (Array.isArray(error && error.problems) && error.problems.length) out.problems = error.problems
  if (error && error.logFile) out.logFile = error.logFile
  const hint = hintForToolError(code, message)
  if (hint) out.hint = hint
  return out
}

function summarizeAssetItem(item, verbose = false) {
  if (!item || typeof item !== 'object') return item
  const src = String(item.src || '')
  if (verbose || !/^data:/i.test(src)) return item
  const comma = src.indexOf(',')
  const header = comma > 0 ? src.slice(0, comma) : src.slice(0, 40)
  return {
    ...item,
    src: header + ',…(' + src.length + ' chars)',
    isDataUrl: true,
    srcBytes: src.length
  }
}

function compactRuntime(runtime, verbose = false) {
  if (!runtime) return null
  if (verbose) return runtime
  const out = {
    bundled: Array.isArray(runtime.bundled) ? runtime.bundled.length : 0,
    total: runtime.total,
    explicit: runtime.explicit,
    pruned: Array.isArray(runtime.pruned) ? runtime.pruned.length : 0
  }
  if (Array.isArray(runtime.auto) && runtime.auto.length) out.auto = runtime.auto
  if (Array.isArray(runtime.restored) && runtime.restored.length) out.restored = runtime.restored
  return out
}

function compactRuleSizes(ruleSizes, verbose = false) {
  if (!ruleSizes) return null
  if (verbose) return ruleSizes
  return {
    limit: ruleSizes.limit,
    statusbar: ruleSizes.statusbar,
    max: ruleSizes.max,
    nearLimit: ruleSizes.nearLimit,
    top: Array.isArray(ruleSizes.rules) ? ruleSizes.rules.slice(0, 10) : [],
    total: Array.isArray(ruleSizes.rules) ? ruleSizes.rules.length : 0
  }
}

function shapeBuildResult(report, verbose = false) {
  if (verbose) return report
  const out = {
    ok: report.ok,
    slug: report.slug,
    builtAt: report.builtAt,
    ms: report.ms,
    artifacts: report.artifacts,
    ruleCounts: report.ruleCounts,
    ruleSizes: compactRuleSizes(report.ruleSizes, false),
    ruleDiff: report.ruleDiff,
    errors: report.errors,
    warnings: report.warnings,
    problems: report.problems,
    assetCount: report.assetCount,
    runtimeModules: report.runtimeModules,
    runtime: compactRuntime(report.runtime, false),
    content: report.content,
    pluginVersion: report.pluginVersion,
    logFile: report.logFile
  }
  if (!report.ok && report.log) {
    out.logTail = String(report.log).slice(-1500)
  }
  return out
}

function shapeCheckResult(report, verbose = false) {
  if (verbose) return report
  return {
    ok: report.ok,
    slug: report.slug,
    checkedAt: report.checkedAt,
    errors: report.errors,
    warnings: report.warnings,
    ruleCounts: report.ruleCounts,
    ruleSizes: compactRuleSizes(report.ruleSizes, false),
    assetCount: report.assetCount,
    publishMetrics: report.publishMetrics,
    pluginVersion: report.pluginVersion,
    runtimeModules: report.runtimeModules,
    problems: report.problems
  }
}

function shapeInspectResult(summary, verbose = false) {
  const { persona, beginning, writeWhitelist, root, dir, src, assetCount, ...rest } = summary
  const base = {
    slug: rest.slug,
    name: rest.name,
    title: rest.title,
    version: rest.version,
    status: rest.status,
    summary: rest.summary,
    accent: rest.accent,
    personaChars: persona.length,
    beginningChars: beginning.length,
    personaPreview: persona.slice(0, 200),
    beginningPreview: beginning.slice(0, 200),
    worldbook: rest.worldbook,
    content: rest.content,
    artwork: rest.artwork,
    publish: verbose ? rest.publish : {
      title: rest.publish && rest.publish.title || '',
      intro: rest.publish && rest.publish.intro || '',
      partitions: (rest.publish && rest.publish.partitions) || [],
      tags: (rest.publish && rest.publish.tags) || [],
      origin: rest.publish && rest.publish.origin || 'original',
      cover: rest.publish && rest.publish.cover || '',
      openingsCount: Array.isArray(rest.publish && rest.publish.openings) ? rest.publish.openings.length : 0
    },
    exports: rest.exports,
    ruleCounts: rest.ruleCounts,
    built: rest.built,
    runtime: compactRuntime(rest.runtime, verbose),
    runtimeModules: rest.runtimeModules,
    pluginVersion: rest.pluginVersion,
    config: rest.config
  }
  if (verbose) {
    base.root = root
    base.dir = dir
    base.src = src
  }
  return base
}

function shapePreviewResult(result, absolute, verbose = false) {
  const url = absolute || result.url
  if (verbose) return absolute ? { ...result, url: absolute, relativeUrl: result.url } : result
  const out = {
    ok: result.ok,
    slug: result.slug,
    url,
    cached: result.cached === true,
    rebuilt: result.rebuilt === true,
    buildOk: result.buildOk,
    buildAt: result.buildAt,
    bytes: result.bytes,
    readyEvent: result.readyEvent,
    recommendedSelectors: result.recommendedSelectors
  }
  if (absolute) out.relativeUrl = result.url
  return out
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
      try {
        return toLosslessJson(await definition.execute(args, exec))
      } catch (error) {
        return toLosslessJson(formatToolError(definition.name, error, typeof args.slug === 'string' ? args.slug : undefined))
      }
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
      accent: { type: 'string', description: '强调色，十六进制，如 #8b5cf6' },
      sbk: { type: 'boolean', description: '默认 true。纯文字或完全自研卡传 false，创建零规则、空世界书、无状态示例的项目，不装载 SBK。' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => initProject(rootOf(exec), args)
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_project',
    description: '查看或修改 MMD 项目。action：list 列项目；inspect 看紧凑摘要统计；read 分页读正文/配置；write 写人设或开场白；set_sbk 切换模块装配（assets=false 关闭 SBK）；rules 列场景规则；rule 读单条规则；test_rule 试跑单条规则（默认返回匹配数与 600 字预览，includeReplaced=true 返回完整结果）；patch_rule 改写已有规则；put_rule 新增或更新规则（可选 external=true 外置到 src/rules/ 并做 V8 语法校验）；delete_rule 删除规则。',
    parameters: {
      action: { type: 'string', required: true, enum: ['list', 'inspect', 'read', 'write', 'set_sbk', 'rules', 'rule', 'test_rule', 'patch_rule', 'put_rule', 'delete_rule'], description: 'list | inspect | read | write | set_sbk | rules | rule | test_rule | patch_rule | put_rule | delete_rule' },
      assets: { type: 'json', description: 'action=set_sbk：false 关闭运行时，"auto" 自动按需，"all" 全量，非空模块文件名数组指定白名单。仅改装配设置，保留正文、项目规则与宿主换肤。' },
      slug: { type: 'string', description: '项目 slug；除 list 外必填' },
      file: { type: 'string', description: 'action=read：persona | beginning | worldbook | publish | sbk_config | content；action=write：persona | beginning；action=put_rule：可选外置路径如 rules/my-kit.js' },
      offset: { type: 'number', description: 'action=read：起始字符，默认 0' },
      limit: { type: 'number', description: 'action=read：最多返回字符，默认 6000' },
      name: { type: 'string', description: 'action=rule / test_rule / patch_rule / put_rule / delete_rule：scriptName' },
      findRegex: { type: 'string', description: 'action=put_rule：匹配式（新增必填，推荐 /pattern/flags）' },
      text: { type: 'string', description: 'action=write：写入正文；action=test_rule：试跑样本文本（最长 100000 字符）' },
      includeReplaced: { type: 'boolean', description: 'action=test_rule：是否返回完整 replaced 文本（最多 20000 字符），默认 false 只返回 600 字符预览' },
      replaceString: { type: 'string', description: 'action=patch_rule / put_rule：整条替换内容' },
      external: { type: 'boolean', description: 'action=put_rule：true 时将正文写入 src/rules/<name>.<ext> 并以 @file: 引用' },
      expectedMatches: { type: 'number', description: 'action=put_rule：可选预期命中次数' },
      dynamicTrigger: { type: 'json', description: 'action=put_rule：可选运行期触发注记（字符串或字符串数组，用于抑制合法死规则告警）' },
      index: { type: 'integer', description: 'action=put_rule：可选插入/移动目标位置（0-based），与 before/after 互斥' },
      before: { type: 'string', description: 'action=put_rule：可选插到某条规则（scriptName）之前，与 index/after 互斥' },
      after: { type: 'string', description: 'action=put_rule：可选插到某条规则（scriptName）之后，与 index/before 互斥' },
      allowBroken: { type: 'boolean', description: 'action=patch_rule / put_rule：允许写入语法不通过的脚本，默认拒绝' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      const verbose = args.verbose === true
      if (args.action === 'list') return { ok: true, projects: listProjects(root), ...(verbose ? { root } : {}) }
      if (!args.slug) throw new Error(args.action + ' 需要 slug')
      if (args.action === 'inspect') {
        return shapeInspectResult(projectSummary(root, args.slug), verbose)
      }
      if (args.action === 'set_sbk') return projectSetSbk(root, args.slug, args.assets)
      if (args.action === 'read') {
        const s = projectSummary(root, args.slug)
        const map = {
          persona: 'src/persona.txt',
          beginning: 'src/beginning.txt',
          worldbook: 'src/worldbook.json',
          publish: 'src/publish.json',
          sbk_config: 'src/sbk.config.json',
          content: s.content ? 'src/' + s.content.file : null
        }
        const rel = map[args.file]
        if (!rel) throw new Error('file 只能是 persona / beginning / worldbook / publish / sbk_config / content，且 content 需要项目声明内容库')
        const file = readProjectFile(root, args.slug, rel)
        const offset = Math.max(0, Number(args.offset) || 0)
        const limit = Math.min(24000, Math.max(1, Number(args.limit) || 6000))
        const slice = file.content.slice(offset, offset + limit)
        return { ok: true, slug: args.slug, file: rel, totalChars: file.content.length, offset, limit, text: slice, truncated: offset + slice.length < file.content.length }
      }
      if (args.action === 'write') {
        if (!args.file) throw new Error('write 需要 file（persona 或 beginning）')
        if (typeof args.text !== 'string') throw new Error('write 需要字符串 text')
        return writeProjectText(root, args.slug, args.file, args.text)
      }
      if (args.action === 'rules') return { ok: true, ...projectRules(root, args.slug) }
      if (args.action === 'rule') {
        if (!args.name) throw new Error('rule 需要 name')
        return { ok: true, ...projectRule(root, args.slug, args.name) }
      }
      if (args.action === 'test_rule') {
        if (!args.name) throw new Error('test_rule 需要 name')
        if (typeof args.text !== 'string') throw new Error('test_rule 需要字符串 text')
        const res = projectTestRule(root, args.slug, args.name, args.text)
        if (verbose || args.includeReplaced === true) return res
        const { replaced, ...rest } = res
        return {
          ...rest,
          replacedPreview: String(replaced || '').slice(0, 600),
          replacedTruncated: res.replacedLength > 600
        }
      }
      if (args.action === 'patch_rule') {
        if (!args.name) throw new Error('patch_rule 需要 name')
        if (typeof args.replaceString !== 'string') throw new Error('patch_rule 需要 replaceString')
        return patchProjectRule(root, args.slug, args.name, args.replaceString, { allowBroken: args.allowBroken === true })
      }
      if (args.action === 'put_rule') {
        if (!args.name) throw new Error('put_rule 需要 name')
        if (typeof args.replaceString !== 'string') throw new Error('put_rule 需要 replaceString')
        return putProjectRule(root, args.slug, {
          name: args.name,
          findRegex: args.findRegex,
          replaceString: args.replaceString,
          external: args.external,
          file: args.file,
          expectedMatches: args.expectedMatches,
          dynamicTrigger: args.dynamicTrigger,
          index: args.index,
          before: args.before,
          after: args.after,
          allowBroken: args.allowBroken === true
        })
      }
      if (args.action === 'delete_rule') {
        if (!args.name) throw new Error('delete_rule 需要 name')
        return deleteProjectRule(root, args.slug, args.name)
      }
      throw new Error('action 只能是 list / inspect / read / write / rules / rule / test_rule / patch_rule / put_rule / delete_rule')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_build',
    description: '构建 MMD 沙盒项目：注入人设与开场白、按内容 schema 校验并渲染 views 注入 sceneRules、展开 @资产名 / {{asset:名}}、生成 .mmd/persona.txt、worldbook.json、regex.json。默认返回紧凑结构化结果（ok、artifacts、ruleDiff、problems、ruleCounts、ruleSizes、runtimeModules、logFile）；传 verbose=true 返回完整原始日志、逐条规则大小明细与模块哈希。',
    parameters: {
      slug: slugParam,
      diff: { type: 'boolean', description: '是否在 ruleDiff 中返回逐条 entries，默认 false' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      const verbose = args.verbose === true
      try {
        const report = await buildProject(root, args.slug, config, { diff: args.diff === true })
        return shapeBuildResult(report, verbose)
      } catch (e) {
        if (!Array.isArray(e.problems) || !e.problems.length) throw e
        let summary = null
        try { summary = projectSummary(root, args.slug) } catch {}
        const errors = e.problems.filter((problem) => problem.level === 'error')
        const warnings = e.problems.filter((problem) => problem.level === 'warning')
        const out = {
          ok: false,
          slug: args.slug,
          builtAt: new Date().toISOString(),
          errors: errors.length,
          warnings: warnings.length,
          problems: e.problems,
          artifacts: [],
          ruleDiff: null,
          ruleCounts: summary ? summary.ruleCounts : null,
          ruleSizes: compactRuleSizes(e.ruleSizes || null, verbose),
          assetCount: summary ? summary.assetCount : null,
          runtime: compactRuntime(summary ? summary.runtime : null, verbose),
          runtimeModules: summary ? summary.runtimeModules : [],
          pluginVersion: summary ? summary.pluginVersion : null,
          logFile: e.logFile || null
        }
        if (verbose) {
          out.errorMessages = errors.map((p) => p.message)
          out.warningMessages = warnings.map((p) => p.message)
        }
        return out
      }
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_check',
    description: '对 MMD 项目运行静态门禁：人设/开场白/世界书上限、规则 18000 字节余量与 token/view/inject 一致性、资产与内容库、宿主 CSS、SBK 与官方沙盒校验器。build=true 先重建；publish=true 额外校验公开发布门槛与 v3.5 合规。默认只返回紧凑统计、ruleSizes 与 problems；传 verbose=true 附带全部 ok 行的 checks 与逐条规则大小明细。',
    parameters: {
      slug: slugParam,
      build: { type: 'boolean', description: '是否先重新构建' },
      publish: { type: 'boolean', description: '公开发布前检查：校验固定传输字符（2000–15000）与开场白 ≥200' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => shapeCheckResult(
      await checkProject(rootOf(exec), args.slug, config, { build: args.build === true, publish: args.publish === true }),
      args.verbose === true
    )
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_preview',
    description: '生成 MMD 沙盒隔离预览并返回 URL（能解析工作台 origin 时返回绝对 URL，relativeUrl 保留站内路径）。源文件更新自动重建，未变走缓存，force=true 强制重生成。返回 readyEvent="mmd:ready" 与 recommendedSelectors；默认紧凑返回，verbose=true 附带生成日志与时间戳明细。',
    parameters: {
      slug: slugParam,
      force: { type: 'boolean', description: '是否强制重新生成，默认复用缓存' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => {
      const result = await previewProject(rootOf(exec), args.slug, config, { force: args.force === true })
      const fallbackBase = web && typeof web.getBaseUrl === 'function' ? web.getBaseUrl() : ''
      const absolute = previewAbsoluteUrl(config, result.url, fallbackBase)
      return shapePreviewResult(result, absolute, args.verbose === true)
    }
  })))

  function syncLatestTestDir(outputDir, latestDir) {
    try {
      if (!fs.existsSync(outputDir)) return null
      // latest 是累积镜像：只覆盖同名文件，不清空历史运行留下的截图。
      fs.mkdirSync(latestDir, { recursive: true })
      fs.cpSync(outputDir, latestDir, { recursive: true })
      return latestDir
    } catch {
      return null
    }
  }

  function listLatestFiles(latestDir) {
    const files = []
    const walk = (dir, prefix) => {
      let entries
      try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const entry of entries) {
        const rel = prefix ? prefix + '/' + entry.name : entry.name
        if (entry.isDirectory()) walk(path.join(dir, entry.name), rel)
        else files.push(rel)
      }
    }
    walk(latestDir, '')
    return files.sort()
  }

  function shapeUiTestResult(res, verbose = false) {
    if (verbose) return res
    const out = {
      ok: res.ok,
      slug: res.slug,
      planSource: res.planSource,
      durationMs: res.durationMs,
      outputDir: res.outputDir,
      latestDir: res.latestDir || null,
      latestFiles: Array.isArray(res.latestFiles) ? res.latestFiles : [],
      summary: res.summary,
      steps: res.steps,
      failures: res.failures,
      warnings: res.warnings,
      screenshots: res.screenshots,
      comparisons: res.comparisons,
      preview: res.preview,
      page: res.page,
      plan: res.plan
    }
    const consoleErrors = res.console && Array.isArray(res.console.errors) ? res.console.errors : []
    if (consoleErrors.length) out.consoleErrors = consoleErrors
    if (Array.isArray(res.pageErrors) && res.pageErrors.length) out.pageErrors = res.pageErrors
    if (Array.isArray(res.logErrors) && res.logErrors.length) out.logErrors = res.logErrors
    const net = res.network
    if (net && ((Array.isArray(net.failures) && net.failures.length) || (Array.isArray(net.httpErrors) && net.httpErrors.length))) {
      out.network = net
    }
    return out
  }

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_ui_test',
    description: '用本机 Edge/Chrome/Chromium 的 CDP（需 Node ≥22）运行数据驱动 UI 测试，并同步产出别名目录 .mmd/test/latest/。默认读 src/tests/ui.json，缺失时跑 smoke。支持 open/waitFor/waitForVisible/waitForStable/waitForGone/waitForText/click/tap/hover/type/press/hostTheme/hostPopup/expectCount/expectText/expectAttr/expectVisible/expectValue/expectStyle/expectTargets/reload/screenshot/expectScreenshot/evaluate（evaluate 需 plan.unsafe=true）。reload=keep 保留本次模拟偏好，expectTargets 检查字号与点击区域，expectScreenshot 比较 PNG。默认返回紧凑结果（去掉冗余 console 统计）；传 verbose=true 返回完整原始明细。',
    parameters: {
      slug: slugParam,
      plan: { type: 'object', additionalProperties: true, description: '内联测试计划；省略时读 src/tests/ui.json，再省略时跑通用 smoke' },
      planFile: { type: 'string', description: '项目内计划文件，默认 src/tests/ui.json；显式给出时文件不存在会报错' },
      baselineMode: { type: 'string', enum: ['compare', 'create', 'update'], description: 'expectScreenshot 默认只读比较。create 只新增缺少的基准，update 显式覆盖本次用到的基准' },
      baseUrl: { type: 'string', description: '工作台 origin，如 http://127.0.0.1:61030；省略时优先 config.baseUrl / DSH_WEB_URL，最后用最近一次工作台请求的 Host' },
      headed: { type: 'boolean', description: '是否显示浏览器窗口，默认 headless' },
      browserPath: { type: 'string', description: 'Edge/Chrome/Chromium 可执行文件；省略时自动探测，也可用 MMD_BROWSER_PATH' },
      force: { type: 'boolean', description: '是否强制重建预览，默认复用缓存' },
      timeout: { type: 'number', description: '单步默认超时毫秒，默认 10000，范围 100..120000' },
      verbose: verboseParam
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
          ok: false, slug: args.slug, phase: 'url', code: 'missing-base-url',
          error: '缺少工作台地址：先在 DSH 里打开一次 MMD 工作台，或传 baseUrl / 设置 DSH_WEB_URL'
        }
      }
      let previewUrl = null
      let warmupUrl = null
      try {
        previewUrl = new URL(preview.url, base.endsWith('/') ? base : base + '/').href
        warmupUrl = new URL('/mmd/', base.endsWith('/') ? base : base + '/').href
      } catch (error) {
        return { ok: false, slug: args.slug, phase: 'url', code: 'invalid-base-url', error: '工作台地址无效：' + error.message }
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const testRoot = path.join(dir, '.mmd', 'test')
      const outputDir = path.join(testRoot, stamp)
      const latestBase = path.join(testRoot, 'latest')
      let result
      try {
        result = await runUiPlan({
          url: previewUrl,
          warmupUrl,
          baselineDir: resolveInside(dir, '.mmd/baselines', { mustExist: false, write: true }),
          baselineMode: args.baselineMode,
          plan,
          outputDir,
          browserPath: args.browserPath,
          headed: args.headed === true,
          timeout: args.timeout
        })
      } catch (error) {
        const latestDir = syncLatestTestDir(outputDir, latestBase)
        return {
          ok: false, slug: args.slug, phase: 'browser', code: 'browser-error',
          error: error.message,
          outputDir,
          latestDir,
          latestFiles: latestDir ? listLatestFiles(latestDir) : [],
          preview: { url: previewUrl, relativeUrl: preview.url, cached: preview.cached, rebuilt: preview.rebuilt, buildOk: preview.buildOk, buildAt: preview.buildAt }
        }
      }
      const latestDir = syncLatestTestDir(outputDir, latestBase)
      const fullResult = {
        ...result,
        slug: args.slug,
        planSource,
        outputDir,
        latestDir,
        latestFiles: latestDir ? listLatestFiles(latestDir) : [],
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
      return shapeUiTestResult(fullResult, args.verbose === true)
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_asset',
    description: '查询或管理外链资产表 src/artwork.json（构建不自动注入规则）。action：list 按 type/tag/keyword 过滤；group 按 tag/type/group 分组；put 新增或更新单条资产；put_many 批量新增/更新多条资产并可选写入显式资产组（适合一次导入立绘池）；delete 删除单条资产；groups_set 覆盖显式有序资产组；rule 为单张图片生成 {{art:名}} 候选规则。默认对 data: URL 做摘要截断，verbose=true 返回原始 URL。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', enum: ['list', 'group', 'put', 'put_many', 'delete', 'rule', 'groups_set'], description: 'list（默认）| group | put | put_many | delete | rule | groups_set' },
      name: { type: 'string', description: 'action=put / delete / rule：资产名' },
      src: { type: 'string', description: 'action=put：http(s):// 外链或 data: URL（更新已有资产时可省）' },
      type: { type: 'string', description: 'action=list / group / put：image | audio | video | other' },
      note: { type: 'string', description: 'action=put：资产备注' },
      tags: { type: 'array', items: { type: 'string' }, description: 'action=put：自由标签数组' },
      items: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'action=put_many：资产数组 [{name,src,type?,note?,tags?}]' },
      group: { type: 'object', additionalProperties: true, description: 'action=put_many：可选自动加入/更新的显式资产组 {key,label?,default?,replace?}' },
      tag: { type: 'string', description: 'action=list / group：先按标签过滤（大小写不敏感）' },
      keyword: { type: 'string', description: 'action=list / group：在名字、地址、note、tags 里做包含匹配' },
      groupBy: { type: 'string', description: 'action=group：tag（默认）| type | group' },
      groups: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'action=groups_set：有序资产组 [{key,label?,default?,items:[资产名...]}]' },
      template: { type: 'string', description: 'action=rule：HTML 模板，可用 {src} {name} {alt} {class} {loading}' },
      className: { type: 'string', description: 'action=rule：默认模板的 class，默认 mmd-art' },
      alt: { type: 'string', description: 'action=rule：alt 文本，默认资产名' },
      loading: { type: 'string', description: 'action=rule：lazy 或 eager，默认不加' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      const action = String(args.action || 'list').trim()
      const verbose = args.verbose === true
      const filters = { type: args.type, tag: args.tag, keyword: args.keyword }
      if (action === 'list') {
        const assets = assetList(root, args.slug, filters).map((item) => summarizeAssetItem(item, verbose))
        return { ok: true, slug: args.slug, total: assets.length, assets }
      }
      if (action === 'group') {
        const res = assetGroups(root, args.slug, { ...filters, groupBy: args.groupBy })
        if (verbose) return res
        const groups = (res.groups || []).map((g) => {
          if (Array.isArray(g.items)) {
            return {
              ...g,
              default: g.default ? summarizeAssetItem(g.default, false) : null,
              items: g.items.map((item) => summarizeAssetItem(item, false))
            }
          }
          if (Array.isArray(g.assets)) {
            return { ...g, assets: g.assets.map((item) => summarizeAssetItem(item, false)) }
          }
          return g
        })
        return { ...res, groups }
      }
      if (action === 'put') {
        if (!args.name) throw new Error('action=put 需要 name')
        const res = assetPut(root, args.slug, { name: args.name, src: args.src, type: args.type, note: args.note, tags: args.tags })
        return { ...res, asset: summarizeAssetItem(res.asset, verbose) }
      }
      if (action === 'put_many') {
        if (!Array.isArray(args.items) || !args.items.length) throw new Error('action=put_many 需要非空 items 数组')
        return assetPutMany(root, args.slug, args.items, { group: args.group })
      }
      if (action === 'delete') {
        if (!args.name) throw new Error('action=delete 需要 name')
        return assetDelete(root, args.slug, args.name)
      }
      if (action === 'groups_set') {
        if (!Array.isArray(args.groups)) throw new Error('action=groups_set 需要 groups 数组')
        const res = assetGroupsSet(root, args.slug, args.groups)
        if (verbose) return res
        const { artwork, ...compact } = res
        return compact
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
      throw new Error('action 只能是 list / group / put / put_many / delete / rule / groups_set')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_content',
    description: '读写 schema 内容库。action：summary / schema_get / schema_set / record_list（分页投影排序过滤）/ record_get / record_put / record_delete / record_move / singleton_get / singleton_put / singleton_patch（JSON Merge Patch 或 RFC 6901 pointer，支持 dryRun）/ validate。写前校验，失败不落盘。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', required: true, enum: ['summary', 'schema_get', 'schema_set', 'record_list', 'record_get', 'record_put', 'record_delete', 'record_move', 'singleton_get', 'singleton_put', 'singleton_patch', 'validate'], description: 'summary | schema_get | schema_set | record_list | record_get | record_put | record_delete | record_move | singleton_get | singleton_put | singleton_patch | validate' },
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
      singletonPatch: { type: 'object', additionalProperties: true, description: 'singleton_patch：JSON Merge Patch 对象；与 pointer 二选一' },
      pointer: { type: 'string', description: 'singleton_patch：RFC 6901 JSON Pointer；与 singletonPatch 二选一' },
      value: { type: 'json', description: 'singleton_patch：pointer 写入/追加的值，set / add 时必填，可为任意 JSON 值' },
      op: { type: 'string', description: 'singleton_patch：set（默认）| remove | add；只能与 pointer 一起使用' },
      dryRun: { type: 'boolean', description: 'singleton_patch：true 时只计算并返回 wouldChange/changes，不写文件' },
      schema: { type: 'object', additionalProperties: true, description: 'schema_set：完整 content.schema.json 对象' }
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      if (args.action === 'summary') {
        const res = contentOverview(root, args.slug)
        return {
          ok: true,
          slug: res.slug,
          mode: res.mode,
          file: res.file,
          schema: res.schema,
          records: res.counts ? res.counts.records : 0,
          collections: res.collections,
          singletons: res.singletons
        }
      }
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
    description: '读写项目世界书 src/worldbook.json。允许 0 条，可删除最后一条，无需占位。action=summary 列条目摘要（含 disable、probability 与固定传输字数统计）；index 导出不含正文的轻量元数据索引（供前端字数明细嵌入）；simulate 按平台固定 4 条扫描窗口（排除第一句话、去重计数）估算固定 + 触发字数；get 按 comment 或 uid 取；put 增改单条；put_many 批量原子增改多条并即时返回 constantChars 预算；delete 删除；keys 设置 key/keysecondary；lint 检查绿灯 key 与 scanDepth。',
    parameters: {
      slug: slugParam,
      action: { type: 'string', required: true, enum: ['summary', 'index', 'simulate', 'get', 'put', 'put_many', 'delete', 'keys', 'lint'], description: 'summary | index | simulate | get | put | put_many | delete | keys | lint' },
      comment: { type: 'string', description: '条目标题；get/put/delete/keys 用' },
      uid: { type: 'number', description: '条目 uid；没有 comment 时用' },
      entry: { type: 'object', additionalProperties: true, description: 'put：完整条目；省略字段按默认值补齐' },
      entries: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'put_many：批量条目数组 [{comment,content,constant?,key?,keysecondary?,position?,depth?,order?,disable?,probability?}]' },
      keys: { type: 'string', description: 'keys：JSON 数组文本，如 ["莉娅","Lia"]，或逗号分隔' },
      keysecondary: { type: 'string', description: 'keys：次关键词，JSON 数组文本或逗号分隔' },
      messages: { type: 'array', items: { type: 'json' }, description: 'simulate：聊天消息列表（字符串或 {role,content,opening?} 对象，自动排除 opening 并取末尾最多 4 条）' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const root = rootOf(exec)
      if (args.action === 'summary') return worldbookOverview(root, args.slug)
      if (args.action === 'index') return worldbookIndex(root, args.slug)
      if (args.action === 'simulate') return worldbookSimulate(root, args.slug, { messages: args.messages })
      if (args.action === 'get') return worldbookRead(root, args.slug, { comment: args.comment, uid: args.uid })
      if (args.action === 'put') {
        const res = worldbookPut(root, args.slug, { comment: args.comment, uid: args.uid, entry: args.entry })
        if (args.verbose === true) return res
        const e = res.entry || {}
        return {
          ok: true,
          slug: args.slug,
          uid: e.uid,
          comment: e.comment,
          constant: e.constant === true,
          disable: e.disable === true,
          probability: e.probability,
          chars: String(e.content || '').length,
          path: res.path,
          bytes: res.bytes
        }
      }
      if (args.action === 'put_many') {
        if (!Array.isArray(args.entries) || !args.entries.length) throw new Error('put_many 需要非空 entries 数组')
        return worldbookPutMany(root, args.slug, args.entries)
      }
      if (args.action === 'delete') return worldbookDelete(root, args.slug, { comment: args.comment, uid: args.uid })
      if (args.action === 'keys') return worldbookSetKeys(root, args.slug, { comment: args.comment, uid: args.uid, keys: args.keys, keysecondary: args.keysecondary })
      if (args.action === 'lint') return worldbookLint(root, args.slug)
      throw new Error('action 只能是 summary / index / simulate / get / put / put_many / delete / keys / lint')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_publish',
    description: '设计、读写并按平台 v3.5 细则校验 MMD 公开投递信息（src/publish.json）。action：catalog 查官方 53 分区目录与规则；get 读当前发布信息与合规状态（不含全量分区表）；set 更新并校验落盘；check 按公开发布标准跑完整合规门禁并输出可直接粘贴的发布清单 sheet。',
    parameters: {
      action: { type: 'string', required: true, enum: ['catalog', 'get', 'set', 'check'], description: 'catalog | get | set | check' },
      slug: { type: 'string', description: '项目 slug；除 catalog 外必填' },
      title: { type: 'string', description: 'action=set：作品标题（≤140 字符）' },
      intro: { type: 'string', description: 'action=set：作品简介（≤140 字符）' },
      partitions: { type: 'array', items: { type: 'string' }, description: 'action=set：官方分区名数组（默认 NSFW 勿勾选 SFW）' },
      tags: { type: 'array', items: { type: 'string' }, description: 'action=set：自定义补充标签数组（最多 20 个，不带 #）' },
      origin: { type: 'string', enum: ['original', 'repost', 'adapted'], description: 'action=set：original | repost | adapted' },
      cover: { type: 'string', description: 'action=set：封面引用（src/cover.<ext>、@资产名、http(s):// 或 data:image URL，传空字符串清除）' },
      openings: { type: 'array', items: { type: 'string' }, description: 'action=set：开场选项数组（最多 5 条，传 [] 清空）' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const action = String(args.action || '').trim()
      const verbose = args.verbose === true
      if (action === 'catalog') return publishCatalog()
      if (!args.slug) throw new Error(action + ' 需要 slug')
      const root = rootOf(exec)
      if (action === 'get') return publishGet(root, args.slug, { includeCatalog: false, includeSheet: verbose })
      if (action === 'set') {
        const patch = {}
        for (const k of ['title', 'intro', 'partitions', 'tags', 'origin', 'cover', 'openings']) {
          if (args[k] !== undefined) patch[k] = args[k]
        }
        const res = publishSet(root, args.slug, patch)
        if (verbose) return res
        const { sheet, ...compact } = res
        return compact
      }
      if (action === 'check') return publishCheck(root, args.slug)
      throw new Error('action 只能是 catalog / get / set / check')
    }
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_export',
    description: '将已构建的 MMD 项目打包导出为标准 Character Card V2 整卡产物：.mmd/card-v2.json 与带 chara tEXt 块的 .mmd/card-v2.png（自动做 PNG 往返解码自检）。导入整卡前须在平台新建卡并在首次保存前切换为「使用新版」（chatVersion: 1）。',
    parameters: {
      slug: slugParam,
      format: { type: 'string', enum: ['all', 'v2-json', 'v2-png'], description: '导出格式：all（默认）| v2-json | v2-png' },
      build: { type: 'boolean', description: '是否在导出前强制重新执行 mmd_build' },
      coverFile: { type: 'string', description: '可选：项目内图片封面相对路径' }
    },
    output,
    timeoutMs: 300000,
    execute: async (args, exec) => exportCard(rootOf(exec), args.slug, config, {
      format: args.format || 'all',
      build: args.build === true,
      coverFile: args.coverFile || ''
    })
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'mmd_host_style',
    description: '管理 MMD 宿主弹窗换肤样式（[data-host] 平铺 CSS，挂载至 sbk.config.json.hostStyles）。action：catalog 查全部 21 个开放根分组与未开放列表；get 读项目当前宿主样式与校验结果；scaffold 生成 core（9 根）或 all（21 根）平铺 CSS 脚手架并挂载；set 写入自定义宿主 CSS 或开关启用状态；validate 只校验给定 CSS 文本不落盘。',
    parameters: {
      action: { type: 'string', required: true, enum: ['catalog', 'get', 'scaffold', 'set', 'validate'], description: 'catalog | get | scaffold | set | validate' },
      slug: { type: 'string', description: '项目 slug；get / scaffold / set 必填' },
      file: { type: 'string', description: '样式相对路径（位于 src/styles/ 下），默认 styles/host.css' },
      preset: { type: 'string', enum: ['core', 'all'], description: 'action=scaffold：core（核心 9 根）| all（完整 21 根，默认）' },
      css: { type: 'string', description: 'action=set / validate：平铺 [data-host] CSS 文本' },
      enabled: { type: 'boolean', description: 'action=set：是否在 sbk.config.json.hostStyles 中启用/停用该文件' },
      attach: { type: 'boolean', description: 'action=scaffold：生成后是否自动挂载到 hostStyles，默认 true' },
      overwrite: { type: 'boolean', description: 'action=scaffold：目标已存在时是否覆盖，默认 true' },
      strict: { type: 'boolean', description: 'action=set：校验不通过时是否拒绝写入，默认 false' },
      dryRun: { type: 'boolean', description: 'action=scaffold：仅返回模板与校验结果不写盘' },
      verbose: verboseParam
    },
    output,
    timeoutMs: 120000,
    execute: async (args, exec) => {
      const action = String(args.action || '').trim()
      const verbose = args.verbose === true
      if (action === 'catalog') return hostStyleCatalog()
      if (action === 'validate') {
        if (typeof args.css !== 'string') throw new Error('action=validate 需要 css 字符串')
        return validateHostStyleCss(args.css, { strictHostOnly: true })
      }
      if (!args.slug) throw new Error(action + ' 需要 slug')
      const root = rootOf(exec)
      if (action === 'get') return hostStyleGet(root, args.slug, { file: args.file })
      if (action === 'scaffold') {
        const res = hostStyleScaffold(root, args.slug, {
          file: args.file,
          preset: args.preset || 'all',
          attach: args.attach !== false,
          overwrite: args.overwrite !== false,
          dryRun: args.dryRun === true
        })
        if (verbose || args.dryRun === true) return res
        const { css, ...compact } = res
        return compact
      }
      if (action === 'set') {
        const res = hostStyleSet(root, args.slug, {
          file: args.file,
          css: args.css,
          enabled: args.enabled,
          strict: args.strict === true
        })
        if (verbose) return res
        const { css, ...compact } = res
        return compact
      }
      throw new Error('action 只能是 catalog / get / scaffold / set / validate')
    }
  })))

  ctx.effect(() => () => { for (const d of disposers) try { d() } catch {} }, 'dsh-mmd-sandbox: tools')
}
