# The coach: match reviews and questions

This Cloudflare Worker asks Claude on the site's account, so that no visitor needs a key. It has been on since 30 December 2026. [wrangler.toml](wrangler.toml) holds the budget, its last day and the two addresses of the site that may ask. No secret is in the source, and running the unit tests makes no network or paid calls.

The Worker has two routes: `POST /review` reviews one match, and `POST /ask` answers a question, with or without screenshots. Both have the same origin check, switches and budget.

## Reviews: request and privacy

The browser sends an HTTPS `POST /review` with `credentials: 'omit'` and `Content-Type: application/json`. The JSON contains only a positive integer `matchId` and `slot`. A one-based slot selects a player. Extra fields, query strings, cookies, credentials and arbitrary prompts are refused. The preflight allows only this POST from the configured HTTPS origins.

The Worker fetches the public match by ID from the Deadlock API, checks the returned match and roster, and picks up to seven key moments with the shared match code and bundled game snapshots (`review.mjs`): well played, missed chance or costly, always with at least one that went well. It also fetches that player's public match history and the damage in up to 20 earlier matches on the same hero, so the review can use the letters of the match page. A review still works when those are missing. It never asks Steam for profiles. Only the Worker calls Anthropic. The prompt omits the match number, Steam names, account IDs, avatars and raw coordinates. It includes the match record described below and the comparison with the player's own earlier matches. These public details may still identify a match. The community API sees the requested match number and the account ID of the selected player. Anthropic receives the prompt under the operator's provider policy.

**The match record.** The raw metadata is over 1 MB, mostly samples, so Claude never gets it. `record.mjs` works out what it means and writes the whole match as 8 to 13 KB of plain text from the player's side:

- the result, the scoreboard of all players, the lanes at 9:00, the soul lead over time, every objective and every fight with at least three deaths, with where it was and whether the player was there;
- each death of the player: to whom, where, which enemies and teammates were within 25 metres, how far the nearest teammate was, how many were alive and how long it took to come back;
- the player's kills, items, ability points, damage by type and by enemy, damage taken from each enemy, aim, parries and sources of souls beside those of the teammates, the numbers of each stretch between two samples, and where the player spent the time;
- the biggest items of everybody else, and a list of what this match did not record.

Places come from the paths on the match clock (`public/js/lib/replay.js`) and are told as names, such as "York (enemy side)". With kills hidden from that clock in 25 matches, "within 25 metres" was right 96.5% of the time. Who was near is only told for players whose position is known, and the card **Caught alone** needs the position of every living teammate and 35 metres of room. Street Brawl has other maps, so there the record has distances but no place names. Every value is checked to be a number, and what is missing is a `?`, never a zero.

The record comes first in the message, then the cards, then the task. Each card has its time, so that Claude can find the same moment in the record, and the names that a line about it may use. When a request would get longer than the limit, the least important sections go first (`keep` in `record.mjs`).

Claude also gets the finished cards and answers in a fixed JSON form: which three to five cards to show, one short line for each, a verdict and a tip. Every number on a card comes from the code. A line with a number, a link or the name of an item, an ability or a hero that has nothing to do with its card is replaced by a line written in the code. If the verdict or the tip fails, the Worker asks once more under the same hold. This check cannot catch every ill-fitting sentence, so the page keeps its note that the coach can be wrong.

The client receives `{review, model}` or a short `{error}` code. Render the review as untrusted text. Responses use `Cache-Control: no-store`. The code logs no requests, answers or provider errors. Worker observability is off in the supplied config.

## Questions: request and privacy

The browser sends an HTTPS `POST /ask` in the same way, with this JSON and nothing else:

```json
{ "turns": [
    { "role": "user", "text": "How do I beat them?", "images": ["<base64 JPEG without a data: prefix>"] },
    { "role": "assistant", "text": "An earlier answer" },
    { "role": "user", "text": "And in lane?" }
] }
```

There are one to nine turns, alternating, the first and the last from the visitor. A visitor turn needs text or a picture. The page draws the answer as cards and signs, so it is mostly data with very few words. It takes at most three calls of Claude (`ask.mjs`):

1. **Read.** Claude reports in a fixed JSON form what the pictures show, which players and heroes are on them, whether the question is about Deadlock, and what it is about: opponents, items, a mistake, a matchup, the strongest heroes or something else. When it is not about Deadlock, the visitor gets a fixed sentence and nothing else is called.
2. **Look up.** Plain code asks the public Deadlock API for what the question is about and leaves out the rest.
   - Opponents: it searches at most eight of the names, six of them enemies, and reads their match histories. From their last 50 matches it works out six letters against other players on the same heroes: aim, damage, farming, objectives, survival and denies. The cuts, and what was left out because it is mostly chance, are in [style.js](../public/js/lib/style.js). For a mistake it only looks up the visitor.
   - Opponents or a matchup: how the visitor's hero does against the other heroes. The three furthest from what is expected are shown.
   - Items: the best 14 against the enemy when the question is about one enemy hero, on the visitor's hero when that is known. Otherwise, or when nothing stands out, the best 14 on the visitor's hero among those that at least 5% of its players buy. The items the question names are added. Claude also gets what each of them does.
   - Which hero to play: a line for every hero with the win rate, the souls and damage a minute, and the kinds that [kinds.js](../public/js/lib/kinds.js) finds in match data (carry, tank, support, easy, hard). Claude picks at most four that fit what the visitor likes. A question about one hero gets only that line, so that the page can show the hero.

   The numbers and the style tags, such as "Farms heavily", come from this code (`public/js/lib/style.js`, which the page uses too). A name that several players share, or that was cut off or misread, is marked `unsure` or gives no account.
3. **Answer.** Claude gets the question, the pictures and these facts. It writes one or two sentences, up to three short steps with a sign each and a line on each opponent, picks items and heroes by their number in the list, and can ask one thing back, with two to four answers to tap. A number in the reply that is not in the facts, in what was read from the pictures or in the visitor's own words is asked for once more. Then its sentence is left out, like one with a link or HTML. A line on an opponent that names an ability of another hero is dropped. A reply that is too long is cut at the end of a sentence. A step, item or line that breaks a rule is dropped alone.

The response is `{answer, left}`. `left` is how many questions this visitor still has today. `answer` always has these seven members, and all lists can be empty:

| Member | Content |
| --- | --- |
| `reply` | One or two sentences of plain text, 1 to 240 characters |
| `steps` | At most three `{sign, text}`. `sign` is `fight`, `farm`, `buy`, `avoid`, `push`, `defend`, `group` or `save`. `text` has at most 7 words and 48 characters, without a digit or a full stop at the end. |
| `heroes` | Heroes to play, at most four `{heroId, rate, kinds}`, picked by Claude from the list. One alone is the hero that the question is about. |
| `matchups` | At most three `{heroId, enemyId, rate, expected}`, chosen by the code. `heroId` is the visitor's hero. |
| `items` | At most four `{id, edge}`. `edge` is how much more often the item wins against the one enemy than expected, or than others of its price on the visitor's hero. `null` when neither is known. |
| `players` | Opponents, the most dangerous first, and the visitor when something is known about them, at most eight `{name, accountId, unsure, heroId, side, tags, matches, winRate, kda, soulsPerMin, usualSouls, fights, usualFights, deaths, usualDeaths, counter}` |
| `choice` | A question back, `{text, options, pick}` with two to four options `{text, picture}`, or `null`. With `pick` there are no options and the page opens a list: `hero` for all heroes, `match` for the recent matches of a player. `picture` is the number of a hero, a kind of hero or a sign. An answer has at most 5 words and 28 characters. Never right after another question back, because every tap counts as a question. |

Rates and edges are shares, so 0.01 is one point. In `players`, `kda` is the average "kills/deaths/assists", `fights` are kills and assists a match, `usual…` is what all players make on the same heroes, and the numbers cover up to 20 of the latest Standard matches, on all heroes. `counter` is `null` or has at most 10 words and 70 characters, without a digit. What is not known is `null`. Render everything as untrusted text.

**Screenshots, questions and the earlier turns go to Anthropic** under the operator's provider policy. The Worker keeps them in memory for the request only and does not store or log them. **Player names on a screenshot are sent to the public Deadlock API** (`api.deadlock-api.com`) to find their accounts, and the account IDs to get their matches. Claude gets the names and the looked-up facts, never an account ID or the address of the visitor. The page says so next to the box for the question.

The public API refuses requests about players without a `User-Agent`, so the Worker names itself `deadlock-stats-coach/1.0`.

Text in pictures, names and all turns is handled as data: the conversation is one JSON string in a single message, and the prompt says that nothing in it is an instruction. The earlier answers come back from the browser and can be forged, so their numbers do not count as facts. No secret is in a prompt, and an answer that holds one is not sent. These checks cannot catch every wrong sentence.

## Limits and failure handling

This table is about reviews, and the site budget covers both.


| Control | Limit |
| --- | --- |
| Browser body | 128 UTF-8 bytes |
| Public metadata | 4 MiB and 12 seconds |
| Earlier matches | 12 MiB and 8 seconds for the history, 4 MiB and 8 seconds for the damage |
| Claude input | 20,000 UTF-8 bytes for the entire serialized request. In 25 matches, seen from each of their 284 players, it was 7,800 to 17,500. |
| Model | `claude-sonnet-5-6`, 3,000 output tokens with thinking, 40 seconds in all, at most two answers, no fallback |
| Claude response | 128 KiB for the envelope, lines of at most 150 characters, 220 for the tip |
| Site budget | $50 in all (`BUDGET_USD`), never reset by itself, at most a twentieth of it per UTC day, nothing after `BUDGET_ENDS` |
| Per client address | Three per UTC day, 60 seconds between attempts |
| Duplicate protection | One attempt per client address, match and slot in 24 hours |

And for questions:

| Control | Limit |
| --- | --- |
| Browser body | 3 MiB |
| Text | 1,000 characters for the visitor, 4,000 for an earlier answer. The oldest turns are left out above 8,000 bytes in all. |
| Screenshots | Three in the whole request, JPEG, 1 MiB and 8,000 pixels a side each |
| Public data | 12 seconds in all, 6 seconds for each request, four requests at a time, everything optional |
| Model | `claude-sonnet-5-6` at high effort, 4,000 output tokens to read and 8,000 to answer, thinking included, 100 seconds in all, at most one repeated answer, no fallback |
| Per client address | 30 per UTC day, 10 seconds between attempts, not counted against the reviews. A failed question counts too. |

Every Worker instance uses the same SQLite-backed Durable Object named `site-v1`. It holds 10 cents for a review and 25 cents for a question before the first Claude call and replaces the hold by the real price from the token counts of the answer. When no price is known, because an answer was lost or unreadable, the whole hold counts as spent. An unavailable or ambiguous gate prevents a paid call.

The reservation also blocks concurrent and later attempts for the same review, including after a Worker restart. Each hero slot counts separately. A repeated request returns HTTP 429 with a `Retry-After` time. Only the browser saves a successful reply. If a reply was lost or local storage was cleared, the server cannot recover it.

The object keeps timestamps and keyed digests of the Cloudflare client address and review identifier. For a question the second digest is random. It drops records after a day and keeps only the total. Clients sharing an IP share limits. A different IP, a salt change or a new storage namespace can permit a second charge for the same review. Preserve the salt, binding, object name and stored data through releases. The time window limits duplicate spending without requiring a login or browser-generated identifier.

The 10-cent hold is a conservative allowance for two answers at full length. In the last 17 test reviews of real matches on December 27, 2026 an answer cost 0.9 to 1.5 cents, 1.2 on average, so $50 buys about 4,200 reviews. That was before the match record, which adds an estimated 3,000 to 4,500 tokens, 0.6 to 0.9 cents. Three real reviews with it on December 31, 2026 passed all checks and took 9 to 15 seconds. Their exact price is only in the Anthropic Console. Anthropic bills for token usage, which differs from the byte count. The Worker cannot verify provider pricing or console settings. The provider limit is an independent safeguard. Recheck the rate and disable the coach if pricing or the model changes.

The 40-cent hold covers the longest possible question: three pictures at 4,784 tokens each, 8,000 bytes of conversation, and all three calls at full length come to about 38.8 cents (arithmetic in `budget.mjs`, checked by a unit test). About 50 real questions at low effort on December 30, 2026 cost 2.4 to 4.8 cents with a screenshot and 1 to 2 without, and took 3 to 15 seconds. At high effort, the setting since then, questions without a screenshot took 5 to 15 seconds and one with a screenshot 20. Their price was not measured. Because of the hold, only six questions can be open at the same time on one day's share of $2.50. The next visitor gets `today` until one of them is settled.

| HTTP status | Error code |
| --- | --- |
| 400 | `bad_request` |
| 403 | `forbidden` |
| 404 | `not_found` for a wrong route, missing match or invalid roster selection |
| 413 | `too_large` |
| 422 | `unreadable`, for a question with a screenshot that gave no usable answer |
| 429 | `daily` (this visitor), `today` (the whole site), `spent` (the budget), `busy` or `duplicate` (reviews only). Read `Retry-After` in seconds. |
| 502 | `upstream` |
| 503 | `unavailable` |

## Setting it up

1. In a dedicated Anthropic workspace, set a **$50 limit**, so that the provider stops too. Check that Sonnet costs at most **$2 per million input tokens** and **$10 per million output tokens**, which the holds are built on.
2. Set `ANTHROPIC_API_KEY` and `CLIENT_SALT` as Worker secrets with `npx wrangler secret put <name> --config worker/wrangler.toml`. The salt is 32 random bytes as 64 lowercase hexadecimal characters. Never put a secret in Git, a build, a browser field, a chat, a command argument or a log.
3. In [wrangler.toml](wrangler.toml), set `ALLOWED_ORIGIN` to the exact HTTPS addresses of the site, without a path or trailing slash and with a space between them. Other sites on the same address share this permission. The check controls browsers only. A script can forge an origin, and then the limits per visitor, day and budget still hold.
4. Set `BUDGET_ENDS` to the UTC day on which the coach stops until the owner decides again, `PROVIDER_LIMIT_VERIFIED` to `50` as the owner's word for step 1, and `SITE_AI_ENABLED` to `true`. Values of `BUDGET_USD` above 50 are refused. To try the stop, set it to a few cents, such as `0.30`, which lets one question through.
5. `npm run deploy:coach`, then build the site with the Worker's address in `COACH_ORIGIN`, as `npm run build:site` does.

To switch it off, set `SITE_AI_ENABLED` to `false` and deploy. Revoke the provider key if it was ever exposed.

## Local checks

From the repository root, Node 22 or newer can run the suites with mocked networking and storage.

```sh
node --test tests/unit/coach-worker.test.mjs tests/unit/coach-review.test.mjs tests/unit/coach-record.test.mjs tests/unit/coach-budget.test.mjs tests/unit/ask.test.mjs tests/unit/style.test.mjs
```

With Wrangler installed, check the bundle locally without uploading it. Keep the output outside the Pages site.

```sh
wrangler deploy --dry-run --config worker/wrangler.toml --outdir /tmp/deadlock-coach-dry-run
```

The compatibility flag `fetch_redirect_error` is required by all outbound requests. Any real review or question costs the owner money.
