# captain — HTTP API

Date: 2026-12-07
Author: George (udp.re), with Claude
Companion to: `2026-12-06-captain-design.md` (this is its Phase 5, and it replaces
that spec's API contract section)
Companion to: `2026-12-06-captain-slide.md` (the slide service)

## Intent

One local HTTP surface over captain's two services, so a client application can
request a solve, poll it, and collect the token when it is done.

The result is deliberately small — status, token, estimated cost, latency — and
everything needed for analysis lives behind the run id. A client that only
wants a token never has to parse a decision log.

## What changed from the design spec's contract

| Area | Design spec (Phase 5) | This spec | Why |
|---|---|---|---|
| Shape | `POST /v1/solve`, synchronous | `POST /v1/tasks` + `GET /v1/tasks/:id`, async with polling | a solve measures 31.6-78 s wall clock; a synchronous request is the wrong shape for that |
| Status | outcome taxonomy in the body | `pending \| success \| fail \| error`, with `reason` on non-success | a client needs "not done yet" as a first-class state, and the taxonomy stays available without being the primary signal |
| Result | token, challenge, per-tile decisions, usage, latency | status, token, estimatedCost, latency | the hot path is "do I have a token"; detail moves to `GET /v1/runs/:id` |
| Offline endpoints | `POST /v1/tiles` | removed | offline method experiments stay in `src/methods.ts` and `src/slideCli.ts`; they are tooling, not a service surface |
| Body shape | nested `input` / `options` / `identity` / `verify` | one flat object per endpoint | fewer concepts for a client to learn; strict validation catches typos |
| Target identity | `url` + `siteKey` | `siteKey` + `domain` (`url` accepted as an alias) | captain renders the widget itself, so only the origin matters |
| Verification | separate step | optional `verifyUrl` / `verifyEndpoint` on the task | a token lives about two minutes; a separate round trip loses the window |

## Goals

- A client can create a solve, poll it, and collect the token with three calls
  and no browser knowledge.
- `pending` is a real state: a client can tell "still working" from "failed"
  without a timeout heuristic.
- The full run record — rounds, per-tile `p` and `pMethod`, band, requests,
  token counts, wire verification — stays retrievable by id, so thresholds and
  designs can still be re-analysed offline.
- Cost is reported per task, derived from the measured identity
  `cost = input_tokens x price`: $2e-8 for d1.2, about $4.2e-8 for d1.3-ultra.
- Secrets never leave the process: API key, token, proxy credentials and
  cookies are never logged, never recorded, never in an error message.

## Non-goals (v1)

- Offline decision endpoints (`/v1/tiles`, `/v1/slide`). Experiments stay in
  the CLIs.
- Audio challenges, invisible v2, v3, reCAPTCHA Enterprise.
- GeeTest rotate, click, drag and space variants.
- A live GeeTest solve. The slide service is analysis-only in v1 and the API
  says so rather than implying a solve.
- Multi-tenant use, public hosting, horizontal scaling, a client library.
- Durable task storage. The store is in-process and in-memory.

## Constraints

- **A solve is slow.** Measured through the product modules: 31.6 s, 55.6 s,
  58.4 s, 74.8 s wall clock. Polling is the contract; `?wait=` is a shortcut,
  not the primary path.
- **A token is single use and lives about 120 s.** It appears only in a
  terminal task response, never in a pending poll, never in a log line, never
  in the JSONL. Records keep its length and a 12-character sha256 prefix.
- **The endpoint is nondeterministic.** Responses report cost and latency, and
  the run record carries the request count and conditions; no response ever
  presents a single probability as a property of the method.
- **No ground-truth labels exist.** Nothing in this API may be read as an
  accuracy claim; `GET /v1/stats` reports counts and rates of what happened.
- **One browser.** `/v1/tasks` is serialised behind a queue with a single
  headful browser (N = 1, where browser-per-task costs about 200 MiB against
  about 450 MiB for a context pool).
- **Runtime.** Node 22 as shipped, Hono plus Web Standards so the code stays
  Bun-compatible. Hono is not installed yet.
- **Auth.** Bind `127.0.0.1` by default. `Authorization: Bearer
  <CAPTAIN_API_TOKEN>` is required whenever the host is not loopback.

## Architecture

The API is a thin layer over the service registry: `type` is resolved through
`src/services/index.ts`, and every service implements the same contract
(`docs/superpowers/specs/2026-12-07-captain-modules.md`). The API owns tasks,
polling, records and auth; a service owns one captcha.

`type` **is** the service id, so the two values today are `recaptcha-v2` and
`geetest-slide`. There are no aliases: one id per service, and it is also the
service's folder name.

```
client --POST /v1/tasks--> Hono API
                            |
                     task store (in memory, TTL)
                            |
                     solve queue (1 browser)
                            |
              Patchright Chromium  <--  widgetProxy
                |                       |  target host  -> local widget page (https)
                |                       |  everything else -> CONNECT (via proxy if given)
                v
        reCAPTCHA widget (bframe)
                |
        challenge image -> tiles.ts -> Liquid (CAPTAIN_LIQUID_MODEL) -> clicks -> verify
                |
        tokenReplay (only when verifyUrl / verifyEndpoint was given)
                |
        terminal task result  +  JSONL run record
```

## Contract

### Endpoints

```
POST   /v1/tasks[?wait=<sec>]   create a task; optionally long-poll for the result
GET    /v1/tasks/:id            poll: pending, or the terminal result
DELETE /v1/tasks/:id            cancel, only while queued
GET    /v1/runs/:id             full run record
POST   /v1/verify               replay a token into a target's own check
GET    /v1/stats                pass rate per demo and grid, rounds per pass, latency p50/p95, cost per 1,000
GET    /v1/health               liveness, model reachability, queue depth
```

### Create a task

reCAPTCHA v2 image:

```json
{
  "type": "recaptcha-v2",
  "siteKey": "6LfAuT8r...",
  "domain": "capmonster.cloud"
}
```

with the optional fields:

```json
{
  "type": "recaptcha-v2",
  "siteKey": "6LfAuT8r...",
  "domain": "capmonster.cloud",
  "method": "positional",
  "maxRounds": 10,
  "verifyUrl": "https://capmonster.cloud/en/demo/recaptcha-v2",
  "proxy": "http://user:pass@host:port",
  "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ..."
}
```

| Field | Required | Default | Meaning |
|---|---|---|---|
| `type` | yes | — | `"recaptcha-v2"` |
| `siteKey` | yes | — | the widget's site key |
| `domain` | yes | — | hostname the local widget page is served under; any valid hostname. `url` is accepted instead, and `domain` is derived from it; given both, they must agree |
| `method` | no | `positional` (3x3), `boxes` (4x4) | `positional`, `perTile`, `ensemble`, `boxes` |
| `maxRounds` | no | `config.maxRounds` (8) | round budget |
| `verifyUrl` | no | — | page hosting the target's own check; runs the replay after the token |
| `verifyEndpoint` | no | — | direct verification endpoint; wins over `verifyUrl` |
| `proxy` | no | — | upstream proxy for everything that is not the target host |
| `userAgent` | no | browser default | context user agent |

GeeTest v4 slide (analysis-only in v1):

```json
{
  "type": "geetest-slide",
  "image": "data:image/png;base64,iVBORw0KGgo...",
  "dpr": 2
}
```

| Field | Required | Default | Meaning |
|---|---|---|---|
| `type` | yes | — | `"geetest-slide"` |
| `image` | yes | — | puzzle image as a data URL |
| `dpr` | no | `1` | device pixel ratio, for the CSS-pixel conversion |
| `tolerance` | no | `0.15` | horizontal-alignment tolerance of the height filter |
| `metric` | no | `bboxIou` | `bboxIou` or `alignedIou`; both separations are always in the run record |

Response: `202 Accepted`, `Location: /v1/tasks/<id>`, `Retry-After: 2`

```json
{ "id": "tsk_01J...", "status": "pending", "phase": "queued", "pollAfterMs": 2000 }
```

### Poll

`GET /v1/tasks/:id` while in flight — `200`, with `Retry-After`:

```json
{ "id": "tsk_01J...", "status": "pending", "phase": "solving", "pollAfterMs": 2000,
  "round": 3, "maxRounds": 10 }
```

`phase` is `queued`, `solving` or `verifying` (`verifying` only when a
verification was requested).

Terminal — `200`, no `Retry-After`:

```json
{ "id": "tsk_01J...", "status": "success",
  "token": "03AFcWeA...", "estimatedCost": 0.000145, "latency": 78000 }
```

Non-success adds `reason`:

```json
{ "id": "tsk_01J...", "status": "fail", "token": null,
  "estimatedCost": 0.000226, "latency": 55600, "reason": "rounds_exhausted" }
```

`latency` is the run wall clock in milliseconds, from the start of the run
(queue time excluded, verification included); 0 for a task that never started. `estimatedCost` is USD,
derived from the measured token counts.

### Status

| status | meaning |
|---|---|
| `pending` | queued, solving or verifying; not finished |
| `success` | the solution artifact was produced, and verified when a verification was requested |
| `fail` | the challenge was attempted and not solved |
| `error` | infrastructure failure; nothing about the challenge is implied |

`reason` values:

- on `fail`: `rounds_exhausted`, `blocked`, `no_grid`, `expired`,
  `verify_rejected`, `slide_no_target`, `grid_stalled`
- on `error`: `model_unavailable`, `widget_unavailable`, `proxy_unreachable`,
  `queue_timeout`, `teardown_failed`, `verify_unavailable`, `verify_failed`,
  `cancelled`, `internal`

`blocked` stays distinct from the other failures because a measurement run
stops on the first one.

### Token

`token` is the service's solution artifact, always a string or null:

- `recaptcha-v2` — the response token. Single use, about 120 s, body only.
- `slide` — the drag to perform, as `"dx=110.2,dy=0.0"` in CSS pixels.

### Verification

`POST /v1/verify` replays a token into a target's own check. It exists for
manual checks and negative controls; a task that carries `verifyUrl` or
`verifyEndpoint` runs the same module in-process.

```json
{ "token": "03AFcWeA...", "url": "https://capmonster.cloud/en/demo/recaptcha-v2" }
{ "token": "03AFcWeA...", "endpoint": "https://capmonster.cloud/api/verify-recaptcha", "corrupt": true }
```

`ok` is true only for HTTP 200 with a body saying success, and a replay is
never retried, because a token is single use.

A verification that produced **no verdict** is never a rejection: the target
does not verify server-side (the solvecaptcha demo), the check button is not
there, or the check could not be reached. Those runs report
`verify_unavailable` and keep the solve's own status, so a transport fault can
never be counted as a wrong answer in a measurement run.

### Run record

`GET /v1/runs/:id` returns the full record in the shape the JSONL already
writes: per round the target, grid, tile count, per-tile `p`, `pMethod`,
`click` and `source`, the band, requests, usage, clicks with their read-back
selection, the before/after verify state, the dynamic passes, the wire
verification, and the teardown result. No token, no key, no proxy credential.

### Retention and limits

- Terminal results are kept for a configurable window (default 10 minutes),
  then `GET /v1/tasks/:id` answers `410 Gone`. A client that polls too late
  gets a clear error instead of a stale, expired token.
- The store is in-process. After a restart every id answers `404`.
- `DELETE /v1/tasks/:id` cancels a queued task (`204`). A running solve is not
  interrupted; it finishes and is discarded.
- `Idempotency-Key` on create is optional: a repeat with the same key and the
  same body returns the existing task instead of queueing a second solve; the
  same key with a different body is `409 conflict`.
- `POST /v1/verify` launches a browser, so it queues behind the same
  one-browser pool as the tasks.
- `SIGINT` and `SIGTERM` stop the server and wait up to 10 s for running tasks,
  so their records are written.
- `POST /v1/tasks?wait=<sec>` holds the request and returns the terminal
  result, or `202` with the pending body if the wait elapses. Same body shape
  either way.

### Errors

```json
{ "code": "invalid_request", "message": "unknown field: maxRound", "retryable": false }
```

Codes: `invalid_request` (400), `unauthorized` (401), `not_found` (404),
`conflict` (409), `gone` (410), `queue_timeout`, `model_unavailable`, `widget_unavailable`,
`proxy_unreachable`, `verify_failed`, `cancelled`, `internal`.

### Conventions

- Strict schemas: an unknown field is `400`, not a silent default.
- camelCase in and out.
- No null padding: an omitted field is absent; `token: null` only when there is
  no token.
- Images are data URLs.
- Defaults live server-side and are recorded in the run record, so a run is
  reproducible from its record plus the environment it was launched with.

## Phases, each with a gate

**A1 — Task store, queue, records.**
In-memory store with TTL, single-browser queue, `GET /v1/health`, run records
written in the existing JSONL shape.
- *Gate:* create, poll through `pending`, reach a terminal state against a
  stubbed solver; retention expiry answers `410`.

**A2 — reCAPTCHA task, end to end.**
`POST /v1/tasks` with `type: "recaptcha-v2"` over `widgetProxy` -> `widget` ->
`solve`.
- *Gate:* a `curl`-driven task returns `success` with a token, and that token
  verifies against the capmonster demo. First verified token through the API.

**A3 — Verification, reasons, lifecycle.**
In-task verification, the full `reason` taxonomy, cancel, idempotency,
`?wait=`, `410` retention.
- *Gate:* a corrupted token yields `fail` with `verify_rejected`; a cancelled
  queued task answers `cancelled`; a duplicate `Idempotency-Key` does not queue
  a second solve.

**A4 — Slide task and stats.**
`type: "geetest-slide"` as an analysis task; `GET /v1/stats`.
- *Gate:* the three corpus samples return the targets the ledger records
  (`#3`, `#3`, `#2`), and `/v1/stats` reproduces the ledger's counts and cost
  figures from the JSONL.

**A5 — Container arm and auth.**
The same flow inside Docker, bearer auth enforced off loopback.
- *Gate:* the A2 curl flow completes inside the container, and an unauthenticated
  request to a non-loopback bind is rejected with `401`.

## Implementation status — 2026-12-07 (contract revised 2026-12-09)

Built, in `src/core/{tasks,http,stats}.ts` and `src/apps/api.ts`, on top of the
service registry (`2026-12-07-captain-modules.md`):

- **A1 done.** Task store with two pools (one browser, `analyzeConcurrency`
  browserless), retention with a `410` tombstone, idempotency keys, queue
  timeout, progress phases and rounds, one record per task.
- **A2 met (2026-12-07).** One task through `POST /v1/tasks` returned
  `success` with a 2532-character token that capmonster's own endpoint accepted
  (`POST /api/verify-recaptcha`, HTTP 200 `{"success":true}`): 3 rounds, 7
  requests, 3804 input tokens, $7.608e-05, 59.7 s. Conditions and the
  round-by-round detail are in the ledger. One attempt is not a pass rate.
- **A3 done.** In-task verification, the full reason taxonomy, cancel,
  idempotency, `?wait=`, `410`.
- **A4 done.** `type: "geetest-slide"` as an analysis task; `GET /v1/stats`.
- **A5 met (2026-12-07).** One headful solve inside the container produced a
  2553-character token that capmonster's own endpoint accepted: 4 rounds, 8
  requests, 5428 input tokens, $1.0856e-04, 52.9 s, plus an 8.8 s replay.
  Conditions and the round-by-round detail are in the ledger. The gate was met
  with the CLI, not with the API: the HTTP API has still never run inside
  Docker.

Verified by the author: 35 tests over core (`npm test`), and a live server
driven against the real registry — create (202 + `Location` + `Retry-After`),
poll to terminal, `/v1/runs/:id`, `?wait=20` long poll, idempotent repeat,
delete on a started task (400), unknown field and unknown type (400), malformed
JSON (400), `/v1/verify` (`verify_unavailable`, no token echoed),
`/v1/stats`, `/v1/health`, and a clean exit on SIGINT. Then one live task with
a key: success, a verified token, and no token in any body, header or record.

Deviations from this spec, all deliberate:

- `Retry-After` is sent only while a view is pending; a create that returns an
  already-terminal task (an idempotent repeat) omits it.
- `POST /v1/verify` writes no run record: the route is given no record path,
  and the verdict is the answer.
- `GET /v1/stats` reads the two record files the API writes. Records written
  before the module migration carry no `service` field and land in an
  `unknown` bucket rather than being dropped.
- No request body size limit and no CORS: a local API, stated rather than
  implied.
- The `410` path is covered by the store's tests, not by an HTTP-level test.

## Decisions log

1. **Async with polling, not synchronous solve.** A solve measures 31.6-78 s;
   `?wait=` is a convenience on top, not the contract.
2. **Four result fields.** `status`, `token`, `estimatedCost`, `latency`. Detail
   is one call away at `GET /v1/runs/:id`; the article's per-tile log is
   unaffected.
3. **`pending` is a status, not an HTTP code.** A client polls one endpoint and
   branches on one field.
4. **`reason` on non-success.** Without it a `fail` cannot be told apart from a
   `blocked`, and the measurement stop rule loses its trigger.
5. **No offline decision endpoints.** `methods.ts` and `slideCli.ts` stay
   experiment tooling. The API exposes solving, polling, verification and
   records.
6. **`domain` over `url`.** captain renders the widget locally, so only the origin
   matters; `url` stays as an alias for 2captcha-shaped clients.
7. **Flat request bodies with strict validation.** One object per endpoint, no
   nested envelopes, unknown fields rejected.
8. **Token TTL is documented, not a field.** A terminal result is collected
   within seconds by design; the body stays at four fields.
9. **Slide is analysis-only in v1.** No live GeeTest target exists, so the API
   must not imply a solve it cannot perform.
10. **One browser, in-process store.** N = 1 is the cheaper model at this
    concurrency, and durability is out of scope for a PoC. Both are stated
    limits, not silent ones.

## Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Client polls too slowly and the token expires | wasted solve | `pollAfterMs` and `Retry-After` are server-controlled; retention `410` instead of a stale token |
| Queue builds up behind one browser | latency grows without bound | queue depth in `/v1/health`, `queue_timeout`, per-task round budget |
| A client retries a create and double-spends | cost and a queue slot | `Idempotency-Key` |
| Token or proxy credential leaks into a log or record | secret exposure | redaction on every path; records keep length and sha256 prefix only |
| Slide results read as a solve | overclaiming | `type: "geetest-slide"` is documented and reported as analysis-only |
| Process restart loses tasks | `404` for a live id | documented limit; a durable store is a later question |

## Open questions

1. Does the slide service ever get a live target, and if so does it become a
   `type: "geetest-slide"` solve with its own driver? (slide spec, S4)
2. Is a durable task store worth it before Phase 6, or is in-memory enough for
   a measurement run that is driven by one operator?
3. Should `?wait=` be capped server-side (for example 120 s) so a client cannot
   hold a connection indefinitely?
4. Does the API need per-task proxy support before Phase 6, given that a
   reCAPTCHA token is portable across IPs?
5. Where does the container spec's Sway + wayvnc path land relative to A5?
