# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # public/ + api/ on http://localhost:5173, with the headers from vercel.json (CSP included)
npm test         # unit tests (node --test, tests/unit)
npm run gather   # refresh public/data/*.json from the Deadlock API
npm run build    # create and check _site/ without the coach
npm run build:site  # the same with the coach and the ready reviews: what goes online
npm run preview:pages  # serve the built files at http://localhost:4173/deadlock.chat/
```

See [setup and addresses](README.md), [maintainer notes](HANDOFF.md) and [browser checks](tests/browser/README.md) for details.

There is no bundler and no framework. The browser runs the ES modules in `public/js` as they are.

## Architecture

The hash-routed app in `public/` builds to `_site/` for GitHub Pages. The old functions in `api/` stay out of that export. The site accepts no keys. The coach is a separate Worker, and a build without `COACH_ORIGIN` works without it. Custom Steam URLs require a lookup server, so offer name search and numeric profile links on Pages.

- `js/app.js` starts the shell, navigation, background sync and router.
- `js/core/router.js` lists the routes and loads `js/views/<name>.js` on demand. A view exports `title` and `mount(root, { params, query, signal })`, which may return a cleanup function. After each `await`, check `signal.aborted`.
- `js/core/ui.js` holds all shared UI pieces. Markup is built with the `` html`...` `` template and written with `render()`.
- `js/core/deadlock.js` is the only place that calls the Deadlock API from the browser. Each function returns `{ data, at, stale }` through `core/sync.js`, which answers from IndexedDB first and refreshes in the background (pass `onUpdate` to redraw).
- `js/core/players.js`: saved players, migration from the old site, background refresh, cross-tab updates, share link.
- `js/core/gather.js` and `js/lib/dossier.js` collect everything about one match into a "dossier". The match page and JSON export share this record. The Worker independently builds a reduced record from public metadata and bundled assets.
- `js/core/match-record.js` packs the original metadata text for offline use and full JSON downloads. The v4 match cache can reprocess v3 archives offline and fall back to older scores. Keep the archive out of the dossier and prompt. `js/lib/trajectory.js` and `js/lib/damage.js` derive evidence from the same response. `js/lib/replay.js` puts all paths on the match clock for the map replay (`js/match/replay.js`). It reads the full record when the section is opened and saves nothing. The Worker uses it too, to say who was where, and the key moments of a review (`js/lib/scene.js`), to show one moment on the whole map. Path indices, death times, player stat timestamps and damage matrix times are separate. See [Reading a match](README.md#reading-a-match).
- `js/lib/` is pure logic with no DOM, shared by the browser, `api/analyze.mjs` and the tests.
- `js/ai/` contains the review panel, the summary of a review (`cards.js`), its key moments (`moments.js`), a small client for the site service and the prompt of the retired `api/analyze.mjs`. The prompt does not ship to Pages. A key moment is a still: one full screen on a phone with the whole map (never a part of it), what happened, the coach's line and advice, and one button to the next. Playback belongs to the match page only. The advice in `js/lib/moments.js` goes by the titles in `worker/review.mjs`. A typed question that only asks for a match (`js/lib/match-ask.js`) never reaches the Worker: `askedMatch()` in `js/ai/quick.js` finds the match, and `js/match/board.js` shows both teams in the talk, to choose who the coach goes through it as. Keep that reader strict. What it is not sure about belongs to the coach.
- `worker/` contains the optional Cloudflare Worker, the match as text for Claude (`record.mjs`), the key moments and checks of a review (`review.mjs`) and the durable budget. A new fact about a match belongs in the record, worked out by code: no samples, coordinates or IDs, `?` for what is missing, and a `keep` that says how soon it makes room. See [operator instructions](worker/README.md).
- `styles/base.css` has the tokens and shared classes; each view adds `styles/views/<name>.css` through `loadStyles()`.

### Rules that matter

- **Never write `innerHTML` outside `render()`**, and never use inline scripts or `on...` attributes (the CSP blocks them). Treat Steam names and AI output as untrusted text.
- Never request a visitor key or put an operator key in a URL, browser, build, log or Git. Only the Worker may contact Claude. Fail closed if the budget is unavailable. Test with simulated answers: a real call costs the owner money, so ask first.
- Keep browser paths relative to the project folder. The CSP for Pages lives in `public/index.html`. The local development server also reads `vercel.json`. Image hosts that `sw.js` caches also need to be in `connect-src`. Localhost needs [manual registration](HANDOFF.md#check-a-real-match). The build stamps only `_site/sw.js`. Keep the source version at `dev`. A same-origin upgrade may still encounter the old cache-first service worker (`deadlock-analytics-v1`), so preserve distinct paths such as `base.css`. Pages and Vercel have separate origins and do not share workers or saved data.
- Never show invented numbers. If data is missing, say so.
- Design at 390px first. Tap targets are at least 44px and inputs use 16px text, so iOS does not zoom.

## Deadlock API Documentation

Interactive docs: https://api.deadlock-api.com/docs. CORS is open on every endpoint below.

### Assets API (https://api.deadlock-api.com/v1/assets)
Static game data. The old host `assets.deadlock-api.com` no longer exists. The app does not call these at run time: `scripts/gather-data.mjs` writes trimmed snapshots to `public/data/`. Use the image URLs the API returns; names guessed from class names 404.

#### Heroes Endpoints
- **GET /v1/assets/heroes** - Returns array of all hero objects with metadata, images, abilities
  - Optional query params: `language`, `client_version`, `active_only`
- **GET /v1/assets/heroes/{id}** - Returns single hero by numeric ID
- **GET /v1/assets/heroes/by-name/{name}** - Fetches hero by name

#### Items Endpoints  
- **GET /v1/assets/items** - Returns all abilities, weapons and upgrades
- **GET /v1/assets/items/{id_or_class_name}** - Returns single item by ID or class name
- **GET /v1/assets/items/by-type/{type}** - Returns items filtered by type (ability/weapon/upgrade)
- **GET /v1/assets/items/by-hero-id/{id}** - Returns items used by specific hero

#### Other Assets
- **GET /v1/assets/ranks** - Ranking tiers (Obscurus, Phantom, Eternus) with images and colors
- **GET /v1/assets/build-tags** - Tags used in hero build guides
- **GET /v1/assets/client-versions** - Valid client version numbers
- **GET /v1/assets/map** - Map details (radius, objective positions)
- **GET /v1/assets/colors** - Color definitions used in game UI
- **GET /v1/assets/icons** - Dictionary of icon assets
- **GET /v1/assets/sounds** - Dictionary of sound assets

### Analytics API (https://api.deadlock-api.com)
Provides game statistics including win rates, K/D/A, pick rates, and match data. Protected by Cloudflare in production.

#### Hero Statistics
- **GET /v1/analytics/hero-stats** - Aggregated performance statistics per hero
  - Returns: `hero_id`, `matches`, `wins`, `losses`, `total_kills`, `total_deaths`, `total_assists`, `net_worth`, `last_hits`
  - Filters: `min/max_unix_timestamp`, `min/max_duration_s`, `min/max_average_badge`
  
- **GET /v1/analytics/scoreboards/heroes** - Hero leaderboard
  - Required: `sort_by` parameter (winrate, avg_kills_per_match, avg_deaths_per_match, etc.)
  - Returns ranked list with `hero_id` and metric value
  - Filters: `order`, `min_matches`, time range, badge level

- **GET /v1/analytics/scoreboards/players** - Player leaderboard with same metrics as hero scoreboard

#### Hero Matchups & Synergies
- **GET /v1/analytics/hero-counter-stats** - Hero vs hero matchup statistics
  - Returns kills, deaths, assists, win counts, net worth for each matchup
  
- **GET /v1/analytics/hero-comb-stats** - Hero combination statistics
  - Filter `hero_ids.length === 1` for individual hero stats
  - Parameters: `combination_size`, `include_heroes`, `exclude_heroes`, `limit`
  
- **GET /v1/analytics/hero-synergy-stats** - Statistics for hero pairs on same team
  - Returns matches, wins, kills, deaths, assists, last hits, net worth

#### Build Statistics
- **GET /v1/analytics/ability-order-stats** - Ability leveling statistics by hero
- **GET /v1/analytics/build-item-stats** - Item purchase statistics in builds

#### Match Data
- **GET /v1/matches/{matchId}/metadata** - Detailed match information
  - Returns `match_info` with overall details and `players` array with performance data
  
- **GET /v1/players/{playerId}/match-history** - Player match history
  - Returns the full history. The only parameter is `force_refetch` (strictly rate limited).
  - Answers are cached for five minutes by the browser and by the CDN. `getHistory()` skips the browser's copy, changes the address every five minutes (`w=`) to get past the CDN's, and reads the `age` and `called-steam` headers.

### Player search and rank
- **GET /v1/players/steam-search?search_query=&limit=&min_matches_played_last_30d=** - Search by Steam display name. Answers 404 when nobody matches.
- **GET /v1/players/steam?account_ids=** - Steam profiles for a list of account ids
- **GET /v1/players/rank?account_ids=** - Current rank badges (0 = unranked)
- **GET /v1/players/hero-stats?account_ids=&hero_ids=** - Per-player numbers on specific heroes
- **GET /v1/analytics/item-stats?hero_id=&enemy_hero_ids=** - Item win rates

### Rank badges
`badge = tier * 10 + subrank`, with subrank 1 to 6. Examples: 33 = Acolyte 3, 71 = Emissary 1, 91 = Phantom 1. Filter with `min_average_badge` and `max_average_badge`.

### Things that are easy to get wrong
- Send a `User-Agent` from servers and Workers. Without one the firewall answers every `/v1/players/...` request with 403.
- **Timestamps must be aligned to midnight UTC** (`daysAgo()`). Arbitrary ones miss the API's cache and time out with 504. The default window is 30 days.
- `hero-counter-stats` and `hero-synergy-stats` default to `same_lane_filter=true`. Pass `false` for whole-match numbers.
- A match was won when `match_result === player_team`. With `player_match_outcome === 5` it was not scored and counts as neither a win nor a loss.
- Ranked matches carry the badge each player entered with in `player_rank_data.initial_display_rank` (0 while the rank is being placed; the object is missing in other modes). `average_badge_team0/1` stopped on 2026-07-30.
- `player_match_outcome` is per player: when somebody leaves, the rest of that team gets 5 (3 and 4 are the leaver and their party). The winners still get a win.
- Protected accounts are missing from `/v1/players/rank`: their rank is unknown, not "Unranked".
- `mate-stats`, `enemy-stats` and `hero-stats` count Standard matches only, unless `game_mode` says otherwise.
- `force_refetch=true` on match history is strictly rate limited. Use it only when the user asks for a sync.
- Raw matchup win rates mostly show hero strength. `lib/stats.js` compares them with what both heroes' overall win rates predict and shrinks small samples.
- Raw match metadata is over 1 MB. `lib/match.js` trims it before it is stored. When you change what it keeps, raise `MATCH_FORMAT` in `core/deadlock.js`.
