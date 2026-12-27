"""Pilot browser journey. Run with a disposable TEST_DATABASE_URL and npm run test:pilot."""

import os
import subprocess
from pathlib import Path
from uuid import UUID

from playwright.sync_api import expect, sync_playwright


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
    lender.get_by_label("Decision", exact=True).select_option("approved")
    lender.get_by_role("checkbox").check()
    button(lender, "Record decision")
    expect(lender.get_by_text("Approved").first).to_be_visible()
    owner.reload()
    expect(owner.get_by_text("Approved").first).to_be_visible()
    screenshot(owner, "decision-history")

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
