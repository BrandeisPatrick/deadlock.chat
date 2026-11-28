# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev    # local server on http://localhost:3000 that mirrors vercel.json (static files, api/ functions, /api/* rewrite)
```

- No build step and no dependencies: `public/` is served as-is (plain ES modules, hand-written CSS).
- No automated test suite. Check changes in a browser at phone width (~390px) and desktop width; every page is reachable by URL hash.
- `STEAM_API_KEY` is optional. Without it, everything works, including `steamcommunity.com/id/<name>` links (resolved through the public Steam community profile XML).

## Architecture

Single-page app with hash routing, deployed on Vercel.

| Route | View | Notes |
| --- | --- | --- |
| `#home` | `views/home.js` | Player search, saved/recent players, match ID box, 7-day meta snapshot |
| `#player-search[/<accountId>]` | `views/player.js` | Search by Steam name / link / ID; profile, rank, stats, match history |
| `#match-search[/<matchId>]` | `views/match.js` | Teams, ranks, damage; on-demand team balance |
| `#hero-stats` | `views/heroes.js` | Hero win/pick rate, real KDA; period + rank filters |
| `#item-stats[/<heroId>]` | `views/items.js` | Item win/pick rate and buy time, overall or per hero |

```
public/
├── index.html          # shell: header, nav (bottom tab bar on phones), one <section> per view
├── styles/app.css      # mobile-first; desktop layout in @media (min-width: …) blocks
├── js/
│   ├── main.js         # hash router; lazy-loads views, prefetches the rest when idle
│   ├── api.js          # the only fetch layer (timeouts, retries, dedupe, cache, /api fallback)
│   ├── assets.js       # heroes / items / ranks from /v1/assets (cached in localStorage)
│   ├── players.js      # Steam name search, profiles, ranks, custom-URL resolution, saved/recent players
│   ├── search-box.js   # player search box with live suggestions + saved/recent chips
│   ├── ui.js           # shared markup helpers (loading/error states, hero icon, rank pill, segmented control, navigate)
│   ├── util.js         # escaping, formatting, Steam ID conversion, query parsing, safe localStorage
│   └── views/*.js      # each exports { mount(el), show(arg) }
├── manifest.json
└── sw.js               # kill switch that removes an old offline service worker; safe to delete later
api/                    # Vercel serverless functions
├── steam-user.mjs      # /api/steam-user?vanityurl=… (and ?steamids=… with STEAM_API_KEY)
├── steam-api.mjs       # Steam Web API + community XML helpers
└── deadlock-proxy.mjs  # /api/deadlock-proxy?url=… restricted to https://api.deadlock-api.com
scripts/dev-server.mjs  # local dev server
vercel.json             # /api/* (except the functions above) is rewritten to https://api.deadlock-api.com/v1/*
```

### Conventions

- Fetch only through `apiGet()` / `getJson()` in `api.js`. Calls go straight to `https://api.deadlock-api.com/v1` (CORS is allowed) so rate limits are per visitor; on a network-level failure the client switches to the `/api` rewrite for the session.
- Escape every API or user value interpolated into HTML with `esc()` (or build images with `img()`), never raw strings.
- Hero names, colours and images come from `assets.js` (`hero(id)` after `loadHeroes()`). Don't hard-code hero names or image file names: they change (Abrams' image is `bull_*`, not `atlas_*`).
- Views guard async work with a token so a slow response never overwrites a newer one.
- Phones first: tap targets ≥ 44px, inputs at 16px font (stops iOS zoom), no hover-only affordances, `env(safe-area-inset-*)` for notches and the home indicator.

## Deadlock API notes

Everything lives on `https://api.deadlock-api.com` (OpenAPI spec at `/openapi.json`). The old `assets.deadlock-api.com` host no longer resolves. Images are served from `assets-bucket.deadlock-api.com`.

### Assets (`/v1/assets/...`)
- `heroes` – names, `images.icon_image_small_webp`, `images.icon_hero_card_webp`, `colors.style_hex`, `player_selectable`, `disabled`
- `items/by-type/upgrade` – shop items (`shopable`, `item_slot_type`, `item_tier`, `cost`, `image_webp` = small glyph, `shop_image_webp` = card art). `items` (all) is ~6 MB: avoid.
- `ranks` – tier names/colours; badge images (~40 KB each)

### Players
- `GET /v1/players/steam-search?search_query=<name>&limit=` – search Steam profiles of Deadlock players by name or account id. **404 means no results.** Defaults to players with ≥5 matches in 30 days; pass `min_matches_played_last_30d=0` to include inactive ones.
- `GET /v1/players/steam?account_ids=a,b,…` – batch Steam profiles (name, avatar, profileurl), no Steam key needed
- `GET /v1/players/rank?account_ids=a,b,…` – batch current rank (`badge`)
- `GET /v1/players/hero-stats?account_ids=a,b,…` – per-player, per-hero lifetime stats (used for team balance)
- `GET /v1/players/{account_id}/match-history` – full history: `player_team`, `match_result` (win = equal), `player_kills/deaths/assists`, `net_worth`, `match_duration_s`, `match_mode` (1 unranked, 4 ranked), `game_mode` (4 street brawl), `ranked_display_badge`

### Matches
- `GET /v1/matches/{id}/metadata` – `match_info.players[]` with explicit `team` (0 = Amber, 1 = Sapphire), `stats[]` snapshots (last = final), `winning_team`. Matches not yet stored are fetched from Steam on demand; when Steam is throttled this returns **503 with a long `Retry-After`** (minutes), so don't retry blindly.

### Analytics
- `GET /v1/analytics/hero-stats` – per hero: `matches`, `wins`, `total_kills/deaths/assists`, `total_net_worth`. Pick rate = `matches / (Σmatches / 12)`.
- `GET /v1/analytics/item-stats` (`hero_id=` optional) – per item: `matches`, `wins`, `avg_buy_time_s`. Pick rate = `matches / Σ hero-stats matches` (same time window).
- Both default to the last 30 days; pass `min_unix_timestamp` rounded to the hour so repeat requests hit the API cache.
- Shared analytics rate limit; responses send `Retry-After` on 429.

### Ranks / badges
- Badge = `tier * 10 + subrank` (e.g. 33 = Acolyte 3, 116 = Eternus 6). Tiers 0–11: Obscurus, Initiate, Seeker, Acolyte, Sentinel, Mystic, Ritualist, Emissary, Oracle, Phantom, Ascendant, Eternus.
- Filter analytics with `min_average_badge` / `max_average_badge` in the same format.
