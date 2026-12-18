// The public surface of the GeeTest v4 folder.
//
// Two services share it, because they share the analyzer and a service may
// not import another service's folder:
//   - geetest-v4-slider: the live slide solve in a browser (service.ts)
//   - geetest-v4-slider-analysis: analysis of one puzzle image, no browser (slide-service.ts)
// The offline CLI also takes the analyzer hooks below.
//
// Limits:
//   - the analyzer's internals (texture.ts, annotate.ts beyond annotateSlide)
//     are not re-exported: only the names below are public

export { geetestV4Service, type GeetestInput } from './service.js';
export { geetestSlideService, type SlideInput } from './slide-service.js';

export {
  DEFAULT_INSTRUCTIONS,
  DEFAULT_TOLERANCE,
  analyseShapes,
  locateShapes,
  locateShapesFromSaved,
  type LocateResult,
  type SlideAnalysis,
  type SlideShape,
  type SlideVector
} from './analyze.js';

export { annotateSlide } from './annotate.js';
