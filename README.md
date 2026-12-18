# morioh

PoC: can a cheap, non-generative **decision model** (Liquid AI's d1: one
forward pass, typed answers, no token generation) solve captchas in a real
browser? It runs on the hosted d1 models or on the open-weights `d1-2B`.

Measured in Docker, 10 solves at a time through residential proxies (details,
costs and the whole path in `docs/results.md`):

| Captcha | Verified by the target's server | Median per solve | Model cost per solve |
|---|---|---|---|
| reCAPTCHA v2 (capmonster.cloud demo) | 48/50 | 15.9 s | about $5e-5 |
| GeeTest v4 slide (gt4.geetest.com demo) | 48/50 | 12.3 s | about $3e-5 |

Three services:

- **reCAPTCHA v2 image challenges** (`recaptcha-v2`) — 3x3 static and dynamic
  grids, 4x4 "squares" sequences. End to end: local widget render, per-tile
  decisions, humanised clicks, token, optional replay into the target's own
  check.
- **GeeTest v4 slide, live** (`geetest-v4-slider`) — the widget under the target
  hostname, the background and piece images from its own `/load`, model boxes
  for the holes plus a scan of the piece's outline along its row, a humanised
  drag, and the widget's validate data as the token. Optional
  `verifyEndpoint` (GeeTest-demo style GET).
- **GeeTest v4 slide, analysis only** (`geetest-v4-slider-analysis`) — one puzzle image in,
  slide vector out, no browser.

A `geetest-v4-slider` task:

    POST /v1/tasks
    {"type": "geetest-v4-slider", "captchaId": "54088bb07d2df3c46b79f80300b0abbe",
     "domain": "gt4.geetest.com", "verifyEndpoint": "https://gt4.geetest.com/demo/login",
     "proxy": "http://user:pass@host:port"}

`riskType` (default `slide`), `maxAttempts` (default 3), `userAgent` and
`pace` are optional.

The hosted models bill input tokens only (`cost = inputTokens x price`), so a
solve costs a few hundred-thousandths of a dollar; residential proxy bandwidth
costs more than the model.

## Layout

Three layers, imports only point downward:

    src/core/       framework and shared helpers; imports core only
      contract.ts     the Service shape every captcha implements
      errors.ts       AppError and the error-code vocabulary
      usage.ts        one Usage shape, cost identity
      records.ts      run records, JSONL, redaction
      config.ts       env-driven configuration
      tasks.ts        task store: queue, polling view, retention, idempotency
      http.ts         the Hono app over the store
      stats.ts        numbers over the JSONL run records
      browser.ts      launch, context, page, bounded teardown
      humanize.ts     human-like pointer movement and off-centre clicks
      proxy.ts        local page under the target hostname, CONNECT for the rest
      model/liquid.ts decision-model client (hosted API or model/server.py)

    src/services/   <vendor>/<version>[/<type>]/ per captcha, each with an
                    index.ts; imports core and itself only
      recaptcha/v2/       dom, tiles, solve, page, verify, annotate, service
      geetest/v4/slider/  live slide solve (service, page, solve) and the
                          offline analysis service (slide-service, analyze,
                          texture, annotate)
      index.ts        the registry; a service id is also the API `type`

    src/apps/       entrypoints; may import anything
      api.ts          the HTTP server
      cli/solve.ts    one end-to-end reCAPTCHA solve
      cli/verify.ts   replay a token into a target's own check
      cli/slide.ts    slide analysis (offline with --boxes)
      cli/methods.ts  offline method harness for saved grids

`node scripts/check-layers.mjs` enforces the layer rules, the banned file names
and the absence of import cycles.

## Run

1. Typecheck, lint the layers, build, test:

       npm install
       npm run check && npm test

2. The HTTP API (a hosted model needs `LIQUID_API_KEY` in the environment):

       npm run api            # http://127.0.0.1:8787

       curl -s localhost:8787/v1/health
       curl -s -X POST localhost:8787/v1/tasks -H 'content-type: application/json' \
         -d '{"type":"recaptcha-v2","siteKey":"6Lf...","domain":"capmonster.cloud"}'
       curl -s localhost:8787/v1/tasks/<id>

   The API's design spec is `docs/superpowers/specs/2026-12-07-morioh-api.md`
   (historical; the code is authoritative).

3. One reCAPTCHA solve from the command line:

       node dist/apps/cli/solve.js --host capmonster.cloud --sitekey <key> \
         --out out/solve/run.jsonl --screenshots out/solve/shots \
         --token-out out/solve/token.txt

4. Replay the token into the target's own check:

       node dist/apps/cli/verify.js --token-file out/solve/token.txt \
         --page https://capmonster.cloud/en/demo/recaptcha-v2

5. Slide analysis, offline against saved boxes:

       node dist/apps/cli/slide.js --image out/corpus/geetest-01/slide-01-crop.png \
         --boxes out/corpus/geetest-01/boxes-solve-1.json --dpr 2

The container (headful Patchright Chromium under a headless Sway compositor
with wayvnc and a noVNC bridge, software rendering) runs the HTTP API:

    docker compose build
    LIQUID_API_KEY=... MORIOH_API_TOKEN=... docker compose up -d

The API is on `127.0.0.1:8787` and needs `Authorization: Bearer $MORIOH_API_TOKEN`;
the solves can be watched at http://127.0.0.1:6080/vnc.html. See
`docker-compose.yml` and `docs/superpowers/specs/2026-12-07-morioh-container.md`.

## Adding a service

Create `src/services/<vendor>/<version>[/<type>]/`, implement `Service` from `src/core/contract.ts`,
export it from that folder's `index.ts`, and add one line to
`src/services/index.ts`. The standard, the record shape and the migration that
produced this layout are in
`docs/superpowers/specs/2026-12-07-morioh-modules.md` (historical, like every
spec in that folder).

## Decision model: hosted or open weights

One client, one protocol (`POST /decisions/v1/systemone`). Two settings pick
the model:

| | `MORIOH_LIQUID_BASE_URL` | `MORIOH_LIQUID_MODEL` | key |
|---|---|---|---|
| Liquid API (default) | `https://api.liquid.ai` | `d1.2`, `d1.3`, `d1.3-ultra` | `LIQUID_API_KEY` |
| Open weights, local | `http://127.0.0.1:8765` (from Docker: `http://host.docker.internal:8765`) | `d1-2B` | none |

The open model is served by `model/server.py`, which speaks the hosted
protocol:

    uv venv -p 3.12 model/.venv && VIRTUAL_ENV=model/.venv uv pip install -r model/requirements.txt
    cd model && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765

`D1_MODEL` picks the Hugging Face checkpoint (default `LiquidAI/d1-2B`, 3.6 GB,
about 1.3 s per GeeTest image on an M3 Pro). It runs one call at a time, so a
local model serialises concurrent solves; raise `MORIOH_LIQUID_TIMEOUT_MS` for
many at once.

The code's default model is `d1.2`; `docker-compose.yml` defaults to
`d1.3-ultra`, which every benchmark since 2026-12-10 used.

## reCAPTCHA notes

- The server verdict is read from `userverify` (`uvresp[2]`), and challenge
  type and object ids from the widget's own `pmeta`, not from page text.
- Reloads: a 4x4 `multicaptcha` (`MORIOH_RELOAD_MULTICAPTCHA`), a grid with a
  tile still in the band (`MORIOH_RELOAD_UNCERTAIN`), and "also check the new
  images". Each reload costs a round.
- `MORIOH_RECORD_DIR=<dir>` writes a Playwright trace and a video per browser
  session, the verify replay's included. Traces hold every response, the token
  included; keep them local.
- The API keeps no screenshots unless `MORIOH_SCREENSHOTS_DIR` is set.
- `--screenshots <dir>` (or `MORIOH_SCREENSHOTS_DIR` for the API) writes each run
  into `<dir>/<timestamp>-<id>/`: crops, overlays, and every raw grid and
  replacement image under `raw/` with a `manifest.jsonl`.

## Known gaps

- No ground-truth labels, by decision: the detections were reviewed by eye
  during the runs, so no accuracy number is stated and the threshold (0.5 with
  the 0.35-0.65 band) is untuned.
- The first submit of an attempt was accepted 0/16 times, with answers that
  looked correct; this is attributed to Google's session judgement, not the
  model, and is out of scope.
- 4x4 sequences: 1 accepted of 2 completed (with the multicaptcha reload off).
- One IP is blocked after about 17 attempts at 60-75 s gaps, and after about
  9 at 10-15 s gaps.
- GeeTest: the solver downloads the background and piece again through the
  proxy, and that download failed in 2 of 50 runs; the widget's own responses
  should be used instead.
- One target per captcha (the public demos). Production sites may judge
  sessions more strictly.

## Responsible use

This is research into what a small decision model can do, run against the
captcha vendors' and solver services' own public demo pages. Captchas protect
real sites; using this against a site without its owner's permission can break
its terms of service and the law. Keep runs to systems you own or are allowed
to test.

## License

Apache-2.0 (`LICENSE`). The open-weights model `LiquidAI/d1-2B` is not part of
this repository and has its own license (LFM Open License v1.0).
