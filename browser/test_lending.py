"""Lender and treasury screens: V07 private review, V08 exposure and V05 next action. Run: python browser/test_lending.py"""

import json
import re
import subprocess
from os import getenv
from shutil import which

from common import (
    DEMO,
    ROOT,
    WIDTHS,
    Suite,
    chromium,
    controls,
    enter,
    go,
    h1,
    open_demo,
    overflow,
    role,
    sample,
)

LENDER = ("queue", "evidence", "offers", "releases", "collections")
FUND = ("capital", "exposure", "receipts", "losses", "evidence")
# States that need the owner or Operations are made by the real rules and saved before the page opens.
MAKE = """
import {seed,change} from './engine.mjs'
// Operations acts as its first handler here. The seat means nothing for the other roles.
const at='2026-12-26T14:05:00.000Z',run=(s,...steps)=>steps.reduce((s,[who,action,d])=>change(s,who,{action,...d},at,0),s)
const ask=['cedar','request',{reason:'Other costs: What does transport cost?'}],fail=['cedar','default',{reason:'Two missed payments reviewed'}],off=['ops','writeoff'],pay=['sme','payment',{ref:'REC-099',amount:10000000}]
const long='W'.repeat(110)
const big=run(seed('draft'),['sme','statement',{rows:Array.from({length:6},()=>[1e9,1e8,1e8,1e8,1e8,3e8,1e8])}],['sme','apply',{purpose:long,amount:1e9,selected:['cedar'],consent:true,sales:1e11,costs:5e10}],['ops','verify',{verified:true}],['cedar','request',{reason:long}],['sme','reply',{bank:'cedar',text:long}],['cedar','offer',{bps:1200,reason:long}])
console.log(JSON.stringify({draft:seed('draft'),offers:seed('offers'),late:seed('late'),dispute:seed('dispute'),accepted:seed('accepted'),settled:seed('settled'),active:seed('active'),nearly:run(seed('active'),['ops','advance',{days:119}]),
answered:run(seed('review'),ask,['sme','reply',{bank:'cedar',text:'Transport is 80,000 naira'}]),
changed:run(seed('offers'),['sme','estimate',{sales:25e7,costs:8e6,saleDay:20}]),
default:run(seed('late'),fail),written:run(seed('late'),fail,off),recovered:run(seed('late'),fail,off,pay),full:run(seed('late'),fail,off,['sme','payment',{ref:'REC-099',amount:145333333}]),
taken:run(seed('offers'),['sme','estimate',{sales:25e7,costs:8e6,saleDay:20}],['sme','accept',{bank:'cedar',revision:4,confirm:true}]),big}))
"""
states = json.loads(
    subprocess.run(
        [getenv("NODE_BIN") or which("node"), "--input-type=module", "-e", MAKE],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
)


def load(page, state, who, name):
    """Opens a saved case as one role, the way a returning tab does."""
    page.evaluate(
        """([s,r]) => {sessionStorage.setItem('valo-demo-3',JSON.stringify({format:3,slots:{tour:{rev:1,profile:{stage:'offers'},full:s}}}));sessionStorage.setItem('valo-visit',JSON.stringify({role:r,slot:'tour'}))}""",
        [states[state], who],
    )
    page.goto("about:blank")
    page.goto(DEMO.as_uri() + "#/app/" + name)
    page.locator(".work").wait_for()


def main(page):
    return page.locator("#workspace").inner_text()


def dom(page):
    return page.locator("#root").inner_html()


def tag(page):
    return page.locator(".lend-list .tag").inner_text()


def lead(page):
    return page.locator(".lead").inner_text()


def card(page, title):
    return page.locator(
        ".card", has=page.get_by_role("heading", name=title, exact=True)
    ).inner_text()


def advance(page, days):
    controls(page)
    page.locator(f'#modal [data-act="advance:{days}"]').click()
    page.wait_for_function('!document.querySelector("#modal").open')


def has(text, *parts):
    return all(p in text for p in parts)


def four(page):
    return [
        page.locator(".card", has=page.get_by_role("heading", name=k, exact=True))
        .locator(".figure")
        .inner_text()
        for k in ("Overdue", "Declared default", "Book value", "Open claim")
    ]


s = Suite("lending")
with chromium() as b:
    page = open_demo(b)
    enter(page, "cedar", "review")
    # V05 and V07: before pricing
    text = main(page)
    s.check(
        "V05 one application leads the queue with one action",
        h1(page) == "One application needs review"
        and page.locator(".lead .btn").count() == 1
        and "Review evidence" in lead(page),
        h1(page),
    )
    s.check(
        "V05 lead shows the request and the cash-flow rule",
        has(
            lead(page), "₦2,000,000", "meets the cash-flow rule", "Evidence still needs your review"
        ),
        lead(page),
    )
    s.check(
        "V07 queue says who sees it and gives a status in words",
        "Cedar’s private list" in text and tag(page) == "Ready to price",
        tag(page),
    )
    s.check(
        "V07 affordability test uses the approved figures",
        has(
            card(page, "Affordability test"),
            "₦5,150,000",
            "₦4,635,000",
            "₦3,200,000",
            "₦956,666.66",
            "₦726,666.67",
        ),
    )
    s.check(
        "V07 review checks name the loss and the open decision",
        has(
            card(page, "Review checks"),
            "Unverified",
            "Costs need checking",
            "₦20,000 loss",
            "Yours to make",
        ),
    )
    page.locator(".lead .btn").click()
    page.wait_for_timeout(80)
    s.check(
        "V05 lead action opens the evidence and focuses its heading",
        h1(page) == "Check the evidence"
        and page.evaluate("document.activeElement.tagName") == "H1",
    )
    s.check(
        "V07 both stress figures show in words",
        has(
            card(page, "If receipts fall"),
            "₦229,999.99",
            "inside",
            "₦613,333.33",
            "₦113,333.34",
            "short",
        ),
    )
    s.check(
        "V07 six months reconcile to the figures used",
        has(
            card(page, "Six months of receipts"),
            "Jul",
            "Dec",
            "₦5,300,000",
            "₦500,000",
            "₦5,150,000",
        ),
    )
    page.get_by_text("What was excluded").click()
    s.check(
        "V07 exclusions are listed by kind",
        has(
            card(page, "Six months of receipts"),
            "Transfers",
            "Duplicates",
            "Reversals",
            "Loan proceeds",
            "₦50,000",
        ),
    )
    s.check(
        "V07 memo triage is linked as an isolated example",
        page.locator('#workspace a[href="#/app/triage"]').count() == 1
        and "not connected to this case" in main(page),
    )
    # Ask for evidence
    page.get_by_role("button", name="Request evidence").click()
    s.check(
        "V07 an empty question is refused beside its field",
        page.locator(".field:has([name=note]) .wrong").count() == 1,
    )
    page.locator("[name=item]").select_option("Other costs")
    page.locator("[name=note]").fill("Is <b>transport</b> included?")
    page.get_by_role("button", name="Request evidence").click()
    s.check(
        "V07 markup is refused beside its field",
        "without < or >" in page.locator(".field:has([name=note]) .wrong").inner_text(),
    )
    page.locator("[name=note]").fill("Is transport\nincluded?")
    page.get_by_role("button", name="Request evidence").click()
    page.wait_for_timeout(120)
    s.check(
        "V07 the question is kept and shown",
        "You asked: Other costs: Is transport included?" in main(page)
        and page.locator("[name=note]").count() == 0,
    )
    go(page, "offers")
    s.check(
        "V07 pricing is paused while evidence is pending",
        h1(page) == "Pricing is paused" and page.locator("[name=rate]").count() == 0,
        h1(page),
    )
    row = card(page, "Decision record")
    s.check(
        "V07 the question is in the decision record",
        has(
            row,
            "Question",
            "Cedar reviewer 01",
            "1 Jan 2027",
            "Recorded",
            "Other costs: Is transport included?",
        ),
        row,
    )
    go(page, "queue")
    s.check(
        "V05 a pending question waits for the owner",
        tag(page) == "Needs evidence"
        and "Waiting for the owner" in lead(page)
        and page.locator(".lead .btn").count() == 0,
        lead(page),
    )

    # Pricing, as the other lender
    sample(page, "review")
    role(page, "grove")
    go(page, "offers")
    s.check(
        "V07 pricing opens with a labelled preview",
        h1(page) == "Set your terms" and "₦2,210,000" in card(page, "What this price means"),
    )
    page.locator("[name=rate]").fill("9")
    means = card(page, "What this price means")
    s.check(
        "V07 preview follows the typed rate",
        has(
            means,
            "₦2,180,000",
            "₦726,666.66",
            "69.57%",
            "Passes with ₦229,999.99",
            "₦20,000 loss",
            "₦30,000",
            "The buyer does not",
        ),
        means,
    )
    page.locator("[name=rate]").fill("12.5")
    s.check(
        "V07 preview explains a rate above the limit",
        "between 1% and 12%" in card(page, "What this price means"),
    )
    page.locator("[name=reason]").fill("Stock plan reviewed")
    page.locator("[name=reviewed]").check()
    page.get_by_role("button", name="Send offer").click()
    s.check(
        "V07 a rate above the limit is refused beside its field",
        "between 1% and 12%" in page.locator(".field:has([name=rate]) .wrong").inner_text(),
    )
    page.locator("[name=rate]").fill("10.5")
    page.locator("[name=reviewed]").uncheck()
    page.get_by_role("button", name="Send offer").click()
    s.check(
        "V07 an offer needs the reviewed tick",
        page.locator(".check .wrong").count() == 1 and h1(page) == "Set your terms",
    )
    page.locator("[name=reviewed]").check()
    page.get_by_role("button", name="Send offer").click()
    page.wait_for_timeout(120)
    s.check(
        "V07 the offer goes live",
        h1(page) == "Your offer is live"
        and has(
            card(page, "Decision record"),
            "Offer",
            "Grove reviewer 01",
            "10.5% flat, ₦2,210,000",
            "Stock plan reviewed",
        ),
    )
    page.locator("[name=rate]").fill("10")
    page.locator("[name=reason]").fill("Lower risk after review")
    page.locator("[name=reviewed]").check()
    page.get_by_role("button", name="Send revised offer").click()
    page.wait_for_timeout(120)
    row = card(page, "Decision record")
    s.check(
        "V07 a revision keeps the earlier decision",
        has(
            row,
            "10.5% flat, ₦2,210,000",
            "Revised offer",
            "10% flat, ₦2,200,000",
            "Lower risk after review",
        )
        and has(card(page, "Revise your price"), "Offer 2"),
        row,
    )
    go(page, "queue")
    s.check(
        "V05 a live offer waits for the buyer",
        tag(page) == "Awaiting buyer" and "₦2,200,000 to repay" in lead(page),
    )
    go(page, "offers")
    page.get_by_text("Withdraw this offer and decline").click()
    page.get_by_role("button", name="Decline and share the reason").click()
    s.check(
        "V07 a decline needs a reason", page.locator(".field:has([name=why]) .wrong").count() == 1
    )
    page.locator("[name=why]").fill("Margin is too thin")
    page.get_by_role("button", name="Decline and share the reason").click()
    page.wait_for_timeout(120)
    s.check(
        "V07 a decline closes this file and records why",
        h1(page) == "You declined this order"
        and has(main(page), "The buyer has your reason", "Margin is too thin", "Revised offer")
        and page.locator("form").count() == 0,
    )
    go(page, "queue")
    s.check(
        "V05 a declined file is closed", tag(page) == "Closed" and "Nothing to do" in lead(page)
    )

    # Privacy between lenders
    sample(page, "offers")
    for who, rival in (
        ("cedar", r"Grove|2,210,000|736,666|10\.5%|84\.51|50,000 loss|₦30,000 less"),
        ("grove", r"Cedar|2,180,000|726,666|\b9% flat|at your 9%|69\.57|20,000 loss"),
    ):
        role(page, who)
        found = []
        for name in LENDER:
            go(page, name)
            found += re.findall(rival, dom(page))
        s.check(f"V07 rival quote is absent from every {who} page and its markup", not found, found)
    s.check(
        "V07 the page says quotes stay private",
        (go(page, "offers"), "other lender’s quote is never shown" in main(page))[1],
    )
    sample(page, "accepted")
    seen = []
    for name in LENDER:
        go(page, name)
        seen += re.findall(r"Wuse|Cedar|2,180,000|2,000,000|10\.5|Decision record", dom(page))
    s.check(
        "V07 acceptance closes the losing lender’s access",
        not seen and h1(page) == "No application to review",
        seen,
    )
    s.check(
        "V07 the empty state explains itself without a name or price",
        has(main(page), "chose another lender or withdrew"),
        main(page),
    )
    load(page, "draft", "grove", "queue")
    s.check(
        "V05 a file never shared shows the same waiting reason",
        has(main(page), "after Operations checks them", "Waiting for the owner"),
    )

    # Release
    load(page, "accepted", "cedar", "queue")
    s.check(
        "V05 acceptance leads to the release",
        tag(page) == "Ready to release" and "Review the release" in lead(page),
    )
    go(page, "releases")
    page.get_by_role("button", name="Release once").click()
    page.locator("#modal[open]").wait_for()
    page.get_by_role("button", name="Go back").click()
    s.check("V07 going back releases nothing", h1(page) == "Ready to release")
    page.locator("[name=reason]").fill("Terms and receipts checked")
    page.get_by_role("button", name="Release once").click()
    page.locator('#modal [data-act="lendpay"]').click()
    page.wait_for_function('!document.querySelector("#modal").open')
    page.wait_for_timeout(80)
    s.check(
        "V07 release happens once and is recorded",
        h1(page) == "Released once"
        and has(card(page, "Decision record"), "Release", "Terms and receipts checked")
        and page.locator("#workspace form").count() == 0,
    )
    go(page, "collections")
    s.check(
        "V07 collections open after release",
        h1(page) == "Payments are on schedule"
        and "Not due yet" in main(page)
        and page.locator("[name=cause]").count() == 0,
    )
    load(page, "accepted", "cedar", "releases")
    page.get_by_text("Decline to fund instead").click()
    page.locator("[name=why]").fill("Supplier changed")
    page.get_by_role("button", name="Decline to fund", exact=True).click()
    page.wait_for_timeout(120)
    s.check(
        "V07 declining to fund returns the case with a reason",
        h1(page) == "Nothing to release yet"
        and (go(page, "offers"), has(main(page), "You declined this order", "Supplier changed"))[1],
    )
    load(page, "changed", "cedar", "evidence")
    s.check(
        "V07 changed inputs are named with both versions",
        has(
            main(page),
            "Inputs changed since your review",
            "You reviewed version 1",
            "now at version 2",
        ),
    )
    go(page, "queue")
    s.check(
        "V05 changed inputs lead back to the evidence",
        tag(page) == "Ready to price" and "Review the change" in lead(page),
    )
    load(page, "answered", "cedar", "evidence")
    s.check(
        "V07 the buyer’s answer sits under the question",
        has(
            card(page, "Notes from the buyer"),
            "What does transport cost?",
            "The buyer answered: Transport is 80,000 naira",
        ),
    )

    # Collections and the 90-day threshold
    load(page, "active", "cedar", "collections")
    s.check(
        "V07 a loan on schedule offers no default",
        h1(page) == "Payments are on schedule" and "default" not in main(page),
    )
    load(page, "nearly", "cedar", "collections")
    s.check(
        "V07 a default is not offered at 89 days",
        has(main(page), "Too early for a default", "89 days late")
        and page.locator("[name=cause]").count() == 0,
    )
    advance(page, 1)
    s.check(
        "V07 a default can be recorded from 90 days",
        has(card(page, "Record a default"), "90 days late")
        and page.locator("[name=reviewed]").count() == 0,
    )
    sample(page, "dispute")
    go(page, "collections")
    s.check(
        "V07 collections warn about the open payment query",
        has(
            main(page),
            "A payment query is open",
            "91 days late",
            "61 days late",
            "₦1,453,333.33",
            "REC-001",
        )
        and "REF-2407" not in dom(page),
    )
    page.locator("[name=cause]").fill("Two payments missed")
    page.get_by_role("button", name="Record a default").click()
    s.check(
        "V07 a default needs the query checked first",
        page.locator(".check .wrong").count() == 1 and h1(page) == "Two missed payments",
    )
    page.locator("[name=reviewed]").check()
    page.get_by_role("button", name="Record a default").click()
    page.wait_for_timeout(120)
    s.check(
        "V07 default leaves the claim open with no loss",
        h1(page) == "Default recorded"
        and has(card(page, "The claim stays open"), "No loss is booked", "₦1,453,333.33")
        and "Two payments missed" in card(page, "Decision record"),
    )
    # The owner changed the figures after the quote. The lender must read them before a release.
    load(page, "taken", "cedar", "releases")
    t = main(page)
    f = page.locator('form[data-form="lendrelease"]')
    s.check(
        "V07 a release after new figures asks for a new review and starts with an empty reason",
        has(
            t,
            "The buyer changed the figures after your review.",
            "I have reviewed the order and receipts, input version 2.",
        )
        and f.locator("[name=reason]").input_value() == "",
        t,
    )
    f.locator("[name=reason]").fill("Read the new figures")
    f.locator("[type=submit]").click()
    page.wait_for_timeout(80)
    s.check(
        "V07 the new review cannot be skipped",
        page.locator(".check .wrong").inner_text() == "Tick this box to continue.",
    )
    load(page, "offers", "cedar", "offers")
    page.fill("#f-rate", "11")
    page.wait_for_timeout(850)
    s.check(
        "V10 a changed price is announced once",
        re.fullmatch(
            r"₦2,220,000 to repay\. Payment ceiling: .+\.",
            page.locator("#lend-say").inner_text().replace("\u00a0", " "),
        ),
        page.locator("#lend-say").inner_text(),
    )
    load(page, "dispute", "cedar", "collections")
    s.check(
        "V08 a payment query is described without taking a side",
        has(
            main(page),
            "The buyer has asked about a payment and Operations is checking it.",
            "I have checked the open payment query with Operations.",
        ),
        main(page),
    )
    load(page, "full", "fund", "capital")
    t = main(page)
    go(page, "exposure")
    s.check(
        "V08 a fully recovered loan has no open claim",
        "fully recovered" in t.lower()
        and "Nothing is owed now." in t
        and "claim open" not in t.lower()
        and "still claimed" not in main(page),
        t,
    )
    load(page, "written", "cedar", "collections")
    s.check(
        "V07 a write-off leaves the claim open",
        h1(page) == "Written off, still owed"
        and has(
            card(page, "The claim stays open"), "₦1,333,333.33", "not the debt", "₦1,453,333.33"
        ),
    )
    load(page, "settled", "cedar", "queue")
    s.check(
        "V05 a repaid loan is closed", tag(page) == "Closed" and h1(page) == "This loan is repaid"
    )

    # Treasury
    load(page, "late", "fund", "capital")
    s.check(
        "V05 V08 treasury leads with the age of the loan",
        h1(page) == "One loan is 91 days overdue"
        and has(main(page), "₦10,000,000 ceiling", "₦8,666,666.67 available", "₦0 reserved"),
    )
    s.check(
        "V08 lead separates overdue principal from default",
        has(
            lead(page).upper(),
            "OVERDUE PRINCIPAL",
            "NO DEFAULT RECORDED",
            "₦1,333,333.33",
            "TWO MISSED PAYMENTS TOTAL ₦1,453,333.33 INCLUDING UNPAID INTEREST.",
        )
        and "Inspect exposure" in lead(page),
        lead(page),
    )
    got = re.findall(
        r"(Interest over full term|Interest collected|Lender fee expense|Defaulted principal|Principal written off)\s+(₦[\d,.]+)",
        card(page, "What has been received?"),
    )
    s.check(
        "V08 receipts table matches the sample",
        [v for _, v in got] == ["₦180,000", "₦60,000", "₦30,000", "₦0", "₦0"],
        got,
    )
    s.check(
        "V08 unpaid amounts keep their own dates",
        has(
            card(page, "Age of unpaid amounts"),
            "2 Mar 2027 · 91 days late",
            "₦726,666.67",
            "1 Apr 2027 · 61 days late",
            "₦726,666.66",
            "₦1,453,333.33",
        ),
    )
    go(page, "exposure")
    s.check(
        "V08 exposure gives the share in text and the balance steps",
        has(
            card(page, "Share of the ceiling in use"),
            "13.33%",
            "−₦2,000,000",
            "₦666,666.67",
            "₦8,666,666.67",
        )
        and "13.33% out" in page.locator(".fund-bar").get_attribute("aria-label"),
    )
    s.check(
        "V08 overdue principal and interest are separate",
        has(card(page, "Exposure now"), "₦1,333,333.33", "₦120,000")
        and has(card(page, "Age of each unpaid amount"), "91 days late", "₦60,000", "₦666,666.66"),
    )
    go(page, "receipts")
    s.check(
        "V08 receipts split interest and principal",
        has(card(page, "Gross receipts"), "₦726,666.67", "₦60,000", "₦666,666.67")
        and has(
            card(page, "Margin before funding costs"),
            "₦30,000",
            "not profit or an investment result",
        ),
    )
    expected = {
        "late": ["₦1,453,333.33", "₦0", "₦1,333,333.33", "₦1,453,333.33"],
        "default": ["₦1,453,333.33", "₦1,333,333.33", "₦1,333,333.33", "₦1,453,333.33"],
        "written": ["₦1,453,333.33", "₦0", "₦0", "₦1,453,333.33"],
        "recovered": ["₦1,353,333.33", "₦0", "₦0", "₦1,353,333.33"],
    }
    titles = {
        "late": "No loss is booked",
        "default": "One default, no loss booked",
        "written": "One loan is written off",
        "recovered": "One loan is written off",
    }
    for state, figures in expected.items():
        load(page, state, "fund", "losses")
        now = four(page)
        s.check(
            f"V08 overdue, default, book value and claim stay separate: {state}",
            now == figures and h1(page) == titles[state],
            (h1(page), now),
        )
        s.check(
            f"V08 recovery receipts appear only when recorded: {state}",
            ("Recorded receipts" in main(page)) == (state == "recovered"),
        )
    s.check(
        "V08 the recovery splits into ₦60,000 interest and ₦40,000 principal",
        re.search(r"2 Mar 2027\s+₦60,000\s+₦40,000\s+₦100,000", card(page, "Recorded receipts"))
        and has(card(page, "Loss and recovery"), "₦1,333,333.33", "−₦40,000", "₦1,293,333.33"),
        card(page, "Recorded receipts"),
    )
    go(page, "receipts")
    s.check(
        "V08 margin counts the loss that is not recovered",
        "−₦1,203,333.33" in card(page, "Margin before funding costs"),
    )
    for state, title, words in (
        ("draft", "No capital is deployed", ("₦10,000,000", "Nothing deployed")),
        ("accepted", "Capital is reserved", ("₦2,000,000", "Waiting for the lender")),
        ("active", "One loan is on schedule", ("₦1,333,333.33", "₦726,666.67 on 2 Mar 2027")),
        ("default", "One loan is in default", ("₦1,333,333.33", "Review the default")),
        ("written", "One loan is written off", ("book value is ₦0", "Review the loss")),
        ("settled", "One loan is repaid", ("₦2,000,000", "See the receipts")),
    ):
        load(page, state, "fund", "capital")
        actions = page.locator(".lead .btn").count(), page.locator(".lead .waiting").count()
        s.check(
            f"V05 treasury has one next step when {state}",
            h1(page) == title
            and has(lead(page).replace("NOTHING DEPLOYED", "Nothing deployed"), *words)
            and sum(actions) == 1,
            (h1(page), lead(page)),
        )
    names, offers = [], []
    for state in ("dispute", "recovered", "accepted"):
        load(page, state, "fund", "capital")
        for name in FUND:
            go(page, name)
            names += re.findall(
                r"Wuse|Ada\b|Okoro|Cedar|Grove|REF-|REC-|DEMO-|missing from my history|I made a sample",
                dom(page),
            )
            offers += re.findall(
                r"(?i)default risk|\byields?\b|\breturns?\b|\binvest\b|principal at|—", main(page)
            )
            if name == "exposure" and state == "dispute":
                s.check(
                    "V08 an open query is a number only",
                    re.search(r"Open payment queries\s+1\b", card(page, "Exposure now")),
                )
    s.check("V08 treasury shows no name, reference or query text", not names, names)
    s.check("V08 treasury copy invites no investment", not offers, offers)
    s.check(
        "V08 evidence links reach the four research pages",
        (
            go(page, "evidence"),
            all(
                page.locator(f'#workspace a[href="#/app/{x}"]').count()
                for x in ("lab", "facilities", "routes", "decisions")
            ),
        )[1],
    )

    # Every page at every width, with the largest amounts and unbroken text the rules allow
    faults, small = [], []
    for state, who in (
        ("late", "cedar"),
        ("answered", "cedar"),
        ("big", "cedar"),
        ("recovered", "fund"),
        ("accepted", "fund"),
        ("accepted", "grove"),
    ):
        load(page, state, who, "queue" if who != "fund" else "capital")
        for name in FUND if who == "fund" else LENDER:
            go(page, name)
            page.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
            for width in (*WIDTHS, 640, 900, 1024):
                page.set_viewport_size({"width": width, "height": 900})
                cut = page.evaluate(
                    "[...document.querySelectorAll('.card,.lead,.notice')].filter(x => x.scrollWidth > x.clientWidth + 1).length"
                )
                if overflow(page) > 0 or cut:
                    faults.append((state, who, name, width))
            small += page.evaluate(
                "[...document.querySelectorAll('#workspace :is(a,button,select,textarea,input:not([type=checkbox]))')].filter(x => x.getBoundingClientRect().height < 44).map(x => x.textContent.trim())"
            )
            if page.locator("#root h1").count() != 1:
                faults.append((state, who, name, "h1"))
    s.check("V05 V07 V08 nothing is cut or scrolls sideways from 320 to 1440", not faults, faults)
    s.check("V07 V08 controls are at least 44px tall", not small, small)
    missing = []
    for who, first, pages in (("cedar", "queue", LENDER), ("fund", "capital", FUND)):
        load(page, "late", who, first)
        for name in pages:
            go(page, name)
            page.locator('[data-act="help"]:visible').first.click()
            page.locator("#modal[open]").wait_for()
            if "one part of the sample case" in page.locator("#modal").inner_text():
                missing.append(name)
            page.keyboard.press("Escape")
    s.check("V05 every page has its own help", not missing, missing)
    s.check("No script errors", not page.problems, page.problems)
    s.check("No outside requests", not page.sent, page.sent)
s.done()
