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
        names = page.get_by_text("Edit business and household names", exact=True)
        expect(page.get_by_label("Household name (optional)", exact=True)).not_to_be_visible()
        names.click()
        household = page.get_by_label("Household name (optional)", exact=True)
        household.fill("Demo home")
        names.click()
        expect(household).not_to_be_visible()
        names.click()
        expect(household).to_have_value("Demo home")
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
        page.get_by_role("button", name="Download and install", exact=True).click()
        dialog = page.get_by_role("dialog", name="Download and install")
        expect(dialog.get_by_role("link", name=re.compile("Android|Windows"))).to_have_count(0)
        dialog.get_by_role("button", name=re.compile("Install the web app")).click()
        expect(page.get_by_text(re.compile("Add to Home Screen"))).to_be_visible()
        check_width(page)
        context.close()
    # Inspect the options presented to each device, without downloading any installer.
    for profile, expected in (
        ("iPhone 13", None),
        ("Desktop Safari", None),
        ("Desktop Chrome", "Download for Windows"),
        ("Pixel 7", "Download for Android"),
    ):
        device = {**p.devices[profile]}
        if profile == "Desktop Chrome":
            device["user_agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36"
        context = browser.new_context(**device, locale="en-US", service_workers="block", reduced_motion="reduce")
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(BASE) else route.abort())
        page = context.new_page()
        page.goto(BASE + "#/start")
        compact = device["viewport"]["width"] <= 480
        if compact:
            expect(page.locator(".slides-track .slide")).to_have_count(0)
            page.get_by_role("button", name="Preview the app", exact=True).click()
            expect(page.get_by_role("dialog", name="Preview the app")).to_be_visible()
        image_set = "phone" if compact else "desktop"
        home = page.locator("img[src*='/home.webp']")
        home_revision = "welcome-13" if image_set == "phone" else "welcome-14-home"
        expect(home).to_have_attribute("src", re.compile(rf"/landing/{image_set}/home\.webp\?v={home_revision}$"))
        expect(home).to_be_visible()
        home.evaluate("(img) => img.decode()")
        if image_set == "desktop":
            assert home.evaluate("(img) => [img.naturalWidth, img.naturalHeight]") == [1536, 1055]
        comparison = page.locator("img[src*='/comparison.webp']")
        expect(comparison).to_have_attribute("src", re.compile(rf"/landing/{image_set}/comparison\.webp"))
        expect(page.locator(".slides-track .slide")).to_have_count(20)
        expect(page.locator(".slides-count")).to_have_text("1 / 20")
        page.get_by_role("button", name="Next", exact=True).click()
        expect(page.locator(".slides-count")).to_have_text("2 / 20")
        if compact:
            page.get_by_role("dialog", name="Preview the app").get_by_role("button", name="Close", exact=True).click()
            expect(page.locator(".slides-track .slide")).to_have_count(0)
        page.locator(".landing-bar").get_by_role("button", name="Download and install", exact=True).click()
        dialog = page.get_by_role("dialog", name="Download and install")
        expect(dialog.get_by_role("button", name=re.compile("Install the web app"))).to_be_visible()
        expect(dialog.get_by_text("Recommended", exact=True)).to_be_visible()
        downloads = dialog.get_by_role("link")
        if expected:
            expect(downloads).to_have_count(1)
            expect(downloads.first).to_have_text(expected)
            expect(dialog.get_by_text(re.compile("offline account stored only on this device"))).to_be_visible()
        else:
            expect(downloads).to_have_count(0)
        page.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
        page.get_by_role("button", name="Sign in", exact=True).click()
        expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
        expect(page.get_by_role("checkbox", name=re.compile("Shared device"))).to_be_visible()
        check_width(page)
        context.close()
    browser.close()
    print(f"{engine}: English/Hebrew, registration, account-name toggle, language persistence, carousel, and install choices on four device profiles passed")
