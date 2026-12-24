"""Capture and compare isolated help-fixture screens, not live or native clients.

Requires Python Playwright, Pillow and Chromium. A mismatch produces a nonzero
exit and leaves both PNGs and a JSON report for review; never update a baseline
just to make a differing screen pass.
"""

import argparse
import json
from contextlib import ExitStack, contextmanager
from datetime import datetime, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

from transaction_parity import ENTRY, RECEIPT_PNG, QuietServerHandler


@contextmanager
def serve_fixture(build):
    if not (build / ENTRY.lstrip("/")).is_file():
        raise ValueError(f"Not a built help fixture: {build}")
    with ThreadingHTTPServer(("127.0.0.1", 0),
                             partial(QuietServerHandler, directory=build)) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


def capture(browser, origin, lang, width, directory):
    context = browser.new_context(
        viewport={"width": width, "height": 800}, device_scale_factor=1,
        locale={"he": "he-IL", "en": "en-US"}[lang], timezone_id="Asia/Jerusalem",
        color_scheme="light", reduced_motion="reduce", service_workers="block",
    )
    try:
        context.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(origin + "/") else route.abort())
        context.add_init_script(f"localStorage.setItem('ff.lang.v1', {json.dumps(lang)})")
        page = context.new_page()
        page.clock.set_fixed_time(datetime(2026, 12, 17, 12, tzinfo=timezone.utc))
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def button(hebrew, english):
            return page.get_by_role("button", name=english if lang == "en" else hebrew, exact=True)

        def snapshot(name, anchor=None):
            expected_dir = "rtl" if lang == "he" else "ltr"
            assert page.locator("html").get_attribute("dir") == expected_dir, (name, lang, expected_dir)
            page.evaluate("document.fonts.ready")
            page.evaluate("document.activeElement?.blur()")
            if anchor is None:
                page.evaluate("window.scrollTo({top: 0, left: 0, behavior: 'instant'})")
            else:
                anchor.evaluate("(el) => el.scrollIntoView({block: 'center', behavior: 'instant'})")
            page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
            if anchor is not None:
                box = anchor.bounding_box()
                assert box and 0 <= box["y"] < box["y"] + box["height"] <= 800, box
            page.screenshot(path=directory / f"{lang}-{width}-{name}.png",
                            animations="disabled", caret="hide")

        page.goto(origin + ENTRY + "#/household")
        add_expense = button("הוספת הוצאה", "Add expense")
        add_expense.wait_for()
        page.locator('main[aria-busy="false"]').wait_for()
        snapshot("home")
        header = page.locator(".app-header .header-row").evaluate("""row => {
            const geometry = selector => {
                const element = row.querySelector(selector);
                if (!element) return null;
                const {x, y, width, height} = element.getBoundingClientRect();
                return {x, y, width, height, fontSize: getComputedStyle(element).fontSize};
            };
            return {
                month: geometry(".month-label"),
                menu: geometry(".header-side-end > button:first-child svg"),
                navigation: geometry(".month-nav"),
            };
        }""")
        assert header["month"] and (width >= 1200 or header["menu"]), (width, lang, header)

        add_expense.click()
        button("פרטים נוספים", "More details").click()
        page.locator("input[type=file]:not([capture])").set_input_files({
            "name": "synthetic-receipt.png", "mimeType": "image/png", "buffer": RECEIPT_PNG,
        })
        thumb = button("הצגת תמונה 1", "View image 1")
        thumb.wait_for()
        snapshot("receipt-form", thumb)
        page.evaluate("location.hash = '#/settings'")
        page.get_by_text("Account details" if lang == "en" else "פרטי חשבון", exact=True).wait_for()
        snapshot("settings")
        assert not errors, errors
        phone_title = "Record actions by phone" if lang == "en" else "רישום פעולות בטלפון"
        return {"header": header, "phone_entry_in_settings": page.get_by_text(phone_title, exact=True).is_visible()}
    finally:
        context.close()


def compare(baseline, candidate):
    with Image.open(baseline) as old_file, Image.open(candidate) as new_file:
        old, new = old_file.convert("RGB"), new_file.convert("RGB")
        result = {"baseline_size": old.size, "candidate_size": new.size}
        if old.size != new.size:
            return dict(result, match=False, changed_pixels=None)
        difference = ImageChops.difference(old, new)
        red, green, blue = difference.split()
        changed = ImageChops.lighter(ImageChops.lighter(red, green), blue)
        count = changed.width * changed.height - changed.histogram()[0]
        return dict(result, match=count == 0, changed_pixels=count,
                    bounding_box=difference.getbbox())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("output", type=Path, help="A new directory for screenshots and report")
    parser.add_argument("--chromium", help="Use this executable instead of bundled Chromium")
    parser.add_argument("--software-raster", action="store_true",
                        help="Repeat both captures with software rendering and sRGB for troubleshooting")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    directories = [args.output / name for name in ("baseline", "candidate")]
    for directory in directories:
        directory.mkdir()
    observations = {}
    with ExitStack() as stack:
        origins = [stack.enter_context(serve_fixture(build)) for build in (args.baseline, args.candidate)]
        playwright = stack.enter_context(sync_playwright())
        flags = ["--disable-smooth-scrolling"]
        if args.software_raster:
            flags.extend(["--disable-gpu", "--disable-partial-raster", "--force-color-profile=srgb"])
        browser = playwright.chromium.launch(executable_path=args.chromium, args=flags)
        stack.callback(browser.close)
        browser_version = browser.version
        for width in (240, 390, 1200):
            for lang in ("he", "en"):
                observations[f"{lang}-{width}"] = {
                    directory.name: capture(browser, origin, lang, width, directory)
                    for origin, directory in zip(origins, directories, strict=True)
                }
    checkpoints = {old.name: compare(old, directories[1] / old.name)
                   for old in sorted(directories[0].glob("*.png"))}
    (args.output / "report.json").write_text(
        json.dumps({"chromium": browser_version, "flags": flags, "checkpoints": checkpoints,
                    "settings_observations": observations}, indent=2) + "\n"
    )
    for name, result in checkpoints.items():
        print(f"{name}: {'match' if result['match'] else result}", flush=True)
    same_settings = all(result["baseline"] == result["candidate"] for result in observations.values())
    return 0 if same_settings and all(result["match"] for result in checkpoints.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
