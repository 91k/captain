<p align="center">
  <img src="docs/banner.jpg" alt="morioh" width="100%">
</p>

<p align="center">
  <strong>Decision-model captcha solving in a real browser.</strong><br>
  Probabilities and bounding boxes, not text.
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

---

**morioh** drives headful Chromium and asks Liquid's `d1` decision models typed questions about captcha images — *"does this tile contain a bus?"*, *"where is the hole?"*. The model returns probabilities and bounding boxes instead of free-form text. It works against the hosted `d1` API or with open-weights `d1-2B` running locally on your own machine.

## Supported captchas

| Service (API `type`) | What it solves | Verified | Median time | Model cost / solve |
| --- | --- | --- | --- | --- |
| `recaptcha-v2` | reCAPTCHA v2 image challenges: 3×3 static/dynamic grids, 4×4 squares | **48/50** | 15.9 s | ~$5e-5 |
| `geetest-v4-slider` | GeeTest v4 slide, live in the browser | **48/50** | 12.3 s | ~$3e-5 |
| `geetest-v4-slider-analysis` | GeeTest v4 slide, offline: image in, slide offset out | **40/40** saved | n/a | 1 model call |

"Verified" means the target's own server accepted the token. The 50-solve runs ran in Docker (10 concurrent) through residential proxies using `d1.3-ultra` against the public demo pages (`capmonster.cloud` for reCAPTCHA, `gt4.geetest.com` for GeeTest). On the 40 saved GeeTest challenges, `d1.2`, `d1.3`, `d1.3-ultra`, and local `d1-2B` all scored **40/40**. Full history, costs, and failure notes live in [docs/results.md](docs/results.md).

The few misses came from session/network issues rather than the model: Google rejected the session on reCAPTCHA, and image downloads through the proxy failed on GeeTest.

## Quick start

```sh
npm install
npm run check && npm test
LIQUID_API_KEY=... npm run api        # http://127.0.0.1:8787
```

Create and poll a task:

```sh
curl -s -X POST http://127.0.0.1:8787/v1/tasks \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'

curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

**Task options:**
- `recaptcha-v2` requires `siteKey` and `domain` (optional: `maxRounds`).
- `geetest-v4-slider` requires `captchaId` and `domain` (optional: `maxAttempts`).
- Both accept optional `proxy`, `userAgent`, `pace`, and `verifyEndpoint`.

### Docker

Runs headful Chromium under Sway, observable over noVNC at `http://127.0.0.1:6080/vnc.html`:

```sh
docker compose build
LIQUID_API_KEY=... MORIOH_API_TOKEN=... docker compose up -d
```

When `MORIOH_API_TOKEN` is set, requests must include `Authorization: Bearer $MORIOH_API_TOKEN`.

## Choosing the model

| Backend | `MORIOH_LIQUID_BASE_URL` | `MORIOH_LIQUID_MODEL` | Key |
| --- | --- | --- | --- |
| Liquid API (default) | `https://api.liquid.ai` | `d1.2`, `d1.3`, `d1.3-ultra` | `LIQUID_API_KEY` |
| Open weights (local) | `http://127.0.0.1:8765` | `d1-2B` | none |

[`model/server.py`](model/server.py) serves `d1-2B` using the same request/response schema as the hosted API, so the client code stays identical:

```sh
uv venv -p 3.12 model/.venv
VIRTUAL_ENV=model/.venv uv pip install -r model/requirements.txt
cd model && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765
```

Inference takes ~1.3 s per image on an M3 Pro (single request at a time). From Docker, point `MORIOH_LIQUID_BASE_URL` to `http://host.docker.internal:8765`.

## Architecture

```text
src/core/       browser, proxy, task store, HTTP app, model client
src/services/   one folder per captcha: recaptcha/v2, geetest/v4/slider
src/apps/       API server and CLI tools
model/          local d1-2B server (Python)
```

`node scripts/check-layers.mjs` enforces downward dependencies: services import `core` and never each other.

## Known gaps

- Only public demo pages were benchmarked; production targets may score sessions more strictly.
- On reCAPTCHA, the first submit of an attempt was never accepted (0/16), even when answers looked right.
- An IP is typically blocked after ~9–17 attempts depending on pacing.
- The GeeTest solver currently re-downloads images through the proxy instead of reusing the widget's responses.

## Contributing

New captcha types and real-world benchmark reports are welcome.

1. Add `src/services/<vendor>/<version>[/<type>]/`.
2. Implement `Service` from [`src/core/contract.ts`](src/core/contract.ts) and export it from that folder's `index.ts`.
3. Register it in [`src/services/index.ts`](src/services/index.ts).
4. Run `npm run check && npm test` before opening a PR.

## Responsible use

This project is for research. Use it only on systems you own or have explicit permission to test. Running it against third-party sites may violate their terms of service and applicable laws.

## License

Apache-2.0. The `LiquidAI/d1-2B` model weights are not bundled in this repository and are governed by the LFM Open License v1.0.
