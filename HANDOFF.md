# Handoff

Written on 2026-12-26 for whoever takes over, person or model. Read this first, then `CLAUDE.md` (architecture, rules, API facts) and `README.md` (features, setup).

## Where things stand

- **Current branch: `bp/gallant-brown-lewc1e`.** It is `main` plus new commits, with nothing on `main` missing. There is no pull request.
- **`main` is the old site**, and the live site https://batlock.vercel.app still serves it. Nothing from this branch has shipped.
- The branch is a full rebuild of the front end, not a patch. The features Pat asked for are all in place: mobile layout, UI, search by Steam name, better sync, matchup analysis, data gathering, and AI match reviews with the visitor's own key or one the site provides.
- Feature work is paused. No feature is half built. The only unfinished part is `tests/browser/`, which is marked as such.

### How the branch differs from `main`

| | `main` | This branch |
|---|---|---|
| Front end | Sections loaded into one page, links never opened the right place | One module per screen in `public/js/views`, hash routes, bottom tab bar on phones |
| Data | Its service worker keeps only the site's own files, not matches or players | IndexedDB first, refresh in the background, works offline |
| Hero K/D/A | Random numbers | Real totals |
| Items, Heroes | Broken: `assets.deadlock-api.com` no longer exists | Snapshots in `public/data/` |
| `api/deadlock-proxy.mjs` | Passes requests on to any site | Only `api.deadlock-api.com/v1/` |
| New | | Matchups, draft tool, AI reviews, `api/analyze.mjs`, CSP, unit tests |
| Not carried over | S to D grades, "fairness score", card view, scrolling menu | |

The old code is still in the repository but no longer loaded (see "Decisions").

## Run and test

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 65 unit tests, all passing at handoff
```

Browser checks are in `tests/browser/` and explained in its README. All passed at handoff in Chromium at phone and desktop sizes.

## Not tested

- **A real AI answer.** All AI tests use mocked answers and fake keys. Not one of the four providers has written a review through this app. Gemini uses Google's own API rather than the OpenAI-compatible one, also untested with a real key.
- **`/api/analyze` on Vercel** with a real `ANTHROPIC_API_KEY`. It ran only locally against a mock.
- **The Vercel build.** `npm run build` works locally. No Vercel status ever appeared on a commit of this branch, so there may be no preview deployments.
- **Real phones, Safari, Firefox and screen readers.** Only Chromium with emulated phones.

## Decisions waiting on Pat

1. **Ship it?** Needs a pull request and a merge into `main`. Pat has not asked for either yet.
2. **Delete the old code?** Asked, not answered, so do not delete it without a yes. 63 files, about 26,000 lines:
   - `public/js/`: `app-shell.js`, `app-init.js`, `app-init-refactored.js`, `player-search.js`, `section-loader.js`, `simple-stats.js`, `item-stats.js`, `item-stats-refactored.js`, `deadlock-api-service.js`, `bigint-utils.js`, and the folders `services/`, `state/`, `components/`, `mobile/`
   - `public/sections/`, `public/styles/sections.css`, `public/config/api-config.js`, `public/hero_mapping/hero-mappings.js`, `src/`, `tailwind.config.js`, `tests/test-*.html`
   - Packages nothing else uses: `chart.js`, `node-fetch`, `@vercel/analytics`, `tailwindcss`, and the two `build-css` scripts
3. **Name and domain.** `deadlock.chat` was registered by a domain reseller in December 2026 and no longer leads here. The app is called "Deadlock Stats", as on the live site.
4. **Should the site pay for AI reviews?** If so: set a monthly spend limit in the Claude Console first, then `ANTHROPIC_API_KEY` in Vercel. The spend limit is the only hard cap; the limits in `api/analyze.mjs` are per server instance. The default model, Claude Opus 5.6, needs 30-day data retention, and declined requests fall back to another Claude model.
5. **License.** `README.md` says MIT and links to a `LICENSE` file that does not exist. `package.json` says ISC.
6. **Older branches.** `claude/focused-dirac-b29f22` (2026-11-28, another rebuild) and `claude/mobile-ui-improvements-YlIcT` (2026-02-28) are not merged. This branch replaces them. Nobody has decided whether to delete them.

## Known problems

- **The live site lets anyone route requests through its server** until this branch ships. That is the best reason not to wait long.
- `package-lock.json` is in `.gitignore`, so every install and deploy can pick up newer package versions.
- There is no CI: nothing runs the tests on a push.
- The draft tool is weak evidence. It called 59.7% of 6,000 later matches right, against 59.1% for hero win rates alone. `DRAFT_ACCURACY` in `public/js/lib/stats.js` is that measurement from December 2026, typed in by hand and shown to users. The script and the data are not in the repository. To measure it again: take the hero, counter and synergy numbers of one period, predict matches that were played after it, and count how often the favourite won.
- `public/data/` is a snapshot. The build refreshes it, so a hero released after the last deploy is looked up one by one at run time.
- Everything depends on the community-run Deadlock API, which has changed fields before (`average_badge_team0/1` stopped on 2026-07-30). The facts that cost the most time are under "Things that are easy to get wrong" in `CLAUDE.md`.
- Small and rare: if a visitor undoes removing a player while Steam names are loading, that row has no picture until the next reload.

## Future directions

Suggested order. Only the first group is needed to ship. The rest are suggestions that Pat has not agreed to, unless marked.

**To ship**
1. Test one review per AI provider with a real key. Pat has to enter the keys; never ask for them in a chat or commit them.
2. Open the branch on a Vercel preview and on a real iPhone and Android phone.
3. Settle the license, then open the pull request and merge.
4. After the deploy, check that `https://batlock.vercel.app/js/core/router.js` answers (404 today) and that players saved on the old site are still in the list. Do this in a browser that opened the old site before, because its old service worker (`deadlock-analytics-v1`) is still installed there and has to make way for the new `sw.js`. That change has not been tested against the live site.

**Upkeep**
- Delete the old code once Pat agrees.
- Commit `package-lock.json`.
- Run `npm test` on every push with GitHub Actions, and add a linter.
- Turn `tests/browser/` into a proper Playwright suite with recorded API answers, so it does not depend on live data.
- Put the draft backtest in `scripts/` and run it after big game patches.

**Features**
- From the roadmap in `README.md`: user accounts, a database for statistics, and AI advice during a match.
- An AI review of a player's last 20 matches, not only one match.
- Skill order and build suggestions per hero. The API has `ability-order-stats` and `build-item-stats`, which the app does not use.
- Preview pictures for shared match links. This needs real URLs instead of hash routes.
