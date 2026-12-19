// CLI for the slide analyzer.
//
//   node dist/apps/cli/slide.js --image out/corpus/geetest-01/slide-01-crop.png \
//     --boxes out/spike/slide_boxes.json --dpr 2
//
// --boxes skips the model call and reads the boxes from a saved JSON file, so
// the whole pipeline runs offline. Without it the analyzer makes one boxes
// request through the geetest-v4-slider-analysis service.
//
// stdout carries the analysis as one JSON object, the human summary goes to
// stderr, one JSONL record is appended under out/slide/ and an annotated copy
// of the image is written under out/slide/annotated/ (unless --no-annotate).
// The API key is never printed or written.

import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../../core/config.js';
import { noopProgress } from '../../core/contract.js';
import { appendRecord, runRecord } from '../../core/records.js';
import { emptyUsage, type Usage } from '../../core/usage.js';
import {
  DEFAULT_INSTRUCTIONS,
  DEFAULT_TOLERANCE,
  analyseShapes,
  annotateSlide,
  geetestSlideService,
  locateShapesFromSaved,
  type SlideAnalysis
} from '../../services/geetest/v4/slider/index.js';

interface Options {
  image: string;
  boxesFile: string | null;
  dpr: number;
  tolerance: number;
  metric: 'bboxIou' | 'alignedIou';
  instructions: string;
  out: string;
  annotate: string | null;
  verify: boolean;
}

function usage(): string {
  return [
    'usage: node dist/apps/cli/slide.js --image <path> [--boxes <json>] [--dpr <n>]',
    '         [--tolerance <f>] [--metric bboxIou|alignedIou]',
    '         [--instructions <text>] [--out <jsonl>]',
    '         [--annotate <dir> | --no-annotate] [--no-verify]'
  ].join('\n');
}

function fail(message: string): never {
  process.stderr.write('error: ' + message + '\n');
  process.stderr.write(usage() + '\n');
  process.exit(1);
}

function numberArg(name: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) fail(name + ' must be a number, got ' + raw);
  return value;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    image: '',
    boxesFile: null,
    dpr: 1,
    tolerance: DEFAULT_TOLERANCE,
    metric: 'bboxIou',
    instructions: DEFAULT_INSTRUCTIONS,
    out: path.join(config.outDir, 'slide', 'runs.jsonl'),
    annotate: path.join(config.outDir, 'slide', 'annotated'),
    verify: true
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = (): string => {
      const value = argv[++i];
      if (value === undefined) fail('missing value for ' + arg);
      return value;
    };
    if (arg === '--image') opts.image = next();
    else if (arg === '--boxes') opts.boxesFile = next();
    else if (arg === '--dpr') opts.dpr = numberArg('--dpr', next());
    else if (arg === '--tolerance') opts.tolerance = numberArg('--tolerance', next());
    else if (arg === '--metric') {
      const value = next();
      if (value !== 'bboxIou' && value !== 'alignedIou') {
        fail('--metric must be bboxIou or alignedIou');
      }
      opts.metric = value;
    }
    else if (arg === '--instructions') opts.instructions = next();
    else if (arg === '--out') opts.out = next();
    else if (arg === '--annotate') opts.annotate = next();
    else if (arg === '--no-annotate') opts.annotate = null;
    else if (arg === '--no-verify') opts.verify = false;
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write(usage() + '\n');
      process.exit(0);
    } else fail('unknown argument ' + arg);
  }

  if (!opts.image) fail('missing required --image');
  if (opts.dpr <= 0) fail('--dpr must be greater than zero');
  if (opts.tolerance < 0) fail('--tolerance must not be negative');
  return opts;
}

function readImage(file: string): Buffer {
  try {
    return readFileSync(file);
  } catch (err) {
    return fail('cannot read image ' + file + ': ' + (err instanceof Error ? err.message : String(err)));
  }
}

function readSaved(file: string): unknown {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (err) {
    return fail('cannot read boxes file ' + file + ': ' + (err instanceof Error ? err.message : String(err)));
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    return fail('boxes file ' + file + ' is not valid JSON: ' + (err instanceof Error ? err.message : String(err)));
  }
}

// The slide vector as the service reports it: the drag distance in CSS pixels.
function slideToken(result: SlideAnalysis): string | null {
  if (!result.slide) return null;
  return 'dx=' + result.slide.dxCssPx.toFixed(1) + ',dy=' + result.slide.dyCssPx.toFixed(1);
}

function summarise(result: SlideAnalysis, opts: Options, annotated: string | null): void {
  const lines: string[] = [];
  lines.push(
    'slide  image=' + opts.image + '  ' + result.image.width + 'x' + result.image.height +
      '  dpr=' + result.dpr + '  tolerance=' + result.tolerance + '  source=' + (result.source ?? 'n/a')
  );
  for (const shape of result.shapes) {
    const kind = shape.kind === 'piece' ? 'piece' : 'hole';
    const mark = shape.candidate ? '' : shape.rejected === 'height' ? '  rejected: height' : '';
    const score = shape.score
      ? '  aligned ' + shape.score.alignedIou.toFixed(3) + '  bbox ' + shape.score.bboxIou.toFixed(3)
      : '';
    lines.push(
      '  #' + shape.index + ' ' + kind + '  centre (' + shape.centre.x.toFixed(1) + ', ' +
        shape.centre.y.toFixed(1) + ')' + score + mark
    );
  }
  if (result.target && result.slide) {
    lines.push(
      'target  #' + result.target.index + '   runner-up ' +
        (result.runnerUp ? '#' + result.runnerUp.index : 'none') +
        '   margin ' + (result.margin === null ? 'n/a' : result.margin.toFixed(3)) +
        ' (' + result.decidingMetric + ')' +
        '   aligned margin ' + (result.alignedMargin === null ? 'n/a' : result.alignedMargin.toFixed(3))
    );
    lines.push(
      'slide   dx ' + result.slide.dxImagePx.toFixed(1) + ' px   dy ' + result.slide.dyImagePx.toFixed(1) +
        ' px   ->  dx ' + result.slide.dxCssPx.toFixed(1) + ' CSS px'
    );
  } else {
    const why = result.reason ?? 'no reason given';
    lines.push('target  none   ' + why);
    lines.push('slide   none   ' + why);
  }
  const verification = result.verification;
  if (verification) {
    const peak = verification.peak;
    let line = 'verify  ' + verification.verdict;
    if (peak) {
      line += '  peak ncc ' + peak.ncc.toFixed(3) + ' at (' + peak.dx + ', ' + peak.dy + ')';
    }
    if (verification.discrimination !== null) {
      line += '  discrimination ' + verification.discrimination.toFixed(3);
    }
    lines.push(line);
  }
  const usage = result.usage;
  lines.push(
    'usage   ' + (usage ? usage.inputTokens + ' tok   $' + usage.cost.toExponential(3) : 'no call') +
      '   ' + (result.latencyMs === null ? 'n/a' : result.latencyMs + ' ms')
  );
  if (annotated) lines.push('annotated ' + annotated);
  process.stderr.write(lines.join('\n') + '\n');
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const image = readImage(opts.image);

  let result: SlideAnalysis;
  let status: 'success' | 'fail';
  let token: string | null;
  let reason: string | undefined;
  let usage: Usage;
  let latencyMs: number;
  let detail: Record<string, unknown>;

  if (opts.boxesFile) {
    // Offline: the saved boxes replace the model call.
    const located = locateShapesFromSaved(readSaved(opts.boxesFile));
    result = await analyseShapes(image, located.boxes, {
      dpr: opts.dpr,
      tolerance: opts.tolerance,
      metric: opts.metric,
      verify: opts.verify,
      usage: located.usage,
      latencyMs: located.latencyMs,
      source: located.source
    });
    status = result.target && result.slide ? 'success' : 'fail';
    token = slideToken(result);
    reason = status === 'fail' ? 'slide_no_target' : undefined;
    usage = located.usage ?? emptyUsage();
    latencyMs = located.latencyMs ?? 0;
    detail = { ...result };
  } else {
    const outcome = await geetestSlideService.run(
      {
        image: image.toString('base64'),
        dpr: opts.dpr,
        tolerance: opts.tolerance,
        metric: opts.metric,
        instructions: opts.instructions,
        verify: opts.verify
      },
      {
        signal: new AbortController().signal,
        progress: noopProgress,
        workDir: opts.annotate ?? mkdtempSync(path.join(os.tmpdir(), 'captain-slide-')),
        config
      }
    );
    // The service reports the whole analysis as its detail.
    result = outcome.detail as unknown as SlideAnalysis;
    status = outcome.status === 'success' ? 'success' : 'fail';
    token = outcome.token ?? null;
    reason = outcome.reason;
    usage = outcome.usage;
    latencyMs = result.latencyMs ?? 0;
    detail = outcome.detail;
  }

  if (opts.annotate) mkdirSync(path.resolve(opts.annotate), { recursive: true });

  // Annotation is a debug aid: never let it fail the run.
  let annotated: string | null = null;
  if (opts.annotate) {
    const base = path.basename(opts.image).replace(/\.[^.]+$/, '');
    const target = path.join(opts.annotate, base + '-annotated.png');
    try {
      annotated = await annotateSlide({ image, result, outPath: target });
    } catch (err) {
      process.stderr.write(
        'warning: could not annotate ' + target + ': ' + (err instanceof Error ? err.message : String(err)) + '\n'
      );
    }
  }

  const payload: Record<string, unknown> = {
    image: opts.image,
    imageSize: result.image,
    dpr: result.dpr,
    tolerance: result.tolerance,
    shapes: result.shapes,
    piece: result.piece,
    target: result.target,
    runnerUp: result.runnerUp,
    decidingMetric: result.decidingMetric,
    margin: result.margin,
    alignedMargin: result.alignedMargin,
    bboxMargin: result.bboxMargin,
    slide: result.slide,
    verification: result.verification,
    reason: result.reason,
    usage: result.usage,
    latencyMs: result.latencyMs,
    source: result.source,
    annotated
  };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');

  appendRecord(
    opts.out,
    runRecord({
      service: 'geetest-v4-slider-analysis',
      status,
      reason,
      token,
      usage,
      latencyMs,
      detail,
      extra: { image: opts.image, annotated }
    })
  );
  summarise(result, opts, annotated);
}

await main().catch((err) => {
  process.stderr.write('error: ' + (err instanceof Error ? err.message : String(err)) + '\n');
  process.exit(1);
});
