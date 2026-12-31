# Maintainer notes

What a maintainer needs beyond the [README](README.md). The [architecture and API rules](CLAUDE.md) and the [Worker guide](worker/README.md) have the details.

## Release

1. `npm test`, then the [browser checks](tests/browser/README.md) against `npm run build && npm run preview:pages`. `coach.cjs` needs a build with `COACH_ORIGIN=https://coach.test.workers.dev`.
2. Push to `main`. The [Pages workflow](.github/workflows/pages.yml) runs the unit tests, builds and publishes.
3. `npm run deploy` for the Cloudflare address, and `npm run deploy:coach` when something under `worker/`, `public/data/` or a shared module in `public/js/lib/` changed. Deploy the Worker first when the shape of an answer changes: the page shows only answers in the shape it knows.
4. Open both addresses once. Cloudflare can serve the old files for about a minute.

The build refreshes four snapshots of game data and falls back to the ones in the repository. It stamps only `_site/sw.js`, so never commit a stamped `public/sw.js`.

## Switch the coach off

Set `SITE_AI_ENABLED = "false"` in [worker/wrangler.toml](worker/wrangler.toml) and run `npm run deploy:coach`. The page then says that the coach is not available, and everything else works. It also stops by itself on `BUDGET_ENDS` and when the budget is used up.

## Ready reviews

`docs/ready-reviews.json` holds fifty reviews written ahead of time and checked for facts: the last ten matches of each of the five example players on 28 December 2026. They do not follow new matches. Match lists mark them.

## Check a real match

1. On the local home page search for Steam account ID `187900814`. Choose the player if a match is also offered. Compare the numeric ID when names collide. SteamID64 and numeric profile links work. A custom Steam `/id/` link needs a resolver, so use the name instead. Open match `159225071` from history or use the [focused local link](http://localhost:4173/deadlock.chat/#/match/159225071?focus=187900814).
2. At 390 px expect a Lady Geist loss in 35:49, team kills 13–39, K/D/A 2/9/3, 33,700 souls and 41,837 hero damage. Switch team tabs, tap players and expand damage, items, abilities, income and deaths. Check the same values at 1280 px. Confirm that there is no key field.
3. Open **Jump to stats → Movement and farm**. Lady Geist’s last recorded death was **34:23**. The last aligned live sample was **#2,089 at 2% HP**, with allies unknown. The false time 34:49 would result from treating the index as seconds. Slot 11’s death at 34:32 has a recorded location and an ambiguous path alignment. Show the event cross. Keep the live position, trail, HP and nearby players unknown.
4. Compare **Data → Export JSON** with **Full match JSON** and the original metadata response. Follow the setup below and verify the cached record reopens offline. The full file contains public identifiers and paths. Keep it private.

**Local offline setup.** The automated checks register the service worker in their own browser profiles. In a fresh manual localhost session, open the project while online, run `await navigator.serviceWorker.register('./sw.js')` and then `await navigator.serviceWorker.ready` in the developer console. Wait for `navigator.serviceWorker.controller?.scriptURL` to end in `/deadlock.chat/sw.js` before disconnecting and reloading. On a trusted HTTPS host registration is automatic.

The [game schema](https://github.com/SteamTracking/Protobufs/blob/2cb9b7829025ea08c0ed99e285c7b69a9dfa85bf/deadlock/citadel_gcmessages_common.proto#L466-L568) has an optional match-level `interval_s`, no per-point timestamp and no per-player start offset. Each teleport adds two samples, both with move type 1 (ability): where it left and where it arrived. `js/lib/replay.js` relies on that. The address and size of the map picture come from `/v1/assets/map` and are written in `js/match/replay.js`, so check them when the game gets a new map. The lines of the lanes in `worker/record.mjs` come from `zipline_paths` in the same answer. Use death event times, separate damage matrix times and ordered path samples. Never stretch a short path or infer isolation from missing allies. Keep conflicting checkpoint counters and logged events distinct in the UI, export and prompt.
