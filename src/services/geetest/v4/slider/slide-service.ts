// The GeeTest slide service: one puzzle image in, one slide vector out.
//
// The service owns the whole slide pipeline: it decodes the image, asks the
// model for the boxes, runs the local geometry and reports the drag distance
// as a token ("dx=110.2,dy=0.0"). It opens no browser and writes no record:
// the API and the CLI own those.
//
// Limits:
//   - the image is a base64 PNG or JPEG, as a data URL or bare base64;
//     anything else is an invalid_request
//   - a model failure propagates as the AppError core/model/decisions.ts threw
//   - "no target" is a fail, not an error: the challenge was attempted and
//     did not solve

import { z } from 'zod';
import type { Service, ServiceEnv, ServiceOutcome } from '../../../../core/contract.js';
import { AppError } from '../../../../core/errors.js';
import { emptyUsage, type Usage } from '../../../../core/usage.js';
import { analyseShapes, locateShapes } from './analyze.js';

export interface SlideInput {
  /** The puzzle image: a base64 PNG or JPEG, as a data URL or bare base64. */
  image: string;
  /** Device pixel ratio of the challenge image; 1 when unknown. */
  dpr?: number;
  /** Height-filter tolerance, as a fraction of the piece height. */
  tolerance?: number;
  /** Which IoU selects the target. Defaults to 'bboxIou'. */
  metric?: 'bboxIou' | 'alignedIou';
  /** What the model is asked to find. */
  instructions?: string;
  /** Run the local texture verification. Defaults to true. */
  verify?: boolean;
}

const slideInputSchema = z
  .object({
    image: z.string().min(1),
    dpr: z.number().positive().optional(),
    tolerance: z.number().min(0).optional(),
    metric: z.enum(['bboxIou', 'alignedIou']).optional(),
    instructions: z.string().optional(),
    verify: z.boolean().optional()
  })
  .strict();

const DATA_URL = /^data:image\/(png|jpeg);base64,(.*)$/;

/** Decodes a data URL or bare base64 PNG/JPEG into a buffer. */
function decodeImage(image: string): Buffer {
  const trimmed = image.trim();
  const match = DATA_URL.exec(trimmed);
  if (trimmed.startsWith('data:') && !match) {
    throw new AppError('invalid_request', 'image must be a base64 PNG or JPEG data URL');
  }
  const payload = (match ? match[2] : trimmed).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
    throw new AppError('invalid_request', 'image is not base64 data');
  }
  const buffer = Buffer.from(payload, 'base64');
  if (buffer.length === 0) throw new AppError('invalid_request', 'image is empty');
  const png =
    buffer.length > 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const jpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!png && !jpeg) throw new AppError('invalid_request', 'image must be a PNG or a JPEG');
  return buffer;
}

export const geetestSlideService: Service<SlideInput> = {
  id: 'geetest-v4-slider-analysis',
  kind: 'analyze',
  requires: { browser: false, model: true },
  input: slideInputSchema,
  async run(input: SlideInput, env: ServiceEnv): Promise<ServiceOutcome> {
    if (env.signal.aborted) throw new AppError('cancelled', 'the slide run was cancelled');
    const image = decodeImage(input.image);
    const located = await locateShapes(image, { instructions: input.instructions });
    const analysis = await analyseShapes(image, located.boxes, {
      dpr: input.dpr,
      tolerance: input.tolerance,
      metric: input.metric,
      verify: input.verify,
      usage: located.usage,
      latencyMs: located.latencyMs,
      source: located.source
    });

    // A saved payload made no call, so it carries no usage of its own.
    const usage: Usage =
      located.source === 'saved' ? emptyUsage() : (located.usage ?? emptyUsage());
    const slide = analysis.slide;
    // A known-piece analysis can set the slide from the texture scan alone.
    const solved = slide !== null;
    const detail: Record<string, unknown> = { ...analysis };

    return {
      status: solved ? 'success' : 'fail',
      token:
        solved && slide
          ? 'dx=' + slide.dxCssPx.toFixed(1) + ',dy=' + slide.dyCssPx.toFixed(1)
          : null,
      reason: solved ? undefined : 'slide_no_target',
      usage,
      detail
    };
  }
};
