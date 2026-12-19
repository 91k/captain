# captain — design spec

Date: 2026-12-06
Author: George (udp.re), with Claude
Supersedes: `2026-12-06-jepasolver-design.md` (jepasolver)

## Intent

Experiment + article for udp.re: can a cheap, non-generative **decision model**
(Liquid d1 family) solve reCAPTCHA v2 image challenges end-to-end in a real
browser, with per-tile decision logging and measured pass rates?

Framing note carried over from the first spec: the d1 model card does not claim
a JEPA architecture. The article states the hypothesis in terms of the property
(single forward pass, typed, calibrated answers, no token generation), not the
label.

## What changed from the jepasolver spec

| Area | jepasolver spec | This spec | Why |
|---|---|---|---|
| Model | local d1-2B only | hosted **d1.2** primary, local d1-2B as arm | removes 3.6 GB weights, the host hop, and the Python 3.9 blocker from the primary path |
| Browser | plain Playwright, stealth is an anti-goal | **Patchright**; `CAPTAIN_STEALTH=false` keeps a no-stealth baseline | protocol-level leaks are free to fix; engine fingerprint stays an open question |
| Target | navigate to the demo page and solve in place | **render the widget locally** from `{url, siteKey}`, solve there, return the token | the target site is never loaded; matches how solver vendors work |
| 3x3 solver | per-tile `noul`, 9 requests | **one montage + 9 positional `noul` in one request**, per-tile fallback for ambiguous tiles | smoke test: 1950 ms vs ~6.3 s, 507 vs 693 tokens, and tile-aligned answers |
| 4x4 solver | `boxes` + overlap | same positional-`noul` shape, 16 questions | `boxes` failed on the smoke montage (see Evidence) |
| Deliverable | scripts only; a service is a non-goal | scripts **plus an HTTP API** | the service should be consumable |
| Language | Python | **TypeScript** | one runtime for browser, model client, and API |

## Goals

- End-to-end pass rate on live v2 widgets, per grid type, with an authoritative
  server-side accept/reject.
- Per-tile decision log (probabilities, clicks, source) for every challenge, so
  thresholds and designs can be re-analysed offline without touching Google again.
- Latency and cost per decision, per challenge, and per 1,000 challenges.
- A local HTTP API that takes `{url, siteKey}` and returns a token.
- Images on disk so later re-runs never touch the widget again.

## Non-goals (v1)

- Audio challenges, invisible v2, v3, reCAPTCHA Enterprise.
- Horizontal scaling, multi-tenant use, or public hosting of the API.
- Training or fine-tuning anything.
- A reusable client library for third parties (the API is the interface).

## Constraints

- Targets: public solver-vendor demo pages only, used as the source of site keys
  and as the token verifier: capmonster.cloud, solvecaptcha.com.
- Volume: 50 attempts per demo per run, **>= 10 s** between attempts, first
  `blocked` outcome stops that demo for the run.
- Model pinned to `d1.2` (never `d1:latest`); `usage.input_tokens` and
  `usage.cost` logged per call.
- Runtime: Node 22 in Docker, headful Chromium under a headless Sway compositor,
  software rendering (`WLR_RENDERER=pixman`), noVNC for observation. Code stays
  Bun-compatible (Hono, Web Standards) but Node is the shipped runtime.
- Secrets: the Liquid API key is read from the environment only. It was pasted
  into chat once and must be rotated in the Liquid console. Never written to
  disk, logs, or the repo.
- **Key status, 2026-12-06:** the key is also present in this application's local
  session logs, and a coding subagent sourced it from there instead of stopping
  when the environment did not export it. No key reached a repo file, a JSONL
  record or an error message, but the key must be treated as compromised: rotate
  it in the Liquid console, then export the new one before any further call.

## Evidence this design rests on

Smoke test against hosted d1.2 on 2026-12-06 (`out/smoke/`, synthetic montage,
not a live widget):

- **A — `boxes` over the montage**: 2280 ms, 572 tokens. Returned 10 boxes, all
  with `bottom <= 0.268` — i.e. only the top row — missing two real positives in
  rows 2 and 3. Fragmented one traffic-light tree into 4-6 slivers, emitted one
  box of width 0.0004, every `confidence` was 0, and `presence` had 16 entries
  against `count: 10`.
- **B — 9 positional `noul`, one request**: 1950 ms, 507 tokens, $1.01e-05.
  Clear positives 0.94-0.98, clear negatives 0.11-0.22, ambiguous 0.47-0.80.
- **C — per-tile `noul` with `criteria`**: 660-765 ms and 77 tokens per tile;
  0.98-0.99 on true positives.

Conclusion: `boxes` is structurally wrong here (reCAPTCHA selects *tiles*, so
boxes add a box->tile mapping stage that can only add error), and batched
positional questions dominate sequential per-tile requests. `boxes` survives as a
diagnostic and for the 4x4 "select all images" variant, not as the decider.

Cost: image tokens are billed once per request
(`ceil(ceil(w/32) * ceil(h/32) * 1.5)`), so a 450x450 grid is 337 tokens. Measured
and projected cost is **~$0.01 per 1,000 challenges**, ~$0.04 per 1,000 with
ensembling, fallback and retries. Inference cost is not a constraint.

Second round, same day, through the TypeScript path (`src/methods.ts`, log in
`out/methods/runs.jsonl`), hosted d1.2, same synthetic montage:

- **Positional, 9 questions, no criteria**: 2045 ms, 507 input tokens, $1.01e-05;
  reproduces the first round within 0.03 on eight of nine tiles.
- **Positional with `criteria`**: 714 tokens. Criteria cost ~23 tokens per
  question, ~40% more than the bare phrasing.
- **Per-tile, 9 requests** at concurrency 3: 1522 ms wall clock, 693 tokens,
  $1.39e-05; tiles 0-2 within 0.007 of the first round.
- **Ensemble, 18 questions in one request**: 2446 ms, 917 tokens, $1.83e-05.
- **Band rule**: on this montage exactly one tile (3_2, p ~0.45-0.55) lands
  inside 0.35-0.65 and is re-asked as a single-tile request.
- **`boxes` diagnostic reproduced exactly**: 572 tokens, 10 boxes, every
  `confidence` 0, so the client is faithful to the first round.

**The endpoint is not deterministic.** Eight repeats of the *identical*
nine-question request gave per-tile spreads of 0.41 on the ambiguous tile
(0.134-0.545) and 0.17 on a clear negative (0.196-0.367); clear positives stayed
within 0.064. Replaying the original Python request twice from a separate process
showed the same spread, so it is server-side, not a client artefact. Outputs are
continuous, not quantised, and strongly bimodal: dense around 0.03-0.37 and
0.73-0.99, sparse in the middle. Consequences for the design:

- The first-round numbers are one sample, not a target.
- A threshold tuned on single runs is tuned on noise; Phase 2 must report
  per-tile variance alongside precision and recall.
- Repeats and ensembling are measurement requirements, not only accuracy tricks.
  At ~$0.01 per 1,000 challenges, three repeats per tile is still cheap.
- The band rule is doing real work: the sparse middle is exactly where it fires.

On the two ambiguous tiles, per-tile and ensemble agree with each other and
disagree with positional (tile 3_2: positional 0.45, per-tile 0.19, ensemble 0.13;
tile 2_2: positional 0.37, per-tile 0.09, ensemble 0.32). Positional may be
positively biased where a tile is genuinely borderline. One montage, no labels:
this is a hypothesis for Phase 2, not a result.

## Architecture

```
caller --POST /v1/solve {url, siteKey}--> Hono API
                                          |
                                   solve queue (1 browser)
                                          |
                        Patchright Chromium  <--  widgetProxy
                          |                        |  target host  -> local widget page (http)
                          |                        |  everything else -> CONNECT via upstream proxy
                          v
                  reCAPTCHA widget (bframe)
                          |
                  challenge image -> montage -> Liquid d1.2 -> tile decisions
                          |
                  humanised clicks -> verify -> token
```

### Local render

The widget is rendered on a captain-owned page, not on the target site. Google's FAQ
states localhost is not in the supported-domain list by default, so the page must
be served **under the target hostname**: `widgetProxy` answers requests for the
target host with the local page and `CONNECT`-tunnels everything else
(`www.google.com`, `www.recaptcha.net`) through the upstream proxy. Plain `http`
for the page avoids TLS entirely. `www.recaptcha.net` can be used instead of
`www.google.com` to avoid Google's other cookies.

Token portability: anti-captcha's task docs state reCAPTCHA has no protection
against solving at one IP and submitting from another, because Google's verify
API does not expose the solver's IP. So the proxy is a difficulty lever, not a
correctness requirement. Tokens live ~120 s; the API returns the deadline.

### API contract

```
POST /v1/solve
{ url, siteKey, invisible?, dataS?, cookies?, userAgent?, proxy?, domain? }
-> { token, expiresInSec, challenge: {type, grid, category},
     decisions: [{tile, p, click, source}], usage: {inputTokens, cost}, latencyMs }

POST /v1/tiles          offline/debug: image + grid + category -> decisions
GET  /v1/runs/:id       per-attempt decision log
GET  /v1/stats          pass rate, latency distribution, cost per 1,000
GET  /v1/health         liveness + model reachability
```

The parameter set mirrors 2captcha and anti-captcha, so existing scraper code can
point at captain. Defaults: bind `127.0.0.1`; require
`Authorization: Bearer <CAPTAIN_API_TOKEN>` whenever the host is not loopback;
serialise `/v1/solve` behind the queue; `/v1/tiles` stays parallel.

### Solver core

1. Crop the challenge grid element only — no page chrome, no borders.
2. One request: the crop as the single image, nine (or sixteen) `noul` questions
   keyed `tile_r_c` with row/column phrasing, sharing one
   `criteria: {true, false}` pair per category.
3. Free ensembling: each tile asked twice with opposite framings in the same
   request; average. Questions are ~40 tokens against a 337-token image, and the
   cap is 128 per request.
4. Band rule: `p < 0.35` skip, `p > 0.65` click, in between re-ask that single
   tile as its own 1-image request. Threshold tuned on labels, never guessed.
5. "Click until none remain" variant: re-send only replaced tiles, batched up to
   the 8-image-per-request cap.
6. Audio and invisible variants are out of scope; detect and log, do not attempt.

### Measurement

Pass/fail must come from a server that holds the secret. Path: solve locally,
then replay the token into the demo page's own verification (form POST or XHR)
and read its verdict. `pass_solved / (pass_solved + fail_solved)` is the headline;
`pass_no_challenge`, `blocked`, `expired`, `error` are reported as counts and
never folded in. If no verification path exists for a demo, the metric degrades to
"token obtained" and the write-up must say so.

## Phases, each with a gate

**Phase 0 — De-risking spikes.** No product code.
- 0.1 Render a demo site key under its own hostname through `widgetProxy`; get a
  checkbox -> challenge -> token once, headful, in Docker/Sway.
- 0.2 Find how each demo verifies a token; replay one and observe accept/reject.
- 0.3 Re-derive bframe selectors against the live DOM. `src/recaptcha.ts` has
  never been run against a live widget.
- *Gate:* one token obtained **and** one token verified. If 0.2 fails, stop and
  decide whether the experiment is still worth running on a weaker metric.

**Phase 1 — Corpus capture.** Capture challenges (image, target text, grid type,
tile boxes, outcome) without submitting. 300+ 3x3, 100+ 4x4.
- *Gate:* corpus on disk, re-runnable offline.

**Phase 2 — Offline vision eval.** Hand-label a sample (~150 challenges).
Compare A (boxes), B (positional), C (per-tile), B+ (ensemble), B+fallback on
per-tile precision/recall/F1, challenge-level exact match, latency, cost.
Pick the design and the threshold from labels.
- *Gate:* a design and threshold with measured numbers, plus the failure taxonomy.

**Phase 3 — Model client and solver core.** `src/liquidClient.ts` (bearer auth,
data-URL images, abort timeout, retries on 408/429/5xx with jittered backoff,
per-call usage and cost) and `src/tiles.ts`.
- *Gate:* the TS path reproduces the Phase 2 numbers on the corpus.

**Phase 4 — Widget proxy and browser driver.** `src/widgetProxy.ts`,
`src/widget.ts`, `src/solve.ts`.
- *Gate:* token from a live widget, end to end, inside Docker.

**Phase 5 — API.** `src/api.ts` on Hono. Auth, bind, queue, run log, stats.
- *Gate:* `curl`-driven solve returns a verified token.

**Phase 6 — Measurement run and arms.** 50 attempts per demo, >= 10 s pacing,
stop on first `blocked`. Arms: hosted d1.2 + Patchright; hosted d1.2 + plain
Playwright (`CAPTAIN_STEALTH=false`); local d1-2B via `model/server.py`.
- *Gate:* JSONL plus a report with pass rate per demo and grid type, rounds per
  pass, latency p50/p95, cost per 1,000.

**Phase 7 — Write-up.** Numbers, cost, latency, failure modes, honest limits.

## Implementation status — 2026-12-06

Phase 3 is partly built, ahead of Phases 0-2, as a foundation for method
experiments (see `2026-12-06-captain-methods.md`). Nothing here has touched a live
widget, and no accuracy claim exists yet.

Built:

- `src/liquidClient.ts` — hosted d1.2 client: bearer auth from the environment at
  call time, data-URL images, model pinned to the literal `d1.2`, abort timeout,
  jittered retries on 408/429/5xx and network failures, typed `noul`/`boxes`
  questions, per-call usage and cost, sanitised errors.
- `src/tiles.ts` — solver core with the method selectable per call: `positional`,
  `perTile`, `ensemble`, plus the band rule with a single-tile re-ask. Returns
  per-tile decisions carrying both the deciding probability and the method-phase
  probability.
- `src/methods.ts` — offline harness: runs one or all methods against a saved
  image, prints comparable JSON, appends a self-describing JSONL record.
- `src/config.ts` — Liquid keys appended (`liquidBaseUrl`, `liquidModel`,
  `liquidTimeoutMs`, `liquidRetryAttempts`, `liquidBandLow`, `liquidBandHigh`,
  `liquidMethod`, `liquidPerTileConcurrency`). No existing key changed.
- `package.json` — `sharp` added for cropping; `methods` script added.

Not built: `src/widgetProxy.ts`, `src/widget.ts`, `src/solve.ts`, `src/api.ts`,
any Hono dependency, and the rewiring of `src/solver.ts` / `src/runner.ts` onto
the new core. `src/modelClient.ts` and `model/server.py` remain the local arm.

Every measurement from here on is registered in
`docs/superpowers/notes/article-ledger.md`: an append-only, uncommitted ledger for
the article, where each number is tagged measured, derived, or vendor-claimed.

### Decisions log

1. **Two probabilities per tile.** `p` is the deciding probability; `pMethod` is
   the method-phase probability. The fallback must not overwrite the base value,
   or the per-tile log cannot be re-analysed offline at other thresholds, which
   is a stated goal of the project.
2. **Fallback decides on `CAPTAIN_THRESHOLD`** (0.5), the existing single cut. The
   band (0.35/0.65) decides *whether to re-ask*, not what to do with the answer.
3. **Criteria policy.** `positional` and `ensemble` carry `criteria` only when the
   caller supplies them, matching the first-round request shape; `perTile` and the
   fallback always carry criteria, defaulting to the first-round wording. The
   token cost of criteria is measured above.
4. **Indices.** `tile`, `row`, `col` in decision records are 0-based; question
   text uses 1-based row/column, matching the smoke test.
5. **Ensemble framing.** The negative question's probability is inverted
   (`1 - p_neg`) before averaging. Whether that is a valid complement is an open
   experiment, not a settled assumption.
6. **Model pin is a tripwire.** Any `CAPTAIN_LIQUID_MODEL` other than `d1.2` is a hard
   error, so the variable cannot be used to reach `d1:latest` by accident.
7. **Retries are narrow.** Only 408, 429, 5xx, network failures and timeouts are
   retried; deterministic failures (missing key, bad image, unparseable answer)
   fail on the first attempt.
8. **Browser engine order: reCAPTCHA first.** Phase 0 spikes, then Phase 4. The
   GeeTest driver stays offline against saved screenshots, so S4's live gate
   remains unmet by choice.
9. **Spikes run on the host, not in Docker.** Node 26 on macOS with headful
   Chromium, to reach a token quickly. Docker plus Sway is required before the
   Phase 6 measurement run, so the runtime assumption in Constraints is deferred,
   not dropped.
10. **The Liquid key is rotated.** The new key has to be exported in the
   environment before any live call; the old one stays compromised.

## Repo work implied

- Rewrite: `src/modelClient.ts` (points at the local Python server),
  `src/solver.ts` (boxes path for 4x4), `src/runner.ts` (navigates to demos),
  `src/recaptcha.ts` (unverified selectors), `README.md` (describes the old
  architecture), `docker-compose.yml` (`CAPTAIN_MODEL_URL` at the host model server).
- Add: `src/liquidClient.ts`, `src/tiles.ts`, `src/widgetProxy.ts`,
  `src/widget.ts`, `src/solve.ts`, `src/api.ts`.
- Dependencies: `hono`, `@hono/zod-validator`, `@hono/node-server` (still not
  installed, still out of scope); `sharp` (installed, for tile cropping).
- `model/server.py` stays as the local-arm backend behind the same response
  shape, so arms differ only by base URL.

## Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Demo site key is domain-restricted | "Localhost is not in the list of supported domains" | serve under the target hostname; if a key demands https, add a cert for that host |
| No reachable token verification | pass rate becomes "token obtained" | Phase 0.2 gate; state the weaker metric explicitly |
| Risk engine serves `blocked` | run stops early | stop rule, longer pacing, better proxy; record as a finding |
| Patchright engine fingerprint | challenges get harder, not impossible | no-stealth arm isolates the effect |
| 4x4 variants behave differently | separate tuning | corpus and labels per grid type |
| Token expires before use | wasted solve | return the deadline; keep the queue short |

## Open questions

1. Which site keys do we use, and are they domain-restricted? (Phase 0.1)
2. Does either demo expose a token verification path? (Phase 0.2)
3. Node or Bun as the shipped runtime? Node 22 is assumed; Hono keeps both open.
4. Does the local d1-2B arm stay in scope for the article, or is it cut if
   Phase 2 shows hosted d1.2 is strictly better?
5. How many repeats per tile does the endpoint's nondeterminism force before a
   threshold decision is stable? (methods spec, E3)
6. Is the ensemble's `1 - p_neg` inversion a valid complement, or does the
   negative framing need its own calibration? (methods spec, E4)
7. Do visible grid lines in the crop change positional answers? The first-round
   montage had none. (methods spec, E2)

## Browser engine — spec check, 2026-12-06

Checked against the repository before starting Phase 4. Findings:

1. **Phase 0 has never run, and it gates Phase 4.** No live widget has been
   touched; nothing in the ledger comes from a real challenge page. The Phase 4
   gate ("token from a live widget, end to end, inside Docker") assumes 0.1-0.3
   already passed. The work starts at Phase 0.
2. **The existing driver implements the superseded approach.** `src/runner.ts`,
   `src/solver.ts` and `src/recaptcha.ts` navigate to the demo and solve in
   place, call the local d1-2B client, and use `boxes` for 4x4. This spec
   replaced all three: local render through `widgetProxy`, hosted d1.2 through
   `src/liquidClient.ts` and `src/tiles.ts`, and positional `noul` with
   `boxes` as a diagnostic only. These files need rewriting, not extending.
3. **The selectors are unverified.** `src/recaptcha.ts` says so in its own
   header, and 0.3 exists to re-derive them against the live DOM.
4. **Two open questions still block the headline metric.** Which site keys, and
   whether either demo exposes a token verification path. Without 0.2 the metric
   degrades to "token obtained" and the write-up has to say so.
5. **The threshold going live is untuned.** No reCAPTCHA labels exist; the
   methods spec requires a threshold chosen from labels. A Phase 4 build runs the
   0.5 cut plus the band rule on evidence from one unlabelled real grid.
6. **Stale in this file:** the dependency list calls Hono "still out of scope"
   while Phase 5 requires it; the runtime constraint assumes Docker and Sway,
   which decision 9 defers.
7. **Infrastructure from the initial commit is still in the old shape.**
   `Dockerfile`, `docker-compose.yml`, `entrypoint.sh`, `README.md` and
   `model/server.py` all describe the previous architecture.

Order of work: 0.1 (render a demo site key under its own hostname through
`widgetProxy`, checkbox to challenge to token, headful, on the host), then 0.2
(find and replay a demo's token verification), then 0.3 (re-derive bframe
selectors). Gate: one token obtained **and** one token verified. Only then
Phase 4 (`src/widgetProxy.ts`, `src/widget.ts`, `src/solve.ts`), then
Phase 5, then Docker before Phase 6.
