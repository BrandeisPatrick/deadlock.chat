# Site-funded match reviews

This Cloudflare Worker is a **disabled release candidate**. The static Pages build needs no secret. The checked-in Worker configuration has no route, no preview URL, no allowed origin and no spending authority. Running the unit tests makes no network or paid calls.

## Request and privacy

The browser sends an HTTPS `POST /review` with `credentials: 'omit'` and `Content-Type: application/json`. The JSON contains only a positive integer `matchId` and `slot`. A one-based slot selects a player. Use `null` for both teams. Extra fields, query strings, cookies, credentials and arbitrary prompts are refused. The preflight allows only this POST from the configured HTTPS origin.

The Worker fetches the public match by ID from the Deadlock API, checks the returned match and roster, and builds a fresh prompt with the shared match code and bundled game snapshots. It never asks Steam for profiles. Only the Worker calls Anthropic. The prompt omits the match number, Steam names, account IDs, avatars and raw coordinates. It includes the match date, heroes, items, scores, recorded event times and derived movement estimates where available. These public details may still identify a match. The community API sees the requested match number. Anthropic receives the prompt under the operator's provider policy.

The client receives `{text, model}` or a short `{error}` code. Render the review as untrusted text. Responses use `Cache-Control: no-store`. The code logs no requests, answers or provider errors. Worker observability is off in the supplied config. Check any separately configured infrastructure logs, tracing and retention before activation.

## Limits and failure handling

| Control | Limit |
| --- | --- |
| Browser body | 128 UTF-8 bytes |
| Public metadata | 4 MiB and 12 seconds |
| Claude input | 60,000 UTF-8 bytes for the entire serialized request |
| Model | `claude-haiku-4-5-20251001`, 1,024 output tokens, 40 seconds, no retries or fallback |
| Claude response | 32 KiB for the envelope, 16,000 UTF-8 bytes for the review |
| Site budget | 250 reservations per UTC calendar month, charged at 10 cents each against a $25 allowance |
| Per client address | Two per UTC day, 60 seconds between attempts |
| Duplicate protection | One attempt per client address, match and slot until the next UTC month or 24 hours after the attempt, whichever comes later |

Every Worker instance uses the same SQLite-backed Durable Object named `site-v1`. It commits a reservation before a Claude call. A provider failure, lost response or unfinished answer still consumes that reservation. An unavailable or ambiguous gate prevents a paid call.

The reservation also blocks concurrent and later attempts for the same review, including after a Worker restart. Each hero slot and the both-teams review count separately. A repeated request returns HTTP 429 with a `Retry-After` time. Only the browser saves a successful reply. If a reply was lost or local storage was cleared, the server cannot recover it.

The object keeps timestamps and keyed digests of the Cloudflare client address and review identifier. It drops expired records on the next successful reservation. Clients sharing an IP share limits. A different IP, a salt change or a new storage namespace can permit a second charge for the same review. Preserve the salt, binding, object name and stored data through releases. The time window limits duplicate spending without requiring a login or browser-generated identifier.

The 10-cent reservation is a conservative allowance. Anthropic bills for token usage, which differs from the byte count. The Worker cannot verify provider pricing or console settings. The provider limit is an independent safeguard. Recheck the rate and disable reviews if pricing or the model changes.

| HTTP status | Error code |
| --- | --- |
| 400 | `bad_request` |
| 403 | `forbidden` |
| 404 | `not_found` for a wrong route, missing match or invalid roster selection |
| 413 | `too_large` |
| 429 | `daily`, `monthly`, `busy` or `duplicate`. Read `Retry-After` in seconds. |
| 502 | `upstream` |
| 503 | `unavailable` |

## Before any approved activation

1. Confirm release and spending approval. In a dedicated Anthropic workspace, independently verify an enforced **$25 monthly limit** and standard Haiku rates at or below **$1 per million input tokens** and **$5 per million output tokens**. Leave the Worker disabled if the provider cannot enforce the limit.
2. Configure `ANTHROPIC_API_KEY` and `CLIENT_SALT` as Cloudflare Worker secrets in the operator console. Generate the salt from 32 random bytes encoded as 64 lowercase hexadecimal characters. Never put secrets in Git, the Pages build, a browser field, chat, command arguments or logs.
3. The client accepts a single `https://<worker>.<account>.workers.dev` origin. Only enable `workers_dev` in an approved release configuration. Ensure Cloudflare sets `CF-Connecting-IP` at ingress. Restrict the edge request rate to protect the public metadata API and the Worker's compute allowance. The origin check controls browsers only. A script can forge an origin. Confirm the hosting plan's CPU and storage limits with representative matches.
4. Set `ALLOWED_ORIGIN` to the exact Pages HTTPS origin, without a path or trailing slash. Other sites on the same origin share this permission. The static build accepts the approved Worker origin in `COACH_ORIGIN` and adds it to the page's `connect-src` policy. Leave it unset for statistics only. Do not ship the Worker source or secrets in static files.
5. Only after all checks and approvals, set `PROVIDER_LIMIT_VERIFIED` to the string `25` and `SITE_AI_ENABLED` to the string `true`. The first value records the operator's confirmation. Disable immediately by turning `SITE_AI_ENABLED` off. Revoke the provider key if compromised.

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
