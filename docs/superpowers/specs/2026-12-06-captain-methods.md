# captain — method experiments

Date: 2026-12-06
Author: George (udp.re), with Claude
Companion to: `2026-12-06-captain-design.md` (this prepares Phase 2)

## Why this exists

The design spec picked positional `noul` on the strength of one synthetic
montage, one sample per method, and no ground-truth labels. Two things have
changed since: the endpoint turned out to be nondeterministic, and the harness
now exists. This document sequences the cheap experiments that decide the method
*before* corpus capture, and states what each one is allowed to conclude.

## What is settled and what is not

Settled by measurement (see the design spec's Evidence section):

- The API shape works: one image, up to 128 named questions, `noul` returns a
  probability of yes, images are billed once per request.
- On the smoke montage, positional answers are tile-aligned and separate cleanly
  (0.94-0.98 against 0.11-0.22).
- `boxes` fails on a cluttered grid and stays a diagnostic only.
- Per-tile is 9 requests but only ~1.5 s wall clock at concurrency 3, so the
  latency argument against it is weaker than the first round suggested.

Not settled:

- Whether positional indexing follows the *content* of a tile or merely its
  *position* in the grid.
- Whether visible grid lines change the answers.
- How many repeats a threshold decision needs given the endpoint's variance.
- Whether the ensemble's inverted negative framing is a valid complement.
- Accuracy of any method on real reCAPTCHA grids. That needs labels (E6).

## Harness

```
npm run build
node dist/methods.js --image out/smoke/montage.png --grid 3x3 \
  --target "traffic light" --method positional --no-fallback
```

`--method all` runs every method against the same image; `--no-fallback`
disables the band re-ask so a method's own probabilities stay comparable;
`--criteria` supplies a `{true,false}` pair; `--out` redirects the JSONL log.
Every run appends a self-describing record (method, category, decisions with both
`p` and `pMethod`, band, requests, usage, latency). `out/methods/runs.jsonl`
currently holds disposable records from harness testing.

All experiments run against saved images. No live widget, no demo site. The API
key must be the rotated one (see the design spec's key status).

Every result from these experiments goes into the article ledger
(`docs/superpowers/notes/article-ledger.md`), with the conditions of the run and
the measured / derived / vendor-claimed tag. The ledger is append-only and is
not committed.

## Experiments, cheapest first

### E1 — Does positional indexing follow content or position?

- **Question:** when the same photo moves to a different tile, does its
  probability move with it?
- **How:** build two montages from the nine smoke tiles with sharp: (a) the
  original arrangement, (b) a rotation or shuffle. Run positional on both with
  `--no-fallback`. Compare `p` per *photo*, not per position. Then build a
  third montage with the same photo pasted in two positions (for example 1_1 and
  3_3) and check the two probabilities agree.
- **Cost:** ~3 requests, well under $1e-04.
- **Decides:** whether positional is usable at all for 3x3.
- **Stop rule:** if probabilities track position rather than content, positional
  is dead for 3x3, `perTile` becomes the primary method, and the design spec's
  solver-core section is rewritten. If the duplicated photo gets two very
  different probabilities, positional has a position bias that must be measured
  before any threshold is tuned.

### E2 — Do grid lines change positional answers?

- **Question:** the first-round montage had no tile borders; a real crop may.
- **How:** draw 2 px grid lines on the montage, re-run positional, and report the
  mean absolute change per tile against the no-line run.
- **Cost:** 1-2 requests.
- **Decides:** whether "crop the grid element only, no borders" is sufficient or
  whether the crop must strip the widget's overlay lines.
- **Stop rule:** a mean shift above ~0.05 on clear tiles means the crop rule in
  the design spec needs revising.

### E3 — Variance and the repeat budget

- **Question:** how many repeats does a threshold decision need to be stable?
- **How:** repeat the identical request 10 times per method, then per tile report
  mean, standard deviation, and the fraction of repeats that would flip a click
  decision at 0.5. Derive the smallest repeat count where a tile within 0.1 of a
  threshold flips in under 5% of repeats.
- **Cost:** ~30 requests, ~$5e-04.
- **Decides:** whether production solves with a single call, an ensemble, or
  `k` repeats averaged — and what Phase 2 must report alongside precision and
  recall.
- **Stop rule:** if no repeat count under 5 stabilises the ambiguous tiles, the
  band rule is doing the work and the fallback path becomes mandatory rather
  than optional.

### E4 — Is `1 - p_neg` a valid complement?

- **Question:** the ensemble inverts the negative framing's probability before
  averaging. Is that justified?
- **How:** compare, per tile, `p_pos`, `p_neg`, and `1 - p_neg` across repeats.
  If the negative framing is a true complement, `p_pos + p_neg` sits near 1.
  Report the mean deviation and where it concentrates.
- **Cost:** reuses E3's ensemble repeats.
- **Decides:** whether the ensemble averages probabilities, or should instead
  treat the negative framing as a separate vote.
- **Stop rule:** a systematic deviation means the ensemble is measuring framing
  bias, not confidence, and must not be used as a threshold input until fixed.

### E5 — Band routing: how often does the fallback fire, and does it help?

- **Question:** the band rule costs one extra request per ambiguous tile.
- **How:** across every image used in E1-E4, record how many tiles land in
  0.35-0.65 per grid, and whether the single-tile re-ask agrees with the
  positional value or contradicts it.
- **Cost:** incidental to the runs above.
- **Decides:** whether the band stays at 0.35/0.65, and whether the fallback is
  worth its latency.
- **Note:** agreement is not correctness. Only labels settle that.
- **First data point (2026-12-06):** on a real 4x4 grid, positional put 4 of 16
  tiles in the band and per-tile put none, so the fallback rate differs sharply by
  method. Three of positional's four band tiles were clear negatives that the
  re-ask pushed down to 0.03-0.16. See the article ledger for the full run.

### E6 — Real grids and labels (the only accuracy answer)

- **Question:** what is the per-tile precision, recall and exact-match rate of
  each method on real reCAPTCHA v2 grids?
- **How:** needs Phase 1 corpus capture and hand labels. Then run every method
  over the labelled set and compare A (`boxes`), B (positional), C (per-tile),
  B+ (ensemble), and B+fallback.
- **Cost:** dominated by capture and labelling, not inference.
- **Decides:** the shipped method and the threshold. Nothing before E6 may be
  described as an accuracy result.

## Order and gates

1. E1, then E2. Gate: positional indexing is real, or positional is dropped.
2. E3, then E4. Gate: a repeat budget and an ensemble rule exist, or the ensemble
   is dropped.
3. E5, using the runs above. Gate: band thresholds and fallback policy survive.
4. Only then Phase 1 capture and E6.

If E1 kills positional, steps 2-3 still run — they apply to `perTile` too.

## Build items this implies

- A small sharp-based builder for permuted, duplicated and grid-lined montages
  (E1, E2). Keep it under `out/` or a `scripts/` directory; it is experiment
  tooling, not product code.
- Done: the harness writes an annotated copy of the image per method under
  `out/methods/annotated/` (green click, red skip, dashed fallback re-ask, with
  both probabilities and a usage legend), so a run can be inspected by eye.
- A crop-and-normalise step for real captures. `scripts/grid_probe.cjs` already
  locates page chrome and the 4 px tile separators in a screenshot; the harness
  must crop to the photo box and downscale to a fixed size before calling the
  API, and E2 must decide whether the separators stay in the crop or are painted
  out.
- `--repeat <n>` in `src/methods.ts` with per-tile mean, standard deviation and
  flip rate in the output and the JSONL record (E3).
- `--labels <json>` in `src/methods.ts` so per-tile precision, recall and
  challenge-level exact match can be computed offline (E6).

## Non-goals

- No live widget, no demo site, no browser work.
- No threshold tuning before labels exist.
- No claim about pass rates; those come from Phase 6 with server-side verification.
