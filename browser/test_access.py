"""Demo login, sample codes, demo profiles, resume, clear, and the real sign-in of the local edition.
Run: CHROME_BIN=... python browser/test_access.py   (NODE_BIN=... if node 24 is not on the path)"""

import subprocess
import tempfile
import time
from urllib.request import urlopen

from common import (
    ROOT,
    WIDTHS,
    Suite,
    chromium,
    contextmanager,
    controls,
    getenv,
    go,
    h1,
    open_demo,
    overflow,
    role,
    sample,
    shot,
)

s = Suite("access")
FREE = "input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable]"
SUBMIT = "#root main [type=submit]"


def to(page, path):
    page.evaluate("p => { location.hash = '#/' + p }", path)
    page.wait_for_timeout(90)


def text(page, sel="#root main"):
    return page.locator(sel).first.inner_text()


def shown_code(page):
    if page.locator('[data-act="access-show"]').inner_text().startswith("Show"):
        page.click('[data-act="access-show"]')
    return page.locator(".access-code output").inner_text().strip()


def focus(page):
    return page.evaluate(
        "document.activeElement.name || (document.activeElement.innerText || '').trim()"
    )


def alert(page):
    return " ".join(x.strip() for x in page.locator("#root [role=alert]:visible").all_inner_texts())


def pick(page, who):
    page.select_option("#f-profile", who)


def login(page, who="sme", remember=False):
    pick(page, who)
    page.click('[data-act="access-fill"]')
    if remember:
        page.check("[name=remember]")
    page.click(SUBMIT)
    page.locator(".work").wait_for()


def make(page, role="sme", bank=None, shop=None, stage=None):
    to(page, "register")
    page.check(f"[name=role][value={role}]")
    if bank:
        page.check(f"[name=bank][value={bank}]")
    page.click(SUBMIT)
    page.locator("#f-shop").wait_for()
    if shop:
        page.select_option("#f-shop", label=shop)
    if stage:
        page.select_option("#f-stage", stage)
    page.click(SUBMIT)
    page.check("[name=confirm]")


def saved(page):
    return page.evaluate(
        "Object.keys(JSON.parse(localStorage.getItem('valo-demo-3') || sessionStorage.getItem('valo-demo-3') || '{\"slots\":{}}').slots)"
    )


def sign_out(page):
    page.locator('[data-act="signout"]:visible').first.click()
    page.locator(".work").wait_for(state="detached")


def clean(page):
    return not page.problems and not page.sent


def entry(b):
    p = open_demo(b, path="#/login")
    s.check(
        "V04 login shows the demo notice before the first field",
        "SIMULATION ONLY" in text(p).upper()
        and p.evaluate(
            "document.querySelector('main .eyebrow').getBoundingClientRect().bottom < document.querySelector('#f-profile').getBoundingClientRect().top"
        ),
    )
    names = p.locator("#f-profile option").all_inner_texts()
    s.check(
        "V04 login starts on “Choose a demo profile” and lists five invented profiles",
        p.input_value("#f-profile") == ""
        and names[0] == "Choose a demo profile"
        and names[1] == "Ada · Stock buyer / Abuja"
        and len(names) == 6,
        names,
    )
    s.check(
        "V04 login shows the podium picture as decoration",
        p.evaluate(
            "(i => i.complete && i.naturalWidth > 0 && i.alt === '')(document.querySelector('.access-art img'))"
        ),
    )
    s.check(
        "V14 remembering is off by default",
        not p.is_checked("[name=remember]")
        and "This demo will close when you leave this tab." in text(p),
    )
    free = {"login": p.locator(FREE).count()}
    p.click(SUBMIT)
    s.check(
        "V04 missing profile is announced and focused",
        alert(p) == "Choose a demo profile to continue." and focus(p) == "profile",
        (alert(p), focus(p)),
    )
    p.click('[data-act="access-fill"]')
    s.check(
        "V04 a code needs a profile first",
        alert(p) == "Choose a demo profile to continue." and focus(p) == "profile",
    )
    pick(p, "sme")
    s.check(
        "V04 choosing a profile clears the error",
        alert(p) == "" and p.get_attribute("#f-profile", "aria-invalid") is None,
    )
    p.click(SUBMIT)
    s.check(
        "V04 missing code is announced and focus goes to “Use sample code”",
        alert(p) == "Use the sample code to continue." and focus(p) == "Use sample code",
        (alert(p), focus(p)),
    )
    p.click('[data-act="access-fill"]')
    s.check(
        "V04 the code is a masked output, not an input",
        p.locator(".access-code output").count() == 1
        and "••••••" in text(p, ".access-code")
        and p.locator(".access-code input").count() == 0,
    )
    first = shown_code(p)
    s.check(
        "V04 Show reveals six digits",
        len(first.split()) == 6 and first.replace(" ", "").isdigit(),
        first,
    )
    p.click('[data-act="access-show"]')
    s.check("V04 Hide masks them again", first not in text(p) and focus(p).startswith("Show"))
    pick(p, "cedar")
    p.click(SUBMIT)
    s.check(
        "V04 a code from another profile is refused with a remedy",
        alert(p) == "The code belongs to a different profile. Choose a new code to continue."
        and focus(p) == "Get a new demo code"
        and p.input_value("#f-profile") == "cedar",
        (alert(p), focus(p)),
    )
    pick(p, "sme")
    p.click("summary")
    p.click('[data-act="access-old"]')
    s.check(
        "V04 an expired code is explained and the profile stays",
        alert(p) == "Code expired. Your saved example is unchanged."
        and focus(p) == "Get a new demo code"
        and p.input_value("#f-profile") == "sme",
        (alert(p), focus(p)),
    )
    s.check("V04 the page says the code protects nothing", "It protects nothing" in text(p))
    p.keyboard.press("Enter")
    p.locator(".access-digits").wait_for()
    t = text(p)
    free["code"] = p.locator(FREE).count()
    s.check(
        "V04 a fresh code shows the profile and 4 7 1 9 2 8",
        all(
            x in t
            for x in (
                "4 7 1 9 2 8",
                "For this walkthrough only",
                "This code works only for the sample. There is no email or SMS to check.",
            )
        )
        and "ADA" in t.upper(),
        t,
    )
    p.click("text=Cancel")
    p.locator("#f-profile").wait_for()
    s.check(
        "V04 Cancel changes nothing",
        p.input_value("#f-profile") == "sme"
        and "Code expired" in alert(p)
        and shown_code(p) == first,
    )
    p.click("text=Get a new demo code")
    p.click('[data-act="access-use"]')
    p.locator("#f-profile").wait_for()
    s.check(
        "V04 Use sample code returns to login with the new code filled in",
        "••••••" in text(p, ".access-code")
        and shown_code(p) == "4 7 1 9 2 8"
        and p.input_value("#f-profile") == "sme"
        and alert(p) == "",
    )
    p.click('[data-act="access-new"]:visible')
    p.locator(".access-digits").wait_for()
    second = text(p, ".access-digits")
    p.go_back()
    p.click('[data-act="access-fill"]')
    s.check(
        "V04 the old code stops working and the next one differs",
        second != "4 7 1 9 2 8" and shown_code(p) == "4 7 1 9 2 8" != first,
        second,
    )
    p.click(SUBMIT)
    p.locator(".work").wait_for()
    s.check(
        "V04 login opens the owner workspace",
        "Ada" in text(p, ".who") and "Which offer suits this order?" in h1(p),
    )
    p.go_back()
    p.wait_for_timeout(90)
    s.check(
        "V04 opening a workspace uses up the code",
        "No code yet" in text(p) and p.input_value("#f-profile") == "",
    )
    for who, label, seen in (
        ("sme", "Open buyer workspace", "Ada"),
        ("cedar", "Open lender workspace", "Cedar Finance"),
        ("grove", "Open lender workspace", "Grove Credit"),
        ("fund", "Open treasury workspace", "Treasury"),
        ("ops", "Open operations workspace", "Case handler"),
    ):
        to(p, "login")
        pick(p, who)
        name = p.locator(SUBMIT).inner_text()
        login(p, who)
        s.check(
            f"V04 {who} button reads “{label}” and opens that view",
            name == label and seen in text(p, ".who"),
            (name, text(p, ".who")),
        )
    sign_out(p)
    s.check("V14 sign-out returns home", p.locator(".work").count() == 0 and "#/app" not in p.url)
    p.go_back()
    p.locator("#f-profile").wait_for()
    s.check(
        "V04 after sign-out, Back shows login without the profile, name or code",
        p.input_value("#f-profile") == ""
        and "No code yet" in text(p)
        and p.locator("text=Resume").count() == 0,
    )
    login(p, "ops")
    s.check("V04 logging in from there opens the workspace", "Case handler" in text(p, ".who"))
    sign_out(p)
    to(p, "code")
    s.check(
        "V04 a code page without a profile points back to login",
        "Choose a demo profile" in text(p) and p.locator(".access-digits").count() == 0,
    )
    to(p, "register")
    free["register"] = p.locator(FREE).count()
    p.click(SUBMIT)
    free["register 2"] = p.locator(FREE).count()
    p.click(SUBMIT)
    free["register 3"] = p.locator(FREE).count()
    to(p, "clear")
    free["clear"] = p.locator(FREE).count()
    s.check(
        "V04 no page in the flow accepts typed text",
        not any(free.values()) and len(free) == 6,
        free,
    )
    s.check("V04 login flow: no script errors and no requests", clean(p), (p.problems, p.sent))
    p.context.close()


def keyboard(b):
    p = open_demo(b, path="#/login")

    def tab(want):
        for _ in range(14):
            p.keyboard.press("Tab")
            if focus(p).startswith(want):
                return True

    p.locator("#f-profile").wait_for()
    ok = tab("profile")
    p.keyboard.type("Ada")
    ok &= tab("Use sample code") is True
    p.keyboard.press("Enter")
    ok &= tab("remember") is True
    p.keyboard.press("Space")
    ok &= tab("Open buyer workspace") is True
    p.keyboard.press("Enter")
    p.locator(".work").wait_for()
    s.check(
        "V04 keyboard only: profile, code, remember, open",
        ok and "Ada" in text(p, ".who") and focus(p) == h1(p),
        focus(p),
    )
    s.check(
        "V04 keyboard: remembering took effect", p.evaluate("!!localStorage.getItem('valo-demo-3')")
    )
    p.context.close()
    p = open_demo(b, path="#/login")
    p.clock.install()
    pick(p, "sme")
    p.click('[data-act="access-fill"]')
    p.clock.fast_forward("10:01")
    p.click(SUBMIT)
    s.check("V04 a code is refused after 10 minutes", "Code expired." in alert(p), alert(p))
    p.locator('[data-act="try"]:visible').click()
    p.locator(".work").wait_for()
    s.check("V04 Try the demo skips the form", "Ada" in text(p, ".who"))
    p.context.close()


def profiles(b):
    p = open_demo(b, path="#/register")
    s.check(
        "V04 step 1 shows the demo notice and four workspaces",
        "SIMULATION ONLY" in text(p).upper()
        and p.locator("[name=role]").count() == 4
        and not p.is_visible("#access-bank"),
    )
    p.check("[value=lender]")
    s.check(
        "V04 Lender asks for Cedar or Grove",
        p.is_visible("#access-bank") and p.locator("[name=bank]").count() == 2,
    )
    p.check("[value=grove]")
    p.click(SUBMIT)
    p.locator("#f-stage").wait_for()
    s.check(
        "V04 step 2 has its own heading and focus", h1(p) == "The sample shop" == focus(p), focus(p)
    )
    s.check(
        "V04 Grove starts only where Grove has work",
        p.locator("#f-stage option").all_inner_texts()
        == ["Waiting for quotes", "Two offers ready"],
    )
    p.select_option("#f-shop", label="Garki Pantry")
    s.check(
        "V04 market and trade follow the business",
        text(p, "#access-place") == "Garki Market, Abuja · Dry groceries",
    )
    p.go_back()
    p.wait_for_timeout(90)
    s.check(
        "V04 browser Back keeps the workspace choice",
        p.is_checked("[value=lender]") and p.is_checked("[value=grove]"),
    )
    p.check("[value=sme]")
    p.click(SUBMIT)
    p.locator("#f-shop").wait_for()
    s.check(
        "V04 changing the role keeps the shop",
        p.locator("#f-shop option:checked").inner_text() == "Garki Pantry"
        and p.input_value("#f-stage") == "draft",
    )
    p.click(SUBMIT)
    t = text(p, ".pairs")
    s.check(
        "V04 review lists every choice",
        all(
            x in t
            for x in (
                "Ada",
                "Owner",
                "Garki Pantry",
                "Garki Market, Abuja",
                "Dry groceries",
                "New stock order",
            )
        ),
        t,
    )
    p.click(SUBMIT)
    s.check(
        "V04 missing acknowledgement is announced and focused",
        alert(p) == "Confirm this is a demo to continue."
        and focus(p) == "confirm"
        and "Garki Pantry" in text(p),
        alert(p),
    )
    p.click("text=Edit sample details")
    p.locator("#f-shop").wait_for()
    s.check(
        "V04 Edit returns with every choice",
        p.locator("#f-shop option:checked").inner_text() == "Garki Pantry",
    )
    p.click("text=Change workspace")
    p.wait_for_timeout(90)
    s.check("V04 Change workspace keeps the role", p.is_checked("[value=sme]"))
    p.click(SUBMIT)
    p.click(SUBMIT)
    p.check("[name=confirm]")
    p.evaluate(f"() => {{ const b = document.querySelector('{SUBMIT}'); b.click(); b.click() }}")
    p.locator(".work").wait_for()
    p.wait_for_timeout(120)
    s.check(
        "V04 a double press creates one profile and opens its draft order",
        saved(p) == ["p-1"]
        and h1(p) == "Start your stock order"
        and "Garki Pantry" in text(p, ".who"),
        (saved(p), h1(p)),
    )
    p.go_back()
    p.locator("[name=confirm]").wait_for()
    p.check("[name=confirm]")
    p.click(SUBMIT)
    p.locator(".work").wait_for()
    s.check("V04 Back and create again opens the same profile", saved(p) == ["p-1"], saved(p))
    to(p, "login")
    login(p, "sme")
    s.check(
        "V04 the tour stays separate from the new profile",
        sorted(saved(p)) == ["p-1", "tour"] and "Wuse Stockroom" in text(p, ".who"),
        saved(p),
    )
    to(p, "login")
    option = p.locator("#f-profile option").last.inner_text()
    login(p, "p-1")
    s.check(
        "V04 login lists the new profile and opens only its order",
        "Garki Pantry" in option and h1(p) == "Start your stock order",
        option,
    )
    for args, seen in (
        ({"role": "lender", "bank": "cedar"}, "Cedar Finance"),
        ({"role": "fund"}, "Treasury"),
        ({"role": "ops"}, "Case handler"),
    ):
        make(p, **args)
        p.click(SUBMIT)
        p.locator(".work").wait_for()
        s.check(f"V04 a created profile opens as {seen}", seen in text(p, ".who"), text(p, ".who"))
    s.check(
        "V04 each new set of choices gets its own profile",
        sorted(saved(p)) == ["p-1", "p-2", "p-3", "p-4", "tour"],
        saved(p),
    )
    s.check("V04 register: no script errors and no requests", clean(p), (p.problems, p.sent))
    p.context.close()


def returning(b):
    c = b.new_context(viewport={"width": 1440, "height": 1000})
    p = open_demo(b, context=c, path="#/login")
    login(p)
    q = open_demo(b, context=c, path="#/login")
    s.check(
        "V14 not remembered: a new tab starts clean",
        q.locator("text=Resume").count() == 0 and q.evaluate("localStorage.length") == 0,
    )
    q.close()
    sign_out(p)
    to(p, "login")
    login(p, remember=True)
    controls(p)
    s.check("V14 the choice carries into Demo controls", p.is_checked("#modal [type=checkbox]"))
    p.keyboard.press("Escape")
    sample(p, "late")
    controls(p)
    p.click('#modal [data-act="advance:1"]')
    p.wait_for_function('!document.querySelector("#modal").open')
    p.wait_for_timeout(150)
    sign_out(p)
    p.close()
    p = open_demo(b, context=c, path="#/login")
    t = text(p, ".access-saved")
    s.check(
        "V14 a return visit offers Resume with the case date and status",
        "2 Jun 2027 · Overdue" in t
        and "Ada · Wuse Stockroom" in t
        and p.locator('[data-act^="access-resume"]').count() == 1,
        t,
    )
    p.click('[data-act^="access-resume"]')
    p.locator(".work").wait_for()
    s.check(
        "V14 Resume opens the saved case",
        text(p, ".when") == "2 Jun 2027" and h1(p) == "Two missed payments",
        text(p, ".when"),
    )
    go(p, "support")
    to(p, "login")
    p.click('[data-act^="access-fresh"]')
    dialog = text(p, "#modal")
    p.click("#modal >> text=Keep my example")
    s.check(
        "V14 Start fresh asks first and can be refused",
        "cannot be undone" in dialog and "2 Jun 2027 · Overdue" in text(p, ".access-saved"),
        dialog,
    )
    q = open_demo(b, context=c, path="#/register")
    r = open_demo(b, context=c, path="#/register")
    for x in (q, r):
        make(x)
        x.click(SUBMIT)
        x.locator(".work").wait_for()
    s.check(
        "V14 two tabs never overwrite each other’s profile",
        sorted(saved(r)) == ["p-1", "p-2", "tour"],
        saved(r),
    )
    q.close()
    r.close()
    p.reload()
    p.locator(".access-saved").first.wait_for()
    s.check(
        "V14 the newest example leads and the others are one press away",
        "Other saved examples (2)" in text(p),
    )
    p.click('summary:has-text("Other saved")')
    p.click('[data-act="access-fresh:tour"]')
    p.click('[data-act="access-restart:tour"]')
    p.locator(".work").wait_for()
    s.check(
        "V14 Start fresh returns that example to its starting sample",
        text(p, ".when") == "1 Jun 2027",
        text(p, ".when"),
    )
    to(p, "clear")
    t = text(p)
    s.check(
        "V14 clear lists what goes and what stays",
        t.count("Ada · Wuse Stockroom") == 3
        and "This cannot be undone." in t
        and "It leaves the authenticated local edition and its records untouched." in t,
        t,
    )
    order = p.locator("main button").all_inner_texts()
    s.check(
        "V14 Keep my demo comes first and has focus",
        focus(p) == "Keep my demo" and order == ["Keep my demo", "Clear saved examples"],
        order,
    )
    p.keyboard.press("Enter")
    p.locator(".work").wait_for()
    s.check("V14 keeping changes nothing", len(saved(p)) == 3)
    to(p, "clear")
    p.click('[data-act="access-clear"]')
    p.locator(".access").wait_for(state="detached")
    s.check(
        "V14 clearing goes home, says so and empties storage",
        "Demo cleared" in text(p, "#message")
        and p.evaluate(
            "Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter(k => /valo/.test(k)).length"
        )
        == 0,
        text(p, "#message"),
    )
    q = open_demo(b, context=c, path="#/login")
    s.check(
        "V14 nothing to resume after clearing",
        q.locator("text=Resume").count() == 0 and not q.is_checked("[name=remember]"),
    )
    to(q, "clear")
    s.check("V14 clear with nothing saved says so", "Nothing is saved." in text(q))
    s.check(
        "V14 return visits: no script errors and no requests",
        clean(p) and clean(q),
        (p.problems, q.problems),
    )
    c.close()


def roles(b):
    """A return visit offers and opens the role the visitor chose, not the first one."""
    p = open_demo(b)
    c = p.context
    p.locator('[data-act="lenderexample"]').click()
    p.locator(".work").wait_for()
    controls(p)
    p.check('#modal [data-input="keep"]')
    p.keyboard.press("Escape")
    sign_out(p)
    p.close()
    p = open_demo(b, path="#/login", context=c)
    t = text(p, ".access-saved")
    s.check(
        "V04 the saved lender example names the lender", "Cedar reviewer" in t and "Ada" not in t, t
    )
    p.click('[data-act="access-resume:lender"]')
    p.locator(".work").wait_for()
    s.check("V04 Resume opens the lender", "Cedar Finance" in text(p, ".who"), text(p, ".who"))
    sign_out(p)
    p.locator('[data-act="try"]:visible').first.click()
    p.locator(".work").wait_for()
    sign_out(p)
    to(p, "login")
    login(p, "cedar")
    sign_out(p)
    to(p, "login")
    t = text(p, ".access-saved")
    s.check("V04 a login as another role is what the return visit offers", "Cedar reviewer" in t, t)
    s.check("V04 return visits send nothing and raise no errors", clean(p))
    p.context.close()
    # Operations has two handlers. A remembered example comes back as the handler who left it.
    c = b.new_context(viewport={"width": 1440, "height": 1000})
    p = open_demo(b, context=c, path="#/login")
    login(p, "ops", remember=True)
    first = text(p, ".who")
    role(p, "ops2")
    p.reload()
    p.locator(".work").wait_for()
    same = text(p, ".who")
    sign_out(p)
    to(p, "login")
    p.click('[data-act^="access-resume"]')
    p.locator(".work").wait_for()
    back = text(p, ".who")
    role(p, "ops")
    sign_out(p)
    to(p, "login")
    p.click('[data-act^="access-resume"]')
    p.locator(".work").wait_for()
    s.check(
        "V14 a remembered example returns as the Operations handler who left it",
        "Operations · 01" in first
        and "Operations · 02" in same
        and "Operations · 02" in back
        and "Operations · 01" in text(p, ".who")
        and clean(p),
        [first, same, back, text(p, ".who"), p.problems],
    )
    c.close()


def blocked(b):
    c = b.new_context(viewport={"width": 390, "height": 844})
    c.add_init_script(
        "Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }"
    )
    p = open_demo(b, context=c, path="#/login")
    warn = "This browser blocked saving. Your latest changes are in this tab only. Closing or refreshing it loses them, and an older saved copy may open next time."
    pick(p, "sme")
    p.click('[data-act="access-fill"]')
    p.click("[name=remember]")
    s.check(
        "V14 blocked storage is explained and the box clears",
        warn in text(p, "#access-note") and not p.is_checked("[name=remember]"),
        text(p, "#access-note"),
    )
    p.click(SUBMIT)
    p.locator(".work").wait_for()
    s.check(
        "V14 the visitor can still continue",
        warn in text(p, "#workspace") and "Which offer" in h1(p),
    )
    s.check("V14 blocked storage: no script errors", clean(p), p.problems)
    c.close()
    c = b.new_context()
    p = open_demo(b, context=c, path="#/login")
    login(p, remember=True)
    p.evaluate("Storage.prototype.removeItem = () => { throw new DOMException('no') }; 0")
    to(p, "clear")
    p.click('[data-act="access-clear"]')
    s.check(
        "V14 a failed clear names what is left",
        "could not be removed from this tab and this browser" in alert(p) and "#/clear" in p.url,
        alert(p),
    )
    c.close()


def fits(b):
    p = open_demo(b, path="#/login")
    login(p, "sme", remember=True)
    sign_out(p)
    bad, small = [], []

    def look(name):
        for w in WIDTHS:
            p.set_viewport_size({"width": w, "height": 900})
            p.wait_for_timeout(30)
            if overflow(p) > 0:
                bad.append((name, w, overflow(p)))
            if p.evaluate(
                "[...document.querySelectorAll('.access .check')].some(e => e.querySelector('span').getBoundingClientRect().left < e.querySelector('input').getBoundingClientRect().right)"
            ):
                bad.append((name, w, "checkbox label dropped"))
            small.extend(
                p.evaluate(
                    """n => [...document.querySelectorAll('.access *')].filter(e => e.checkVisibility() && !e.closest('.sr,svg')).flatMap(e => {
              const r = e.getBoundingClientRect(), t = [...e.childNodes].some(c => c.nodeType === 3 && c.data.trim()), f = parseFloat(getComputedStyle(e).fontSize)
              return t && f < 13 || t && f < 14 && !e.closest('.eyebrow') || e.matches('a,button,select,summary,label.check,.access-pick') && r.height < 43.5 ? [n + ' ' + e.tagName + ' ' + e.textContent.trim().slice(0, 30) + ' ' + f + ' ' + r.height] : [] })""",
                    name + " " + str(w),
                )
            )
        shot(p, "access-" + name, True)

    to(p, "login")
    look("login")
    pick(p, "sme")
    p.click("summary")
    p.click('[data-act="access-old"]')
    look("expired")
    to(p, "code")
    look("code")
    to(p, "register")
    p.check("[value=lender]")
    look("register")
    p.click(SUBMIT)
    look("register-2")
    p.click(SUBMIT)
    p.click(SUBMIT)
    look("register-3")
    to(p, "clear")
    look("clear")
    s.check("V04 seven screens fit at 320, 390, 768 and 1440", not bad, bad)
    s.check("V04 targets are 44px and text is at least 14px", not small, small[:4])
    p.context.close()


@contextmanager
def server(port, *args):
    """A real local server on its own database, always stopped."""
    with tempfile.TemporaryDirectory() as d:
        proc = subprocess.Popen(
            [getenv("NODE_BIN") or "node", str(ROOT / "server.mjs"), *args],
            env={"PATH": getenv("PATH", ""), "PORT": str(port), "VALO_DB": d + "/valo.sqlite"},
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        url = f"http://127.0.0.1:{port}/"
        try:
            for _ in range(60):
                try:
                    urlopen(url, timeout=1).close()
                    break
                except OSError:
                    time.sleep(0.1)
            yield url
        finally:
            proc.terminate()
            proc.wait(10)


def local(b):
    def visit(url):
        p = b.new_context(viewport={"width": 1440, "height": 1000}).new_page()
        p.set_default_timeout(6000)
        p.problems = []
        p.on("pageerror", lambda e: p.problems.append(str(e)))
        p.on(
            "console",
            lambda m: (
                p.problems.append(m.text)
                if m.type == "error" and "status of 40" not in m.text
                else None
            ),
        )
        p.goto(url)
        p.locator("#f-account").wait_for()
        return p

    def sign(p, account, word):
        p.fill("#f-account", account)
        p.fill("#f-pass", word)
        p.locator('[data-form="login"] button').click()

    with server(8921) as url:
        source = urlopen(url + "app.js").read().decode()
        s.check(
            "V04 local edition carries no sample code, persona list or demo sign-up",
            not any(
                x in source
                for x in (
                    "471928",
                    "Use sample code",
                    "Cedar reviewer ·",
                    "Create a demo profile",
                    "access-fill",
                )
            ),
        )
        p = visit(url)
        t = text(p)
        s.check(
            "V04 local label comes before the fields",
            "Local edition · Simulation only · No money moves" in t
            and p.evaluate(
                "document.querySelector('main .pill').getBoundingClientRect().bottom < document.querySelector('#f-account').getBoundingClientRect().top"
            )
            and "Demo credentials are in the project README. Use invented data only." in t,
        )
        s.check(
            "V04 local sign-in prefills nothing and shows the picture",
            p.input_value("#f-account") == "" == p.input_value("#f-pass")
            and p.evaluate("document.querySelector('.access-art img').naturalWidth") > 0
            and p.locator("#f-invite").count() == 0,
        )
        shot(p, "access-local", True)
        p.click('[data-form="login"] button')
        s.check(
            "V04 local empty form names the first gap",
            focus(p) == "account" and "Fill in this field." in alert(p),
        )
        sign(p, "sme", "wrong-password")
        p.locator(".error:visible").wait_for()
        s.check(
            "V04 a wrong password is refused",
            "Check your account and password." in alert(p) and p.locator(".work").count() == 0,
            alert(p),
        )
        for account, word, seen in (
            ("sme", "merchant-27", "Account sme"),
            ("cedar", "cedar-27", "Cedar Finance"),
            ("grove", "grove-27", "Grove Credit"),
            ("fund", "treasury-27", "Treasury"),
            ("ops", "desk-27", "Operations"),
        ):
            sign(p, account, word)
            p.locator(".work").wait_for()
            who = text(p, ".who")
            sign_out(p)
            p.locator("#f-account").wait_for()
            s.check(
                f"V04 local {account} signs in and out",
                seen in who and p.input_value("#f-account") == "" and "Ada" not in text(p, "#root"),
                who,
            )
        p.goto("about:blank")
        p.goto(url + "#/app/order")
        p.locator("#f-account").wait_for()
        sign(p, "sme", "merchant-27")
        p.locator(".work").wait_for()
        sign_out(p)
        s.check("V04 local: a workspace link asks for sign-in, then opens", True)
        p.locator("#f-account").wait_for()
        wide = []
        for w in WIDTHS:
            p.set_viewport_size({"width": w, "height": 900})
            wide.append(overflow(p))
        s.check("V04 local sign-in fits at every width", max(wide) <= 0, wide)
        s.check("V04 local: no script errors", not p.problems, p.problems)
        p.context.close()
    with server(8922, "--register") as url:
        p = visit(url)
        s.check(
            "V04 a fresh database offers account creation and greets no one",
            p.locator("#f-invite").count() == 1
            and p.input_value("#f-account") == "" == p.input_value("#f-new-account")
            and "Ada" not in text(p, "#root"),
        )

        def enrol(a, w, i):
            p.fill("#f-new-account", a)
            p.fill("#f-new-pass", w)
            p.fill("#f-invite", i)
            p.locator('[data-form="enrol"] button').click()
            p.wait_for_timeout(150)

        shot(p, "access-enrol", True)
        enrol("Ada", "throwaway-pass", "GUDU-2027")
        s.check(
            "V04 a bad account ID is explained in place",
            focus(p) == "new-account" and "lower-case" in alert(p),
            alert(p),
        )
        enrol("shop-one", "short", "GUDU-2027")
        s.check(
            "V04 a short password is explained in place",
            focus(p) == "new-pass" and "at least 10" in alert(p),
            alert(p),
        )
        enrol("shop-one", "throwaway-pass", "WRONG-0000")
        s.check(
            "V04 a wrong invitation is refused", "No open pilot invitation." in alert(p), alert(p)
        )
        enrol("shop-one", "throwaway-pass", "GUDU-2027")
        p.locator(".work").wait_for()
        s.check(
            "V04 the invitation opens a new owner workspace",
            "Owner" in text(p, ".who") and "Set up a sample shop" in h1(p),
            h1(p),
        )
        sign_out(p)
        p.locator("#f-account").wait_for()
        s.check(
            "V04 after sign-out the new account is not shown",
            p.locator("#f-invite").count() == 0
            and p.input_value("#f-account") == ""
            and "shop-one" not in p.content(),
        )
        sign(p, "shop-one", "throwaway-pass")
        p.locator(".work").wait_for()
        s.check("V04 the new account signs in again", True)
        s.check("V04 enrolment: no script errors", not p.problems, p.problems)
        p.context.close()


with chromium() as b:
    for part in (entry, keyboard, profiles, returning, roles, blocked, fits, local):
        try:
            part(b)
        except Exception as e:
            s.check(f"{part.__name__} ran to the end", False, e)
s.done()
