"""Verify the first-run modal on loopback-only help fixtures, not live accounts."""

import argparse
import json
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


def exercise_business(browser, origin, width, locale):
    start, _, back, _, _, _, _ = LABELS[locale]
    he = locale == "he-IL"
    name = "שם העסק החדש (לא חובה)" if he else "New business name (optional)"
    choice = ("לנהל בנפרד ולהשאיר את נטו העסק מחוץ להכנסות הבית" if he
              else "Keep business net income separate from household income")
    save = "הוספת עסק והמשך" if he else "Add business and continue"
    skip = "דילוג" if he else "Skip"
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
        modal.get_by_role("button", name=start, exact=True).click()
        page.wait_for_function("document.documentElement.dataset.firstRunBusinesses != null")
        original = json.loads(page.locator("html").get_attribute("data-first-run-businesses"))
        assert original, "fixture must have an existing business"

        field = modal.get_by_role("textbox", name=name, exact=True)
        field.fill("UNSAVED-SYNTHETIC")
        option = modal.get_by_role("checkbox", name=choice, exact=True)
        expect(option).not_to_be_checked()
        option.check()
        modal.get_by_role("button", name=skip, exact=True).click()
        modal.get_by_role("button", name=back, exact=True).click()
        expect(field).to_have_value("")
        assert json.loads(page.locator("html").get_attribute("data-first-run-businesses")) == original

        def add(business, excluded):
            field.fill(business)
            expect(option).not_to_be_checked()
            if excluded:
                option.check()
            modal.get_by_role("button", name=save, exact=True).click()
            page.wait_for_function(
                """value => JSON.parse(document.documentElement.dataset.firstRunBusinesses)
                  .some(row => row.name === value.name && row.excluded === value.excluded)""",
                arg={"name": business, "excluded": excluded},
            )

        add("SEPARATE-SYNTHETIC", True)
        modal.get_by_role("button", name=back, exact=True).click()
        # Skipping clears draft preferences; a stale selection must not be
        # carried to a new business after explicitly discarding the draft.
        modal.get_by_role("button", name=skip, exact=True).click()
        modal.get_by_role("button", name=back, exact=True).click()
        add("INCLUDED-SYNTHETIC", False)
        final = json.loads(page.locator("html").get_attribute("data-first-run-businesses"))
        assert all(row in final for row in original)
        assert len(final) == len(original) + 2
        assert not errors, errors
        print(f"{locale} {width}px: discard, explicit exclusion, default inclusion and existing business passed", flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("--chromium")
    parser.add_argument("--business", action="store_true", help="Also verify the business choice persists")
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
                        origin = f"http://127.0.0.1:{server.server_port}"
                        exercise(browser, origin, width, locale)
                        if args.business:
                            exercise_business(browser, origin, width, locale)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
