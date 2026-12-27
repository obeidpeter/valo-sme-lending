"""V10: axe rules, control contrast, target size, text size and headings on every main screen. Needs AXE_JS (axe-core 4.10)."""

import json

from common import (
    ROOT,
    Path,
    Suite,
    chromium,
    controls,
    enter,
    getenv,
    go,
    open_demo,
    overflow,
    role,
    sample,
    sys,
)

AXE = Path(getenv("AXE_JS") or "").read_text(encoding="utf-8") if getenv("AXE_JS") else ""
if not AXE:
    sys.exit("Set AXE_JS to axe.min.js from axe-core.")
# Border or fill of every visible control against what is behind it. WCAG 1.4.11 asks for 3:1.
AUDIT = """() => {
  const rgb = c => { const m = c.match(/[\\d.]+/g).map(Number); return {r: m[0], g: m[1], b: m[2], a: m[3] ?? 1} };
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b) };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) };
  const behind = el => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.a > .99) return c } return {r: 255, g: 255, b: 255, a: 1} };
  const seen = el => el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true}) && el.getBoundingClientRect().width > 1;
  const scope = document.querySelector('dialog[open]') || document.body, name = el => el.tagName + '.' + el.className + ' ' + (el.textContent || el.name || '').trim().slice(0, 30);
  const out = {contrast: [], target: [], small: [], h1: document.querySelectorAll('#root h1').length, order: []};
  for (const el of scope.querySelectorAll('input:not([type=checkbox],[type=radio]),select,textarea,.btn,.chip,.role,[role=tab]')) {
    if (!seen(el) || el.disabled) continue;
    const s = getComputedStyle(el), back = behind(el.parentElement), fill = rgb(s.backgroundColor), border = rgb(s.borderTopColor);
    if (s.textDecorationLine === 'underline' && fill.a === 0) continue; // A text link. axe checks its text.
    const best = Math.max(fill.a > .99 ? ratio(fill, back) : 1, parseFloat(s.borderTopWidth) >= 1 && border.a > .99 ? ratio(border, back) : 1);
    if (best < 3) out.contrast.push([name(el), +best.toFixed(2)]);
  }
  for (const el of scope.querySelectorAll('button,select,input,textarea,summary,a[href]')) {
    if (!seen(el) || el.closest('.skip,p,td,dd,li,label')) continue;
    const r = el.getBoundingClientRect(); if (r.height < 43.5) out.target.push([name(el), Math.round(r.height)]);
  }
  const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (walk.currentNode.textContent.trim() && seen(e) && !e.closest('.sr,script,style') && parseFloat(getComputedStyle(e).fontSize) < 13) out.small.push([name(e), getComputedStyle(e).fontSize]) }
  let last = 0; for (const h of document.querySelectorAll('#root h1,#root h2,#root h3,#root h4')) { const n = +h.tagName[1]; if (last && n > last + 1) out.order.push(name(h)); last = n }
  return out }"""
# Words and amounts that break over two lines, and boxes whose content sticks out.
WHOLE = """() => {
  const out = [], walk = document.createTreeWalker(document.querySelector('#root'), NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const n = walk.currentNode, e = n.parentElement; if (!n.textContent.trim() || e.closest('.sr,script,style,textarea,select') || !e.checkVisibility()) continue;
    for (const m of n.textContent.matchAll(/[^\\s\\-\\/–—]+/g)) { if (/^0x[0-9a-f]{40,}/.test(m[0]) || m[0].length > 24) continue; const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const y = [...r.getClientRects()].filter(q => q.width > .5).map(q => q.top); if (y.length > 1 && Math.max(...y) - Math.min(...y) > 6) out.push('split: ' + m[0]) } }
  for (const c of document.querySelectorAll('#root :is(.card,.lead,.tour-text section)')) if (c.checkVisibility() && c.scrollWidth > c.clientWidth + 1) out.push('spills: ' + c.innerText.slice(0, 40));
  return [...new Set(out)] }"""
PUBLIC = [
    "",
    "#/login",
    "#/register",
    "#/code",
    "#/clear",
    "#/limits",
    "#/data",
    "#/accessibility",
    "#/tour",
    "#/tour/text",
    "#/library/lab",
    "#/library/triage",
    "#/library/facilities",
    "#/library/routes",
    "#/library/decisions",
]
ROLES = {
    "sme": [
        ("offers", ["order", "loan", "cash", "support"]),
        ("draft", ["apply", "profile"]),
        ("late", ["order", "payments", "loan"]),
        ("settled", ["payments"]),
    ],
    "cedar": [
        ("review", ["queue", "evidence", "offers"]),
        ("accepted", ["releases"]),
        ("late", ["collections"]),
    ],
    "fund": [("late", ["capital", "exposure", "receipts", "losses", "evidence"])],
    "ops": [("dispute", ["queue", "complaints", "reconciliation", "access", "verification"])],
}
s = Suite("accessibility")


def audit(page, label):
    page.evaluate("() => document.activeElement?.blur()")
    found = page.evaluate(
        "async () => { const r = await axe.run(document, {runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}); return r.violations.map(v => [v.id, v.nodes.length, v.nodes[0].target.join(' '), (v.nodes[0].any[0]?.message || '').slice(0, 120)]) }"
    )
    more = page.evaluate(AUDIT)
    s.check(f"V10 axe {label}", not found, json.dumps(found))
    s.check(f"V10 control contrast {label}", not more["contrast"], more["contrast"])
    s.check(f"V10 target height {label}", not more["target"], more["target"])
    s.check(f"V10 text size {label}", not more["small"], more["small"])
    s.check(
        f"V10 headings {label}", more["h1"] == 1 and not more["order"], (more["h1"], more["order"])
    )
    s.check(f"V10 reflow {label}", overflow(page) <= 0, overflow(page))


only = getenv("VALO_WIDTH")


def whole(b):
    """Every page at the widths of phones, tablets and laptops, zoom levels included."""
    broken = []

    def look(page, label):
        for w in (320, 360, 390, 480, 640, 700, 768, 820, 900, 1024, 1180, 1280, 1366, 1440):
            page.set_viewport_size({"width": w, "height": 900})
            x = page.evaluate(WHOLE)
            if x or overflow(page) > 0:
                broken.append((label, w, x[:3], overflow(page)))

    for path in PUBLIC:
        page = open_demo(b, path=path, reduced_motion="reduce")
        page.wait_for_timeout(100)
        look(page, path or "home")
        page.context.close()
    for who, plan in ROLES.items():
        page = open_demo(b, reduced_motion="reduce")
        enter(page, who)
        for stage, names in plan:
            sample(page, stage)
            for name in names:
                go(page, name)
                look(page, f"{who}.{name} {stage}")
        page.context.close()
    s.check(
        "V10 no word or amount is split, and nothing spills, from 320 to 1440 px",
        not broken,
        broken,
    )
    # The longest text and the largest figures a visitor can type, with every folded part open.
    del broken[:]

    def wide(page, label):
        page.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
        for w in (
            *range(320, 640, 32),
            *range(640, 760, 12),
            *range(760, 1441, 32),
            908,
            920,
            1024,
            1200,
            1210,
        ):
            page.set_viewport_size({"width": w, "height": 900})
            x = page.evaluate(WHOLE)
            if x or overflow(page) > 0:
                broken.append((label, w, x[:3], overflow(page)))
        page.set_viewport_size({"width": 1440, "height": 900})

    page = open_demo(b, reduced_motion="reduce")
    for path in ("triage", "facilities"):
        page.evaluate("p => { location.hash = '#/library/' + p }", path)
        page.wait_for_timeout(100)
        wide(page, path)
    page.evaluate("location.hash = ''")
    page.locator(".land-foot").wait_for()
    wide(page, "landing")
    enter(page, stage="late")
    go(page, "support")
    page.fill("#f-ref", "TRANSFER" * 5 + "ACCOU")
    page.fill("#f-amount", "9,999,999.99")
    page.fill("#f-text", "W" * 200)
    page.locator('form[data-form="ownTicket"] [type=submit]').click()
    page.wait_for_timeout(150)
    wide(page, "owner query")
    role(page, "ops")
    wide(page, "exception queue")
    go(page, "complaints")
    for _ in range(2):
        page.locator(".now button").first.click()
        page.wait_for_timeout(120)
    wide(page, "long reference")
    # The second review waits for the other handler, who then waits for the first.
    for label in ("ticket waiting for the other handler", "ticket seen by the other handler"):
        for _ in range(2):
            page.locator(".now button").first.click()
            page.wait_for_timeout(120)
        wide(page, label)
    role(page, "ops")
    go(page, "facilities")
    wide(page, "facilities for Operations")
    role(page, "sme")
    sample(page, "draft")
    go(page, "apply")
    page.fill("#f-amount", "2,345,678")
    for box in page.locator("main input[type=checkbox]:not(:checked)").all():
        box.check()
    page.locator('form[data-form="ownApply"] [type=submit]').click()
    page.wait_for_timeout(150)
    role(page, "ops")
    go(page, "verification")
    page.locator("[name=verified]").check()
    page.locator('form[data-form="ops-verify"] [type=submit]').click()
    page.wait_for_timeout(150)
    role(page, "cedar")
    go(page, "offers")
    wide(page, "price with kobo")
    page.fill("#f-reason", "Warehouse receipts and transportation costs reviewed.")
    page.locator("[name=reviewed]").check()
    page.locator('form[data-form="lendoffer"] [type=submit]').click()
    page.wait_for_timeout(150)
    wide(page, "decision record")
    role(page, "sme")
    go(page, "loan")
    page.fill("#f-sales", "999999999.99")
    wide(page, "largest sales")
    page.context.close()
    s.check("V10 the longest text and largest figures split and spill nothing", not broken, broken)
    # The largest receipts, and every dialog's Close button, on a narrow phone.
    page = open_demo(b, 320, 800, reduced_motion="reduce")
    page.locator('[data-act="landmethod"]').click()
    small = [page.locator("#modal .icon").bounding_box()["width"]]
    page.keyboard.press("Escape")
    enter(page, stage="draft")
    go(page, "cash")
    page.locator('[data-act="ownEdit"]').click()
    small.append(page.locator("#modal .icon").bounding_box()["width"])
    page.evaluate(
        "x => { document.querySelector('#f-csv').value = x }",
        "\n".join(
            m + ",1000000000,0,0,0,0,300000000,0"
            for m in ("Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
        ),
    )
    page.wait_for_timeout(560)
    page.locator("#modal [type=submit]").click()
    page.wait_for_timeout(200)
    over = page.evaluate(
        "[...document.querySelectorAll('.bars')].filter(x => x.checkVisibility()).map(x => [...x.querySelectorAll('b')].map(b => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect() }).some((r, i, a) => i && r.left < a[i - 1].right))"
    )
    s.check(
        "V10 the labels of the largest monthly bars stay apart at 320 px",
        over and not any(over),
        over,
    )
    page.evaluate("location.hash = '#/app/order'")
    sample(page, "offers")
    go(page, "loan")
    page.locator('main [data-act="ownReview:cedar"]:visible').first.click()
    small.append(page.locator("#modal .icon").bounding_box()["width"])
    page.context.close()
    s.check("V10 Close stays 44 px wide beside a long title at 320 px", min(small) >= 44, small)
    page = open_demo(b, 680, 900)
    page.evaluate("location.hash = '#/library/facilities'")
    page.wait_for_timeout(120)
    s.check(
        "V10 the first column lines up with its heading",
        page.evaluate(
            "[...document.querySelectorAll('.card')].filter(c => c.querySelector('h2') && c.querySelector('.table td')).every(c => { const x = e => e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft); return Math.abs(x(c.querySelector('.table td,.table tbody th')) - x(c.querySelector('h2'))) < 2 })"
        ),
    )
    page.context.close()
    lab = b.new_context(viewport={"width": 320, "height": 800}).new_page()
    lab.goto((ROOT / "ethereum/Valo-Ethereum-Lab.html").as_uri())
    lab.wait_for_timeout(300)
    s.check(
        "V10 the lab shows whole amounts at 320 px",
        lab.evaluate(
            "[...document.querySelectorAll('.stat dd')].every(e => e.getClientRects().length === 1 && e.offsetHeight < 34)"
        )
        and overflow(lab) <= 0,
        lab.locator(".stats").inner_text(),
    )
    lab.context.close()


with chromium() as b:
    if only != "390":
        whole(b)
    for width in [int(only)] if only else (1440, 390):
        for path in PUBLIC:
            page = open_demo(b, width, 900, path, reduced_motion="reduce")
            page.evaluate(AXE)
            audit(page, f"{path or 'home'} {width}")
            page.context.close()
        for who, plan in ROLES.items():
            page = open_demo(b, width, 900, reduced_motion="reduce")
            page.evaluate(AXE)
            enter(page, who)
            for stage, names in plan:
                sample(page, stage)
                for name in names:
                    go(page, name)
                    audit(page, f"{who}.{name} {stage} {width}")
            controls(page)
            audit(page, f"{who} demo controls {width}")
            page.context.close()
        # Tour stops with choices, and tabs and chips under the pointer. A phone keeps the hover state after a tap.
        page = open_demo(b, width, 900, "#/tour", reduced_motion="reduce")
        page.evaluate(AXE)
        for i in (1, 2, 3):
            page.locator(f'[data-act="tour:stop:{i}"]').click()
            audit(page, f"tour stop {i + 1} {width}")
        page.context.close()
        page = open_demo(b, width, 900, reduced_motion="reduce")
        page.evaluate(AXE)

        def held(q):
            page.locator(q).click()
            page.locator(q).hover()
            return page.evaluate(
                "async q=>(await axe.run(document.querySelector(q),{runOnly:['color-contrast']})).violations.length",
                q,
            )

        tabs = [held("#tab-" + k) for k in ("Lender", "Treasury", "Operations")]
        enter(page)
        go(page, "cash")
        tabs.append(held('[data-act="ownShock:20"]'))
        s.check(
            f"V10 a chosen tab or chip stays readable under the pointer {width}",
            not any(tabs),
            tabs,
        )
        # Keyboard only: focus stays visible after a dialog, a saved form and a long page.
        lost = []

        def at(step):
            page.wait_for_timeout(120)
            x = page.evaluate(
                "(()=>{const e=document.activeElement,r=e.getBoundingClientRect();return {tag:e.tagName,text:(e.textContent||e.name||'').trim().slice(0,30),on:r.bottom>0&&r.top<innerHeight&&r.width>0}})()"
            )
            if x["tag"] == "BODY" or not x["on"]:
                lost.append((step, x))
            return x

        def key(q, k="Enter"):
            page.locator(q).locator("visible=true").first.focus()
            page.keyboard.press(k)

        sample(page, "active")
        key('[data-act="controls"]')
        page.locator("#modal[open]").wait_for()
        key('#modal [data-act="advance:30"]')
        page.locator("#modal[open]").wait_for(state="detached")
        at("move the date")
        key('[data-act="controls"]')
        page.locator("#modal[open]").wait_for()
        key('#modal [data-input="keep"]', "Space")
        page.keyboard.press("Escape")
        x = at("remember, then Escape")
        s.check(
            f"V10 Escape returns focus to the button that opened the dialog {width}",
            x["text"] == "Demo controls",
            x,
        )
        page.keyboard.press("Tab")
        at("the next Tab")
        sample(page, "offers")
        go(page, "loan")
        key('form[data-form="ownEstimate"] [type=submit]')
        at("save the figures")
        sample(page, "late")
        go(page, "payments")
        page.fill("#f-ref", "REC-777")
        key('form[data-form="ownPay"] [type=submit]')
        at("record a payment")
        s.check(f"V10 keyboard focus is always on screen after an action {width}", not lost, lost)
        page.evaluate("location.hash=''")
        page.locator(".land-foot").wait_for()
        y = page.evaluate("()=>{scrollTo(0,document.documentElement.scrollHeight);return scrollY}")
        key('.land-foot [data-act="try"]')
        page.locator("#modal[open]").wait_for()
        page.keyboard.press("Escape")
        page.wait_for_timeout(120)
        s.check(
            f"V10 closing a dialog keeps the control and the place on the page {width}",
            page.evaluate("!!document.activeElement.closest('.land-foot')")
            and abs(page.evaluate("scrollY") - y) < 5,
            (y, page.evaluate("scrollY")),
        )
        page.context.close()
s.done()
