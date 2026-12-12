// Runs inside the isolated test browser. Probe without dispatching clicks.
export function inspectTargets(selector, { minSize = 32, fontScale = 1, singleLine = false }) {
  const targets = Array.from(document.documentElement.querySelectorAll(selector))
  const original = new Map()
  const scroll = new Map()
  const issues = []
  const issue = (index, reason, detail) => {
    if (issues.length < 40) issues.push({ index, reason, detail })
  }
  const desc = el => el ? el.tagName + (el.id ? '#' + el.id : '') + '.' + Array.from(el.classList || []).join('.') : 'viewport'
  for (const el of targets) {
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (!scroll.has(node)) scroll.set(node, [node.scrollLeft, node.scrollTop])
    }
    if (fontScale !== 1) {
      for (const node of [el, ...el.querySelectorAll('*')]) {
        if (node.style && !original.has(node)) original.set(node, [node.getAttribute('style'), parseFloat(getComputedStyle(node).fontSize)])
      }
    }
  }
  try {
    for (const [node, [, size]] of original) {
      node.style.setProperty('transition', 'none', 'important')
      node.style.setProperty('font-size', size * fontScale + 'px', 'important')
    }
    targets.forEach((el, i) => {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
        issue(i, 'hidden', desc(el))
        return
      }
      if (el.matches(':disabled,[aria-disabled="true"]')) issue(i, 'disabled', desc(el))
      if (r.width < minSize || r.height < minSize) issue(i, 'small', [r.width, r.height])
      const lines = []
      let overflow = false
      for (const node of [el, ...el.querySelectorAll('*')]) {
        if (!overflow && node.clientWidth && (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)) {
          issue(i, 'overflow', desc(node))
          overflow = true
        }
        if (singleLine) for (const child of node.childNodes) {
          if (child.nodeType !== 3 || !child.textContent.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(child)
          for (const box of range.getClientRects()) if (box.width) lines.push(box)
        }
      }
      if (lines.length && Math.max(...lines.map(b => b.top)) >= Math.min(...lines.map(b => b.bottom))) issue(i, 'wrapped', desc(el))
      // Compare in a single scroll position. Coordinates from different scroll offsets are not comparable.
      for (let j = 0; j < i; j++) {
        const other = targets[j]
        if (other.contains(el) || el.contains(other)) continue
        const b = other.getBoundingClientRect()
        if (Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 &&
            Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1) issue(i, 'overlap', j)
      }
      for (const [u, v] of [[.5,.5],[.2,.5],[.8,.5],[.5,.2],[.5,.8]]) {
        const x = r.left + u * r.width, y = r.top + v * r.height
        const hit = document.elementFromPoint(x, y)
        if (!el.contains(hit)) {
          issue(i, hit ? 'blocked' : 'outside', { x: Math.round(x), y: Math.round(y), hit: desc(hit) })
          break
        }
      }
    })
    return { count: targets.length, fontScale, issues }
  } finally {
    for (const [node, [style]] of original) {
      if (style == null) node.removeAttribute('style')
      else node.setAttribute('style', style)
    }
    for (const [node, [left, top]] of scroll) {
      if (node.scrollLeft !== left || node.scrollTop !== top) node.scrollTo({ left, top, behavior: 'instant' })
    }
  }
}
