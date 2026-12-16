"""Compare synthetic transaction flows between two help-fixture builds.

Pass the output directories from the tools/helpcap Vite config, not production
builds. All browser requests outside the local fixture origin are blocked.
Requires Playwright and a locally available Chromium executable.
"""

import argparse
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


class QuietServerHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(browser, origin, width):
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

        page.goto(origin + ENTRY + "#/household")
        button("הוספת הוצאה").click()
        amount.fill("12.34")
        name.fill(ORIGINAL)
        page.get_by_role("radio", name="מזון", exact=True).click()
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

        # The back action leaves the saved version intact and makes no new row.
        amount.fill("99.99")
        name.fill(DISCARDED)
        button("חזרה").click()
        assert find_row(ORIGINAL).count() == 0
        assert find_row(DISCARDED).count() == 0
        check_saved(EDITED)
        result = (amount.input_value(), name.input_value())
        assert result == ("23.45", EDITED)
        assert not errors, errors
        return result
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--chromium", help="Use this executable instead of Playwright's bundled Chromium")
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
                old, new = (exercise(browser, f"http://127.0.0.1:{s.server_port}", width) for s in servers)
                assert old == new, (width, old, new)
                print(f"{width}px: add, edit, and cancel match the baseline", flush=True)
            browser.close()
    finally:
        for server in servers:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
