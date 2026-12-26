# Handoff

> **Match analysis update.** The match page now keeps the original metadata, shows recorded movement and checkpoint changes, and shares a limited summary with the selected provider on request. [Reading a match](README.md#reading-a-match) explains the two JSON downloads and the timing limits. The [hosted smoke test](tests/browser/README.md#after-an-approved-pages-release) is ready to run once the Pages site is live. All provider responses used in this QA were simulated.

> **GitHub Pages update, 2026-12-26.** Pat stopped the Vercel release and chose GitHub Pages with personal keys only. The original plan below is historical. Use the [current setup and privacy notes](README.md#github-pages) and [browser checks](tests/browser/README.md). No AI or Steam keys belong in the build. Do not merge or publish pending the release decision. Pausing the old Vercel project is a separate operation that requires account access.
>
> The original handoff describes `main` at `2793baa`. Since then the browser checks have passed on Chromium, Firefox and WebKit. The WebKit match layout, saved-player undo and offline recovery have been fixed. The code uses MIT. Deleting old files or branches and changing the domain still need approval.

Written on 2026-12-26 for whoever takes over, person or model. It assumes you know nothing about this project. Everything you need is in this repository; no earlier chat is required.

Contents: [What this is](#what-this-is) · [Where things stand](#where-things-stand) · [Run and test](#run-and-test) · [Not tested](#not-tested) · [First job](#first-job) · [After that](#after-that) · [Decided](#decided) · [Waiting on Pat](#waiting-on-pat) · [Do not](#do-not) · [Known problems](#known-problems) · [Words used here](#words-used-here)

## What this is

A website with statistics for **Deadlock**, a team shooter by Valve in which two teams of six fight along lanes. It is for people who play the game. They look up themselves or others by Steam name, see how a match was won or lost, find out which heroes and items do well, and can have an AI explain a match to them.

The owner is Pat (GitHub: BrandeisPatrick). The site is static files plus three small server functions on Vercel. All game data comes from the community-run [Deadlock API](https://api.deadlock-api.com/docs), which is free and needs no key.

**The goal**, in Pat's words when this work began: "Optimize for mobile / Optimize UI / Add search for user steam name / Improve sync / Add match up analyze / Gather data / And user can plug ai api key to analysis the game or we can provide api keys".

### Links

| | |
|---|---|
| Repository (private) | https://github.com/BrandeisPatrick/deadlock.chat |
| **Branch to work on** | https://github.com/BrandeisPatrick/deadlock.chat/tree/bp/gallant-brown-lewc1e |
| All changes against `main` | https://github.com/BrandeisPatrick/deadlock.chat/compare/main...bp/gallant-brown-lewc1e |
| Live site (still the **old** version) | https://batlock.vercel.app |
| Architecture, rules, API facts | [CLAUDE.md](CLAUDE.md) |
| Features and setup | [README.md](README.md) |
| Before and after pictures | [docs/screenshots](docs/screenshots/README.md) |
| Browser checks | [tests/browser](tests/browser/README.md) |

## Where things stand

- **The branch `bp/gallant-brown-lewc1e` is current.** It has everything `main` has, plus the rebuild. There is no pull request.
- **`main` is the old site.** The live site still serves it. Nothing from this branch has shipped.
- Everything in Pat's list above is built. No feature is half done. The only unfinished part is `tests/browser/`, which works but is rough.
- Feature work is paused until Pat says otherwise.

### Main commits

| Commit | What it did |
|---|---|
| [d67eb40](https://github.com/BrandeisPatrick/deadlock.chat/commit/d67eb406f30ec056a4843264dd36d3869957776a) | New foundation: data sync, app shell, safer server functions |
| [8e9f161](https://github.com/BrandeisPatrick/deadlock.chat/commit/8e9f161efdad598f499031b00af965d7c946ef61) | All screens and the AI reviews |
| [5f6313a](https://github.com/BrandeisPatrick/deadlock.chat/commit/5f6313abf4bcc9654465f09c9adb77f8bc21481c), [812ea8b](https://github.com/BrandeisPatrick/deadlock.chat/commit/812ea8b29cf2976deee30da8659a94d8b5d01d41), [9e58db3](https://github.com/BrandeisPatrick/deadlock.chat/commit/9e58db30a5460339127fa36e121adb8e93935527) | Fixes from three rounds of review |
| The last commits on the branch | This handoff, the browser checks, and a fix for visitors who come back from the old site |

### What works

| Screen | Address | Code |
|---|---|---|
| Home: search and saved players | `#/` | `public/js/views/home.js`, `public/js/core/search.js` |
| Player: form, heroes, people, history | `#/player/187900814` | `public/js/views/player.js` |
| Match: result, AI review, scoreboard, story | `#/match/159225071` | `public/js/views/match.js`, `public/js/match/` |
| Matchups: who a hero does well or badly against | `#/matchups/13` | `public/js/matchups/` |
| Draft helper for 6 against 6 | `#/draft` | `public/js/views/draft.js` |
| Heroes, Items | `#/heroes`, `#/items` | `public/js/views/`, `public/js/stats/` |
| Settings: AI key, saved data | `#/settings` | `public/js/views/settings.js`, `public/js/ai/` |
| AI review paid by the site | `/api/analyze` | `api/analyze.mjs` |

### How the branch differs from `main`

| | `main` | This branch |
|---|---|---|
| Front end | Sections loaded into one page, links never opened the right place | One module per screen, a real address for each, bottom tab bar on phones |
| Data | Its service worker keeps only the site's own files, not matches or players | Saved in the browser first, refreshed in the background, works offline |
| Hero K/D/A | Random numbers | Real totals |
| Items, Heroes | Broken: `assets.deadlock-api.com` no longer exists | Snapshots in `public/data/` |
| `api/deadlock-proxy.mjs` | Passes requests on to any site | Only to the Deadlock API |
| New | | Matchups, draft helper, AI reviews, `api/analyze.mjs`, security headers, unit tests |
| Left out | S to D grades, "fairness score", card view, scrolling menu | |

The old code is still in the repository but no longer loaded (see [Waiting on Pat](#waiting-on-pat)).

## Run and test

Needs Node.js 22 or newer.

```bash
git clone --branch bp/gallant-brown-lewc1e https://github.com/BrandeisPatrick/deadlock.chat.git
cd deadlock.chat
npm install
npm run dev      # http://localhost:5173
npm test         # 65 unit tests, all passing at handoff
npm run build    # what Vercel runs; it changes public/sw.js and maybe public/data/
```

After `npm run build`, run `git restore public/sw.js`. The committed file must keep the line `const VERSION = 'dev';`.

Environment variables, all optional. They belong in Vercel's settings, never in the repository:

| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Server key from a dedicated Claude workspace with a verified monthly spending limit |
| `SITE_AI_ENABLED` | Only `true` together with the key enables site-funded reviews |
| `ANTHROPIC_MODEL` | Another Claude model for those reviews |
| `STEAM_API_KEY` | Steam profile lookups by ID through `/api/steam-user?steamids=`. The app works without it |

The browser checks are explained in [tests/browser/README.md](tests/browser/README.md). All passed at handoff in Chromium at phone and desktop sizes.

## Not tested

- **A real AI answer.** Every AI test used made-up answers and fake keys. None of the four providers (Anthropic, OpenAI, Google Gemini, OpenRouter) has written a review through this app.
- **`/api/analyze` on Vercel** with a real key. It ran only locally against a stand-in.
- **The Vercel build.** `npm run build` works locally. No Vercel status ever appeared on a commit of this branch, so there may be no preview deployments.
- **The move from the old site, on the live address.** Browsers of earlier visitors still have the old service worker (`deadlock-analytics-v1`), and it can mix old files into the new page. `tests/browser/upgrade.cjs` plays this through locally with the old code from `main` and passes, saved players included. It has not been tried on Vercel.
- **Real phones, Safari, Firefox and screen readers.** Only Chromium pretending to be a phone.

## First job

Get the branch ready to ship, without shipping it. None of these steps needs a decision from Pat.

1. Set the project up as above. Run `npm test` and expect 65 passes.
2. Open every address in the "What works" table at 390px and at 1280px wide. Compare with [the screenshots](docs/screenshots/README.md).
3. Install Playwright as described in [tests/browser/README.md](tests/browser/README.md). Run `upgrade.cjs`, `sweep.cjs`, `screens.cjs` and `offline.cjs` from `tests/browser/`. Expect no line that starts with `FAIL`, and no `OVERFLOW`.
4. Look at the app in the engines of Safari and Firefox, which nobody has done yet. `npx playwright install webkit firefox` should provide them. `sweep.cjs` only starts Chromium, so give it a way to choose (Firefox does not support the `isMobile` option). If the browsers cannot be installed where you work, say so and go on.
5. Fix what breaks on this branch, add a test where it makes sense, and push.
6. Report to Pat: what you found, and the questions under [Waiting on Pat](#waiting-on-pat) that block shipping (1, 4 and 5).

## After that

**To ship, together with Pat**
1. Pat tries one AI review per provider with their own key, typed into the app's Settings screen.
2. Pat opens a preview or a local copy on a real iPhone and Android phone.
3. When Pat says so: pull request, merge into `main`, deploy.
4. Check that https://batlock.vercel.app/js/core/router.js answers. It gives 404 while the old version is live. Then open the site in a browser that has visited the old version.

**Upkeep** (suggestions, Pat has not agreed to them)
- Delete the old code, once Pat agrees.
- Commit `package-lock.json`, which is ignored today.
- Run `npm test` on every push with GitHub Actions, and add a linter.
- Turn `tests/browser/` into a proper Playwright suite with recorded API answers.
- Write a script that measures the draft helper again after big game patches.

**Features** (ideas, Pat has not agreed to them)
- From the roadmap in [README.md](README.md): user accounts, a database for statistics, AI advice during a match.
- An AI review of a player's last 20 matches, not only one match.
- Skill order and build suggestions per hero. The API offers `ability-order-stats` and `build-item-stats`, which the app does not use.
- Preview pictures for shared match links. This needs real addresses instead of `#/...`.

## Decided

**By Pat:** the list of goals quoted at the top; visitors can bring their own AI key, or the site can provide one; feature work is paused and the project goes to another model.

**By the previous model, without asking.** Pat was told about some of these but has not confirmed them. Pat can change any of them:
- No framework and no build step for the front end: the browser runs the files in `public/js` as they are.
- The look stays: black, white and pink `#ff0080`, bold capitals, square corners.
- The app is called "Deadlock Stats", as on the live site.
- A visitor's AI key stays in their browser and goes only to the provider they chose.
- Default AI model: Claude Opus 5.6. If it declines a request, another Claude model answers.
- The grades, "fairness score", card view and scrolling menu of the old site were left out. A comparison of the teams before the match replaces the score.

## Waiting on Pat

1. **Ship it?** The Vercel release was canceled. The replacement is a static GitHub Pages build.
2. **Delete the old code?** Asked, not answered. With these files removed from a copy, the home page still worked, also for visitors who come back from the old site; the other screens were not checked that way. 63 files, about 26,000 lines:
   - `public/js/`: `app-shell.js`, `app-init.js`, `app-init-refactored.js`, `player-search.js`, `section-loader.js`, `simple-stats.js`, `item-stats.js`, `item-stats-refactored.js`, `deadlock-api-service.js`, `bigint-utils.js`, and the folders `services/`, `state/`, `components/`, `mobile/`
   - `public/sections/`, `public/styles/sections.css`, `public/config/api-config.js`, `public/hero_mapping/hero-mappings.js`, `src/`, `tailwind.config.js`, `tests/test-*.html`
   - Packages nothing else uses: `chart.js`, `node-fetch`, `@vercel/analytics`, `tailwindcss`, and the two `build-css` scripts
3. **Name and domain.** The repository is named after `deadlock.chat`, but a domain reseller registered that domain in December 2026 and it no longer leads here.
4. **Should the site pay for AI reviews?** No. The GitHub Pages app uses only personal keys and keeps them in memory until reload.
5. **License.** The [MIT License](LICENSE) now matches the README and `package.json`.
6. **Two older branches**, not merged and replaced by this one: [claude/focused-dirac-b29f22](https://github.com/BrandeisPatrick/deadlock.chat/tree/claude/focused-dirac-b29f22) (2026-11-28, another rebuild) and [claude/mobile-ui-improvements-YlIcT](https://github.com/BrandeisPatrick/deadlock.chat/tree/claude/mobile-ui-improvements-YlIcT) (2026-02-28). Keep or delete?

## Do not

- Do not open a pull request, merge, deploy, or delete the old code or branches until Pat says so.
- Do not start new features while they are paused.
- Do not ask Pat to paste a key into a chat, and do not commit keys or passwords.
- Do not send a visitor's AI key to `api/`, into an address or into a log.
- Do not write `innerHTML` outside `render()` in `public/js/core/ui.js`. Steam names and AI answers are untrusted text.
- Do not show invented numbers. If data is missing, the app says so.
- Do not commit a `public/sw.js` that the build has changed.
- Do not rename `public/styles/base.css` back to `app.css`. The old site used that path, and its service worker would hand returning visitors the old file.

## Known problems

- **The live site lets anyone route requests through its server** (`api/deadlock-proxy.mjs` on `main`) until this branch ships. That is the best reason not to wait long.
- `package-lock.json` is in `.gitignore`, so every install and deploy can pick up newer package versions.
- There is no CI: nothing runs the tests on a push.
- The draft helper is weak evidence. It called 59.7% of 6,000 later matches right, against 59.1% for hero win rates alone. `DRAFT_ACCURACY` in `public/js/lib/stats.js` is that measurement from December 2026, typed in by hand and shown to users. The script and its data are not in the repository. To measure again: take the hero, counter and synergy numbers of one period, predict matches played after it, and count how often the favourite won.
- `public/data/` is a snapshot of heroes, items and ranks. The build refreshes it. A hero released after the last deploy is looked up one by one while the app runs.
- Everything depends on the Deadlock API, which has changed before (`average_badge_team0/1` stopped on 2026-07-30). The facts that cost the most time are under "Things that are easy to get wrong" in [CLAUDE.md](CLAUDE.md).

## Words used here

| Word | Meaning |
|---|---|
| Hero, item | A character a player picks, and equipment bought during a match |
| Souls | The game's money. The team with more souls is usually ahead |
| Lane | One of the paths where the first minutes are fought, usually two against two |
| Draft | Which heroes the two teams picked |
| Matchup | How one hero does against, or together with, another. The app shows the difference from what both heroes' win rates predict |
| Badge, rank | Skill level as a number: tier times 10 plus a step from 1 to 6, so 33 is "Acolyte 3" |
| Standard, Street Brawl | The two game modes: six against six in lanes, and a short four against four in rounds |
| Not scored | A match the game counts neither as a win nor as a loss for a player, usually because a teammate left |
| Account ID | The number Deadlock uses for a player: the 17-digit Steam ID minus 76561197960265728 |
| Dossier | Everything the app collects about one match (`public/js/lib/dossier.js`). The match page, the JSON export and the AI all use it |
| Sync | Showing saved data at once and refreshing it in the background (`public/js/core/sync.js`) |
| Service worker | A script the browser keeps so that the app opens offline (`public/sw.js`) |
| CSP | The list in `vercel.json` of hosts the page may contact. A new host has to be added there |
