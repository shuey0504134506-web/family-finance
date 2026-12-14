# Family Finance design language

Use the shared CSS entry point in `src/styles/index.css` in the web app, the Android app, and the Windows renderer. Keep shared visual rules in `src/styles`; native styles should adapt layout or system controls, not introduce another palette.

| Element | Shared rule |
| --- | --- |
| App identity | Keep Heebo, the mountain background, charcoal text and warm surfaces. |
| Panels | Use `.card`, with shared panel padding, radius, border and `.card-title` typography. Dense list rows use the smaller radius and row padding; avoid adding a separate shadow per screen. |
| Controls | Pair `.btn` variants with `.input` fields. Use navy for the primary action; income, expense, and destructive controls retain their semantic accents. Use a visible focus indicator for keyboard navigation. |
| Spacing | Use the shared spacing scale and screen gap. Keep compact phone fits and existing safe areas. The home grid owns the vertical gap; paired panels in the wide view stretch to the same height. |
| Language | Use logical alignment for translated controls. Check Hebrew RTL and English LTR with real labels, not just mirrored screenshots. Preserve semantic differences such as chart colors, status, and selected states. |

Review signed-out entry and navigation as well as home, transaction forms/lists, search, budget, summaries, debts, standing orders, tithes, tasks, shopping, import, AI, alerts, settings, and help. Use a disposable profile or fixtures; don't create test records in a real account. Inspect 240px compact phone, a typical mobile viewport, and a wide desktop viewport. Renderer builds alone do not verify installed Android or Windows behavior.
