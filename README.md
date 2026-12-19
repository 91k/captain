# Captain

English · [简体中文](README.zh-CN.md)

Captain solves captchas in real browsers. You post a task to its HTTP API. A headful Chromium opens the challenge, asks a vision model what it sees, clicks or drags, and returns the token.

Each captcha type is a separate service behind the same API. The model is a setting.

## Services

| Service | Covers | Verified | Median |
|---|---|:-:|:-:|
| `recaptcha-v2` | 3x3 static, 3x3 dynamic, 4x4 image grids | 48/50 | 15.9 s |
| `geetest-v4-slider` | slide puzzle in the browser | 48/50 | 12.3 s |
| `geetest-v4-slider-analysis` | slide puzzle offline: image in, offset out | 40/40 | ~1 s |

These are 50 live solves per service in Docker, run 10 at a time with one residential proxy each, against the public demo pages. A solve counts only if the target's server accepted the token. Details are in [docs/results.md](docs/results.md).

## Models

Captain talks to models through [OpenRouter's Decisions API](https://openrouter.ai/docs/guides/features/decisions-v1). It asks two kinds of question: yes/no ("does this tile contain a bus?") and where ("where is the hole?"). Pick a backend with two variables:

| Backend | `CAPTAIN_MODEL_URL` | `CAPTAIN_MODEL` | Key |
|---|---|---|---|
| OpenRouter | `https://openrouter.ai` | `liquid/d1.3`, `typesafe/jev-1.14`, ... | `OPENROUTER_API_KEY` |
| Liquid API | `https://api.liquid.ai` | `d1.3-ultra`, `d1.3`, `d1.2` | `LIQUID_API_KEY` |
| Local | `http://127.0.0.1:8765` | `d1-2B` | none |

reCAPTCHA v2, 25 live solves per model on OpenRouter:

| Model | Verified | Cost / 1k |
|---|:-:|:-:|
| `liquid/d1.3` | 25/25 | $0.044 |
| `liquid/d1.3-ultra` | 25/25 | $0.11 |
| `typesafe/jev-1.14` | 24/25 | $0.33 |
| `cloudflare/clef-flash` | 24/25 | $0.15 |
| `respan/span-02` | 23/25 | $0.12 |
| `microsoft/microsoft-decision-1.1` | 22/25 | $0.21 |
| `perplexity/pplx-decider-v1.2` | 21/25 | $0.089 |
| `perplexity/pplx-decider-flash-v1.2` | 20/25 | $0.037 |
| `google/gemini-decision-2` | 20/25 | $1.19 |
| `baseten/joey-1` | 12/25 | $0.25 |

GeeTest has only been run on the `d1` family and Jev (40/40 each, offline). An offline run of 31 models on 100 reCAPTCHA grids and the full setups are in [docs/results.md](docs/results.md).

To run `d1-2B` locally, see [`model/server.py`](model/server.py). It serves the open weights behind the same API.

## Quick start

```sh
npm install
npm run check && npm test
OPENROUTER_API_KEY=... CAPTAIN_MODEL_URL=https://openrouter.ai CAPTAIN_MODEL=liquid/d1.3 npm run api
```

Queue a task and poll it:

```sh
curl -s -X POST http://127.0.0.1:8787/v1/tasks \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'

curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

With Docker, you can watch the browsers at http://127.0.0.1:6080/vnc.html:

```sh
docker compose build
OPENROUTER_API_KEY=... CAPTAIN_API_TOKEN=... docker compose up -d
```

Task parameters:

| Service | Required | Optional |
|---|---|---|
| `recaptcha-v2` | `siteKey`, `domain` | `maxRounds` |
| `geetest-v4-slider` | `captchaId`, `domain` | `maxAttempts`, `riskType` |
| both | | `proxy`, `userAgent`, `pace`, `verifyEndpoint` |

The API also has `GET /v1/runs/:id`, `POST /v1/verify`, `GET /v1/stats` and `GET /v1/health`. Add `?wait=<seconds>` to a `POST` to block until the task finishes. When `CAPTAIN_API_TOKEN` is set, every request needs `Authorization: Bearer <token>`.

## Adding a captcha

Create `src/services/<vendor>/<version>[/<type>]/`, implement `Service` from [`src/core/contract.ts`](src/core/contract.ts), and register it in [`src/services/index.ts`](src/services/index.ts). Services import from `core` and never from each other; `npm run check` enforces that.

Benchmarks with other models and other targets are welcome too.

## Limitations

- Only the public demo pages were benchmarked. Real sites may judge sessions more strictly.
- One IP gets blocked after roughly 9 to 17 attempts, so rotate proxies.

## Responsible use

Captain is a research project. Run it only against systems you own or have permission to test.

## License

[Apache-2.0](LICENSE). Model weights are not part of this repository and keep their own licenses.
