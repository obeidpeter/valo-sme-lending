"""Order tour (V17): the still story, the optional 3D scene, its limits and its failures. Demo edition only."""

import gzip
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import contextlib

from common import DEMO, WIDTHS, Suite, chromium, h1, open_demo, overflow, shot

s = Suite("tour")
FILE = DEMO.parent / "Valo-Tour.js"
# Keeps the scene handle for its frame counter.
HOOK = """
Object.defineProperty(globalThis,'ValoTour',{configurable:true,get(){},set(v){const mount=v.mount;Object.defineProperty(globalThis,'ValoTour',{value:{mount:async(...a)=>globalThis.__scene=await mount(...a)}})}})
"""


def tour(b, path="#/tour", width=1040, height=640, scripts=(), demo=None, **options):
    c = b.new_context(viewport={"width": width, "height": height}, **options)
    for x in (HOOK, *scripts):
        c.add_init_script(x)
    files = []
    c.on("request", lambda r: files.append(r.url) if "Valo-Tour" in r.url else None)
    if demo:
        page = c.new_page()
        page.set_default_timeout(6000)
        page.goto(demo.as_uri() + path)
    else:
        page = open_demo(b, path=path, context=c)
    page.files = files
    return page


def act(page, name):
    page.locator(f'.tour [data-act="tour:{name}"]').click()


def text(page, q=".tour-proof"):
    return page.locator(q).inner_text().replace("\u00a0", " ")


def said(page):
    return page.locator("#tour-say").inner_text()


def load(page):
    act(page, "load")
    page.locator(".tour[data-mode=live]").wait_for(timeout=25000)


def stats(page):
    return page.evaluate("__scene.stats()")


def rest(page):
    """Waits until the camera has stopped and nothing is waiting to be drawn."""
    for _ in range(60):
        a = stats(page)
        page.wait_for_timeout(120)
        if not a["moving"] and stats(page)["frames"] == a["frames"]:
            return a
    return stats(page)


raw = FILE.read_bytes()
small = len(gzip.compress(raw, 9))
s.check("V17 scene file is at most 1.5 MB compressed", small <= 1_500_000, small)
print(f"     Valo-Tour.js: {len(raw)} bytes, {small} gzip")
with chromium() as b:
    # ---- The still story, with no 3D ----
    p = tour(b, width=1440, height=1000)
    s.check(
        "V17 heading and four named stops",
        h1(p).replace("\n", " ") == "From invoice to repayment."
        and [x.strip() for x in p.locator(".tour-stops li > button").all_inner_texts()]
        == [
            "01\nRead the invoice",
            "02\nChoose funding",
            "03\nCheck delivery",
            "04\nReconcile repayments",
        ],
        p.locator(".tour-stops").inner_text(),
    )
    button = p.locator('[data-act="tour:load"]').inner_text()
    shown = float(button.split("about ")[1].split(" MB")[0])
    s.check("V17 load button states the file size", abs(shown - len(raw) / 1e6) <= 0.1, button)
    s.check(
        "V17 stop 1 cost, sales and margin",
        all(x in text(p) for x in ("₦2,000,000", "₦2,240,000", "₦240,000")),
        text(p),
    )
    act(p, "next")
    t = text(p)
    s.check(
        "V17 stop 2 Cedar charge and separate fee",
        "₦180,000" in t and "₦30,000" in t and "separate" in t,
        t,
    )
    s.check(
        "V17 no supplier payment before acceptance",
        "No payment to the supplier is proposed" in t and "would go" not in t,
        t,
    )
    act(p, "set:accepted:true")
    t = text(p)
    s.check(
        "V17 supplier payment is labelled a future option",
        "One proposed naira payment of ₦2,000,000" in t
        and "Future option. Not a current feature." in t,
        t,
    )
    act(p, "set:bank:grove")
    t = text(p)
    s.check(
        "V17 switching to Grove changes the figures",
        "₦210,000" in t and "₦2,210,000" in t and "₦180,000" not in t,
        t,
    )
    act(p, "set:bank:cedar")
    act(p, "next")
    t = text(p)
    s.check(
        "V17 stop 3 limits what a payment record shows",
        "A payment record cannot establish that every item arrived." in t and "Counts agree" in t,
        t,
    )
    act(p, "set:missing:true")
    s.check(
        "V17 missing carton pauses reconciliation",
        "Reconciliation paused" in text(p) and "19" in text(p),
        text(p),
    )
    act(p, "next")
    t = text(p)
    s.check(
        "V17 stop 4 Cedar total and loss",
        all(x in t for x in ("₦2,180,000", "₦20,000 loss", "₦80,000")),
        t,
    )
    act(p, "set:day:60")
    on = text(p)
    act(p, "set:day:90")
    act(p, "set:late:true")
    late = text(p)
    s.check(
        "V17 days 60 and 90, on time and two missed",
        "₦1,453,333.34" in on and "Received" in on and "₦1,453,333.33" in late and "Missed" in late,
        on + late,
    )
    s.check("V17 only the chosen stop shows evidence", p.locator(".tour-proof").count() == 1)
    s.check(
        "V17 stop changes are announced politely",
        p.locator("#tour-say").get_attribute("aria-live") == "polite" and "missed" in said(p),
        said(p),
    )
    s.check(
        "V17 focus stays on the control that was used",
        p.evaluate("document.activeElement.dataset.act") == "tour:set:late:true",
    )
    for _ in range(5):
        act(p, "in")
    s.check(
        "V17 zoom stops at 2× and is announced",
        said(p).startswith("Zoom 2×") and p.locator(".tour-tools output").inner_text() == "2×",
        said(p),
    )
    act(p, "out")
    one = said(p)
    act(p, "reset")
    s.check(
        "V17 zoom moves in 0.25 steps and resets",
        one.startswith("Zoom 1.75×") and said(p).startswith("Zoom 1×"),
        one,
    )
    s.check(
        "V17 no 3D request before consent",
        p.files == [] and p.locator("script[src]").count() == 0,
        p.files,
    )
    s.check(
        "V17 nothing requested and no errors in the still tour",
        not p.problems and not p.sent,
        p.problems + p.sent,
    )
    p.locator('.tour-nav [data-act^="tour:swap"]').click()
    p.locator(".tour-text").wait_for()
    t = text(p, ".tour-text")
    s.check(
        "V17 text version carries every stop",
        all(
            x in t
            for x in (
                "₦240,000",
                "₦180,000",
                "₦210,000",
                "₦30,000",
                "Future option. Not a current feature.",
                "cannot establish",
                "₦1,453,333.33",
                "₦20,000 loss",
                "₦736,666.67",
                "₦736,666.66",
                "₦1,473,333.34",
                "₦1,473,333.33",
                "31 Jan 2027",
                "2 Mar 2027",
                "1 Apr 2027",
                "does not prove that money moved",
            )
        )
        and p.locator(".tour-text h2").count() == 4,
        t,
    )
    shot(p, "tour-text")
    p.context.close()
    # ---- Widths ----
    p = tour(b)
    bad = []
    for w in WIDTHS:
        p.set_viewport_size({"width": w, "height": 780})
        p.evaluate("location.hash='#/tour'")
        p.locator(".tour").wait_for()
        for i in range(4):
            act(p, f"stop:{i}")
            if overflow(p) > 0:
                bad.append((w, i, overflow(p)))
        low = p.evaluate(
            "[...document.querySelectorAll('.tour button,.tour a')].filter(e=>e.offsetHeight<44||e.offsetWidth<40).map(e=>e.textContent.trim())"
        )
        if low:
            bad.append((w, "small targets", low))
        shot(p, f"tour-{w}")
        p.evaluate("location.hash='#/tour/text'")
        p.locator(".tour-text").wait_for()
        if overflow(p) > 0:
            bad.append((w, "text", overflow(p)))
    s.check("V17 no sideways scroll and full-size targets at 320, 390, 768 and 1440", not bad, bad)
    p.context.close()
    # ---- Phones: Next never leaves a stop under the picture, and a phone on its side shows both ----
    hidden = []
    for w, h, touch in ((360, 640, True), (390, 664, True), (412, 732, True), (780, 360, True)):
        p = tour(b, width=w, height=h, has_touch=touch)
        for i in range(1, 4):
            act(p, "next")
            p.wait_for_timeout(120)
            x = p.evaluate(
                "(()=>{const r=q=>document.querySelector(q).getBoundingClientRect(),v=r('.tour-view'),o=r('.tour-stops .on'),side=o.right<=v.left;return {top:side?0:v.bottom,on:o.top,view:v.bottom,h:v.height,w:document.documentElement.scrollWidth}})()"
            )
            if x["on"] < x["top"] - 1 or x["on"] > h - 100 or x["view"] < 100 or x["w"] > w:
                hidden.append((w, h, i, x))
        if w == 360:
            shot(p, "tour-next-phone")
        p.context.close()
    s.check(
        "V17 after Next, a phone shows the stop, its choices and the picture", not hidden, hidden
    )
    p = tour(b)
    act(p, "stop:3")
    act(p, "set:late:true")
    t = text(p)
    s.check(
        "V17 Two missed shows both missed payments at once",
        "₦1,453,333.33" in t
        and p.locator('[data-act="tour:set:day:90"]').get_attribute("aria-pressed") == "true",
        t,
    )
    s.check(
        "V17 the still picture covers its tick while payments are missed",
        p.locator(".tour-view").get_attribute("data-missed") is not None
        and p.evaluate("getComputedStyle(document.querySelector('.tour-pic'),'::before').width")
        != "auto",
    )
    s.check("V17 a match is not called proof", "does not prove that money moved" in t, t)
    s.check(
        "V17 the picture description names only what it shows",
        "calendar" not in p.locator("#tour-alt").inner_text(),
    )
    p.context.close()
    # ---- Stepping by keyboard and by mouse at laptop, tablet and phone sizes ----
    lost = []
    for w, h in ((1440, 900), (1536, 730), (1366, 650), (1280, 600), (820, 1180), (390, 844)):
        p = tour(b, width=w, height=h)
        p.locator('[data-act="tour:next"]').focus()
        for i in range(3):
            if w < 1000:
                p.locator('[data-act="tour:next"]').focus()
            p.keyboard.press("Enter")
            p.wait_for_timeout(120)
            r = p.evaluate(
                "(()=>{const r=document.activeElement.getBoundingClientRect(),v=document.querySelector('.tour-view').getBoundingClientRect();return [r.top,r.bottom,innerWidth<1000?v.bottom:0]})()"
            )
            if r[0] < r[2] - 1 or r[1] > h + 1:
                lost.append((w, h, i, r))
        if "Reconcile" not in said(p):
            lost.append((w, h, said(p)))
        p.context.close()
    s.check("V17 Enter on Next reaches stop 4 and focus is always on screen", not lost, lost)
    twice = []
    for w, h, across in (
        (1440, 900, 30),
        (1536, 730, 30),
        (1920, 1080, 30),
        (390, 844, 175),
        (844, 390, 330),
    ):
        p = tour(b, width=w, height=h)
        p.locator('[data-act="tour:next"]').scroll_into_view_if_needed()
        q = p.locator('[data-act="tour:next"]').bounding_box()
        p.mouse.dblclick(q["x"] + min(across, q["width"] - 20), q["y"] + q["height"] / 2, delay=40)
        p.wait_for_timeout(100)
        twice.append(
            said(p)
            + str(p.locator('[data-act="tour:set:accepted:true"][aria-pressed=true]').count())
        )
        p.context.close()
    s.check(
        "V17 a double click on Next moves one stop",
        all("Choose funding" in x and x[-1] == "0" for x in twice),
        twice,
    )

    # The second press does nothing on any other button either, nor on the page that Close brings back.
    def double(p, name):
        x = p.locator(f'[data-act="tour:{name}"]').first
        x.scroll_into_view_if_needed()
        q = x.bounding_box()
        p.mouse.dblclick(q["x"] + q["width"] / 2, q["y"] + q["height"] / 2, delay=40)
        p.wait_for_timeout(250)

    odd = []

    def mode(p):
        return p.locator(".tour").get_attribute("data-mode")

    for w, h in ((568, 320), (640, 360), (667, 375), (390, 844), (1440, 900)):
        p = tour(b, width=w, height=h)
        double(p, "full")
        if mode(p) != "still" or p.files or not p.locator(".tour.full").count():
            odd.append((w, h, "full", mode(p), p.files))
        double(p, "full")
        double(p, "load")
        p.wait_for_timeout(400)
        if mode(p) == "still":
            odd.append((w, h, "load"))
        load(p) if mode(p) == "still" else p.locator(".tour[data-mode=live]").wait_for()
        double(p, "still")
        if mode(p) != "still":
            odd.append((w, h, "still", mode(p)))
        p.evaluate("location.hash = ''")
        p.locator(".land-foot").wait_for()
        p.evaluate("location.hash = '#/tour'")
        p.locator(".tour").wait_for()
        double(p, "close")
        if (
            p.evaluate("location.hash.replace('#/', '')")
            or p.locator(".land-foot").count() != 1
            or p.locator("#modal[open]").count()
        ):
            odd.append((w, h, "close", p.url[-20:]))
        p.evaluate("location.hash = '#/tour/text'")
        p.locator(".tour-text").wait_for()
        double(p, "swap:")
        if not p.locator(".tour").count():
            odd.append((w, h, "text to picture", p.url[-20:]))
        p.context.close()
    s.check(
        "V17 a double click on any tour button does what one click does, and never loads 3D unasked",
        not odd,
        odd,
    )
    p = tour(b, width=1024, height=768)
    p.locator('[data-act="tour:in"]').focus()
    p.set_viewport_size({"width": 960, "height": 480})
    p.wait_for_timeout(200)
    s.check(
        "V10 focus stays on its button when the tour changes to one column",
        p.evaluate("document.activeElement.dataset.act") == "tour:in",
        p.evaluate("document.activeElement.outerHTML")[:120],
    )
    p.context.close()
    cut = []
    for w, h, calm in (
        (600, 340, False),
        (640, 360, False),
        (667, 375, False),
        (780, 360, True),
        (844, 390, True),
    ):
        p = tour(b, width=w, height=h, reduced_motion="reduce" if calm else "no-preference")
        act(p, "next")
        p.wait_for_timeout(100)
        cut += [
            (w, h, "number", n)
            for n in p.locator(".tour-stops li > button span").all_inner_texts()
            if len(n) != 2
        ] + [
            (w, h, "number split", b["height"])
            for b in (x.bounding_box() for x in p.locator(".tour-stops li > button span").all())
            if b["height"] > 30
        ]
        for state in ("still", "full"):
            if state == "full":
                act(p, "full")
                p.wait_for_timeout(300)
            cut += [
                (w, h, state, x)
                for x in p.evaluate(
                    "[...document.querySelectorAll('.tour-tools button')].map(e=>[e.textContent.trim(),e.getBoundingClientRect(),e.closest('.tour-stage').getBoundingClientRect()]).filter(([,r,s])=>r.right>innerWidth+1||r.left<s.left-1||r.bottom>innerHeight+1||r.top<0).map(([n,r])=>[n,Math.round(r.left),Math.round(r.right),Math.round(r.bottom)])"
                )
            ]
        p.context.close()
    s.check(
        "V17 zoom, reset and full screen stay whole and on screen on a phone held sideways",
        not cut,
        cut,
    )
    # ---- Close and Escape, by keyboard ----
    p = tour(b, path="")
    link = p.locator('#root a[href="#/tour"]').first
    link.focus()
    p.keyboard.press("Enter")
    p.locator(".tour").wait_for()
    s.check("V17 focus starts at the heading", p.evaluate("document.activeElement.tagName") == "H1")
    p.keyboard.press("Tab")
    p.keyboard.press("Tab")
    p.keyboard.press("Enter")
    s.check(
        "V17 stops work by keyboard alone",
        "Choose funding" in said(p)
        and p.evaluate("document.activeElement.dataset.act") == "tour:stop:1",
        said(p),
    )
    p.keyboard.press("Escape")
    p.locator(".tour").wait_for(state="detached")
    with contextlib.suppress(Exception):
        p.wait_for_function(
            "document.activeElement.getAttribute('href') === '#/tour'", timeout=3000
        )
    s.check(
        "V17 Escape returns to the page and the link used",
        p.evaluate("document.activeElement.getAttribute('href')") == "#/tour",
        p.evaluate("document.activeElement.outerHTML.slice(0,120)"),
    )
    p.go_back()
    p.wait_for_timeout(200)
    s.check("V17 Back does not reopen a closed tour", p.locator(".tour").count() == 0, p.url)
    p.context.close()
    # ---- Arrow keys in the scene on a tablet ----
    p = tour(b, width=820, height=1180)
    load(p)
    p.locator(".tour-view").focus()
    for _ in range(3):
        p.keyboard.press("ArrowRight")
        rest(p)
    s.check(
        "V17 the arrow keys go on working in a narrow window",
        "Reconcile" in said(p) and p.evaluate("document.activeElement.className") == "tour-view",
        said(p),
    )
    p.context.close()
    # At 200% zoom on a small screen the picture and its focus ring stay in view.
    p = tour(b, width=512, height=384)
    load(p)
    p.locator(".tour-view").focus()
    away = []
    for _ in range(3):
        p.keyboard.press("ArrowRight")
        rest(p)
        x = p.locator(".tour-view").bounding_box()
        if x["y"] + x["height"] <= 40 or x["y"] >= 384 - 40:
            away.append(x)
    s.check("V10 arrow keys keep the focused scene on a very small screen", not away, away)
    p.context.close()
    # ---- The scene ----
    p = tour(b)
    load(p)
    s.check(
        "V17 scene loads after consent from one local file",
        len(p.files) == 1 and not p.sent,
        p.files + p.sent,
    )
    s.check(
        "V17 scene has a text alternative",
        "a calendar" in p.locator("#tour-alt").inner_text()
        and "glass plinth" in p.locator("#tour-alt").inner_text()
        and p.locator(".tour-view").get_attribute("aria-describedby") == "tour-alt tour-keys"
        and p.locator("canvas").get_attribute("aria-hidden") == "true",
    )
    first = rest(p)
    box = p.locator("canvas").bounding_box()
    s.check("V17 pixel ratio is capped", first["ratio"] <= 1.5, first["ratio"])
    p.wait_for_timeout(900)
    s.check(
        "V17 nothing is drawn while idle",
        stats(p)["frames"] == first["frames"],
        (first["frames"], stats(p)["frames"]),
    )
    seen = [p.locator(".tour-view").screenshot()]
    for i in (1, 2, 3, 0):
        act(p, f"stop:{i}")
        st = rest(p)
        seen.append(p.locator(".tour-view").screenshot())
        if st["stop"] != i:
            s.check(f"V17 scene follows stop {i + 1}", False, st)
        shot(p, f"tour-scene-{i + 1}")
    s.check("V17 each stop shows its own view", len(set(seen)) == 5, len(set(seen)))
    # Places are measured from the whole-scene view. The lender sits partly beside the shop's awning.
    found = {}
    for name, fx, fy in (
        ("supplier", -0.27, -0.35),
        ("lender", 0.29, -0.24),
        ("shop", -0.1, 0.02),
        ("receipt", 0.34, 0.14),
        ("empty", 0.12, 0.26),
    ):
        act(p, "reset")
        rest(p)
        box = p.locator("canvas").bounding_box()
        k = min(box["height"], box["width"] / 1.02)
        p.mouse.click(box["x"] + box["width"] / 2 + fx * k, box["y"] + box["height"] / 2 + fy * k)
        found[name] = said(p)
    want = {
        "supplier": "Read the invoice",
        "lender": "Choose funding",
        "shop": "Check delivery",
        "receipt": "Reconcile repayments",
        "empty": "Widest view",
    }
    s.check(
        "V17 clicking an object opens its stop, and empty space does nothing",
        all(want[n] in found[n] for n in want),
        found,
    )
    act(p, "stop:1")
    act(p, "set:bank:grove")
    act(p, "set:accepted:true")
    g = rest(p)["state"]
    act(p, "stop:2")
    act(p, "set:missing:true")
    m = rest(p)["state"]
    act(p, "stop:3")
    act(p, "set:day:90")
    act(p, "set:late:true")
    d = rest(p)
    s.check(
        "V17 scene shows the same choices as the page",
        g["bank"] == "grove"
        and g["accepted"]
        and m["missing"]
        and d["state"]["day"] == 90
        and d["state"]["late"],
        (g, m, d),
    )
    view = p.locator(".tour-view")
    view.focus()
    p.keyboard.press("ArrowLeft")
    s.check(
        "V17 arrow keys change the stop inside the scene",
        "Check delivery" in said(p)
        and p.evaluate("document.activeElement.className") == "tour-view",
        said(p),
    )
    p.keyboard.press("+")
    a = rest(p)
    p.keyboard.press("Shift+ArrowRight")
    z = rest(p)
    s.check(
        "V17 keyboard zoom and turn",
        a["zoom"] == 1.25 and z["view"]["turn"] != a["view"]["turn"],
        (a["view"], z["view"]),
    )
    box = p.locator("canvas").bounding_box()
    x, y = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x - 900, y, steps=6)
    p.mouse.up()
    far = rest(p)
    s.check(
        "V17 dragging turns within limits and keeps the stop",
        abs(far["view"]["turn"] + 27) <= 42.01
        and far["stop"] == 2
        and far["view"]["turn"] != z["view"]["turn"],
        far["view"],
    )
    p.mouse.move(x, y)
    y0 = p.evaluate("scrollY")
    p.mouse.wheel(0, 60 if y0 < 60 else -60)
    p.wait_for_timeout(250)
    y1 = p.evaluate("scrollY")
    last = rest(p)
    s.check(
        "V17 scrolling over the scene scrolls the page, not the scene",
        y1 != y0
        and last["zoom"] == far["zoom"]
        and last["view"] == far["view"]
        and p.evaluate("getComputedStyle(document.querySelector('canvas')).touchAction")
        == "pan-y pinch-zoom",
        (y0, y1, last["view"]),
    )
    took = p.evaluate(
        "()=>new Promise(ok=>{document.querySelector('[data-act=\"tour:stop:0\"]').click();const a=performance.now(),f=()=>__scene.stats().moving?requestAnimationFrame(f):ok(performance.now()-a);requestAnimationFrame(f)})"
    )
    s.check("V17 a camera move ends within about 600 ms", 300 < took < 800, round(took))
    print(f"     one camera move: {took:.0f} ms, including the last software-drawn frame")
    act(p, "full")
    p.wait_for_timeout(400)
    name = p.locator('[data-act="tour:full"]').inner_text()
    shot(p, "tour-full")
    whole, wide, stops = (p.locator(q).bounding_box() for q in (".tour", "canvas", "#tour-steps"))
    s.check(
        "V17 full screen fills the window and names its exit",
        name == "Exit full screen"
        and [whole[k] for k in ("x", "y", "width", "height")] == [0, 0, 1040, 640],
        (name, whole),
    )
    s.check(
        "V17 full screen keeps the scene clear of the stops",
        wide["x"] >= stops["x"] + stops["width"]
        and wide["height"] >= 400
        and wide["x"] + wide["width"] == 1040,
        (wide, stops),
    )
    act(p, "full")
    p.wait_for_timeout(300)
    s.check(
        "V17 full screen can be left",
        p.locator('[data-act="tour:full"]').inner_text() == "Full screen"
        and p.locator(".tour").count() == 1,
    )
    canvas = p.query_selector("canvas")
    act(p, "close")
    p.wait_for_timeout(300)
    s.check(
        "V17 closing frees the scene",
        canvas.evaluate("c=>!c.isConnected&&c.getContext('webgl2').isContextLost()"),
    )
    n = stats(p)["frames"]
    p.wait_for_timeout(300)
    s.check(
        "V17 nothing is drawn after closing",
        stats(p)["frames"] == n and not p.problems and not p.sent,
        p.problems + p.sent,
    )
    st = far
    print(
        f"     software rendering: worst frame {st['worst']:.0f} ms on the main thread, {st['triangles']} triangles, {st['calls']} draw calls"
    )
    p.context.close()
    # ---- A phone: smaller picture, whole pixels, and no drawing while the scene is out of sight ----
    p = tour(b, width=390, height=480, device_scale_factor=2)
    load(p)
    st = rest(p)
    s.check("V17 small screens draw one pixel per point", st["ratio"] == 1, st["ratio"])
    p.evaluate("scrollTo(0,document.documentElement.scrollHeight)")
    p.wait_for_timeout(300)
    n = stats(p)
    p.evaluate("__scene.set(1,{wide:false})")
    p.wait_for_timeout(400)
    m = stats(p)
    p.evaluate("scrollTo(0,0)")
    p.wait_for_timeout(300)
    z = rest(p)
    s.check(
        "V17 nothing is drawn out of sight, and it catches up on return",
        not n["visible"] and m["frames"] == n["frames"] and z["frames"] > m["frames"],
        (n["visible"], n["frames"], m["frames"], z["frames"]),
    )
    p.context.close()
    # ---- Cancel, missing file, no WebGL, less motion, data saving ----
    # Local files cannot be held back, so this part uses a web address answered from disk. No server runs.
    c = b.new_context(viewport={"width": 1040, "height": 640})
    c.add_init_script(HOOK)
    held = []
    c.route(
        "**/*",
        lambda r: (
            held.append(r)
            if r.request.url.endswith(FILE.name)
            else r.fulfill(path=DEMO, content_type="text/html")
        ),
    )
    p = c.new_page()
    p.set_default_timeout(6000)
    p.goto("http://valo.test/" + DEMO.name + "#/tour")
    act(p, "load")
    p.wait_for_timeout(200)
    s.check(
        "V17 the scene file is asked for once, beside the page",
        [r.request.url for r in held] == ["http://valo.test/Valo-Tour.js"],
        held,
    )
    waiting = p.locator(".tour-load").inner_text(), p.locator(".tour-pic").is_visible()
    act(p, "still")
    s.check(
        "V17 poster and Cancel stay while loading", "Loading" in waiting[0] and waiting[1], waiting
    )
    s.check(
        "V17 Cancel stops at once",
        p.locator(".tour").get_attribute("data-mode") == "still"
        and "Still picture shown" in said(p),
        said(p),
    )
    for r in held:
        r.fulfill(path=FILE, content_type="text/javascript")
    p.wait_for_timeout(700)
    s.check(
        "V17 a late file does not start the scene",
        p.locator("canvas").count() == 0
        and p.locator(".tour").get_attribute("data-mode") == "still",
    )
    held.clear()
    act(p, "load")
    p.wait_for_timeout(200)
    for r in held:
        r.fulfill(path=FILE, content_type="text/javascript")
    p.locator(".tour[data-mode=live]").wait_for(timeout=25000)
    s.check(
        "V17 loading works after a cancel, from a web address", p.locator("canvas").count() == 1
    )
    c.close()
    with tempfile.TemporaryDirectory() as d:
        copy = Path(d) / DEMO.name
        shutil.copy(DEMO, copy)
        p = tour(b, demo=copy)
        act(p, "load")
        p.locator("text=The 3D file could not be opened").first.wait_for()
        act(p, "stop:3")
        s.check(
            "V17 a missing file explains itself and keeps the still tour",
            "₦20,000 loss" in text(p) and p.locator('[data-act="tour:load"]').count() == 1,
        )
        p.context.close()
    p = tour(b, scripts=["HTMLCanvasElement.prototype.getContext=()=>null"])
    act(p, "stop:1")
    s.check(
        "V17 without WebGL the still tour explains and works",
        "cannot draw 3D" in text(p, ".tour-load")
        and p.locator('[data-act="tour:load"]').count() == 0
        and "₦180,000" in text(p)
        and not p.files,
        text(p, ".tour-load"),
    )
    p.context.close()
    p = tour(
        b,
        scripts=["Element.prototype.requestFullscreen=()=>Promise.reject(Error('no'))"],
        width=1440,
        height=900,
    )
    act(p, "full")
    p.wait_for_timeout(150)
    area = p.locator(".tour").bounding_box()
    inside = p.locator('[data-act="tour:full"]').inner_text()
    shot(p, "tour-full-still")
    p.keyboard.press("Escape")
    p.wait_for_timeout(100)
    s.check(
        "V17 without browser full screen it fills the window, and Escape leaves that first",
        area["height"] == 900
        and inside == "Exit full screen"
        and p.locator(".tour:not(.full)").count() == 1
        and p.locator('[data-act="tour:full"]').inner_text() == "Full screen",
        (area, inside),
    )
    p.context.close()
    p = tour(b, scripts=["Object.defineProperty(navigator,'connection',{value:{saveData:true}})"])
    s.check(
        "V17 data saving keeps the still tour and says so",
        "Data saving is on" in text(p, ".tour-load") and not p.files,
        text(p, ".tour-load"),
    )
    p.context.close()
    p = tour(b, reduced_motion="reduce")
    why = text(p, ".tour-load")
    s.check(
        "V17 less motion keeps the still tour until asked",
        "less motion" in why and "Load anyway" in why and not p.files,
        why,
    )
    load(p)
    rest(p)
    n = stats(p)["frames"]
    act(p, "stop:2")
    end = rest(p)
    s.check(
        "V17 less motion changes the view in one cut",
        end["frames"] - n <= 2 and end["stop"] == 2,
        end["frames"] - n,
    )
    p.context.close()

    # ---- A finger on the 3D scene ----
    # The page scrolls to the stop it opens. A choice made as the finger lifts would hand the click of that same
    # tap to whatever button had arrived under it, so the scene waits for the click.
    VIEW = "(()=>{const r=document.querySelector('.tour-view').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()"
    STATE = "(()=>[document.querySelector('.tour-stops .on>button span')?.textContent,[...document.querySelectorAll('.tour-pick [aria-pressed=true]')].map(x=>x.dataset.act.slice(9)).join(','),location.hash,document.querySelector('.tour-tools output').textContent])()"

    def finger(width, height, fx, fy, taps, **options):
        """Taps a point of the scene, given as fractions of its shorter side, and returns what the tour shows."""
        p = tour(b, width=width, height=height, is_mobile=True, has_touch=True, **options)
        p.locator('.tour [data-act="tour:load"]').tap()
        p.locator(".tour[data-mode=live]").wait_for(timeout=25000)
        p.wait_for_timeout(300)
        x0, y0, w, h = p.evaluate(VIEW)
        side = min(w, h)
        at = {"x": x0 + w / 2 + (fx - 0.5) * side, "y": y0 + h / 2 + (fy - 0.5) * side}
        cdp = p.context.new_cdp_session(p)
        for i in range(taps):
            if i:
                p.wait_for_timeout(100)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [at]})
            p.wait_for_timeout(30)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        p.wait_for_timeout(600)
        seen = p.evaluate(STATE)
        p.context.close()
        return seen

    once = [
        finger(390, 844, 0.78, 0.33, 1, reduced_motion="reduce"),
        finger(390, 844, 0.45, 0.52, 1, reduced_motion="reduce"),
    ]
    s.check(
        "V17 one tap on the lender or the cartons opens that stop and presses no button",
        once
        == [["02", "bank:cedar,accepted:", "#/tour", "1×"], ["03", "missing:", "#/tour", "1×"]],
        once,
    )
    twice = [finger(667, 375, 0.25, 0.2, 2), finger(640, 360, 0.45, 0.55, 2)]
    s.check(
        "V17 a double tap on the shop or the cartons opens that stop and no other",
        twice == [["01", "", "#/tour", "1×"], ["03", "missing:", "#/tour", "1×"]],
        twice,
    )
    # The zoom figure grows from 1× to 1.25×. If that moved the buttons, the second press would miss.
    zooms = []
    for width in (1366, 1272, 726):
        p = tour(b, width=width, height=650 if width > 1000 else 700)
        load(p)
        p.wait_for_timeout(300)
        key = p.locator('[data-act="tour:in"]')
        key.scroll_into_view_if_needed()
        q = key.bounding_box()
        for _ in range(3):
            p.mouse.click(q["x"] + q["width"] / 2, q["y"] + q["height"] / 2)
            p.wait_for_timeout(450)
        zooms.append(text(p, ".tour-tools output"))
        p.context.close()
    s.check("V17 three presses on one spot zoom in three times", zooms == ["1.75×"] * 3, zooms)
    # Full screen changes the layout around the button that keeps focus.
    hidden = []
    for width, height in ((568, 320), (546, 307), (320, 480), (1440, 900)):
        p = tour(b, width=width, height=height, reduced_motion="reduce")
        for want in ("Exit full screen", "Full screen"):
            p.locator('[data-act="tour:full"]').focus()
            p.keyboard.press("Enter")
            p.wait_for_timeout(400)
            name, top, bottom = p.evaluate(
                "(()=>{const e=document.activeElement,r=e.getBoundingClientRect();return [e.textContent.trim(),r.top,r.bottom]})()"
            )
            if name != want or top < 0 or bottom > height + 0.5:
                hidden.append((width, height, name, round(top), round(bottom)))
        p.context.close()
    s.check("V17 the full screen button keeps focus and stays on screen", not hidden, hidden)
s.done()
