# captain — GeeTest v4 slide

Date: 2026-12-06
Author: George (udp.re), with Claude
Status: **analyzer built and verified** (offline and live) on three samples, with
two author labels. The verify-only texture check, the leftmost-piece guard and
the fail-closed rule are built; one live solve pass per sample is on disk. The
"21 px short" finding below was specific to one box set and is corrected in the
ledger.
Companion to `2026-12-06-captain-design.md`.

## Intent

Extend captain from reCAPTCHA v2 tile grids to GeeTest v4 slide challenges, using
the same hosted d1.2 decision model. The question for the article: does a
single-pass decision model solve a slide puzzle, and what does the matching step
actually cost in accuracy, latency and money?

## What is already measured

From one screenshot (`out/corpus/geetest-01/`, geometry via
`scripts/slide_probe.cjs`):

- Puzzle image 604x402 at (41, 126) in a 688x776 screenshot; slider button
  centred at (122, 595).
- One decisions pass, `boxes` for "Every heart shape in this image.": 1417 ms,
  665 input tokens, $1.33e-05, four boxes with `found` 0.95-1.0 and
  `confidence` 0.985-1.0. `boxes` works on this image; it failed on the
  reCAPTCHA montage. That is a property of the image, not the question type.
- One piece (light, raised) and three holes (dark), all hearts, all within 2% of
  the piece's area.

## The core problem

**Which hole is the right one.** Every candidate is the same class, the same
size and nearly the same aspect, so the discriminating information is rotation
and fine contour detail. Measured with a naive bounding-box-normalised IoU:

| Hole | IoU with piece | Best over rotation | Aspect distance |
|---|---|---|---|
| top middle | 0.679 | 0.700 at 15 deg | 0.069 |
| bottom | 0.840 | 0.845 at 5 deg | 0.015 |
| top right | **0.857** | 0.857 at 0 deg | 0.043 |

The top two are 0.017 apart, and the two features disagree: IoU prefers the
top-right hole, aspect prefers the bottom one. The label (S0) says the top-right
heart is correct, so the naive IoU happened to be right — by a margin too thin
to trust, and with a feature that would have picked the wrong hole.

## Second sample — triangles on a busy background (M)

Screenshot already cropped to the puzzle image, 603x392; DPR assumed 2. One live
boxes pass: 636 tokens, $1.272e-05, 2759 ms.

- Six boxes came back for four triangles: a 320x101 strip (aspectDiff 2.14), the
  real piece, a background rectangle classified as a second piece, and three
  plausible holes.
- Height filter rejected three; target **#3**, the middle triangle, margin
  **0.230** on bbox IoU, `alignedMargin` **-0.048** (the metrics disagree again).
- Slide vector from the boxes: dx 249.6 px, dy -9.1 px (124.8 / -4.56 CSS px).
- No author label for this sample.

**Independent check (M).** The piece is a cut-out of the background at the target
position, so masked normalised cross-correlation of the piece interior against
the rest of the crop should peak at the real hole. It peaks at dx 271, dy -6 with
**0.9778** — the middle triangle — against 0.648 for the right-hand triangle and
below zero for the bottom one. Half-maximum width is about 24 px, so the peak is
sharp.

Two consequences:

1. **The pick is right, the distance is short.** The boxes imply dx 249.6; the
   texture peak is at 271. That is about 21 image px, roughly 10.5 CSS px of drag
   error at DPR 2. Whether it passes depends on GeeTest's tolerance.
2. **Shape could not have decided this sample.** The middle and bottom holes both
   point the same way as the piece and are the same size (piece triangle 100x110
   px, angles 62/58/60). Only the background showing through separates them.

Control on the labelled heart sample: the same method gives 0.8328 on the correct
heart and 0.8318 on a decoy — a tie, because that piece's interior is almost the
background colour. Texture verification works on textured backgrounds only.

## Third sample — triangles on a smooth background (M)

Full widget, 606x612; puzzle box 603x402 at (3,92); slider button centre
(84,561). Measured locally from pixel masks, no API call: all four shapes are
the same equilateral triangle (sides 111-114 px, angles 59-61 deg).

| Hole | dy from piece | dx | Mask IoU vs piece | Best over rotation |
|---|---|---|---|---|
| middle | +1.0 | +222.0 | **0.976** | 0.965 at 0 deg |
| bottom | +178.1 | +185.8 | 0.969 | 0.964 at 0 deg |
| right | -5.9 | +397.0 | 0.732 | 0.951 at -15 deg |

Analyzer on those exact boxes (offline): target = middle, margin **0.337** on
bbox IoU, slide dx 222.0 px (111.0 CSS px). Three consequences:

1. **The height filter is the whole decision.** Without it bbox IoU picks the
   bottom decoy, 0.984 against 0.980 — a margin of 0.004.
2. **Aligned IoU picks the wrong hole** (the rotated right-hand decoy, 0.736
   against 0.521), giving a slide distance of 403.5 px instead of 222.0. Second
   independent confirmation that rotation normalisation destroys the cue, this
   time without model noise.
3. **Texture correlation is useless here**: 0.8655 against a 0.8602 near-tie,
   with the top peak 28 px off the shape-derived answer.

**Live model pass, three calls (M).** All three returned 4 clean boxes
(`found` 0.915-0.997, `confidence` 0.98-0.995), 636 tokens and $1.272e-05 each,
991-1990 ms, and all three picked **#2, the labelled middle triangle**. Slide dx
218.4-221.4 px against 222.0 px from exact geometry — at most 3.6 px (1.8 CSS px)
short, against 21 px on sample 2. The bbox-IoU margin moved 0.116-0.224 between
identical calls because the piece's box width moved 109 -> 115 px: the decision
is stable, the confidence is not. The verify-only check returned `flat` on all
three and left the slide vector untouched.

## Failure mode: the wrong shape chosen as the piece (M)

Second live run on sample 2, 2026-12-06. The model returned six boxes, one of
them a 221x115 box over the bright pink highlight. `src/slide.ts` picks the piece
as the shape with the largest (core luma - background luma); that box scored 77
against the real piece's 64, so it won. The real piece was then treated as a
hole, the target became #0, and the pipeline emitted **dx -329.45 px** with
`reason: null` and no error.

- The verify-only check returned `unavailable` (0 outline pixels in the wrong
  rectangle) rather than a false confirmation.
- A negative slide distance is impossible on a real widget: the piece sits at the
  left and the drag goes right. The pipeline should fail closed.
- Candidate guards, none built: refuse a target left of the piece; prefer the
  leftmost piece candidate; ignore boxes whose aspect is far from 1 when choosing
  the piece.

Sample 3 now has six live runs, all correct, dx 217.78-221.63 px against 222.0 px
from exact geometry.

**Guard built (decided with the author, implemented and verified).** The piece is
the **leftmost** shape that passes the luminance test, with the luminance gap
only breaking ties, and the pipeline **fails closed** when the best candidate is
not to the right of the piece: no target, no slide vector, a stated reason, exit
0. Verified here: samples 1-3 unchanged, the failing box set now resolves to
target #3 at dx 265.9 px, and a synthetic backwards case returns no target and no
slide.

**Solve pass, one live call per image (M).** All three pick the right target:
sample 1 #3 (labelled) dx 375.58 px, sample 2 #3 dx 268.45 px with the texture
check confirming (peak 267), sample 3 #2 (labelled) dx 220.41 px. Overlays in
`out/corpus/geetest-0X/annotated/solve-1/`.

## Phases, each with a gate

**S0 — Ground truth.** Get the correct hole for the existing screenshot, then
more labelled challenges.
- *Gate:* at least one labelled challenge, ideally ten or more. Until then every
  method comparison is agreement, not accuracy.
- *Status:* **met with n=1.** The correct target in the existing screenshot is the
  top-right heart. One label is enough to check a method, not to choose between
  methods.

**S1 — Silhouette and alignment.** Extract cleaner silhouettes (the piece's
outline and drop shadow inflate its box) and compare them after centroid,
principal-axis and area alignment instead of bounding-box normalisation. Add
landmark features: the cleft-to-tip vector and the widest-point width.
- **Hard filter first: horizontal alignment.** The slider moves in x only, so a
  candidate hole must sit at the piece's height. On the labelled sample this
  removes the closest wrong candidate and lifts the margin from 0.017 to 0.178,
  and the pick matches the label. The tolerance needs a principled value.
- *Gate:* a score that separates the correct hole from the runner-up by a stated
  margin on labelled data, or a written reason it cannot.
- *Status:* **met on n=1, with a correction to the plan.** Principal-axis
  alignment is the wrong normalisation for this task: it ranks the
  height-rejected hole (0.796) above the correct one (0.783), because normalising
  rotation removes the cue that separates same-shape distractors. Bounding-box
  IoU ranks the correct hole first (0.857 against 0.840). The analyzer decides on
  bbox IoU by default and reports both separations. Margin on the labelled sample:
  0.168-0.178 with the height filter, 0.017 without it. The piece's inflated
  silhouette (outline and drop shadow) is still unaddressed.
- *Second sample:* correct pick (margin 0.230, confirmed by texture
  correlation), but shape is ambiguous by construction — two holes share the
  piece's orientation and size — and the box-derived distance is about 21 px
  short of the texture peak.
- *Third sample (exact local boxes, no model call):* correct pick with margin
  0.337, and the height filter alone carries it (0.004 without). Aligned IoU
  picks a rotated decoy. So the metric choice is now supported on two samples
  with known geometry, not one.

**S2 — Model match pass.** Build a match sheet (piece beside each candidate,
one row per pair) and ask one `noul` per row in a single request: "do these two
shapes have the same outline?".
- *Gate:* measured agreement with the S0 labels, and a comparison against S1.

**S2a — Local texture verification (decided, building).** Masked NCC of the
piece interior against the crop: no tokens, no request, seconds of CPU.
**Scope, decided with the author: verify only.** It reports whether the
correlation peak agrees with the chosen target; it must never change the target,
the margin or the slide distance. The +21 px correction it would have made on
sample 2 is therefore reported as a discrepancy, not applied.
- *Gate:* on the three samples it returns "confirms" where the correlation is
  sharp and agrees, "flat" where it ties (samples 1 and 3), and the slide vector
  is byte-identical to the unverified output in all three.
- *Status:* **built and accepted.** `src/slideVerify.ts`, wired into the
  analysis, the CLI (`--no-verify`) and the overlay. Re-run and reviewed here:
  verdicts `flat` / `confirms` / `flat` on samples 1-3, targets and margins
  unchanged, slide vectors byte-identical before and after. Exercised on three
  live runs of sample 3 as well: `flat`, discrimination 0.0053.
- *Known weakness:* sample 2 clears the discrimination threshold by 0.016
  (0.066 against 0.05), and the runner-up it is compared against is the shoulder
  of the same ridge, not a decoy. The threshold is fitted to the only textured
  sample there is.

**S3 — Decision and fallback policy.** Pick the method from labels. If the
margin stays thin, define an explicit policy: try the top candidate, and on
rejection try the next, with a stated attempt budget.
- *Gate:* a method plus a fallback rule, with numbers.

**S4 — Driver.** Slider drag with humanised motion. Distance is the target
centre minus the piece centre in image pixels, divided by the device pixel ratio
before it becomes a pointer movement. Verify from the widget's own response.
- *Gate:* one accepted slide on a live target.

**S5 — Measurement run.** Pass rate, attempts per pass, latency, cost.

## Cost

The boxes pass is 665 tokens and $1.33e-05 at 1.4 s. A match-sheet pass should
be a similar size, so roughly $3e-05 per solve, about $0.03 per 1,000. Inference
cost is not a constraint here either; accuracy and ground truth are.

## Decisions taken

- **No live target for now.** Verification and labels come from saved screenshots
  and from the author. The reCAPTCHA target policy is unchanged.
- **First slice is the analyzer only**: image in, shapes plus match plus slide
  vector plus annotated overlay out. No browser, no driver.
- **Texture correlation is verification only (decided).** It flags a doubtful
  pick and never changes the slide distance; the box-derived distance stays
  authoritative. Rationale: it is decisive on one textured sample and flat on
  two, so applying it would move the distance in a minority of cases and on the
  strength of a single sample.
- **Third sample label: the middle triangle** (user-confirmed), matching the
  measurement. Labelled samples: 2, both picks correct.
- **No live target, reaffirmed 2026-12-06.** The S4 driver is rehearsed offline
  against saved screenshots, so S4's gate (one accepted slide on a live target)
  stays unmet by choice. `scripts/slide_probe.cjs` already recovers the puzzle
  box and the slider button from a screenshot, which is enough to rehearse a drag
  without a live widget.

## Open questions

1. ~~Which hole was correct in the existing screenshot?~~ **Answered: top-right.**
2. ~~May we use a live GeeTest target?~~ **Answered: no, not for now.**
3. Is the piece always rendered inside the image, or is it sometimes attached to
   the slider?
4. Does the number of distractor holes vary, and do the distractors ever differ
   in class rather than only in rotation and size?
5. Is slide support part of the same article, or a separate write-up?
6. What is GeeTest's acceptance tolerance on the slide distance? Two samples of
   the same image differ by 1.8 px, and that may or may not matter.
7. Does averaging boxes over repeats tighten the slide distance, given that the
   boxes pass is nearly reproducible?
8. Is the piece rendered exactly 1:1 with its hole? The texture peak supports it
   on one sample; a scale variant was not tested.
9. How often do distractors share the piece's orientation and size? On sample 2
   two of three did, which makes shape matching ambiguous by construction.
10. ~~Should the analyzer refine the offset with local texture correlation?~~
   **Answered: no — verification only.** The offset stays box-derived; see the
   decision in "Decisions taken". Whether a sharp correlation should ever be
   allowed to correct the offset is a later question, once more textured samples
   exist.
11. Is the horizontal-alignment constraint safe on every GeeTest render? It is
   now the sole discriminator on sample 3, so a challenge that places the target
   off the piece's row would be unsolvable by this pipeline.
12. Is 0.05 the right discrimination threshold? Sample 2 passes with 0.066 and
   would fail at 0.07. More textured samples are the only way to settle it.
13. ~~Which guard should the analyzer use against a misclassified piece?~~
   **Answered: prefer the leftmost piece candidate and fail closed on a
   leftward target.** Built and verified; see the failure-mode section.
14. Does averaging the boxes over repeats tighten the margin? The margin moved
   0.116-0.224 across three identical calls on sample 3 while the target never
   changed, so a single-call margin should not be reported as a property of the
   method.

## Non-goals

- GeeTest rotate, click, drag and space variants; invisible and enterprise modes.
- Any work before S0 produces labels.
