"""Landing page, calculator and public information pages (V01, V02, V03). Set AXE_JS to add the axe-core pass."""

from os import getenv
from pathlib import Path
from tempfile import TemporaryDirectory

from common import DEMO, WIDTHS, Suite, chromium, controls, h1, open_demo, overflow, shot

s = Suite("landing")
HEIGHTS = {320: 640, 390: 844, 768: 1024, 1440: 1000}
LABEL = """() => {const p=document.querySelector('.pill'),r=p.getBoundingClientRect(),f=document.querySelector('input,select,textarea')
  return {text:p.innerText,seen:r.top>=0&&r.bottom<=innerHeight&&r.width>0,first:!f||!!(p.compareDocumentPosition(f)&4)&&r.top<f.getBoundingClientRect().top}}"""


def out(p, name):
    return p.locator(f'[data-out="{name}"]').inner_text()


def result(p):
    return p.locator(".land-calc").inner_text()


def put(p, name, value):
    p.locator(f"#f-{name}").fill(value)


def money(p):
    return [out(p, k) for k in ("total", "charge", "annual", "p0", "p1", "p2", "profit")]


def nojs(browser):
    page = browser.new_context(
        viewport={"width": 390, "height": 844}, java_script_enabled=False
    ).new_page()
    page.goto(DEMO.as_uri())
    return page


with chromium() as b:
    # V01
    for w in WIDTHS:
        p = open_demo(b, w, HEIGHTS[w])
        r = p.evaluate(LABEL)
        s.check(
            f"V01 demo label is in the first view before any field at {w}",
            r["seen"] and r["first"],
            r,
        )
        s.check(
            f"V01 label says no money moves at {w}",
            "Simulation only" in r["text"] and "No money moves" in r["text"],
            r,
        )
        split = p.evaluate(
            "()=>{for(const x of document.querySelectorAll('[role=tabpanel]'))x.hidden=false;const r=document.createRange();return [...document.querySelectorAll('.land .pairs dd,.land p.figure')].filter(d=>{r.selectNodeContents(d);const b=r.getBoundingClientRect();return b.height>(d.matches('p')?70:32)||b.right>d.closest('.card').getBoundingClientRect().right}).map(d=>d.textContent)}"
        )
        s.check(f"figures are never split across lines at {w}", not split, split)
        for name in ("", "#/limits", "#/data", "#/accessibility"):
            p.goto(DEMO.as_uri() + name)
            p.wait_for_timeout(80)
            s.check(f"no sideways scrolling at {w} {name or 'home'}", overflow(p) <= 0, overflow(p))
            shot(p, f"landing-{w}{name.replace('#/', '-')}", True)
        s.check(
            f"no errors and nothing sent at {w}",
            not p.problems and not p.sent,
            (p.problems, p.sent),
        )
        p.context.close()
    fold = []
    for w, h in ((320, 568), (360, 640), (375, 667), (390, 664), (390, 844)):
        p = open_demo(b, w, h)
        x = p.evaluate(
            "(()=>{const r=q=>document.querySelector(q).getBoundingClientRect(),i=r('.land-photo img');return {top:i.top,seen:(Math.min(innerHeight,i.bottom)-i.top)/i.height,go:r('.land-do .btn').bottom}})()"
        )
        p.context.close()
        if x["seen"] < 0.95 or x["go"] > h:
            fold.append((w, h, x))
    s.check(
        "V03 the photograph and Try the demo both fit the first screen of small phones",
        not fold,
        fold,
    )
    p = open_demo(b, 1024, 768)
    s.check("no sideways scrolling at 1024 home", overflow(p) <= 0, overflow(p))
    p.context.close()

    # V03: owner-led page and one action to the offers
    p = open_demo(b)
    s.check(
        "V03 one h1 with the owner question",
        p.locator("h1").count() == 1
        and " ".join(h1(p).split()) == "Will the next stock order pay off?",
        h1(p),
    )
    s.check("V03 no interactive 3D loads", p.locator("canvas,video,iframe").count() == 0)
    s.check(
        "V03 pictures load and have alt text",
        p.evaluate(
            """async()=>{const all=[...document.querySelectorAll('#root img')];for(const i of all)i.loading='eager';await Promise.all(all.map(i=>i.decode()));return all.length===2&&all.every(i=>i.naturalWidth>=800&&i.alt.length>30)&&/^Illustrat/.test(all[0].alt)}"""
        ),
    )
    s.check(
        "V03 four steps and three steps are listed",
        p.locator(".land-steps li").count() == 4 and p.locator(".land-strip li").count() == 3,
    )
    s.check(
        "V03 lenders see unverified adjusted receipts",
        all(
            x in p.locator("#lenders").inner_text().upper()
            for x in ("₦5,150,000", "MEDIAN ADJUSTED MONTHLY RECEIPTS", "UNVERIFIED")
        )
        and "Jul ₦4,800,000" in p.locator("#lenders .bars").get_attribute("aria-label"),
    )
    p.locator("#lenders summary").click()
    rows = p.locator("#lenders tbody tr")
    s.check(
        "V03 the six months are also a table",
        rows.count() == 6
        and "₦5,300,000" in rows.first.inner_text()
        and "₦500,000" in rows.first.inner_text()
        and "₦4,800,000" in rows.first.inner_text(),
        rows.first.inner_text(),
    )
    p.locator('.land-hero [data-act="try"]').click()
    p.locator(".work").wait_for()
    text = p.locator("main").inner_text()
    s.check(
        "V03 one action reaches both offers",
        "#/app/order" in p.url
        and "offer" in h1(p).lower()
        and "₦2,180,000" in text
        and "₦2,210,000" in text,
        h1(p),
    )
    p.go_back()
    p.locator(".land-hero").wait_for()
    p.locator('[data-act="lenderexample"]').click()
    p.locator(".work").wait_for()
    s.check(
        "V03 lender example opens the lender workspace",
        p.url.endswith("#/app/evidence") and "Cedar Finance" in p.locator(".who").inner_text(),
        p.url,
    )
    s.check(
        "V03 no errors and nothing sent on that path",
        not p.problems and not p.sent,
        (p.problems, p.sent),
    )
    p.context.close()

    # V02: calculator
    p = open_demo(b)
    s.check(
        "V02 Cedar figures",
        money(p)
        == [
            "₦2,180,000",
            "₦180,000",
            "69.57%",
            "₦726,666.67",
            "₦726,666.67",
            "₦726,666.66",
            "−₦20,000",
        ],
        money(p),
    )
    s.check(
        "V02 net proceeds, fees and three dates",
        all(
            x in result(p)
            for x in (
                "You receive ₦2,000,000",
                "Borrower fees are ₦0",
                "31 Jan 2027",
                "2 Mar 2027",
                "1 Apr 2027",
            )
        ),
    )
    s.check(
        "V02 loss is stated in words with break-even sales",
        out(p, "say") == "This order makes a loss of ₦20,000. Break-even sales are ₦2,260,000.",
        out(p, "say"),
    )
    p.get_by_role("button", name="Compare with Grove").click()
    s.check(
        "V02 Grove figures",
        money(p)
        == [
            "₦2,210,000",
            "₦210,000",
            "84.51%",
            "₦736,666.67",
            "₦736,666.67",
            "₦736,666.66",
            "−₦50,000",
        ]
        and p.locator("#f-loan").input_value() == "grove",
        money(p),
    )
    s.check("V02 Grove break-even", "₦2,290,000" in out(p, "say"), out(p, "say"))
    p.get_by_role("button", name="Compare with Cedar").click()
    s.check("V02 the button switches back", out(p, "total") == "₦2,180,000")
    p.locator("#f-loan").select_option("grove")
    s.check("V02 the loan menu switches too", out(p, "total") == "₦2,210,000")
    p.locator("#f-loan").select_option("cedar")
    p.locator("#f-sales").click()
    p.keyboard.press("Control+A")
    p.keyboard.type("2400000")
    s.check(
        "V02 profit follows each key",
        out(p, "profit") == "₦140,000" and "makes a profit of ₦140,000" in out(p, "say"),
        out(p, "say"),
    )
    p.wait_for_timeout(900)
    live = p.locator("#land-live").inner_text()
    s.check(
        "V02 the change is announced once typing stops",
        "Cedar" in live and "₦2,180,000" in live and "profit of ₦140,000" in live,
        live,
    )
    p.keyboard.press("Tab")
    s.check(
        "V02 the field is tidied on leaving it", p.locator("#f-sales").input_value() == "2,400,000"
    )
    put(p, "sales", "2,260,000")
    s.check(
        "V02 break-even in words",
        "breaks even" in out(p, "say") and out(p, "profit") == "₦0",
        out(p, "say"),
    )
    put(p, "amount", "₦ 1 000 000")
    s.check("V02 valid groups of three with spaces", out(p, "total") == "₦1,090,000")
    put(p, "amount", "1000000")
    s.check(
        "V02 a new order value updates every figure",
        money(p)[:3] == ["₦1,090,000", "₦90,000", "69.57%"],
        money(p),
    )
    for name, value, words in (
        ("amount", "", "₦100,000 to ₦10,000,000"),
        ("amount", "two million", "whole naira"),
        ("amount", "99,999", "₦100,000"),
        ("amount", "10,000,001", "₦10,000,000"),
        ("amount", "2000000.50", "whole naira"),
        ("amount", "250,00,0", "whole naira"),
        ("amount", "2₦000000", "whole naira"),
        ("sales", "2 240,000", "Enter an amount"),
        ("costs", "8,00", "Enter an amount"),
        ("sales", "", "Enter an amount"),
        ("sales", "-5", "Enter an amount"),
        ("costs", "1e9", "Enter an amount"),
        ("costs", "1000000001", "₦1,000,000,000"),
    ):
        for k, v in (("amount", "2,000,000"), ("sales", "2,240,000"), ("costs", "80,000")):
            put(p, k, v)
        put(p, name, value)
        note = p.locator(f"#land-{name}")
        shown = result(p)
        stale = "₦2,180,000" in shown if name == "amount" else "₦20,000" in shown
        s.check(
            f"V02 {name} “{value}” gets a message, no NaN and no old result",
            note.is_visible()
            and words in note.inner_text()
            and p.locator(f"#f-{name}").get_attribute("aria-invalid") == "true"
            and "NaN" not in shown
            and not stale
            and "₦20,000" not in shown,
            shown,
        )
    put(p, "costs", "80,000")
    s.check(
        "V02 a correction restores the figures",
        money(p)[0] == "₦2,180,000"
        and out(p, "profit") == "−₦20,000"
        and p.locator(".land-calc .wrong:visible").count() == 0,
        money(p),
    )
    p.locator('[data-act="landmethod"]').click()
    text = p.locator("#modal").inner_text()
    s.check(
        "V02 method separates the flat charge from the annual cost",
        all(
            x in text
            for x in (
                "9% of the ₦2,000,000",
                "₦180,000",
                "69.57%",
                "not an official APR",
                "before tax",
                "other cash",
            )
        ),
        text,
    )
    shot(p, "landing-method")
    p.keyboard.press("Escape")
    s.check(
        "V02 focus returns after the dialog",
        p.evaluate("document.activeElement.dataset.act") == "landmethod",
    )
    s.check(
        "V02 labelled as an example, not a decision",
        "Example only. No credit decision." in p.locator("#costs").inner_text(),
    )
    s.check(
        "V02 no loan is recommended",
        not any(
            x in p.locator("#root").inner_text().lower()
            for x in (
                "recommend",
                "best offer",
                "best loan",
                "approved",
                "choose cedar",
                "verified sales",
            )
        ),
    )

    # In-page links
    put(p, "sales", "3,000,000")
    for name in ("how", "costs", "lenders", "faqs"):
        p.evaluate("scrollTo(0,0)")
        p.locator(f'.land-top nav a[href="#{name}"]').click()
        p.wait_for_timeout(120)
        r = p.evaluate(
            f"(()=>{{const h=document.querySelector('#{name} h2'),b=h.getBoundingClientRect();return [b.top>=0&&b.bottom<=innerHeight,document.activeElement===h]}})()"
        )
        s.check(f"V03 #{name} lands with its heading in view and focused", r == [True, True], r)
    s.check("V03 links keep what was typed", p.locator("#f-sales").input_value() == "3,000,000")

    # Role previews
    p.locator("#tab-Owner").focus()
    seen = []
    for key in ("ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "Home", "End"):
        p.keyboard.press(key)
        seen.append(
            p.evaluate(
                "document.activeElement.textContent+'/'+document.querySelectorAll('[role=tabpanel]:not([hidden])').length+'/'+document.querySelector('[role=tabpanel]:not([hidden])').getAttribute('aria-labelledby').slice(4)"
            )
        )
    names = ["Lender", "Treasury", "Operations", "Owner", "Operations", "Owner", "Operations"]
    s.check(
        "V03 arrow, Home and End keys move the tabs", seen == [f"{n}/1/{n}" for n in names], seen
    )
    s.check(
        "V03 one tab stop and one selected tab",
        p.locator('[role=tab][tabindex="0"]').count() == 1
        and p.locator('[role=tab][aria-selected="true"]').count() == 1,
    )
    for name, words in (
        ("Owner", ("₦2,180,000", "₦2,210,000")),
        ("Lender", ("Unverified", "₦956,666.66")),
        ("Treasury", ("₦1,333,333.33", "₦1,453,333.33", "₦60,000")),
        ("Operations", ("REF-2407", "₦100,000")),
    ):
        p.locator("#tab-" + name).click()
        text = p.locator("[role=tabpanel]:visible").inner_text()
        s.check(f"V03 {name} preview figures", all(x in text for x in words), text)
        shot(p, "landing-view-" + name)
    s.check(
        "V03 a preview grants no access",
        p.evaluate("sessionStorage.getItem('valo-visit')") is None and p.url.endswith("#faqs"),
    )
    s.check(
        "no errors and nothing sent on the desktop path",
        not p.problems and not p.sent,
        (p.problems, p.sent),
    )
    foot = p.locator(".land-foot a").evaluate_all('a=>a.map(x=>x.getAttribute("href"))')
    s.check(
        "footer links",
        all(x in foot for x in ("#/limits", "#/data", "#/accessibility", "#/clear"))
        and p.locator('.land-foot a[href^="https:"]').get_attribute("rel") == "noopener",
        foot,
    )
    p.context.close()

    # Phone: menu, targets and reduced motion
    p = open_demo(b, 390, 844, reduced_motion="reduce")
    small = p.evaluate(
        "[...document.querySelectorAll('.land a,.land button,.land input,.land select,.land summary')].filter(e=>!e.closest('dd')&&e.offsetParent).filter(e=>e.getBoundingClientRect().height<43.5||e.getBoundingClientRect().width<43.5).map(e=>e.outerHTML.slice(0,80))"
    )
    s.check("phone targets are at least 44 px", not small, small)
    s.check(
        "phone note says no sign-up is needed",
        "Demo only. No real loans or sign-up needed." in p.locator(".land-hero").inner_text(),
    )
    p.get_by_role("button", name="Open menu").click()
    shot(p, "landing-menu")
    p.locator('#modal a[href="#lenders"]').click()
    p.wait_for_timeout(120)
    s.check(
        "phone menu closes and lands on the section",
        not p.locator("#modal").is_visible()
        and p.evaluate("document.activeElement.textContent") == "What counts as sales?",
    )
    s.check(
        "reduced motion stops transitions",
        p.evaluate(
            "[...document.querySelectorAll('.land *')].every(e=>getComputedStyle(e).transitionDuration==='0s'||getComputedStyle(e).transitionProperty==='none')&&getComputedStyle(document.documentElement).scrollBehavior==='auto'"
        ),
    )
    # Resume or start fresh
    p.locator('.land-foot [data-act="try"]').click()
    p.locator(".work").wait_for()
    s.check(
        "V03 an unchanged example opens without a question", not p.locator("#modal").is_visible()
    )
    controls(p)
    p.locator('[data-input="keep"]').check()
    p.locator('[data-act="sample:late"]').click()
    p.wait_for_timeout(100)

    def back():
        p.goto(DEMO.as_uri() + "#/")
        p.locator(".land-hero").wait_for()
        p.locator('.land-hero [data-act="try"]').click()
        p.wait_for_timeout(100)

    back()
    text = p.locator("#modal").inner_text()
    shot(p, "landing-resume")
    s.check(
        "a remembered change asks first, with status and date",
        "Two missed payments" in text
        and "1 Jun 2027" in text
        and "202" in text.split("Last saved")[1],
        text,
    )
    p.locator('[data-act="resumetour"]').click()
    p.locator(".work").wait_for()
    s.check("Resume opens the saved order", "Two missed payments" in p.locator("main").inner_text())
    back()
    p.locator('[data-act="freshtour"]').click()
    p.locator(".work").wait_for()
    s.check("Start fresh opens the two offers", "₦2,210,000" in p.locator("main").inner_text())
    s.check(
        "no errors and nothing sent on the phone path",
        not p.problems and not p.sent,
        (p.problems, p.sent),
    )
    p.context.close()

    # Information pages
    p = open_demo(b, path="#/limits")
    text = p.locator("main").inner_text()
    s.check(
        "limits page",
        h1(p) == "Demo limits"
        and all(
            x in text
            for x in (
                "No money moves",
                "Nobody has checked",
                "cannot approve",
                "credit decision",
                "licensed lender",
                "legal counsel",
            )
        ),
        text,
    )
    p.locator('main a[href="#/"]').click()
    p.locator(".land-hero").wait_for()
    s.check("link back to the start", "Will the next" in h1(p))
    p.goto(DEMO.as_uri() + "#/data")
    p.locator(".land-info").wait_for()
    text = p.locator("main").inner_text()
    s.check(
        "local data page",
        h1(p) == "Local data"
        and all(
            x in text
            for x in (
                "only this tab",
                "Remember this demo on this device",
                "What stays",
                "sent anywhere",
                "nothing from anywhere else",
                "the evidence and research pages when you open one of them",
                "the 3D scene when you press Load",
                "copies of its pictures if your browser cannot show",
                "past request receipts",
                "It is in this tab only",
            )
        ),
        text,
    )
    p.locator('.land-top nav a[href="#costs"]').click()
    p.locator(".land-calc").wait_for()
    p.wait_for_timeout(100)
    s.check(
        "section links work from an information page",
        p.evaluate("document.activeElement.textContent") == "Check what the stock could earn.",
    )
    p.goto(DEMO.as_uri() + "#/accessibility")
    p.locator(".land-info").wait_for()
    text = p.locator("main").inner_text()
    s.check(
        "accessibility page states limits and claims no conformance",
        text.count("Not yet tested with") == 4 and "make no claim" in text and "WCAG" not in text,
        text,
    )
    s.check(
        "information pages have one h1 and no errors",
        p.locator("h1").count() == 1 and not p.problems and not p.sent,
        (p.problems, p.sent),
    )
    p.context.close()

    # Without JavaScript
    p = nojs(b)
    p.locator('.land-do a[href="#costs"]').click()
    s.check(
        "without JavaScript the text, pictures and links still work",
        p.locator("#costs h2").is_visible()
        and p.url.endswith("#costs")
        and p.locator(".land-top nav a").first.is_visible()
        and p.locator("[role=tabpanel]:visible").count() == 4
        and p.locator("#costs noscript p").is_visible(),
    )
    shot(p, "landing-nojs", True)
    p.context.close()

    # A phone on its side shows the photograph, uncovered, and the first action on the first screen.
    for w, h in (
        (568, 320),
        (640, 360),
        (667, 375),
        (698, 400),
        (740, 360),
        (844, 390),
        (932, 430),
    ):
        p = open_demo(b, w, h)
        x = p.evaluate(
            "[document.querySelector('.land-photo img').getBoundingClientRect().bottom,document.querySelector('.land-do .btn').getBoundingClientRect().bottom,document.querySelector('.land-photo .card').checkVisibility(),document.documentElement.scrollWidth,document.querySelector('.land-photo img').getBoundingClientRect().height]"
        )
        s.check(
            f"V03 photograph and first action fit a phone on its side at {w} by {h}",
            x[0] <= h and x[1] <= h and not x[2] and x[3] <= w and x[4] >= 110,
            x,
        )
        p.context.close()
    if getenv("AXE_JS"):
        for w in (390, 1440):
            p = open_demo(b, w, 900)
            for name in ("#/", "#/limits", "#/data", "#/accessibility"):
                p.goto(DEMO.as_uri() + name)
                p.wait_for_timeout(80)
                p.evaluate(Path(getenv("AXE_JS")).read_text() + ";0")
                r = p.evaluate(
                    "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']}).then(a=>a.violations.map(v=>v.id+' '+v.nodes.length+' '+v.nodes[0].html.slice(0,120)))"
                )
                s.check(f"axe-core finds nothing at {w} {name}", not r, r)
            p.context.close()

    # ---- A browser that cannot show AVIF, such as Safari before 16 ----
    SHOWN = """async () => {
      const out = []
      for (const i of document.querySelectorAll('#root picture img')) {
        i.loading = 'eager'
        await i.decode().catch(() => {})
        const r = i.getBoundingClientRect()
        out.push([i.currentSrc.startsWith('data:image/avif') ? 'inline' : i.currentSrc.split('/').pop(), i.naturalWidth > 0, Math.round(r.width), Math.round(r.height)])
      }
      return out
    }"""

    def pictures(page, path=""):
        page.context.new_cdp_session(page).send(
            "Emulation.setDisabledImageTypes", {"imageTypes": ["avif"]}
        )
        page.goto(page.url.split("#")[0] + path)
        page.reload()
        page.wait_for_function("!document.documentElement.classList.contains('booting')")
        return page.evaluate(SHOWN)

    p = open_demo(b, 390, 844)
    usual = p.evaluate(SHOWN)
    other = pictures(p)
    s.check(
        "Without AVIF the first page shows the WebP copies in the same boxes",
        [x[0] for x in other] == ["hero.webp", "scene.webp"]
        and all(x[1] for x in other)
        and [x[2:] for x in other] == [x[2:] for x in usual]
        and all(x[:2] == ["inline", True] for x in usual)
        and not p.problems
        and not p.sent,
        [usual, other, p.problems, p.sent],
    )
    podium = pictures(p, "#/login")
    s.check(
        "Without AVIF the sign-in picture is the WebP copy",
        podium and podium[0][:2] == ["podium.webp", True],
        podium,
    )
    p.context.close()
    # The page may travel without its folder. The WebP copies are then missing and the layout must hold.
    # The evidence pages and the 3D scene are missing too, which test_evidence.py and test_tour.py cover.
    with TemporaryDirectory() as tmp:
        alone = Path(tmp) / "Valo-Demo.html"
        alone.write_bytes(DEMO.read_bytes())
        p = b.new_context(viewport={"width": 390, "height": 844}).new_page()
        p.goto(alone.as_uri())
        bare = pictures(p)
        s.check(
            "Without AVIF and without the folder, the page keeps its layout",
            [x[1] for x in bare] == [False, False]
            and [x[2:] for x in bare] == [x[2:] for x in usual]
            and overflow(p) <= 0
            and p.locator('[data-act="try"]:visible').count() > 0,
            [usual, bare, overflow(p)],
        )
        p.context.close()

    # ---- A browser that cannot run the script ----
    STARTED = "[!!window.VALO_STARTED, document.getElementById('old').hidden]"
    p = open_demo(b)
    s.check("The script reports that it started", p.evaluate(STARTED) == [True, True])
    p.context.close()
    # Each of these arrived with the oldest browsers the demo supports. Without one, the script must not start.
    missing = {
        "Object.hasOwn": "delete Object.hasOwn",
        "findLast": "delete Array.prototype.findLast",
        "structuredClone": "delete globalThis.structuredClone",
        "dialog": "delete globalThis.HTMLDialogElement",
        ":has()": "CSS.supports=()=>false",
    }
    wrong = []
    for name, script in missing.items():
        c = b.new_context(viewport={"width": 390, "height": 844})
        c.add_init_script(script)
        p = open_demo(b, context=c)
        words = p.locator("#old").inner_text() if p.locator("#old").is_visible() else ""
        p.locator('[data-act="try"]:visible').first.click()
        p.wait_for_timeout(150)
        box = p.locator("#old").bounding_box()
        if (
            "Safari 15.4" not in words
            or "buttons on this page do nothing" not in words
            or p.evaluate(STARTED) != [False, False]
            or p.problems
            or p.locator(".work").count()
            or not box
            or box["y"] > 60
            or overflow(p) > 0
        ):
            wrong.append((name, words[:60], p.evaluate(STARTED), p.problems, box))
        c.close()
    s.check(
        "A browser that lacks a needed part gets a plain message and no half-working page",
        not wrong,
        wrong,
    )
    # A page opened at an inner address hides its first view until the script has drawn. It must not stay hidden.
    c = b.new_context(viewport={"width": 390, "height": 844})
    c.add_init_script(missing["Object.hasOwn"])
    p = open_demo(b, path="#/tour", context=c)
    s.check(
        "The same browser still sees the first page at an inner address",
        p.locator("#old").is_visible() and p.locator("#root h1").is_visible(),
    )
    c.close()
    # A browser that cannot even read the script: Safari before 16.4 met that with one pattern in the old code.
    with TemporaryDirectory() as tmp:
        broken = Path(tmp) / "Valo-Demo.html"
        html = DEMO.read_text(encoding="utf-8")
        cut = html.rindex("globalThis.VALO_STARTED=1")
        broken.write_text(html[:cut] + "/(?<!a)b/v;;)(" + html[cut:], encoding="utf-8")
        p = b.new_context(viewport={"width": 390, "height": 844}).new_page()
        p.goto(broken.as_uri())
        p.wait_for_timeout(200)
        s.check(
            "A browser that cannot read the script gets the same message",
            p.locator("#old").is_visible() and p.locator("#root h1").is_visible(),
        )
        p.context.close()
s.done()
