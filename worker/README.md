# Site-funded match reviews

This Cloudflare Worker is a **disabled release candidate**. The static Pages build needs no secret. The checked-in Worker configuration has no route, no preview URL, no allowed origin and no spending authority. Running the unit tests makes no network or paid calls.

## Request and privacy

The browser sends an HTTPS `POST /review` with `credentials: 'omit'` and `Content-Type: application/json`. The JSON contains only a positive integer `matchId` and `slot`. A one-based slot selects a player. Extra fields, query strings, cookies, credentials and arbitrary prompts are refused. The preflight allows only this POST from the configured HTTPS origin.

The Worker fetches the public match by ID from the Deadlock API, checks the returned match and roster, and picks up to seven key moments with the shared match code and bundled game snapshots (`review.mjs`): well played, missed chance or costly, always with at least one that went well. It also fetches that player's public match history and the damage in up to 20 earlier matches on the same hero, so the review can use the letters of the match page. A review still works when those are missing. It never asks Steam for profiles. Only the Worker calls Anthropic. The prompt omits the match number, Steam names, account IDs, avatars and raw coordinates. It includes heroes, items, scores, recorded event times and the comparison with the player's own earlier matches. These public details may still identify a match. The community API sees the requested match number and the account ID of the selected player. Anthropic receives the prompt under the operator's provider policy.

Claude gets the finished cards and answers in a fixed JSON form: which three to five cards to show, one short line for each, a verdict and a tip. Every number on a card comes from the code. A line with a number, a link or a hero, item or ability that its card does not name is replaced by a line written in the code. If the verdict or the tip fails, the Worker asks once more under the same hold. This check cannot catch every ill-fitting sentence, so the page keeps its note that the coach can be wrong.

The client receives `{review, model}` or a short `{error}` code. Render the review as untrusted text. Responses use `Cache-Control: no-store`. The code logs no requests, answers or provider errors. Worker observability is off in the supplied config. Check any separately configured infrastructure logs, tracing and retention before activation.

## Limits and failure handling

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

Every Worker instance uses the same SQLite-backed Durable Object named `site-v1`. It holds 10 cents before a Claude call and replaces the hold by the real price from the token counts of the answer. When no price is known, because an answer was lost or unreadable, the whole hold counts as spent. An unavailable or ambiguous gate prevents a paid call.

The reservation also blocks concurrent and later attempts for the same review, including after a Worker restart. Each hero slot counts separately. A repeated request returns HTTP 429 with a `Retry-After` time. Only the browser saves a successful reply. If a reply was lost or local storage was cleared, the server cannot recover it.

The object keeps timestamps and keyed digests of the Cloudflare client address and review identifier. It drops records after a day and keeps only the total. Clients sharing an IP share limits. A different IP, a salt change or a new storage namespace can permit a second charge for the same review. Preserve the salt, binding, object name and stored data through releases. The time window limits duplicate spending without requiring a login or browser-generated identifier.

The 10-cent hold is a conservative allowance for two answers at full length. In the last 17 test reviews of real matches on December 27, 2026 an answer cost 0.9 to 1.5 cents, 1.2 on average, so $50 buys about 4,200 reviews. Anthropic bills for token usage, which differs from the byte count. The Worker cannot verify provider pricing or console settings. The provider limit is an independent safeguard. Recheck the rate and disable reviews if pricing or the model changes.

| HTTP status | Error code |
| --- | --- |
| 400 | `bad_request` |
| 403 | `forbidden` |
| 404 | `not_found` for a wrong route, missing match or invalid roster selection |
| 413 | `too_large` |
| 429 | `daily` (this visitor), `today` (the whole site), `spent` (the budget), `busy` or `duplicate`. Read `Retry-After` in seconds. |
| 502 | `upstream` |
| 503 | `unavailable` |

## Before any approved activation

1. Confirm release and spending approval. In a dedicated Anthropic workspace, independently verify an enforced **$50 limit** and standard Sonnet rates at or below **$2 per million input tokens** and **$10 per million output tokens**. Leave the Worker disabled if the provider cannot enforce the limit.
2. Configure `ANTHROPIC_API_KEY` and `CLIENT_SALT` as Cloudflare Worker secrets in the operator console. Generate the salt from 32 random bytes encoded as 64 lowercase hexadecimal characters. Never put secrets in Git, the Pages build, a browser field, chat, command arguments or logs.
3. The client accepts a single `https://<worker>.<account>.workers.dev` origin. Only enable `workers_dev` in an approved release configuration. Ensure Cloudflare sets `CF-Connecting-IP` at ingress. Restrict the edge request rate to protect the public metadata API and the Worker's compute allowance. The origin check controls browsers only. A script can forge an origin. Confirm the hosting plan's CPU and storage limits with representative matches.
4. Set `ALLOWED_ORIGIN` to the exact Pages HTTPS origin, without a path or trailing slash. Other sites on the same origin share this permission. The static build accepts the approved Worker origin in `COACH_ORIGIN` and adds it to the page's `connect-src` policy. Leave it unset for statistics only. Do not ship the Worker source or secrets in static files.
5. Only after all checks and approvals, set `BUDGET_ENDS` to the UTC day on which reviews stop until the owner decides again, `PROVIDER_LIMIT_VERIFIED` to the string `50` and `SITE_AI_ENABLED` to the string `true`. The middle value records the operator's confirmation. To try the stop, set `BUDGET_USD` to a few cents, such as `0.15`. Values above 50 are refused. Disable immediately by turning `SITE_AI_ENABLED` off. Revoke the provider key if compromised.

## Local checks

From the repository root, Node 22 or newer can run both suites with mocked networking and storage.

```sh
node --test tests/unit/coach-worker.test.mjs tests/unit/coach-budget.test.mjs
```

With Wrangler installed, check the bundle locally without uploading it. Keep the output outside the Pages site.

```sh
wrangler deploy --dry-run --config worker/wrangler.toml --outdir /tmp/deadlock-coach-dry-run
```

The compatibility flag `fetch_redirect_error` is required by both outbound requests. A hosted smoke test, verification of the real provider cap and any paid review require separate approval.
