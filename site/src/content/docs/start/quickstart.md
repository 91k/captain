---
title: Quick start
description: Run the API on your machine and solve a first captcha.
---

You need Node.js 22 or newer and an API key for a decision model. [OpenRouter](https://openrouter.ai) is the simplest way to get one, since it serves many decision models behind one key.

## Install

```sh
git clone https://github.com/ichioda/captain
cd captain
npm install
npx patchright install chromium
npm run build
```

The second command downloads the Chromium build the solvers drive.

## Start the API

```sh
export OPENROUTER_API_KEY=sk-or-...
export CAPTAIN_MODEL_URL=https://openrouter.ai
export CAPTAIN_MODEL=typesafe/jev-1.14
npm run api
```

The API listens on `http://127.0.0.1:8787`. Check it with:

```sh
curl -s http://127.0.0.1:8787/v1/health
```

## Solve a captcha

Post a task. `?wait=60` makes the request block until the task finishes, for up to 60 seconds:

```sh
curl -s -X POST 'http://127.0.0.1:8787/v1/tasks?wait=60' \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'
```

A finished task looks like this:

```json
{
  "id": "…",
  "status": "success",
  "token": "…",
  "estimatedCost": 0.00003,
  "latency": 12300
}
```

Without `?wait`, the call returns `202` right away. Poll `GET /v1/tasks/<id>` until `status` is no longer `pending`; the response tells you when to poll again in `pollAfterMs`.

## Next steps

- [Run it in Docker](/start/docker/) to solve many captchas at once.
- [Pick a model](/guides/models/), hosted or local.
- Read the [API reference](/guides/api/).
