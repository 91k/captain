---
title: GeeTest v4 slide
description: Task fields, method and limits for the geetest-v4-slider service.
---

The `geetest-v4-slider` service opens the slide puzzle in a browser, finds the hole and drags the piece into it. To work from a saved image without a browser, use [slide analysis](/captchas/slide-analysis/).

## Example

```json
{
  "type": "geetest-v4-slider",
  "captchaId": "54088bb07d2df3c46b79f80300b0abbe",
  "domain": "gt4.geetest.com",
  "verifyEndpoint": "https://gt4.geetest.com/demo/login"
}
```

The token is a JSON string with `lot_number`, `captcha_output`, `pass_token` and `gen_time`. These are the values a site's backend sends to GeeTest.

## Fields

| Field | Required | Description |
|---|:-:|---|
| `captchaId` | Yes | The 32-character GeeTest v4 id |
| `domain` | Yes | The site's hostname. You can pass `url` instead, and Captain uses its hostname. |
| `verifyEndpoint` | | The site's own check. Captain calls it with `GET` and the token's values as query parameters, as GeeTest's demo does. |
| `maxAttempts` | | Drags before giving up, from 1 to 10. Default 3. |
| `riskType` | | The GeeTest risk type. Default `slide`. |
| `proxy` | | An HTTP proxy for this task: `http://user:pass@host:port` |
| `userAgent` | | Replaces the browser's user agent |
| `pace` | | Scales mouse and wait delays, up to 4. Default 1. |

## How the hole is found

1. Captain downloads the background and the piece that the widget loaded, so the piece's exact shape is known.
2. It slides the piece's outline along its row. The hole is where the background is darker just inside the outline than just outside it.
3. If one position stands out clearly, that decides it. If two are close, the model's box breaks the tie.

The scan alone solved all 40 saved challenges, so this service also works with models that do not answer `box`. It still needs a model to be configured.

## Limits

- Only slide challenges are supported. Any other type fails with `no_grid`.
- Captain downloads the images a second time, through the task's proxy. A failed download ends the task. This caused both failures in the 50-run benchmark.
- GeeTest accepts a drag only within a few pixels. Drags that were 6 px off were rejected.
