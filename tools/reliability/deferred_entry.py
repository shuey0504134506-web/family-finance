"""Check actual on-demand composer loading and manual draft retention, using only fake Firebase."""
import argparse
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
from transaction_parity import ENTRY
from visual_parity import serve_fixture


def exercise(browser, origin, width):
    context = browser.new_context(viewport={"width": width, "height": 800}, locale="he-IL",
                                  timezone_id="Asia/Jerusalem", service_workers="block")
    try:
        context.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(origin + "/") else route.abort())
        page = context.new_page()
        page.set_default_timeout(10000)
        page.clock.set_fixed_time(datetime(2026, 12, 17, 12, tzinfo=timezone.utc))
        requests, errors = [], []
        page.on("request", lambda req: requests.append(req.url))
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin + ENTRY + "?deferred-test#/household")
        review = page.locator("button.ai-card").filter(has_text="סקירת AI")
        action = page.locator("button.ai-card").filter(has_text="יצירת פעולות באמצעות AI")
        expect(review).to_be_visible()
        expect(action).to_be_enabled()
        # Verify the transaction form chunk is not loaded by the initial Home.
        assert not any("/assets/TransactionFormScreen-" in url for url in requests), requests
        page.get_by_role("button", name="הוספת הוצאה", exact=True).click()
        amount = page.locator("input[inputmode=decimal]")
        name = page.locator("form input").nth(1)
        amount.fill("12.34")
        assert any("/assets/TransactionFormScreen-" in url for url in requests), requests
        name.fill("PARITY-DRAFT")
        assert not any("/assets/ActionComposer-" in url for url in requests), requests
        page.get_by_role("button", name="יצירת פעולות באמצעות AI", exact=True).click()
        title = page.locator("#ai-action-title")
        expect(title).to_be_visible()
        assert any("/assets/ActionComposer-" in url for url in requests), requests
        panel = page.locator(".ai-action-panel" if width >= 1000 else "dialog.ai-action-screen:modal")
        expect(panel).to_be_visible()
        panel.get_by_role("button", name="חזרה", exact=True).click()
        expect(title).to_have_count(0)
        expect(amount).to_have_value("12.34")
        expect(name).to_have_value("PARITY-DRAFT")
        assert not errors, errors
        print(f"{width}px: deferred composer loads only on demand; Back retains manual draft", flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("--chromium")
    args = parser.parse_args()
    with serve_fixture(args.fixture) as origin, sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium)
        try:
            for width in (240, 390, 1200):
                exercise(browser, origin, width)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
