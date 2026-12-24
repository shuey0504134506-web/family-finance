"""Compare synthetic transaction flows between two help-fixture builds.

Pass the output directories from the tools/helpcap Vite config, not production
builds. All browser requests outside the local fixture origin are blocked.
Requires Playwright and a locally available Chromium executable.
"""

import argparse
import base64
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


ENTRY = "/tools/helpcap/index.html"
LIST = "#/household/list/expense"
ORIGINAL = "PARITY-EXPENSE"
EDITED = "PARITY-EDITED"
DISCARDED = "PARITY-DISCARDED"
RECEIPT_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAADAAAAAYCAIAAAAzn+mLAAAAUklEQVR4nGP8//8/w2ACTAPtAHQw6iBCYNA5iAWZYxbRRn8XnFpRhcwddCE06iBCYNRBhMCogwgBxtHKlQAYdRAhMOogQmDUQYTAqIMIgUHnIADYLwkrLlTvRgAAAABJRU5ErkJggg=="
)


class QuietServerHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(browser, origin, width, receipts, standing, payments):
    context = browser.new_context(
        viewport={"width": width, "height": 800},
        locale="he-IL",
        timezone_id="Asia/Jerusalem",
        service_workers="block",
    )
    try:
        context.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(origin + "/") else route.abort())
        page = context.new_page()
        page.set_default_timeout(8000)
        page.clock.set_fixed_time(datetime(2026, 12, 17, 12, tzinfo=timezone.utc))
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        amount = page.locator("input[inputmode=decimal]")
        name = page.locator("form input").nth(1)

        def find_row(label):
            return page.get_by_text(label, exact=True)

        def check_saved(label):
            find_row(label).wait_for()
            assert find_row(label).count() == 1
            button("עריכה: " + label).click()

        page.goto(origin + ENTRY + ("?parity-test" if receipts else "") + "#/household")
        button("הוספת הוצאה").click()
        amount.fill("12.34")
        name.fill(ORIGINAL)
        page.get_by_role("radio", name="מזון", exact=True).click()
        if receipts:
            button("פרטים נוספים").click()
            page.locator("input[type=file]:not([capture])").set_input_files({
                "name": "synthetic-receipt.png", "mimeType": "image/png", "buffer": RECEIPT_PNG,
            })
            button("הצגת תמונה 1").wait_for()
        button("שמירה").click()
        button("הוספת הוצאה").wait_for()
        page.evaluate("(hash) => location.hash = hash", LIST)
        check_saved(ORIGINAL)
        assert (amount.input_value(), name.input_value()) == ("12.34", ORIGINAL)
        amount.fill("23.45")
        name.fill(EDITED)
        button("שמירת שינויים").click()
        check_saved(EDITED)
        assert (amount.input_value(), name.input_value()) == ("23.45", EDITED)
        assert page.get_by_role("radio", name="מזון", exact=True).get_attribute("aria-checked") == "true"

        if receipts:
            thumb = button("הצגת תמונה 1")
            thumb.click()
            receipt_src = page.locator("img.att-full").get_attribute("src")
            assert receipt_src and receipt_src.startswith("data:image/")
            button("סגירה").click()
            # Leave a failed read on the next edit, save the fields, and reopen.
            button("חזרה").click()
            page.evaluate("window.failNextAttachmentRead()")
            check_saved(EDITED)
            page.get_by_text("לא הצלחנו לטעון את התמונות השמורות.", exact=False).wait_for()
            button("שמירת שינויים").click()
            check_saved(EDITED)
            thumb.click()
            assert page.locator("img.att-full").get_attribute("src") == receipt_src
            button("סגירה").click()
            button("הסרת תמונה 1").click()

        # The back action leaves the saved version intact and makes no new row.
        amount.fill("99.99")
        name.fill(DISCARDED)
        button("חזרה").click()
        assert find_row(ORIGINAL).count() == 0
        assert find_row(DISCARDED).count() == 0
        check_saved(EDITED)
        result = (amount.input_value(), name.input_value())
        assert result == ("23.45", EDITED)
        if receipts:
            thumb.wait_for()
            button("הסרת תמונה 1").click()
            button("שמירת שינויים").click()
            check_saved(EDITED)
            button("בחירה מהמכשיר").wait_for()
            assert thumb.count() == 0, "Explicitly removed receipt was not deleted"
        if standing:
            page.evaluate("location.hash='#/household'")
            button("הוספת הוצאה").click()
            amount.fill("45.67")
            name.fill("PARITY-STANDING")
            page.get_by_role("radio", name="מזון", exact=True).click()
            button("פרטים נוספים").click()
            page.get_by_role("checkbox", name="הוראת קבע:", exact=False).check()
            button("שמירה").click()
            button("הוספת הוצאה").wait_for()
            page.evaluate("location.hash='#/household/standing'")
            order = button("PARITY-STANDING · הוצאה")
            order.wait_for()
            assert order.count() == 1
            order.click()
            page.get_by_text("החיוב הבא: 17/01/2027", exact=False).wait_for()
            page.get_by_text("1 פעולות נרשמו עד היום תחת ההוראה הזו", exact=True).wait_for()

        if payments:
            page.evaluate("location.hash='#/household'")
            button("הוספת הוצאה").click()
            button("אמצעי חדש").click()
            payment_input = page.get_by_label("שם האמצעי החדש")
            payment_input.fill("  PARITY-VOUCHER  ")
            payment_input.press("Enter")
            selected = page.get_by_role("radio", name="PARITY-VOUCHER", exact=True)
            selected.wait_for()
            assert selected.get_attribute("aria-checked") == "true"
            button("אמצעי חדש").click()
            payment_input.fill("parity-voucher")
            payment_input.press("Enter")
            page.get_by_text("כבר קיים אמצעי בשם הזה.", exact=True).wait_for()
            button("ביטול").click()
            button("מחיקת אמצעי התשלום PARITY-VOUCHER").click()
            button("מחיקה").click()
            button("כן, למחוק").click()
            selected.wait_for(state="detached")
            # Removing a selected method leaves the draft unresolved until an explicit choice.
            page.get_by_text("יש לבחור או להוסיף אמצעי תשלום.", exact=True).wait_for()
            cash = page.get_by_role("radio", name="מזומן", exact=True)
            assert cash.get_attribute("aria-checked") == "false"
            cash.click()
            button("מחיקת אמצעי התשלום מזומן").click()
            button("מחיקה").click()
            button("כן, למחוק").click()
            cash.wait_for(state="detached")
            button("אמצעי חדש").click()
            button("+ מזומן").click()
            assert cash.get_attribute("aria-checked") == "true"

        assert not errors, errors
        return result
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--chromium", help="Use this executable instead of Playwright's bundled Chromium")
    parser.add_argument("--receipts", action="store_true", help="Check receipt retention, fault, cancellation and removal")
    parser.add_argument("--standing", action="store_true", help="Verify the first entry and next due date of a new standing order")
    parser.add_argument("--payments", action="store_true", help="Check the custom payment picker")
    args = parser.parse_args()

    servers = []
    try:
        for build in (args.baseline, args.candidate):
            if not (build / ENTRY.lstrip("/")).is_file():
                parser.error(f"Not a built help fixture: {build}")
            server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietServerHandler, directory=build))
            servers.append(server)
            Thread(target=server.serve_forever, daemon=True).start()

        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=args.chromium)
            for width in (240, 390, 1200):
                old, new = (exercise(browser, f"http://127.0.0.1:{s.server_port}", width, args.receipts, args.standing, args.payments) for s in servers)
                assert old == new, (width, old, new)
                flow = "add, edit, cancel, receipt retention and removal" if args.receipts else "add, edit, and cancel"
                if args.standing:
                    flow += ", standing order"
                if args.payments:
                    flow += ", custom payment method"
                print(f"{width}px: {flow} match the baseline", flush=True)
            browser.close()
    finally:
        for server in servers:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
