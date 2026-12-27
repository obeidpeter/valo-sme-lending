"""Shared helpers for the browser checks. Requires Playwright for Python and Chromium (CHROME_BIN)."""

import sys
from contextlib import contextmanager
from os import getenv
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DEMO = Path(getenv("VALO_DEMO") or ROOT / "Valo-Demo.html").resolve()
SHOTS = Path(getenv("VALO_SHOTS")) if getenv("VALO_SHOTS") else None
WIDTHS = (320, 390, 768, 1440)


class Suite:
    """Prints one line per check and fails the run at the end, so one failure never hides the next."""

    def __init__(self, name):
        self.name, self.passed, self.failed = name, 0, []

    def check(self, label, ok, detail=""):
        if ok:
            self.passed += 1
        else:
            self.failed.append(label)
        print(
            ("PASS " if ok else "FAIL ")
            + label
            + ("" if ok or detail == "" else "  >> " + str(detail)[:300]),
            flush=True,
        )
        return bool(ok)

    def done(self):
        print(f"{self.name}: {self.passed} passed, {len(self.failed)} failed", flush=True)
        # On GitHub, a suite that is run on its own leaves its failures as notes on the run.
        if getenv("GITHUB_ACTIONS") == "true" and not getenv("VALO_RUNNER"):
            for label in self.failed[:8]:
                print(f"::error title={self.name}::{label.replace('%', '%25')[:900]}", flush=True)
        sys.exit(1 if self.failed else 0)


@contextmanager
def chromium():
    with engine("chromium") as b:
        yield b


@contextmanager
def engine(name):
    """name: chromium, firefox or webkit. Only Chromium takes CHROME_BIN and the sandbox switch."""
    with sync_playwright() as p:
        options = (
            {"executable_path": getenv("CHROME_BIN") or None, "args": ["--no-sandbox"]}
            if name == "chromium"
            else {}
        )
        b = getattr(p, name).launch(**options)
        try:
            yield b
        finally:
            b.close()


def open_demo(browser, width=1440, height=1000, path="", context=None, **options):
    """Opens the single-file demo. page.problems collects script errors, page.sent every non-local request."""
    context = context or browser.new_context(viewport={"width": width, "height": height}, **options)
    page = context.new_page()
    page.set_default_timeout(6000)
    page.problems, page.sent = [], []
    page.on("pageerror", lambda e: page.problems.append(str(e)))
    page.on("console", lambda m: page.problems.append(m.text) if m.type == "error" else None)
    page.on(
        "request",
        lambda r: (
            page.sent.append(r.url) if not r.url.startswith(("file:", "data:", "blob:")) else None
        ),
    )
    page.goto(DEMO.as_uri() + path)
    page.wait_for_function("!document.documentElement.classList.contains('booting')")
    return page


def h1(page):
    return page.locator("#root h1").first.inner_text()


def controls(page):
    page.locator('[data-act="controls"]:visible').first.click()
    page.locator("#modal[open]").wait_for()


# A page is drawn again a moment after a role, a sample or the address changes, so a test that reads it
# at once can catch the page before. BEFORE marks what is on screen now, and DRAWN is true once a new
# drawing has replaced it. Every drawing replaces all of #root.
BEFORE = "document.querySelector('#root > *')?.setAttribute('data-before', '')"
DRAWN = "!document.querySelector('#root > [data-before]')"
SHUT = "!document.querySelector('#modal').open"


def role(page, name):
    """name: sme, cedar, grove, fund, ops or ops2. Returns once that persona's page is drawn."""
    controls(page)
    page.evaluate(BEFORE)
    page.locator(f'#modal [data-act="persona:{name}"]').click()
    page.wait_for_function(f"{SHUT} && {DRAWN}")


def sample(page, stage):
    """stage: draft, review, offers, accepted, active, late, dispute or settled.
    Returns once the sample's first page is drawn."""
    controls(page)
    page.evaluate(BEFORE)
    page.locator(f'#modal [data-act="sample:{stage}"]').click()
    # An example with changes asks before it is replaced. An untouched one is replaced at once.
    again = f'#modal [data-act="replace:{stage}"]'
    page.wait_for_function(f"{SHUT} || document.querySelector('{again}')")
    if page.locator(again).count():
        page.locator(again).click()
    page.wait_for_function(f"{SHUT} && {DRAWN}")


# The evidence and research pages are the demo's second file, read when one of them is first opened.
SHELF = ("lab", "triage", "facilities", "routes", "decisions")


def go(page, name):
    """Opens a workspace page and returns once it is drawn."""
    moved = page.evaluate(
        "p => { const to = '#/app/' + p; if (location.hash === to) return false; "
        + BEFORE
        + "; location.hash = to; return true }",
        name,
    )
    if moved:
        page.wait_for_function(DRAWN)
    page.wait_for_timeout(80)
    if name.split("/")[0] in SHELF:
        page.locator("#workspace .shelf, #workspace .notice.bad").first.wait_for()


def enter(page, who="sme", stage="offers"):
    """Opens the instant tour, then a sample and a persona."""
    page.locator('[data-act="try"]:visible').first.click()
    page.locator(".work").wait_for()
    if stage != "offers":
        sample(page, stage)
    if who != "sme":
        role(page, who)


def overflow(page):
    return page.evaluate("document.documentElement.scrollWidth - innerWidth")


def shot(page, name, full=False):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / (name + ".png")), full_page=full)
