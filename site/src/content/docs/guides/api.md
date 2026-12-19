---
title: API reference
description: The HTTP endpoints, the task lifecycle, and the errors.
---

All endpoints are under `/v1` and speak JSON. With `CAPTAIN_API_TOKEN` set, every request needs `Authorization: Bearer <token>`.

| Method | Path | What it does |
|---|---|---|
| `POST` | `/v1/tasks` | Queue a task |
| `GET` | `/v1/tasks/:id` | Status and result |
| `DELETE` | `/v1/tasks/:id` | Cancel a queued task |
| `GET` | `/v1/runs/:id` | The run record of a finished task |
| `POST` | `/v1/verify` | Replay a token into the target's own check |
| `GET` | `/v1/stats` | Success rate, timings and cost over all runs |
| `GET` | `/v1/health` | Liveness, services and model configuration |

## Create a task

```http
POST /v1/tasks?wait=60
Content-Type: application/json
Idempotency-Key: 7f3c…

{"type": "recaptcha-v2", "siteKey": "6Lf…", "domain": "example.com"}
```

The body is flat: `type` picks the service, and every other field is that service's input. Unknown fields are rejected. See [reCAPTCHA v2](/captchas/recaptcha-v2/) and [GeeTest v4 slide](/captchas/geetest-v4-slider/) for the inputs.

- `?wait=<seconds>` (up to 120) holds the request until the task finishes. If it is still running, you get `202` and can poll.
- `Idempotency-Key` makes retries safe: the same key with the same body returns the same task, and the same key with another body is a `409`.

The response is `202` with a `Location` header while the task runs, or `200` once it finished.

## The task

```json
{ "id": "…", "status": "pending", "phase": "solving", "round": 1, "maxRounds": 8, "pollAfterMs": 2000 }
```

| Field | When | Meaning |
|---|---|---|
| `status` | always | `pending`, `success`, `fail` or `error` |
| `phase` | pending | `queued`, `solving` or `verifying` |
| `pollAfterMs` | pending | when to poll again (also sent as `Retry-After`) |
| `round`, `maxRounds` | pending, once solving | progress through the challenge |
| `token` | finished | the solution: a response token, or `dx=…,dy=…` for slide analysis |
| `reason` | `fail` or `error` | why, see below |
| `estimatedCost` | finished | model cost in USD |
| `latency` | finished | solve time in ms, queue time excluded |

`fail` means the solve ran and did not get a token. `error` means something around it broke. Finished tasks are kept for 10 minutes (`CAPTAIN_TASK_RETENTION_MS`).

| Reason | Status | Meaning |
|---|---|---|
| `rounds_exhausted` | fail | every round used, no token |
| `grid_stalled` | fail | a dynamic grid stopped changing |
| `verify_rejected` | fail | the target's check refused the token |
| `blocked` | fail | the captcha refused to serve a challenge (IP or session) |
| `slide_no_target` | fail | no hole found for the piece |
| `expired`, `no_grid` | fail | the challenge expired or never showed a grid |
| `model_unavailable` | error | the model API failed after retries |
| `widget_unavailable` | error | the captcha widget did not load |
| `proxy_unreachable` | error | the task's proxy did not answer |
| `queue_timeout` | error | waited too long for a browser |
| `verify_unavailable`, `verify_failed` | error | the target's check could not be read |
| `cancelled`, `teardown_failed`, `internal` | error | cancelled, cleanup failed, or a bug |

## Verify a token

Replays a token into the target's own check, either a page that hosts it (`url`) or an endpoint that accepts `{"recaptchaToken": …}` (`endpoint`). `corrupt: true` sends a same-length dummy instead, as a negative control.

```json
POST /v1/verify
{ "token": "03AF…", "url": "https://example.com/login" }
```

```json
{ "ok": true, "available": true, "reason": null, "detail": { … } }
```

`ok` is true only when the target accepted the token. `available: false` means no verdict could be read, which is not a rejection.

## Errors

Errors have one shape and an HTTP status that matches the code:

```json
{ "code": "invalid_request", "message": "siteKey is not a valid site key", "retryable": false }
```

| Code | HTTP |
|---|---|
| `invalid_request` | 400 |
| `unauthorized` | 401 |
| `not_found` | 404 |
| `conflict`, `cancelled` | 409 |
| `gone` | 410 |
| `internal` | 500 |
| `model_unavailable`, `widget_unavailable`, `proxy_unreachable`, `verify_failed` | 502 |
| `queue_timeout` | 503 |

Error messages name the field that was wrong and never echo its value.
