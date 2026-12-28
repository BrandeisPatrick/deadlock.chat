# Deadlock Stats · Maintainer handoff

> **28 December 2026.** Patrick approved the launch under MIT with coaching off. The site's home is [deadlock-stats.derby-night.workers.dev](https://deadlock-stats.derby-night.workers.dev) on Cloudflare, updated with `npm run deploy`. That overrides the GitHub Pages target and the license question below. The old site stays up at batlock.vercel.app until Patrick can sign in to Vercel, see the open issue. Coaching and its budget are still Patrick's to switch on. Six fact-checked reviews written ahead of time are in `docs/ready-reviews.json`. Two more failed the check and were left out. Fix both causes before coaching goes on: a won fight's card does not mention objectives the player's own team lost soon after it, and the goal "Be alive when your base is attacked" can appear when the base never fell.

**Ready with gates · 27 December 2026.** A maintainer with private repository access can reproduce the static app and continue QA from this page. Patrick owns the project. Public release and paid coaching are on hold. **The old Vercel site still responds.** See [what needs action](#what-needs-action) before changing a host.

| Reference | Verified checkpoint |
| --- | --- |
| Working branch | [`bp/gallant-brown-lewc1e`](https://github.com/BrandeisPatrick/deadlock.chat/tree/bp/gallant-brown-lewc1e) in private `BrandeisPatrick/deadlock.chat` |
| Tested application | [`6ab7c2f8cfa06717439e07315d220b5b77ffd4e5`](https://github.com/BrandeisPatrick/deadlock.chat/commit/6ab7c2f8cfa06717439e07315d220b5b77ffd4e5) · this checkpoint changes documentation only |
| Review | [PR #1](https://github.com/BrandeisPatrick/deadlock.chat/pull/1) open, unmerged into [`main` at `2793baa`](https://github.com/BrandeisPatrick/deadlock.chat/commit/2793baacf7d5d4b8628a79fd98fbf8439c5248f1) |
| Static build | 82 files, service worker `8caa0760de3e`, coaching disabled. A new build can fetch newer data. |

[![Readiness dashboard with a masked 390 px post-match screen. Local checks passed. Hosting, license, phone QA and paid coaching remain open.](docs/handoff/readiness.png)](docs/handoff/readiness.png)

## Product and decisions

Help Deadlock players find their Steam profile, understand a win or loss on a phone, then dig into a player's build, movement, economy and damage. The app also offers hero and item stats, matchups, a draft estimate, saved profiles and offline matches. It uses plain JavaScript and the free [community Deadlock API](https://api.deadlock-api.com/docs). Public coverage varies. Missing evidence must stay visibly unavailable.

- **Patrick selected** a private source repository with a static GitHub Pages target at `/deadlock.chat/`, retirement of the old Vercel site and owner-funded, usage-limited Claude coaching. Visitors never provide keys. Keep statistics usable with coaching disabled.
- **Proposed implementation** uses a separate Cloudflare Worker, Claude Sonnet 5.6 and a persistent SQLite budget. Patrick set **$50 for the first month**. After that reviews stay off until Patrick decides again. Verify an independent provider hard cap before activation.
- **Still open** are the service host, public release, license sign-off, final name and domain. The branch uses [MIT](LICENSE) with [font notices](public/fonts/OFL.txt). Keep the working name Deadlock Stats. Leave the [63 legacy files and two old branches](https://github.com/BrandeisPatrick/deadlock.chat/blob/6ab7c2f8cfa06717439e07315d220b5b77ffd4e5/HANDOFF.md#waiting-on-pat) intact. That inventory is historical. Its personal-key and Vercel instructions are obsolete.
- **Current scope** covers handoff documentation on this branch. No new features, deletions, public uploads, merge, deployment, provider calls or other purchases. Keep credentials out of chat, Git, browser fields, logs, tests and builds. Preserve local work and never commit a stamped `public/sw.js`.

## What needs action

| Order and owner | Next step and acceptance check |
| --- | --- |
| 1 · Vercel project administrator | Patrick requested retirement. [The legacy app](https://batlock.vercel.app/) returned HTTP 200 on 27 Dec. An authenticated project administrator is needed to pause it. Verify in the console and from a signed-out browser that the old app is unavailable. Preserve the project and its data. The old proxy was flagged as unrestricted. Do not exercise it. Disabling Git deployments on this branch cannot stop a running site. |
| 2 · Patrick and repository admin | Confirm MIT and rights to distribute the included assets. Check private-repo Pages plan eligibility and settings access without changing visibility. The [target URL](https://brandeispatrick.github.io/deadlock.chat/) returned HTTP 404 on 27 Dec. Record approval for the release scope, including whether statistics may launch while coaching remains off. |
| 3 · QA and Patrick | Run the [local checks](#reproduce-the-checks) on a clean checkout. For physical phones, first verify an authorized private HTTPS link to the tested files. A phone’s localhost points to the phone, and plain LAN HTTP cannot test service workers. On a real iPhone and Android phone, repeat the [player flow](#check-a-real-match) with touch and a screen reader. Confirm focus, tab and disclosure labels, readable values, exports, offline reload and no sideways clipping. These checks remain open. |
| 4 · Release operator, only after explicit approval | Confirm the exact commit and destination before merging or publishing. Scan the source and exact output, resolve every finding, retain the tested files and publish only the contents of `_site/`. Run the [hosted checks](tests/browser/README.md#after-an-approved-pages-release) using those same files in all three engines. Verify the active worker version, search, download, offline reopen and coach state. The upgrade simulation covers the same origin only. Browser storage does not move from Vercel to Pages. |
| Separate gate · Claude operator | Follow the [operator guide](worker/README.md#before-any-approved-activation). Require an approved host, verified dedicated Anthropic workspace hard cap, current pricing, secure server-only provisioning, permitted origin, edge limits and persistent storage. Keep it off if any check fails. After separate authorization for one capped review, record response quality, usage and cost if available. Stop after one attempt, even on a lost reply. |

## Reproduce the checks

Use an authorized full clone, Node 22 or newer, Git, tar and a clean shell with no AI or Steam credentials. The old commit is needed for the upgrade simulation. Playwright 1.66.1 was used for the recorded runs. Install browser system dependencies if the host requires them.

```bash
git clone --branch bp/gallant-brown-lewc1e https://github.com/BrandeisPatrick/deadlock.chat.git
cd deadlock.chat
git status --short --branch
git rev-parse HEAD
git log -1 --format=%H -- HANDOFF.md
git cat-file -e '2793baa^{commit}'
git diff --name-status 6ab7c2f8cfa06717439e07315d220b5b77ffd4e5 HEAD
npm install
npm test
npm install --no-save playwright@1.66.1
npx playwright install chromium webkit firefox
unset COACH_ORIGIN
npm run build
node scripts/check-pages.mjs
npm run preview:pages
```

Compare the diff with the tested code before relying on its results. The build recreates `_site/`, refreshes four snapshots there with checked-in fallbacks and stamps only `_site/sw.js`. Use [the local project path](http://localhost:4173/deadlock.chat/) for browser QA. The source server on port 5173 includes legacy routes. In a second terminal at the repository root run the following commands sequentially.

```bash
set -e
export BASE=http://localhost:4173/deadlock.chat/
for PW_BROWSER in chromium webkit firefox
do
  export PW_BROWSER
  for suite in upgrade pages identity keys sweep screens offline trajectory hosted
  do
    node "tests/browser/$suite.cjs"
  done
  node tests/browser/regressions.cjs review toast
done
```

Require exit code zero and no `FAIL`, `OVERFLOW`, `THREW` or `TIMEOUT` results. Follow the [browser guide](tests/browser/README.md) for individual cases. These checks use public records and intercept coaching. Respect real API rate limits and `Retry-After`. Record dependency versions and data changes when comparing reruns. The lockfile is ignored and there is no automatic CI run.

For the release scan, use detect-secrets 1.5.0 with `detect-secrets scan --no-verify .` at the repository root and `detect-secrets scan --no-verify --all-files _site` on the exact generated files. The flag prevents network validation of possible secrets. Inspect each finding privately. Confirm the output excludes credentials, server code and legacy routes. A scan cannot guarantee absence of secrets.

## Check a real match

1. On the local home page search for Steam account ID `187900814`. Choose the player if a match is also offered. Compare the numeric ID when names collide. SteamID64 and numeric profile links work. A custom Steam `/id/` link needs a resolver, so use the name instead. Open match `159225071` from history or use the [focused local link](http://localhost:4173/deadlock.chat/#/match/159225071?focus=187900814).
2. At 390 px expect a Lady Geist loss in 35:49, team kills 13–39, K/D/A 2/9/3, 33,700 souls and 41,837 hero damage. Switch team tabs, tap players and expand damage, items, abilities, income and deaths. Check the same values at 1280 px. Confirm the coach is disabled with no key field or provider request.
3. Open **Jump to stats → Movement and farm**. Lady Geist’s last recorded death was **34:23**. The last aligned live sample was **#2,089 at 2% HP**, with allies unknown. The false time 34:49 would result from treating the index as seconds. Slot 11’s death at 34:32 has a recorded location and an ambiguous path alignment. Show the event cross. Keep the live position, trail, HP and nearby players unknown.
4. Compare **Data → Export JSON** with **Full match JSON** and the original metadata response. Follow the local setup below and verify the cached record reopens offline. The full file contains public identifiers and paths. Keep it private.

**Local offline setup.** The automated checks register the service worker in their own browser profiles. In a fresh manual localhost session, open the project while online, run `await navigator.serviceWorker.register('./sw.js')` and then `await navigator.serviceWorker.ready` in the developer console. Wait for `navigator.serviceWorker.controller?.scriptURL` to end in `/deadlock.chat/sw.js` before disconnecting and reloading. On a trusted HTTPS host registration is automatic.

The [game schema](https://github.com/SteamTracking/Protobufs/blob/2cb9b7829025ea08c0ed99e285c7b69a9dfa85bf/deadlock/citadel_gcmessages_common.proto#L466-L568) has an optional match-level `interval_s`, no per-point timestamp and no per-player start offset. Use death event times, separate damage matrix times and ordered path samples. Never stretch a short path or infer isolation from missing allies. Keep conflicting checkpoint counters and logged events distinct in the UI, export and prompt.

## Evidence and limits

**Rechecked 27 Dec.** Node 24.22.3 passed 120/120 unit tests with zero skipped, including the 19 Worker and budget tests. `node scripts/check-pages.mjs` passed. All 82 files matched across the retained local build, QA server and ZIP. The local QA index loaded at 320, 390 and 1280 px. At 390 px all three engines passed manual service worker registration and an offline Settings reload. In Firefox, leaving Playwright request interception active produced `NS_ERROR_OFFLINE`. Removing interception before reload passed. No production deployment or billing was verified.

The 27-plugin source and output scans found two flags, both reviewed. They were the environment check in `worker/coach.mjs` and the generated version in `_site/sw.js`. Neither contained credentials.

**Recorded 26 Dec.** The following results come from the tested application and earlier usability rounds. The counts overlap.

| Coverage | Result |
| --- | --- |
| Unit and browser suites | 120/120 on Node 22.24.0, 24.22.3 and 26.15.1. The ten commands above produced 170 successful result lines per engine in Chromium, WebKit and Firefox. The sweep covered 15 routes × 360, 390 and 1280 px × three engines = 135 layouts without overflow. The upgrade, offline, static-path and key-removal checks passed. [Search tests](tests/browser/identity.cjs) at 390 and 1280 px exercised namesakes, number ambiguity, saved profiles and recovery after simulated HTTP 429. Firefox used a narrow touch viewport for phone cases. |
| ID lookup and phone details | A 390 px run returned HTTP 200 for 15/15 public requests, 1,049 history entries at capture and a byte-identical 1,231,818-byte full export. Saving survived reload. One 12-player match replay at 320, 360, 390 and 430 px passed 2,986 comparisons, with 192 disclosure toggles and 32 section jumps. |
| Public matches | [Five movement cases](tests/browser/README.md#movement-cases) cover the example above, absent paths, Street Brawl, partial data and shortened tracks. Six additional profiles led to six more matches, for 11 distinct matches in total. See the sample IDs below. |
| Six additional records | Both exports checked across 72 player slots, 624 checkpoint intervals, 1,058 ability events and 154,414 path samples. All six had `interval_s = 1`. Of 526 deaths, 518 aligned and eight stayed unresolved. For 183 aligned cases the index differed from game time. In 35 of 72 rows a final statistic differed from a checkpoint. |
| Simulated QA | 139 locally constructed prompts across 11 matches, including 128 player and 11 team cases. Modified copies with missing or ambiguous fields passed 328 additional checks. Four AI personas tried search, replay, competitive analysis and coaching before and after UI changes. The revisions separated same-name accounts, distinguished sample numbers from game time and made exact totals visible before expanding details. The early coach exercise predates removal of personal keys. Current [keyless tests](tests/browser/keys.cjs) intercept the service. No human usability study, real phones, native Safari, screen readers or live Claude response. |
| Security and quota | In [mocked HTTP tests](tests/unit/coach-worker.test.mjs), 12 duplicates reached the simulated provider once despite a lost response and two restarts. Only one of 12 requests took the final reservation. Storage failure blocked all provider traffic. |

The six additional match IDs were `161032566`, `161262024`, `161044989`, `160958084`, `159839251` and `160988117`. Public data changes. The raw captures, supplemental replay scripts, persona notes, scan logs and historical ZIP are outside Git. The ZIP SHA-256 was `3bf54d2df8667512865c60ab8ace06d0f5fcdb3391a7ec76770cb699f5a446ea`. Use the tracked tests and fresh API responses for new evidence. A rebuild needs its own scan and checks.

## Where to look

- [Setup and features](README.md) and [architecture and API rules](CLAUDE.md) cover routing, IndexedDB, safe rendering and sync. Start at [the match view](public/js/views/match.js), [metadata cache](public/js/core/match-record.js), [shared record](public/js/lib/dossier.js), [movement](public/js/lib/trajectory.js) and [damage](public/js/lib/damage.js). The old draft accuracy figure lacks a reproducible evaluation dataset.
- [The static build](scripts/build-pages.mjs) excludes legacy functions and server-only files. Pages uses the HTML content security policy. Vercel response headers do not transfer. Other projects on the same hostname share the browser origin.
- [The client](public/js/ai/site.js) can send only `matchId` and a one-based `slot`. [The Worker](worker/coach.mjs) fetches a fresh match and builds [the key moments and a fixed prompt](worker/review.mjs) without names, account IDs, match ID or raw coordinates. Public stats may still identify a match. Only the Worker may call Anthropic.
- [The disabled configuration](worker/wrangler.toml) has no public route or allowed origin. [The budget](worker/budget.mjs) holds 10¢ per attempt, then counts the real price, up to $50 in all and $2.50 a UTC day, three per IP per UTC day and 60 seconds apart. A duplicate IP, match and slot stays blocked for 24 hours. Preserve the salt and storage namespace across restarts. Shared or changing IPs limit this protection. A hold is final if a reply is lost. Actual token billing is separate.
