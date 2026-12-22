---
title: Quick start
description: Install Captain, start the API and solve a demo captcha.
---

This page runs Captain directly on your machine. To run it in a container instead, see [Docker](/start/docker/).

## 1. Install

**macOS and Linux**

```sh
curl -fsSL https://captain.udp.re/install.sh | sh
```

**Windows (PowerShell)**

```powershell
irm https://captain.udp.re/install.ps1 | iex
```

The installer needs no administrator rights. It downloads Captain and Chromium, and Node.js if you do not have version 22 or newer. Everything except the browser goes into `~/.captain`. It also adds the `captain` command to your `PATH`.

Captain needs `openssl` to create a local certificate. macOS and most Linux systems have it. On Windows, the copy that ships with Git works, and the installer tells you if none is found.

## 2. Add your model key

Open `~/.captain/.env` and fill in your [OpenRouter](https://openrouter.ai) key:

```ini
OPENROUTER_API_KEY=sk-or-...
CAPTAIN_MODEL_URL=https://openrouter.ai
CAPTAIN_MODEL=liquid/d1.3
```

[Choose a model](/guides/models/) covers the other options.

## 3. Start the API

Open a new terminal and run:

```sh
captain start
```

In a second terminal, check that the server is up:

```sh
curl -s http://127.0.0.1:8787/v1/health
```

`model.configured` should be `true`. If it is `false`, the key for your model host is missing.

## 4. Solve a captcha

This task solves the slide puzzle on GeeTest's public demo. A browser window opens while it runs.

```sh
curl -s -X POST 'http://127.0.0.1:8787/v1/tasks?wait=60' \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'
```

`?wait=60` holds the request for up to 60 seconds. A finished task looks like this:

```json
{
  "id": "tsk_…",
  "status": "success",
  "token": "{\"lot_number\":\"…\", …}",
  "estimatedCost": 0.00003,
  "latency": 12300
}
```

If the task is still running after 60 seconds, you get `"status": "pending"`. Poll it until the status changes:

```sh
curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

If `status` is `fail` or `error`, look up its `reason` in [Troubleshooting](/guides/troubleshooting/).

## Update or remove Captain

Captain checks for a new version when it starts and every 6 hours while it runs. It installs updates in the background and restarts once it has been idle for 10 minutes. Your settings and run records are kept.

| Task | Command |
|---|---|
| Update now | `captain update` |
| Turn automatic updates off or on | `captain autoupdate off`, `captain autoupdate on` |
| Show the installed version | `captain version` |

To remove Captain, delete `~/.captain` and take its `bin` folder out of your `PATH`.

## Next steps

- [How it works](/start/how-it-works/): what happened between the task and the token.
- [reCAPTCHA v2](/captchas/recaptcha-v2/) and [GeeTest v4 slide](/captchas/geetest-v4-slider/): the fields each captcha takes.
- [Docker](/start/docker/): run several browsers at once.
