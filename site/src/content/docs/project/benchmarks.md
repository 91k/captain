---
title: Benchmarks
description: What was measured, how, and what the numbers do not show.
---

A solve counts only when the target's own server accepted the token. Every number below comes from a run record; the full history, including the failures and the fixes between runs, is in [`docs/results.md`](https://github.com/ichioda/captain/blob/main/docs/results.md).

## Decision models on OpenRouter, reCAPTCHA v2

December 19, 2026. 25 solves per model in Docker, 10 at a time, on the capmonster demo, all through OpenRouter's Decisions API. The first seven ran on US residential proxies, one port per task. That plan hit its traffic limit, so the last four ran on 10 static ISP proxies, each reused by 2 or 3 tasks.

| Model | Verified | Median | $ / 1k verified | Proxies | Failures |
|---|:-:|:-:|:-:|---|---|
| `liquid/d1.3` | **25/25** | 25.4 s | $0.044 | ISP | none |
| `liquid/d1.3-ultra` | **25/25** | 29.3 s | $0.11 | ISP | none |
| `typesafe/jev-1.14` | 24/25 | 27.7 s | $0.33 | ISP | 1 no grid |
| `cloudflare/clef-flash` | 24/25 | 23.7 s | $0.15 | residential | 1 internal |
| `respan/span-02` | 23/25 | 24.6 s | $0.12 | residential | 1 stalled, 1 out of rounds |
| `microsoft/microsoft-decision-1.1` | 22/25 | 25.8 s | $0.21 | residential | 2 stalled, 1 out of rounds |
| `perplexity/pplx-decider-v1.2` | 21/25 | 48.9 s | $0.089 | residential | 4 out of rounds |
| `perplexity/pplx-decider-flash-v1.2` | 20/25 | 24.5 s | $0.037 | residential | 3 out of rounds, 1 stalled, 1 internal |
| `google/gemini-decision-2` | 20/25 | 18.0 s | $1.19 | residential | 5 out of rounds |
| `baseten/joey-1` | 12/25 | 35.5 s | $0.25 | ISP | 13 out of rounds |

Cost is the model's bill only; proxies are extra. `baseten/joey-1` also ran on residential proxies and got 9/25, so the proxy type does not explain its result. `openai/gpt-6-luna-decisions` could not run: OpenRouter refuses images for it.

"Out of rounds" means the model kept answering wrong until the attempt's 8 rounds ran out. Each image of a 4x4 multi-image sequence counts as a full round, so one long sequence uses half the budget.

### Solver fixes before this run

Running these models exposed three ways the solver ended attempts that were still winnable:

1. On a dynamic 3x3 grid with too few tiles selected, the widget refuses the press on the page ("Please select all matching images.") without asking the server. The solver read the silence as a frozen widget and gave up. It now takes a fresh challenge.
2. A session that kept getting 4x4 sequences spent every round reloading them. Now at most two are reloaded per attempt, then the sequence is answered.
3. Any other press the widget ignored also ended the attempt. Now it takes a fresh challenge, and only an ignored reload ends the attempt.

On `perplexity/pplx-decider-v1.2` these took the same setup from 17/25 to 21/25. The older runs below predate them.

## Offline, reCAPTCHA v2 3x3

December 19, 2026. 100 3x3 grids built from the validation split of [ETH Zurich's reCAPTCHAv2 dataset](https://huggingface.co/datasets/aplesner-eth/reCAPTCHAv2) (CC-BY-4.0, real reCAPTCHA tiles, one label each), 2 to 5 matching tiles per grid. Each grid goes through the same tile step the live solver uses, one model call per grid. No browser, no proxy: every model sees the same images, and the answer is known for every tile.

| Model | Grids fully right | Precision | Recall | Median | $ / 1k grids |
|---|:-:|:-:|:-:|:-:|:-:|
| `baseten/groundhog-1` | 84/100 | 98% | 97% | 1.2 s | $0.049 |
| `google/gemini-decision-2` | 82/100 | 97% | 97% | 2.0 s | $0.173 |
| `baseten/bison-1` | 81/100 | 97% | 97% | 0.8 s | $0.139 |
| `heygen/heygen-decision-1` | 81/100 | 97% | 97% | 1.4 s | $2.105 |
| `heygen/heygen-decision-1-turbo` | 79/100 | 96% | 97% | 1.3 s | $0.994 |
| `liquid/d1.3-ultra` | 78/100 | 96% | 98% | 1.0 s | $0.024 |
| `liquid/d1-ultra` | 78/100 | 96% | 97% | 0.9 s | $0.024 |
| `microsoft/microsoft-decision-1.1` | 77/100 | 96% | 95% | 1.6 s | $0.034 |
| `liquid/d1.3` | 76/100 | 97% | 95% | 1.2 s | $0.011 |
| `typesafe/jev-1.16` | 75/100 | 96% | 96% | 0.6 s | $0.023 |
| `google/gemini-decision-1` | 74/100 | 95% | 96% | 3.3 s | $0.270 |
| `liquid/d1.2` | 72/100 | 96% | 94% | 0.9 s | $0.012 |
| `perplexity/pplx-decider-v1.2` | 72/100 | 95% | 94% | 1.2 s | $0.013 |
| `perplexity/guardian-1-decider` | 71/100 | 96% | 95% | 0.9 s | $0.011 |
| `respan/span-02` | 70/100 | 96% | 93% | 0.8 s | $0.034 |
| `nace-ai/drex-max-v2` | 69/100 | 96% | 93% | 1.5 s | $0.035 |
| `baseten/mammoth-1` | 69/100 | 95% | 95% | 0.9 s | $0.095 |
| `cloudflare/clef-2` | 68/100 | 97% | 92% | 1.1 s | $0.270 |
| `baseten/elephant-1` | 67/100 | 95% | 93% | 1.0 s | $0.034 |
| `cloudflare/clef` | 65/100 | 98% | 89% | 1.2 s | $0.264 |
| `cloudflare/clef-flash` | 62/100 | 99% | 86% | 1.1 s | $0.044 |
| `typesafe/jev-1.14` | 61/100 | 93% | 92% | 0.7 s | $0.046 |
| `perplexity/pplx-decider-v1.3:free` | 60/100 | 91% | 92% | 0.9 s | free |
| `typesafe/jev-1.13` | 58/100 | 92% | 92% | 1.0 s | $0.047 |
| `perplexity/pplx-decider-flash-v1.2` | 57/100 | 92% | 93% | 1.2 s | $0.006 |
| `morph/reflex` | 56/100 | 89% | 93% | 1.0 s | $0.056 |
| `scaledown/classify-1` | 54/100 | 87% | 97% | 7.9 s | $0.191 |
| `perplexity/pplx-decider-flash-v1.3:free` | 50/100 | 90% | 90% | 0.9 s | free |
| `cloudflare/clef-omni` | 25/100 | 89% | 77% | 1.3 s | $0.195 |
| `baseten/joey-1` | 6/100 | 55% | 87% | 1.7 s | $0.013 |

The dataset gives each tile one label, so a crosswalk tile with cars in it would count as "no cars". Grids for street targets therefore take no distractors from street classes or bridges, and the catch-all "Other" class is never used. Without that, correct picks were scored as mistakes.

`cloudflare/clairic` could not run: it only answers extraction questions.

Offline measures how well a model sees, not how well the solver plays the widget. Live, the solver also re-checks replaced tiles and swaps in fresh challenges, so live success runs higher: `liquid/d1.3` gets 76/100 grids here and solved 25 of 25 live. A model with high precision but low recall, such as `cloudflare/clef-flash`, does better live than here, because dynamic grids give it more looks.

## Earlier runs, Liquid API

| | reCAPTCHA v2 | GeeTest v4 slide |
|---|---|---|
| Target | capmonster.cloud demo | gt4.geetest.com demo |
| Model | `d1.3-ultra`, Liquid API | `d1.3-ultra`, Liquid API |
| Setup | Docker, 10 at a time, residential proxies | Docker, 10 at a time, US residential proxies |
| **Verified** | **48/50** | **48/50** |
| Median per solve | 15.9 s | 12.3 s |
| Model cost per solve | $0.00005 | $0.00003 |
| The misses | 2 grids stopped changing | 2 image downloads failed through the proxy |

None of the misses was a wrong answer that the target rejected.

## Models compared

| Model | reCAPTCHA v2 | GeeTest slide, 40 saved challenges |
|---|:-:|:-:|
| `d1.3-ultra` | 48/50 | 40/40 |
| `d1.3` | not run | 40/40 |
| `d1.2` | verified, no batch | 40/40 |
| `d1-2B` (local) | not run | 40/40 |
| `typesafe/jev-1.14` | 9/10, later 24/25 above | 40/40 |
| no model | | 40/40 |

The Jev reCAPTCHA run was small: one IP, one solve at a time, no proxy.

## What these numbers do not show

- **Only demo pages.** Production sites may judge sessions more strictly than the vendors' own demos.
- **Small samples.** 25 to 50 runs per model is enough to see that it works, not to separate 92% from 96%.
- **No labelled ground truth for reCAPTCHA.** The model's tile answers were reviewed by eye; the only hard number is the server's verdict.
- **IP reputation matters.** The same code fails quickly from a burned IP, which is why every task can bring its own proxy.
