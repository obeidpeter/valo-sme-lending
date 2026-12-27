"""V19 three facilities by role, V20 funding routes, V16 decisions. The pages are read like a visitor would."""

import re

from common import WIDTHS, Suite, chromium, enter, go, h1, open_demo, overflow, role, shot

s = Suite("Research")
MAIN = "#workspace"
NAMES = ("Wuse Stockroom", "Karu Home Supplies", "Garki Pantry", "DEMO-", "Market, Abuja")
RESEARCH = ("facilities", "routes", "decisions")


def text(page):
    return page.locator(MAIN).inner_text()


def cells(page, caption):
    """The rows of one table as {row name: [cells]}."""
    t = page.locator(
        f"{MAIN} table", has=page.locator("caption", has_text=re.compile("^" + re.escape(caption)))
    )
    return {
        r.locator("th").inner_text(): r.locator("td").all_inner_texts()
        for r in t.locator("tbody tr, tfoot tr").all()
    }


def kobo(x):
    return round(float(x.replace("₦", "").replace(",", "")) * 100)


with chromium() as b:
    p = open_demo(b)
    enter(p, "fund")
    go(p, "facilities")
    where, flows, t = cells(p, "Where the committed money is"), cells(p, "What came in"), text(p)
    s.check(
        "V19 treasury sees one set of totals",
        h1(p) == "Three sample facilities, one set of totals" and "₦24,000,000 committed" in t,
        h1(p),
    )
    s.check(
        "V19 treasury parts add up to the commitment",
        sum(kobo(v[0]) for k, v in where.items() if k != "Committed")
        == kobo(where["Committed"][0])
        == 2400000000,
        where,
    )
    s.check(
        "V19 treasury reads reserved, book value, income and losses",
        where["Reserved for accepted quotes"] == ["₦1,200,000.00"]
        and where["Out on loan, at book value"] == ["₦1,333,333.33"]
        and flows
        == {
            "Interest collected": ["₦155,000.00"],
            "Fees paid by the lender": ["₦52,500.00"],
            "Principal written off": ["₦1,000,000.00"],
            "Principal recovered later": ["₦202,500.00"],
            "Still owed, with interest": ["₦2,298,333.33"],
        },
        flows,
    )
    s.check(
        "V19 treasury page names no shop, lender, case letter, date or status",
        not re.search(r"Cedar|Grove|Case [ABC]|On schedule|Accepted, not|still owed\b|20\d\d", t)
        and not any(n in t for n in NAMES),
        t,
    )
    s.check(
        "V19 treasury is told that a small group can point to one loan",
        "Three loans is a small group" in t and "count by status" in t,
    )
    shot(p, "facilities-treasury", True)
    role(p, "cedar")
    go(p, "facilities")
    t = text(p)
    s.check(
        "V19 Cedar sees its own two cases",
        "Wuse Stockroom" in t
        and "Garki Pantry" in t
        and "₦2,180,000.00" in t
        and "₦845,000.00" in t,
    )
    s.check(
        "V19 Cedar sees nothing of the third case",
        not re.search(
            r"Karu|Gudu|Grove|bathroom|1,200,000|1,326,000|24,000,000|10\.5%|Case [ABC3]", t
        ),
        t,
    )
    role(p, "grove")
    go(p, "facilities")
    t = text(p)
    s.check(
        "V19 Grove sees its own case and no payment due",
        "Karu Home Supplies" in t and "₦1,326,000" in t and "no payment is due" in t,
    )
    s.check(
        "V19 Grove sees nothing of the other two cases",
        not re.search(
            r"Wuse|Garki|Cedar|2,000,000|2,180,000|1,500,000|845,000|24,000,000|Case [ABC2]", t
        ),
        t,
    )
    role(p, "ops")
    go(p, "facilities")
    t = text(p)
    where, flows = cells(p, "Where the committed money is"), cells(p, "What came in")
    s.check(
        "V19 operations can trace every total to three cases",
        all(
            len(v) == 4 and sum(map(kobo, v[:3])) == kobo(v[3])
            for v in [*where.values(), *flows.values()]
        )
        and len(where) + len(flows) == 10,
        where,
    )
    s.check(
        "V19 operations sees case letters and no shop or lender",
        all("Case " + x in t for x in "ABC")
        and not any(n in t for n in NAMES)
        and not re.search("Cedar|Grove", t),
    )
    role(p, "sme")
    go(p, "facilities")
    t = text(p)
    s.check(
        "V19 the owner gets an explanation and no amounts",
        h1(p) == "Three sample loans, kept apart"
        and "₦" not in t
        and not any(n in t for n in NAMES),
        t,
    )
    p.locator('[data-act="help"]:visible').first.click()
    p.locator("#modal[open]").wait_for()
    s.check(
        "Help explains book value on the facilities page",
        "Book value" in p.locator("#modal").inner_text(),
    )
    p.keyboard.press("Escape")
    s.check(
        "No script error or outside request in the workspaces",
        not p.problems and not p.sent,
        [p.problems, p.sent],
    )
    p.context.close()

    g = open_demo(b, path="#/library/facilities")
    t = text(g)
    s.check(
        "V19 a visitor gets an explanation and no amounts",
        h1(g) == "Three sample loans, kept apart"
        and "₦" not in t
        and not any(n in t for n in NAMES),
        t,
    )
    g.locator(".shelf a", has_text="Funding routes").focus()
    g.keyboard.press("Enter")
    g.wait_for_function(
        "document.querySelector('#root h1')?.textContent.startsWith('Who provides')"
    )
    s.check(
        "V20 the routes page opens by keyboard and focus moves to its heading",
        h1(g) == "Who provides funding? What counts as evidence?"
        and g.evaluate("document.activeElement.tagName") == "H1",
    )
    t, rows = text(g), g.locator("ol.routes-flow")
    names = [r.locator("li h3").all_inner_texts() for r in rows.all()]
    s.check(
        "V20 two separate ordered rows match the board",
        names
        == [
            ["Capital sources", "Licensed lender", "Supplier", "Business owner"],
            ["Cedar sample", "Lender submits", "Reconciler confirms", "Visitor checks"],
        ],
        names,
    )
    first, second = (
        g.locator("section", has=g.locator(c)).inner_text()
        for c in (".routes-later", ".routes-now")
    )
    s.check(
        "V20 the first row is marked as not a current feature",
        "Not a current feature" in first
        and "if this were built" in first
        and "Not a current feature" not in second,
    )
    s.check(
        "V20 repayments go back to the lender in the first row only",
        "Scheduled repayments to the lender" in first and "repayments" not in second,
    )
    s.check(
        "V20 the limit of a matching fingerprint is stated",
        "A matching fingerprint cannot prove payment, delivery, identity or legal ownership."
        in second,
    )
    s.check(
        "V20 the lab row explains why a Grove order differs",
        "Cedar’s ₦2,180,000 sample" in second and "Grove’s total differs" in second,
    )
    body = g.locator(f"{MAIN} .routes-prose tbody tr")
    kinds = body.locator("th").all_inner_texts()
    s.check(
        "V20 three routes are compared on cost, currency, liquidity, controls, permissions and losses",
        kinds == ["Cost", "Currency", "Liquidity", "Controls", "Permissions", "Losses"],
        kinds,
    )
    tds = body.locator("td").all_inner_texts()
    s.check(
        "V20 every cell marks its unknown and who must answer",
        len(tds) == 18
        and all("Unknown" in x and re.search("Who must answer: \\w+", x) for x in tds),
        len(tds),
    )
    money = cells(g, "Cost of money")
    s.check(
        "V20 funding cost: ₦73,333.33 against ₦40,000 plus ₦20,000",
        money
        == {
            "Interest": ["₦73,333.33", "₦40,000"],
            "Assumed fees": ["₦0", "₦20,000"],
            "Total": ["₦73,333.33", "₦60,000"],
        },
        money,
    )
    s.check(
        "V20 a 0.654% naira move erases the saving on ₦2,040,000",
        re.search(r"₦4,000,000.*₦13,333\.33 cheaper.*0\.654%.*₦2,040,000", t, re.DOTALL),
    )
    gas = cells(g, "Cost of recording")
    s.check(
        "V20 network cost at 1, 10 and 30 gwei",
        [v[0] for v in gas.values()] == ["₦1,854.22", "₦18,542.16", "₦55,626.48"]
        and all(x in t for x in ("412,048", "$3,000", "₦1,500")),
        gas,
    )
    unit = cells(g, "Fee less")
    s.check(
        "V20 unit economics: ₦10,000 left, or a ₦5,000 loss",
        unit["Left before fixed costs"] == ["₦10,000", "₦5,000 loss"],
        unit,
    )
    s.check(
        "V20 each set of sums is labelled as assumptions",
        t.count("Assumptions, not quotes or forecasts") == 3,
    )
    s.check(
        "V20 exchange rate, redemption, custody and credit risk have their own note",
        g.locator(".card", has_text="Four risks a pool would add").locator("h3").all_inner_texts()
        == ["Exchange rate", "Redemption", "Custody", "Credit"],
    )
    s.check(
        "V20 the page is not an offer",
        "This page is not an offer" in t
        and not re.search(r"\bAPY\b|guaranteed|join the pool|connect wallet", t, re.IGNORECASE),
    )
    shot(g, "routes", True)
    link = g.get_by_role("link", name="Open the Cedar receipt replay")
    s.check(
        "V20 the replay link stays in the public library",
        link.get_attribute("href") == "#/library/lab",
    )

    g.locator(".shelf a", has_text="Before a pilot").click()
    g.wait_for_function("document.querySelector('#root h1')?.textContent.startsWith('Before')")
    t, items = text(g), g.locator(".decisions-list > li")
    topics = [x.split("/")[1].strip().lower() for x in items.locator(".eyebrow").all_inner_texts()]
    s.check(
        "V16 the register holds each required decision",
        topics[:7]
        == [
            "lender of record",
            "permissions",
            "complaints",
            "data roles",
            "pricing",
            "funding costs",
            "losses",
        ]
        and len(topics) <= 10,
        topics,
    )
    full = [i.inner_text() for i in items.all()]
    s.check(
        "V16 each row has an owner, evidence, a status and what stops",
        all(
            "Proposed owner:" in x
            and "Evidence required" in x
            and "Open. No decision recorded." in x
            and "Without it:" in x
            for x in full
        )
        and all(i.locator("ul li").count() > 1 for i in items.all()),
    )
    s.check(
        "V16 a pilot needs fresh approval and professional review, and this is not legal advice",
        "needs fresh approval, and professional legal and regulatory review" in t
        and "Nothing here is legal advice" in t,
    )
    s.check(
        "V16 four public rules carry a source, a date and a question for counsel",
        t.count("Question for counsel:") == 4
        and "26 December 2026" in t
        and all(x in t for x in ("cbn.gov.ng", "ndpc.gov.ng", "fccpc.gov.ng", "sec.gov.ng")),
    )
    shot(g, "decisions", True)

    for name in RESEARCH:
        g.evaluate("n => { location.hash = '#/library/' + n }", name)
        g.wait_for_timeout(120)
        found = g.locator(f"{MAIN} :is(input,select,textarea,button,form,iframe)").count()
        outside = g.locator(f'{MAIN} a:not([href^="#/"])').count()
        s.check(
            f"No inputs, buttons or outside links on {name}",
            found == 0 and outside == 0,
            [found, outside],
        )
        order = g.evaluate(
            "[...document.querySelectorAll('#root :is(h1,h2,h3)')].map(h => +h.tagName[1])"
        )
        s.check(
            f"Headings on {name} start with one H1 and skip no level",
            order.count(1) == 1 and all(y - x < 2 for x, y in zip(order, order[1:], strict=False)),
            order,
        )
    for w in WIDTHS:
        g.set_viewport_size({"width": w, "height": 900})
        over, small, tight = {}, {}, {}
        for name in RESEARCH:
            g.evaluate("n => { location.hash = '#/library/' + n }", name)
            g.wait_for_timeout(120)
            over[name] = overflow(g)
            small[name] = g.evaluate(
                "[...document.querySelectorAll('#workspace *')].filter(e => e.offsetParent && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13).length"
            )
            tight[name] = g.evaluate(
                "[...document.querySelectorAll('#workspace :is(h2,h3,p,td,th,li,dd)')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.textContent.slice(0, 40))"
            )
        s.check(
            f"No sideways scrolling at {w} px for visitors",
            all(v <= 0 for v in over.values()),
            over,
        )
        s.check(
            f"No small or clipped text at {w} px",
            not any(small.values()) and not any(tight.values()),
            [small, tight],
        )
    g.evaluate("location.hash = '#/library/routes'")
    g.set_viewport_size({"width": 390, "height": 844})
    g.wait_for_timeout(120)
    boxes = [x.bounding_box() for x in g.locator("ol.routes-flow").first.locator("li").all()]
    s.check(
        "V20 the rows stack in order on a phone",
        len({round(x["x"]) for x in boxes}) == 1
        and [x["y"] for x in boxes] == sorted(x["y"] for x in boxes),
        boxes,
    )
    s.check(
        "No script error or outside request in the library",
        not g.problems and not g.sent,
        [g.problems, g.sent],
    )
    g.context.close()

    m = open_demo(b)
    enter(m, "cedar")
    bad = {}
    for who in ("cedar", "fund", "ops"):
        m.set_viewport_size({"width": 1440, "height": 900})
        if who != "cedar":
            role(m, who)
        for w in WIDTHS:
            m.set_viewport_size({"width": w, "height": 900})
            for name in RESEARCH:
                go(m, name)
                if overflow(m) > 0:
                    bad[f"{who} {name} {w}"] = overflow(m)
    s.check("No sideways scrolling in the workspaces at 320, 390, 768 and 1440 px", not bad, bad)
    s.check(
        "No script error or outside request at any width",
        not m.problems and not m.sent,
        [m.problems, m.sent],
    )
s.done()
