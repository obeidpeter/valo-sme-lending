"""Optional QA only. Requires Playwright for Python and Chromium."""

import json
from os import getenv
from pathlib import Path

from playwright.sync_api import sync_playwright

here = Path(__file__).resolve().parent
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=getenv("CHROME_BIN"), args=["--no-sandbox"])
    for label, width, height in [("desktop", 1440, 1060), ("mobile", 390, 844)]:
        errors = []
        page = browser.new_page(viewport={"width": width, "height": height}, accept_downloads=True)
        page.on("pageerror", lambda e: (print("Page error", e), errors.append(str(e))))
        page.on("console", lambda msg: print(msg.text[:300]) if msg.type == "error" else None)
        page.goto((here / "Valo-Ethereum-Lab.html").as_uri())
        page.locator("#save:enabled").wait_for(timeout=8000)
        assert "18 of 18" in page.locator("#result").inner_text()
        page.screenshot(path=str(here / ("lab-" + label + ".png")), full_page=True)
        rows = page.locator("#view summary b:first-child")
        assert rows.count() == 4 and all(
            x.startswith("Cedar example · ") for x in rows.all_inner_texts()
        )
        assert "cannot show that the invoice is genuine" in page.locator(".info").inner_text()
        page.locator("#view summary").first.click()
        page.locator('[data-change="0"]').click()
        assert "Mismatch" in page.locator("#match0").inner_text()
        page.locator('[data-change="0"]').click()
        assert "Original matches" in page.locator("#match0").inner_text()
        check_width = "document.documentElement.scrollWidth <= window.innerWidth"
        assert page.evaluate(check_width)
        page.locator('[data-view="checks"]').click()
        assert page.locator(".checks div").count() == 18
        assert page.evaluate(check_width)
        page.locator('[data-view="blocks"]').click()
        assert page.locator("#items details").count() == 22
        page.select_option("#filter", "fail")
        assert page.locator("#items details").count() == 11
        page.locator("#items summary").first.click()
        assert page.evaluate(check_width)
        page.locator("#rerun").click()
        page.locator("#save:enabled").wait_for(timeout=8000)
        with page.expect_download() as event:
            page.locator("#save").click()
        saved = json.loads(Path(event.value.path()).read_text(encoding="utf8"))
        assert saved == json.loads((here / "evidence.json").read_text(encoding="utf8"))
        assert not errors
        print(label, "pass")
    browser.close()
