"""The authenticated local edition: six accounts share one case on the server, from an empty shop to a recovery."""

import re
import subprocess
from tempfile import TemporaryDirectory

from common import ROOT, Suite, chromium, controls, getenv, go, h1, shot

s = Suite("local")
PORT = int(getenv("LOCAL_TEST_PORT") or 18768)
URL = f"http://127.0.0.1:{PORT}/"
ACCOUNTS = {
    "sme": "merchant-27",
    "cedar": "cedar-27",
    "grove": "grove-27",
    "fund": "treasury-27",
    "ops": "desk-27",
    "ops2": "desk2-27",
}


def body(p):
    return " ".join(p.locator("#root").inner_text().split())


def main(p):
    return " ".join(p.locator("main").inner_text().split())


def fresh(p, page):
    """Another account changed the case, so read it from the server again."""
    p.goto(URL + "#/app/" + page)
    p.reload()
    p.locator(".work").wait_for()
    p.wait_for_timeout(60)


def send(p, name, note=None):
    """Submits a form by its name and waits for the confirmation."""
    f = p.locator(f'form[data-form^="{name}"]:visible').first
    for box in f.locator("input[type=checkbox]:not(:checked)").all():
        box.check()
    f.locator("button[type=submit]").click()
    if note:
        said(p, note)


def said(p, note):
    # A locator, because this edition's policy forbids evaluating a string,
    # and a scripted wait does that whenever it has to wait.
    p.locator("#message", has_text=re.compile(re.escape(note))).wait_for(state="attached")


def press(p, act):
    p.locator(f'[data-act="{act}"]:visible').first.click()


def load(ops, stage):
    controls(ops)
    press(ops, "sample:" + stage)
    send(ops, "sample:" + stage, "Loaded")
    ops.locator("#modal[open]").wait_for(state="detached")


def sign_in(b, account):
    p = b.new_context(viewport={"width": 1440, "height": 1000}).new_page()
    p.set_default_timeout(6000)
    p.problems, p.sent = [], []
    p.on("pageerror", lambda e: p.problems.append(str(e)))
    p.on(
        "request",
        lambda r: p.sent.append(r.url) if not r.url.startswith((URL, "data:", "blob:")) else None,
    )
    p.goto(URL)
    p.fill("#f-account", account)
    p.fill("#f-pass", ACCOUNTS[account])
    send(p, "login")
    p.locator(".work").wait_for()
    return p


def recovery(b):
    """A broken initial state response must leave a usable recovery path."""
    with b.new_context(viewport={"width": 320, "height": 720}) as context:
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        for interrupted in (True, False):

            def intercept(route, offline=interrupted):
                if offline:
                    route.abort()
                else:
                    route.fulfill(status=503, content_type="text/html", body="internal detail")

            page.route("**/api/state", intercept, times=1)
            page.goto(URL)
            retry = page.get_by_role("button", name="Try again")
            retry.wait_for()
            s.check(
                "Unavailable local state leaves a readable, private retry screen",
                "Cannot open the local workspace" in h1(page)
                and "internal detail" not in body(page)
                and page.evaluate("document.documentElement.scrollWidth <= innerWidth"),
            )
            retry.click()
            page.locator("#f-account").wait_for()
            s.check("Retry returns to local sign-in without an error", not errors, errors)


def journey(b):
    sme, cedar, grove, fund, ops, ops2 = (sign_in(b, a) for a in ACCOUNTS)
    everyone = (sme, cedar, grove, fund, ops, ops2)
    s.check(
        "V04 six authenticated workspaces open",
        all(p.locator(".work").count() == 1 for p in everyone),
    )
    controls(ops2)
    s.check(
        "V12 Operations has two accounts, and each is one named handler",
        "Operations · 01" in ops.locator(".who").inner_text()
        and "Operations · 02" in ops2.locator(".who").inner_text()
        and "signed in as Operations · 02 with the account ID ops2"
        in " ".join(ops2.locator("#modal").inner_text().split()),
        [ops.locator(".who").inner_text(), ops2.locator("#modal").inner_text()[:200]],
    )
    ops2.keyboard.press("Escape")
    s.check(
        "V04 no account can switch persona",
        not any(p.locator('[data-act^="persona"]').count() for p in everyone),
    )
    s.check(
        "V04 the bar and the controls name the signed-in account",
        "Account sme" in sme.locator(".who").inner_text()
        and "Ada" not in sme.locator(".who").inner_text(),
    )
    controls(cedar)
    s.check(
        "V04 each account can see its own ID",
        "account ID cedar" in cedar.locator("#modal").inner_text(),
    )
    cedar.keyboard.press("Escape")
    load(ops, "draft")
    grove.evaluate("dispatchEvent(new Event('focus'))")
    grove.locator(".notes", has_text="Operations loaded a new sample").wait_for()
    s.check("V14 other accounts are told when a sample replaces the case", True)
    go(grove, "offers")
    s.check("V14 the message ends with the next page", "loaded a new sample" not in main(grove))
    fresh(sme, "order")
    s.check("V05 an empty case asks for an order", "Start your stock order" in h1(sme), h1(sme))
    fresh(sme, "profile")
    f = sme.locator('form[data-form="ownShop"]')
    for name, value in (("name", "Ada & Sons"), ("market", "Sample Market"), ("reg", "RC-12")):
        f.locator(f"[name={name}]").fill(value)
    f.locator("[type=submit]").click()
    s.check(
        "V01 a real-looking shop code is refused", "DEMO-2048" in sme.locator("#e-reg").inner_text()
    )
    f.locator("[name=reg]").fill("DEMO-1234")
    f.locator("[type=submit]").click()
    said(sme, "Sample shop saved")
    sme.locator(".who", has_text="Ada & Sons").wait_for()
    s.check("V05 an invented shop is shown as typed", "&amp;" not in body(sme))
    go(sme, "profile")
    press(sme, "ownShop:0")
    sme.locator(".who", has_text="Wuse Stockroom").wait_for()
    sme.wait_for_timeout(150)
    go(sme, "cash")
    press(sme, "ownEdit")
    sme.locator("#f-file").set_input_files(
        {"name": "big.csv", "mimeType": "text/csv", "buffer": b"x" * 5000}
    )
    sme.locator("#own-file", has_text="up to 4 KB").wait_for()
    s.check("V06 a file above 4 KB is refused", True)
    sme.locator("#f-file").set_input_files(str(ROOT / "sample.csv"))
    sme.locator("#own-file", has_text="File opened").wait_for()
    send(sme, "ownStatement", "Statement saved")
    s.check(
        "V06 a synthetic CSV gives the worked figures",
        "₦5,150,000" in main(sme) and "₦956,666.66" in main(sme),
        main(sme)[:300],
    )
    press(sme, "ownEdit")
    good = sme.input_value("#f-csv")
    lines = good.split("\n")
    lines.insert(3, lines[2])
    lines[5] = lines[5].replace("5700000", "5.7m")
    sme.fill("#f-csv", "\n".join(lines))
    send(sme, "ownStatement")
    t = sme.locator("#own-rows").inner_text()
    s.check(
        "V06 a typed statement names the repeated month and the wrong amount, and saves nothing",
        "Row 4 · Sep: This month is also on row 3." in t
        and "Row 6 · Nov" in t
        and "5700000" in t
        and sme.locator("#modal[open]").count() == 1,
        t,
    )
    sme.keyboard.press("Escape")
    go(sme, "apply")
    sme.fill("#f-amount", "2,00,000")
    send(sme, "ownApply")
    s.check(
        "a misplaced comma cannot silently change the requested principal",
        "Enter an amount in naira" in sme.locator("#e-amount").inner_text()
        and sme.evaluate("document.activeElement.name") == "amount",
    )
    sme.fill("#f-amount", "3,000,000")
    send(sme, "ownApply")
    s.check(
        "an order above the limit is refused beside the field",
        "₦2,633,027" in sme.locator(".wrong").inner_text()
        and sme.evaluate("document.activeElement.name") == "amount",
    )
    sme.fill("#f-amount", "2,000,000")
    send(sme, "ownApply", "Order shared")
    s.check("the owner waits for Operations", "Your order is being checked" in h1(sme), h1(sme))
    fresh(cedar, "queue")
    s.check(
        "lenders see nothing before the shop is checked", "No application to review" in main(cedar)
    )
    fresh(ops, "verification")
    send(ops, "ops-verify")
    ops.locator('form[data-form="ops-verify"]').wait_for(state="detached")
    for p, bank, rate in ((cedar, "Cedar", "9"), (grove, "Grove", "10.5")):
        fresh(p, "offers")
        f = p.locator('form[data-form="lendoffer"]')
        f.locator("[name=rate]").fill(rate)
        f.locator("[name=reason]").fill("Checked the sample records")
        send(p, "lendoffer", "Offer sent")
        rival = "Grove" if bank == "Cedar" else "Cedar"
        s.check(f"V07 {bank} never sees {rival}", rival not in body(p), body(p)[:200])
    fresh(sme, "loan")
    t = main(sme)
    s.check(
        "V02 both quotes show total and annual cost",
        all(x in t for x in ("₦2,180,000", "₦2,210,000", "69.57%", "84.51%")),
        t[:400],
    )
    shot(sme, "local-offers", True)

    def accept():
        press(sme, "ownReview:cedar")
        send(sme, "ownAccept:cedar", "accepted")

    accept()
    grove.evaluate("dispatchEvent(new Event('focus'))")
    grove.wait_for_timeout(400)
    s.check(
        "V07 the losing lender’s open page closes without a reload",
        "Wuse" not in grove.content() and "₦2,210,000" not in body(grove),
        main(grove)[:300],
    )
    fresh(grove, "offers")
    s.check("V07 acceptance closes the rival’s access", "No application to review" in main(grove))

    def d(p):
        return p.locator(".when").inner_text()

    s.check(
        "V01 every account shows the same case date",
        len({d(p) for p in (sme, cedar, grove, ops)}) == 1,
        [d(p) for p in (sme, cedar, grove, ops)],
    )
    press(sme, "ownSure:cancel")
    send(sme, "ownSure:cancel", "cancelled")
    fresh(grove, "offers")
    s.check(
        "cancelling before release reopens both quotes",
        "No application to review" not in main(grove) and "₦2,210,000" in main(sme),
    )
    accept()
    fresh(cedar, "releases")
    send(cedar, "lendrelease")
    press(cedar, "lendpay")
    said(cedar, "Released once")
    s.check(
        "V07 the chosen lender releases once",
        cedar.locator('form[data-form="lendrelease"]').count() == 0,
    )
    fresh(sme, "support")
    sme.select_option("#f-kind", "other")
    sme.fill("#f-text", "When is the first payment due?")
    send(sme, "ownTicket", "query is open")
    fresh(ops, "complaints")
    press(ops, "ops-do:0:ack:")
    said(ops, "Done: Acknowledge")
    s.check(
        "V12 the server records who acknowledged the query",
        "Acknowledged" in main(ops),
        main(ops)[:300],
    )
    fresh(fund, "capital")
    seen = fund.content()
    s.check(
        "V12 treasury receives no query text",
        not any(x in seen for x in ("first payment due", "Wuse", "DEMO-")),
    )
    for i, amount in enumerate(("726,666.67", "726,666.67", "726,666.66")):
        fresh(ops, "queue")
        controls(ops)
        press(ops, "advance:30")
        said(ops, "Date moved")
        fresh(sme, "payments")
        s.check(
            f"V11 payment {i + 1} is filled with the exact amount",
            sme.input_value("#f-amount") == amount,
            sme.input_value("#f-amount"),
        )
        sme.fill("#f-ref", f"REC-00{i + 1}")
        if not i:
            sme.context.set_offline(True)
            send(sme, "ownPay")
            sme.locator(".error:visible").wait_for()
            s.check(
                "a lost connection says what happened",
                "No connection to the local server" in body(sme),
                body(sme)[-300:],
            )
            sme.context.set_offline(False)
            s.check(
                "the entry is still there after a lost connection",
                sme.input_value("#f-ref") == "REC-001",
            )
        send(sme, "ownPay", "recorded")
        s.check(
            f"V11 payment {i + 1} leaves one receipt each",
            sme.locator("main .typed", has_text=f"REC-00{i + 1}").count() == 1,
            main(sme).count(f"REC-00{i + 1}"),
        )
        if not i:
            fresh(fund, "capital")
            s.check(
                "V08 treasury sees the principal that is out",
                "₦1,333,333.33" in main(fund),
                main(fund)[:300],
            )
            sme.fill("#f-ref", " rec-001")
            send(sme, "ownPay")
            sme.locator(".wrong").wait_for()
            s.check(
                "V11 the same reference in another spelling is refused",
                "already recorded" in sme.locator(".wrong").inner_text(),
                sme.locator(".wrong").inner_text(),
            )
    s.check("V11 three payments settle the loan", "paid in full" in main(sme), main(sme)[:200])
    fresh(ops, "reconciliation")
    t = main(ops)
    s.check("S05 the journal balances at ₦4,210,000 each side", t.count("₦4,210,000") >= 2, t[:500])
    shot(ops, "local-journal", True)
    fresh(ops, "lab")
    s.check(
        "V09 all 18 saved checks load from the server",
        "18" in main(ops) and "Cedar" in main(ops),
        main(ops)[:300],
    )
    load(ops, "late")
    fresh(cedar, "collections")
    f = cedar.locator('form[data-form="lenddefault"]')
    f.locator("[name=cause]").fill("Two payments missed")
    send(cedar, "lenddefault", "Default recorded")
    fresh(ops, "reconciliation")
    press(ops, "ops-loss")
    send(ops, "ops-writeoff")
    ops.locator('[data-act="ops-loss"]').wait_for(state="detached")
    fresh(fund, "losses")
    s.check(
        "V08 write-off leaves no book value and an open claim",
        "₦1,453,333.33" in main(fund) and "₦0" in main(fund),
        main(fund)[:400],
    )
    fresh(ops, "reconciliation")
    f = ops.locator('form[data-form="ops-post"]')
    f.locator("[name=ref]").fill("REC-050")
    f.locator("[name=amount]").fill("560,000")
    send(ops, "ops-post")
    ops.locator("main", has_text="REC-050").wait_for()
    fresh(fund, "losses")
    s.check("V08 a recovery reduces the claim", "₦893,333.33" in main(fund), main(fund)[:400])
    fresh(ops, "access")
    press(ops, "ops-access:fund")
    press(ops, "ops-set:fund")
    ops.locator("#modal[open]").wait_for(state="detached")
    fresh(fund, "capital")
    s.check("Operations can pause treasury", "Workspace paused" in body(fund), body(fund)[:200])
    press(ops, "ops-access:fund")
    press(ops, "ops-set:fund")
    ops.locator("#modal[open]").wait_for(state="detached")
    fresh(fund, "capital")
    s.check("Operations can restore treasury", "Workspace paused" not in body(fund))
    # Another tab in the same browser signs in as someone else.
    load(ops, "late")
    fresh(sme, "payments")
    sme.fill("#f-ref", "REC-077")
    seen = sme.context.new_page()
    seen.goto(URL)
    seen.locator(".work").wait_for()
    press(seen, "signout")
    seen.locator("#f-account").wait_for()
    seen.fill("#f-account", "grove")
    seen.fill("#f-pass", ACCOUNTS["grove"])
    send(seen, "login")
    seen.locator(".work").wait_for()
    sme.locator('form[data-form="ownPay"] [type=submit]').click()
    sme.wait_for_timeout(400)
    s.check(
        "V04 an entry from the old account is refused and the page says so",
        "was not recorded" in sme.locator(".notes").inner_text()
        and "Grove Credit" in sme.locator(".who").inner_text()
        and "₦1,453,333.33" not in main(sme),
        sme.locator(".notes").inner_text(),
    )
    fresh(ops, "reconciliation")
    s.check("V11 nothing was posted for it", "REC-077" not in main(ops))
    press(seen, "signout")
    seen.locator("#f-account").wait_for()
    seen.close()
    sme.reload()
    sme.locator("#f-account").wait_for()
    sme.fill("#f-account", "sme")
    sme.fill("#f-pass", ACCOUNTS["sme"])
    send(sme, "login")
    sme.locator(".work").wait_for()
    # A session can end while a page is open.
    load(ops, "offers")
    fresh(sme, "loan")
    sme.context.clear_cookies()
    press(sme, "ownReview:cedar")
    send(sme, "ownAccept:cedar")
    sme.locator("#f-account").wait_for()
    sme.wait_for_timeout(200)
    s.check(
        "an ended session returns to sign-in and hides the case",
        "Ada" not in body(sme)
        and "₦2,180,000" not in body(sme)
        and "session has ended" in body(sme) + sme.locator("#message").inner_text(),
        body(sme)[-300:],
    )

    # The same account returns to its page with its words. Another account never sees them.
    def sign(p, who):
        p.fill("#f-account", who)
        p.fill("#f-pass", ACCOUNTS[who])
        send(p, "login")
        p.locator(".work").wait_for()
        p.wait_for_timeout(200)

    sign(sme, "sme")
    fresh(sme, "support")
    for n, who in enumerate(("sme", "grove")):
        sme.select_option("#f-kind", "other")
        sme.fill("#f-text", "When is the first payment due?")
        sme.context.clear_cookies()
        if n:
            sme.evaluate("dispatchEvent(new Event('focus'))")
        else:
            send(sme, "ownTicket")
        sme.locator("#f-account").wait_for()
        t = body(sme)
        sign(sme, who)
        if not n:
            s.check(
                "S11 after an ended session the same account finds its page and its words",
                "with the words you typed" in t
                and sme.locator("#f-text").input_value() == "When is the first payment due?"
                and sme.input_value("#f-kind") == "other",
                (t[-300:], h1(sme)),
            )
        else:
            s.check(
                "S11 another account finds neither",
                "first payment due" not in sme.content()
                and "Grove Credit" in sme.locator(".who").inner_text()
                and sme.locator("#f-text").count() == 0,
                h1(sme),
            )
    # Back to the sign-in page, over a session that is still open.
    p = sme.context.new_page()
    p.set_default_timeout(6000)
    p.problems = []
    p.goto(URL)
    p.locator(".work").wait_for()
    press(p, "signout")
    sign(p, "sme")
    go(p, "loan")
    press(p, "ownReview:cedar")
    p.locator("#modal[open]").wait_for()
    p.keyboard.press("Escape")
    p.evaluate("location.hash = '#/'")
    p.locator("#f-account").wait_for()
    p.fill("#f-account", "sme")
    p.fill("#f-pass", "wrong-word")
    send(p, "login")
    p.locator(".error:visible,.wrong").first.wait_for()
    t = body(p)
    s.check(
        "V04 a wrong password is called wrong, also over an open session",
        "Check your account and password" in t and "session has ended" not in t,
        t[-300:],
    )
    sign(p, "sme")
    s.check(
        "V04 the right password then opens the workspace",
        p.locator(".work").count() == 1 and "Sign in" not in h1(p),
        h1(p),
    )
    # An older page finds out about the ended session only when it reloads.
    go(p, "loan")
    p.fill("#f-sales", "2,111,000")
    press(ops, "close") if ops.locator("#modal[open]").count() else None
    fresh(ops, "access")
    for _ in range(2):
        press(ops, "ops-access:grove")
        press(ops, "ops-set:grove")
        ops.locator("#modal[open]").wait_for(state="detached")
        ops.wait_for_timeout(100)
    p.evaluate("dispatchEvent(new Event('focus'))")
    p.wait_for_timeout(300)
    older = p.locator('[data-act="reload"]:visible').count()
    p.context.clear_cookies()
    press(p, "reload") if older else p.evaluate("dispatchEvent(new Event('focus'))")
    p.locator("#f-account").wait_for()
    t = body(p)
    sign(p, "sme")
    s.check(
        "S11 Reload after an ended session says so, and returns to the same page and words",
        "session has ended" in t
        and "saved on this device" not in t
        and p.locator("#f-sales").count() == 1
        and p.input_value("#f-sales") == "2,111,000",
        (older, t[-250:], h1(p)),
    )
    press(p, "ownReview:cedar")
    p.locator("#modal[open]").wait_for()
    p.keyboard.press("Escape")
    press(p, "signout")
    sign(p, "grove")
    s.check(
        "V07 the page source keeps no dialog of the previous account",
        "2,180,000" not in p.locator("#modal").inner_html() and not p.problems,
        p.locator("#modal").inner_html()[:200],
    )
    p.close()
    fresh(sme, "order")

    # Figures an owner entered come back with the rest of the page. A sample loaded meanwhile replaces them, and the page says so.
    def tell(p, **data):
        return p.evaluate(
            "async data => { const s = await (await fetch('/api/state')).json(); const r = await fetch('/api/action', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Valo': 'local'}, body: JSON.stringify({data, id: crypto.randomUUID(), version: s.version, role: s.actor, account: s.account})}); return r.status }",
            data,
        )

    def lose(p):
        p.context.clear_cookies()
        p.evaluate("dispatchEvent(new Event('focus'))")
        p.locator("#f-account").wait_for()

    press(sme, "signout")
    sign(sme, "sme")
    fresh(ops, "queue")
    load(ops, "review")
    fresh(sme, "loan")
    codes = [
        tell(sme, action="estimate", sales=250000000, costs=9000000, saleDay=40),
        tell(cedar, action="decline", reason="Costs need checking"),
        tell(grove, action="decline", reason="Costs need checking"),
    ]
    fresh(sme, "loan")
    press(sme, "ownSure:apply")
    send(sme, "ownSure:apply")
    sme.locator("#f-purpose").wait_for()
    sme.fill("#f-purpose", "Rice and oil for December orders")
    lose(sme)
    sign(sme, "sme")
    s.check(
        "S11 after an ended session a changed order keeps the owner’s own figures",
        sme.input_value("#f-sales").replace(",", "") == "2500000"
        and sme.input_value("#f-saleDay") == "40"
        and sme.input_value("#f-purpose").startswith("Rice"),
        (codes, sme.input_value("#f-sales")),
    )
    fresh(sme, "support")
    sme.select_option("#f-kind", "other")
    sme.fill("#f-text", "Words from the earlier case")
    lose(sme)
    fresh(cedar, "triage")
    cedar.locator('[data-act^="memo-decide"]').first.click()
    cedar.locator("#modal [name=choice]").first.check()
    cedar.select_option("#modal [name=reason]", index=1)
    cedar.wait_for_timeout(520)
    cedar.locator("#modal [type=submit]").click()
    cedar.wait_for_timeout(150)
    held = main(cedar)
    fresh(ops, "queue")
    load(ops, "dispute")
    sign(sme, "sme")
    t = body(sme)
    s.check(
        "S11 signing in again after a new sample says that the earlier case is gone",
        "Operations loaded a new sample" in t and "Words from the earlier case" not in t,
        t[:400],
    )
    cedar.evaluate("dispatchEvent(new Event('focus'))")
    cedar.locator(".notes", has_text="loaded a new sample").wait_for()

    def left(x):
        return re.findall(r"(\d+) of (\d+)[^.]{0,20}left|(\d+)[^.]{0,12}left", x)

    s.check(
        "V13 a new sample leaves memo decisions alone",
        bool(left(held)) and left(held) == left(main(cedar)),
        (left(held), left(main(cedar))),
    )
    fresh(ops, "complaints")
    for _ in range(4):  # Acknowledge, take the ticket, check the journal, request a receipt.
        ops.locator(".now button").first.click()
        ops.wait_for_timeout(250)
    step = " ".join(ops.locator(".now").inner_text().split())
    s.check(
        "V12 the account that holds a ticket cannot record its second review",
        ops.locator(".now button").count() == 0
        and "Waiting for Operations · 02" in step
        and "They sign in with the other Operations account." in step,
        step,
    )
    fresh(ops2, "complaints")
    names = ops2.locator(".now button").all_inner_texts()
    s.check(
        "V12 the second Operations account opens the same ticket and records the review",
        names == ["Record my second review"] and "Handler Operations · 01" in main(ops2),
        [names, main(ops2)[:400]],
    )
    ops2.locator(".now button").first.click()
    said(ops2, "Done: Record a second review")
    step = " ".join(ops2.locator(".now").inner_text().split())
    s.check(
        "V12 after the review the second account waits for the handler and cannot take the ticket",
        ops2.locator(".now button").count() == 0
        and "Waiting for Operations · 01" in step
        and "You recorded the second review, so you cannot take this ticket over." in main(ops2),
        step,
    )
    fresh(ops, "complaints")
    s.check(
        "V12 the handler sees who reviewed the ticket",
        "Second review by Operations · 02" in main(ops),
        main(ops)[:500],
    )
    ops.locator(".now button").first.click()
    ops.locator("#modal textarea").fill("My own words for REF-2407")
    ops.wait_for_timeout(520)
    ops.locator("#modal [type=submit]").first.click()
    ops.wait_for_timeout(150)
    ops.keyboard.press("Escape")
    lose(ops)
    sign(ops, "ops")
    ops.locator(".now button").first.click()
    ops.wait_for_timeout(100)
    s.check(
        "S11 a reply not yet sent is still there after an ended session",
        ops.locator("#modal textarea").input_value() == "My own words for REF-2407",
        ops.locator("#modal").inner_text()[:300],
    )
    ops.keyboard.press("Escape")
    load(ops, "offers")
    fresh(cedar, "queue")
    # A pause by Operations holds up every role, and each one says so.
    press(ops, "close") if ops.locator("#modal[open]").count() else None
    fresh(ops, "access")
    press(ops, "ops-access:sme")
    press(ops, "ops-set:sme")
    ops.locator("#modal[open]").wait_for(state="detached")
    fresh(cedar, "queue")
    s.check(
        "V05 a lender waiting for a paused owner waits for Operations",
        "Waiting for Operations" in main(cedar),
        main(cedar)[:300],
    )
    press(ops, "ops-access:sme")
    press(ops, "ops-set:sme")
    ops.locator("#modal[open]").wait_for(state="detached")
    controls(ops)
    press(ops, "sample:draft")
    s.check(
        "S11 the final reset prompt says what stays",
        "request receipts stay" in ops.locator("#modal").inner_text(),
        ops.locator("#modal").inner_text(),
    )
    press(ops, "close")
    grove.context.clear_cookies()
    press(grove, "signout")
    grove.locator("#f-account").wait_for()
    s.check("sign out works after the session has ended", "Sign in to Valo" in h1(grove))
    s.check(
        "no script errors in six workspaces",
        not any(p.problems for p in everyone),
        [p.problems for p in everyone],
    )
    s.check(
        "nothing leaves the local server",
        not any(p.sent for p in everyone),
        [p.sent for p in everyone],
    )


def sign(p, who):
    p.locator("#f-account").wait_for()
    p.fill("#f-account", who)
    p.fill("#f-pass", ACCOUNTS[who])
    send(p, "login")
    p.locator(".work").wait_for()
    p.wait_for_timeout(200)


def toast(p):
    return p.locator("#message").inner_text()


def out(p):
    """Signs out. On a phone the button is in the menu."""
    if not p.locator('[data-act="signout"]:visible').count():
        press(p, "menu")
    press(p, "signout")


def at(p):
    """Where the page stands: how far it is scrolled and what holds focus."""
    return p.evaluate(
        "[Math.round(scrollY), document.activeElement.tagName, document.activeElement.id,"
        " document.activeElement.textContent.trim().slice(0, 40)]"
    )


def wake(p):
    """What the page does every 15 seconds and when its tab comes back: it asks the server for the case."""
    p.evaluate("dispatchEvent(new Event('focus'))")
    p.wait_for_timeout(450)


def desk(b):
    """Two handlers and the buyer on one case: what a page does when another account acted first."""
    ops, ops2, sme = (sign_in(b, a) for a in ("ops", "ops2", "sme"))
    for p in (ops, ops2, sme):
        p.set_viewport_size({"width": 390, "height": 700})
    load(ops, "dispute")
    fresh(ops, "access")
    row = main(ops)
    s.check(
        "V12 loading a sample is recorded under the handler who loaded it",
        "Sample loaded: dispute Operations · 01" in row,
        row[-400:],
    )
    fresh(ops, "complaints")
    fresh(ops2, "complaints")
    fresh(sme, "support")
    for _ in range(4):  # Acknowledge, take the ticket, check the journal, request a receipt.
        ops.locator(".now button").first.click()
        ops.wait_for_timeout(250)

    # A press on a page that is behind. Nothing is typed, so the page shows the latest copy and says why.
    was = ops2.locator(".now button").all_inner_texts()
    ops2.locator(".now button").first.click()
    said(ops2, "so it was not recorded")
    ops2.wait_for_timeout(200)
    now = ops2.locator(".now button").all_inner_texts()
    s.check(
        "S11 a press that comes too late is not recorded, and the page shows the latest by itself",
        was == ["Acknowledge the ticket"]
        and now == ["Record my second review"]
        and toast(ops2)
        == "The case changed before your decision arrived, so it was not recorded. This page shows the latest."
        and ops2.locator("#behind").count() == 0
        and ops2.locator("main[data-stale]").count() == 0,
        [was, now, toast(ops2)],
    )

    # The waiting handler reads the history, far down the page. The other handler acts, and the page follows.
    ops.locator("details", has_text="Ticket history").locator("summary").first.click()
    ops.evaluate("scrollTo(0, document.documentElement.scrollHeight)")
    ops.wait_for_timeout(100)
    before = at(ops)
    ops2.locator(".now button").first.click()
    said(ops2, "Done: Record a second review")
    wake(ops)
    said(ops, "The case changed. This page shows the latest.")
    after = at(ops)
    s.check(
        "S11 a page that follows another account’s decision keeps its place, its open history and its focus",
        before[0] > 300
        and abs(after[0] - before[0]) < 40
        and after[1] == "SUMMARY"
        and ops.locator("details[open]", has_text="Ticket history").count() == 1
        and "Second review by Operations · 02" in main(ops)
        and ops.locator("#behind").count() == 0,
        [before, after],
    )
    name = ops.evaluate(
        "(() => { const x = [...document.querySelectorAll('.ops-steps .whole')].find(e => e.textContent"
        " === 'Operations · 02'); return x ? x.getClientRects().length : -1 })()"
    )
    s.check(
        "V12 a handler’s name is never broken across two lines on a phone",
        name == 1,
        name,
    )

    # The reply goes out. The buyer was typing a new query and is told at once what that means for it.
    ops.locator(".now button").first.click()
    ops.locator("#modal textarea").fill("We are checking REF-2407 with the lender.")
    ops.wait_for_timeout(520)
    ops.locator("#modal [type=submit]").first.click()
    ops.locator('#modal [data-act^="ops-send"]').wait_for()
    ops.wait_for_timeout(520)
    ops.locator('#modal [data-act^="ops-send"]').click()
    ops.locator("#modal[open]").wait_for(state="detached")
    sme.select_option("#f-kind", "other")
    sme.fill("#f-text", "May I pay the next part early?")
    sme.evaluate("document.querySelector('#f-text').scrollIntoView()")
    wake(sme)
    said(sme, "while you were typing")
    place = at(sme)
    note = " ".join(sme.locator("#behind").inner_text().split())
    s.check(
        "S11 a page that turns read-only while someone types brings its notice into view",
        place[0] == 0
        and place[2] == "behind"
        and "This case changed after you opened it." in note
        and "Reload the case" in note
        and "Reload example" not in note
        and sme.input_value("#f-text") == "May I pay the next part early?"
        and sme.locator("#f-text").is_disabled(),
        [place, note],
    )
    press(sme, "reload")
    said(sme, "Showing the latest case. Check what you typed before you send it.")
    s.check(
        "S11 reloading keeps the words and shows the reply",
        sme.input_value("#f-text") == "May I pay the next part early?"
        and sme.locator("#f-text").is_enabled()
        and "We are checking REF-2407 with the lender." in main(sme)
        and sme.locator("#behind").count() == 0,
        main(sme)[:300],
    )
    # Operations closes the query. The buyer's page is behind when the new query is sent.
    ops.locator(".now button").first.click()
    ops.wait_for_timeout(520)
    ops.locator("#modal [type=submit]").first.click()
    ops.locator('#modal [data-act^="ops-send"]').wait_for()
    ops.wait_for_timeout(520)
    ops.locator('#modal [data-act^="ops-send"]').click()
    ops.locator("#modal[open]").wait_for(state="detached")
    sme.evaluate("document.querySelector('#f-text').scrollIntoView()")
    sme.locator('form[data-form^="ownTicket"] button[type=submit]').click()
    said(sme, "The case changed, so this was not sent.")
    sme.wait_for_timeout(200)
    place = at(sme)
    tickets = sme.evaluate("fetch('/api/state').then(r => r.json()).then(s => s.tickets.length)")
    s.check(
        "S11 words sent to a case that had changed are not recorded, and stay on a read-only page",
        place[0] == 0
        and place[2] == "behind"
        and tickets == 1
        and sme.input_value("#f-text") == "May I pay the next part early?"
        and sme.locator("#f-text").is_disabled(),
        [place, tickets],
    )
    press(sme, "reload")
    said(sme, "Showing the latest case")
    sme.locator('form[data-form^="ownTicket"] button[type=submit]').click()
    said(sme, "Your query is open")
    tickets = sme.evaluate("fetch('/api/state').then(r => r.json()).then(s => s.tickets.length)")
    s.check("S11 after the reload the same words can be sent", tickets == 2, tickets)

    # Words the first handler typed and did not send. Another tab of this browser signs in as the second
    # handler, so this tab becomes theirs too. They must never be offered those words.
    fresh(ops, "complaints/8")
    for _ in range(2):  # Acknowledge, take the ticket.
        ops.locator(".now button").first.click()
        ops.wait_for_timeout(250)
    ops.locator(".now button").first.click()
    ops.locator("#modal textarea").fill("Words of the first handler")
    ops.wait_for_timeout(520)
    ops.locator("#modal [type=submit]").first.click()
    ops.wait_for_timeout(200)
    ops.keyboard.press("Escape")
    ops.locator(".now button").first.click()
    ops.wait_for_timeout(150)
    kept = ops.locator("#modal textarea").input_value()
    ops.keyboard.press("Escape")
    tab = ops.context.new_page()
    tab.set_default_timeout(6000)
    tab.goto(URL)
    tab.locator(".work").wait_for()
    out(tab)
    sign(tab, "ops2")
    tab.close()
    wake(ops)
    ops.locator(".notes", has_text="Another account signed in to this browser").wait_for()
    now = ops.locator(".who").inner_text()
    go(ops, "complaints/8")
    ops.locator('[data-act^="ops-take"]:visible').first.click()
    said(ops, "You now hold Ticket 008")
    ops.locator(".now button").first.click()
    ops.wait_for_timeout(150)
    theirs = ops.locator("#modal textarea").input_value()
    ops.keyboard.press("Escape")
    s.check(
        "V07 words one handler typed are never offered to the other account",
        kept == "Words of the first handler" and "Operations · 02" in now and theirs == "",
        [kept, now, theirs],
    )
    s.check(
        "no script errors while two handlers and the buyer overlap",
        not any(p.problems for p in (ops, ops2, sme)),
        [p.problems for p in (ops, ops2, sme)],
    )


with TemporaryDirectory() as d:
    proc = subprocess.Popen(
        [getenv("NODE_BIN") or "node", str(ROOT / "server.mjs")],
        env={"PATH": getenv("PATH", ""), "PORT": str(PORT), "VALO_DB": d + "/valo.sqlite"},
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    try:
        proc.stdout.readline()
        with chromium() as b:
            recovery(b)
            journey(b)
            desk(b)
    finally:
        proc.terminate()
        proc.wait(timeout=5)
s.done()
