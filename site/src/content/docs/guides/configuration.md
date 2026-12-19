---
title: Configuration
description: Every environment variable, with its default.
---

captain is configured through environment variables only. Keys are read at call time and never written to disk, logs or run records.

## Model

| Variable | Default | |
|---|---|---|
| `CAPTAIN_MODEL_URL` | `https://api.liquid.ai` | where the model is served, see [Models](/guides/models/) |
| `CAPTAIN_MODEL` | `d1.2` | a pinned model id |
| `OPENROUTER_API_KEY` | | needed when the URL is openrouter.ai |
| `LIQUID_API_KEY` | | needed when the URL is api.liquid.ai |
| `CAPTAIN_MODEL_TIMEOUT_MS` | `5000` | per attempt; raise it for a slow local model |
| `CAPTAIN_MODEL_RETRY_ATTEMPTS` | `3` | total attempts per call |

## API and queue

| Variable | Default | |
|---|---|---|
| `CAPTAIN_API_HOST` | `127.0.0.1` | bind address |
| `CAPTAIN_API_PORT` | `8787` | |
| `CAPTAIN_API_TOKEN` | | bearer token; required when the host is not loopback |
| `CAPTAIN_BROWSER_CONCURRENCY` | `1` | browsers solving at once |
| `CAPTAIN_ANALYZE_CONCURRENCY` | `2` | browserless analyses at once |
| `CAPTAIN_QUEUE_TIMEOUT_MS` | `300000` | how long a task may wait for a browser |
| `CAPTAIN_TASK_RETENTION_MS` | `600000` | how long a finished task is kept |

## Browser

| Variable | Default | |
|---|---|---|
| `CAPTAIN_HEADLESS` | `false` | headful is the tested setup |
| `CAPTAIN_VIEWPORT_W`, `CAPTAIN_VIEWPORT_H` | `1280`, `800` | |
| `CAPTAIN_BROWSER_ARGS` | | extra Chromium flags, space separated |
| `CAPTAIN_PACE` | `0.05` | scales every human-like delay; a task's `pace` overrides it |
| `CAPTAIN_WIDGET_TIMEOUT_MS` | `15000` | budget for the widget to load |
| `CAPTAIN_WIDGET_RETRIES` | `2` | retries for a widget that never loaded |

## reCAPTCHA

| Variable | Default | |
|---|---|---|
| `CAPTAIN_MAX_ROUNDS` | `8` | rounds per solve |
| `CAPTAIN_THRESHOLD` | `0.5` | a tile is clicked above this probability |
| `CAPTAIN_MODEL_BAND_LOW`, `CAPTAIN_MODEL_BAND_HIGH` | `0.35`, `0.65` | tiles in this band are asked again |
| `CAPTAIN_RELOAD_UNCERTAIN` | `true` | reload instead of guessing when a tile stays in the band |
| `CAPTAIN_RELOAD_MULTICAPTCHA` | `true` | reload 4x4 multi-image challenges |
| `CAPTAIN_METHOD` | `positional` | how 3x3 grids are asked |
| `CAPTAIN_METHOD_4X4` | `boxes` | how 4x4 grids are asked; `positional` on Decisions API hosts |

## Output and debugging

| Variable | Default | |
|---|---|---|
| `CAPTAIN_OUT_DIR` | `./out` | run records |
| `CAPTAIN_SOLVE_OUT_DIR` | `./out/solve` | reCAPTCHA run records |
| `CAPTAIN_SCREENSHOTS_DIR` | | per-run crops and overlays; empty keeps none |
| `CAPTAIN_RECORD_DIR` | | a Playwright trace and video per session |

:::caution
Traces hold every response, tokens included. Keep `CAPTAIN_RECORD_DIR` local.
:::
