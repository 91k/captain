---
title: Configuration
description: Every environment variable, with its default.
---

morioh is configured through environment variables only. Keys are read at call time and never written to disk, logs or run records.

## Model

| Variable | Default | |
|---|---|---|
| `MORIOH_MODEL_URL` | `https://api.liquid.ai` | where the model is served, see [Models](/guides/models/) |
| `MORIOH_MODEL` | `d1.2` | a pinned model id |
| `OPENROUTER_API_KEY` | | needed when the URL is openrouter.ai |
| `LIQUID_API_KEY` | | needed when the URL is api.liquid.ai |
| `MORIOH_MODEL_TIMEOUT_MS` | `5000` | per attempt; raise it for a slow local model |
| `MORIOH_MODEL_RETRY_ATTEMPTS` | `3` | total attempts per call |

## API and queue

| Variable | Default | |
|---|---|---|
| `MORIOH_API_HOST` | `127.0.0.1` | bind address |
| `MORIOH_API_PORT` | `8787` | |
| `MORIOH_API_TOKEN` | | bearer token; required when the host is not loopback |
| `MORIOH_BROWSER_CONCURRENCY` | `1` | browsers solving at once |
| `MORIOH_ANALYZE_CONCURRENCY` | `2` | browserless analyses at once |
| `MORIOH_QUEUE_TIMEOUT_MS` | `300000` | how long a task may wait for a browser |
| `MORIOH_TASK_RETENTION_MS` | `600000` | how long a finished task is kept |

## Browser

| Variable | Default | |
|---|---|---|
| `MORIOH_HEADLESS` | `false` | headful is the tested setup |
| `MORIOH_VIEWPORT_W`, `MORIOH_VIEWPORT_H` | `1280`, `800` | |
| `MORIOH_BROWSER_ARGS` | | extra Chromium flags, space separated |
| `MORIOH_PACE` | `0.05` | scales every human-like delay; a task's `pace` overrides it |
| `MORIOH_WIDGET_TIMEOUT_MS` | `15000` | budget for the widget to load |
| `MORIOH_WIDGET_RETRIES` | `2` | retries for a widget that never loaded |

## reCAPTCHA

| Variable | Default | |
|---|---|---|
| `MORIOH_MAX_ROUNDS` | `8` | rounds per solve |
| `MORIOH_THRESHOLD` | `0.5` | a tile is clicked above this probability |
| `MORIOH_MODEL_BAND_LOW`, `MORIOH_MODEL_BAND_HIGH` | `0.35`, `0.65` | tiles in this band are asked again |
| `MORIOH_RELOAD_UNCERTAIN` | `true` | reload instead of guessing when a tile stays in the band |
| `MORIOH_RELOAD_MULTICAPTCHA` | `true` | reload 4x4 multi-image challenges |
| `MORIOH_METHOD` | `positional` | how 3x3 grids are asked |
| `MORIOH_METHOD_4X4` | `boxes` | how 4x4 grids are asked; `positional` on Decisions API hosts |

## Output and debugging

| Variable | Default | |
|---|---|---|
| `MORIOH_OUT_DIR` | `./out` | run records |
| `MORIOH_SOLVE_OUT_DIR` | `./out/solve` | reCAPTCHA run records |
| `MORIOH_SCREENSHOTS_DIR` | | per-run crops and overlays; empty keeps none |
| `MORIOH_RECORD_DIR` | | a Playwright trace and video per session |

:::caution
Traces hold every response, tokens included. Keep `MORIOH_RECORD_DIR` local.
:::
