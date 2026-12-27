"""Pilot browser journey. Run with a disposable TEST_DATABASE_URL and npm run test:pilot."""

import csv
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

from playwright.sync_api import expect, sync_playwright

STATEMENT = [(385000 + i * 10000, 10000, 220000, 2000) for i in range(6)]
RATIONALE = "At 9% the order fits the 10% sales stress. A 20% fall still leaves a shortfall."
PAUSE_REASON = "Pause while we check this fictional commitment limit."
PROMISE = "Fictional customer agreed to a partial payment."
LARGE_TEXT = Path("browser/large-table-text.js").read_text(encoding="utf-8")


def statement_summary():
    # Use the same six completed months and amounts on the scan and in the review form.
    now = datetime.now(timezone.utc)
    rows = []
    for i, figures in enumerate(STATEMENT):
        year, month = divmod(now.year * 12 + now.month - 7 + i, 12)
        cells = "".join(f"<td>{value:,}</td>" for value in figures)
        rows.append(f"<tr><td>{year}-{month + 1:02}</td>{cells}</tr>")
    return (
        "<style>td, th {padding: 4px 10px; text-align: right}</style>"
        "Statement summary in naira<table><tr><th>Month</th><th>Credits</th>"
        "<th>Excluded</th><th>Expenses</th><th>Debt</th></tr>" + "".join(rows) + "</table>"
    )


def screenshot(page, name):
    folder = os.getenv("PILOT_SCREENSHOTS")
    page.evaluate("document.fonts.ready")
    if folder:
        page.screenshot(path=Path(folder) / (name + ".png"), full_page=True)
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")


def button(page, name):
    page.get_by_role("button", name=name, exact=True).click()


def lender_page(page, name):
    nav = page.get_by_role("navigation", name="Lender workspace")
    nav.get_by_role("link", name=name, exact=True).click()
    expect(page.locator("h1")).to_have_text("Lender operations" if name == "Operations" else name)


def check_reflow(page, name):
    original = page.viewport_size
    try:
        for width in (320, 390, 640, 768, 1024, 1440):
            page.set_viewport_size({"width": width, "height": original["height"]})
            overflow = page.evaluate(
                """() => {
                    if (document.documentElement.scrollWidth <= window.innerWidth) return []
                    const visible = e => e.getBoundingClientRect().right > window.innerWidth + 1
                    return [...document.querySelectorAll('main *, header *')]
                        .filter(visible).map(e => e.tagName + '.' + e.className).slice(-8)
                        .concat(document.documentElement.scrollWidth)
                }"""
            )
            assert not overflow, (name, width, overflow)
            count, clipped = page.evaluate(LARGE_TEXT)
            if name in ("financial-reports", "servicing-arrears", "lender-operations"):
                assert count > 0, (name, width, "Expected a financial table")
            assert not clipped, (name, width, "200% table text", clipped)
    finally:
        page.set_viewport_size(original)


screens = set()


def check_workspace(page, name):
    screenshot(page, name)
    if name not in screens:
        check_reflow(page, name)
        screens.add(name)
    # Playwright evaluates the installed test script without changing the pilot's CSP.
    if not page.evaluate("Boolean(window.axe)"):
        page.evaluate(Path("node_modules/axe-core/axe.min.js").read_text(encoding="utf-8"))
    issues = page.evaluate(
        """async () => {
            const runOnly = ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']
            const { violations } = await axe.run(document, {runOnly})
            return violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary])
        }"""
    )
    assert not issues, (name, issues)


def login(page, role):
    button(page, "Sign in")
    page.get_by_role("link", name=role, exact=True).click()


def onboard_lender(page, choice, name):
    login(page, choice)
    expect(page.locator("h1")).to_have_text("Set up your lender profile")
    if choice == "Lender":
        check_workspace(page, "lender-profile")
    page.get_by_label("Display name").fill(name)
    page.get_by_label("Institution name").fill("Pilot Bank")
    page.get_by_role("checkbox").check()
    button(page, "Open lender workspace")


def fixture_command(fixture, shop, command):
    fixture.stdin.write(f"{command} {shop}\n")
    fixture.stdin.flush()
    assert fixture.stdout.readline().strip() == "ok"


def application(page, purpose, retry=False):
    page.get_by_role("link", name="New application").click()
    expect(page.get_by_label("Amount in naira")).to_be_visible()
    check_workspace(page, "new-application")
    amount = page.get_by_label("Amount in naira")
    if retry:
        amount.fill("25,00")
        page.context.set_offline(True)
        expect(page.locator("#connection-warning")).to_be_visible()
        page.context.set_offline(False)
        expect(page.locator("#connection-warning")).to_have_count(0)
        expect(amount).to_have_value("25,00")
        page.get_by_label("What will you buy?").fill("    ")
        button(page, "Submit application")
        expect(page.get_by_role("alert")).to_contain_text("3 highlighted fields")
        expect(amount).to_be_focused()
        expect(amount).to_have_attribute("aria-invalid", "true")
        check_workspace(page, "application-errors")
    amount.fill("250,000.50")
    expect(amount).to_have_attribute("aria-describedby", "h-amount")
    if retry:
        page.get_by_text("Estimate repayments before applying").click()
        sample = page.get_by_label("Example 90-day charge")
        estimate = page.locator("#example-costs")
        sample.select_option("9")
        expect(estimate).to_contain_text("₦272,500.55")
        expect(estimate.locator("dd").last).to_have_text("₦90,833.51")
        amount.fill("25,00")
        expect(estimate).not_to_contain_text("₦")
        amount.fill("250,000.50")
        sample.select_option("12")
        expect(estimate).to_contain_text("₦280,000.56")
        page.get_by_text("What happens after submission?").click()
        expect(page.get_by_text("Add a supplier invoice", exact=False)).to_be_visible()
        check_workspace(page, "application-cost-example")
    page.get_by_label("What will you buy?").fill(purpose)
    button(page, "Submit application")
    expect(page.get_by_role("checkbox")).not_to_be_checked()
    expect(page.get_by_role("checkbox")).to_be_focused()
    expect(amount).to_have_value("250,000.50")
    page.get_by_role("checkbox").check()

    def lose_response(route):
        assert route.request.post_data_json == {
            "principalKobo": 25000050,
            "purpose": purpose,
            "consent": True,
        }
        assert route.fetch().status == 201
        route.abort()

    if retry:
        page.route("**/loans", lose_response, times=1)
        button(page, "Submit application")
        expect(page.get_by_role("alert")).to_contain_text("Couldn’t reach Valo")
        amount.fill("260,000.00")
        button(page, "Submit application")
        expect(page.get_by_role("alert")).to_contain_text("Retry with the same details")
        amount.fill("250,000.50")
    button(page, "Submit application")
    expect(page.locator("h1")).to_have_text("₦250,000.50")
    expect(page.get_by_text(purpose, exact=True)).to_be_visible()
    if retry:
        page.get_by_text("Application ID", exact=True).click()
        expect(page.locator("main code")).to_have_text(page.url.split("/")[-1])
        check_workspace(page, "application-receipt")


def upload(owner, kind, description, *, replace=False):
    # Generate distinct, fictional scans in memory. No applicant files or image library needed.
    with owner.context.new_page() as sample:
        sample.set_viewport_size({"width": 760, "height": 300})
        sample.set_content(
            """<style>body { padding: 22px; font: 24px sans-serif; color: #0a4038; }
            h1 { font-size: 30px; } small { color: #943c12; }</style>
            <small>FICTIONAL SAMPLE · VALO TEST</small><h1>Palm &amp; Co</h1>"""
            + description
        )
        scan = sample.screenshot(full_page=True)
    card = owner.locator(f'article[data-kind="{kind}"]')
    card.locator("input[type=file]").set_input_files(
        {"name": f"{kind}.png", "mimeType": "image/png", "buffer": scan}
    )
    button(card, "Replace document" if replace else "Upload document")
    expect(card).to_contain_text("Pending review")


def review(lender, kind, reason=None):
    card = lender.locator(f'article[data-kind="{kind}"]')
    expect(card).to_contain_text("Pending review")
    button(card, "View document")
    image = card.locator("img")
    expect(image).to_be_visible()
    image.evaluate("img => img.decode()")
    button(card, "Enlarge page")
    assert image.evaluate("img => img.clientWidth > img.parentElement.clientWidth")
    button(card, "Fit page")
    card.get_by_label("Document decision").select_option("rejected" if reason else "verified")
    if reason:
        card.get_by_label("Reason for rejection").fill(reason)
    card.get_by_role("checkbox").check()
    if reason:
        check_workspace(lender, "lender-review")
    button(card, "Save review")
    expect(card).to_contain_text("Needs changes" if reason else "Verified")


def approval_blocked(lender):
    expect(lender.get_by_label("Decision", exact=True)).to_be_visible()
    expect(lender.locator('option[value="approved"]')).to_have_count(0)


def verify_documents(owner, lender):
    approval_blocked(lender)
    owner.get_by_role("link", name="Application documents").click()
    owner.get_by_label("Registered business name").fill("Palm & Co")
    owner.get_by_label("Registration number").fill("RC123456")
    owner.get_by_label("Business address").fill("12 Sample Road, Lagos")
    owner.get_by_label("Representative name").fill("Sample owner")
    owner.get_by_label("Role in the business").select_option("owner")
    owner.get_by_label("ID type").select_option("passport")
    owner.get_by_role("checkbox").check()
    check_workspace(owner, "owner-verification")
    button(owner, "Save verification details")
    registration = owner.locator('article[data-kind="registration"]')
    registration.locator("input[type=file]").set_input_files(
        {"name": "test.txt", "mimeType": "text/plain", "buffer": b"sample"}
    )
    button(registration, "Upload document")
    expect(registration.locator(".wrong")).to_contain_text("JPEG, PNG or PDF")
    upload(owner, "registration", "Registration · RC123456")
    upload(owner, "identity", "Sample owner · Passport")
    upload(owner, "address", "Sample Road, Lagos")
    upload(owner, "invoice", "Cedar Supplies · INV-0042 · Cartons · NGN 250,000.50")
    upload(owner, "statement", statement_summary())
    invoice = owner.locator('article[data-kind="invoice"]')
    button(invoice, "View document")
    expect(invoice.locator("img")).to_be_visible()
    expect(owner.get_by_role("button", name="Save review")).to_have_count(0)
    button(invoice, "Close document")
    expect(invoice.locator("img")).to_have_count(0)
    check_workspace(owner, "owner-documents")

    lender.get_by_role("link", name="Application documents").click()
    expect(lender.get_by_text("RC123456", exact=True)).to_be_visible()
    expect(lender.locator("input[type=file]")).to_have_count(0)
    button(lender, "Review business registration")
    expect(lender.locator('article[data-kind="registration"]')).to_be_focused()
    review(lender, "registration")
    review(lender, "identity")
    review(lender, "invoice")
    review(lender, "statement")
    reason = "Include the building number on the address evidence."
    review(lender, "address", reason)
    lender.get_by_role("link", name="Back to application").click()
    approval_blocked(lender)

    owner.reload()
    expect(owner.locator('article[data-kind="address"]')).to_contain_text(reason)
    button(owner, "Replace proof of address")
    expect(owner.locator('article[data-kind="address"]')).to_be_focused()
    check_workspace(owner, "owner-correction")
    with owner.context.new_page() as overview:
        overview.goto(owner.url.split("/loans/")[0])
        expect(overview.get_by_text("Replace the documents marked for changes")).to_be_visible()
        expect(overview.locator("main")).not_to_contain_text(reason)
        expect(overview).to_have_title("Applications · Valo SME")
        search = overview.get_by_label("Find an application")
        search.fill("CARTONS")
        expect(overview.locator(".pilot-row:visible")).to_have_count(1)
        overview.get_by_label("Stage", exact=True).select_option("closed")
        expect(overview.get_by_text("No matching applications.", exact=False)).to_be_visible()
        button(overview, "Clear filters")
        expect(search).to_be_focused()
        expect(overview.locator(".pilot-row:visible")).to_have_count(2)
        search.fill(owner.url.split("/loans/")[1].split("/")[0])
        expect(overview.locator(".pilot-row:visible")).to_contain_text("Buy cartons")
        overview.set_viewport_size({"width": 320, "height": 750})
        check_workspace(overview, "applications-narrow")
    upload(owner, "address", "12 Sample Road, Lagos", replace=True)
    owner.get_by_role("link", name="Back to application").click()
    lender.get_by_role("link", name="Application documents").click()
    review(lender, "address")
    expect(lender.get_by_text("5 of 5 documents verified")).to_be_visible()
    check_workspace(lender, "verified-documents")
    lender.get_by_role("link", name="Back to application").click()


def underwrite(lender):
    def assess(rate, risk, payment, gap, rationale, shot):
        lender.get_by_label("90-day charge (%)").fill(rate)
        button(lender, "Calculate affordability")
        expect(lender.get_by_text(risk, exact=True).first).to_be_visible()
        expect(lender.locator("main")).to_contain_text(payment)
        expect(lender.locator(".stress-line.binding")).to_contain_text(gap)
        lender.get_by_label("Underwriting rationale").fill(rationale)
        lender.get_by_role("checkbox").check()
        check_workspace(lender, shot)
        button(lender, "Save assessment")
        expect(lender.get_by_role("button", name="Revise assessment")).to_be_visible()
        expect(lender.locator("main")).to_contain_text(rationale)

    # Verification alone does not unlock approval. An unaffordable assessment must not either.
    approval_blocked(lender)
    link = lender.get_by_role("link", name="Credit assessment")
    link.click()
    button(lender, "View document")
    expect(lender.locator("main img")).to_be_visible()
    button(lender, "Close document")
    for i, row in enumerate(STATEMENT):
        for j, value in enumerate(row):
            lender.locator(f'input[name="m{i}-{j}"]').fill(str(value))
    rate = lender.get_by_label("90-day charge (%)")
    rate.fill("12.1")
    excluded = lender.locator('input[name="m2-1"]')
    excluded.fill(str(STATEMENT[2][0] + 1))
    button(lender, "Calculate affordability")
    expect(rate).to_be_focused()
    expect(lender.get_by_role("alert")).to_contain_text("2 highlighted fields")
    expect(lender.locator("main")).to_contain_text("Excluded credits cannot exceed")
    check_workspace(lender, "credit-errors")
    excluded.fill(str(STATEMENT[2][1]))
    first_note = "The proposed charge is too high for verified sales."
    assess(
        "12",
        "High risk",
        "₦93,333.52",
        "−₦1,333.52",
        first_note,
        "credit-high",
    )
    lender.get_by_role("link", name="Back to application").click()
    approval_blocked(lender)

    # Revise pricing only. All verified statement figures remain unchanged.
    link.click()
    button(lender, "Revise assessment")
    assess("9", "Watch risk", "₦90,833.52", "₦1,166.48", RATIONALE, "credit-preview")
    lender.get_by_text("Earlier assessments (1)").click()
    expect(lender.get_by_text(first_note, exact=True)).to_be_visible()
    check_workspace(lender, "credit-complete")
    lender.set_viewport_size({"width": 1360, "height": 850})
    check_workspace(lender, "credit-desktop")
    lender.set_viewport_size({"width": 390, "height": 850})
    lender.get_by_role("link", name="Back to application").click()


def review_approval(lender):
    lender.get_by_label("Decision", exact=True).select_option("approved")
    lender.get_by_role("checkbox").check()
    button(lender, "Record decision")


def pilot_controls(lender, fixture, shop):
    # An assignment permits review but does not grant authority to change the pilot.
    lender_page(lender, "Operations")
    admin = lender.get_by_role("link", name="Pilot administration", exact=True)
    expect(admin).to_have_count(0)
    fixture_command(fixture, shop, "grant-admin")
    button(lender, "Refresh")

    for paused in [True, False]:
        admin.click()
        expect(lender.locator("h1")).to_have_text("Pilot administration")
        form = lender.locator('form[data-form="controls"]')
        toggle = form.get_by_label("Pause lending")
        expect(toggle).to_be_checked(checked=not paused)
        toggle.set_checked(paused)
        if paused:
            form.get_by_label("Commitment limit in naira").fill("300,000")
        reason = PAUSE_REASON if paused else "Trial limit checked. Resume lending."
        form.get_by_label("Reason for change").fill(reason)
        form.locator('[name="confirmed"]').check()
        button(form, "Save controls")
        expect(lender.get_by_text("Pilot controls saved.")).to_be_visible()
        expect(toggle).to_be_checked(checked=paused)
        if paused:
            check_workspace(lender, "pilot-administration")
        lender_page(lender, "Operations")
        if paused:
            check_workspace(lender, "lender-operations-mobile")
        lender.get_by_role("link", name="Buy cartons").click()
        expect(lender.locator("h1")).to_have_text("₦250,000.50")
        if paused:
            review_approval(lender)
            expect(lender.get_by_role("alert")).to_contain_text("paused")
            lender_page(lender, "Operations")
    review_approval(lender)


def funding_form(page, action):
    return page.locator(f'form[data-form="funding-{action}"]')


def confirm_action(page, action, name):
    form = funding_form(page, action)
    checkbox = form.get_by_role("checkbox")
    expect(checkbox).not_to_be_checked()
    checkbox.check()
    button(form, name)


def open_funding(page):
    title = "Offer and disbursement"
    page.get_by_role("link", name=title, exact=True).click()
    expect(page.locator("h1")).to_have_text(title)


def check_invoice(page):
    invoice = page.locator('article[data-kind="invoice"]')
    button(invoice, "View document")
    expect(invoice.locator("img")).to_be_visible()
    button(invoice, "Close document")


def agreement(page):
    with page.expect_download() as saved:
        button(page, "Download agreement")
    assert saved.value.suggested_filename.endswith(".txt")
    document = saved.value.path().read_text(encoding="utf-8")
    for value in ["Palm & Co", "Pilot Bank", "Cedar Supplies", "INV-0042"]:
        assert value in document
    assert RATIONALE not in document
    return document


def printed_copy(page, label, kind):
    # Exercise the print layout without opening a system dialog.
    page.evaluate("() => { const print = window.print; window.print = () => window.print = print }")
    button(page, label)
    page.emulate_media(media="print")
    printed = page.locator(".print-" + kind)
    expect(printed).to_be_visible()
    expect(page.locator("main")).not_to_be_visible()
    copy = printed.text_content()
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    page.emulate_media(media="screen")
    expect(printed).to_have_count(0)
    return copy


def check_print(page, signed):
    button(page, "View document")
    expect(page.locator("main img")).to_be_visible()
    assert printed_copy(page, "Print agreement", "agreement") == signed
    button(page, "Close document")


def fund(owner, lender, checker, fixture, shop):
    open_funding(owner)
    expect(owner.locator("main")).not_to_contain_text("₦272,500.55")
    expect(funding_form(owner, "accept")).to_have_count(0)
    open_funding(lender)
    check_invoice(lender)
    lender.get_by_label("Supplier name").fill("Cedar Supplies")
    lender.get_by_label("Invoice reference").fill("INV-0042")
    check_workspace(lender, "issue-offer")
    confirm_action(lender, "issue", "Issue offer")
    expect(lender.get_by_text("Offer issued", exact=True).first).to_be_visible()
    expect(funding_form(lender, "accept")).to_have_count(0)

    button(owner, "Refresh")
    expect(funding_form(owner, "accept")).to_be_visible()
    expect(funding_form(owner, "sign")).to_have_count(0)
    expect(funding_form(owner, "reject")).to_have_count(1)
    for value in ["Cedar Supplies", "INV-0042", "₦272,500.55", "₦90,833.52", "₦90,833.51"]:
        expect(owner.locator("main")).to_contain_text(value)
    expect(owner.locator("main")).not_to_contain_text(RATIONALE)
    check_workspace(owner, "sme-offer")
    draft = agreement(owner)
    confirm_action(owner, "accept", "Accept offer")
    expect(funding_form(owner, "sign")).to_be_visible()
    expect(funding_form(owner, "accept")).to_have_count(0)
    agreement_copy = owner.locator(".agreement-copy")
    expect(agreement_copy).to_be_visible()
    terms = agreement_copy.text_content()
    assert terms and draft.startswith(terms)
    owner.set_viewport_size({"width": 390, "height": 850})
    owner.get_by_label("Representative name").fill("Another person")
    confirm_action(owner, "sign", "Sign agreement")
    expect(funding_form(owner, "sign").get_by_role("alert")).to_be_visible()
    button(owner, "Refresh")
    owner.get_by_label("Representative name").fill("Sample owner")
    check_workspace(owner, "sme-agreement")
    confirm_action(owner, "sign", "Sign agreement")
    expect(owner.get_by_text("Agreement signed", exact=True).first).to_be_visible()
    expect(funding_form(owner, "prepare")).to_have_count(0)
    signed = agreement(owner)
    assert signed.startswith(terms) and draft != signed and "Signed by Sample owner" in signed
    check_print(owner, signed)

    button(lender, "Refresh")
    expect(funding_form(lender, "prepare")).to_be_visible()
    assert agreement(lender) == signed
    confirm_action(lender, "prepare", "Prepare disbursement")
    expect(lender.get_by_text("Awaiting release", exact=True).first).to_be_visible()
    expect(funding_form(lender, "disburse")).to_have_count(0)

    # Another assigned reviewer needs a release grant and a personal invoice check.
    onboard_lender(checker, "Release officer", "Sample checker")
    checker.get_by_role("link", name="Buy cartons").click()
    open_funding(checker)
    expect(checker.locator("main")).not_to_contain_text(RATIONALE)
    expect(funding_form(checker, "disburse")).to_have_count(0)
    fixture_command(fixture, shop, "grant-release")
    button(checker, "Refresh")
    confirm_action(checker, "disburse", "Simulate disbursement")
    expect(funding_form(checker, "disburse").get_by_role("alert")).to_contain_text("invoice")
    button(checker, "Refresh")
    check_invoice(checker)
    check_workspace(checker, "release-review")

    # Simulate a lost acknowledgement after the server commits the release.
    def lose_receipt(route):
        assert route.request.method == "POST"
        assert route.fetch().status == 200
        route.abort()

    checker.route("**/funding", lose_receipt, times=1)
    confirm_action(checker, "disburse", "Simulate disbursement")
    expect(funding_form(checker, "disburse").get_by_role("alert")).to_contain_text(
        "Couldn’t reach Valo"
    )
    button(checker, "Simulate disbursement")
    receipt = checker.get_by_text(re.compile(r"^SIM-[\w-]+$"))
    expect(receipt).to_be_visible()
    reference = receipt.inner_text()
    expect(checker.locator(".pilot-history li")).to_have_count(5)
    expect(checker.locator("main")).to_contain_text("No money moved.")
    check_workspace(checker, "release-receipt")

    for page in (owner, lender, checker):
        page.reload()
        expect(page.locator("main")).to_contain_text(reference)
        expect(page.get_by_text("Disbursed", exact=True).first).to_be_visible()
        expect(page.locator('form[data-form^="funding-"]')).to_have_count(0)
        assert agreement(page) == signed
        if page == owner:
            check_workspace(owner, "sme-receipt")
        page.get_by_role("link", name="Back to application").click()
        expect(page.get_by_text("Disbursed", exact=True).first).to_be_visible()


def servicing_form(page, action):
    return page.locator(f'form[data-form="servicing-{action}"]')


def balance(page, amount):
    expect(page.locator(".servicing-balance .figure")).to_have_text(amount)


def record_payment(lender, reference, amount, received):
    form = servicing_form(lender, "record")
    form.get_by_label("Payment reference").fill(reference)
    form.get_by_label("Amount in naira").fill(amount)
    form.get_by_label("Date received").fill(received)
    form.get_by_role("checkbox").check()
    button(form, "Record repayment")
    payment = lender.locator("article[data-payment]").filter(has_text=reference)
    expect(payment).to_contain_text("Pending review")
    expect(servicing_form(lender, "reconcile")).to_have_count(0)


def match_payment(checker, reference, amount, received, *, mismatch=False):
    form = servicing_form(checker, "reconcile")
    form.get_by_label("Statement reference").fill(reference)
    figure = form.get_by_label("Statement amount in naira")
    form.get_by_label("Statement date").fill(received)
    form.get_by_role("checkbox").check()
    if mismatch:
        # A one-kobo difference must leave the entire receipt pending.
        figure.fill("40000.24")
        button(form, "Reconcile payment")
        expect(form.get_by_role("alert")).to_be_visible()
        balance(checker, "₦272,500.55")
        check_workspace(checker, "servicing-mismatch")
    figure.fill(amount)
    button(form, "Reconcile payment")
    payment = checker.locator("article[data-payment]").filter(has_text=reference)
    expect(payment).to_contain_text("Reconciled")
    return payment


def search_by_id(page, loan):
    url = loan.get_attribute("href")
    search = page.get_by_label("Search", exact=True)
    search.fill("missing loan")
    expect(loan).to_have_count(0)
    search.fill(url.split("/loans/")[1].split("/")[0].upper())
    expect(loan).to_be_visible()
    search.fill(url.split("/smes/")[1].split("/")[0])
    expect(loan).to_be_visible()
    search.clear()


def portfolio(page, mode, shot):
    page.get_by_role("link", name="Loan portfolio").click()
    expect(page.locator("h1")).to_have_text("Loan portfolio")
    filters = page.get_by_label("Show loans")
    plan = page.locator("summary", has_text="Due in the next 30 days")
    if mode == "review":
        expect(plan).to_contain_text("₦90,833.52")
        plan.click()
        expect(page.locator("main")).to_contain_text("Days 8–30")
        filters.select_option("week")
        expect(page.get_by_text("No loans match this filter.")).to_be_visible()
        filters.select_option("month")
        expect(page.get_by_role("link", name="Buy cartons")).to_be_visible()
    else:
        expect(plan).to_have_count(0)
    filters.select_option("follow")
    expect(page.get_by_text("No loans match this filter.")).to_be_visible()
    filters.select_option("repaid" if mode == "review" else "review")
    expect(page.get_by_text("No loans match this filter.")).to_be_visible()
    button(page, "Clear filters")
    expect(filters).to_have_value("all")
    expect(page.get_by_label("Search", exact=True)).to_be_focused()
    filters.select_option(mode)
    loan = page.get_by_role("link", name="Buy cartons")
    expect(loan).to_be_visible()
    expect(loan).to_contain_text("1 awaiting review" if mode == "review" else "Paid in full")
    expect(page.get_by_text("Restock rice & spices")).to_have_count(0)
    search_by_id(page, loan)
    check_workspace(page, shot)
    loan.click()
    expect(page.locator("h1")).to_have_text("Loan servicing")


def promise_payment(lender, today, note):
    lender_page(lender, "Collections")
    cases = lender.get_by_label("Show cases")
    cases.select_option("mine")
    loan = lender.get_by_role("link", name="Buy cartons")
    expect(loan).to_have_count(0)
    cases.select_option("unassigned")
    search_by_id(lender, loan)
    loan.click()
    expect(lender.locator("h1")).to_have_text("Collections case")
    expect(lender.locator("main")).to_contain_text(note)
    form = lender.locator('form[data-form="case"]')
    for action in ["claim", "promise"]:
        form.get_by_label("Case action").select_option(action)
        if action == "promise":
            form.get_by_label("Promised amount in naira").fill("40,000.25")
            form.get_by_label("Follow-up date").fill((today + timedelta(days=3)).isoformat())
        form.get_by_label("Case note").fill(PROMISE if action == "promise" else "I will follow up.")
        form.locator('[name="confirmed"]').check()
        button(form, "Save case update")
        expect(lender.get_by_text("Case update saved.")).to_be_visible()
    expect(lender.locator("main")).to_contain_text("Open promise")
    check_workspace(lender, "collections-case")
    lender.get_by_role("link", name="Loan servicing", exact=True).click()
    expect(lender.get_by_text(PROMISE, exact=True)).to_be_visible()


def export_rows(page, button_name, filename):
    with page.expect_download() as saved:
        button(page, button_name)
    assert saved.value.suggested_filename == filename
    with saved.value.path().open(encoding="utf-8-sig", newline="") as source:
        rows = list(csv.reader(source))
    assert RATIONALE not in str(rows) and PROMISE not in str(rows)
    assert PAUSE_REASON not in str(rows)
    return rows[1:]


def financial_report(lender, today, reference):
    # Capture both the aged disbursement and today's actual reconciled payment.
    start = (today - timedelta(days=38)).isoformat()
    end = today.isoformat()
    lender_page(lender, "Financial reports")
    lender.get_by_label("From", exact=True).fill(start)
    lender.get_by_label("To", exact=True).fill(end)
    with lender.expect_response(lambda r: "/v1/reports?" in r.url) as result:
        button(lender, "Run report")
    assert result.value.ok
    main = lender.locator("main")
    for value in ["₦250,000.50", "₦40,000.25", "₦32,500.23", "₦7,500.02"]:
        expect(main).to_contain_text(value)
    check_workspace(lender, "financial-reports")
    period = f"{start}-{end}.csv"
    balances = export_rows(lender, "Download CSV", "valo-loans-" + period)
    assert len(balances) == 1
    assert {"250000.50", "40000.25", "32500.23", "7500.02", "217500.27", "15000.03"} <= set(
        balances[0]
    )
    entries = export_rows(lender, "Download entries", "valo-entries-" + period)
    assert len(entries) == 2
    assert "250000.50" in entries[0]
    assert {"40000.25", reference} <= set(entries[1])

    # Unapplied changes must not export the previous report under the new selection.
    business = lender.get_by_label("Business", exact=True)
    shop = balances[0][3]
    business.select_option(shop)
    button(lender, "Download CSV")
    expect(lender.get_by_role("alert")).to_contain_text("Run report to apply")
    with lender.expect_response(lambda r: f"smeId={shop}" in r.url) as scoped:
        button(lender, "Run report")
    assert scoped.value.ok
    expect(lender.locator("#file-error")).to_have_count(0)
    expect(business).to_have_value(shop)
    period = f"{start}-{end}-{shop[:8]}.csv"
    assert export_rows(lender, "Download CSV", "valo-loans-" + period) == balances
    assert export_rows(lender, "Download entries", "valo-entries-" + period) == entries
    copy = printed_copy(lender, "Print summary", "report")
    assert shop in copy and "Closing balance  ₦232,500.30" in copy
    assert reference not in copy and "Palm & Co" not in copy and PROMISE not in copy
    lender.get_by_role("link", name="Last 30 days").click()
    expect(lender.get_by_label("From", exact=True)).to_have_value(
        (today - timedelta(days=29)).isoformat()
    )
    expect(business).to_have_value(shop)


def check_statement(page, reference, private_note):
    with page.expect_download() as download:
        button(page, "Download statement")
    saved = download.value
    assert saved.suggested_filename.startswith("valo-statement-")
    copy = saved.path().read_text(encoding="utf-8")
    for value in (reference, "₦232,500.30", "₦50,833.27", "₦7,500.02", "₦32,500.23"):
        assert value in copy
    for value in (private_note, RATIONALE, PAUSE_REASON, PROMISE):
        assert value not in copy
    assert printed_copy(page, "Print statement", "statement") == copy
    return copy


def reverse_and_correct(owner, lender, checker, reference, day):
    reason = "The fictional payer corrected the receipt reference."
    lender.locator("summary", has_text="Request reversal").click()
    request = servicing_form(lender, "request_reversal")
    request.get_by_label("Reason").fill(reason)
    request.get_by_role("checkbox").check()
    button(request, "Request reversal")
    expect(lender.get_by_text("Reversal pending", exact=True)).to_be_visible()
    expect(servicing_form(lender, "reverse")).to_have_count(0)
    balance(lender, "₦232,500.30")
    owner.reload()
    balance(owner, "₦232,500.30")
    expect(owner.locator("main")).not_to_contain_text("Reversal pending")
    expect(owner.locator("main")).not_to_contain_text(reason)

    button(checker, "Refresh")
    checker.locator("summary", has_text="Approve reversal").click()
    approve = servicing_form(checker, "reverse")
    approve.get_by_role("checkbox").check()
    check_workspace(checker, "approve-reversal")
    button(approve, "Approve reversal")
    balance(checker, "₦272,500.55")
    for page in (owner, lender):
        button(page, "Refresh")
        balance(page, "₦272,500.55")
        expect(page.locator("article[data-payment] .tag")).to_have_text("Reversed")
    with owner.expect_download() as saved:
        button(owner, "Download statement")
    copy = saved.value.path().read_text(encoding="utf-8")
    assert "Reversed " in copy and reference in copy and reason not in copy
    assert "Outstanding balance  ₦272,500.55" in copy

    # Both entries survive, while net receipts and principal/charge movements return to zero.
    with lender.context.new_page() as report:
        report.goto(lender.url.split("#")[0] + f"#/reports?from={day}&to={day}")
        entries = export_rows(report, "Download entries", f"valo-entries-{day}-{day}.csv")
        assert [entry[-3:] for entry in entries] == [
            ["Receipt", reference, "40000.25"],
            ["Reversal", reference, "40000.25"],
        ]
        rows = export_rows(report, "Download CSV", f"valo-loans-{day}-{day}.csv")
        assert len(rows) == 1
        assert rows[0][10:15] == ["40000.25", "40000.25", "0.00", "0.00", "0.00"]
        assert rows[0][-2:] == ["250000.50", "22500.05"]
        check_workspace(report, "reversal-report")

    corrected = reference + "-C"
    record_payment(lender, corrected, "40000.25", day)
    button(checker, "Refresh")
    match_payment(checker, corrected, "40000.25", day)
    balance(checker, "₦232,500.30")
    button(lender, "Refresh")
    balance(lender, "₦232,500.30")


def service_loan(owner, lender, checker, fixture, shop):
    today = datetime.now(ZoneInfo("Africa/Lagos")).date()
    # A fresh reference for each run, even on a reused disposable database.
    first = f"PALM-{shop.hex[:8].upper()}-01"
    second = f"PALM-{shop.hex[:8].upper()}-02"
    note = "Fictional call. Check the next statement for the remaining instalment."
    owner.get_by_role("link", name="Loan servicing").click()
    balance(owner, "₦272,500.55")
    expect(owner.get_by_text("Current", exact=True).first).to_be_visible()
    expect(owner.get_by_role("link", name="Loan portfolio")).to_have_count(0)
    expect(owner.get_by_role("navigation", name="Lender workspace")).to_have_count(0)

    # Use the isolated fixture to age the disbursement. Neither browser sets the clock.
    fixture_command(fixture, shop, "age")
    lender.set_viewport_size({"width": 1360, "height": 850})
    lender.get_by_role("link", name="Loan servicing").click()
    expect(lender.get_by_text("Overdue", exact=True).first).to_be_visible()
    expect(lender.locator("main")).to_contain_text("₦90,833.52 in arrears")
    expect(lender.locator("main")).to_contain_text("7 days past due")
    follow = servicing_form(lender, "follow_up")
    follow.get_by_label("Action taken").select_option("promise")
    follow.get_by_label("Private note").fill(note)
    follow.get_by_label("Follow-up date").fill((today + timedelta(days=3)).isoformat())
    follow.get_by_role("checkbox").check()
    button(follow, "Save follow-up")
    expect(lender.get_by_text(note, exact=True)).to_be_visible()
    check_workspace(lender, "servicing-arrears")
    promise_payment(lender, today, note)
    record_payment(lender, first, "40000.25", today.isoformat())
    balance(lender, "₦272,500.55")
    portfolio(lender, "review", "servicing-portfolio")

    owner.reload()
    balance(owner, "₦272,500.55")
    with owner.expect_download() as before:
        button(owner, "Download statement")
    assert first not in before.value.path().read_text(encoding="utf-8")
    expect(owner.locator("main")).not_to_contain_text(note)
    expect(owner.locator("main")).not_to_contain_text(PROMISE)
    expect(owner.locator("main")).not_to_contain_text(first)
    expect(owner.locator('form[data-form^="servicing-"]')).to_have_count(0)
    # Pasting a lender's deep link must never expose a collection file to an SME.
    with owner.context.new_page() as other:
        other.goto(owner.url.removesuffix("/servicing") + "/collections")
        expect(other.locator("h1")).to_have_text("₦250,000.50")
        expect(other.locator("main")).not_to_contain_text(PROMISE)
    lender_page(checker, "Collections")
    checker.get_by_role("link", name="Buy cartons").click()
    expect(checker.locator("h1")).to_have_text("Collections case")
    expect(checker.locator("main")).to_contain_text("Open promise")
    expect(checker.locator('form[data-form="case"]')).to_have_count(0)
    lender_page(checker, "Operations")
    expect(checker.get_by_role("link", name="Pilot administration")).to_have_count(0)
    for value in ["₦272,500.55", "₦90,833.52", "₦40,000.25"]:
        expect(checker.locator("main")).to_contain_text(value)
    # Pending receipts must leave the month-to-date principal and arrears untouched.
    period = checker.get_by_role("row").filter(has_text="Month to date")
    expect(period).to_contain_text("₦250,000.50")
    expect(period).to_contain_text("₦90,833.52")
    chart = checker.locator(".balance-chart")
    expect(chart.get_by_role("link")).to_have_count(6)
    chart.get_by_role("link").last.click()
    expect(checker.locator("h1")).to_have_text("Financial reports")
    expect(checker.get_by_label("From", exact=True)).to_have_value(today.replace(day=1).isoformat())
    expect(checker.get_by_label("To", exact=True)).to_have_value(today.isoformat())
    lender_page(checker, "Operations")
    checker.get_by_role("link", name="Collections due (0)").click()
    expect(checker.get_by_label("Show cases")).to_have_value("due")
    expect(checker.locator("#desk-empty")).to_be_visible()
    button(checker, "Clear filters")
    expect(checker.get_by_label("Show cases")).to_have_value("all")
    expect(checker.get_by_role("link", name="Buy cartons")).to_be_visible()
    lender_page(checker, "Operations")
    checker.get_by_label("Stage", exact=True).select_option("reconciliation")
    search_by_id(checker, checker.get_by_role("link", name="Buy cartons"))
    check_workspace(checker, "lender-operations")
    checker.get_by_role("link", name="Buy cartons").click()
    expect(checker.get_by_text("Pending review", exact=True).first).to_be_visible()
    # The claim also protects the original servicing form from a second collector.
    expect(servicing_form(checker, "follow_up")).to_have_count(0)
    # Release authority alone does not allow reconciliation.
    expect(servicing_form(checker, "reconcile")).to_have_count(0)
    fixture_command(fixture, shop, "grant-reconcile")
    button(checker, "Refresh")
    payment = match_payment(checker, first, "40000.25", today.isoformat(), mismatch=True)
    expect(payment).to_contain_text("₦7,500.02")
    expect(payment).to_contain_text("₦32,500.23")
    balance(checker, "₦232,500.30")
    expect(checker.locator("main")).to_contain_text("₦50,833.27 in arrears")
    check_workspace(checker, "servicing-allocation")

    # A stale tab cannot save an old statement, even before refreshing.
    button(owner, "Download statement")
    expect(owner.get_by_role("alert")).to_contain_text("record has changed")

    # A reconciled partial payment keeps this promise, but leaves the loan in arrears.
    financial_report(lender, today, first)
    lender.set_viewport_size({"width": 390, "height": 850})
    lender_page(lender, "Collections")
    lender.get_by_label("Show cases").select_option("mine")
    expect(lender.locator("main")).to_contain_text("Kept promise")
    expect(lender.locator("main")).to_contain_text("₦50,833.27")
    check_workspace(lender, "collections-queue")
    lender.get_by_role("link", name="Buy cartons").click()
    lender.get_by_role("link", name="Loan servicing", exact=True).click()
    balance(lender, "₦232,500.30")

    owner.reload()
    balance(owner, "₦232,500.30")
    expect(owner.locator("main")).to_contain_text(first)
    expect(owner.locator("main")).not_to_contain_text(note)
    expect(owner.locator("main")).not_to_contain_text(RATIONALE)
    check_workspace(owner, "servicing-sme")
    assert check_statement(owner, first, note) == check_statement(lender, first, note)
    with owner.context.new_page() as overview:
        overview.goto(owner.url.split("/loans/")[0])
        expect(overview.locator(".servicing-metrics")).to_contain_text("₦232,500.30")
        plan = overview.locator("summary", has_text="Due in the next 30 days")
        expect(plan).to_contain_text("₦90,833.52")
        plan.click()
        check_workspace(overview, "owner-repayment-plan")
        expect(overview.locator(".pilot-row").filter(has_text="Buy cartons")).to_contain_text(
            "₦50,833.27 due now"
        )
        expect(overview.locator("main")).not_to_contain_text(PROMISE)
        expect(overview.locator("main")).not_to_contain_text(note)

    reverse_and_correct(owner, lender, checker, first, today.isoformat())
    # The last receipt clears the first instalment and both future instalments.
    record_payment(lender, second, "232500.30", today.isoformat())
    button(checker, "Refresh")
    payoff = match_payment(checker, second, "232500.30", today.isoformat())
    expect(payoff.get_by_role("rowheader")).to_have_count(3)
    lender_page(checker, "Collections")
    expect(checker.locator("main")).to_contain_text("No loans in arrears.")
    portfolio(checker, "repaid", "servicing-portfolio-repaid")
    for page in (owner, lender, checker):
        page.reload()
        balance(page, "₦0")
        expect(page.get_by_text("Repaid", exact=True).first).to_be_visible()
        expect(page.locator("article[data-payment]")).to_have_count(3)
        expect(servicing_form(page, "record")).to_have_count(0)
        expect(servicing_form(page, "follow_up")).to_have_count(0)
        if page == owner:
            expect(page.locator("main")).not_to_contain_text(note)
            expect(page.locator('form[data-form^="servicing-"]')).to_have_count(0)
            check_workspace(page, "servicing-repaid")
        page.get_by_role("link", name="Back to application").click()
        expect(page.get_by_text("Disbursed", exact=True).first).to_be_visible()
        expect(page.get_by_text("Repaid", exact=True)).to_be_visible()


def expiry_notice(owner):
    # Move only this tab's displayed deadline. The server still determines actual access.
    def near_expiry(route):
        response = route.fetch()
        headers = response.headers
        now = int(parsedate_to_datetime(headers["date"]).timestamp())
        headers["x-valo-expires"] = str(now + 90)
        route.fulfill(response=response, headers=headers)

    state = owner.context.storage_state()
    with owner.context.browser.new_context(storage_state=state) as isolated:
        tab = isolated.new_page()
        tab.clock.install()
        tab.route("**/v1/me", near_expiry, times=1)
        tab.goto(owner.url)
        expect(tab.locator("#expiry-warning")).to_contain_text("under two minutes")
        expect(tab.locator("h1")).to_have_text("Palm & Co")
        tab.clock.fast_forward(91000)
        expect(tab.locator("h1")).to_have_text("Sign in to Valo")
        expect(tab.locator("main")).not_to_contain_text("Palm & Co")
        expect(tab.locator("#expiry-warning")).to_have_count(0)

    # Even a non-JSON 401 from an intermediary must clear the visible application.
    with owner.context.new_page() as tab:
        tab.goto(owner.url)
        expect(tab.locator("h1")).to_have_text("Palm & Co")
        tab.route(
            "**/v1/me",
            lambda route: route.fulfill(status=401, content_type="text/html", body="gateway error"),
        )
        button(tab, "Refresh")
        expect(tab.locator("h1")).to_have_text("Sign in to Valo")
        expect(tab.locator("body")).not_to_contain_text("gateway error")


def journey(browser, fixture, origin):
    errors = []

    def window(width):
        context = browser.new_context(viewport={"width": width, "height": 850})
        page = context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin)
        expect(page.locator("h1")).to_have_text("Sign in to Valo")
        return page

    owner = window(1360)
    check_workspace(owner, "login")
    for choice, message in [
        ("Cancel", "Sign-in cancelled"),
        ("No MFA", "Lenders need multi-factor authentication"),
        ("Not invited", "no active invitation"),
    ]:
        login(owner, choice)
        expect(owner.locator("main [role=status]")).to_contain_text(message)
        assert not owner.context.cookies(origin)

    login(owner, "SME owner")
    expect(owner.locator("h1")).to_have_text("Set up your SME profile")
    assert owner.context.cookies(origin)[0]["httpOnly"]
    assert not owner.evaluate("document.cookie || localStorage.length || sessionStorage.length")
    check_workspace(owner, "owner-profile")
    owner.get_by_label("Display name").fill("Sample owner")
    owner.get_by_role("checkbox").check()
    button(owner, "Continue")
    expect(owner.locator("h1")).to_have_text("Add your first business")
    owner.reload()
    expect(owner.get_by_label("Business name")).to_be_visible()
    check_workspace(owner, "add-business")
    owner.get_by_label("Business name").fill("Palm & Co")
    button(owner, "Add business")
    expect(owner.locator("h1")).to_have_text("Palm & Co")
    shop = UUID(owner.url.split("/")[-1])
    expiry_notice(owner)
    owner.get_by_text("Business ID", exact=True).click()
    expect(owner.locator("code")).to_have_text(str(shop))
    application(owner, "Restock rice & spices", retry=True)
    owner.get_by_role("link", name="All applications").click()
    expect(owner.get_by_role("heading", name="Applications (1)")).to_be_visible()
    check_workspace(owner, "owner-applications")
    owner.get_by_role("link", name="Add another business").click()
    owner.get_by_label("Business name").fill("Second shop")
    button(owner, "Add business")
    expect(owner.locator("h1")).to_have_text("Second shop")
    expect(owner.get_by_text("No applications yet")).to_be_visible()
    owner.get_by_label("Your businesses").select_option(label="Palm & Co")
    owner.get_by_role("link", name="Restock rice").click()
    expect(owner.locator("h1")).to_have_text("₦250,000.50")

    lender = window(390)
    onboard_lender(lender, "Lender", "Sample lender")
    expect(lender.get_by_text("No businesses assigned yet")).to_be_visible()
    fixture_command(fixture, shop, "grant")
    button(lender, "Refresh")
    expect(lender.locator("h1")).to_have_text("Palm & Co")
    expect(lender.locator("option")).to_have_count(1)
    expect(lender.get_by_text("New application")).to_have_count(0)
    check_workspace(lender, "assigned-business")
    lender.get_by_role("link", name="Restock rice").click()
    button(lender, "Start review")
    lender.get_by_label("Decision", exact=True).select_option("declined")
    lender.get_by_label("Reason for declining").fill("Please revise the stock estimate.")
    lender.get_by_role("checkbox").check()
    check_workspace(lender, "lender-decision")
    button(lender, "Record decision")
    expect(lender.get_by_text("Declined").first).to_be_visible()

    # The owner's old version cannot silently overwrite the lender's decision.
    owner.get_by_role("checkbox").check()
    button(owner, "Withdraw application")
    expect(owner.get_by_role("alert")).to_contain_text("Loan changed")
    button(owner, "Refresh")
    expect(owner.get_by_text("Please revise the stock estimate.")).to_be_visible()
    expect(owner.get_by_text("Withdraw application")).to_have_count(0)
    owner.get_by_role("link", name="All applications").click()
    application(owner, "Buy cartons")
    lender.get_by_role("link", name="All applications").click()
    lender.get_by_role("link", name="Buy cartons").click()
    button(lender, "Start review")
    verify_documents(owner, lender)
    underwrite(lender)
    pilot_controls(lender, fixture, shop)
    expect(lender.get_by_text("Approved").first).to_be_visible()
    lender.get_by_role("link", name="Credit assessment").click()
    expect(lender.locator("main")).to_contain_text(RATIONALE)
    for name in ["Revise assessment", "Calculate affordability", "Save assessment"]:
        expect(lender.get_by_role("button", name=name)).to_have_count(0)
    lender.get_by_role("link", name="Back to application").click()
    expect(lender.get_by_text("Approved").first).to_be_visible()
    owner.reload()
    expect(owner.get_by_text("Approved").first).to_be_visible()
    expect(owner.get_by_role("link", name="Loan servicing")).to_have_count(0)
    expect(owner.get_by_role("link", name="Credit assessment")).to_have_count(0)
    expect(owner.locator("main")).not_to_contain_text(RATIONALE)
    expect(owner.locator("main")).not_to_contain_text(PAUSE_REASON)
    check_workspace(owner, "decision-history")
    owner.get_by_role("link", name="Application documents").click()
    expect(owner.get_by_text("5 of 5 documents verified")).to_be_visible()
    expect(owner.locator("input[type=file]")).to_have_count(0)
    owner.get_by_role("link", name="Back to application").click()
    expect(owner.get_by_text("Approved").first).to_be_visible()

    checker = window(1360)
    fund(owner, lender, checker, fixture, shop)
    service_loan(owner, lender, checker, fixture, shop)
    # Losing the session in another tab prevents an export from an already open page.
    with owner.context.new_page() as stale:
        stale.goto(owner.url + "/servicing")
        balance(stale, "₦0")
        downloads = []
        stale.on("download", downloads.append)
        owner.context.clear_cookies()
        button(stale, "Download statement")
        expect(stale.locator("h1")).to_have_text("Sign in to Valo")
        assert not downloads
    owner.reload()
    login(owner, "SME owner")
    owner.get_by_label("Your businesses").select_option(label="Palm & Co")
    owner.get_by_role("link", name="Buy cartons").click()
    expect(owner.get_by_text("Disbursed", exact=True).first).to_be_visible()

    for page, role in [(owner, "SME owner"), (lender, "Lender"), (checker, "Release officer")]:
        other = page.context.new_page()
        other.goto(page.url)
        expect(other.get_by_text("Disbursed").first).to_be_visible()
        button(page, "Sign out")
        expect(other.locator("h1")).to_have_text("Sign in to Valo")
        expect(other.get_by_text("Disbursed")).to_have_count(0)
        other.close()
        expect(page.locator("h1")).to_have_text("Sign in to Valo")
        assert not page.context.cookies(origin)
        login(page, role)
        expect(page.get_by_role("button", name="Refresh")).to_be_visible()
        expect(page.get_by_label("Display name")).to_have_count(0)
        page.context.clear_cookies()
        button(page, "Refresh")
        expect(page.locator("h1")).to_have_text("Sign in to Valo")
        expect(page.get_by_text("Your session has expired.", exact=False)).to_be_visible()
    login(lender, "Lender")
    expect(lender.get_by_role("link", name="Buy cartons")).to_be_visible()
    lender_page(lender, "Financial reports")
    expect(lender.get_by_label("Business", exact=True)).to_contain_text("Palm & Co")
    fixture_command(fixture, shop, "revoke")
    lender.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(lender.get_by_role("alert")).to_contain_text("no longer available")
    expect(lender.locator("body")).not_to_contain_text("Palm & Co")
    expect(lender.get_by_role("button", name="Download CSV")).to_have_count(0)
    button(lender, "Sign out")
    expect(lender.locator("h1")).to_have_text("Sign in to Valo")
    assert not errors, errors


def run_browser(name):
    screens.clear()
    with subprocess.Popen(
        ["node", "backend/browser-fixture.mjs"],
        text=True,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    ) as fixture:
        try:
            origin = fixture.stdout.readline().strip()
            assert origin.startswith("http://127.0.0.1:"), "Pilot fixture did not start"
            with sync_playwright() as pw:
                binary = os.getenv("CHROME_BIN") if name == "chromium" else None
                browser = getattr(pw, name).launch(executable_path=binary)
                try:
                    journey(browser, fixture, origin)
                finally:
                    browser.close()
        finally:
            if fixture.poll() is None:
                fixture.stdin.write("stop\n")
                fixture.stdin.flush()
                fixture.wait(timeout=10)
        assert fixture.returncode == 0
    print(f"Pilot browser checks passed in {name}, {len(screens)} screen states", flush=True)


if __name__ == "__main__":
    for engine in os.getenv("PILOT_ENGINES", "chromium").split(","):
        if engine not in ("chromium", "firefox", "webkit"):
            raise ValueError("Choose chromium, firefox or webkit for PILOT_ENGINES.")
        print(f"Running the pilot journey in {engine}", flush=True)
        run_browser(engine)
