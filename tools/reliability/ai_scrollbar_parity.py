"""Verify the production AI review stylesheet with a synthetic long conversation."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(browser, css, width, rtl):
    page = browser.new_page(viewport={"width": width, "height": 680})
    try:
        page.route("**/*", lambda route: route.abort())
        direction, message = ("rtl", "סקירה לדוגמה") if rtl else ("ltr", "Synthetic review")
        history = "<button class='ai-history-title'>Conversation</button>" * 35
        cols = f"<td>{message} 123</td>" * 24
        messages = f"<div class='ai-msg ai-msg-model'>{message}</div>" * 35
        page.set_content(f"""<!doctype html><html dir='{direction}'><head>
          <style>{css}
          * {{ box-sizing: border-box; }} body {{ margin: 0; }}
          .app-shell {{ display: flex; flex-direction: column; }}
          .ai-chat-scroll::-webkit-scrollbar {{ width: 14px; }}
          </style></head><body>
          <div class="app-shell ai-chat-shell">
          <div class="ai-chat-layout">
          <main class="content ai-chat-page">
            <div class="ai-chat-scroll"><div class="ai-thread">{messages}
              <div class="ai-msg ai-msg-model"><div class="ai-markdown">
                <div class="ai-md-table-scroll"><table><tbody>
                  <tr>{cols}</tr>
                </tbody></table></div>
              </div></div>
            </div></div>
            <form class="ai-composer"><textarea class="input"></textarea>
              <button type="button" class="ai-send">Send</button></form>
          </main>
          <aside class="ai-history-panel"><div class="ai-history-group">{history}</div></aside>
          </div></div></body></html>""")
        scroll = page.locator(".ai-chat-scroll")
        thread = page.locator(".ai-thread")
        panel = page.locator(".ai-history-panel")
        send = page.locator(".ai-send")
        wide = width >= 700

        geometry = scroll.evaluate("""el => ({
            gutter: el.offsetWidth - el.clientWidth, left: el.clientLeft,
            scrollable: el.scrollHeight > el.clientHeight
        })""")
        assert geometry["scrollable"] and geometry["gutter"] >= 10, geometry
        expected_left = geometry["gutter"] if rtl and not wide else 0
        assert geometry["left"] == expected_left, (direction, width, geometry)
        expect(thread).to_have_css("direction", direction)
        expect(thread.locator("table")).to_have_css("direction", direction)
        assert thread.locator(".ai-md-table-scroll").evaluate("el => el.scrollWidth > el.clientWidth")
        assert scroll.evaluate("el => el.scrollWidth === el.clientWidth")
        if wide:
            expect(panel).to_be_visible()
            assert panel.bounding_box()["x"] < scroll.bounding_box()["x"]
        else:
            expect(panel).to_be_hidden()
        composer = send.bounding_box()
        assert 0 <= composer["y"] and composer["y"] + composer["height"] <= 680
        scroll.hover()
        page.mouse.wheel(0, 306)
        page.wait_for_function("document.querySelector('.ai-chat-scroll').scrollTop > 0")
        assert panel.evaluate("el => el.scrollTop") == 0
        assert send.bounding_box() == composer
        print(f"{direction} {width}px: scrollbar geometry, thread direction, stationary history and composer passed")
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stylesheet", type=Path)
    parser.add_argument("--chromium")
    args = parser.parse_args()
    css = args.stylesheet.read_text()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium, ignore_default_args=["--hide-scrollbars"])
        for rtl in (True, False):
            for width in (390, 699, 700, 1200):
                exercise(browser, css, width, rtl)
        browser.close()


if __name__ == "__main__":
    main()
