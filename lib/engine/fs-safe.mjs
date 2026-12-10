import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

function inside(base, target) {
  const rel = path.relative(base, target)
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))
}

function fail(rel) {
  throw new Error('路径越界：' + (rel || '.'))
}

function lexicalRel(rel) {
  if (typeof rel !== 'string') throw new Error('路径必须是字符串')
  if (rel.includes('\0')) throw new Error('路径包含非法字符')
  if (path.isAbsolute(rel)) fail(rel)
  const normalized = path.normalize(rel || '.')
  if (normalized === '..' || normalized.startsWith('..' + path.sep)) fail(rel)
  return normalized === '.' ? '' : normalized
}

export function realpathNative(p) {
  try { return fs.realpathSync.native(p) } catch { return fs.realpathSync(p) }
}

const realpath = realpathNative

/**
 * Resolve a project-relative path and keep every existing component inside
 * base. Lexical traversal is rejected before touching disk; symlinks are
 * resolved with realpath so a link cannot smuggle a read or write outside.
 *
 * opts.mustExist (default true) rejects a missing final path.
 * opts.write rejects a symlink at the final path, since rename(2) would
 * replace the link itself while a plain write would follow it.
 */
export function resolveInside(base, rel, opts = {}) {
  const basePath = path.resolve(String(base || ''))
  let realBase
  try { realBase = realpath(basePath) } catch { throw new Error('路径不存在：' + basePath) }
  const clean = lexicalRel(String(rel === undefined || rel === null ? '' : rel))
  const candidate = clean ? path.join(realBase, clean) : realBase
  if (!inside(realBase, candidate)) fail(clean || rel)

  let stat = null
  try { stat = fs.lstatSync(candidate) } catch {}
  if (stat) {
    let realCandidate
    try { realCandidate = realpath(candidate) } catch { fail(clean || rel) }
    if (!inside(realBase, realCandidate)) fail(clean || rel)
    if (opts.write && stat.isSymbolicLink()) fail(clean || rel)
  } else {
    // A new file inherits the containment of its nearest existing directory.
    let parent = path.dirname(candidate)
    let realParent = null
    while (parent !== path.dirname(parent)) {
      try {
        realParent = realpath(parent)
        break
      } catch { parent = path.dirname(parent) }
    }
    if (!realParent) realParent = realBase
    if (!inside(realBase, realParent)) fail(clean || rel)
    if (opts.mustExist !== false) throw new Error('文件不存在：' + (clean || rel))
  }
  if (opts.mustExist !== false && !fs.existsSync(candidate)) throw new Error('文件不存在：' + (clean || rel))
  return candidate
}

function modeOf(file) {
  try { return fs.statSync(file).mode & 0o777 } catch { return null }
}

function tempName(file) {
  return path.join(path.dirname(file), '.' + path.basename(file) + '.' + process.pid + '.' +
    crypto.randomBytes(6).toString('hex') + '.tmp')
}

function stage(file, data, mode) {
  const tmp = tempName(file)
  let fd = null
  try {
    fd = fs.openSync(tmp, 'wx', mode == null ? 0o666 : mode)
    fs.writeFileSync(fd, data)
    try { fs.fsyncSync(fd) } catch {}
    fs.closeSync(fd)
    fd = null
    return tmp
  } catch (error) {
    if (fd !== null) { try { fs.closeSync(fd) } catch {} }
    try { fs.unlinkSync(tmp) } catch {}
    throw error
  }
}

function checkWritableTarget(file) {
  let stat = null
  try { stat = fs.lstatSync(file) } catch {}
  if (stat && stat.isSymbolicLink()) throw new Error('拒绝写入符号链接：' + path.basename(file))
  if (stat && stat.isDirectory()) throw new Error('目标是目录：' + path.basename(file))
  return stat
}

/**
 * Write one file through a sibling temp file and rename. The target's mode is
 * preserved when it already exists. On failure the temp file is removed and
 * the previous target is never truncated.
 */
export function writeAtomic(file, data, opts = {}) {
  const target = path.resolve(String(file || ''))
  if (opts.mkdir === true) fs.mkdirSync(path.dirname(target), { recursive: true })
  const stat = checkWritableTarget(target)
  const tmp = stage(target, data, stat ? stat.mode & 0o777 : null)
  try {
    fs.renameSync(tmp, target)
  } catch (error) {
    try { fs.unlinkSync(tmp) } catch {}
    throw error
  }
  return target
}

/**
 * Stage several files first, then rename them as one transaction. If any
 * rename fails, already-renamed targets are restored from memory (or deleted
 * when they did not exist), and every remaining temp file is removed.
 */
export function writeAtomicMany(entries) {
  if (!Array.isArray(entries) || !entries.length) throw new Error('writeAtomicMany 需要非空数组')
  const staged = []
  const backups = new Map()
  try {
    for (const entry of entries) {
      const target = path.resolve(String(entry && entry.file || ''))
      const stat = checkWritableTarget(target)
      if (stat) backups.set(target, { data: fs.readFileSync(target), mode: stat.mode & 0o777 })
      else backups.set(target, null)
      staged.push({ target, tmp: stage(target, entry.data, stat ? stat.mode & 0o777 : null) })
    }
  } catch (error) {
    for (const item of staged) { try { fs.unlinkSync(item.tmp) } catch {} }
    throw error
  }
  const committed = []
  try {
    for (const item of staged) {
      fs.renameSync(item.tmp, item.target)
      committed.push(item)
    }
  } catch (error) {
    for (const item of committed) {
      const backup = backups.get(item.target)
      try {
        if (backup === null) fs.unlinkSync(item.target)
        else writeAtomic(item.target, backup.data)
      } catch {}
    }
    for (const item of staged) { try { fs.unlinkSync(item.tmp) } catch {} }
    throw error
  }
  return entries.map((entry) => path.resolve(String(entry.file)))
}
