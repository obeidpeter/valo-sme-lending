"""V12 and V05 on the Operations side: one next step, payment queries, shop checks, the sample books and access."""

import json
import re
import shutil
import subprocess

from common import (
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
    shot,
)

BUYER = "I made a sample payment of ₦100,000. It is missing from my history."
# States the interface cannot reach from Demo controls. The real engine builds them.
MAKE = """
import {seed,change,base,banks} from './engine.mjs'
// The last item is the Operations handler who acts: none for Operations · 01, 1 for Operations · 02.
const run=(s,list)=>list.reduce((x,[who,action,d={},seat=0])=>change(x,who,{action,...d},'2026-12-26T10:00:00.000Z',seat),s)
const file=(name,reg)=>run(base(),[['sme','profile',{name,reg,market:'Wuse Market, Abuja'}],['sme','apply',{purpose:'Restock household goods for retail orders',amount:200000000,selected:banks,consent:true,sales:224000000,costs:8000000,saleDay:45}]])
const checked=run(seed('dispute'),[['ops','acknowledge',{id:0}],['ops','assign',{id:0,owner:'Operations · 01'}],['ops','investigate',{id:0,step:'journal'}]])
console.log(JSON.stringify({
  theirs:run(seed('dispute'),[['ops','acknowledge',{id:0},1],['ops','assign',{id:0,owner:'Operations · 02'},1],['sme','ticket',{kind:'decision',text:'Why did Grove ask for a higher price?'}]]),
  reviewed:run(checked,[['ops','investigate',{id:0,step:'receipt'}],['ops','investigate',{id:0,step:'second'},1]]),
  file:file('Wuse Stockroom','DEMO-2048'),wrong:file('Bello Stores','DEMO-2048'),unknown:file('Bello Stores','DEMO-9999'),checked,
  defaulted:run(seed('late'),[['cedar','default',{reason:'Two payments are missing.'}]]),
  reopened:run(checked,[['ops','investigate',{id:0,step:'receipt'}],['ops','investigate',{id:0,step:'second'},1],['ops','resolve',{id:0,outcome:'unmatched',answer:'We found no entry for that reference.'}],['sme','reopen',{id:0,text:'Please look again. I used the same reference.'}]]),
  long:file('W'.repeat(55),'DEMO-9999'),answered:run(checked,[['ops','investigate',{id:0,step:'receipt'}],['ops','investigate',{id:0,step:'second'},1],['ops','respond',{id:0,answer:'We are still checking.'}],['sme','ticket',{kind:'decision',text:'Why did Grove ask for a higher price?'}]]),
  late:run(seed('dispute'),[['sme','ticket',{kind:'decision',text:'Why did Grove ask for a higher price?'}],['ops','advance',{days:4}]]),
  // The second handler returned a file. The buyer sent it again, the first handler verified it, and the buyer withdrew.
  back:run(file('Bello Stores','DEMO-2048'),[['ops','return',{reason:'The code belongs to another shop.'},1]]),
  gone:run(file('Bello Stores','DEMO-2048'),[['ops','return',{reason:'The code belongs to another shop.'},1],['sme','profile',{name:'Wuse Stockroom',reg:'DEMO-2048',market:'Wuse Market, Abuja'}],['sme','apply',{purpose:'Restock household goods for retail orders',amount:200000000,selected:banks,consent:true,sales:224000000,costs:8000000,saleDay:45}],['ops','verify',{verified:true}],['sme','withdraw']]),
  // What one account could save before each handler had its own: a check and a review that name nobody.
  unnamed:(s=>{const t=s.tickets[0];t.checks={journal:'No matching entry',receipt:'Requested',second:'Operations · 02'};for(const x of t.log)delete x.by;return s})(run(checked,[['ops','investigate',{id:0,step:'receipt'}],['ops','investigate',{id:0,step:'second'},1]]))
}))"""
STATES = json.loads(
    subprocess.run(
        [shutil.which("node") or "/opt/node24/bin/node", "--input-type=module", "-e", MAKE],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
)


def seeded(b, name, page="queue", width=1440):
    c = b.new_context(viewport={"width": width, "height": 1000})
    doc = json.dumps(
        {
            "format": 3,
            "slots": {"tour": {"rev": 1, "profile": {"stage": "dispute"}, "full": STATES[name]}},
        }
    )
    c.add_init_script(
        f"if(!sessionStorage.getItem('valo-demo-3')){{sessionStorage.setItem('valo-demo-3',{json.dumps(doc)});sessionStorage.setItem('valo-visit','{json.dumps({'role': 'ops', 'slot': 'tour'})}')}}"
    )
    p = open_demo(b, width, path="#/app/" + page, context=c)
    pages.append(p)
    return p


def full(p):
    return p.evaluate("JSON.parse(sessionStorage.getItem('valo-demo-3')).slots.tour.full")


def books(p):
    s = full(p)
    return s["case"]["paid"], len(s["journal"]), len(s["case"]["receipts"])


def main(p):
    return re.sub(r"\s+", " ", p.locator("#workspace").inner_text())


def dialog(p):
    return re.sub(r"\s+", " ", p.locator("#modal").inner_text())


def press(p, name, where="#workspace"):
    if where == "#modal":
        p.wait_for_timeout(520)  # A new dialog ignores the second press of a double press.
    p.locator(where).get_by_role("button", name=name, exact=True).click()
    p.wait_for_timeout(70)


def shut(p):
    p.wait_for_function('!document.querySelector("#modal").open')


def carry_on(p, name):
    """Goes on as the other Operations handler, from the step that waits for them."""
    press(p, "Continue as " + name)
    p.locator(".who", has_text=name).wait_for()


def history(p, ticket="Ticket 007"):
    """The rows of a ticket's history as [event, by]."""
    return p.evaluate(
        "n => [...[...document.querySelectorAll('#workspace table')].find(t => t.caption?.textContent.includes(n)).tBodies[0].rows].map(r => [r.cells[0].textContent.trim(), r.cells[1].textContent.trim()])",
        ticket,
    )


s, pages = Suite("operations"), []
with chromium() as b:
    # V05 and V12: the payment query from the queue to its outcome
    p = open_demo(b)
    pages.append(p)
    enter(p, "ops", "dispute")
    t = main(p)
    s.check(
        "V05 queue leads with one next action",
        h1(p) == "A payment needs matching"
        and p.locator(".lead .btn").count() == 1
        and "Case 024 / Ticket 007" in t
        and "Reply due in 2 days" in t,
        t,
    )
    s.check(
        "V12 queue shows the disputed amount and keeps the balance",
        "₦100,000" in t and "No matching posting yet. Keep the overdue balance unchanged." in t,
        t,
    )
    s.check(
        "V12 checklist covers reference, journal, receipt, second review and posting",
        all(
            x in t
            for x in (
                "Sample reference REF-2407",
                "Case journal Not checked yet",
                "Independent receipt Not requested",
                "Second review Pending",
                "Amount posted for REF-2407 ₦0",
            )
        ),
        t,
    )
    shot(p, "ops-queue", True)
    before = books(p)
    same = []
    p.locator(".lead .btn").click()
    p.locator(".ops-steps").wait_for()
    s.check(
        "V12 the next action opens the ticket",
        "Ticket 007" in main(p).title()
        and BUYER in main(p)
        and "Closing a query never posts money" in main(p),
    )
    p.get_by_role("button", name="Acknowledge the ticket").focus()
    p.keyboard.press("Enter")
    p.wait_for_timeout(80)
    s.check(
        "V12 acknowledge by keyboard moves focus to the next step",
        p.evaluate("document.activeElement.matches('.ops-steps .now')")
        and p.locator(".now h3").inner_text() == "Assign a handler",
    )
    same.append(books(p))
    names = p.locator(".now button").all_inner_texts()
    s.check(
        "V12 a handler takes the ticket or gives it to the other handler",
        names == ["Take this ticket", "Assign to Operations · 02"]
        and "Operations · 01" in p.locator(".who").inner_text(),
        [names, p.locator(".who").inner_text()],
    )
    press(p, "Take this ticket")
    s.check(
        "V12 the ticket names its handler and can be handed over",
        "Handler Operations · 01 (you)" in main(p)
        and p.get_by_role("button", name="Hand over to Operations · 02").count() == 1,
        main(p),
    )
    same.append(books(p))
    press(p, "Check for REF-2407")
    same.append(books(p))
    s.check(
        "V12 journal check finds no matching entry",
        "Case journal: No matching entry" in main(p),
        main(p),
    )
    press(p, "Request a receipt")
    same.append(books(p))
    names = p.locator(".now button").all_inner_texts()
    s.check(
        "V12 the handler cannot record the second review of their own ticket",
        names == ["Continue as Operations · 02"]
        and "Waiting for Operations · 02" in p.locator(".now").inner_text()
        and "You hold this ticket, so Operations · 02 must check it." in main(p),
        [names, p.locator(".now").inner_text()],
    )
    carry_on(p, "Operations · 02")
    names = p.locator(".now button").all_inner_texts()
    s.check(
        "V12 the other handler opens the same ticket and can only review it",
        names == ["Record my second review"]
        and "#/app/complaints/7" in p.url
        and "Operations · 01 holds this ticket, so you are the different handler" in main(p)
        and "Handler Operations · 01" in main(p)
        and "(you)" not in main(p),
        [names, p.url, main(p)],
    )
    press(p, names[0])
    same.append(books(p))
    names = p.locator(".now button").all_inner_texts()
    s.check(
        "V12 after the review the ticket waits for its handler again, and the reviewer cannot take it",
        names == ["Continue as Operations · 01"]
        and "Operations · 01 holds this ticket and takes this step." in main(p)
        and "You recorded the second review, so you cannot take this ticket over." in main(p)
        and p.get_by_role("button", name="Take over this ticket").count() == 0,
        [names, main(p)],
    )
    carry_on(p, "Operations · 01")
    p.reload()
    p.locator(".ops-steps").wait_for()
    t = main(p)
    s.check(
        "V12 handler, dates, checks and status survive a page reload",
        all(
            x in t
            for x in (
                "Assigned",
                "Handler Operations · 01 (you)",
                "Opened 1 Jun 2027",
                "3 Jun 2027 · Due in 2 days",
                "Second review by Operations · 02",
                "Independent receipt requested",
                "Operations · 02 recorded the second review, so this ticket stays with you.",
            )
        ),
        t,
    )
    press(p, "Write the reply")
    box = p.locator("#modal textarea")
    box.fill("Use <b>")
    press(p, "Preview the reply", "#modal")
    s.check(
        "V12 an unusable reply is explained beside the field",
        p.locator("#modal .wrong").inner_text() == "Use a few plain words, without < or >."
        and box.get_attribute("aria-invalid") == "true",
    )
    box.fill("We found no entry for REF-2407.\nYour balance has not changed.")
    press(p, "Preview the reply", "#modal")
    s.check(
        "V12 the reply is previewed and not yet sent",
        "We found no entry for REF-2407. Your balance has not changed." in dialog(p)
        and full(p)["tickets"][0]["status"] == "Assigned"
        and "still owes ₦1,453,333.33" in dialog(p),
        dialog(p),
    )
    press(p, "Edit the reply", "#modal")
    s.check("V12 editing keeps the words", "Your balance has not changed." in box.input_value())
    press(p, "Preview the reply", "#modal")
    press(p, "Send this reply", "#modal")
    shut(p)
    same.append(books(p))
    s.check(
        "V12 the reply is recorded as sent",
        full(p)["tickets"][0]["status"] == "Answered"
        and p.locator(".now h3").inner_text() == "Resolve the ticket",
    )
    shot(p, "ops-ticket", True)
    press(p, "Resolve the ticket")
    s.check(
        "V12 the outcome follows the journal check", "Outcome Not matched" in dialog(p), dialog(p)
    )
    box.fill("We found no entry for REF-2407. Your balance has not changed.")
    press(p, "Preview the reply", "#modal")
    press(p, "Resolve and send", "#modal")
    shut(p)
    same.append(books(p))
    x = full(p)["tickets"][0]
    s.check(
        "V12 the query closes as unmatched",
        x["status"] == "Resolved"
        and x["outcome"] == "unmatched"
        and h1(p) == "No open tickets"
        and "Ticket 007 · Not matched" in main(p),
        x,
    )
    s.check(
        "V12 no step changed the balance, receipts or journal",
        all(x == before for x in same) and len(same) == 7,
        same,
    )
    s.check(
        "V12 the ticket that was just closed stays open to read",
        p.locator("details[open]", has_text="Ticket 007").count() == 1,
    )
    t = main(p)
    s.check(
        "V12 history lists each step with a case date and recorded time",
        all(
            x in t
            for x in (
                "Acknowledged",
                "Assigned to Operations · 01",
                "Case journal checked",
                "Second review by Operations · 02",
                "Reply sent",
                "Resolved",
            )
        )
        and bool(re.search(r"\d{1,2} \w{3} 20\d\d, \d\d:\d\d", t)),
        t,
    )
    rows = history(p)
    s.check(
        "V12 history names the handler who took each step",
        rows
        == [
            ["Opened", "Ada Okoro"],
            ["Acknowledged", "Operations · 01"],
            ["Assigned to Operations · 01", "Operations · 01"],
            ["Case journal checked", "Operations · 01"],
            ["Independent receipt requested", "Operations · 01"],
            ["Second review by Operations · 02", "Operations · 02"],
            ["Reply sent", "Operations · 01"],
            ["Resolved", "Operations · 01"],
        ],
        rows,
    )
    go(p, "access")
    t = main(p)
    s.check(
        "V12 the audit trail names the handler behind each Operations decision",
        "Support case resolved Operations · 01" in t
        and "Payment query checked Operations · 02" in t
        and "Operations has two handlers, Operations · 01 and Operations · 02. You are Operations · 01."
        in t,
        t,
    )
    go(p, "reconciliation")
    s.check(
        "V12 the buyer still owes the same amount",
        "Still owed by the buyer ₦1,453,333.33" in main(p),
    )
    # The other roles after the outcome
    role(p, "sme")
    go(p, "support")
    t = main(p)
    if "Ticket 007" in t or "REF-2407" in t:
        s.check("V12 the owner can return to the outcome", "We found no entry for REF-2407" in t, t)
    else:
        p.reload()
        p.locator("#workspace").wait_for()
        x = full(p)["tickets"][0]
        s.check(
            "V12 the outcome is stored for the owner (owner screen not built here)",
            x["outcome"] == "unmatched"
            and "REF-2407" in x["answer"]
            and x["owner"] == "Operations · 01",
        )
    role(p, "fund")
    seen = ""
    for page in ("capital", "exposure", "receipts", "losses", "evidence"):
        go(p, page)
        seen += p.locator(".page").inner_text()
    s.check(
        "V12 treasury pages hold no complaint text",
        not re.search(
            r"REF-2407|missing from my history|no entry for|Ticket 0|Operations · 0",
            seen,
            re.IGNORECASE,
        ),
        seen,
    )
    # Reopened, late and re-checked tickets
    p = seeded(b, "reopened", "complaints")
    t = main(p)
    s.check(
        "V12 a reopened ticket shows the earlier answer and the new message",
        all(
            x in t
            for x in (
                "Reopened",
                "We found no entry for that reference.",
                "New message from the buyer",
                "Please look again. I used the same reference.",
            )
        )
        and p.locator(".now h3").inner_text() == "Acknowledge the ticket",
        t,
    )
    press(p, "Acknowledge the ticket")
    s.check(
        "V12 a reopened payment query starts its checks again",
        p.locator(".now h3").inner_text() == "Check the case journal"
        and "Handler Operations · 01 (you)" in main(p),
    )
    # A ticket the other handler holds
    p = seeded(b, "theirs")
    t = main(p)
    s.check(
        "V12 the queue leads with the ticket this handler can move",
        "Ticket 008" in p.locator(".lead").inner_text().title()
        and "Ticket 007 Payment query · Assigned · Operations · 02" in t,
        t,
    )
    go(p, "complaints/7")
    names = p.locator("main section").first.locator(".now button").all_inner_texts()
    s.check(
        "V12 a ticket held by the other handler waits for them and offers a take-over",
        names == ["Continue as Operations · 02"]
        and "Operations · 02 holds this ticket and takes this step." in main(p)
        and "Handler Operations · 02" in main(p)
        and p.get_by_role("button", name="Take over this ticket").count() == 1,
        [names, main(p)],
    )
    # Nothing has been checked yet, so nothing is lost and no question is asked.
    p.get_by_role("button", name="Take over this ticket").focus()
    p.keyboard.press("Enter")
    p.wait_for_timeout(120)
    x = full(p)["tickets"][0]
    said = p.locator("#message").inner_text()
    s.check(
        "V12 taking over makes this handler the holder and is written into the history",
        x["owner"] == "Operations · 01"
        and history(p)[-1] == ["Taken over by Operations · 01", "Operations · 01"]
        and x["log"][-1]["event"] == "Taken over by Operations · 01"
        and full(p)["audit"][-1]["event"] == "Support case taken over"
        and p.locator(".now button").first.inner_text() == "Check for REF-2407"
        and said == "You now hold Ticket 007",
        [x["owner"], history(p)[-1], full(p)["audit"][-1], said],
    )
    # The press that took the ticket must not hand it straight back when it is repeated.
    at = p.evaluate("document.activeElement.matches('.ops-steps .now')")
    p.keyboard.press("Enter")
    p.wait_for_timeout(120)
    s.check(
        "V12 after a take-over focus is on the next step, so a second Enter does not hand it back",
        at and full(p)["tickets"][0]["owner"] == "Operations · 01" and len(history(p)) == 4,
        [at, full(p)["tickets"][0]["owner"], history(p)],
    )
    p.get_by_role("button", name="Hand over to Operations · 02").focus()
    p.keyboard.press("Enter")
    p.wait_for_timeout(120)
    x = full(p)["tickets"][0]
    at = p.evaluate("document.activeElement.matches('.ops-steps .now')")
    p.keyboard.press("Enter")
    p.wait_for_timeout(120)
    s.check(
        "V12 handing over gives it back, and the step waits for the new holder",
        x["owner"] == "Operations · 02"
        and x["status"] == "Assigned"
        and history(p)[-1] == ["Handed over to Operations · 02", "Operations · 01"]
        and full(p)["audit"][-1]["event"] == "Support case handed over"
        and "Waiting for Operations · 02" in p.locator("main section").first.inner_text()
        and at
        and full(p)["tickets"][0]["owner"] == "Operations · 02",
        [x["owner"], history(p)[-1], at, full(p)["tickets"][0]["owner"]],
    )
    # Words the first handler typed and did not send stay theirs. The second handler starts with an empty reply.
    p = seeded(b, "theirs")
    go(p, "complaints/8")
    press(p, "Acknowledge the ticket")
    press(p, "Take this ticket")
    press(p, "Write the reply")
    p.locator("#modal textarea").fill("Words of the first handler")
    press(p, "Preview the reply", "#modal")
    p.keyboard.press("Escape")
    press(p, "Write the reply")
    kept = p.locator("#modal textarea").input_value()
    p.keyboard.press("Escape")
    eight = p.get_by_role("region", name="Ticket 008")
    role(p, "ops2")
    go(p, "complaints/8")
    eight.get_by_role("button", name="Take over this ticket").click()
    p.wait_for_timeout(70)
    press(p, "Write the reply")
    theirs = p.locator("#modal textarea").input_value()
    p.keyboard.press("Escape")
    role(p, "ops")
    go(p, "complaints/8")
    eight.get_by_role("button", name="Take over this ticket").click()
    p.wait_for_timeout(70)
    press(p, "Write the reply")
    back = p.locator("#modal textarea").input_value()
    p.keyboard.press("Escape")
    s.check(
        "V07 words one handler typed are never offered to the other handler",
        kept == "Words of the first handler" and theirs == "" and back == "",
        [kept, theirs, back],
    )
    p = seeded(b, "theirs")
    go(p, "complaints/8")
    press(p, "Acknowledge the ticket")
    press(p, "Take this ticket")
    for step, send in (
        ("Write the reply", "Send this reply"),
        ("Resolve the ticket", "Resolve and send"),
    ):
        press(p, step)
        p.locator("#modal textarea").fill("Grove added a margin for stock risk.")
        press(p, "Preview the reply", "#modal")
        press(p, send, "#modal")
        shut(p)
    go(p, "queue")
    t = main(p)
    s.check(
        "V12 when only the other handler's ticket is left, the queue says who it waits for",
        h1(p) == "A payment query is with Operations · 02"
        and "Waiting for Operations · 02" in p.locator(".lead").inner_text()
        and "Next step Check the case journal Waiting for Operations · 02" in t
        and "Preview reply" not in t,
        t,
    )
    p = seeded(b, "late")
    t = main(p)
    s.check(
        "V12 a late reply and a second ticket are both listed",
        "2 days late" in t
        and "Ticket 008" in t
        and "Decision query" in t
        and "Reply 2 days late" in t,
        t,
    )
    p.locator('a[href="#/app/complaints/8"]').click()
    p.wait_for_timeout(80)
    s.check(
        "V12 the list opens the chosen ticket first",
        p.locator(".ops-steps").count() == 2
        and "Why did Grove" in p.locator("main section").first.inner_text()
        and p.locator(".ops-steps").first.locator("li").count() == 4,
    )
    p = seeded(b, "checked", "reconciliation")
    p.locator("[name=ref]").fill("REF-2407")
    p.locator("[name=amount]").fill("90,000")
    press(p, "Record this sample receipt")
    go(p, "complaints")
    t = main(p)
    s.check(
        "V12 an entry posted after the check asks for a new check",
        "REF-2407 was posted after the last check" in t and "₦90,000 · differs from the query" in t,
        t,
    )
    press(p, "Check for REF-2407")
    s.check(
        "V12 an entry for another amount is not called a match",
        "Case journal: Amount differs" in main(p),
        main(p)[:400],
    )
    # A review covers one finding. A different finding needs a new review.
    p = seeded(b, "reviewed", "reconciliation")
    p.locator("[name=ref]").fill("REF-2407")
    p.locator("[name=amount]").fill("100,000")
    press(p, "Record this sample receipt")
    go(p, "complaints")
    press(p, "Check for REF-2407")
    step = " ".join(p.locator(".now").inner_text().split())
    s.check(
        "V12 a new finding needs a new review",
        "Case journal: Entry found" in main(p)
        and p.locator(".now h3").inner_text() == "Record a second review"
        and "The journal check found something new, so it needs a new review." in step
        and "Waiting for Operations · 02" in step
        and full(p)["tickets"][0]["checks"].get("second") is None,
        [step, full(p)["tickets"][0]["checks"]],
    )
    # A hand-over drops the journal check, so nobody reviews their own finding. The handler agrees to that first.
    p = seeded(b, "checked", "complaints")
    was = full(p)["tickets"][0]
    press(p, "Hand over to Operations · 02")
    asked = dialog(p)
    names = p.locator("#modal .row button").all_inner_texts()
    press(p, "Leave it as it is", "#modal")
    shut(p)
    s.check(
        "V12 handing over a checked ticket first says what is lost, and can be left",
        "Hand over Ticket 007?" in asked
        and "Your journal check does not move with the ticket. Operations · 02 checks again,"
        " and you review their finding."
        in asked
        and names == ["Hand over Ticket 007", "Leave it as it is"]
        and full(p)["tickets"][0] == was
        and p.evaluate("document.activeElement.textContent") == "Hand over to Operations · 02",
        [asked, names, full(p)["tickets"][0]["checks"]],
    )
    press(p, "Hand over to Operations · 02")
    press(p, "Hand over Ticket 007", "#modal")
    shut(p)
    said = p.locator("#message").inner_text()
    step = " ".join(p.locator(".now").inner_text().split())
    s.check(
        "V12 a hand-over sends the journal check to the new handler",
        said == "Ticket 007 handed over to Operations · 02"
        and p.locator(".now h3").inner_text() == "Check the case journal"
        and "Waiting for Operations · 02" in step
        and full(p)["tickets"][0]["checks"] == {}
        and p.evaluate("document.activeElement.matches('.ops-steps .now')"),
        [said, step, full(p)["tickets"][0]["checks"]],
    )
    carry_on(p, "Operations · 02")
    step = " ".join(p.locator(".now").inner_text().split())
    s.check(
        "V12 the new handler is told why the journal is checked again",
        "The check made before the hand-over went with Operations · 01. Check again, so"
        " Operations · 01 reviews your finding and not their own." in step,
        step,
    )
    press(p, "Check for REF-2407")
    press(p, "Request a receipt")
    carry_on(p, "Operations · 01")
    press(p, "Record my second review")
    rows = history(p)
    s.check(
        "V12 the earlier handler reviews the new handler's check, never their own",
        rows[-4:]
        == [
            ["Handed over to Operations · 02", "Operations · 01"],
            ["Case journal checked", "Operations · 02"],
            ["Independent receipt requested", "Operations · 02"],
            ["Second review by Operations · 01", "Operations · 01"],
        ],
        rows,
    )
    p = seeded(b, "checked", "complaints")
    role(p, "ops2")
    go(p, "complaints")
    press(p, "Take over this ticket")
    asked = dialog(p)
    press(p, "Take over Ticket 007", "#modal")
    shut(p)
    said = p.locator("#message").inner_text()
    s.check(
        "V12 taking over a checked ticket says that the journal is checked again",
        "Take over Ticket 007?" in asked
        and "The journal check that Operations · 01 made does not move with the ticket."
        " You check again, and they review your finding."
        in asked
        and said == "You now hold Ticket 007. Check the journal again"
        and p.locator(".now h3").inner_text() == "Check the case journal"
        and p.locator(".now button").first.inner_text() == "Check for REF-2407"
        and history(p)[-1] == ["Taken over by Operations · 02", "Operations · 02"],
        [asked, said, p.locator(".now").inner_text(), history(p)[-1]],
    )
    # Handed straight back: the first handler's own check was dropped, and the page must not say it went with someone.
    press(p, "Hand over to Operations · 01")
    role(p, "ops")
    go(p, "complaints")
    step = " ".join(p.locator(".now").inner_text().split())
    s.check(
        "V12 a ticket handed straight back says whose check was dropped",
        "Your earlier check was dropped when the ticket changed hands. Check again." in step
        and "went with" not in step,
        step,
    )
    # A case saved before each handler had an account: its check and review name nobody, so neither counts.
    p = seeded(b, "unnamed", "complaints")
    step = " ".join(p.locator(".now").inner_text().split())
    done = p.locator(".ops-steps li.done").all_inner_texts()
    s.check(
        "V12 a check that names nobody is asked for again, with the reason",
        p.locator(".now h3").inner_text() == "Check the case journal"
        and "The earlier check was recorded before each handler had an account, so it names nobody."
        " Check again."
        in step
        and not any("journal" in x.lower() or "Second review" in x for x in done),
        [step, done],
    )
    press(p, "Check for REF-2407")
    step = " ".join(p.locator(".now").inner_text().split())
    s.check(
        "V12 after the new check the review is asked for again, also with the reason",
        p.locator(".now h3").inner_text() == "Record a second review"
        and "The earlier review was recorded before each handler had an account, so it names nobody."
        in step
        and full(p)["tickets"][0]["checks"]
        == {"journal": "No matching entry", "receipt": "Requested", "by": "Operations · 01"},
        [step, full(p)["tickets"][0]["checks"]],
    )
    p = seeded(b, "checked")
    t = main(p)
    s.check(
        "V12 the queue offers a reply only when the reply is the next step",
        "Preview reply" not in t
        and "Open the ticket" in t
        and p.locator('a[href="#/app/complaints/7"]').count() >= 1,
        t,
    )
    p = seeded(b, "answered")
    t = main(p)
    s.check(
        "V12 with two tickets, the queue leads with the one that needs a reply",
        "Ticket 008" in p.locator(".lead").inner_text().title()
        and p.locator(".lead a").get_attribute("href") == "#/app/complaints/8",
        p.locator(".lead").inner_text(),
    )
    p.locator(".lead a").click()
    p.wait_for_timeout(80)
    s.check(
        "V12 it opens that ticket first",
        "Why did Grove" in p.locator("main section").first.inner_text(),
    )
    # A fast double press on Preview must not send the reply.
    p = seeded(b, "checked", "complaints")
    press(p, "Request a receipt")
    carry_on(p, "Operations · 02")
    press(p, "Record my second review")
    carry_on(p, "Operations · 01")
    press(p, "Write the reply")
    p.wait_for_timeout(520)
    p.locator("#modal").get_by_role("button", name="Preview the reply").dblclick()
    p.wait_for_timeout(150)
    s.check(
        "V12 a double press on Preview shows the reply and does not send it",
        full(p)["tickets"][0]["status"] == "Assigned" and "Send this reply" in dialog(p),
        dialog(p),
    )
    press(p, "Send this reply", "#modal")
    shut(p)
    s.check("V12 a later press sends it", full(p)["tickets"][0]["status"] == "Answered")
    wide = []
    for page in ("queue", "verification", "complaints", "access"):
        p = seeded(b, "long", page, 320)
        if overflow(p) > 0:
            wide.append((page, overflow(p)))
    s.check("V10 one very long word never scrolls a page sideways at 320 px", not wide, wide)
    # Verification
    p = seeded(b, "file")
    s.check(
        "V05 a new shop file is the next action",
        h1(p) == "One shop needs checking"
        and p.locator(".lead .btn").inner_text() == "Check the shop",
    )
    p.locator(".lead .btn").click()
    p.locator('form[data-form="ops-verify"]').wait_for()
    t = main(p)
    s.check(
        "V12 the check is simulated and names the match",
        "This identity check is simulated" in t and "DEMO-2048 matches Wuse Stockroom" in t,
        t,
    )
    shot(p, "ops-verification", True)
    press(p, "Verify this shop")
    s.check(
        "V12 verifying needs the tick",
        p.locator(".check .wrong").inner_text() == "Tick this box to continue."
        and full(p)["case"]["status"] == "Verification",
    )
    p.locator("[name=verified]").check()
    press(p, "Verify this shop")
    p.wait_for_timeout(80)
    s.check(
        "V05 a verified shop moves on and the queue says who acts next",
        full(p)["case"]["status"] == "Review"
        and h1(p) == "Nothing needs attention"
        and "Waiting for Cedar Finance and Grove Credit" in main(p)
        and "Nothing is open" in main(p),
        main(p),
    )
    p = seeded(b, "unknown", "verification")
    s.check(
        "V12 an unknown code is flagged", "DEMO-9999 is not in the simulated registry" in main(p)
    )
    p = seeded(b, "wrong", "verification")
    s.check(
        "V12 a borrowed code is flagged",
        "DEMO-2048 belongs to Wuse Stockroom, not Bello Stores" in main(p),
        main(p),
    )
    press(p, "Return it with a reason")
    p.locator("#modal textarea").fill("The code belongs to another shop.")
    press(p, "Return the file", "#modal")
    shut(p)
    x = full(p)
    s.check(
        "V12 a returned file closes with its reason",
        x["case"] is None
        and x["tickets"][0]["answer"] == "The code belongs to another shop."
        and "The code belongs to another shop." in main(p)
        and p.locator("#workspace h2").first.inner_text() == "You returned the last file",
        main(p),
    )
    p = seeded(b, "back", "verification")
    s.check(
        "V12 the other handler sees who returned the last file",
        p.locator("#workspace h2").first.inner_text() == "Operations · 02 returned the last file"
        and "The code belongs to another shop." in main(p),
        main(p),
    )
    # A later file was verified and then withdrawn by the buyer. Nobody returned that one.
    p = seeded(b, "gone", "verification")
    s.check(
        "V12 a file the buyer withdrew is not called a returned file",
        p.locator("#workspace h2").first.inner_text() == "Waiting for the buyer"
        and "returned the last file" not in main(p)
        and "The code belongs to another shop." not in main(p),
        main(p),
    )
    # Reconciliation, repeated references, write-off and recovery
    p = seeded(b, "defaulted")
    s.check(
        "V05 a default awaits a decision",
        h1(p) == "A default needs a decision" and "₦1,333,333.33 on the books" in main(p),
    )
    go(p, "reconciliation")
    t = main(p)
    s.check(
        "V12 the journal balances and agrees with the book value",
        "Total ₦2,756,666.67 ₦2,756,666.67" in t
        and "Principal in the journal is ₦1,333,333.33. It agrees with the book value." in t
        and h1(p) == "The sample books balance",
        t,
    )
    before = books(p)
    p.locator("[name=ref]").fill("REC-001")
    p.locator("[name=amount]").fill("100000")
    t = main(p)
    s.check(
        "V12 the split is previewed before recording",
        "2 Mar 2027 ₦60,000 ₦40,000 ₦626,666.67" in t and "would still owe ₦1,353,333.33" in t,
        t,
    )
    press(p, "Record this sample recovery")
    s.check(
        "V12 a repeated reference posts nothing",
        "REC-001 is already recorded for ₦726,666.67 on 31 Jan 2027. Nothing was posted." in main(p)
        and books(p) == before,
        main(p),
    )
    p.locator("[name=ref]").fill("REC-900")
    p.locator("[name=amount]").fill("9,000,000")
    press(p, "Record this sample recovery")
    s.check(
        "V12 more than the balance is refused",
        "The buyer owes ₦1,453,333.33. Enter that or less." in p.locator(".wrong").all_inner_texts()
        and books(p) == before,
    )
    press(p, "Review the write-off")
    t = dialog(p)
    s.check(
        "V12 the write-off explains the loss, book value and claim",
        "Loss to book ₦1,333,333.33" in t
        and "Book value after ₦0" in t
        and "Still owed by the buyer ₦1,453,333.33" in t
        and "claim stays open" in t,
        t,
    )
    p.locator("#modal [name=confirm]").check()
    press(p, "Write off ₦1,333,333.33", "#modal")
    shut(p)
    t = main(p)
    s.check(
        "V12 the loss is booked and the claim stays",
        "Loss booked ₦1,333,333.33" in t
        and "Still owed by the buyer ₦1,453,333.33" in t
        and "Principal in the journal is ₦0. It agrees with the book value." in t
        and h1(p) == "The sample books balance",
        t,
    )
    p.locator("[name=ref]").fill("REC-900")
    p.locator("[name=amount]").fill("100,000")
    press(p, "Record this sample recovery")
    t = main(p)
    s.check(
        "V12 a recovery reduces the claim once",
        "Still owed by the buyer ₦1,353,333.33" in t
        and "Recovery income" in t
        and books(p)[2] == 2,
        t,
    )
    s.check(
        "V12 no screen calls a record settlement or proof",
        not re.search(r"settlement|proof of payment", t, re.IGNORECASE),
    )
    shot(p, "ops-books", True)
    # Access and audit
    p = open_demo(b)
    pages.append(p)
    enter(p, "ops")
    go(p, "access")
    shot(p, "ops-access", True)
    press(p, "Pause Cedar Finance")
    s.check(
        "V12 pausing explains the live quote",
        "live quote of ₦2,180,000 goes on hold" in dialog(p),
        dialog(p),
    )
    press(p, "Pause Cedar Finance", "#modal")
    shut(p)
    t = main(p)
    s.check(
        "V12 the pause is shown and audited",
        full(p)["paused"] == ["cedar"] and "Paused" in t and "Lender A access paused" in t,
        t,
    )
    role(p, "cedar")
    s.check("V12 a paused role sees why", h1(p) == "Workspace paused")
    role(p, "ops")
    go(p, "access")
    press(p, "Restore Cedar Finance")
    press(p, "Restore Cedar Finance", "#modal")
    shut(p)
    s.check(
        "V12 restoring returns the same quote",
        full(p)["paused"] == []
        and full(p)["case"]["offers"]["cedar"]["total"] == 218000000
        and "access restored" in main(p),
    )
    s.check(
        "V12 the reset note matches this edition",
        "Loading a sample replaces this example" in main(p) and "receipts mean" not in main(p),
    )
    # Every page at every width, with help and touch targets
    wide, out, small, words = [], [], [], []
    for name, page in (
        ("late", "queue"),
        ("late", "complaints"),
        ("file", "verification"),
        ("defaulted", "reconciliation"),
        ("late", "access"),
        # A ticket the other handler holds: the waiting line, the way on and the take-over.
        ("theirs", "queue"),
        ("theirs", "complaints"),
    ):
        p = seeded(b, name, page)
        if page == "reconciliation":
            p.locator("[name=amount]").fill("800000")
        for x in p.locator("#workspace summary").all():
            x.click()
        for w in (*WIDTHS, 1024, 1180):
            p.set_viewport_size({"width": w, "height": 900})
            p.wait_for_timeout(40)
            if overflow(p) > 0:
                wide.append((page, w, overflow(p)))
            out += [
                (page, w, x)
                for x in p.evaluate(
                    "[...document.querySelectorAll('#workspace table')].filter(t=>t.getBoundingClientRect().right>t.closest('.card').getBoundingClientRect().right-17).map(t=>t.caption.textContent)"
                )
            ]
            small += p.evaluate(
                "[...document.querySelectorAll('#workspace .btn,#workspace .link,#workspace summary')].filter(x=>x.offsetParent&&x.getBoundingClientRect().height<43.5).map(x=>x.textContent)"
            )
            if w == 390:
                shot(p, "ops-phone-" + page + ("-held" if name == "theirs" else ""), True)
        p.locator('[data-act="help"]:visible').first.click()
        words.append(len(dialog(p)) > 120 and "one part of the sample case" not in dialog(p))
    s.check("V12 no page scrolls sideways at 320, 390, 768 or 1440", not wide, wide)
    s.check("V12 every table stays inside its card, also at 1024 and 1180", not out, out)
    s.check("V12 controls are at least 44px high", not small, small)
    s.check("V05 every page has its own help", all(words) and len(words) == 7)
    s.check(
        "V12 no script errors",
        not [x for q in pages for x in q.problems],
        [x for q in pages for x in q.problems],
    )
    s.check("V12 no external requests", not [x for q in pages for x in q.sent])
    # Nothing typed outlives a sign-out, a clear or a new sample.
    for how in ("sample", "signout", "fresh start"):
        p = open_demo(b)
        enter(p, "ops", "dispute")
        go(p, "complaints")
        for _ in range(7):  # The fifth and seventh go on as the other handler and back.
            p.locator(".now button").first.click()
            p.wait_for_timeout(90)
        press(p, "Write the reply")
        p.locator("#modal textarea").fill("Words of the first visitor")
        press(p, "Preview the reply", "#modal")
        p.keyboard.press("Escape")
        if how == "sample":
            sample(p, "offers")
            sample(p, "dispute")
        elif how == "fresh start":
            controls(p)
            p.locator('#modal [data-input="keep"]').check()
            p.keyboard.press("Escape")
            p.evaluate("location.hash = '#/login'")
            p.get_by_role("button", name="Start fresh").first.click()
            p.locator("#modal[open]").wait_for()
            p.wait_for_timeout(520)
            p.locator("#modal button", has_text="Start fresh").last.click()
            p.locator(".work").wait_for()
            s.check(
                "V04 Start fresh opens the same example as Operations",
                "Operations" in p.locator(".who").inner_text(),
                p.locator(".who").inner_text(),
            )
        else:
            p.locator('[data-act="signout"]:visible').first.click()
            p.locator(".land-foot").wait_for()
            enter(p, "ops", "dispute")
        go(p, "complaints")
        for _ in range(7):
            p.locator(".now button").first.click()
            p.wait_for_timeout(90)
        press(p, "Write the reply")
        t = p.locator("#modal textarea").input_value()
        s.check(
            f"V04 a draft reply is gone after a {how}", "first visitor" not in t and len(t) > 20, t
        )
        p.context.close()
s.done()
