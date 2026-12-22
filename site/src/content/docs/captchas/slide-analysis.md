---
title: Slide analysis
description: Get a slide distance from one puzzle image, without a browser.
---

The `geetest-v4-slider-analysis` service takes a picture of a slide puzzle and returns how far the piece has to move. It opens no browser and contacts no captcha.

:::caution
This service needs Liquid's API. It has to find both the piece and the hole, and the Decisions API that OpenRouter and the local server speak returns only one box per question.
:::

## Example

```json
{
  "type": "geetest-v4-slider-analysis",
  "image": "data:image/png;base64,iVBORw0…",
  "dpr": 2
}
```

The token is the distance in CSS pixels, for example `dx=110.2,dy=0.0`.

## Fields

| Field | Required | Description |
|---|:-:|---|
| `image` | Yes | A PNG or JPEG in base64, with or without the data URL prefix |
| `dpr` | | Device pixel ratio of the screenshot. Default 1. |
| `tolerance` | | How far a hole may sit from the piece's height, as a share of that height. Default 0.15. |
| `metric` | | How shapes are compared: `bboxIou` (default) or `alignedIou` |
| `instructions` | | Replaces the question sent to the model |
| `verify` | | Adds a local texture check to the run record. It never changes the answer. Default `true`. |

## How it works

1. The model boxes every distinct shape in the image.
2. The piece is the leftmost shape that is lighter than its surroundings.
3. Holes that are not at the piece's height are ruled out.
4. The remaining hole closest in shape to the piece is the target.

If no piece or hole is left, the task fails with `slide_no_target`. The run record from `GET /v1/runs/:id` lists every shape and why it was ruled out.

## Limits

This service has been tried on three saved screenshots, and it picked the right hole in all three. A piece that is not lighter than its background is missed. The 40 of 40 result on the [model results](/models/) page belongs to the [live slider](/captchas/geetest-v4-slider/), which knows the piece's exact shape.
