"""Exercise table reflow with enlarged text, separate from viewport resizing and page zoom."""

from pathlib import Path

from common import Suite, chromium, enter, go, open_demo

suite = Suite("large table text")

inspect_tables = Path(__file__).with_name("large-table-text.js").read_text(encoding="utf-8")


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

suite.check("Multiple table views were exercised at all six widths", suite.passed >= 60)
suite.done()
