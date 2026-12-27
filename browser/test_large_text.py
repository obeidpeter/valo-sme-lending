"""Exercise table reflow with enlarged text, separate from viewport resizing and page zoom."""

from common import Suite, chromium, enter, go, open_demo

suite = Suite("large table text")

# Enlarge computed sizes together, so inherited sizes only double once. Measure each
# visible table against its original content box. Production markup and data stay intact.
inspect_tables = """async () => {
  await document.fonts.ready
  const tables = [...document.querySelectorAll('main .table')].filter(t => t.offsetWidth)
  const fullWidth = parent => {
    const style = getComputedStyle(parent)
    return parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  }
  const widths = tables.map(t => fullWidth(t.parentElement))
  const nodes = new Set(tables.flatMap(t => [t.parentElement, t, ...t.querySelectorAll('*')]))
  const sizes = [...nodes].map(el => [el, el.style.fontSize, parseFloat(getComputedStyle(el).fontSize)])
  const spills = []
  try {
    for (const [el, , size] of sizes) el.style.fontSize = (size * 2) + 'px'
    for (const [i, t] of tables.entries()) {
      const cells = t.querySelectorAll('tbody th, tbody td, tfoot th, tfoot td')
      const clipped = [...cells].some(cell => cell.scrollWidth > cell.clientWidth + 2)
      if (t.scrollWidth > widths[i] + 2 || clipped)
        spills.push([t.caption?.textContent, t.scrollWidth, Math.round(widths[i]), clipped])
    }
  } finally {
    for (const [el, initial] of sizes) el.style.fontSize = initial
  }
  return [tables.length, spills]
}"""


def measure(page, label):
    for width in (320, 390, 640, 768, 1024, 1440):
        page.set_viewport_size({"width": width, "height": 900})
        count, problems = page.evaluate(inspect_tables)
        if count:
            suite.check(f"{label} at {width}px with double text", not problems, problems)


with chromium() as browser:
    for who, stage, routes in (
        ("sme", "late", ["payments", "loan"]),
        ("cedar", "late", ["collections"]),
        ("fund", "late", ["capital", "exposure", "receipts", "losses"]),
        ("ops", "dispute", ["reconciliation"]),
    ):
        current = open_demo(browser, reduced_motion="reduce")
        enter(current, who, stage)
        for route in routes:
            go(current, route)
            measure(current, f"{who}/{route}")
        current.context.close()

    for route in ("facilities", "triage", "decisions"):
        current = open_demo(browser, path="#/library/" + route, reduced_motion="reduce")
        current.locator(".reading h1").wait_for()
        measure(current, "library/" + route)
        current.context.close()

suite.check("Multiple table views were exercised at all six widths", suite.passed >= 18)
suite.done()
