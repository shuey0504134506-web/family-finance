"""Compare settings navigation on the in-memory help builds, including failed search."""
import argparse
from contextlib import ExitStack
from pathlib import Path

from playwright.sync_api import sync_playwright
from visual_parity import ENTRY, serve_fixture


def directory(browser, origin, width, lang):
    context = browser.new_context(viewport={'width': width, 'height': 800}, service_workers='block',
                                  locale='en-US' if lang == 'en' else 'he-IL', reduced_motion='reduce')
    try:
        context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
        context.add_init_script(f"localStorage.setItem('ff.lang.v1','{lang}')")
        page = context.new_page()
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.goto(origin + ENTRY + '#/settings')
        root = page.locator('.settings-directory')
        field = root.locator('input[type=search]')
        phone = root.get_by_text('Record actions by phone' if lang == 'en' else 'רישום פעולות בטלפון', exact=True)
        phone.wait_for()
        results = {}
        for query in ('', 'AI', 'phone', 'גיבוי', 'טלפון', 'צ׳קים', 'עסקים', 'XYZ-absent', ''):
            field.fill(query)
            results[query] = root.inner_text()
            if query == 'XYZ-absent':
                root.get_by_role('status').wait_for()
                root.get_by_role('status').get_by_role('button').click()
                assert field.input_value() == ''
        phone.click()
        page.wait_for_url('**/settings?s=phone')
        page.go_back()
        phone.wait_for()
        assert not errors, errors
        return results
    finally:
        context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('trial', type=Path)
    parser.add_argument('--chromium')
    args = parser.parse_args()
    with ExitStack() as stack:
        origins = [stack.enter_context(serve_fixture(build)) for build in (args.baseline, args.trial)]
        browser = stack.enter_context(sync_playwright()).chromium.launch(executable_path=args.chromium)
        stack.callback(browser.close)
        for width in (240, 390, 1200):
            for lang in ('he', 'en'):
                main, trial = (directory(browser, origin, width, lang) for origin in origins)
                assert main == trial, (width, lang, [q for q in main if main[q] != trial[q]])
                print(width, lang, 'search, clear, phone and back match', flush=True)
