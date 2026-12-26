# Browser checks

**Unfinished.** These are the scripts used while the app was being rebuilt, copied here so they are not lost. They work, but they are dense, they print `ok` / `FAIL` lines instead of failing the process, and most of them need the live Deadlock API. `npm test` does not run them.

They need Playwright, which is not a dependency of this project:

```bash
npm install --no-save playwright && npx playwright install chromium
npm run dev                                  # in another terminal
node tests/browser/screens.cjs               # all groups, or name some: screens.cjs draft picker
```

| Script | What it checks |
|---|---|
| `sweep.cjs` | Every route at 360, 390 and 1280px: sideways overflow, small tap targets, console errors. Full-page screenshots go to `out/` |
| `screens.cjs` | Scroll position on Back and reload, skip link, sync panel, share links, 320px, draft, failed module loads, AI reviews with mocked answers |
| `regressions.cjs` | Bugs that reviews found: saved AI review and Back, Stop, toasts, table width, matchup picker, reload |
| `flows.cjs` | Hero picker, stored reviews, undo, full list, refresh, draft link |
| `lists.cjs` | "Show all" lists and Back on the player page |
| `offline.cjs` | Registers the service worker by hand, goes offline and opens every route. Read the output: the match page should say it is offline, because that match was never opened |
| `sync/*.cjs` | Sync races on a fake clock with a simulated API and CDN (`sim.cjs`). Read the output: they print what the page shows over time. `latency.cjs` takes the second at which a new match appears, for example `30` |

Notes:

- No script uses a real AI key. One group in `screens.cjs` sends a fake key to Google to check the message for a refused key.
- The `people` group in `regressions.cjs` expects an older layout and fails; use `lists.cjs` instead.
- `sync/twotabs.cjs` ends with a timeout on `[data-migrate]`. That is right: the button is gone once the other tab has finished.
- Match and player numbers in the scripts are public ones. If the API drops a match, pick another.
