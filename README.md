<p align="center">
  <img src="docs/banner.jpg" alt="morioh" width="100%">
</p>

<h3 align="center">A model-agnostic, multi-service captcha solving framework</h3>

<p align="center">
  Real browsers, one HTTP API, and a vision model that only has to answer yes/no and "where?".
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/docker-ready-2496ed?logo=docker&logoColor=white" alt="Docker">
  <img src="https://img.shields.io/badge/PRs-welcome-brightgreen" alt="PRs welcome">
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a>
</p>

<br>

You post a task. A pool of headful Chromium browsers opens the challenge, asks a vision model what it sees, clicks or drags like a person, and hands back the token. Each captcha type is a plug-in service behind the same API, and the model is a setting, not a dependency.

<br>

## 🎯 Supported captchas

| | Service | Covers | Verified | Median | Cost / solve |
|:-:|---|---|:-:|:-:|:-:|
| 🟦 | `recaptcha-v2` | Image grids: 3×3 static, 3×3 dynamic, 4×4 squares | **96%** (48/50) | 15.9 s | $0.00005 |
| 🟩 | `geetest-v4-slider` | Slide puzzle, solved live in the browser | **96%** (48/50) | 12.3 s | $0.00003 |
| 🟩 | `geetest-v4-slider-analysis` | Slide puzzle, offline: image in, offset out | **100%** (40/40) | ~1 s | $0.00003 |

> [!NOTE]
> **How this was measured.** 50 solves per service in Docker, 10 at a time, each on its own residential proxy, against the public demo pages (`capmonster.cloud`, `gt4.geetest.com`). A solve only counts if the target's own server accepted the token. No miss was a wrong answer from the model: Google rejected the session on reCAPTCHA, and an image download failed through the proxy on GeeTest. Full write-up in [`docs/results.md`](docs/results.md).

<br>

## 🧠 Models

morioh speaks [OpenRouter's Decisions API](https://openrouter.ai/docs/guides/features/decisions-v1), the open standard for decision models, so any model served through it can drive every service. It only ever asks two kinds of question:

| Question | Example | Answer | Needed by |
|---|---|---|---|
| `noul` (yes / no) | "Does this tile contain a bus?" | a probability from 0 to 1 | reCAPTCHA |
| `box` (where) | "Where is the hole in this image?" | a bounding box | optional: GeeTest solves without it |

Pick a backend with two environment variables:

| Backend | `MORIOH_MODEL_URL` | `MORIOH_MODEL` | Key |
|---|---|---|---|
| 🌐 OpenRouter | `https://openrouter.ai` | `liquid/d1.2`, `typesafe/jev-1.14`, ... | `OPENROUTER_API_KEY` |
| ☁️ Liquid API | `https://api.liquid.ai` | `d1.3-ultra`, `d1.3`, `d1.2` | `LIQUID_API_KEY` |
| 💻 Local | `http://127.0.0.1:8765` | `d1-2B` | none |

Liquid's own API keeps its native format; the benchmarks below ran there. Every other host, local included, gets the Decisions API. The `d1` models are on OpenRouter too (`liquid/d1.3-ultra`, ...).

> [!IMPORTANT]
> **10 decision models on OpenRouter have run 25 reCAPTCHAs each; GeeTest has only been run on the `d1` family and Jev.** Setups and cost per 1,000 are in [docs/results.md](docs/results.md). Results for other models are very welcome, see [Contributing](#-contributing).

| Model | Provider | Served by | reCAPTCHA v2 | GeeTest slide (40 saved) | Status |
|---|---|---|:-:|:-:|:-:|
| `d1.3-ultra` | Liquid AI | Liquid API | 48/50 | 40/40 | ✅ tested |
| `d1.3` | Liquid AI | Liquid API | not run | 40/40 | ✅ tested |
| `d1.2` | Liquid AI | Liquid API | verified, no batch | 40/40 | ✅ tested |
| `d1-2B` | Liquid AI | local, open weights | not run | 40/40 | ✅ tested |
| `liquid/d1.3` | Liquid AI | OpenRouter | 25/25 | not run | ✅ tested |
| `liquid/d1.3-ultra` | Liquid AI | OpenRouter | 25/25 | not run | ✅ tested |
| `typesafe/jev-1.14` | TypeSafe | OpenRouter | 24/25 | 40/40 | ✅ tested |
| `cloudflare/clef-flash` | Cloudflare | OpenRouter | 24/25 | not run | ✅ tested |
| `respan/span-02` | Respan | OpenRouter | 23/25 | not run | ✅ tested |
| `microsoft/microsoft-decision-1.1` | Microsoft | OpenRouter | 22/25 | not run | ✅ tested |
| `perplexity/pplx-decider-v1.2` | Perplexity | OpenRouter | 21/25 | not run | ✅ tested |
| `perplexity/pplx-decider-flash-v1.2` | Perplexity | OpenRouter | 20/25 | not run | ✅ tested |
| `google/gemini-decision-2` | Google | OpenRouter | 20/25 | not run | ✅ tested |
| `baseten/joey-1` | Baseten | OpenRouter | 12/25 | not run | ⚠️ weak |
| *your model here* | | OpenRouter or local | | | ⏳ wanted |

<details>
<summary><b>Running <code>d1-2B</code> locally</b></summary>

<br>

[`model/server.py`](model/server.py) serves the open weights behind the Decisions API (`POST /api/v1/decisions`):

```sh
uv venv -p 3.12 model/.venv
VIRTUAL_ENV=model/.venv uv pip install -r model/requirements.txt
cd model && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765
```

About 1.3 s per image on an M3 Pro, one request at a time. From inside Docker, use `http://host.docker.internal:8765`. The weights (3.6 GB) are downloaded from Hugging Face and use the LFM Open License v1.0.

</details>

<details>
<summary><b>Benchmarking another model</b></summary>

<br>

If it is on OpenRouter, set `MORIOH_MODEL_URL=https://openrouter.ai` and its id in `MORIOH_MODEL`. If not, wrap it in a small server that answers `POST /api/v1/decisions` the way `model/server.py` does. Then run a live batch per service and open a PR with a new row in the table above.

</details>

<br>

## ✨ Features

| | |
|---|---|
| 🧩 **Plug-in services** | Each captcha is one folder with its own input schema. Add a vendor without touching the others. |
| ⚡ **Concurrent by design** | An async task queue feeds a pool of browsers sized by `MORIOH_BROWSER_CONCURRENCY`. |
| 🌍 **Proxy per task** | Every task can bring its own proxy, so each solve gets its own IP and session. |
| 🖱️ **Human-like input** | Curved pointer paths, off-centre clicks, paced drags. |
| ✅ **Server-side check** | Optionally replays the token into the target's own endpoint and reports the verdict. |
| 📊 **Records and stats** | One JSONL record per solve (no tokens, no IPs), summarised by `/v1/stats`. |
| 🐳 **Docker** | Headful Chromium under Sway, with noVNC so you can watch it work. |

<br>

## 🚀 Quick start

```sh
npm install
npm run check && npm test
OPENROUTER_API_KEY=... MORIOH_MODEL_URL=https://openrouter.ai MORIOH_MODEL=liquid/d1.2 npm run api
```

Queue a task and poll it:

```sh
curl -s -X POST http://127.0.0.1:8787/v1/tasks \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'

curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

Or run the whole thing in Docker and watch the browsers at http://127.0.0.1:6080/vnc.html:

```sh
docker compose build
LIQUID_API_KEY=... MORIOH_API_TOKEN=... docker compose up -d   # or OPENROUTER_API_KEY, see Models
```

<details>
<summary><b>Task parameters</b></summary>

<br>

| Service | Required | Optional |
|---|---|---|
| `recaptcha-v2` | `siteKey`, `domain` | `maxRounds` |
| `geetest-v4-slider` | `captchaId`, `domain` | `maxAttempts`, `riskType` |
| both | | `proxy`, `userAgent`, `pace`, `verifyEndpoint` |

Add `?wait=<seconds>` to the `POST` to block until the task finishes. Send an `Idempotency-Key` header to make retries safe.

</details>

<details>
<summary><b>API reference</b></summary>

<br>

| Method | Path | |
|---|---|---|
| `POST` | `/v1/tasks` | Queue a task |
| `GET` | `/v1/tasks/:id` | Status and result |
| `DELETE` | `/v1/tasks/:id` | Cancel a queued task |
| `GET` | `/v1/runs/:id` | Run record of a finished task |
| `POST` | `/v1/verify` | Replay a token into the target's check |
| `GET` | `/v1/stats` | Success rate, timings and cost |
| `GET` | `/v1/health` | Liveness and model configuration |

With `MORIOH_API_TOKEN` set, every request needs `Authorization: Bearer $MORIOH_API_TOKEN`.

</details>

<br>

## 🏗️ Architecture

```text
src/
├── core/        browser pool · proxy · task queue · HTTP API · model client
├── services/
│   ├── recaptcha/v2/
│   └── geetest/v4/slider/
└── apps/        API server · CLI tools
model/           local d1-2B server (Python)
```

Dependencies only point down: services use `core` and never import each other. `npm run check` enforces it.

<br>

## 🤝 Contributing

Contributions are welcome. The most useful ones right now:

- 🧠 **Benchmarks with other models**, to fill the [models table](#-models)
- 🧩 **New captcha types** (hCaptcha, Turnstile, other GeeTest modes, ...)
- 🌐 **Results from targets** other than the demo pages

To add a captcha, create `src/services/<vendor>/<version>[/<type>]/`, implement `Service` from [`src/core/contract.ts`](src/core/contract.ts), and register it in [`src/services/index.ts`](src/services/index.ts). Run `npm run check && npm test` before opening a PR.

<br>

## ⚠️ Known limitations

- Only the public demo pages were benchmarked. Real sites may judge sessions more strictly.
- On reCAPTCHA the first submit of an attempt was never accepted (0/16), even with answers that looked right, so most solves take a second round.
- One IP gets blocked after roughly 9 to 17 attempts. Rotate proxies.
- The GeeTest solver downloads the images a second time instead of reusing the widget's own responses.

<br>

## 🛡️ Responsible use

morioh is a research project. Run it only against systems you own or have permission to test. Using it on someone else's site may break their terms of service and the law.

## 📄 License

[Apache-2.0](LICENSE). Model weights are not part of this repository and keep their own licenses.
