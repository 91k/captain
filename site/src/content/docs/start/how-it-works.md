---
title: How it works
description: What happens between posting a task and getting a token.
---

Captain has three parts: an HTTP API with a queue, one service per captcha type, and a decision model that answers questions about images.

## From task to token

1. **You post a task.** The API checks the fields and puts the task in a queue.
2. **A browser opens the captcha.** Each task gets its own browser context, with its own cookies and proxy. The contexts share one Chromium.
3. **The service reads the challenge** and asks the model about the image.
4. **The service clicks or drags**, then reads the captcha's response. If the captcha serves another challenge, the service goes back to step 3.
5. **You get the result.** If you set `verifyEndpoint`, Captain first sends the token to the target's own check.

The queue and the results live in memory. A restart loses them, but the run records on disk remain.

## The page is local

Captain does not load the target site to solve its captcha. A small local proxy answers for the target's hostname and serves a page that holds only the captcha widget. Everything else goes to the internet as usual.

That is why a task needs the site key and hostname rather than a page URL, and why Captain creates a self-signed certificate. The certificate is only used by Captain's own browser.

## What the model does

A decision model does not write text. It answers typed questions about an image, and Captain asks two kinds:

| Question | Example | Answer |
|---|---|---|
| Yes or no (`noul`) | "Does this tile contain a bus?" | A probability from 0 to 1 |
| Where (`box`) | "Where is the hole?" | A bounding box |

On reCAPTCHA, the model decides every tile. On GeeTest, an outline scan usually finds the hole and the model settles close calls.

## `success`, `fail` and `error`

| Status | Meaning |
|---|---|
| `success` | Captain got a token |
| `fail` | The solve ran, but produced no accepted token |
| `error` | Something around the solve broke, such as the model, the proxy or the widget |

`success` on its own means that the captcha issued a token. To know that the target accepts it, set `verifyEndpoint` on the task. The benchmarks count only verified solves.

## Run records

Every task adds one line of JSON to a file under `out/`. It holds the outcome, timing, cost and what happened in each round. It never holds the token, only the token's length and the start of its hash.
