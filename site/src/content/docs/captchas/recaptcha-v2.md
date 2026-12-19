---
title: reCAPTCHA v2
description: Image challenges, solved in a real browser.
---

**Service:** `recaptcha-v2` · **Model questions:** `noul` · **Verified:** 48/50 (d1.3-ultra), 9/10 (Jev 1.14)

The solver loads the reCAPTCHA widget under the target's hostname, clicks the checkbox, and answers the image challenge round by round until Google issues a token.

## Input

| Field | Required | |
|---|:-:|---|
| `siteKey` | ✓ | the site's reCAPTCHA key |
| `domain` | ✓ | the site's hostname (or pass `url` instead) |
| `maxRounds` | | rounds before giving up, default 8 |
| `proxy` | | `http://user:pass@host:port`, one per task |
| `userAgent` | | override the browser's user agent |
| `pace` | | scales human-like delays, 0 to 4 |
| `verifyUrl` | | a page hosting the site's own check, to confirm the token |
| `verifyEndpoint` | | an endpoint that accepts `{"recaptchaToken": …}` |

```json
{
  "type": "recaptcha-v2",
  "siteKey": "6LfAuT8rAAAAACJ5tdL0Tnl2rou_3Ypio5xKHXx0",
  "domain": "capmonster.cloud",
  "verifyUrl": "https://capmonster.cloud/en/demo/recaptcha-v2"
}
```

## What it handles

- **3x3 static grids:** one question per tile position, in one model call.
- **3x3 dynamic grids** ("click verify once there are none left"): new tiles are asked as they appear.
- **4x4 "squares":** one region question on Liquid's API, per-position questions on Decisions API hosts.
- **Uncertain tiles:** a tile between 0.35 and 0.65 is asked again on its own; if it stays uncertain, the solver reloads instead of guessing.

## Good to know

- Google rarely accepts the first submit of an attempt (0/16 measured), even with answers that look right, so most solves take a second round.
- One IP gets blocked after roughly 9 to 17 attempts, depending on pace. Give each task its own proxy.
- A token is only proof of a solve once the target accepted it. Use `verifyUrl` or `verifyEndpoint` to check.
