/**
 * Single source of truth for project-relative file paths that the engine and
 * workbench are allowed to write. Kept in one module so server validation and
 * client UI editability never drift apart.
 */

export const WRITABLE_STATIC_FILES = [
  'src/persona.txt',
  'src/beginning.txt',
  'src/worldbook.json',
  'src/publish.json',
  'src/content.json',
  'src/content.schema.json',
  'src/sbk.config.json',
  'src/artwork.json'
]

const STATIC_SET = new Set(WRITABLE_STATIC_FILES)

const DYNAMIC_PATTERNS = [
  /^src\/presets\/.+\.json$/,
  /^src\/rules\/.+\.(js|css|html|txt)$/,
  /^src\/styles\/.+\.css$/,
  /^src\/tests\/.+\.json$/,
  /^src\/(views|content\.views)\/.+\.(mjs|js|txt|html|css)$/
]

export function normalizeRelPath(rel) {
  return String(rel || '').replace(/\\/g, '/')
}

/**
 * Check whether a project-relative path is writable.
 * customContentFile is the normalized 'src/...' path when project.json sets a
 * non-default content.file.
 */
export function isAllowedProjectWrite(rel, customContentFile = null) {
  const normalized = normalizeRelPath(rel)
  if (STATIC_SET.has(normalized)) return true
  if (DYNAMIC_PATTERNS.some((re) => re.test(normalized))) return true
  if (customContentFile && normalized === normalizeRelPath(customContentFile)) return true
  return false
}

/**
 * Export serializable whitelist rules for the browser workbench so the file
 * tree uses the exact same write boundaries as the server.
 */
export function clientWriteWhitelist(customContentFile = null) {
  const staticFiles = customContentFile
    ? [...new Set([...WRITABLE_STATIC_FILES, normalizeRelPath(customContentFile)])]
    : WRITABLE_STATIC_FILES.slice()
  return {
    staticFiles,
    patterns: DYNAMIC_PATTERNS.map((re) => re.source)
  }
}
