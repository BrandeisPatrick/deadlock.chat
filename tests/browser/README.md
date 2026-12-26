# Browser checks

Run these separately from `npm test`. Most checks use the live Deadlock API. The seven commands below exit with a nonzero status on failure. For the other scripts, read the output for `FAIL` or `THREW`.

Install Playwright locally, then build and serve the actual GitHub Pages files. No site credentials are needed.

```bash
npm install --no-save playwright
npx playwright install chromium webkit firefox
npm run build
npm run preview:pages
```

In a second terminal, run the checks with Chromium (the default), WebKit or Firefox.

```bash
export BASE=http://localhost:4173/deadlock.chat/
node tests/browser/upgrade.cjs
node tests/browser/pages.cjs
node tests/browser/keys.cjs
node tests/browser/sweep.cjs
node tests/browser/screens.cjs
node tests/browser/offline.cjs
node tests/browser/regressions.cjs review stop toast

# Set PW_BROWSER on any of the seven commands. Examples for selected routes and groups
PW_BROWSER=webkit node tests/browser/sweep.cjs match,haze
PW_BROWSER=firefox node tests/browser/screens.cjs lanes undo
```

| Script | What it checks |
|---|---|
| `pages.cjs` | Checks the project path, static CSP, search, both mobile team tabs, manifest, absence of server routes and refusal to show the key form in a frame |
| `keys.cjs` | Checks each provider with simulated answers, wrong-provider rejection, key destinations, browser storage, review reuse and key removal on reload |
| `sweep.cjs` | Waits for each route's content at 360, 390 and 1280px. Checks for sideways overflow, small tap targets, small inputs and page errors. Prints console warnings and errors |
| `screens.cjs` | Lane totals at 320, 390 and 1280px, Undo during profile loading, scroll position on Back and reload, skip link, sync panel, share links, draft, failed module loads and AI reviews with mocked answers |
| `regressions.cjs` | Player position after a saved review loses its key on reload, Back, Stop, toasts, table width and matchup picker |
| `flows.cjs` | Hero picker, stored reviews, undo, full list, refresh, draft link |
| `lists.cjs` | "Show all" lists and Back on the player page |
| `offline.cjs` | Visits Settings, registers the service worker, then reloads nine routes offline. Checks saved history, notices for unavailable data and the automatic matchup retry on reconnect |
| `upgrade.cjs` | Starts its own servers with the old code from git and the current files. Checks the service worker, saved players and offline access across the upgrade |
| `sync/*.cjs` | Sync races on a fake clock with a simulated API and CDN (`sim.cjs`). Read the output: they print what the page shows over time. `latency.cjs` takes the second at which a new match appears, for example `30` |

Notes:

- Screenshots go to `out/` for Chromium, `out/webkit/` for WebKit and `out/firefox/` for Firefox. Firefox uses touch and a narrow viewport because it lacks Playwright's mobile emulation option.
- No script uses a real AI key. One group in `screens.cjs` sends a fake key to Google to check the message for a refused key.
- The `people` group in `regressions.cjs` expects an older layout and fails; use `lists.cjs` instead.
- `sync/twotabs.cjs` ends with a timeout on `[data-migrate]`. That is right: the button is gone once the other tab has finished.
- Match and player numbers in the scripts are public ones. If the API drops a match, pick another.
