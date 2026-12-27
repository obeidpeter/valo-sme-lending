// Enlarge computed sizes together so inherited sizes only double once. Measure
// each visible table against its original space, then restore the inline styles.
async () => {
  await document.fonts.ready
  const tables = [...document.querySelectorAll('main .table')].filter(t => t.offsetWidth)
  const fullWidth = parent => {
    const style = getComputedStyle(parent)
    return parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  }
  const sizeOf = el => parseFloat(getComputedStyle(el).fontSize)
  const original = tables.map(sizeOf)
  const widths = tables.map(t => fullWidth(t.parentElement))
  const nodes = new Set(tables.flatMap(t => [t.parentElement, t, ...t.querySelectorAll('*')]))
  const sizes = [...nodes].map(el => [el, el.style.fontSize, sizeOf(el)])
  const spills = []
  try {
    for (const [el, , size] of sizes) el.style.fontSize = size * 2 + 'px'
    for (const [i, t] of tables.entries()) {
      if (sizeOf(t) !== original[i] * 2) throw Error('Table text did not double.')
      const cells = t.querySelectorAll('tbody th, tbody td, tfoot th, tfoot td')
      const clipped = [...cells].findIndex(cell => cell.scrollWidth > cell.clientWidth + 2)
      if (t.scrollWidth > widths[i] + 2 || clipped >= 0)
        spills.push([t.caption?.textContent, t.scrollWidth, Math.round(widths[i]), clipped])
    }
  } finally {
    for (const [el, initial] of sizes) el.style.fontSize = initial
  }
  return [tables.length, spills]
}
