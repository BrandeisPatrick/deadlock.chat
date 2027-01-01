# Browser checks

Run these separately from `npm test`. Most checks use the live Deadlock API. Check exit codes and look for `FAIL`, `OVERFLOW`, `THREW` or `TIMEOUT` in the logs.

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
node tests/browser/identity.cjs
node tests/browser/keys.cjs
node tests/browser/sheets.cjs
node tests/browser/sweep.cjs
node tests/browser/screens.cjs
node tests/browser/offline.cjs
node tests/browser/regressions.cjs review toast
node tests/browser/trajectory.cjs
node tests/browser/replay.cjs
node tests/browser/hosted.cjs

# Set PW_BROWSER on any command. Examples for selected routes and groups
PW_BROWSER=webkit node tests/browser/sweep.cjs match,haze
PW_BROWSER=firefox node tests/browser/screens.cjs lanes undo
```

| Script | What it checks |
|---|---|
| `pages.cjs` | Checks the project path, static CSP, search, both mobile team tabs, manifest, absence of server routes and no credentials or coach requests in a frame |
| `identity.cjs` | Synthetic namesakes, short numeric IDs, SteamID64, numeric links, rate-limit recovery, saved profiles and examples |
| `sheets.cjs` | Back, Forward, Escape and links with open sheets, on a phone and a wide screen |
| `keys.cjs` | Legacy key removal, absence of personal keys, simulated site-funded reviews, exact request fields, limits, cache reuse, deletion and escaping |
| `trajectory.cjs` | Compares original and compact downloads with the API response, uses the movement controls at phone and desktop widths, reloads offline and checks ambiguous times and missing paths. Local project path only |
| `replay.cjs` | Compares the markers of the map replay with the recorded place of every death and killer, then uses the controls on a phone and a wide screen. Also a Street Brawl and a match without positions |
| `coach.cjs` | The coach page with a simulated Worker, on two phones and a wide screen. Needs a build with `COACH_ORIGIN=https://coach.test.workers.dev`. Optional arguments: a size (`phone`, `small`, `wide`) and a part (`run`, `quick`, `match`). `match` asks for matches in plain words, goes through the key moments and compares the deaths on the map with the recorded places |
| `hosted.cjs` | Compares the installed service worker to the built version, checks CSP and the project path, searches by Steam name and match ID, opens stats, checks export and offline access. Also checks coaching availability without requesting a review |
| `sweep.cjs` | Waits for each route's content at 360, 390 and 1280px. Checks for sideways overflow, small tap targets, small inputs and page errors. Prints console warnings and errors |
| `screens.cjs` | Lane totals at 320, 390 and 1280px, Undo during profile loading, scroll position on Back and reload, skip link, sync panel, share links, draft, failed module loads, closed sections on a narrow screen, tier letters, player details, chart table and disabled coaching |
| `regressions.cjs` | Player position on reload and Back with a saved review, toasts, table width and matchup picker |
| `flows.cjs` | Hero picker, stored reviews, undo, full list, refresh, draft link |
| `lists.cjs` | "Show all" lists and Back on the player page |
| `offline.cjs` | Visits Settings, registers the service worker, then reloads nine routes offline. Checks saved history, notices for unavailable data and the automatic matchup retry on reconnect |
| `upgrade.cjs` | Starts its own servers with the old code from git and the current files. Checks the service worker, saved players and offline access across the upgrade |
| `sync/*.cjs` | Sync races on a fake clock with a simulated API and CDN (`sim.cjs`). Read the output: they print what the page shows over time. `latency.cjs` takes the second at which a new match appears, for example `30` |

Notes:

- Screenshots go to `out/` for Chromium, `out/webkit/` for WebKit and `out/firefox/` for Firefox. Firefox uses touch and a narrow viewport because it lacks Playwright's mobile emulation option.
- No script uses a real AI key. The coach network in `keys.cjs` is intercepted. The Worker unit tests exercise the provider and quota logic with simulated requests and storage.
- The `people` group in `regressions.cjs` expects an older layout and fails; use `lists.cjs` instead.
- `sync/twotabs.cjs` ends with a timeout on `[data-migrate]`. That is right: the button is gone once the other tab has finished.
- Match and player numbers in the scripts are public ones. The movement assertions use specific records. If the API drops a match or changes its schema, revalidate the assertions against the new record.

## Movement cases

| Match | Evidence to check |
|---|---|
| 159225071 | Lady Geist's death time is 34:23. Her zero-based path index is 2,089 and her last sampled health is 2%. Slot 11 also has a death with ambiguous alignment. |
| 160963097 | Slot 12 has 1,306 samples in a 1,993-second match. Do not stretch the track to fit. |
| 157458131 | Street Brawl has eight players and no farm or objective analysis. |
| 125632282 | Partial ally tracking and conflicting checkpoint counters are labeled. |
| 73741806 | Checkpoints and a death log remain available without paths. |

## After a release

Run `npm run build:site` on the published commit, so that the smoke check can compare the active service worker. It fails when the game data changed in between. Then build again. The command never deploys. The checks never request a funded review. They cannot verify a real provider response or billing.

```bash
export BASE=https://brandeispatrick.github.io/deadlock.chat/
for engine in chromium webkit firefox
do
  PW_BROWSER="$engine" node tests/browser/hosted.cjs || exit 1
done
```

Check the address on a real phone too. Never add a key to a test.
