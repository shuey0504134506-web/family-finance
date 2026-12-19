"""Check current-month and wide header parity on an isolated app fixture."""

import argparse
import re
from datetime import datetime, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from transaction_parity import ENTRY, QuietServerHandler


LABELS = {
    "he-IL": ("לחודש הקודם", "חזרה לחודש הנוכחי", "הורדה והתקנה", "הכסף שלכם השליטה שלכם"),
    "en-US": ("Previous month", "Back to current month", "Download and install", "Your money, your control"),
}


def exercise(browser, origin, locale, width, desktop_bridge=False):
    context = browser.new_context(viewport={"width": width, "height": 850}, locale=locale, service_workers="block")
    try:
        context.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(origin + "/") else route.abort())
        lang = "he" if locale == "he-IL" else "en"
        context.add_init_script(f"localStorage.setItem('ff.lang.v1', '{lang}'); localStorage.setItem('ff.installOffer', 'never');")
        if desktop_bridge:
            context.add_init_script("window.desktopUpdate = { version: async () => '0.0.0' };")
        page = context.new_page()
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 17, 12, tzinfo=timezone.utc))
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin + ENTRY + "#/household")
        header = page.locator(".app-header:has(.month-nav)")
        expect(header).to_be_visible()
        wide = width >= 1000
        expect(page.locator(".desktop-shell")).to_have_count(int(wide))
        search = header.locator("[data-header-search]")
        expect(search).to_have_count(1)
        if width == 240:
            expect(search).to_be_hidden()
        else:
            expect(search).to_be_visible()
        assert search.evaluate("el => el.parentElement.classList.contains('header-side-start')") == wide
        assert header.locator(".header-side-end").count() == int(not wide)

        previous, current, download, tagline = LABELS[locale]
        expect(header.get_by_role("button", name=download, exact=True)).to_have_count(int(wide and not desktop_bridge))
        if wide:
            title = page.locator(".desktop-shell > .side-brand")
            expect(title.locator("img")).to_have_js_property("complete", True)
            assert title.locator("img").evaluate("el => el.naturalWidth > 0")
            expect(title.locator(".brand-tagline")).to_have_text(tagline)
            expect(title.locator(".brand-copy")).to_have_css(
                "flex-direction", "row" if lang == "he" and width >= 1200 else "column",
            )
            bp = header.locator(".header-row").evaluate("el => getComputedStyle(el, '::before').backgroundImage")
            assert ("mountains-wide" in bp) == (width >= 1200), bp
            outlet = page.locator(".desktop-shell > .side")
            assert abs(title.bounding_box()["height"] - header.bounding_box()["height"]) <= 1
            assert outlet.bounding_box()["y"] + 1 >= title.bounding_box()["y"] + title.bounding_box()["height"]
            bar = header.locator(".header-row")
            assert bar.locator(".header-side-start").bounding_box()["x"] < bar.locator(".month-label").bounding_box()["x"]

        month = header.locator(".month-label")
        original = month.inner_text()
        previous_button = header.get_by_role("button", name=previous, exact=True)
        if width == 240:
            # The existing compact Hebrew layout can overlap the arrow and menu.
            previous_button.focus()
            previous_button.press("Enter")
        else:
            previous_button.click()
        expect(month).not_to_have_text(original)
        if wide:
            assert abs(title.bounding_box()["height"] - header.bounding_box()["height"]) <= 1
        header.get_by_role("button", name=current, exact=True).click()
        expect(month).to_have_text(original)
        expect(header.get_by_role("button", name=current, exact=True)).to_have_count(0)
        if width == 240:
            menu_label, search_label = ("תפריט", "חיפוש") if lang == "he" else ("Menu", "Search")
            header.get_by_role("button", name=menu_label, exact=True).press("Enter")
            expect(page).to_have_url(re.compile(r"#/household/menu$"))
            page.get_by_role("link", name=search_label, exact=True).click()
        else:
            search.click()
        expect(page).to_have_url(re.compile(r"#/search(?:[?].*)?$"))
        assert not errors, errors
        mode = "desktop bridge stub" if desktop_bridge else "browser"
        print(f"{locale} {width}px ({mode}): group, month return, branding, search and Download eligibility passed", flush=True)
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
        origin = f"http://127.0.0.1:{server.server_port}"
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=args.chromium)
                for locale in LABELS:
                    for width in (240, 999, 1000, 1199, 1200):
                        exercise(browser, origin, locale, width)
                    exercise(browser, origin, locale, 1200, desktop_bridge=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
