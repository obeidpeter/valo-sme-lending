"""Business owner screens: V02, V05, V06, V11 and V12 through the interface.
Some states need a lender or Operations to act first. seeded() builds those with the real engine rules in Node and
opens them as a saved example, so this file never depends on the lender or operations screens."""

import json
import re
import shutil
import subprocess
from os import getenv

from common import (
    ROOT,
    WIDTHS,
    Suite,
    chromium,
    enter,
    go,
    h1,
    open_demo,
    overflow,
    sample,
    shot,
)

NODE = getenv("NODE_BIN") or shutil.which("node") or "/opt/node24/bin/node"
BUILD = """
import {{seed,change}} from {}
// Operations acts as its first handler, unless a step names the other one. The seat means nothing for the other roles.
const e=(s,a,action,x={{}})=>change(s,a,{{action,...x}},null,0)
// The third item is the Operations handler who acts: none for Operations · 01, 1 for Operations · 02.
const ops=(s,...steps)=>steps.reduce((s,[action,x,seat=0])=>change(s,'ops',{{action,id:0,...x}},null,seat),s)
const apply={{purpose:'Restock household goods',amount:2e8,selected:['cedar','grove'],consent:true,sales:224000000,costs:8000000,saleDay:45}}
const cedar=()=>e(seed('review'),'cedar','offer',{{bps:900,reason:'Stock cycle reviewed.'}})
const no=(s,k,reason)=>e(s,k,'decline',{{reason}})
const states={{
 verification:()=>e(seed('draft'),'sme','apply',apply),
 returned:()=>e(e(seed('draft'),'sme','apply',apply),'ops','return',{{reason:'The shop code does not match.'}}),
 question:()=>e(seed('review'),'cedar','request',{{reason:'Which supplier will you use?'}}),
 one:cedar,
 onedeclined:()=>no(cedar(),'grove','The margin is too thin.'),
 tie:()=>e(seed('offers'),'grove','offer',{{bps:900,reason:'Matched after a second review.'}}),
 revised:()=>e(seed('offers'),'grove','offer',{{bps:850,reason:'Lowered after a second review.'}}),
 declined:()=>no(no(seed('offers'),'cedar','The stock margin is too thin.'),'grove','The first payment falls before sales arrive.'),
 paused:()=>e(seed('offers'),'ops','access',{{user:'cedar',pause:true}}),
 pausedboth:()=>e(e(seed('offers'),'ops','access',{{user:'cedar',pause:true}}),'ops','access',{{user:'grove',pause:true}}),
 unasked:()=>e(seed('review'),'ops','access',{{user:'cedar',pause:true}}),
 nofigures:()=>e(e(e(e(seed('draft'),'sme','apply',{{...apply,sales:undefined,costs:undefined,saleDay:undefined}}),'ops','verify',{{verified:true}}),'cedar','offer',{{bps:900,reason:'Stock cycle reviewed.'}}),'grove','offer',{{bps:1050,reason:'Inventory plan reviewed.'}}),
 heldrelease:()=>e(seed('accepted'),'ops','access',{{user:'cedar',pause:true}}),
 defaulted:()=>e(seed('late'),'cedar','default',{{reason:'No reply after two reminders.'}}),
 recovered:()=>e(states.defaulted(),'sme','payment',{{ref:'REC-099',amount:145333333}}),
 reopened:()=>e(states.resolved(),'sme','reopen',{{id:0,text:'Please look again.'}}),
 answered:()=>ops(seed('dispute'),['acknowledge'],['assign',{{owner:'Operations · 01'}}],['respond',{{answer:'We are checking the sample reference.'}}]),
 resolved:()=>ops(seed('dispute'),['acknowledge'],['assign',{{owner:'Operations · 01'}}],['investigate',{{step:'journal'}}],['investigate',{{step:'receipt'}}],['investigate',{{step:'second'}},1],['resolve',{{outcome:'unmatched',answer:'No entry uses REF-2407.'}}])
}}
const stages=['new','draft','review','offers','accepted','active','late','dispute','settled']
console.log(JSON.stringify(Object.fromEntries([...stages.map(k=>[k,seed(k)]),...Object.entries(states).map(([k,f])=>[k,f()])])))
""".format(json.dumps((ROOT / "engine.mjs").as_uri()))
STATES = json.loads(
    subprocess.run(
        [NODE, "--input-type=module", "-e", BUILD], capture_output=True, text=True, check=True
    ).stdout
)
# A price comparison. It may appear only when two live quotes have different totals.
ADVICE = re.compile(r"₦[\d,.]+ (less|lower)|lower total|sav(e|ing) ₦", re.IGNORECASE)
pages = []


def seeded(b, name, path, width=1440, height=1000):
    """Opens a saved example as the owner. The loaded page writes the seed, then reloads into it.
    Seeding from an init script is unreliable: Chromium sometimes drops that tab's storage on a later reload."""
    page = open_demo(b, width, height)
    pages.append(page)
    doc = {
        "format": 3,
        "slots": {"tour": {"rev": 1, "profile": {"stage": "offers"}, "full": STATES[name]}},
    }
    page.evaluate(
        """([doc, path]) => { sessionStorage.setItem('valo-demo-3', doc); sessionStorage.setItem('valo-visit', '{"role":"sme","slot":"tour"}'); history.replaceState(null, '', '#/app/' + path) }""",
        [json.dumps(doc), path],
    )
    page.reload()
    page.locator("#workspace h1").wait_for()
    return page


def text(page, where="#workspace"):
    return re.sub(r"\s+", " ", page.locator(where).first.inner_text())


def rows(page, caption):
    """Table rows as lists of cell text."""
    t = page.locator("table", has=page.locator("caption", has_text=caption)).first
    return t.evaluate(
        "t=>[...t.querySelectorAll('tbody tr,tfoot tr')].map(r=>[...r.children].map(c=>c.innerText.trim()))"
    )


def press(page, act):
    page.locator(f'[data-act="{act}"]:visible').first.click()
    page.wait_for_timeout(60)


def submit(page, name):
    page.locator(f'form[data-form="{name}"] [type=submit]').click()
    page.wait_for_timeout(120)


def saved(page):
    return page.evaluate("()=>JSON.parse(sessionStorage.getItem('valo-demo-3')).slots.tour.full")


def focus(page):
    return page.evaluate("document.activeElement.tagName+'#'+document.activeElement.id")


def close(page):
    page.context.close()


def quotes(s, b):
    p = seeded(b, "offers", "loan")
    t = text(p)
    s.check(
        "V02 both quotes show the full terms",
        all(
            x in t
            for x in [
                "₦2,000,000",
                "₦180,000",
                "₦210,000",
                "₦2,180,000",
                "₦2,210,000",
                "69.57%",
                "84.51%",
                "Borrower fees ₦0",
                "31 Jan 2027 ₦726,666.67",
                "1 Apr 2027 ₦736,666.66",
            ]
        ),
        t,
    )
    s.check(
        "V02 two different totals show one price difference",
        "Cedar’s total is ₦30,000 lower than Grove’s" in t and "not advice to borrow" in t,
    )
    r = rows(p, "What this order earns")
    s.check(
        "V02 profit, break-even and mark-up for each quote",
        r[0] == ["Profit or loss", "₦20,000 loss", "₦50,000 loss"]
        and r[1][1:] == ["₦2,260,000", "₦2,290,000"]
        and r[2][1:] == ["13.0%", "14.5%"],
        r,
    )
    s.check(
        "V02 a day-45 sale arrives after the first payment",
        "Sales from this order arrive after the 31 Jan payment" in t
        and r[3][1] == "Before sales arrive"
        and r[5][1] == "₦20,000 short",
        r,
    )
    before = p.url
    p.fill("#f-sales", "2,400,000")
    p.fill("#f-saleDay", "20")
    r = rows(p, "What this order earns")
    s.check(
        "V02 the profit panel updates while typing",
        r[0][1:] == ["₦140,000 profit", "₦110,000 profit"]
        and r[3][1] == "Covered by sales"
        and "arrive after" not in text(p, "#own-out0")
        and p.url == before,
        r,
    )
    p.fill("#f-saleDay", "400")
    submit(p, "ownEstimate")
    s.check(
        "V02 a wrong sale day is explained beside the field",
        "Choose a day from 1 to 180." in text(p, "#e-saleDay") and focus(p) == "INPUT#f-saleDay",
    )
    p.fill("#f-saleDay", "45")
    p.fill("#f-sales", "2240000")
    p.fill("#f-costs", "90,000")
    submit(p, "ownEstimate")
    p.reload()
    p.wait_for_selector("#f-costs")
    s.check(
        "V02 saved assumptions survive a reload",
        p.input_value("#f-costs") == "90,000"
        and rows(p, "What this order earns")[0][1] == "₦30,000 loss",
        [p.input_value("#f-costs"), saved(p)["case"]["order"], text(p, "#own-out0")],
    )

    press(p, "ownReview:cedar")
    d = text(p, "#modal")
    s.check(
        "V02 the review shows terms, version and loss before acceptance",
        all(
            x in d
            for x in [
                "₦2,180,000",
                "69.57%",
                "31 Jan 2027",
                "Version 1, reference Cedar-4",
                "This order loses ₦30,000",
                "₦2,270,000 to break even",
            ]
        ),
        d,
    )
    submit(p, "ownAccept:cedar:4")
    s.check(
        "V02 acceptance needs an explicit tick",
        "Tick this box to continue." in text(p, "#modal") and "chosen" not in saved(p)["case"],
    )
    p.check("#modal [name=confirm]")
    s.check("V02 the button names the lender", "Accept Cedar’s offer" in text(p, "#modal form"))
    submit(p, "ownAccept:cedar:4")
    s.check(
        "V02 acceptance waits for the lender",
        h1(p) == "You accepted Cedar’s offer"
        and saved(p)["case"]["chosen"] == "cedar"
        and focus(p).startswith("H1"),
        focus(p),
    )
    press(p, "ownSure:cancel")
    submit(p, "ownSure:cancel")
    s.check(
        "V02 acceptance can be cancelled before release",
        h1(p) == "Compare both quotes" and "chosen" not in saved(p)["case"],
    )
    press(p, "ownSure:order")
    s.check(
        "V02 withdrawing asks first",
        saved(p)["case"] is not None and "Withdraw the order?" in text(p, "#modal"),
    )
    submit(p, "ownSure:order")
    s.check("V02 withdrawing ends sharing", saved(p)["case"] is None and saved(p)["selected"] == [])
    close(p)

    def variant(name, title, words, review, label):
        p = seeded(b, name, "loan")
        t = text(p)
        go(p, "order")
        home = text(p)
        n = len(re.findall(r"Review (?:Cedar|Grove)’s offer", t))
        s.check(
            label,
            title in t
            and all(w in t for w in words)
            and n == review
            and not ADVICE.search(t)
            and not ADVICE.search(home),
            [n, ADVICE.findall(t + home), t],
        )
        close(p)

    variant(
        "review",
        "Waiting for a quote",
        ["No reply yet", "Cedar has your file"],
        0,
        "V02 no reply: waiting, no comparison",
    )
    variant(
        "one",
        "One quote is available",
        ["Grove: no reply yet", "₦2,180,000"],
        1,
        "V02 one quote: shown alone, no saving",
    )
    variant(
        "onedeclined",
        "One quote is available",
        ["Grove: declined", "The margin is too thin."],
        1,
        "V02 one quote and one decline: no saving",
    )
    variant(
        "tie",
        "Both quotes cost the same in total",
        ["₦2,180,000"],
        2,
        "V02 tie: neutral words, neither favoured",
    )
    variant(
        "declined",
        "No offers this time",
        [
            "The stock margin is too thin.",
            "The first payment falls before sales arrive.",
            "Change the order",
            "Withdraw the order",
        ],
        0,
        "V02 two declines: both reasons and a way forward",
    )
    variant(
        "paused",
        "One quote is available",
        ["On hold", "You cannot accept this quote", "Cedar: on hold"],
        1,
        "V02 pause: held quote cannot be chosen, no saving",
    )
    variant(
        "pausedboth",
        "Your quotes are on hold",
        ["On hold"],
        0,
        "V02 both paused: nothing to choose",
    )
    variant(
        "unasked",
        "Waiting for a quote",
        ["On hold", "Cedar is paused, so it cannot reply for now.", "Grove has your file"],
        0,
        "V02 a lender paused before quoting is shown on hold",
    )
    p = seeded(b, "heldrelease", "loan")
    t = text(p)
    s.check(
        "V02 a pause after acceptance says the release is on hold",
        "The release is on hold while Cedar is paused." in t
        and "must release" not in t
        and "Cancel my acceptance" in t,
        t,
    )
    close(p)
    p = seeded(b, "revised", "loan")
    t = text(p)
    s.check(
        "V02 a revision shows the old and new total",
        "Grove changed this quote. The total was ₦2,210,000. It is now ₦2,170,000." in t
        and "Grove’s total is ₦10,000 lower" in t,
        t,
    )
    press(p, "ownReview:grove")
    s.check(
        "V02 the review repeats the revision",
        "It is now ₦2,170,000" in text(p, "#modal") and "Version 2" in text(p, "#modal"),
    )
    close(p)
    p = seeded(b, "question", "loan")
    p.fill("[name=text-cedar]", "Sample Wholesale & Sons")
    submit(p, "ownReply:cedar")
    s.check(
        "V02 a lender question gets a reply",
        saved(p)["case"]["notes"][0]["text"] == "Sample Wholesale & Sons"
        and "asks:" not in text(p),
    )
    close(p)
    p = seeded(b, "declined", "loan")
    press(p, "ownSure:apply")
    submit(p, "ownSure:apply")
    s.check(
        "V02 changing a declined order keeps its figures",
        "/apply" in p.url
        and p.input_value("#f-amount") == "2,000,000"
        and p.input_value("#f-sales") == "2,240,000",
    )
    close(p)


def answer(s, b):
    """The offers page answers its main question before the quotes, and a phone can compare both prices."""
    look = """() => {
      const at = e => e && Math.round(e.getBoundingClientRect().top + scrollY)
      const box = document.querySelector('.own-answer')
      const note = box.querySelector('.notice')
      const table = box.querySelector('.own-side')
      const shown = !!table && getComputedStyle(table).display !== 'none'
      const cards = [...document.querySelectorAll('.own-quotes > .card')].map(c => c.getBoundingClientRect())
      return {
        note: at(note),
        end: Math.round(note.getBoundingClientRect().bottom + scrollY),
        quotes: at(document.querySelector('.own-quotes')),
        tool: at(document.querySelector('#own-figures')),
        beside: cards[0].right <= cards[1].left && Math.abs(cards[0].top - cards[1].top) < 2,
        shown,
        rows: shown ? [...table.querySelectorAll('tbody tr')].map(r => {
          const [x, y] = [...r.querySelectorAll('td')].map(c => c.getBoundingClientRect())
          return [Math.abs(x.top - y.top) < 2 && x.right <= y.left, ...[...r.children].map(c => c.innerText.replace(/\\s+/g, ' ').trim())]
        }) : [],
      }
    }"""
    prices = [
        [True, "Total to repay", "₦2,180,000", "₦2,210,000"],
        [True, "90-day flat charge", "₦180,000 9%", "₦210,000 10.5%"],
        [True, "Effective annual cost", "69.57%", "84.51%"],
    ]
    late, apart = [], []
    for w, h in ((320, 640), (390, 844), (768, 1024), (899, 900), (900, 900), (1440, 900)):
        p = seeded(b, "offers", "loan", w, h)
        g = p.evaluate(look)
        words = text(p, ".own-answer")
        # The answer comes first, and a usual phone and a laptop show all of it without scrolling.
        if not (
            g["note"] < g["quotes"] < g["tool"]
            and g["note"] < h
            and (w == 320 or g["end"] <= h)
            and "Cedar: ₦20,000 loss. Grove: ₦50,000 loss." in words
            and "arrive after the 31 Jan payment" in words
            and "sales ₦2,240,000, other costs ₦80,000, sales arrive on day 45" in words
        ):
            late.append((w, g, words))
        # Either the two cards stand side by side, or the two-column table does that job.
        if g["beside"] == g["shown"] or (g["shown"] and g["rows"] != prices) or overflow(p) > 0:
            apart.append((w, g["beside"], g["shown"], g["rows"], overflow(p)))
        if w == 390:
            t = p.get_by_role("table", name="Both quotes side by side")
            s.check(
                "V02 the two-column price table is still a table to a screen reader",
                t.count() == 1
                and t.get_by_role("columnheader").all_inner_texts() == ["Figure", "Cedar", "Grove"]
                and t.get_by_role("rowheader").count() == 3
                and t.get_by_role("cell").count() == 6,
                [t.count(), t.get_by_role("columnheader").all_inner_texts()],
            )
            tree = json.dumps(
                p.context.new_cdp_session(p).send("Accessibility.getFullAXTree")["nodes"]
            )
            s.check(
                "V02 the browser itself reports that table, its rows and its cells",
                all(
                    f'"value": "{r}"' in tree for r in ("table", "row", "columnheader", "rowheader")
                )
                and tree.count('"value": "rowheader"') >= 3,
            )
        close(p)
    s.check(
        "V02 the offers page answers “Will this order pay off?” before the quotes", not late, late
    )
    s.check("V02 both prices can be compared side by side at every width", not apart, apart)

    # The button brings the form into view without redrawing the page, so typed figures stay.
    p = seeded(b, "offers", "loan", 390, 844)
    before = p.url
    press(p, "ownFigures")
    p.wait_for_timeout(250)
    seen = "(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })(document.querySelector('#own-figures'))"
    s.check(
        "V02 “Test other figures” opens the form and moves focus to its heading",
        p.evaluate(seen) and focus(p) == "H2#own-figures" and p.url == before,
        [p.evaluate(seen), focus(p), p.url],
    )
    p.fill("#f-sales", "2,400,000")
    p.evaluate("scrollTo(0, 0)")
    press(p, "ownFigures")
    p.wait_for_timeout(250)
    s.check(
        "V02 pressing it again keeps the figures typed so far",
        p.input_value("#f-sales") == "2,400,000"
        and p.evaluate(seen)
        and "Cedar: ₦140,000 profit." in text(p, "#own-out0")
        and "Cedar: ₦20,000 loss." in text(p, ".own-answer"),
        [p.input_value("#f-sales"), text(p, "#own-out0")],
    )
    submit(p, "ownEstimate")
    words = text(p, ".own-answer")
    s.check(
        "V02 saving new figures changes the answer at the top",
        "Cedar: ₦140,000 profit. Grove: ₦110,000 profit." in words
        and "sales ₦2,400,000" in words
        and "loss" not in words,
        words,
    )
    # The first page links straight to the form.
    go(p, "order")
    p.locator("#workspace a", has_text="Change the assumptions").click()
    p.wait_for_timeout(300)
    s.check(
        "V02 “Change the assumptions” lands on the form, not at the top of the page",
        p.url.endswith("#/app/loan/figures")
        and p.evaluate(seen)
        and focus(p) == "H2#own-figures"
        and p.evaluate("scrollY") > 600
        and p.locator('[aria-current="page"]').first.text_content().strip() == "My loan",
        [p.url, p.evaluate(seen), focus(p), p.evaluate("scrollY")],
    )
    close(p)

    def said(name, want, without=(), table=False):
        p = seeded(b, name, "loan", 390, 844)
        box = p.locator(".own-answer")
        words = text(p, ".own-answer") if box.count() else ""
        ok = (
            all(x in words for x in want)
            and not any(x in words for x in without)
            and not ADVICE.search(words)
            and p.locator(".own-side:visible").count() == (1 if table else 0)
        )
        close(p)
        return ok, words

    cases = {
        "tie": (["Cedar: ₦20,000 loss. Grove: ₦20,000 loss."], [], True),
        "revised": (["Grove: ₦10,000 loss. Cedar: ₦20,000 loss."], [], True),
        "one": (["Cedar: ₦20,000 loss."], ["Grove"], False),
        "onedeclined": (["Cedar: ₦20,000 loss."], ["Grove"], False),
        "paused": (["Grove: ₦50,000 loss."], ["Cedar"], False),
        "review": (["₦160,000 profit before any lender’s charge."], ["Cedar", "Grove"], False),
        # With every quote on hold the answer is still worked out on the quotes, and says nobody can accept them.
        "pausedboth": (
            [
                "Cedar: ₦20,000 loss. Grove: ₦50,000 loss.",
                "Both quotes are on hold, so you cannot accept either for now.",
            ],
            ["before any lender’s charge"],
            True,
        ),
        "nofigures": (["Add the sales you expect.", "Add your figures"], ["loss", "profit"], True),
    }
    odd = {k: v for k, v in ((k, said(k, *c)) for k, c in cases.items()) if not v[0]}
    s.check("V02 the answer names each live quote and never a choice, in every state", not odd, odd)
    # A quote on hold keeps its result beside its total and its dates. Nothing on the page offers to accept it.
    p = seeded(b, "pausedboth", "loan", 390, 844)
    cards = [re.sub(r"\s+", " ", x) for x in p.locator(".own-quotes > *").all_inner_texts()]
    held = [
        all(x in c for x in ["On hold", "You cannot accept this quote", "Total to repay", "Pay on"])
        and f"On your figures: {loss}" in c
        for c, loss in zip(cards, ["₦20,000 loss", "₦50,000 loss"], strict=False)
    ]
    s.check(
        "V02 a quote on hold keeps its total, its dates and its projected loss together",
        held == [True, True]
        and not re.search(r"Review (Cedar|Grove)’s offer", text(p))
        and "Cedar: ₦20,000 loss. Grove: ₦50,000 loss." in text(p, "#own-out0")
        and "before any lender" not in text(p),
        [held, cards, text(p, "#own-out0")],
    )
    p.fill("#f-sales", "2,400,000")
    s.check(
        "V02 typing other figures there still answers for the quotes on hold",
        "Cedar: ₦140,000 profit. Grove: ₦110,000 profit." in text(p, "#own-out0")
        and "Both quotes are on hold" in text(p, "#own-out0"),
        text(p, "#own-out0"),
    )
    go(p, "order")
    home = text(p)
    s.check(
        "V02 the home page works the result out on a quote on hold and says so",
        "After Cedar’s charge, on hold" in home
        and "₦20,000 loss" in home
        and "Before any lender’s charge" not in home
        and "Active quotes 0" in home,
        home,
    )
    close(p)
    p = seeded(b, "paused", "loan", 390, 844)
    cedar = next(c for c in p.locator(".own-quotes > *").all_inner_texts() if "Cedar" in c)
    s.check(
        "V02 beside an open quote, the one on hold still shows its own result",
        "On your figures: ₦20,000 loss" in re.sub(r"\s+", " ", cedar)
        and "Review Cedar" not in cedar
        and "Cedar" not in text(p, ".own-answer"),
        cedar,
    )
    close(p)
    p = seeded(b, "declined", "loan", 390, 844)
    s.check(
        "V02 two declines leave no answer about quotes that do not exist",
        p.locator(".own-answer").count() == 0 and p.locator("#own-figures").count() == 0,
    )
    close(p)
    p = seeded(b, "nofigures", "loan", 390, 844)
    t = text(p)
    s.check(
        "V02 without saved figures no loss is claimed anywhere on the page",
        "loss" not in t and "On your figures" not in t and "Enter the sales you expect." in t,
        t,
    )
    p.fill("#f-sales", "2,400,000")
    s.check(
        "V02 typing figures there shows the result at once",
        "Cedar: ₦220,000 profit." in text(p, "#own-out0"),
        text(p, "#own-out0"),
    )
    close(p)


def homes(s, b):
    want = {
        "new": ("Set up a sample shop", "profile"),
        "draft": ("Start your stock order", "apply"),
        "verification": ("Your order is being checked", None),
        "returned": ("Start your stock order", "apply"),
        "review": ("Waiting for a quote", None),
        "question": ("Cedar Finance needs more detail", "loan"),
        "offers": ("Which offer suits this order?", "loan"),
        "tie": ("Two quotes cost the same", "loan"),
        "declined": ("No offers this time", "loan"),
        "pausedboth": ("Your quotes are on hold", None),
        "accepted": ("Waiting for the release", None),
        "active": ("Next payment on 2 Mar 2027", "payments"),
        "late": ("Two missed payments", "payments"),
        "defaulted": ("The lender recorded a default", "payments"),
        "settled": ("This order is paid in full", "payments"),
    }
    bad = []
    for k, (title, to) in want.items():
        p = seeded(b, k, "order")
        links = p.locator(".lead .do a.btn")
        waits = p.locator(".lead .waiting").count()
        ok = (
            h1(p) == title
            and p.locator(".lead").count() == 1
            and links.count() + waits == 1
            and (links.first.get_attribute("href") == "#/app/" + to if to else waits == 1)
        )
        # The next step opens a page that belongs to this state, with focus on its heading.
        if ok and to:
            links.first.click()
            p.wait_for_timeout(80)
            ok = p.url.endswith(to) and focus(p).startswith("H1")
        if not ok or "undefined" in text(p) or "NaN" in text(p):
            bad.append([k, h1(p)])
        close(p)
    s.check("V05 every owner state has one next action or one waiting reason", not bad, bad)
    p = seeded(b, "returned", "order")
    s.check("V05 a returned order says what to fix", "The shop code does not match." in text(p))
    close(p)
    p = seeded(b, "answered", "order")
    s.check("V12 an answered query appears on the home page", "Ticket 007 is answered." in text(p))
    go(p, "support")
    s.check("V12 an answered query shows no reply date", "Reply due" not in text(p), text(p))
    close(p)
    p = seeded(b, "reopened", "order")
    s.check(
        "V12 a reopened query no longer shows the old outcome",
        "was not matched as you reported it" not in text(p),
        text(p),
    )
    close(p)
    c = b.new_context(viewport={"width": 390, "height": 780})
    p = open_demo(b, context=c)
    enter(p)
    go(p, "loan")
    low = []
    for y in (0, 400, 900, 1600):
        p.evaluate("y=>scrollTo(0,y)", y)
        p.wait_for_timeout(60)
        low.append(
            p.evaluate(
                "['.pill','.when','.who'].every(q=>{const r=document.querySelector('.bar '+q).getBoundingClientRect(),e=document.elementFromPoint(r.x+4,r.y+r.height/2);return r.top>=0&&r.bottom<innerHeight&&e?.closest('.bar')})"
            )
        )
    s.check(
        "V01 the demo label, role and date stay in view while a phone page scrolls", all(low), low
    )
    p.context.close()
    p = seeded(b, "recovered", "loan")
    s.check(
        "V08 a default that was paid in full says so",
        "You have since paid it in full." in text(p) and "You still owe" not in text(p),
        text(p),
    )
    close(p)
    p = seeded(b, "late", "order")
    t = text(p)
    s.check(
        "V05 the late home page names each missed payment",
        all(x in t for x in ["₦1,453,333.33", "91 days late", "61 days late"])
        and p.locator("text=Query this payment").count() == 2,
    )
    close(p)


def statement(s, b):
    p = open_demo(b)
    pages.append(p)
    enter(p)
    go(p, "cash")
    t = text(p)
    url = p.url
    s.check(
        "V06 receipts are named as adjusted and unverified",
        "Median adjusted receipts" in t
        and "₦5,150,000" in t
        and "Unverified" in t
        and "verified sales" not in t.lower(),
    )
    f, v = text(p, "#own-figures"), text(p, "#own-verdict")
    s.check(
        "V06 10% fall: ₦956,666.66 ceiling and ₦229,999.99 inside",
        all(
            x in f for x in ["₦4,635,000", "₦3,200,000", "₦1,435,000", "₦956,666.66", "₦726,666.67"]
        )
        and "₦229,999.99 inside the ceiling" in v,
        f + v,
    )
    p.locator('[data-act="ownShock:10"]').focus()
    p.keyboard.press("Tab")
    p.keyboard.press("Enter")
    f, v = text(p, "#own-figures"), text(p, "#own-verdict")
    s.check(
        "V06 20% fall by keyboard: ₦613,333.33 ceiling and ₦113,333.34 short",
        all(x in f for x in ["₦4,120,000", "₦3,200,000", "₦920,000", "₦613,333.33"])
        and "₦113,333.34 short on 31 Jan 2027" in v,
        f + v,
    )
    s.check(
        "V06 the switch stays on the page and shows its state",
        p.url == url
        and p.locator('[data-act="ownShock:20"]').get_attribute("aria-pressed") == "true"
        and "Costs and existing debt stay the same" in t,
    )
    s.check(
        "V06 a shortfall has an icon as well as colour",
        p.locator("#own-verdict .notice.bad svg").count() == 1,
    )
    r = rows(p, "Receipts left out")
    s.check(
        "V06 left-out receipts are listed with totals",
        [x[2] for x in r] == ["₦1,200,000", "₦600,000", "₦300,000", "₦900,000", "₦3,000,000"],
        r,
    )
    press(p, "ownMonths")
    r = rows(p, "Amounts in naira")
    s.check(
        "V06 six months reconcile",
        len(r) == 6
        and r[0] == ["Jul", "5,300,000", "200,000", "100,000", "50,000", "150,000", "4,800,000"],
        r[:1],
    )
    p.keyboard.press("Escape")
    s.check(
        "V06 the statement is fixed after sharing", p.locator("[data-act=ownEdit]").count() == 0
    )

    sample(p, "draft")
    go(p, "cash")
    press(p, "ownEdit")
    good = p.input_value("#f-csv")
    lines = good.split("\n")
    lines[2] = lines[2].replace("Sep", "Oct")
    lines[4] = "Nov,1,2"
    lines[5] = lines[5].replace("6100000", "-5<b>")
    s.check(
        "V01 the browser demo takes no statement from a visitor",
        p.get_attribute("#f-csv", "readonly") is not None,
    )
    # The local edition can type here. This form is the same one.
    p.evaluate("x => { document.querySelector('#f-csv').value = x }", "\n".join(lines))
    submit(p, "ownStatement")
    e = text(p, "#own-rows")
    s.check(
        "V06 malformed rows name the row, the problem and the fix",
        "Row 4 · Oct: This month is also on row 3, and no row starts with Sep. If one of them is for another month, change its name."
        in e
        and "Row 5 · Nov: Found 2 amounts." in e
        and "Row 6 · Dec: Gross credits is not a whole naira amount." in e,
        e,
    )
    s.check(
        "V06 focus moves to the list and nothing is saved",
        focus(p).endswith("#own-rows") and saved(p)["rows"][2][0] == 5500000,
        focus(p),
    )
    s.check("V01 the browser demo has no file picker", p.locator("input[type=file]").count() == 0)
    press(p, "ownFixture:broken")
    clean = not p.locator("#own-rows").is_visible()
    submit(p, "ownStatement")
    e = text(p, "#own-rows")
    s.check(
        "V06 a supplied statement shows both kinds of mistake",
        clean and "Row 4 · Oct" in e and "Row 5 · Nov" in e and p.locator("#modal").is_visible(),
        e,
    )
    press(p, "ownFixture:slow")
    s.check(
        "V06 a supplied slower season is ready to save",
        p.input_value("#f-csv").startswith("Jul,4400000")
        and "slower season" in text(p, "#own-file")
        and not p.locator("#own-rows").is_visible(),
    )
    press(p, "ownSample")
    s.check("V06 the sample can be restored", p.input_value("#f-csv") == good)

    # ₦1m in and ₦1m out each month leaves nothing to repay with.
    press(p, "ownFixture:tight")
    submit(p, "ownStatement")
    s.check(
        "V06 a clean statement is saved",
        saved(p)["rows"][0][5] == 5100000 and not p.locator("#modal").is_visible(),
    )
    go(p, "apply")
    t = text(p)
    s.check(
        "V06 an impossible application has no form",
        h1(p) == "This statement cannot support a request"
        and p.locator("#workspace form").count() == 0
        and "Your limit is ₦0. The smallest request is ₦100,000." in t,
        t,
    )
    s.check(
        "V06 it names the input and links to the statement",
        "Monthly costs matter most here" in t
        and p.locator('main a[href="#/app/cash"]').count() == 1,
    )
    go(p, "order")
    s.check(
        "V05 the home page explains the blocked state",
        h1(p) == "This statement cannot support a request"
        and p.locator(".lead a.btn").get_attribute("href") == "#/app/cash",
    )
    # A smaller statement lowers the prefilled amount to its own limit.
    go(p, "cash")
    press(p, "ownEdit")
    p.evaluate(
        "document.querySelector('#f-csv').value = ['Jul','Aug','Sep','Oct','Nov','Dec'].map(m => m + ',2000000,0,0,0,0,1000000,0').join('\\n')"
    )
    submit(p, "ownStatement")
    go(p, "apply")
    cap = p.input_value("#f-amount")
    hint = text(p, "#h-amount")
    s.check(
        "V02 the amount starts at the limit when the sample is too large",
        cap != "2,000,000" and ("to ₦" + cap) in hint,
        [cap, hint],
    )
    p.fill("#f-amount", "9,000,000")
    p.check("[name=consent]")
    submit(p, "ownApply")
    s.check(
        "V02 a request above the limit is refused beside the field",
        cap in text(p, "#e-amount") and saved(p)["case"] is None,
    )
    p.fill("#f-amount", "99,999")
    submit(p, "ownApply")
    s.check(
        "V02 a request below the minimum is refused",
        "₦100,000" in text(p, "#e-amount") and saved(p)["case"] is None,
    )
    p.fill("#f-amount", "100000")
    p.uncheck("[name=cedar]")
    p.uncheck("[name=grove]")
    submit(p, "ownApply")
    s.check("V02 at least one lender is needed", "Tick at least one lender." in text(p, "#e-grove"))
    p.check("[name=grove]")
    submit(p, "ownApply")
    a = saved(p)
    s.check(
        "V02 the exact minimum is accepted and shared as chosen",
        a["case"]
        and a["case"]["amount"] == 10000000
        and a["selected"] == ["grove"]
        and h1(p) == "Your order is being checked",
        h1(p),
    )
    close(p)
    p = seeded(b, "draft", "apply")
    s.check(
        "V02 the sample order is prefilled",
        [p.input_value(x) for x in ["#f-amount", "#f-sales", "#f-costs", "#f-saleDay"]]
        == ["2,000,000", "2,240,000", "80,000", "45"]
        and "₦2,633,027" in text(p),
    )
    submit(p, "ownApply")
    s.check(
        "V02 consent is required", p.locator("#e-consent").count() == 1 and saved(p)["case"] is None
    )
    close(p)

    p = seeded(b, "new", "profile")
    s.check(
        "V01 the browser demo offers supplied shops only",
        p.locator(".own-shops .role").count() == 3
        and p.locator("main :is(input,textarea)").count() == 0,
    )
    press(p, "ownShop:2")
    s.check("V05 a fictional shop can be chosen", saved(p)["org"]["name"] == "Garki Pantry")
    close(p)


def money(s, b):
    p = seeded(b, "late", "payments")
    r = rows(p, "Overdue payments")
    s.check("V11 overdue total is ₦1,453,333.33", text(p, ".own-total") == "₦1,453,333.33 overdue")
    s.check(
        "V11 each missed payment has its own row",
        [re.sub(r"\s+", " ", x[0]) for x in r]
        == ["2 Mar 2027 91 days late", "1 Apr 2027 61 days late", "Total overdue"]
        and [x[3] for x in r] == ["₦726,666.67", "₦726,666.66", "₦1,453,333.33"],
        r,
    )
    s.check(
        "V11 interest and principal are separate",
        r[2][1:3] == ["₦120,000.00", "₦1,333,333.33"]
        and r[0][1:3] == ["₦60,000.00", "₦666,666.67"],
        r,
    )
    s.check(
        "V11 every overdue row links to support",
        p.locator('.own-due a[href^="#/app/support/"]').count() == 2,
    )
    p.fill("#f-amount", "100000")
    seen = rows(p, "How this payment splits")
    say = text(p, "#own-left")
    s.check(
        "V11 ₦100,000 previews ₦60,000 interest then ₦40,000 principal",
        seen == [["2 Mar 2027", "₦60,000.00", "₦40,000.00", "₦626,666.67"]]
        and "You will still owe ₦1,353,333.33." in say,
        [seen, say],
    )
    p.fill("#f-ref", "REC-002")
    p.locator("form[data-form=ownPay] [type=submit]").dblclick()
    p.wait_for_timeout(200)
    got = rows(p, "Receipts")
    s.check(
        "V11 a double press records one receipt that equals the preview",
        len(got) == 2
        and got[1] == ["REC-002", "1 Jun 2027", "₦100,000.00", seen[0][1], seen[0][2]]
        and text(p, ".own-total") == "₦1,353,333.33 overdue",
        got,
    )
    p.wait_for_timeout(500)
    p.fill("#f-ref", "REC-002")
    submit(p, "ownPay")  # Presses in the first half second count as a double press.
    s.check(
        "V11 a repeated reference is refused and records nothing",
        "This receipt is already recorded: ₦100,000 on 1 Jun 2027." in text(p, "#e-ref")
        and len(saved(p)["case"]["receipts"]) == 2,
    )
    p.fill("#f-amount", "10,00,00")
    s.check(
        "V11 a malformed amount clears the preview and cannot post a receipt",
        text(p, "#own-split") == "" and "Enter an amount" in text(p, "#own-left"),
    )
    submit(p, "ownPay")
    s.check(
        "V11 a misplaced separator leaves all receipts untouched",
        "Enter an amount in naira" in text(p, "#e-amount")
        and len(saved(p)["case"]["receipts"]) == 2,
    )
    p.fill("#f-amount", "9,000,000")
    s.check(
        "V11 too much is explained while typing",
        "You owe ₦1,353,333.33" in text(p, "#own-left") and text(p, "#own-split") == "",
    )
    p.fill("#f-ref", "REC-003")
    s.check(
        "V10 a message goes away once its field changes to a usable entry",
        p.locator("#e-ref").count() == 0 and p.get_attribute("#f-ref", "aria-invalid") == "false",
    )
    submit(p, "ownPay")
    s.check(
        "V11 too much is refused",
        "You owe ₦1,353,333.33" in text(p, "#e-amount") and len(saved(p)["case"]["receipts"]) == 2,
    )
    p.locator(".chip", has_text="Oldest payment").click()
    first = p.input_value("#f-amount")
    p.locator(".chip", has_text="Everything overdue").click()
    seen = rows(p, "How this payment splits")
    s.check(
        "V11 quick choices fill the amount and the preview",
        first == "626,666.67"
        and p.input_value("#f-amount") == "1,353,333.33"
        and len(seen) == 2
        and "This pays the loan in full." in text(p, "#own-left"),
        [first, seen],
    )
    p.fill("#f-ref", "REC-003")
    submit(p, "ownPay")
    t = text(p)
    st = saved(p)
    s.check(
        "V11 the balance settles exactly",
        h1(p) == "This order is paid in full"
        and "The balance is ₦0" in t
        and st["case"]["paid"] == 218000000
        and sum(x["interest"] for x in st["case"]["receipts"]) == 18000000
        and rows(p, "Receipts")[2][3:] == ["₦60,000.00", "₦1,293,333.33"],
        t,
    )
    p.reload()
    p.wait_for_selector("#workspace h1")
    s.check("V11 the settled state survives a reload", h1(p) == "This order is paid in full")
    close(p)
    p = seeded(b, "active", "payments")
    t = text(p)
    s.check(
        "V11 before a missed payment only the next one is due",
        "Next payment, 2 Mar 2027 ₦726,666.67" in t
        and "Nothing is overdue." in t
        and "₦1,453,333.33" in t
        and "overdue" not in t.replace("Nothing is overdue", ""),
        t,
    )
    close(p)
    p = seeded(b, "settled", "loan")
    s.check(
        "V11 the loan page shows a finished schedule",
        [x[3] for x in rows(p, "Payment schedule")] == ["Paid"] * 3,
    )
    close(p)


def queries(s, b):
    p = seeded(b, "late", "payments")
    p.locator("text=Query this payment").first.click()
    p.wait_for_timeout(100)
    s.check(
        "V12 a payment row opens a prefilled query",
        "Query the 2 Mar payment" in text(p)
        and p.input_value("#f-amount") == "726,666.67"
        and "2 Mar 2027" in p.input_value("#f-text")
        and "invented reference" in text(p),
    )
    p.select_option("#f-kind", "other")
    hidden = not p.locator("#f-ref").is_visible()
    p.select_option("#f-kind", "payment")
    submit(p, "ownTicket")
    s.check(
        "V12 a payment query needs a receipt reference",
        hidden and p.locator("#e-ref").count() == 1 and not saved(p)["tickets"],
    )
    p.fill("#f-ref", "REF-3001")
    submit(p, "ownTicket")
    p.reload()
    p.wait_for_selector("#workspace h1")
    t = text(p)
    s.check(
        "V12 the query keeps its number, owner, dates and receipt after a reload",
        all(
            x in t
            for x in [
                "Ticket 007",
                "Open",
                "Not assigned yet",
                "Opened 1 Jun 2027",
                "Reply due 3 Jun 2027",
                "REF-3001 · ₦726,666.67",
            ]
        ),
        t,
    )
    go(p, "payments")
    s.check(
        "V12 payments show the open query and the same balance",
        "You have an open payment query." in text(p) and "₦1,453,333.33 overdue" in text(p),
    )
    close(p)
    p = seeded(b, "resolved", "order")
    s.check(
        "V12 a resolved query appears on the home page",
        "Ticket 007 is resolved. Your payment was not matched as you reported it. The reply explains why."
        in text(p),
        text(p),
    )
    go(p, "support")
    t = text(p)
    s.check(
        "V12 the outcome, answer and case handler are clear",
        all(
            x in t
            for x in [
                "Resolved",
                "Your payment was not matched as you reported it. The reply explains why.",
                "No entry uses REF-2407.",
                "Operations · 01",
            ]
        ),
        t,
    )
    p.locator("details", has_text="Case history").locator("summary").click()
    s.check(
        "V12 the history lists each step, with the other handler's review",
        p.locator(".own-log li").all_inner_texts()[-1].endswith("Resolved")
        and p.locator(".own-log li")
        .all_inner_texts()[-2]
        .endswith("Second review by Operations · 02")
        and p.locator(".own-log li").all_inner_texts()[-3].endswith("Independent receipt requested")
        and p.locator(".own-log li").count() == 7,
        p.locator(".own-log li").all_inner_texts(),
    )
    press(p, "ownReopen:0")
    submit(p, "ownReopen:0")
    need = p.locator("#modal #e-why").count()
    p.fill("#modal [name=why]", "My receipt shows ₦100,000.")
    submit(p, "ownReopen:0")
    p.reload()
    p.wait_for_selector("#workspace h1")
    t = text(p)
    s.check(
        "V12 reopening needs a reason and survives a reload",
        need == 1
        and "Reopened" in t
        and "My receipt shows ₦100,000." in t
        and "Reply due 3 Jun 2027" in t,
        t,
    )
    close(p)


def layout(s, b):
    wide, broken, small, spill, bare = [], [], [], [], []
    for state, names in {
        "offers": ["order", "cash", "loan"],
        "late": ["order", "loan", "payments", "support/2"],
        "draft": ["order", "apply", "profile"],
        "resolved": ["support"],
        "declined": ["order", "loan"],
        "revised": ["loan"],
        "question": ["loan"],
    }.items():
        p = seeded(b, state, names[0])
        # 720 px is a 1440 px window at 200% zoom. 640, 900, 1024 and 1200 sit just inside a layout change.
        for w in (*WIDTHS, 640, 720, 900, 1024, 1200):
            p.set_viewport_size({"width": w, "height": 900})
            for n in names:
                go(p, n)
                if overflow(p) > 0 or p.evaluate(
                    "[...document.querySelectorAll('#workspace .card')].some(c=>c.scrollWidth>c.clientWidth+1)"
                ):
                    wide.append([state, n, w])
                if p.evaluate(
                    "[...document.querySelectorAll('#workspace th')].some(x=>!x.textContent.trim())"
                ):
                    bare.append([state, n, w])
                # A table must stay inside its card's padding, with its caption above the headings.
                if p.evaluate(
                    "[...document.querySelectorAll('#workspace .table')].some(t=>{const b=t.parentElement,c=getComputedStyle(b),q=t.querySelector('caption:not(.sr)'),h=t.querySelector('thead');return t.getBoundingClientRect().right>b.getBoundingClientRect().right-parseFloat(c.paddingRight)+1||(innerWidth>639&&q&&q.getBoundingClientRect().top>h.getBoundingClientRect().top)})"
                ):
                    spill.append([state, n, w])
                if p.evaluate(
                    "[...document.querySelectorAll('.own-sums dd,.num,.facts dd')].some(x=>/^₦[\\d,.]+$/.test(x.innerText.trim())&&x.getClientRects().length&&x.innerText.trim()&&(()=>{const r=document.createRange();r.selectNodeContents(x);return new Set([...r.getClientRects()].map(q=>Math.round(q.top))).size>1})())"
                ):
                    broken.append([state, n, w])
                if w in (390, 1440):
                    small += p.evaluate(
                        "[...document.querySelectorAll('#workspace :is(.btn,.chip,.link,select,summary,.role,input:not([type=checkbox]))')].filter(x=>x.offsetParent&&x.offsetHeight<44).map(x=>x.outerHTML.slice(0,60))"
                    )
                shot(p, f"owner-{state}-{n.replace('/', '-')}-{w}", True) if w in (
                    390,
                    1440,
                ) else None
        if state == "offers":
            p.set_viewport_size({"width": 320, "height": 700})
            go(p, "loan")
            press(p, "ownReview:cedar")
            s.check(
                "V10 the review dialog fits a 320 px phone",
                p.evaluate("(d=>d.scrollWidth<=d.clientWidth)(document.querySelector('#modal'))"),
            )
        close(p)
    s.check("V10 no sideways scrolling from 320 to 1440 px, 200% zoom included", not wide, wide)
    s.check("V10 every table column has a heading", not bare, bare)
    s.check("V10 tables stay inside their cards at every width", not spill, spill)
    s.check("V10 no figure breaks across two lines", not broken, broken)
    s.check("V10 controls are at least 44 px high", not small, small)


if __name__ == "__main__":
    s = Suite("Owner")
    with chromium() as b:
        for part in (quotes, answer, homes, statement, money, queries, layout):
            try:
                part(s, b)
            except Exception as e:
                s.check(part.__name__ + " ran to the end", False, repr(e))
        s.check(
            "No script errors",
            not [x for p in pages for x in p.problems],
            [x for p in pages for x in p.problems],
        )
        s.check(
            "No request left this browser",
            not [x for p in pages for x in p.sent],
            [x for p in pages for x in p.sent],
        )
    s.done()
