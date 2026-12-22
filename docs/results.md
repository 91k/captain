# Lab log

Every measurement behind Captain, in the order it was made, from December 6 to
19, 2026. For a summary, read the [benchmarks](https://captain.udp.re/project/benchmarks/)
and [model results](https://captain.udp.re/models/) pages.

How to read it:

- Each section describes the code as it was on that day. Later sections
  replace earlier conclusions.
- **Verified** means that the target's own server accepted the token.
- Unless a section says otherwise, the reCAPTCHA target is the public demo at
  capmonster.cloud (site key `6LfAuT8rAAAAACJ5tdL0Tnl2rou_3Ypio5xKHXx0`),
  checked with `POST /api/verify-recaptcha`.
- Times are UTC. The numbers come from run records and working notes that are
  not in the repository.

## Headline

| | Value |
|---|---|
| Largest reCAPTCHA run | **48/50 verified (96%)** in Docker, 10 at a time, median 15.9 s, all 50 done in 148 s |
| Largest GeeTest run | **48/50 verified (96%)** in Docker, 10 at a time, US proxies, median 12.3 s; 48/48 slides accepted on the first drag |
| Best batch of 10 | **10/10 verified**, 10 solves at once, mean 30.5 s, median 21.9 s (host, Patchright, d1.3-ultra) |
| Same batch in Docker | **10/10 verified**, mean about 37 s, worst 112 s |
| Model cost per solve | $4e-5 to $1.6e-4 (mean about $8e-5 on the final setup) |
| Model cost per 1,000 solves | about **$0.08–0.16** |
| Total model spend, before sections 12 and 13 | about **$0.023** over 280 runs |
| Fine-tuning / labelled data | none |

## Models used in sections 1 to 11

| Model | Where | Price | Used for |
|---|---|---|---|
| `d1-2B` (open weights, 1.92B, on LFM3-VL-2B) | local (`model/server.py`) | free | dropped at first (a dependency clash, then thought to be Python 3.9); revived 2026-12-18 for the GeeTest comparison in section 11 |
| `d1.2` (hosted) | Liquid API | $0.02 / 1M input tokens | 2026-12-06 to 2026-12-10 12:00 |
| `d1.3` (hosted) | Liquid API | $0.02 / 1M input tokens (measured) | GeeTest comparison only |
| `d1.3-ultra` (hosted) | Liquid API | about $0.042 / 1M input tokens | 2026-12-09 comparisons, and every run since 2026-12-10 13:00 |

There are no output tokens: the model returns a probability per question,
never text. So **cost = input tokens × price**, exactly. That identity held on
every call checked, and it is how the model of each run below was identified
(the cost per token is either 2.0e-8 or 4.2e-8).

### Model latency

| Call | d1.2 | d1.3-ultra |
|---|---|---|
| Whole 3x3 grid, 9 questions | about 2.0 s (2045 ms) | 0.4–1.6 s (typical 0.6–1.2 s) |
| One tile | 0.66–0.77 s | 0.24–0.36 s |

The hosted API is flaky: some calls hang for 10–35 s and then fail with 500 or
504. With a 90 s timeout this made model passes take 17–45 s. The timeout is
now 5 s with retries, which cut the worst call from 35 s to 6 s and the mean
from 6.2 s to 1.5 s.

## Methods tested

How the image is turned into questions. Measured on the first real 4x4 grid
(d1.2) and on 5 hand-labelled 4x4 crops (labels by eye, not a precise
accuracy figure).

| Method | Requests per round | Tokens per round | Notes |
|---|---|---|---|
| positional (one question per tile, whole grid in one image) | 1 + re-asks | 952 + 74 per re-ask (4x4) | default for 3x3 |
| per-tile (one image per tile) | 9 or 16 | 77 / 74 per tile | best separation (gap about 0.50), slower to send |
| ensemble | 1 + re-asks | 917–1750 | under-called clear positives; dropped |
| boxes (object regions, mapped to tiles) | 1 | about 527 | default for 4x4 |

On the labelled 4x4 crops:

| Method | Precision | Recall | F1 |
|---|---|---|---|
| positional | 0.68 | 0.62 | 0.65 |
| boxes, tuned (pad 0.1 tile, min overlap 0.05) | 0.95 | 0.90 | 0.93 |
| boxes, shipped defaults, later run | 0.82 | 0.86 | 0.84 |

Why boxes wins on 4x4: one photo is split across 16 tiles, and positional
misses tiles holding only part of an object (half a bus, the end of a
crosswalk). Boxes sees the whole object.

Other findings:

- **The endpoint is nondeterministic.** The same request repeated 8 times
  moved an ambiguous tile from 0.13 to 0.55.
- **Outputs are bimodal.** Most answers are below 0.37 or above 0.73, so a band
  rule (re-ask tiles at 0.35–0.65) fires only where it is needed.
- **The instruction tail leaked into the question.** Text such as "If there are
  none, click skip" was being sent as part of the object name. Fixing it raised
  confidence on 4x4 tiles (for example 0.43 → 0.65, 0.53 → 0.88).
- **At most 8 images per request** (HTTP 422 above that).

## Experiments

### 1. Offline model work (2026-12-06, d1.2)

- Synthetic 3x3 montage, then the first real 4x4 grid: all methods picked the
  same 4 tiles across two runs.
- Cost per 1,000 single rounds: $0.010 (3x3 positional) to $0.035 (4x4 ensemble).

### 2. GeeTest slide, offline (2026-12-06, d1.2)

- Three saved screenshots; the model's boxes are used to find the puzzle piece
  and the hole.
- All three picked the right target. Slide distance within 1.5 px of a texture
  check on two of the three.
- 636 tokens and $1.27e-5 per image, 1.4–2.6 s.
- No live GeeTest target had been run at this point. Section 10 has the first.

### 3. First live tokens (2026-12-06, d1.2, host, Patchright Chromium)

- A local TLS proxy serves the widget page under the target's own hostname.
  Google's origin check (`co=`) then reads `https://capmonster.cloud:443`,
  exactly as on the real page.
- First token on a second demo site: 2 rounds, $2.7e-5.
- First token **verified** by capmonster: 4 rounds, $5.5e-5. Negative control:
  the same token replayed, and a corrupted token, both returned
  `{"success":false}`.

### 4. Product modules (2026-12-06 to 12-07, d1.2)

Four single runs: 2 tokens, 2 out of rounds.

- 4x4 "squares" challenges are multi-image sequences. The button reads SKIP
  with nothing selected, NEXT on a non-final image, and VERIFY on the last one.
- Dynamic 3x3 ("click verify once there are none left") needed a loop of passes
  over the replaced tiles.
- First 4x4 sequence solved after the boxes method went in: 4 attempts, 4 tokens.

### 5. HTTP API and container (2026-12-07, d1.2)

- First API solve: verified, 59.7 s, $7.6e-5.
- First container solve: verified, 52.9 s, $1.1e-4. The container runs headful
  Chromium under a headless Sway compositor with wayvnc and noVNC.
- Weston was dropped because its VNC could not be authenticated.

### 6. Development runs (2026-12-07 to 12-10, d1.2)

Single runs through the API while the loop was being changed. Their
conditions are not in the ledger, so these are not a pass rate.

| Day | Runs | Success | Verified | Mean / median latency | Mean cost |
|---|---|---|---|---|---|
| 12-07 | 14 | 11 | 9/9 checked | 72.4 / 59.7 s | $1.27e-4 |
| 12-08 | 137 | 16 | 16/26 checked | 84.2 / 65.5 s | $8.3e-5 |
| 12-09 | 17 | 9 | not checked | 91.6 / 70.6 s | $4.0e-5 |

Most 12-08 failures were `widget_unavailable` (39), `rounds_exhausted` (44)
and `grid_stalled` (22).

### 7. d1.3-ultra comparisons (2026-12-09, host, one IP)

| Batch | Verified | Mean / median latency | Mean cost | Rounds per run |
|---|---|---|---|---|
| Reload on/off, 10–15 s between attempts | 5/10 | 43.8 / 41.9 s | $1.59e-4 | 3.7 |
| 4x4 reload on/off, up to 8 rounds, 60–75 s between attempts | **15/18** | 44.7 / 37.7 s | $1.21e-4 | 2.9 |

- **The first answer of an attempt was never accepted:** 0/10, then 0/16, even
  with answers that looked correct to the operator. Google rejects the first
  submit and serves another challenge.
- **IP blocking:** blocked after 9 attempts in about 10 minutes from one IP,
  and after 17 in about 33 minutes with slower pacing.
- The gain from 5/10 to 15/18 came mostly from more rounds and slower pacing,
  not from the reload rule.

### 8. Residential proxies and 10 at once (2026-12-10 to 12-11, d1.3-ultra)

10 solves started together, each through its own residential proxy port, each
token sent to capmonster's verify endpoint inside the same task
(`scripts/solve-batch.mjs`).

| Time | Browser setup | Verified | Mean / median / worst | Mean cost | What changed |
|---|---|---|---|---|---|
| 12-10 13:19 | Camoufox, one browser per solve | 6/10 | 76.0 / 78.2 / 136.8 s | $1.47e-4 | first batch; 4 `grid_stalled` |
| 12-10 13:29 | Camoufox, one browser, tabs | 6/10 | 304 / 317 / 330 s | $3.9e-5 | Firefox queues mouse input across tabs; froze about 4.5 min |
| 12-10 13:51 | Patchright Chromium, tabs | 1/10 | 35.7 / 31.3 / 60.9 s | $6.3e-5 | clicks landing outside the popup |
| 12-10 13:53 | same | 0/10 | 48.6 / 44.8 / 103 s | $4.6e-5 | same |
| 12-10 14:02 | Patchright, viewport fix | **10/10** | 93.7 / 91.3 / 205 s | $1.09e-4 | `viewport: null` + `--window-size` |
| 12-11 00:00 | Patchright, timing fixes | **10/10** | **30.5 / 21.9 / 86.5 s** | $1.03e-4 | 5 s model timeout, tiles reused, answers in parallel |
| 12-11 18:37 | Same, **inside Docker** | **10/10** | about 37 / 37 / 112 s | about $6.4e-5 | container runs the API, 10 tabs |

Separately, one solve sent by curl to the container was verified in 187 s
(6 rounds).

### 9. 50-challenge benchmark (2026-12-14, Docker, d1.3-ultra)

50 tasks submitted at once to the container API, 10 solving at a time, the
rest queued, each on its own residential proxy port, each token checked by
capmonster inside the task.

| | Value |
|---|---|
| **Verified** | **48/50 (96%)**; both failures `grid_stalled`, no token rejected |
| Wall clock for all 50 | 148 s (about 19 verified tokens per minute) |
| Solve time, all runs | mean 26.4 s, median 15.9 s, p90 65.4 s, 9.7–99.2 s |
| Solve time, verified runs | mean 25.1 s, median 15.8 s, p90 62.2 s, worst 75.3 s |
| Rounds per verified solve | 0: 3, 1: 18, 2: 16, 3: 6, 4: 4, 5: 1 (mean 1.85) |
| Model cost | $2.64e-3 in total, **$5.5e-5 per verified token** (about $0.055 per 1,000) |
| Model use per run | 1,255 input tokens, 5.8 requests |
| Verify call to capmonster | 0.3–1.0 s |

Solve time is measured inside the task and excludes time spent queued.

What each fix was:

- **Viewport bug (1/10 → 10/10).** On the 2× Retina screen the emulated
  viewport did not reach the cross-origin reCAPTCHA frame. Its layout came out
  at 2× size, a click aimed at the verify button landed at y = −9449, and
  reCAPTCHA closed the popup. Using the real window size (`viewport: null`)
  fixed it.
- **Timing (mean 94 s → 30.5 s):**
  - model timeout 90 s → 5 s with retries
  - replacement tiles reused from the widget's own network response instead of
    downloaded again through the proxy (about 2.2 s each before)
  - replaced tiles answered in parallel instead of one at a time
- **What is left in a dynamic round:** about 4 s waiting for Google's fade-in
  of new tiles, which the loop has to wait out.

### 10. GeeTest v4 slide, live (2026-12-18, host, d1.3-ultra)

Target: GeeTest's public demo, gt4.geetest.com (captcha id
`54088bb07d2df3c46b79f80300b0abbe`, slide). A drag counts when GeeTest's
`/verify` says `success`; a run counts as verified when the demo's server check
(`/demo/login`) also says `success`.

How the answer is found:

1. The widget's own `/load` gives the background (300x200, the CSS size, with
   the holes) and the piece (80x80 with a transparent background). The piece's
   shape and height are therefore exact.
2. The model boxes the holes on the background ("Every dark semi-transparent
   shape in this image."; GeeTest uses puzzle pieces, triangles and hearts).
3. The piece's outline is scanned along its whole row: at each offset, the
   fraction of its edge where the background is darker just inside than just
   outside. The peak decides when it sits on a model hole ("agreement") or
   stands clear of the next peak by 0.1 ("contour"); otherwise the best model
   hole decides. The position is the middle of the peak's plateau.
4. The slider is dragged by that offset, 1:1 in CSS px.

| Step | Slides accepted | What changed |
|---|---|---|
| Screenshot + the existing analyzer | 0/1 | it looks for the piece as the box lighter than its background; a yellow piece on a yellow desk fails |
| Raw images, known piece, puzzle-piece question | 2/5 | the model found 0-1 holes on triangles and hearts |
| Generic question | 8/10 | the wrong hole of two at the piece's height, twice |
| + brightness texture around model holes | 7/10 | a darkened hole flattens brightness |
| + edge texture, whole-row scan | **20/20** | the model missed the hole once; the scan found it |
| Through the API, 5 at a time, residential proxies | **19/20 runs verified** by the server check; 19/24 slides | one run got no challenge within 15 s through its proxy |
| 40 more, edge texture (2026-12-18) | 37/40 | two holes on the piece's row with one turned: texture picked the turned one once; weak texture on smooth backgrounds landed 5-6 px short twice |
| **Outline scan instead of texture** | **40/40** | the outline fits only a hole with the piece's exact shape and angle |

API benchmark details: median 13.4 s per run (mean 15.3, p90 28.1), 4.7 s per
slide attempt, model call 0.8 s median, model cost $3.4e-5 per verified run.

- **Tolerance:** drags 6 and 8 px off were rejected; accepted drags were
  within about 4 px of the scan peak.
- **Why texture was replaced:** on smooth backgrounds (gradients, sky) the
  piece's interior has few edges, so the texture peak is weak (below 0.6) and
  lands 3-7 px short of the hole; and a hole turned against the piece still
  shares texture with it. In the 40/40 run, 9 drags would have been 4-7 px off
  with texture; on the 24 earlier challenges where texture was strong (0.9 or
  more), the outline agrees with it within 1 px.
- **The model's role:** it supplies the candidate holes. Almost every drag is
  an "agreement" between the model and the scan (39 of 40 in the last run);
  the scan decides alone when the model misses the hole.

### 11. GeeTest in Docker, and the model comparison (2026-12-18)

All through the HTTP API in the container, 10 browsers at a time, each run
with its own residential proxy port and the demo's server check.

| Batch | Verified by the server | Slides accepted | Median / p90 per verified run | Failures |
|---|---|---|---|---|
| 50, proxies anywhere | 47/50 | 47/47, first drag | 12.5 / 14.4 s | 3 runs got no challenge within 15 s (slow route; the widget had rendered) |
| 50, US proxies only | **48/50** | **48/48**, first drag | 12.3 / 17.3 s | 2 runs lost the image download through the proxy (TLS reset; empty body) before any drag |
| 5 + 5, one at a time (recorded) | 9/10 | 9/9 | about 12 s | 1 empty image download, as above |

Model cost: $2.7e-5 per verified run with d1.3-ultra. Across the outline-scan
runs, every drag that was made was accepted: 40 (host) + 47 + 48 + 9 = 144.

**The image download is the known remaining failure:** the solver fetches the
background and piece again through the proxy, while the widget has already
downloaded them. Taking them from the widget's own responses would remove it;
not done yet.

**Model comparison** on the 40 saved challenges of the 40/40 host run (their
accepted drags are the ground truth; same analyzer, only the model changes):

| Model | Correct | Model and scan agreed | Model latency (median) | Cost per call |
|---|---|---|---|---|
| `d1-2B`, open weights, local (M3 Pro, MPS, bf16) | 40/40 | 37-38 | 0.9-1.3 s | $0 |
| `d1.2` | 40/40 | 35 | 0.53 s | $1.3e-5 |
| `d1.3` | 40/40 | 38 | 0.56 s | $1.3e-5 |
| `d1.3-ultra` | 40/40 | 39 | 0.55 s | $2.7e-5 |
| no model at all | 40/40 | – | 0 | $0 |

With the outline scan, the model is a safety net on GeeTest: the scan decides
alone when its peak leads the next one by 0.1 or more (the closest of the 40
led by 0.15), and the model's holes break the tie below that. On reCAPTCHA the
model decides every tile, so model size matters there. d1.3 had not been run on
reCAPTCHA yet (see section 12), and d1-2B still has not.

The open model runs behind `model/server.py`. It spoke Liquid's protocol for
these runs; it now speaks OpenRouter's Decisions API v1, like the client (see
the README). Rerun through v1, d1-2B again solved 40/40, the scan deciding
alone on 32 and with the model's box on 8. Getting it to run needed
`transformers` 5.19: 5.27 breaks the model's own code.

**First model outside the d1 family** (2026-12-18, through OpenRouter's
Decisions API v1, same 40 challenges): `typesafe/jev-1.14` solved 40/40,
returned a box on all 40 (agreeing with the scan on 14), median 0.75 s per
call, $4.1e-5 per call, $0.0016 in total. Most other providers on the
Decisions API do not serve `box`; the slider then decides by the scan alone,
which also solves these 40.

**reCAPTCHA with Jev** (2026-12-18, host, one IP, one solve at a time, no
proxy): **9/10 verified**, median 12.6 s per verified run, $1.8e-3 in total
($2.0e-4 per verified token), rounds 1-5; the miss was `grid_stalled`. Two
fixes came first. Jev rejects images under about 290 px on the short side
(256 px fails, 290 px passes), so the client now scales every image to at
least 300 px for Decisions v1 hosts; before that, 4 of 10 runs died on
"Invalid image dimensions" and the dynamic grids stalled. And Decisions v1
answers one box per question, so 4x4 grids use `positional` there instead of
`boxes`. Then capmonster's API (`/api/verify-recaptcha`) began answering this
IP with an anti-bot page instead of JSON after about 20 requests, although
Google had issued the tokens; the batch above was checked in page mode (a
browser on the demo page), which passed.

### 12. Decision models on OpenRouter, reCAPTCHA (2026-12-19)

25 reCAPTCHA solves per model in Docker, 10 at a time, each task on its own US
residential proxy port, every token checked on capmonster's demo page (page
mode: capmonster's API had started answering with an anti-bot page). All
through OpenRouter's Decisions API v1.

| Model | Verified | Median per verified run | Model cost per 1,000 verified | Failures |
|---|---|---|---|---|
| `cloudflare/clef-flash` | **24/25** | 23.7 s | $0.15 | 1 internal |
| `respan/span-02` | **23/25** | 24.6 s | $0.12 | 1 stalled, 1 out of rounds |
| `microsoft/microsoft-decision-1.1` | **22/25** | 25.8 s | $0.21 | 2 stalled, 1 out of rounds |
| `perplexity/pplx-decider-v1.2` | **21/25** | 48.9 s | $0.089 | 4 out of rounds |
| `perplexity/pplx-decider-flash-v1.2` | **20/25** | 24.5 s | $0.037 | 3 out of rounds, 1 stalled, 1 internal |
| `google/gemini-decision-2` | **20/25** | 18.0 s | $1.19 | 5 out of rounds |
| `baseten/joey-1` | **9/25** | 34.5 s | $0.37 | 15 out of rounds, 1 internal |

The rest ran after the residential plan hit its traffic limit, on 10 static
ISP proxies, each reused by 2 or 3 tasks:

| Model | Verified | Median per verified run | Model cost per 1,000 verified | Failures |
|---|---|---|---|---|
| `liquid/d1.3` | **25/25** | 25.4 s | $0.044 | none |
| `liquid/d1.3-ultra` | **25/25** | 29.3 s | $0.11 | none |
| `typesafe/jev-1.14` | **24/25** | 27.7 s | $0.33 | 1 no grid |
| `baseten/joey-1` | **12/25** | 35.5 s | $0.25 | 13 out of rounds |

`baseten/joey-1` ran on both: 9/25 residential, 12/25 ISP. Too few runs to
call the proxy type a factor.

`openai/gpt-6-luna-decisions` could not run: OpenRouter refuses images for it
("image moderation is not available on this endpoint"). No provider but
TypeSafe answers `box` questions. The `liquid/d1.3` batch that ran into the traffic limit is not counted.

**Three solver fixes came first**, found by running these models:

1. A dynamic 3x3 grid with too few tiles selected is refused by the widget on
   the page ("Please select all matching images."), with no request to the
   server. The solver only took a server request as an answer, read the
   silence as a frozen widget and ended the whole attempt (`grid_stalled`).
   90% of the stalls in the first batch were this.
2. A session Google kept serving 4x4 multi-image sequences to spent all 8
   rounds reloading them, because sequences were always reloaded. Now at most
   2 per attempt, then the sequence is answered.
3. Any other unanswered press ("Please also check the new images.", or a
   press dropped silently) also ended the attempt. Now an unanswered press
   takes a fresh challenge, and only an ignored reload ends the attempt.

Measured on `perplexity/pplx-decider-v1.2` across the fixes: 17/25, then
20/25, then 21/25, the last with no stalls. The `d1.3-ultra` 48/50 and Jev
9/10 above ran before these fixes.

Most remaining failures are out of rounds: each image of a multi-image
sequence counts as a full round, so a long sequence uses half the budget.

### 13. Offline reCAPTCHA 3x3, every image model on OpenRouter (2026-12-19)

Proxies kept running out, and the detection step only needs images, so this
run has none. 100 3x3 grids from the ETH reCAPTCHAv2 validation split
(CC-BY-4.0, `out/tmp/offline3x3.mjs build`, seeded), each through `solveTiles`
(positional, band re-asks on). Exact ground truth per tile.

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

Street-class and bridge tiles are kept out of street-target grids, and "Other"
out of all of them: the dataset has one label per tile, and the first build
scored cars on crosswalk tiles as mistakes (`liquid/d1.3` 66/100 there, 76/100
after). `cloudflare/clairic` refuses every question type but extraction. Whole
run cost $0.52.

## Latency breakdown of one solve (container, 2026-12-11)

| Step | Time |
|---|---|
| Open the browser tab and widget page | about 6 s |
| Page loaded → checkbox clicked | about 5 s (includes human-like mouse movement) |
| Checkbox clicked → challenge popup visible | 0.7–1.8 s |
| Popup visible → first tile clicked | 0.4–2.9 s (model call about 1.5 s plus mouse movement) |
| Verify pressed → token | about 0.7 s |

## What these numbers do not show

- **Accuracy in live runs:** there are no ground-truth labels. Only the offline
  grids in section 13 have them. The operator watched the runs
  and judged the model's picks correct; that is an observation, not a
  measurement. Rejections (including 0/26 first submits) are attributed to
  Google's judgement of the session, not to wrong answers.
- **One reCAPTCHA target.** The capmonster demo may be more lenient than a
  production site.
- **Small samples.** Batches of 10 to 50 are not a pass rate with a margin of error.
- **The checkbox-to-first-action pause** observed on screen is not fully
  explained yet. In a timed run the popup-to-first-click gap was 0.4–2.9 s,
  so the longer pause seen while watching is likely before the popup (page load
  and the mouse path to the checkbox). The investigation was paused.

## Cost summary, sections 1 to 11

| Setup | Tokens per solve | Cost per solve | Per 1,000 solves |
|---|---|---|---|
| d1.2, single rounds (offline) | 500–1,750 | $1e-5 to $3.5e-5 | $0.01–0.035 |
| d1.2, live solves | 1,900–6,400 | $4e-5 to $1.3e-4 | $0.04–0.13 |
| d1.3-ultra, live solves (final setup) | 1,000–3,400 | $4e-5 to $1.6e-4 | $0.04–0.16 |

Not included: residential proxy bandwidth, which is billed separately and is
likely the larger cost per solve, and the machine running the browsers. In
Docker, the container used about 160 MiB at idle.
