import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pythonOf, run } from '../engine/helpers.mjs'
import { resolveInside, writeAtomic } from '../engine/fs-safe.mjs'

const script = fileURLToPath(new URL('./visual-diff.py', import.meta.url))
export function validateVisualStep(step) {
  const name = step.expectScreenshot
  if (!/^[\w.-]+(?:\/[\w.-]+)*\.png$/i.test(name) || name.split('/').some(part => /^\.{1,2}$/.test(part))) {
    throw new Error('expectScreenshot 需要相对 PNG 名称，如 dark/settings.png')
  }
  const { tolerance = 0, maxDiffRatio = 0 } = step
  if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255) throw new Error('tolerance 需要 0..255 的整数')
  if (!Number.isFinite(maxDiffRatio) || maxDiffRatio < 0 || maxDiffRatio > 1) throw new Error('maxDiffRatio 需要 0..1 的数值')
}

export async function compareScreenshot(step, actual, context) {
  const { width, height, mobile } = context.viewport
  const key = width + 'x' + height + (mobile ? '-mobile' : '-desktop') + '/' + step.expectScreenshot
  const { baselineDir, baselineMode, comparisons } = context
  const result = { key, actual, ok: false, mode: baselineMode }
  comparisons.push(result)
  if (!baselineDir) throw new Error('截图比较需要独立的 baselineDir')
  if (baselineMode !== 'compare') fs.mkdirSync(baselineDir, { recursive: true })
  if (!fs.existsSync(baselineDir)) throw new Error('没有截图基准，请显式使用 baselineMode=create')
  const file = resolveInside(baselineDir, key, { write: true, mustExist: false })
  result.baseline = file
  if (baselineMode === 'update' || (baselineMode === 'create' && !fs.existsSync(file))) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (baselineMode === 'create') fs.copyFileSync(actual, file, fs.constants.COPYFILE_EXCL)
    else writeAtomic(file, fs.readFileSync(actual))
    result.recorded = result.ok = true
    return result
  }
  if (!fs.existsSync(file)) throw new Error('缺少截图基准 ' + key + '，请用 baselineMode=create 建立')
  const diff = actual.slice(0, -4) + '.diff.png'
  const py = await pythonOf()
  const { code, stdout, stderr } = await run(py.cmd, [...py.args, '-B', script, file, actual, diff, String(step.tolerance ?? 0)], { timeout: 30000 })
  if (code !== 0) throw new Error('截图比较失败，请检查 Python Pillow 和 PNG 文件。' + stderr.slice(-320))
  Object.assign(result, JSON.parse(stdout), { maxDiffRatio: step.maxDiffRatio ?? 0, tolerance: step.tolerance ?? 0 })
  if (result.changedPixels) result.diff = diff
  result.ok = !result.sizeMismatch && result.ratio <= result.maxDiffRatio
  if (!result.ok) throw new Error('截图差异 ' + key + ' ' + (result.ratio * 100).toFixed(3) + '% ' +
    (result.sizeMismatch ? '尺寸不一致' : '超过设定阈值'))
  return result
}
