// The public surface of the reCAPTCHA service.
//
// Everything a caller needs: the service itself, its input type, and the
// hooks the offline CLI uses to run the same solver without a widget.
//
// Limits:
//   - the internals (dom.ts, tiles.ts, solve.ts, page.ts, verify.ts) are not
//     re-exported: only the names below are public. The offline hooks are
//     published because the experiment CLIs run the same solver without a
//     widget or a browser.

export { recaptchaService, type RecaptchaInput } from './service.js';

export { solveTiles, categoryFromTarget, type TileSolveResult } from './tiles.js';
export { annotateResult } from './annotate.js';
export { type SolveOutcome, type SolveResult } from './solve.js';
export { type ReplayOptions, type ReplayResult } from './verify.js';

export type { GridSize, SolverMethod } from '../../../core/config.js';
export type { Criteria } from '../../../core/model/decisions.js';
