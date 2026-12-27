"""V14: two tabs on one saved example. The older tab must never replace a newer decision."""

import contextlib
import json

from common import Suite, chromium, controls, enter, go, h1, open_demo, role, sample

s = Suite("tabs")
KEY = "valo-demo-3"


def case(page, area="localStorage"):
    return page.evaluate(
        "([a, k]) => { const d = JSON.parse(window[a].getItem(k)); return d && Object.values(d.slots)[0].full.case }",
        [area, KEY],
    )


def accept(page, lender):
    """Goes through the real review dialog. Returns False when the page no longer offers the choice."""
    go(page, "loan")
    button = page.locator(f'main [data-act="ownReview:{lender}"]:visible')
    if not button.count() or button.first.is_disabled():
        return False
    button.first.click()
    box = page.locator("#modal[open]")
    try:
        box.wait_for(timeout=1500)
    except Exception:
        return False
    for tick in box.locator("input[type=checkbox]").all():
        tick.check()
    box.locator("button[type=submit]").click()
    page.wait_for_timeout(150)
    return True


with chromium() as b:
    for run in range(1, 6):
        first = open_demo(b)
        context = first.context
        enter(first)
        controls(first)
        first.locator("#modal input[type=checkbox]").check()
        first.keyboard.press("Escape")
        second = open_demo(b, context=context)
        second.evaluate(
            "sessionStorage.setItem('valo-visit', JSON.stringify({role: 'sme', slot: 'tour'}))"
        )
        second.evaluate("history.replaceState(null, '', '#/app/loan')")
        # Odd runs: both tabs are listening. Even runs: the second tab misses the storage event, as a sleeping tab can.
        # The listener that swallows the event has to be there before the page's own, so it is added before the reload.
        if run % 2 == 0:
            second.add_init_script(
                "addEventListener('storage', e => e.stopImmediatePropagation(), true)"
            )
        second.reload()
        second.locator(".work").wait_for()
        go(second, "loan")
        ok = accept(first, "cedar")
        after = case(first)
        s.check(
            f"V14 run {run}: the first tab accepts Cedar",
            ok and after["chosen"] == "cedar",
            after.get("chosen"),
        )
        where = "[document.activeElement.id, Math.round(scrollY)]"
        told = second.evaluate(where) if run % 2 else None
        early = second.locator("#behind").count()
        tried = accept(second, "grove")
        second.wait_for_timeout(150)
        text = second.locator("body").inner_text()
        said = second.locator("#message").inner_text()
        # A tab that heard of the change turned read-only at once. One that missed it learns of it from this press.
        s.check(
            f"V14 run {run}: the older tab’s notice comes into view as soon as that tab learns of the change",
            (told or second.evaluate(where)) == ["behind", 0] and early == run % 2,
            [told, second.evaluate(where), early, tried],
        )
        s.check(
            f"V14 run {run}: a decision that came too late is called unsent where the visitor is looking",
            said == "This example changed in another tab, so this was not sent.",
            said,
        )
        s.check(
            f"V14 run {run}: Cedar stays accepted after the older tab tries Grove",
            case(first).get("chosen") == "cedar" and case(first)["status"] == "Accepted",
            (tried, case(first)),
        )
        s.check(
            f"V14 run {run}: the older tab says the example changed",
            "changed in another tab" in text,
            text[:200],
        )
        s.check(
            f"V14 run {run}: every other decision in the older tab is blocked",
            second.locator("main form button[type=submit]:enabled:visible").count() == 0,
        )
        second.keyboard.press("Escape")
        second.locator('[data-act="reload"]:visible').first.click()
        second.wait_for_timeout(150)
        s.check(
            f"V14 run {run}: reload shows the accepted order",
            "changed in another tab" not in second.locator("main").inner_text()
            and "Cedar" in second.locator("main").inner_text(),
        )
        s.check(
            f"V14 run {run}: no script errors",
            not first.problems and not second.problems,
            first.problems + second.problems,
        )
        context.close()

    # Paths an independent review found: opting in, opting out, clearing and entering from the landing page.
    def keep(page, on=True):
        controls(page)
        box = page.locator("#modal input[type=checkbox]")
        box.click()
        page.wait_for_timeout(120)
        said = page.locator("#modal").inner_text()
        ticked = box.is_checked()
        page.keyboard.press("Escape")
        return said, ticked

    def pair():
        first = open_demo(b)
        return first, open_demo(b, context=first.context)

    first, second = pair()
    enter(second)
    enter(first)
    keep(first)
    accept(first, "cedar")
    s.check(
        "V14 a tab opened earlier keeps its own example",
        "Nothing was replaced" not in second.locator("main").inner_text(),
    )
    said, ticked = keep(second)
    s.check(
        "V14 Remember refuses to replace what another tab saved, and says so",
        "Nothing was replaced" in said and not ticked and case(first)["chosen"] == "cedar",
        (said[-300:], ticked),
    )
    first.context.close()
    first, second = pair()
    enter(first)
    keep(first)
    third = open_demo(b, context=first.context)
    enter(third)
    accept(third, "cedar")
    first.wait_for_timeout(150)
    s.check(
        "V14 the older tab is read-only",
        "changed in another tab" in first.locator("body").inner_text(),
    )
    keep(first)
    third.wait_for_timeout(150)
    go(first, "order")
    go(third, "order")
    s.check(
        "V14 opting out in the older tab keeps the newest decision in both tabs",
        case(first, "sessionStorage")["chosen"] == "cedar"
        and case(third, "sessionStorage")["chosen"] == "cedar"
        and first.evaluate("k => localStorage.getItem(k)", KEY) is None,
    )
    s.check(
        "V14 neither tab shows an old offer after opting out",
        all("Waiting for the release" in p.locator("main").inner_text() for p in (first, third)),
    )
    first.context.close()
    first, second = pair()
    enter(first)
    keep(first)
    third = open_demo(b, context=first.context)
    enter(third)
    first.evaluate("location.hash = '#/clear'")
    first.locator('[data-act="access-clear"]').click()
    third.wait_for_timeout(150)
    s.check(
        "V14 clearing in one tab warns the other",
        "cleared in another tab" in third.locator("body").inner_text(),
    )
    third.locator('[data-act="reload"]:visible').first.click()
    third.wait_for_timeout(150)
    s.check(
        "V14 a cleared example does not come back",
        third.evaluate("k => localStorage.getItem(k)", KEY) is None
        and "no longer saved" in third.locator("#message").inner_text(),
        third.locator("#message").inner_text(),
    )
    s.check(
        "V14 no script errors in these paths",
        not first.problems and not third.problems,
        first.problems + third.problems,
    )
    first.context.close()
    # Start fresh must not replace a decision that the older tab has never seen.
    for door in ("landing", "login"):
        first, second = pair()
        enter(first)
        keep(first)
        accept(first, "cedar")
        second.reload()
        if door == "landing":
            second.locator('[data-act="try"]:visible').first.click()
        else:
            second.evaluate("location.hash = '#/login'")
            second.locator('[data-act="access-fresh:tour"]').click()
        second.locator("#modal[open]").wait_for()
        role(first, "cedar")
        go(first, "releases")
        first.fill("#f-reason", "Accepted terms checked")
        first.locator('form[data-form="lendrelease"] [type=submit]').click()
        first.wait_for_timeout(560)
        first.locator('#modal [data-act="lendpay"]').click()
        first.wait_for_timeout(200)
        second.locator(
            '#modal [data-act="'
            + ("freshtour" if door == "landing" else "access-restart:tour")
            + '"]'
        ).click()
        second.wait_for_timeout(250)
        s.check(
            f"V14 Start fresh from the {door} page keeps a newer decision and says so",
            case(first).get("funded") is True
            and "Nothing was replaced" in second.locator("#message").inner_text()
            and not second.problems,
            (case(first).get("funded"), second.locator("#message").inner_text()),
        )
        first.context.close()
    # Pages outside the workspace stay usable in the older tab, and the clear page lists what other tabs saved.
    first, second = pair()
    enter(second)
    enter(first)
    keep(first)
    third = open_demo(b, context=first.context)
    enter(third)
    third.evaluate("location.hash = ''")
    third.locator(".land").wait_for()
    accept(first, "cedar")
    go(first, "order")
    off = third.locator(".land-calc :is(input,select):disabled").count()
    third.evaluate("location.hash = '#/login'")
    third.locator("#f-profile").wait_for()
    s.check(
        "V14 the calculator and login stay usable after another tab changed the example",
        off == 0 and third.locator("main form :is(input,select,button):disabled").count() == 0,
        off,
    )
    second.evaluate("location.hash = '#/clear'")
    second.locator('[data-act="access-clear"]').wait_for()
    text = second.locator("main").inner_text()
    s.check(
        "V14 the clear page lists this tab and what another tab saved",
        text.count("Ada · Wuse Stockroom") == 2
        and "Saved on this device by another tab." in text
        and "Accepted" in text,
        text,
    )
    first.context.close()
    # A tab that was open first, with nothing in it, offers the example another tab saved.
    first, second = pair()
    second.evaluate("location.hash = '#/login'")
    second.locator("#f-profile").wait_for()
    enter(first)
    keep(first)
    accept(first, "cedar")
    second.evaluate("location.hash = '#/code'")
    second.wait_for_timeout(100)
    second.evaluate("location.hash = '#/login'")
    second.wait_for_timeout(200)
    s.check(
        "V04 a login page opened earlier offers the saved example",
        second.locator('[data-act="access-resume:tour"]').count() == 1,
        second.locator("main").inner_text()[:300],
    )
    first.context.close()
    # A lender whose rival is chosen in another tab loses the file at once.
    first, second = pair()
    enter(first)
    keep(first)
    third = open_demo(b, context=first.context)
    enter(third)
    role(third, "grove")
    go(third, "offers")
    before = "₦2,210,000" in third.locator("main").inner_text()
    accept(first, "cedar")
    third.wait_for_timeout(200)
    text = third.locator("main").inner_text()
    s.check(
        "V07 a losing lender’s other tab closes the file at once",
        before
        and "₦2,210,000" not in text
        and "Wuse" not in text
        and "No application to review" in text
        and not third.problems,
        (text[:300], third.problems),
    )
    first.context.close()
    # Unsent words survive the read-only notice and the reload.
    first, second = pair()
    enter(first)
    keep(first)
    third = open_demo(b, context=first.context)
    enter(third)
    go(third, "support")
    third.select_option("#f-kind", "other")
    third.fill("#f-text", "When is the first payment due?")
    accept(first, "cedar")
    third.wait_for_timeout(200)
    held = third.input_value("#f-text")
    shut = third.locator("main form button[type=submit]").is_disabled()
    third.locator('[data-act="reload"]:visible').first.click()
    third.wait_for_timeout(200)
    s.check(
        "V14 typed words stay when another tab changes the example, and after Reload",
        shut and held == third.input_value("#f-text") == "When is the first payment due?",
        (shut, held, third.input_value("#f-text")),
    )
    first.context.close()

    # A third independent review: what an older tab keeps, says and sends.
    def twins(who="sme", stage="offers", page="support"):
        """Two tabs on one remembered example. The first is the owner's. The second shows the given role and page."""
        first = open_demo(b)
        enter(first, stage=stage)
        keep(first)
        other = open_demo(b, context=first.context)
        other.evaluate(
            "r => sessionStorage.setItem('valo-visit', JSON.stringify({role: r, slot: 'tour'}))",
            who,
        )
        other.evaluate("p => history.replaceState(null, '', '#/app/' + p)", page)
        other.reload()
        other.locator(".work").wait_for()
        return first, other

    def warned(page):
        return (
            "changed in another tab" in page.locator("main").inner_text()
            and page.locator("main form button[type=submit]:enabled:visible").count() == 0
        )

    def again(page):
        page.locator('[data-act="reload"]:visible').first.click()
        page.wait_for_timeout(150)

    def stored(page):
        return page.evaluate(
            "k => { const d = JSON.parse(localStorage.getItem(k)); return d && Object.values(d.slots)[0].full }",
            KEY,
        )

    def replan(page, sales):
        go(page, "loan")
        page.fill("#f-sales", sales)
        page.locator('form[data-form="ownEstimate"] [type=submit]').click()
        page.wait_for_timeout(200)

    for how in ("withdraws the order", "loads a sample without an order"):
        first, second = twins()
        second.select_option("#f-kind", "other")
        second.fill("#f-text", "When is the first payment due?")
        if how[0] == "w":
            go(first, "loan")
            first.locator('[data-act="ownSure:order"]:visible').first.click()
            first.wait_for_timeout(560)
            first.locator("#modal [type=submit]").click()
        else:
            sample(first, "draft")
        second.wait_for_timeout(200)
        s.check(
            f"V14 the owner’s older tab is warned and keeps its words when another tab {how}",
            warned(second) and second.input_value("#f-text") == "When is the first payment due?",
            second.locator("main").inner_text()[:200],
        )
        first.context.close()
    first, second = twins("cedar", "review", "offers")
    second.fill("#f-rate", "12")
    second.fill("#f-reason", "Priced at 12% because the sales arrive late.")
    second.locator('#modal,form[data-form="lendoffer"]').locator("[name=reviewed]").check()
    replan(first, "2300000")
    stale = (
        warned(second),
        second.input_value("#f-rate"),
        "₦2,240,000" in second.locator("#lend-preview").inner_text(),
    )
    again(second)
    now = (
        second.input_value("#f-rate"),
        second.input_value("#f-reason")[:13],
        "₦2,240,000" in second.locator("#lend-preview").inner_text(),
        second.locator("[name=reviewed]").is_checked(),
    )
    s.check(
        "V14 a typed price comes back with its reason and its total, and must be confirmed again",
        stale == (True, "12", True) and now == ("12", "Priced at 12%", True, False),
        (stale, now),
    )
    second.locator("[name=reviewed]").check()
    second.locator('form[data-form="lendoffer"] [type=submit]').click()
    second.wait_for_timeout(200)
    o = stored(second)["case"]["offers"]["cedar"]
    s.check(
        "V07 the recorded reason belongs to the recorded price",
        o["bps"] == 1200 and o["reason"].startswith("Priced at 12%"),
        o,
    )
    first.context.close()
    first, second = twins()
    second.select_option("#f-kind", "other")
    second.fill("#f-text", "Is the shop open?")
    replan(first, "2300000")
    again(second)
    second.locator('form[data-form="ownTicket"] [type=submit]').click()
    second.wait_for_timeout(200)
    s.check(
        "V14 a question keeps its subject after Reload",
        stored(second)["tickets"][-1]["kind"] == "other",
        stored(second)["tickets"],
    )
    first.context.close()
    # Operations keeps an answer it wrote, even when the case changes at the preview.
    first, second = twins("ops", "dispute", "complaints")
    for _ in range(2):
        second.locator(".now button").first.click()
        second.wait_for_timeout(120)
    # The second review belongs to the other handler: go on as them, record it, and come back.
    for name in (
        "Check for REF-2407",
        "Request a receipt",
        "Continue as Operations · 02",
        "Record my second review",
        "Continue as Operations · 01",
    ):
        second.get_by_role("button", name=name).click()
        second.wait_for_timeout(120)
    second.get_by_role("button", name="Write the reply").click()
    second.fill("#modal textarea", "We are still looking. My own words.")
    second.wait_for_timeout(560)
    second.locator("#modal [type=submit]").click()
    second.wait_for_timeout(560)
    go(first, "support")
    again(first) if first.locator('[data-act="reload"]:visible').count() else None
    first.select_option("#f-kind", "other")
    first.fill("#f-text", "A second question")
    first.locator('form[data-form="ownTicket"] [type=submit]').click()
    first.wait_for_timeout(200)
    second.locator('#modal [data-act^="ops-send"]').click()
    second.wait_for_timeout(200)
    again(second)
    second.get_by_role("button", name="Write the reply").first.click()
    second.locator("#modal textarea").wait_for()
    s.check(
        "V12 an answer that was not sent is still there after Reload, with a warning",
        second.input_value("#modal textarea") == "We are still looking. My own words."
        and "The case changed before you sent this" in second.locator("#modal").inner_text(),
        second.locator("#modal").inner_text(),
    )
    first.context.close()
    # Unticking Remember in an older tab opens the newest copy. Only typed words may cross over.
    first, second = twins("cedar", "review", "offers")
    second.fill("#f-reason", "A fair price")
    second.locator("[name=reviewed]").check()
    replan(first, "1000000")
    keep(second)
    s.check(
        "V14 opting out in an older tab keeps the reason and asks for the confirmation again",
        second.input_value("#f-reason") == "A fair price"
        and not second.locator("[name=reviewed]").is_checked()
        and "input version 2" in second.locator('form[data-form="lendoffer"]').inner_text(),
        second.locator('form[data-form="lendoffer"]').inner_text(),
    )
    first.context.close()
    first, second = twins("sme", "offers", "loan")
    replan(first, "1000000")
    keep(second)
    t = second.locator("main").inner_text()
    s.check(
        "V14 opting out in an older tab leaves no old figure in a field nobody touched",
        second.input_value("#f-sales").replace(",", "") == "1000000"
        and "₦1,260,000" in t
        and "loses ₦20,000" not in t
        and "₦20,000 loss" not in t,
        (second.input_value("#f-sales"), t[:600]),
    )
    first.context.close()
    page = open_demo(b)
    enter(page)
    go(page, "loan")
    page.locator('main [data-act="ownReview:cedar"]:visible').first.click()
    page.locator("#modal[open]").wait_for()
    page.keyboard.press("Escape")
    role(page, "grove")
    # The window is emptied when the new role's page is drawn, one step after it closes.
    with contextlib.suppress(Exception):
        page.wait_for_function("!document.querySelector('#modal').innerHTML", timeout=3000)
    s.check(
        "V07 the page source keeps no dialog of the previous role",
        "2,180,000" not in page.locator("#modal").inner_html()
        and "Cedar" not in page.locator("#modal").inner_html(),
    )
    page.context.close()
    first, second = twins("sme", "offers", "loan")
    replan(first, "1000000")
    keep(first)
    second.wait_for_timeout(150)
    role(second, "grove") if warned(second) else None
    t = second.locator("#root").inner_text()
    s.check(
        "V14 the message fits the page when a role is chosen after the example is gone",
        ("no longer saved" in second.locator("#message").inner_text())
        == (second.locator(".work").count() == 0)
        and not second.problems,
        (second.url, second.locator("#message").inner_text(), t[:200]),
    )
    first.context.close()
    # What the pages say about saving must stay true.
    first, second = twins("grove", "offers", "offers")
    second.evaluate("location.hash = '#/clear'")
    second.wait_for_timeout(120)
    accept(first, "cedar")
    second.wait_for_timeout(200)
    s.check(
        "V14 the Clear page follows for a lender that loses the file",
        "Two offers ready" not in second.locator("main").inner_text(),
        second.locator("main").inner_text(),
    )
    first.context.close()
    for how in ("clears the example", "stops saving"):
        first, second = twins()
        second.evaluate("location.hash = '#/login'")
        second.wait_for_timeout(120)
        if how[0] == "c":
            first.evaluate("location.hash = '#/clear'")
            first.locator('[data-act="access-clear"]').click()
        else:
            keep(first)
        second.wait_for_timeout(250)
        t = second.locator("main").inner_text()
        s.check(
            f"V04 a login page with an example open stops saying “Saved” when another tab {how}",
            "Saved in this browser" not in t
            and not second.locator("[name=remember]").is_checked()
            and "Open your saved example" not in t,
            t[:500],
        )
        first.context.close()
    first, second = twins()
    second.locator('[data-act="controls"]:visible').first.click()
    first.evaluate("location.hash = '#/clear'")
    first.locator('[data-act="access-clear"]').click()
    second.wait_for_timeout(200)
    shut = second.locator("#modal[open]").count() == 0
    controls(second)
    t = second.locator("#modal").inner_text()
    s.check(
        "V14 an older tab cannot save a cleared example again",
        shut
        and "cleared this example" in t
        and second.locator('#modal [data-input="keep"]').count() == 0
        and stored(second) is None,
        t[:300],
    )
    first.context.close()
    first = open_demo(b)
    login = open_demo(b, context=first.context, path="#/login")
    made = open_demo(b, context=first.context, path="#/register")
    login.select_option("#f-profile", "sme")
    login.locator('[data-act="access-fill"]').click()
    for name in ("access-role", "access-shop"):
        made.locator(f'form[data-form="{name}"] [type=submit]').click()
        made.wait_for_timeout(100)
    made.locator("[name=confirm]").check()
    enter(first)
    keep(first)
    login.wait_for_timeout(200)
    s.check(
        "V04 an open login page follows what another tab saved",
        login.locator("[name=remember]").is_checked()
        and "Open your saved example" in login.locator("main").inner_text()
        and login.input_value("#f-profile") == "sme"
        and "Saved in this browser" in login.locator("#access-note").inner_text(),
        login.locator("main").inner_text()[:400],
    )
    s.check(
        "V04 an open profile page says where the profile will be saved",
        "Saved in this browser" in made.locator("main").inner_text()
        and made.locator("[name=confirm]").is_checked(),
        made.locator("main").inner_text()[-300:],
    )
    keep(first)
    login.wait_for_timeout(200)
    s.check(
        "V04 and follows when another tab stops saving",
        not login.locator("[name=remember]").is_checked()
        and "Open your saved example" not in login.locator("main").inner_text(),
        login.locator("main").inner_text()[:300],
    )
    first.context.close()
    # Clearing in one tab leaves a half-made profile in another alone.
    first, second = twins()
    for place in ("#/register", "#/app/order", "#/register"):
        second.evaluate("x => { location.hash = x }", place)
        second.wait_for_timeout(120)
    second.locator("[name=role]").nth(1).check()
    second.locator('form[data-form="access-role"] [type=submit]').click()
    second.wait_for_timeout(150)
    step = h1(second)
    at = second.evaluate("location.hash")
    first.evaluate("location.hash = '#/clear'")
    first.locator('[data-act="access-clear"]').click()
    second.wait_for_timeout(250)
    second.evaluate("location.hash = '#/register/1'")
    second.wait_for_timeout(120)
    s.check(
        "V04 a half-made profile keeps its choices when another tab clears the demo",
        at.endswith("/2") and second.locator("[name=role]").nth(1).is_checked(),
        (at, step, second.locator("main").inner_text()[:200]),
    )
    first.context.close()
    # Saving is not a decision, so it changes nothing on the page.
    page = open_demo(b)
    enter(page, stage="draft")
    go(page, "apply")
    page.fill("#f-amount", "1,500,000")
    page.locator("[name=grove]").uncheck()
    keep(page)
    s.check(
        "V14 Remember keeps an unfinished order as it was",
        page.input_value("#f-amount") == "1,500,000"
        and not page.locator("[name=grove]").is_checked(),
    )
    page.context.close()
    first, second = twins("grove", "offers", "offers")
    second.evaluate("location.hash = ''")
    second.locator(".land-foot").wait_for()
    second.evaluate("scrollTo(0, 900)")
    accept(first, "cedar")
    second.wait_for_timeout(200)
    still = second.evaluate("scrollY")
    s.check("V14 a page that shows no case does not move", still == 900, still)
    go(second, "offers")
    s.check(
        "V07 the losing lender finds no file when it returns",
        "No application to review" in second.locator("main").inner_text(),
    )
    first.context.close()
    first, second = twins("sme", "offers", "loan")
    accept(first, "cedar")
    second.wait_for_timeout(200)
    role(second, "grove")
    s.check(
        "V07 switching to the losing lender in an older tab shows no file",
        "No application to review" in second.locator("main").inner_text(),
        second.locator("main").inner_text()[:200],
    )
    first.context.close()
    # Damaged data or a broken address must never leave a blank page.
    for label, slot, address in (
        ("an empty example", {}, ""),
        ("no example", None, ""),
        ("a half-written example", {"rev": 1, "full": {}}, "#/app/order"),
        (
            "an example without a case",
            {"rev": "5-abc", "full": {"paused": [], "tickets": []}},
            "#/clear",
        ),
        (
            "a damaged example and login",
            {
                "rev": "5-abc",
                "full": {"paused": [], "tickets": [None], "audit": [], "journal": [], "rows": []},
            },
            "#/login",
        ),
        ("a broken address", None, "#/app/%"),
        ("a broken library address", None, "#/library/50%"),
        ("an unknown address", None, "#/constructor"),
    ):
        context = b.new_context()
        context.add_init_script(
            f'localStorage.setItem(\'{KEY}\', {json.dumps(json.dumps({"format": 3, "slots": {"tour": slot}}))}); sessionStorage.setItem(\'valo-visit\', \'{{"role":"constructor","slot":"tour"}}\')'
        )
        page = open_demo(b, context=context, path=address)
        s.check(
            f"V14 {label} still opens a page",
            page.locator("#root h1").first.is_visible()
            and "could not open" not in h1(page)
            and not page.problems,
            page.problems,
        )
        context.close()
    # Moving between pages must never write case data.
    page = open_demo(b)
    enter(page)
    controls(page)
    page.locator("#modal input[type=checkbox]").check()
    page.keyboard.press("Escape")
    before = page.evaluate("k => localStorage.getItem(k)", KEY)
    for name in ("cash", "loan", "support", "order"):
        go(page, name)
    s.check(
        "V14 moving between pages writes nothing",
        page.evaluate("k => localStorage.getItem(k)", KEY) == before,
    )
    page.context.close()
    # Saving is refused by the browser.
    context = b.new_context(viewport={"width": 390, "height": 844})
    context.add_init_script(
        "Storage.prototype.setItem = function () { throw new DOMException('denied', 'QuotaExceededError') }"
    )
    page = open_demo(b, context=context)
    enter(page)
    s.check(
        "V14 refused storage is announced", "blocked saving" in page.locator("body").inner_text()
    )
    ok = accept(page, "cedar")
    s.check(
        "V14 the demo still works in memory when storage is refused",
        ok and "Cedar" in page.locator("main").inner_text() and not page.problems,
        page.problems,
    )
    context.close()
    context = b.new_context()
    context.add_init_script(
        "for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, {get() { throw new DOMException('denied', 'SecurityError') }})"
    )
    page = open_demo(b, context=context)
    enter(page)
    s.check(
        "V14 storage that cannot be opened at all does not stop the demo",
        "blocked saving" in page.locator("body").inner_text() and not page.problems,
        page.problems,
    )
    controls(page)
    page.locator("#modal summary", has_text="What survives a reset").click()
    text = page.locator("#modal").inner_text()
    s.check(
        "V14 the page states what a reset removes and what stays, including server receipts",
        "removes" in text and "What stays" in text and "receipts" in text,
        text[-600:],
    )
    context.close()
s.done()
