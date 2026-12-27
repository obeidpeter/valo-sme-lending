"""Pilot browser journey. Run with a disposable TEST_DATABASE_URL and npm run test:pilot."""

import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

from playwright.sync_api import expect, sync_playwright

STATEMENT = [(385000 + i * 10000, 10000, 220000, 2000) for i in range(6)]
RATIONALE = "At 9% the order fits the 10% sales stress. A 20% fall still leaves a shortfall."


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
    if folder:
        page.evaluate("document.fonts.ready")
        page.screenshot(path=Path(folder) / (name + ".png"), full_page=True)
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")


def button(page, name):
    page.get_by_role("button", name=name, exact=True).click()


def login(page, role):
    button(page, "Sign in")
    page.get_by_role("link", name=role, exact=True).click()


def application(page, purpose, retry=False):
    page.get_by_role("link", name="New application").click()
    page.get_by_label("Amount in naira").fill("250,000.50")
    page.get_by_label("What will you buy?").fill(purpose)
    button(page, "Submit application")
    expect(page.get_by_role("checkbox")).not_to_be_checked()
    page.get_by_role("checkbox").check()

    def lose_response(route):
        assert route.fetch().status == 201
        route.abort()

    if retry:
        page.route("**/loans", lose_response, times=1)
        button(page, "Submit application")
        expect(page.get_by_role("alert")).to_contain_text("Couldn’t reach Valo")
    button(page, "Submit application")
    expect(page.locator("h1")).to_have_text("₦250,000.50")
    expect(page.get_by_text(purpose, exact=True)).to_be_visible()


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
        screenshot(lender, "lender-review")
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
    screenshot(owner, "owner-verification")
    button(owner, "Save verification details")
    upload(owner, "registration", "Registration · RC123456")
    upload(owner, "identity", "Sample owner · Passport")
    upload(owner, "address", "Sample Road, Lagos")
    upload(owner, "invoice", "Stock order · Cartons · NGN 250,000.50")
    upload(owner, "statement", statement_summary())
    invoice = owner.locator('article[data-kind="invoice"]')
    button(invoice, "View document")
    expect(invoice.locator("img")).to_be_visible()
    expect(owner.get_by_role("button", name="Save review")).to_have_count(0)
    button(invoice, "Close document")
    expect(invoice.locator("img")).to_have_count(0)
    screenshot(owner, "owner-documents")

    lender.get_by_role("link", name="Application documents").click()
    expect(lender.get_by_text("RC123456", exact=True)).to_be_visible()
    expect(lender.locator("input[type=file]")).to_have_count(0)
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
    screenshot(owner, "owner-correction")
    upload(owner, "address", "12 Sample Road, Lagos", replace=True)
    owner.get_by_role("link", name="Back to application").click()
    lender.get_by_role("link", name="Application documents").click()
    review(lender, "address")
    expect(lender.get_by_text("5 of 5 documents verified")).to_be_visible()
    screenshot(lender, "verified-documents")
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
        screenshot(lender, shot)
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
    screenshot(lender, "credit-complete")
    lender.set_viewport_size({"width": 1360, "height": 850})
    screenshot(lender, "credit-desktop")
    lender.set_viewport_size({"width": 390, "height": 850})
    lender.get_by_role("link", name="Back to application").click()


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
    screenshot(owner, "login")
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
    screenshot(owner, "owner-profile")
    owner.get_by_label("Display name").fill("Sample owner")
    owner.get_by_role("checkbox").check()
    button(owner, "Continue")
    expect(owner.locator("h1")).to_have_text("Add your first business")
    owner.reload()
    owner.get_by_label("Business name").fill("Palm & Co")
    button(owner, "Add business")
    expect(owner.locator("h1")).to_have_text("Palm & Co")
    shop = UUID(owner.url.split("/")[-1])
    owner.get_by_text("Business ID", exact=True).click()
    expect(owner.locator("code")).to_have_text(str(shop))
    application(owner, "Restock rice & spices", retry=True)
    owner.get_by_role("link", name="All applications").click()
    expect(owner.get_by_role("heading", name="Applications (1)")).to_be_visible()
    screenshot(owner, "owner-applications")
    owner.get_by_role("link", name="Add another business").click()
    owner.get_by_label("Business name").fill("Second shop")
    button(owner, "Add business")
    expect(owner.locator("h1")).to_have_text("Second shop")
    expect(owner.get_by_text("No applications yet")).to_be_visible()
    owner.get_by_label("Your businesses").select_option(label="Palm & Co")
    owner.get_by_role("link", name="Restock rice").click()
    expect(owner.locator("h1")).to_have_text("₦250,000.50")

    lender = window(390)
    login(lender, "Lender")
    expect(lender.locator("h1")).to_have_text("Set up your lender profile")
    screenshot(lender, "lender-profile")
    lender.get_by_label("Display name").fill("Sample lender")
    lender.get_by_label("Institution name").fill("Pilot Bank")
    lender.get_by_role("checkbox").check()
    button(lender, "Open lender workspace")
    expect(lender.get_by_text("No businesses assigned yet")).to_be_visible()
    fixture.stdin.write(f"grant {shop}\n")
    fixture.stdin.flush()
    assert fixture.stdout.readline().strip() == "granted"
    button(lender, "Refresh")
    expect(lender.locator("h1")).to_have_text("Palm & Co")
    expect(lender.locator("option")).to_have_count(1)
    expect(lender.get_by_text("New application")).to_have_count(0)
    screenshot(lender, "assigned-business")
    lender.get_by_role("link", name="Restock rice").click()
    button(lender, "Start review")
    lender.get_by_label("Decision", exact=True).select_option("declined")
    lender.get_by_label("Reason for declining").fill("Please revise the stock estimate.")
    lender.get_by_role("checkbox").check()
    screenshot(lender, "lender-decision")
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
    lender.get_by_label("Decision", exact=True).select_option("approved")
    lender.get_by_role("checkbox").check()
    button(lender, "Record decision")
    expect(lender.get_by_text("Approved").first).to_be_visible()
    lender.get_by_role("link", name="Credit assessment").click()
    expect(lender.locator("main")).to_contain_text(RATIONALE)
    for name in ["Revise assessment", "Calculate affordability", "Save assessment"]:
        expect(lender.get_by_role("button", name=name)).to_have_count(0)
    lender.get_by_role("link", name="Back to application").click()
    expect(lender.get_by_text("Approved").first).to_be_visible()
    owner.reload()
    expect(owner.get_by_text("Approved").first).to_be_visible()
    expect(owner.get_by_role("link", name="Credit assessment")).to_have_count(0)
    expect(owner.locator("main")).not_to_contain_text(RATIONALE)
    screenshot(owner, "decision-history")
    owner.get_by_role("link", name="Application documents").click()
    expect(owner.get_by_text("5 of 5 documents verified")).to_be_visible()
    expect(owner.locator("input[type=file]")).to_have_count(0)
    owner.get_by_role("link", name="Back to application").click()
    expect(owner.get_by_text("Approved").first).to_be_visible()

    for page, role in [(owner, "SME owner"), (lender, "Lender")]:
        other = page.context.new_page()
        other.goto(page.url)
        expect(other.get_by_text("Approved").first).to_be_visible()
        button(page, "Sign out")
        expect(other.locator("h1")).to_have_text("Sign in to Valo")
        expect(other.get_by_text("Approved")).to_have_count(0)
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
    assert not errors, errors


def main():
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
                browser = pw.chromium.launch(executable_path=os.getenv("CHROME_BIN"))
                journey(browser, fixture, origin)
                browser.close()
        finally:
            if fixture.poll() is None:
                fixture.stdin.write("stop\n")
                fixture.stdin.flush()
                fixture.wait(timeout=10)
        assert fixture.returncode == 0
    print("Pilot browser checks passed")


if __name__ == "__main__":
    main()
