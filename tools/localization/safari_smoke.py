"""Isolated iPhone-sized WebKit smoke test; all non-loopback requests are blocked."""
import os
import re
from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:4192/"


def check_width(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Horizontal overflow"


with sync_playwright() as p:
    engine = os.environ.get("FF_TEST_BROWSER", "webkit")
    browser_type = getattr(p, engine)
    options = {"executable_path": os.environ["FF_BROWSER_EXECUTABLE"]} if os.environ.get("FF_BROWSER_EXECUTABLE") else {}
    browser = browser_type.launch(**options)
    for width in (240, 390):
        device = {**p.devices["iPhone 13"], "locale": "en-US"}
        device["viewport"] = {"width": width, "height": 844}
        context = browser.new_context(**device, service_workers="block")
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(BASE) else route.abort())
        page = context.new_page()
        page.on("pageerror", lambda error: print(f"Page error: {error}", flush=True))
        page.goto(BASE + "#/signup")
        expect(page.get_by_role("heading", name="Create account")).to_be_visible(timeout=20000)
        expect(page.locator("html")).to_have_attribute("lang", "en")
        expect(page.locator("html")).to_have_attribute("dir", "ltr")
        expect(page.locator('link[rel="manifest"]')).to_have_attribute("href", re.compile(r"manifest\.en\.webmanifest$"))
        for name in ("First name", "Last name", "Email address", "Password", "Confirm password"):
            expect(page.get_by_label(name, exact=True)).to_be_visible()
        page.get_by_role("button", name="Create account", exact=True).click()
        expect(page.get_by_text("Please enter a first name", exact=True)).to_be_visible()
        expect(page.get_by_text("Accept the Privacy Policy to continue.", exact=True)).to_be_visible()
        page.get_by_label("First name", exact=True).fill("Demo")
        check_width(page)
        page.get_by_label("First name", exact=True).blur()
        page.get_by_role("button", name="עברית", exact=True).tap()
        expect(page.locator("html")).to_have_attribute("lang", "he")
        print(f"width={width}, after switching to Hebrew: lang={page.locator('html').get_attribute('lang')}, heading={page.locator('h1').all_text_contents()}", flush=True)
        expect(page.get_by_role("heading", name="יצירת חשבון")).to_be_visible()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        expect(page.get_by_label("שם פרטי", exact=True)).to_have_value("Demo")
        page.reload()
        expect(page.locator("html")).to_have_attribute("lang", "he")
        page.get_by_role("button", name="English", exact=True).tap()
        page.goto(BASE + "#/forgot-password")
        expect(page.get_by_role("heading", name="Password recovery")).to_be_visible()
        check_width(page)
        page.goto(BASE + "#/start")
        page.get_by_role("button", name=re.compile("Install the app on this device")).click()
        expect(page.get_by_text(re.compile("Add to Home Screen"))).to_be_visible()
        check_width(page)
        context.close()
    browser.close()
    print(f"{engine}: English/Hebrew registration, language persistence, password recovery, iPhone install instructions, 240px and 390px passed")
