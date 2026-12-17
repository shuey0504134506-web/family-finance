"""Measure when Home's seeded monthly balance becomes available in Chromium.

Run only against the local in-memory help fixture. A cold sample starts in a
fresh browser context; a warm sample returns from Settings in the same document.
No production activity, genuine network latency or native devices are measured.
"""

import argparse
from contextlib import ExitStack
from datetime import datetime, timezone
import json
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright

from transaction_parity import ENTRY
from visual_parity import serve_fixture


BALANCE = "10,563"
HOME = "#/household"
READY = """expected => {
  const node = document.querySelector('.home-clean main[aria-busy="false"] .balance-amount');
  return node && node.getBoundingClientRect().width > 0 &&
    getComputedStyle(node).visibility === 'visible' && node.textContent.includes(expected)
      ? performance.now() : false;
}"""


def sample(browser, origin, width):
    context = browser.new_context(
        viewport={"width": width, "height": 800}, device_scale_factor=1,
        locale="he-IL", timezone_id="Asia/Jerusalem", color_scheme="light",
        reduced_motion="reduce", service_workers="block",
    )
    try:
        context.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(origin + "/") else route.abort())
        page = context.new_page()
        page.set_default_timeout(10000)
        page.clock.set_fixed_time(datetime(2026, 12, 17, 12, tzinfo=timezone.utc))
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin + ENTRY + HOME, wait_until="commit")
        cold = page.wait_for_function(READY, arg=BALANCE).json_value()

        page.evaluate("location.hash = '#/settings'")
        page.get_by_text("פרטי חשבון", exact=True).wait_for()
        assert not page.locator(".home-clean").count(), "Home was still mounted"
        return_start = page.evaluate("(hash) => { const start = performance.now(); location.hash = hash; return start; }", HOME)
        warm = page.wait_for_function(READY, arg=BALANCE).json_value() - return_start
        assert not errors, errors
        assert cold > 0 and warm >= 0, (cold, warm)
        return {"navigation_to_balance_ms": round(cold, 1), "return_to_balance_ms": round(warm, 1)}
    finally:
        context.close()


def aggregate(runs):
    return {
        metric: {
            "median_ms": round(median(run[metric] for run in runs), 1),
            "min_ms": min(run[metric] for run in runs),
            "max_ms": max(run[metric] for run in runs),
        }
        for metric in runs[0]
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--pairs", type=int, default=7)
    parser.add_argument("--chromium")
    parser.add_argument("--output", type=Path, required=True, help="A new JSON report path")
    args = parser.parse_args()
    if args.pairs < 3:
        parser.error("Use at least three pairs per width")
    if args.output.exists():
        parser.error("Output already exists")
    results = {}
    with ExitStack() as stack:
        origins = {
            name: stack.enter_context(serve_fixture(build))
            for name, build in (("baseline", args.baseline), ("candidate", args.candidate))
        }
        playwright = stack.enter_context(sync_playwright())
        browser = playwright.chromium.launch(executable_path=args.chromium)
        stack.callback(browser.close)
        chromium = browser.version
        for width in (240, 390, 1200):
            raw = {name: [] for name in origins}
            # Alternate order to reduce warm-process and machine-drift bias.
            for i in range(args.pairs):
                order = tuple(origins) if i % 2 == 0 else tuple(reversed(origins))
                for name in order:
                    raw[name].append(sample(browser, origins[name], width))
            results[width] = {name: {"runs": runs, "summary": aggregate(runs)}
                              for name, runs in raw.items()}
            print(width, {name: values["summary"] for name, values in results[width].items()}, flush=True)
    with args.output.open("x") as out:
        json.dump({"chromium": chromium, "pairs_per_width": args.pairs, "results": results}, out, indent=2)
        out.write("\n")


if __name__ == "__main__":
    main()
