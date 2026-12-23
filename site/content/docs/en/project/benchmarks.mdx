---
title: Benchmarks
description: How Captain was measured, and what the numbers do not show.
---

A live solve counts only when the target's own server accepted the token. [Model results](/models/) has the numbers for each model. The [lab log](https://github.com/ichioda/captain/blob/main/docs/results.md) has every run, including failures and precision and recall per model.

## Main results

50 tasks per captcha, 10 at a time in Docker, each through its own residential proxy, with `d1.3-ultra` on Liquid's API.

| | reCAPTCHA v2 | GeeTest v4 slide |
|---|---|---|
| Date | December 14, 2026 | December 18, 2026 |
| Target | capmonster.cloud demo | gt4.geetest.com demo |
| Accepted by the server | 48 of 50 | 48 of 50 |
| Median solve time | 15.9 s | 12.3 s |
| Model cost per 1,000 | $0.055 | $0.027 |
| Failures | 2 grids stopped responding | 2 image downloads failed |

In both runs, the target accepted every token that Captain got.

## Comparing models

**Live.** On December 19, 2026, ten models on OpenRouter each ran 25 reCAPTCHA tasks in Docker, 10 at a time. The proxies changed partway through, from residential ones to ten shared static ones. `baseten/joey-1` ran on both and scored 9 and 12 of 25, which is too close to say whether the change mattered.

Most failures were `rounds_exhausted`. Each image of a multi-image challenge uses a full round, so one long challenge can take half the budget.

**Offline.** On the same day, 30 models each answered 100 grids. The grids were built from [ETH Zurich's reCAPTCHAv2 dataset](https://huggingface.co/datasets/aplesner-eth/reCAPTCHAv2) (CC-BY-4.0), which has one label per tile. Classes that often share a tile, such as cars and crosswalks, were kept out of each other's grids. Otherwise, correct answers would have counted as mistakes.

## What the numbers do not show

- **Other sites.** Every live run used a public demo page. A production site may be stricter.
- **Small differences.** With 25 to 50 runs per model, 92% and 96% are the same result.
- **Accuracy in live runs.** The right tiles are not known there. Only the server's answer is.
- **The full cost.** Proxies and the machine are extra, and proxies probably cost more than the model.
