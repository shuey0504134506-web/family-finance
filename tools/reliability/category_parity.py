"""Exercise category management against two isolated in-memory builds."""
import argparse
from contextlib import ExitStack
from pathlib import Path

from playwright.sync_api import sync_playwright
from visual_parity import ENTRY, serve_fixture


def exercise(browser, origin, width, scope, tab, drag=False):
    context = browser.new_context(viewport={"width": width, "height": 800},
                                  locale="he-IL", timezone_id="Asia/Jerusalem",
                                  service_workers="block", reduced_motion="reduce")
    try:
        context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
        page = context.new_page()
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"{origin}{ENTRY}?category-test#/{scope}/categories")
        dialog = page.locator("dialog[open]")
        manager = page.locator(".category-manager")
        names = manager.locator(".category-list li strong")
        observations = []

        def button(name, root=manager):
            return root.get_by_role("button", name=name, exact=True)

        def row(name):
            return manager.locator("li[data-category]").filter(has=page.get_by_text(name, exact=True))

        def submit(action, name=None):
            if name:
                dialog.get_by_role("textbox").fill(name)
            button(action, dialog).click()
            dialog.wait_for(state="hidden")

        def observe(*expected):
            for name in expected:
                row(name).wait_for()
            actual = [s for s in names.all_text_contents() if s.startswith("PARITY-")]
            assert sorted(actual) == sorted(expected), (expected, actual)
            observations.append(actual)

        manager.locator(".category-tabs").get_by_role("button", name=tab, exact=True).click()
        assert page.url.endswith(f"#/{scope}/categories"), page.url
        a, b, c = "PARITY-A", "PARITY-B", "PARITY-C"
        for name in (a, b):
            button("הוספת קטגוריה").click()
            submit("הוספה", name)
            row(name).wait_for()
        observe(a, b)
        button("שינוי שם: " + a, row(a)).click()
        submit("שמירה", c)
        observe(c, b)
        if drag:
            # Center the adjacent test rows before starting native pointer capture.
            grip = row(c).locator(".category-grip")
            grip.evaluate("node => node.scrollIntoView({block:'center'})")
            grip.drag_to(row(b))
        else:
            button("איחוד: " + c, row(c)).click()
            button("איחוד: " + b, row(b)).click()
        submit("אישור האיחוד")
        row(b).wait_for(state="detached")
        observe(c)
        button("היסטוריית איחודים").click()
        page.once("dialog", lambda prompt: prompt.accept())
        button("פירוק איחוד").click()
        observe(c, b)
        button("פירוק איחוד").wait_for(state="detached")
        # Check isolation in the same browser session after restoring both rows.
        other = "business" if scope != "business" else "business.b2"
        page.evaluate("hash => location.hash = hash", f"#/{other}/categories")
        heading = "העסק שלי" if other == "business" else "PARITY-BUSINESS-2"
        page.get_by_text("ניהול קטגוריות · " + heading, exact=True).wait_for()
        manager.locator(".category-tabs").get_by_role("button", name=tab, exact=True).click()
        names.first.wait_for()
        observe()
        assert not errors, errors
        return observations
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--chromium")
    parser.add_argument("--drag", action="store_true")
    args = parser.parse_args()
    with ExitStack() as stack:
        origins = [stack.enter_context(serve_fixture(path)) for path in (args.baseline, args.candidate)]
        browser = stack.enter_context(sync_playwright()).chromium.launch(executable_path=args.chromium)
        stack.callback(browser.close)
        for width in (240, 390, 1200):
            for scope in ("household", "business", "business.b2"):
                for tab in ("הוצאות", "הכנסות", "חובות"):
                    before, after = (exercise(browser, origin, width, scope, tab, args.drag) for origin in origins)
                    assert before == after, (width, scope, tab, before, after)
                    print(width, scope, tab, "create, rename, merge, undo and isolation match", flush=True)


if __name__ == "__main__":
    main()
