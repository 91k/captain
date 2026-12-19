# jepasolver — design

> **Superseded** by `2026-12-06-captain-design.md`. Kept for history: the model,
> browser, target, solver and deliverable decisions in this document have all
> been replaced. Do not build from this file.

Date: 2026-12-06
Author: George (udp.re), with Claude

## Intent

Experiment + article for udp.re: can a cheap, non-generative "decision model"
(Liquid d1-2B) solve reCAPTCHA v2 image challenges end-to-end, in a real
browser, on public solver-vendor demo pages?

"JEPA hypothesis" (author's framing): a model that answers in one forward pass
with typed, calibrated outputs — no token generation — is enough to beat
reCAPTCHA v2's image layer, at near-zero cost. Note: the d1 model card does not
claim a JEPA architecture; the article should state the hypothesis in terms of
the property (single-pass typed decisions), not the label.

## Goals

- End-to-end pass rate on live demo widgets, per grid type.
- Per-tile decision log (probabilities, clicks) for every challenge, so
  accuracy and thresholds can be analyzed offline afterwards.
- Latency per decision and per challenge, on the author's Mac (M3, 18 GB).
- Images saved to disk so later re-runs (other thresholds, other models) never
  touch the demos again.

## Non-goals

- A solving service, API, or reusable library for third parties.
- Audio-challenge path.
- Training or fine-tuning anything.
- Hosted inference (OpenRouter `liquid/d1.2`). Its cost is quoted in the
  article from published pricing, not measured.

## Anti-goals

- Browser fingerprint / stealth evasion. Real headed Chrome, default profile
  behavior, no stealth plugins. The experiment isolates the vision layer; if
  Google's risk engine fails us regardless, that is a finding, not a bug.
- Hammering the demo sites. Low volume, paced runs (see constraints).

## Constraints

- Targets: public vendor demos only, e.g.
  - https://capmonster.cloud/en/demo/recaptcha-v2/
  - https://solvecaptcha.com/demo/recaptcha-v2
  Both render the widget client-side; a real browser is required.
- Volume: default 50 attempts per demo per run, ≥10 s between attempts.
- Local inference only: `LiquidAI/d1-2B` via transformers (`>=5.19`,
  `trust_remote_code=True`, `system_one` / `system_one_batch`), device `mps`,
  bf16.
- Python, single project, minimal deps: playwright, transformers, torch,
  torchvision, pillow.

## Approaches considered

1. **Per-tile `noul` (P(yes) per tile) + threshold** — chosen for 3×3 static
   and 3×3 dynamic. Calibratable, maps cleanly to clicks; dynamic grids only
   re-ask replaced tiles.
2. **Whole-grid `choice` (`multiple: true`, criteria tile_1..tile_n)** — logged
   as a comparison row only (not used to click). Cheaper, likely weaker at
   spatial indexing.
3. **`boxes` on full 4×4 image → cells overlapped** — chosen for 4×4. Per-tile
   noul handles "where in one photo" poorly.

Hosting: local chosen over OpenRouter (OpenRouter's Decisions API lists only
noul/choice/score; local exposes all types, free, M3 fits a 2B model easily).

## How it works

1. Playwright launches headed Chrome (`channel="chrome"`), opens a demo URL,
   clicks the checkbox in the anchor iframe.
2. If a challenge appears in the bframe: read target text, detect grid type
   (3×3 / 4×4 / dynamic), fetch the challenge image (from the img `src` at
   native resolution, fallback: element screenshot), slice into tiles.
3. Solver:
   - 3×3: `noul` per tile, batched; click tiles with P ≥ threshold.
     Dynamic: after clicks, wait for replaced tiles, re-ask only those, repeat
     until none selected.
   - 4×4: `boxes` on the full image for the target; click cells whose overlap
     with any box ≥ min-overlap fraction.
   - Also run approach 2 (`choice`) and log it, no clicks.
4. Click verify. Loop through extra rounds if Google serves another challenge
   (cap rounds, e.g. 5).
5. Outcome: checkbox state (`aria-checked="true"`) + the demo's own "Check"
   result where the page exposes one.
6. Append one JSONL record per attempt: demo, timestamps, rounds, per round
   {target, grid type, image path, per-tile probs, boxes, choice output,
   clicked cells, latency}, final outcome, error if any.

## Outcome accounting (Claude's call)

Each attempt ends in exactly one of: `pass_no_challenge`, `pass_solved`,
`fail_solved` (rounds exhausted or Google rejects), `blocked` ("try again
later"), `expired`, `error`. Headline "vision pass rate" =
`pass_solved / (pass_solved + fail_solved)`; the others are reported as counts,
never folded in.

## Blocking (Claude's call)

First `blocked` outcome stops the run for that demo (logged, no retry). Rerun
manually later, optionally with longer pacing.

## Report

A small script reads the JSONL and prints: pass rate per demo and grid type,
rounds per pass, latency p50/p95, threshold sweep over the saved probabilities
(offline). Ground-truth tile labels for accuracy are hand-labeled later on a
sample of saved images — out of scope for v1 tooling beyond storing images.

## Left to the builder

- Exact selectors for iframes / tiles / target text (inspect live DOM).
- Prompt wording for the `noul` instructions/criteria.
- Default threshold (start 0.5) and min-overlap (start 0.2).
- File layout: aim for one solver module, one runner script, one report script.
