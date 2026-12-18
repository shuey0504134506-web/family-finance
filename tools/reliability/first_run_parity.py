"""Verify the first-run modal on loopback-only help fixtures, not live accounts."""

import argparse
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from transaction_parity import ENTRY, QuietServerHandler


LABELS = {
    "he-IL": ("מתחילים", "הבית והעסק", "חזרה", "רגע לפני שמתחילים",
              "דילוג על הכול", "החשבון שלך מוגדר!", "אישור"),
    "en-US": ("Get started", "Home and business", "Back", "Before we begin",
              "Skip all", "Your account is ready!", "OK"),
}


def exercise(browser, origin, width, locale):
    start, business, back, intro, skip, done, confirm = LABELS[locale]
    context = browser.new_context(viewport={"width": width, "height": 740}, locale=locale, service_workers="block")
    try:
        context.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(origin + "/") else route.abort())
        page = context.new_page()
        page.set_default_timeout(4500)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin + ENTRY + "?first-run-test#/household")
        modal = page.locator("dialog.first-run:modal")
        expect(modal).to_be_visible(timeout=4500)
        expect(page.locator("html")).to_have_attribute("data-first-run-done", "false")
        expect(page.locator(".app-shell").first).to_be_visible(timeout=4500)
        heading = modal.locator("h1")
        expect(heading).to_be_focused()
        assert modal.evaluate("el => el.getBoundingClientRect().width <= innerWidth")
        page.keyboard.press("Tab")
        assert modal.evaluate("el => el.contains(document.activeElement)")
        page.keyboard.press("Escape")
        expect(modal).to_be_visible()
        modal.get_by_role("button", name=start, exact=True).click()
        expect(heading).to_have_text(business)
        expect(heading).to_be_focused()
        modal.get_by_role("button", name=back, exact=True).click()
        expect(heading).to_have_text(intro)
        modal.get_by_role("button", name=skip, exact=True).click()
        expect(heading).to_have_text(done)
        expect(page.locator("html")).to_have_attribute("data-first-run-done", "false")
        modal.get_by_role("button", name=confirm, exact=True).click()
        expect(modal).to_have_count(0)
        expect(page.locator("html")).to_have_attribute("data-first-run-done", "true")
        expect(page.locator(".app-shell").first).to_be_visible(timeout=4500)
        assert not errors, errors
        print(f"{locale} {width}px: app behind modal, focus, Escape, Back, Skip and completion passed", flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("--chromium")
    args = parser.parse_args()
    if not (args.fixture / ENTRY.lstrip("/")).is_file():
        parser.error("Use an isolated tools/helpcap fixture build")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietServerHandler, directory=args.fixture)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=args.chromium)
                for locale in LABELS:
                    for width in (240, 390, 1200):
                        exercise(browser, f"http://127.0.0.1:{server.server_port}", width, locale)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
