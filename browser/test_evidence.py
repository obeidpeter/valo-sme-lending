"""V09 Cedar receipt replay, V13 limits of memo suggestions, V18 comparison with simple rules."""

import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from common import (
    DEMO,
    ROOT,
    WIDTHS,
    Suite,
    chromium,
    enter,
    go,
    h1,
    open_demo,
    overflow,
    role,
    shot,
)

s = Suite("Evidence")
lab = json.loads((ROOT / "ethereum/evidence.json").read_text(encoding="utf-8"))
second = json.loads((ROOT / "analytics/evaluation.json").read_text(encoding="utf-8"))
NAMES = ["Release", "Payment 1", "Payment 2", "Payment 3"]


def ng(kobo):
    return "₦" + (f"{kobo / 100:,.2f}" if kobo % 100 else f"{kobo // 100:,}")


def record(page, name):
    return page.locator(
        ".replay-record",
        has=page.get_by_role("heading", name="Cedar example · " + name, exact=True),
    )


def prints(card):
    return [x.strip() for x in card.locator(".prints dd").all_inner_texts()]


def verdict(card):
    return card.locator(".tag").inner_text()


def decide(page, ref, choice, reason):
    page.locator(f'[data-act="memo-decide:{ref}"]').click()
    if choice:
        page.get_by_label(choice, exact=True).check()
    if reason:
        page.locator("#modal select").select_option(label=reason)
    page.get_by_role("button", name="Record my decision").click()
    page.wait_for_timeout(60)


def confirmed(page):
    return page.locator(".memo-review .facts dd").nth(0).inner_text()


def open_case(page):
    """What the owner sees elsewhere: the order page and the statement page."""
    seen = []
    for name in ("order", "cash", "loan"):
        go(page, name)
        seen.append(page.locator("#workspace").inner_text())
    return seen


with chromium() as b:
    # V09 public page
    page = open_demo(b, path="#/library/lab")
    s.check("V09 the page has a clear title", h1(page) == "Check the Cedar receipts", h1(page))
    s.check(
        "V09 all four records are labelled as Cedar examples",
        all(record(page, n).count() == 1 for n in NAMES)
        and page.locator(".replay-record").count() == 4,
    )
    for i, (name, want) in enumerate(zip(NAMES, lab["receipts"], strict=True)):
        card = record(page, name)
        text = card.inner_text()
        stored, now = prints(card)
        s.check(
            f"V09 {name} shows the saved date, principal, interest, separate fee and a match",
            stored == now == want["commitment"]
            and verdict(card) == "Match"
            and "Separate lender fee" in text
            and all(
                f"₦{want[k] / 100:,.2f}" in text
                for k in ("principalKobo", "interestKobo", "feeKobo")
            )
            and "2027" in text,
            text,
        )
        card.get_by_role("button").click()
        page.wait_for_timeout(60)
        card = record(page, name)
        stored, now = prints(card)
        text = card.inner_text()
        s.check(
            f"V09 one kobo on {name} gives a new fingerprint and the word Mismatch",
            stored == want["commitment"] != now
            and re.fullmatch("0x[0-9a-f]{64}", now)
            and verdict(card) == "Mismatch"
            and f"₦{(want['principalKobo'] + 1) / 100:,.2f}" in text,
            text,
        )
        s.check(
            f"V09 the other three records still match while {name} is changed",
            [verdict(record(page, n)) for n in NAMES].count("Match") == 3,
        )
        s.check(
            f"V09 focus stays on the {name} button",
            page.evaluate("document.activeElement.dataset.act") == f"kobo:{i}",
        )
        page.keyboard.press("Enter")
        page.wait_for_timeout(60)
        card = record(page, name)
        s.check(
            f"V09 restoring {name} brings back the match",
            prints(card) == [want["commitment"]] * 2 and verdict(card) == "Match",
        )
    page.locator(".lead .btn").click()
    page.wait_for_timeout(60)
    s.check(
        "V09 the main action changes payment 1 and says so",
        page.locator(".lead .big").inner_text() == "Payment 1 does not match",
        page.locator(".lead .big").inner_text(),
    )
    s.check(
        "V09 the change is announced",
        "Payment 1: mismatch" in page.locator("#message").inner_text(),
    )
    page.locator(".lead .btn").click()
    page.wait_for_timeout(60)
    s.check(
        "V09 the main action restores every record",
        page.locator(".lead .big").inner_text() == "All four records match",
    )
    main = page.locator("main").inner_text()
    for words in (
        "two copies agree",
        "cannot prove payment, delivery, identity or ownership",
        "the invoice is genuine",
        "agree on a wrong entry",
        "never leave it",
        "No network, wallet or token",
    ):
        s.check("V09 the page explains: " + words, words in main)
    page.get_by_text("See the 18 checks").click()
    listed = page.locator(".replay-checks li").all_inner_texts()
    s.check(
        "V09 all 18 recorded checks are listed",
        listed == lab["checks"] and len(listed) == 18,
        len(listed),
    )
    link = page.get_by_role("link", name="Rerun all 18 checks")
    s.check(
        "V09 the rerun link opens a new tab safely",
        (link.get_attribute("href"), link.get_attribute("target"), link.get_attribute("rel"))
        == ("ethereum/Valo-Ethereum-Lab.html", "_blank", "noopener"),
    )
    with page.context.expect_page() as opened:
        link.click()
    tab = opened.value
    tab.locator("#save:enabled").wait_for(timeout=20000)
    s.check(
        "V09 the linked file reruns the lab and passes 18 of 18 checks",
        tab.url.startswith("file:")
        and "18 of 18 checks passed" in tab.locator("#result").inner_text(),
        tab.locator("#result").inner_text(),
    )
    tab.close()
    s.check(
        "V09 no script errors and no network requests",
        not page.problems and not page.sent,
        page.problems + page.sent,
    )
    page.context.close()

    # V09 beside a visitor's own case
    page = open_demo(b)
    enter(page)
    go(page, "lab")
    note = page.locator("#workspace .notice").first
    s.check(
        "V09 an owner with two quotes sees why the totals differ",
        all(
            x in note.inner_text()
            for x in ("Why the figures differ", "₦2,210,000 with Grove Credit", "totals ₦2,180,000")
        ),
        note.inner_text(),
    )
    before = open_case(page)
    go(page, "lab")
    page.locator('[data-act="kobo:2"]').click()
    page.wait_for_timeout(60)
    s.check(
        "V09 changing a sample record leaves the order, statement and loan pages alone",
        open_case(page) == before,
    )
    page.context.close()
    page = open_demo(b)
    enter(page, "grove")
    go(page, "lab")
    text = page.locator("#workspace .notice").first.inner_text()
    s.check(
        "V09 a Grove view explains the separate Cedar loan",
        "₦2,210,000 with Grove Credit" in text
        and "separate Cedar loan" in text
        and "with Cedar Finance" not in text,
        text,
    )
    role(page, "fund")
    go(page, "lab")
    s.check(
        "V09 treasury sees the example without any case figures",
        "This is a separate example" in page.locator("#workspace .notice").first.inner_text()
        and "Grove" not in page.locator("#workspace").inner_text(),
    )
    page.context.close()

    # V13
    page = open_demo(b)
    enter(page)
    before = open_case(page)
    go(page, "triage")
    main = page.locator("#workspace").inner_text()
    s.check("V13 the page has a clear title", h1(page) == "Where memo suggestions fail")
    for words in (
        "16 correct, 1 incorrect, 7 with no suggestion",
        "suggestion on 17 of 24 memos",
        "found 3 of the 6 genuine sales",
        "₦56,000 was not a sale",
        "Merchant settlement correction",
        "overstate receipts by ₦56,000",
        "S06, ₦510,000",
        "over five times the usual recent amount",
        "separate from every order",
        "sends memos nowhere",
        "cannot approve, price or decline",
    ):
        s.check("V13 the page shows: " + words, words in main)
    cells = [
        r.split("\t") for r in page.locator(".table").first.inner_text().split("\n") if "\t" in r
    ]
    s.check(
        "V13 the table by category matches the saved results",
        cells[1:]
        == [
            ["Sale", "3", "0", "3"],
            ["Internal transfer", "5", "0", "1"],
            ["Loan or financing", "5", "0", "1"],
            ["Reversal", "3", "1", "2"],
            ["Total", "16", "1", "7"],
        ],
        cells,
    )
    s.check(
        "V13 nothing counts before a person decides",
        confirmed(page) == "₦0"
        and page.locator(".memo-review .facts dd").nth(1).inner_text() == "11 of 11",
    )
    s.check(
        "V13 four suggested sales and seven abstentions wait for review",
        page.locator(".memos").nth(0).locator("li").count() == 4
        and page.locator(".memos").nth(1).locator("li").count() == 7
        and "a person must check: 7" in main,
    )
    page.locator(".lead .btn").click()
    s.check(
        "V13 the main action moves focus to the review",
        page.evaluate("document.activeElement.id") == "memos",
    )
    decide(page, "R05", None, None)
    s.check(
        "V13 a decision needs a choice",
        page.locator("#modal[open]").count() == 1
        and page.locator("#modal .wrong").inner_text() == "Choose one.",
    )
    page.locator('#modal [data-act="close"]').click()
    decide(page, "R05", "Count as sales", None)
    s.check(
        "V13 a decision needs a reason",
        page.locator("#modal .wrong").inner_text() == "Choose a reason.",
    )
    page.locator("#modal select").select_option(label="Borrowed money")
    page.get_by_role("button", name="Record my decision").click()
    s.check(
        "V13 a sale needs a supporting reason",
        "Only a match" in page.locator("#modal .wrong").inner_text(),
    )
    page.keyboard.press("Escape")
    page.wait_for_timeout(60)
    s.check(
        "V13 leaving the review counts nothing",
        page.locator("#modal[open]").count() == 0 and confirmed(page) == "₦0",
    )
    decide(page, "S01", "Count as sales", "Matched to an invoice or till record")
    s.check(
        "V13 one human decision adds only that credit",
        confirmed(page) == "₦45,000",
        confirmed(page),
    )
    s.check(
        "V13 focus returns to the reviewed row",
        page.evaluate("document.activeElement.dataset.act") == "memo-decide:S01",
    )
    decide(page, "R05", "Count as sales", "Matched to an invoice or till record")
    row = page.locator('[data-memo="R05"]')
    s.check(
        "V13 counting R05 shows the ₦56,000 overstatement",
        confirmed(page) == "₦101,000"
        and "answer is reversal" in row.inner_text()
        and "overstates receipts by ₦56,000" in row.inner_text(),
        row.inner_text(),
    )
    decide(page, "R05", "Exclude", "Money came back or was corrected")
    s.check(
        "V13 changing R05 to excluded takes it out again",
        confirmed(page) == "₦45,000"
        and "Excluded" in row.inner_text()
        and "overstates" not in row.inner_text(),
    )
    decide(page, "S06", "Count as sales", "Matched to an invoice or till record")
    s.check(
        "V13 the flagged ₦510,000 sale counts only after review",
        confirmed(page) == "₦555,000"
        and "Amount flagged" in page.locator('[data-memo="S06"]').inner_text(),
    )
    case = page.locator(".memo-case")
    figures = [r.split("\t") for r in case.locator("table").inner_text().split("\n") if "\t" in r][
        1:
    ]
    s.check(
        "V13 quotes, limits and the statement are shown unchanged",
        "Unchanged" in case.inner_text()
        and len(figures) == 3
        and all(a == b for _, a, b in figures)
        and "₦956,666.66" in case.inner_text()
        and "₦2,180,000 and ₦2,210,000" in case.inner_text(),
        figures,
    )
    shot(page, "triage-decided", full=True)
    s.check("V13 the order, statement and loan pages did not change", open_case(page) == before)
    stored = page.evaluate("JSON.stringify([{...localStorage},{...sessionStorage}])")
    s.check(
        "V13 decisions and memos are never written to storage",
        "S01" not in stored and "POS settlement" not in stored,
    )
    go(page, "triage")
    page.get_by_role("button", name="Clear my decisions").click()
    page.wait_for_timeout(60)
    s.check(
        "V13 clearing returns the total to zero",
        confirmed(page) == "₦0" and page.locator(".memos .tag").count() == 0,
    )
    page.get_by_text("All 24 memos and their answers").click()
    s.check(
        "V13 all 24 memos and answers can be read",
        page.locator("details[open] tbody tr").count() == 24,
    )

    # V18
    card = page.locator(
        ".card", has=page.get_by_role("heading", name="Does the classifier beat simple rules?")
    )
    got = [r.split("\t") for r in card.locator("table").first.inner_text().split("\n") if "\t" in r]
    m = second["methods"]

    def row(label, f):
        return [label, *[f(x) for x in m]]

    want = [
        ["Measure", "Classifier", "Keyword rules", "Count every credit"],
        *[
            row(label, lambda x, k=k: str(x[k]))
            for label, k in (
                ("Correct", "correct"),
                ("Incorrect", "incorrect"),
                ("No suggestion", "abstained"),
                ("False sales: other money called a sale", "false_sales"),
            )
        ],
        row("Value of false sales", lambda x: ng(x["false_sale_kobo"])),
        row("Value of genuine sales missed", lambda x: ng(x["missed_sale_kobo"])),
        row("Decisions left for a person", lambda x: str(x["reviewer_decisions"])),
    ]
    s.check("V18 the comparison table equals the saved evaluation", got == want, got)
    text = card.inner_text()
    s.check(
        "V18 the conclusion reports that the simple rules did better",
        f"The simple rules did slightly better. They labelled {m[1]['correct']} memos correctly and the classifier {m[0]['correct']}."
        in text
        and "no reason to add the classifier" in text
        and "too small to rank them" in text,
        text,
    )
    s.check(
        "V18 it asks for separate permission and claims no time saving",
        "A field study needs separate permission. No reviewer time saving has been measured."
        in text,
    )
    for label in (
        "Results for each class",
        "Credits wrongly suggested as sales",
        "How this test was run",
    ):
        card.locator("summary", has_text=label).click()
    text = card.inner_text()
    s.check(
        "V18 the protocol, limits and keyword rules can be read",
        all(x in text for x in second["protocol"] + second["limits"])
        and all(", ".join(k["words"]) in text for k in second["keywords"]),
    )
    s.check(
        "V18 every false sale is listed",
        all(r["memo"] in text for r in second["false_sales"])
        and card.locator("table").nth(2).locator("tbody tr").count() == len(second["false_sales"]),
    )
    # One account's review is never shown as another's.
    go(page, "triage")
    decide(page, "R05", "Count as sales", "Matched to an invoice or till record")
    go(page, "lab")
    page.locator('[data-act="kobo:1"]').click()
    role(page, "cedar")
    go(page, "triage")
    s.check(
        "V13 another role starts with no decisions",
        confirmed(page) == "₦0"
        and page.locator(".memo-review .facts dd").nth(1).inner_text() == "11 of 11",
    )
    go(page, "lab")
    s.check(
        "V09 another role starts with four matching records",
        page.locator('.replay-record[data-ok="true"]').count() == 4,
    )
    role(page, "sme")
    for name in ("lab", "triage"):
        go(page, name)
        page.locator('.side [data-act="help"]').click()
        s.check(
            f"Help explains the {name} page",
            len(page.locator("#modal").inner_text()) > 200
            and "This page shows one part" not in page.locator("#modal").inner_text(),
        )
        page.keyboard.press("Escape")
    s.check(
        "V13 no script errors and no network requests",
        not page.problems and not page.sent,
        page.problems + page.sent,
    )
    page.context.close()

    # Widths, with changed records, decisions and every section open
    for w in WIDTHS:
        page = open_demo(b, w, 844 if w < 700 else 1000)
        enter(page)
        for name in ("lab", "triage"):
            go(page, name)
            if name == "lab":
                page.locator('[data-act="kobo:1"]').click()
            else:
                decide(page, "R05", "Count as sales", "Matched to an invoice or till record")
                page.locator('[data-act="memo-decide:S06"]').click()
                page.wait_for_timeout(60)
                box = page.evaluate(
                    "(()=>{const d=document.querySelector('#modal');return d.scrollWidth-d.clientWidth})()"
                )
                s.check(f"The review dialog fits at {w}", box <= 0 and overflow(page) <= 0, box)
                page.keyboard.press("Escape")
            page.wait_for_timeout(60)
            page.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
            s.check(f"{name} has no sideways scroll at {w}", overflow(page) <= 0, overflow(page))
            small = page.evaluate(
                """[...document.querySelectorAll('#workspace :is(a,button,summary)')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5).map(e => e.textContent)"""
            )
            s.check(f"{name} targets are at least 44px tall at {w}", not small, small)
            shot(page, f"{name}-{w}", full=True)
        page.context.close()

    # ---- These pages are the demo's second file ----
    FILE = "Valo-Evidence.js"
    pages = (DEMO.parent / FILE).read_text(encoding="utf-8")
    stamp = re.search(r"ValoEvidence\.pair='([0-9a-f]{12})'", pages)
    s.check(
        "The page and its second file carry the same build stamp",
        bool(stamp) and f"VALO_PAIR='{stamp[1]}'" in DEMO.read_text(encoding="utf-8"),
    )
    page = open_demo(b)
    held = page.evaluate("[typeof ValoEvidence, typeof VALO_DATA]")
    enter(page)
    go(page, "routes")
    s.check(
        "The second file is read when an evidence page is opened, not before",
        held == ["undefined", "undefined"]
        and page.evaluate("[typeof ValoEvidence, typeof VALO_DATA]") == ["function", "object"]
        and h1(page) == "Who provides funding? What counts as evidence?"
        and page.locator('script[src="Valo-Evidence.js"]').count() == 1,
        [held, h1(page)],
    )
    for name in ("lab", "triage", "facilities", "decisions", "routes"):
        go(page, name)
    s.check(
        "It is read once, however many of its pages are opened",
        page.locator('script[src="Valo-Evidence.js"]').count() == 1 and not page.problems,
        page.problems,
    )
    page.context.close()

    def alone(change=None):
        """Opens a copy of the demo in its own folder. change edits the second file, or None leaves it out."""
        tmp = TemporaryDirectory()
        (Path(tmp.name) / "Valo-Demo.html").write_bytes(DEMO.read_bytes())
        if change:
            (Path(tmp.name) / FILE).write_text(change(pages), encoding="utf-8")
        page = b.new_context(viewport={"width": 390, "height": 844}).new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto((Path(tmp.name) / "Valo-Demo.html").as_uri() + "#/library/triage")
        page.locator("#root h1").wait_for()
        return tmp, page, errors

    tmp, page, errors = alone()
    public = page.locator("#root").inner_text()
    page.goto(page.url.split("#")[0] + "#/")
    page.locator('[data-act="try"]:visible').first.click()
    page.locator(".work").wait_for()
    home = h1(page)
    go(page, "lab")
    inside = page.locator("#workspace").inner_text()
    go(page, "loan")
    s.check(
        "Without the second file its pages say what is missing, and the rest of the demo works",
        all(
            "kept in Valo-Evidence.js" in t
            and "was not found beside this page" in t
            and "reload" in t
            for t in (public, inside)
        )
        and "These pages are in a second file" in public
        and "Return to the start" in public
        and home == "Which offer suits this order?"
        and h1(page) == "Compare both quotes"
        and overflow(page) <= 0
        and not errors,
        [public[:200], inside[:200], home, h1(page), errors],
    )
    page.context.close()
    tmp.cleanup()
    tmp, page, errors = alone(lambda t: t.replace(stamp[1], "0" * 12))
    words = page.locator("#root").inner_text()
    s.check(
        "A second file from another build is refused, not run",
        "belongs to another version of the demo" in words
        and page.evaluate("typeof VALO_DATA") == "object"
        and page.locator(".shelf").count() == 0
        and not errors,
        [words[:300], errors],
    )
    page.context.close()
    tmp.cleanup()
    tmp, page, errors = alone(
        lambda t: t.replace(
            "globalThis.ValoEvidence=given=>{",
            "globalThis.ValoEvidence=given=>{throw Error('broken');",
            1,
        )
    )
    words = page.locator("#root").inner_text()
    s.check(
        "A second file that cannot start leaves the same plain page",
        "could not start" in words and "These pages are in a second file" in words and not errors,
        [words[:300], errors],
    )
    page.context.close()
    tmp.cleanup()
    # A copy that is there but empty, cut short or without its saved results is not called missing.
    part = pages.index("globalThis.ValoEvidence=")
    damaged = {
        "empty": lambda t: " ",
        "cut short": lambda t: t[: len(t) // 2],
        "cut before its stamp": lambda t: t[: t.rindex("globalThis.ValoEvidence.pair")],
        "without its saved results": lambda t: t[part:],
        "with one result emptied": lambda t: (
            "globalThis.VALO_DATA={lab:{},triage:{},holdout:{}};" + t[part:]
        ),
    }
    odd = {}
    for name, change in damaged.items():
        tmp, page, errors = alone(change)
        words = page.locator("#root").inner_text()
        page.locator('#root a[href="#/"]').click()
        page.locator('[data-act="try"]:visible').first.wait_for()
        start = h1(page)
        ok = (
            "The copy beside this page is empty or incomplete." in words
            and "was not found" not in words
            and "These pages are in a second file" in words
            and page.locator(".shelf").count() == 0
            and "pay off" in start
            # A file cut in the middle is not a script, and the browser says so. Nothing else may go wrong.
            and all("Unexpected end" in e or "Invalid or unexpected" in e for e in errors)
        )
        if not ok:
            odd[name] = [words[:200], start, errors]
        page.context.close()
        tmp.cleanup()
    s.check(
        "A second file that is empty or incomplete says so, and the way back to the start works",
        not odd,
        odd,
    )
    # A fault inside a page is named in plain words, and the start page opens again from it.
    page = open_demo(b)
    start = h1(page)
    page.evaluate(
        "() => { const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');"
        " let once = true; Object.defineProperty(Element.prototype, 'innerHTML', { ...d, set(v) {"
        " if (once && this.id === 'root' && String(v).includes('Demo limits')) { once = false; null.x }"
        " d.set.call(this, v) } }) }"
    )
    page.evaluate("location.hash = '#/limits'")
    page.locator("#root h1", has_text="This page could not open").wait_for()
    words = page.locator("#root").inner_text()
    page.locator('#root a[href="#/"]').click()
    page.locator('[data-act="try"]:visible').first.wait_for()
    s.check(
        "A page that fails says so in plain words, and Return to the start opens the start page",
        "A fault in this page stopped it. Nothing you saved has changed." in words
        and "Cannot read" not in words
        and "null" not in words
        and h1(page) == start,
        [words, h1(page)],
    )
    page.context.close()
s.done()
