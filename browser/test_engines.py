"""The core journey in one browser engine, named by VALO_ENGINE: chromium (the default), firefox or webkit.
The other suites run in Chromium only. This one uses nothing that is special to it, so it can show whether
the demo starts and works in the engines behind Firefox and Safari."""

from os import getenv

from common import Suite, engine, h1, open_demo, role

NAME = getenv("VALO_ENGINE") or "chromium"
s = Suite("engines " + NAME)


def press(page, act):
    page.locator(f'[data-act="{act}"]:visible').first.click()
    page.wait_for_timeout(80)


def submit(page, name):
    page.locator(f'form[data-form="{name}"] [type=submit]').click()
    page.wait_for_timeout(150)


def drawn(page, selector):
    """True when the picture has loaded and can be decoded."""
    return page.evaluate(
        "async q=>{const i=document.querySelector(q);if(!i)return false;try{await i.decode()}catch{return false}return i.naturalWidth>0}",
        selector,
    )


with engine(NAME) as b:
    p = open_demo(b, 1280, 900)
    s.check("The first page opens with its heading", "stock order" in h1(p), h1(p))
    s.check("The first picture can be shown", drawn(p, "#root img"))
    before = p.locator('[data-out="profit"]').inner_text()
    p.fill("#f-sales", "9,000,000")
    p.wait_for_timeout(100)
    after = p.locator('[data-out="profit"]').inner_text()
    s.check("The calculator answers a new sales figure", before != after and "₦" in after, after)

    p.locator('[data-act="try"]:visible').first.click()
    p.locator(".work").wait_for()
    s.check("The example opens for the owner", h1(p) == "Which offer suits this order?", h1(p))
    p.locator('.side a[href="#/app/loan"]:visible, nav a[href="#/app/loan"]:visible').first.click()
    p.wait_for_timeout(150)
    s.check("The menu opens the offers", h1(p) == "Compare both quotes", h1(p))
    press(p, "ownReview:cedar")
    s.check("A window opens over the page", p.evaluate("document.querySelector('#modal').open"))
    p.keyboard.press("Escape")
    p.wait_for_timeout(120)
    s.check(
        "Escape closes it and returns focus to its button",
        p.evaluate(
            "!document.querySelector('#modal').open&&document.activeElement.dataset.act==='ownReview:cedar'"
        ),
        p.evaluate("document.activeElement.outerHTML.slice(0,90)"),
    )
    press(p, "ownReview:cedar")
    p.check("#modal [name=confirm]")
    submit(p, "ownAccept:cedar:4")
    s.check("The owner can accept an offer", h1(p) == "You accepted Cedar’s offer", h1(p))

    role(p, "cedar")
    p.evaluate("location.hash='#/app/releases'")
    p.locator("[name=reason]").wait_for()
    p.locator("[name=reason]").fill("Terms and receipts checked")
    p.get_by_role("button", name="Release once").click()
    p.locator('#modal [data-act="lendpay"]').click()
    p.wait_for_function('!document.querySelector("#modal").open')
    p.wait_for_timeout(120)
    s.check("The lender can release once", h1(p) == "Released once", h1(p))
    p.reload()
    p.locator(".work").wait_for()
    s.check("The example survives a reload", h1(p) == "Released once", h1(p))

    for who, page in (
        ("ops", "queue"),
        ("fund", "capital"),
        ("grove", "queue"),
        ("sme", "payments"),
    ):
        role(p, who)
        p.evaluate("x=>{location.hash='#/app/'+x}", page)
        p.wait_for_timeout(150)
        s.check(
            f"The {who} workspace opens", len(h1(p)) > 3 and p.locator("#workspace").count() == 1
        )

    p.evaluate("location.hash='#/library/lab'")
    p.locator(".reading h1").wait_for()
    s.check("An evidence page opens", len(h1(p)) > 3, h1(p))

    p.evaluate("location.hash='#/tour'")
    p.locator(".tour").wait_for()
    s.check("The order tour shows its still picture", drawn(p, ".tour-view img"))
    p.locator('.tour [data-act="tour:next"]').click()
    p.wait_for_timeout(200)
    s.check(
        "Next opens the second stop",
        p.locator(".tour-stops .on > button span").inner_text() == "02",
    )
    # A machine without a graphics card may refuse 3D. The tour must then say so and keep its still picture.
    load = p.locator('.tour [data-act="tour:load"]')
    if load.count():
        load.click()
        p.wait_for_function(
            "document.querySelector('.tour').dataset.mode==='live'||!document.querySelector('.tour [data-act=\"tour:load\"]')",
            timeout=40000,
        )
        p.wait_for_timeout(300)
    mode = p.locator(".tour").get_attribute("data-mode")
    words = p.locator(".tour-load").inner_text() if p.locator(".tour-load").count() else ""
    print(f"     3D in {NAME}: {mode} {' '.join(words.split())[:120]}", flush=True)
    s.check(
        "The 3D scene loads, or the tour says why not", mode == "live" or len(words) > 20, words
    )
    s.check(
        "No script error and no request beyond this folder",
        not p.problems and not p.sent,
        p.problems + p.sent,
    )
    p.context.close()

    # A phone-sized window: the menu opens and a page fits its width.
    p = open_demo(b, 390, 844)
    p.locator('[data-act="try"]:visible').first.click()
    p.locator(".work").wait_for()
    wide = p.evaluate("document.documentElement.scrollWidth-innerWidth")
    s.check("The owner's page fits a phone", wide <= 0 and not p.problems, [wide, p.problems])
    p.context.close()
s.done()
