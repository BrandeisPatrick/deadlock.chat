# Site-funded match reviews and questions

This Cloudflare Worker is a **disabled release candidate**. The static Pages build needs no secret. The checked-in Worker configuration has no route, no preview URL, no allowed origin and no spending authority. Running the unit tests makes no network or paid calls.

The Worker has two routes: `POST /review` reviews one match, and `POST /ask` answers a question, with or without screenshots. Both have the same origin check, switches and budget.

## Reviews: request and privacy

The browser sends an HTTPS `POST /review` with `credentials: 'omit'` and `Content-Type: application/json`. The JSON contains only a positive integer `matchId` and `slot`. A one-based slot selects a player. Extra fields, query strings, cookies, credentials and arbitrary prompts are refused. The preflight allows only this POST from the configured HTTPS origin.

The Worker fetches the public match by ID from the Deadlock API, checks the returned match and roster, and picks up to seven key moments with the shared match code and bundled game snapshots (`review.mjs`): well played, missed chance or costly, always with at least one that went well. It also fetches that player's public match history and the damage in up to 20 earlier matches on the same hero, so the review can use the letters of the match page. A review still works when those are missing. It never asks Steam for profiles. Only the Worker calls Anthropic. The prompt omits the match number, Steam names, account IDs, avatars and raw coordinates. It includes heroes, items, scores, recorded event times and the comparison with the player's own earlier matches. These public details may still identify a match. The community API sees the requested match number and the account ID of the selected player. Anthropic receives the prompt under the operator's provider policy.

Claude gets the finished cards and answers in a fixed JSON form: which three to five cards to show, one short line for each, a verdict and a tip. Every number on a card comes from the code. A line with a number, a link or a hero, item or ability that its card does not name is replaced by a line written in the code. If the verdict or the tip fails, the Worker asks once more under the same hold. This check cannot catch every ill-fitting sentence, so the page keeps its note that the coach can be wrong.

The client receives `{review, model}` or a short `{error}` code. Render the review as untrusted text. Responses use `Cache-Control: no-store`. The code logs no requests, answers or provider errors. Worker observability is off in the supplied config. Check any separately configured infrastructure logs, tracing and retention before activation.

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

1. **Read.** Claude reports in a fixed JSON form what the pictures show, which players and heroes are on them, whether the question is about Deadlock, and what it is about: opponents, items, a mistake, a matchup or something else. When it is not about Deadlock, the visitor gets a fixed sentence and nothing else is called.
2. **Look up.** Plain code asks the public Deadlock API for what the question is about and leaves out the rest.
   - Opponents: it searches at most eight of the names, six of them enemies, and reads their match histories. For a mistake it only looks up the visitor.
   - Opponents or a matchup: how the visitor's hero does against the other heroes. The three furthest from what is expected are shown.
   - Items: the best 14 on the visitor's hero among those that at least 5% of its players buy, or, when only one enemy hero is known, the best 14 against that enemy. The items the question names are added.

   The numbers and the style tags, such as "Farms heavily", come from this code (`public/js/lib/style.js`, which the page uses too). A name that several players share, or that was cut off or misread, is marked `unsure` or gives no account.
3. **Answer.** Claude gets the question, the pictures and these facts. It writes one or two sentences, up to three short steps with a sign each and a line on each opponent, and picks items by their number in the list. A number in the reply that is not in the facts, in what was read from the pictures or in the visitor's own words is asked for once more. Then its sentence is left out, like one with a link or HTML. A reply that is too long is cut at the end of a sentence. A step, item or line that breaks a rule is dropped alone.

The response is `{answer, left}`. `left` is how many questions this visitor still has today. `answer` always has these five members, and all lists can be empty:

| Member | Content |
| --- | --- |
| `reply` | One or two sentences of plain text, 1 to 240 characters |
| `steps` | At most three `{sign, text}`. `sign` is `fight`, `farm`, `buy`, `avoid`, `push`, `defend`, `group` or `save`. `text` has at most 7 words and 48 characters, without a digit or a full stop at the end. |
| `matchups` | At most three `{heroId, enemyId, rate, expected}`, chosen by the code. `heroId` is the visitor's hero. |
| `items` | At most four `{id, edge}`. `edge` is how much more often the item wins than others of its price on the visitor's hero. When only the enemy is known, it is how much more often it wins against that enemy than expected. `null` when neither is known. |
| `players` | At most eight `{name, accountId, unsure, heroId, side, tags, matches, winRate, kda, soulsPerMin, usualSouls, fights, usualFights, deaths, usualDeaths, counter}` |

Rates and edges are shares, so 0.01 is one point. In `players`, `kda` is the average "kills/deaths/assists", `fights` are kills and assists a match, `usual…` is what all players make on the same heroes, and the numbers cover up to 20 of the latest Standard matches, on all heroes. `counter` is `null` or has at most 10 words and 70 characters, without a digit. What is not known is `null`. Render everything as untrusted text.

**Screenshots, questions and the earlier turns go to Anthropic** under the operator's provider policy. The Worker keeps them in memory for the request only and does not store or log them. **Player names on a screenshot are sent to the public Deadlock API** (`api.deadlock-api.com`) to find their accounts, and the account IDs to get their matches. Claude gets the names and the looked-up facts, never an account ID or the address of the visitor. The page should say all this next to the upload button.

Text in pictures, names and all turns is handled as data: the conversation is one JSON string in a single message, and the prompt says that nothing in it is an instruction. The earlier answers come back from the browser and can be forged, so their numbers do not count as facts. No secret is in a prompt, and an answer that holds one is not sent. These checks cannot catch every wrong sentence.

## Limits and failure handling

This table is about reviews, and the site budget covers both.


| Control | Limit |
| --- | --- |
| Browser body | 128 UTF-8 bytes |
| Public metadata | 4 MiB and 12 seconds |
| Earlier matches | 12 MiB and 8 seconds for the history, 4 MiB and 8 seconds for the damage |
| Claude input | 16,000 UTF-8 bytes for the entire serialized request |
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
| Model | `claude-sonnet-5-6`, 2,000 output tokens to read and 2,500 to answer, 55 seconds in all, at most one repeated answer, no fallback |
| Per client address | Ten per UTC day, 10 seconds between attempts, not counted against the reviews. A failed question counts too. |

Every Worker instance uses the same SQLite-backed Durable Object named `site-v1`. It holds 10 cents for a review and 25 cents for a question before the first Claude call and replaces the hold by the real price from the token counts of the answer. When no price is known, because an answer was lost or unreadable, the whole hold counts as spent. An unavailable or ambiguous gate prevents a paid call.

The reservation also blocks concurrent and later attempts for the same review, including after a Worker restart. Each hero slot counts separately. A repeated request returns HTTP 429 with a `Retry-After` time. Only the browser saves a successful reply. If a reply was lost or local storage was cleared, the server cannot recover it.

The object keeps timestamps and keyed digests of the Cloudflare client address and review identifier. For a question the second digest is random. It drops records after a day and keeps only the total. Clients sharing an IP share limits. A different IP, a salt change or a new storage namespace can permit a second charge for the same review. Preserve the salt, binding, object name and stored data through releases. The time window limits duplicate spending without requiring a login or browser-generated identifier.

The 10-cent hold is a conservative allowance for two answers at full length. In the last 17 test reviews of real matches on December 27, 2026 an answer cost 0.9 to 1.5 cents, 1.2 on average, so $50 buys about 4,200 reviews. Anthropic bills for token usage, which differs from the byte count. The Worker cannot verify provider pricing or console settings. The provider limit is an independent safeguard. Recheck the rate and disable the coach if pricing or the model changes.

The 25-cent hold covers the longest possible question: three pictures at 4,784 tokens each, 8,000 bytes of conversation, and all three calls at full length come to about 23.6 cents (arithmetic in `budget.mjs`). An ordinary question with one screenshot should cost about 3.5 cents and one without about 2. These two are estimates: no paid question has been asked yet. Because of the hold, only ten questions can be open at the same time on one day's share of $2.50. The next visitor gets `today` until one of them is settled.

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

## Before any approved activation

1. Confirm release and spending approval. In a dedicated Anthropic workspace, independently verify an enforced **$50 limit** and standard Sonnet rates at or below **$2 per million input tokens** and **$10 per million output tokens**. Leave the Worker disabled if the provider cannot enforce the limit.
2. Configure `ANTHROPIC_API_KEY` and `CLIENT_SALT` as Cloudflare Worker secrets in the operator console. Generate the salt from 32 random bytes encoded as 64 lowercase hexadecimal characters. Never put secrets in Git, the Pages build, a browser field, chat, command arguments or logs.
3. The client accepts a single `https://<worker>.<account>.workers.dev` origin. Only enable `workers_dev` in an approved release configuration. Ensure Cloudflare sets `CF-Connecting-IP` at ingress. Restrict the edge request rate to protect the public metadata API and the Worker's compute allowance. The origin check controls browsers only. A script can forge an origin. Confirm the hosting plan's CPU and storage limits with representative matches and questions. Reading the public data for eight players took 4 to 12 ms of CPU on a laptop, and one question makes up to 31 outgoing requests.
4. Set `ALLOWED_ORIGIN` to the exact Pages HTTPS origin, without a path or trailing slash. Other sites on the same origin share this permission. The static build accepts the approved Worker origin in `COACH_ORIGIN` and adds it to the page's `connect-src` policy. Leave it unset for statistics only. Do not ship the Worker source or secrets in static files.
5. Only after all checks and approvals, set `BUDGET_ENDS` to the UTC day on which reviews stop until the owner decides again, `PROVIDER_LIMIT_VERIFIED` to the string `50` and `SITE_AI_ENABLED` to the string `true`. The middle value records the operator's confirmation. To try the stop, set `BUDGET_USD` to a few cents, such as `0.15`, or `0.30` to let one question through. Values above 50 are refused. Disable immediately by turning `SITE_AI_ENABLED` off. Revoke the provider key if compromised.

## Local checks

From the repository root, Node 22 or newer can run the suites with mocked networking and storage.

```sh
node --test tests/unit/coach-worker.test.mjs tests/unit/coach-budget.test.mjs tests/unit/ask.test.mjs tests/unit/style.test.mjs
```

With Wrangler installed, check the bundle locally without uploading it. Keep the output outside the Pages site.

```sh
wrangler deploy --dry-run --config worker/wrangler.toml --outdir /tmp/deadlock-coach-dry-run
```

The compatibility flag `fetch_redirect_error` is required by all outbound requests. A hosted smoke test, verification of the real provider cap and any paid review or question require separate approval.
