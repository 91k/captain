---
title: GeeTest v4 slide
description: Slide puzzles, live in a browser or from a single image.
---

**Services:** `geetest-v4-slider`, `geetest-v4-slider-analysis` · **Model questions:** `box`, optional · **Verified:** 48/50 (d1.3-ultra)

## Live: `geetest-v4-slider`

Opens the GeeTest widget under the target's hostname, reads the background and the piece, finds where the piece fits, and drags it there like a person. The token is the widget's validate data.

| Field | Required | |
|---|:-:|---|
| `captchaId` | ✓ | the 32-character GeeTest v4 id |
| `domain` | ✓ | the site's hostname (or pass `url` instead) |
| `riskType` | | default `slide` |
| `maxAttempts` | | default 3, up to 10 |
| `proxy`, `userAgent`, `pace` | | as for reCAPTCHA |
| `verifyEndpoint` | | the site's own check, GeeTest-demo style GET |

```json
{
  "type": "geetest-v4-slider",
  "captchaId": "54088bb07d2df3c46b79f80300b0abbe",
  "domain": "gt4.geetest.com",
  "verifyEndpoint": "https://gt4.geetest.com/demo/login"
}
```

### How it finds the hole

The piece's outline is sampled a few pixels inside and outside its edge, then slid along its row of the background. The hole is where the inside is darker than the outside all around the outline. When the best spot leads the next one clearly, that decides it. When two spots are close (a decoy hole on the same row, say), the model's `box` breaks the tie.

Because the scan decides alone most of the time, the slider works with models that do not answer `box`. On 40 saved challenges it scored 40/40 with no model at all.

## Offline: `geetest-v4-slider-analysis`

One puzzle image in, a slide offset out, no browser. It needs a model that answers `box` (Liquid's API, Jev, or the local `d1-2B`).

| Field | Required | |
|---|:-:|---|
| `image` | ✓ | base64 PNG or JPEG, as a data URL or bare |
| `dpr` | | device pixel ratio of the screenshot |
| `instructions` | | override the question sent to the model |

The token is `dx=…,dy=…` in CSS pixels.

## Good to know

- The solver downloads the background and piece a second time through the proxy. On a flaky proxy that download can fail (2 of 50 in the benchmark).
