// The GeeTest v4 slide solve loop.
//
// One attempt: take the challenge the widget loaded, fetch its background and
// piece images, find the hole (model boxes plus a texture scan along the
// piece's row, see analyze.ts), drag the slider by that
// distance, and read the widget's verdict. A failed attempt makes the widget
// load a new challenge, which the next attempt takes.
//
// Limits:
//   - slide only; any other captcha_type ends the run as no_grid
//   - the drag maps 1:1 to the piece: the piece and the slider button move
//     the same CSS distance in this widget (both run 0 to 220 px in a 300 px
//     track). Measured 20/20 accepted on gt4.geetest.com, 2026-12-18
//   - GeeTest's tolerance is a few px: drags 6 and 8 px off were rejected

import sharp from 'sharp';
import type { Page } from 'patchright';
import { humanClickBox, humanDrag, randomDelay } from '../../../../core/humanize.js';
import { addUsage, emptyUsage, type Usage } from '../../../../core/usage.js';
import { analyseShapes, locateShapes, type SlideAnalysis } from './analyze.js';
import type { Challenge, GeetestPage } from './page.js';

const STATIC = 'https://static.geetest.com/';
/** What the model is asked to box: the holes, whatever their shape. */
export const HOLE_INSTRUCTIONS = 'Every dark semi-transparent shape in this image.';

export interface SlideAttempt {
  attempt: number;
  captchaType: string;
  ypos: number;
  boxes: number;
  decidedBy: SlideAnalysis['decidedBy'] | null;
  scan: SlideAnalysis['scan'] | null;
  dx: number | null;
  result: 'success' | 'fail' | 'no_target' | 'no_verdict';
  modelMs: number | null;
  attemptMs: number;
}

export interface SlideSolveResult {
  outcome: 'success' | 'attempts_exhausted' | 'unsupported' | 'cancelled' | 'error';
  /** The widget's validate data as JSON, the token a site's backend checks. */
  validate: string | null;
  attempts: SlideAttempt[];
  usage: Usage;
  error?: string;
}

export async function solveSlide(options: {
  widget: GeetestPage;
  maxAttempts?: number;
  signal?: AbortSignal;
  pace?: number;
}): Promise<SlideSolveResult> {
  const { widget, signal } = options;
  const page = widget.page;
  const pace = options.pace ?? 1;
  const maxAttempts = options.maxAttempts ?? 3;
  const attempts: SlideAttempt[] = [];
  let usage = emptyUsage();

  try {
    // The first challenge loads with the page; the click only shows it.
    let challenge: Challenge = await widget.nextChallenge(15_000);
    const button = await page.locator('.geetest_btn_click').boundingBox();
    if (!button) throw new Error('the GeeTest button has no box');
    await humanClickBox(page, button, pace);

    for (let n = 1; n <= maxAttempts; n++) {
      if (signal?.aborted) return { outcome: 'cancelled', validate: null, attempts, usage };
      const started = Date.now();
      if (challenge.captchaType !== 'slide') {
        return { outcome: 'unsupported', validate: null, attempts, usage, error: 'captcha_type ' + challenge.captchaType };
      }

      const fetchImage = async (path: string): Promise<Buffer> =>
        Buffer.from(await (await page.request.get(STATIC + path)).body());
      const [bg, slice] = await Promise.all([fetchImage(challenge.bg), fetchImage(challenge.slice)]);
      await page.locator('.geetest_slice').waitFor({ state: 'visible', timeout: 10_000 });

      // The piece's offset inside the puzzle window, as drawn: ypos, plus the
      // sub-pixel offset the layout adds.
      const sliceTop = await page.evaluate(() => {
        const s = document.querySelector('.geetest_slice')!.getBoundingClientRect();
        const w = document.querySelector('.geetest_window')!.getBoundingClientRect();
        return s.top - w.top;
      });
      const piece = await sharp(slice).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const bgMeta = await sharp(bg).metadata();
      // The model reads a 2x image better; its boxes are fractions, so the
      // analysis still runs on the native background.
      const big = await sharp(bg)
        .resize((bgMeta.width ?? 300) * 2, (bgMeta.height ?? 200) * 2)
        .png()
        .toBuffer();
      const located = await locateShapes(big, { instructions: HOLE_INSTRUCTIONS });
      if (located.usage) usage = addUsage(usage, located.usage);
      const analysis = await analyseShapes(bg, located.boxes, {
        dpr: 1,
        verify: false,
        piece: {
          x: 0,
          y: Math.round(sliceTop),
          width: piece.info.width,
          height: piece.info.height,
          rgba: new Uint8Array(piece.data)
        }
      });

      const record: SlideAttempt = {
        attempt: n,
        captchaType: challenge.captchaType,
        ypos: challenge.ypos,
        boxes: located.boxes.length,
        decidedBy: analysis.decidedBy ?? null,
        scan: analysis.scan ?? null,
        dx: analysis.slide?.dxCssPx ?? null,
        result: 'no_target',
        modelMs: located.latencyMs,
        attemptMs: 0
      };
      attempts.push(record);

      const next = widget.nextChallenge(12_000).catch(() => null);
      let validate: Record<string, unknown> | null = null;
      if (analysis.slide) {
        const handle = await page.locator('.geetest_btn').boundingBox();
        if (!handle) throw new Error('the GeeTest slider has no box');
        await humanDrag(
          page,
          handle.x + handle.width / 2 + (Math.random() - 0.5) * 16,
          handle.y + handle.height / 2 + (Math.random() - 0.5) * 12,
          analysis.slide.dxCssPx,
          pace
        );
        const verdict = await widget.nextVerdict(8_000).catch(() => null);
        record.result = !verdict ? 'no_verdict' : verdict.result === 'success' ? 'success' : 'fail';
        validate = verdict?.seccode ?? null;
      } else {
        // No answer: ask for another challenge instead of guessing.
        const refresh = await page.locator('.geetest_refresh').boundingBox();
        if (refresh) await humanClickBox(page, refresh, pace);
      }
      record.attemptMs = Date.now() - started;

      if (record.result === 'success' && validate) {
        // What getValidate() would return: the seccode without its captcha_id,
        // which the site adds itself when it checks.
        const { captcha_id: _id, ...fields } = validate;
        void _id;
        return { outcome: 'success', validate: JSON.stringify(fields), attempts, usage };
      }
      const following = await next;
      if (!following) break;
      challenge = following;
      await randomDelay(600 * pace, 1100 * pace);
    }
    return { outcome: 'attempts_exhausted', validate: null, attempts, usage };
  } catch (err) {
    return {
      outcome: 'error',
      validate: null,
      attempts,
      usage,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 200)
    };
  }
}
