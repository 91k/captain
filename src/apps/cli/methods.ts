// Offline method harness: runs the recaptcha service's solver methods against
// a saved challenge image and prints comparable results.
//
//   node dist/apps/cli/methods.js --image out/smoke/montage.png --grid 3x3 \
//     --target "traffic light" --method positional
//
// stdout carries one JSON object per method run. The human-readable summary
// goes to stderr, so stdout stays parseable. Every run appends one JSONL
// record under out/methods/ and writes an annotated copy of the image with the
// marked tiles under out/methods/annotated/ (unless --no-annotate).
// The API key is never printed or written.
//
// Limits:
//   - it drives the service's solver on a saved image: no widget, no browser
//   - the harness ran the method; it cannot know whether the answer was right

import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config } from '../../core/config.js';
import { appendRecord, runRecord } from '../../core/records.js';
import {
  annotateResult,
  categoryFromTarget,
  solveTiles,
  type Criteria,
  type GridSize,
  type SolverMethod,
  type TileSolveResult
} from '../../services/recaptcha/v2/index.js';

const METHODS: SolverMethod[] = ['positional', 'perTile', 'ensemble', 'boxes'];

interface Options {
  image: string;
  grid: GridSize;
  target: string;
  method: SolverMethod | 'all';
  criteria?: Criteria;
  minOverlap?: number;
  out: string;
  annotate: string | null;
  fallback: boolean;
}

function usage(): string {
  return [
    'usage: node dist/apps/cli/methods.js --image <path> [--grid 3x3|4x4] --target <text>',
    '         [--method positional|perTile|ensemble|boxes|all] [--criteria <json>] [--min-overlap <f>]',
    '         [--out <jsonl path>] [--annotate <dir> | --no-annotate] [--no-fallback]'
  ].join('\n');
}

function fail(message: string): never {
  process.stderr.write('error: ' + message + '\n');
  process.stderr.write(usage() + '\n');
  process.exit(1);
}

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    image: '',
    grid: '3x3',
    target: '',
    method: 'all',
    out: path.join(config.outDir, 'methods', 'runs.jsonl'),
    annotate: path.join(config.outDir, 'methods', 'annotated'),
    fallback: true
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = (): string => {
      const value = argv[++i];
      if (value === undefined) fail('missing value for ' + arg);
      return value;
    };
    if (arg === '--image') opts.image = next();
    else if (arg === '--grid') opts.grid = next() as GridSize;
    else if (arg === '--target') opts.target = next();
    else if (arg === '--method') opts.method = next() as SolverMethod | 'all';
    else if (arg === '--criteria') opts.criteria = parseCriteria(next());
    else if (arg === '--min-overlap') {
      const value = Number(next());
      if (!Number.isFinite(value) || value < 0 || value > 1) fail('--min-overlap must be a fraction between 0 and 1');
      opts.minOverlap = value;
    }
    else if (arg === '--out') opts.out = next();
    else if (arg === '--annotate') opts.annotate = next();
    else if (arg === '--no-annotate') opts.annotate = null;
    else if (arg === '--no-fallback') opts.fallback = false;
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write(usage() + '\n');
      process.exit(0);
    } else fail('unknown argument ' + arg);
  }

  if (!opts.image) fail('missing required --image');
  if (opts.grid !== '3x3' && opts.grid !== '4x4') fail('--grid must be 3x3 or 4x4');
  if (!opts.target) fail('missing required --target');
  if (opts.method !== 'all' && !METHODS.includes(opts.method)) {
    fail('--method must be one of ' + METHODS.join(', ') + ' or all');
  }
  return opts;
}

function parseCriteria(raw: string): Criteria {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fail('--criteria must be a JSON object like {"true":"...","false":"..."}');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('--criteria must be a JSON object like {"true":"...","false":"..."}');
  }
  const obj = parsed as Record<string, unknown>;
  const t = obj.true;
  const f = obj.false;
  if (typeof t !== 'string' || typeof f !== 'string') {
    fail('--criteria must have string "true" and "false" keys');
  }
  return { true: t, false: f };
}

function readImage(file: string): Buffer {
  try {
    return readFileSync(file);
  } catch (err) {
    return fail('cannot read image ' + file + ': ' + (err instanceof Error ? err.message : String(err)));
  }
}

// One self-describing JSONL record per method run.
function recordFor(
  result: TileSolveResult,
  opts: Options,
  annotated: string | null
): Record<string, unknown> {
  // The harness ran the method; it cannot know whether the answer was right.
  return runRecord({
    service: 'recaptcha-v2',
    status: 'success',
    reason: null,
    token: null,
    usage: result.usage,
    latencyMs: result.latencyMs,
    detail: {
      grid: result.grid,
      target: result.target,
      category: categoryFromTarget(result.target),
      method: result.method,
      fallback: opts.fallback,
      decisions: result.decisions,
      band: result.band,
      requests: result.requests,
      chunks: result.chunks
    },
    extra: { image: opts.image, annotated }
  });
}

function printResult(result: TileSolveResult, opts: Options, annotated: string | null): void {
  const payload = {
    method: result.method,
    grid: result.grid,
    target: result.target,
    category: categoryFromTarget(result.target),
    image: opts.image,
    fallback: opts.fallback,
    decisions: result.decisions,
    usage: result.usage,
    latencyMs: result.latencyMs,
    band: result.band,
    requests: result.requests,
    chunks: result.chunks,
    annotated
  };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

function summarise(
  results: TileSolveResult[],
  opts: Options,
  annotated: (string | null)[]
): void {
  const lines: string[] = [];
  lines.push('summary  image=' + opts.image + '  grid=' + opts.grid + '  target=' + opts.target);
  lines.push('method      latency(ms)  tokens   cost        clicks  band  reasked');
  for (const result of results) {
    const clicks = result.decisions.filter((d) => d.click).length;
    lines.push(
      result.method.padEnd(12) +
        String(result.latencyMs).padStart(9) +
        String(result.usage.inputTokens).padStart(9) +
        result.usage.cost.toExponential(3).padStart(12) +
        String(clicks).padStart(8) +
        String(result.band.inBand.length).padStart(6) +
        String(result.band.reasked.length).padStart(9)
    );
  }
  if (!opts.fallback) {
    for (const result of results) {
      lines.push(
        result.method + ': band rule would re-ask ' + result.band.inBand.length + ' tile(s) (fallback disabled)'
      );
    }
  } else {
    for (const result of results) {
      lines.push(result.method + ': band re-asked ' + result.band.reasked.length + ' tile(s)');
    }
  }
  for (let i = 0; i < results.length; i++) {
    if (annotated[i]) lines.push('annotated: ' + annotated[i]);
  }
  process.stderr.write(lines.join('\n') + '\n');
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const image = readImage(opts.image);
  const methods: SolverMethod[] = opts.method === 'all' ? METHODS : [opts.method];
  const base = path.basename(opts.image).replace(/\.[^.]+$/, '');

  mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
  if (opts.annotate) mkdirSync(path.resolve(opts.annotate), { recursive: true });

  const results: TileSolveResult[] = [];
  const annotated: (string | null)[] = [];
  for (const method of methods) {
    let result: TileSolveResult;
    try {
      result = await solveTiles({
        image,
        grid: opts.grid,
        target: opts.target,
        method,
        criteria: opts.criteria,
        minOverlap: opts.minOverlap,
        fallback: opts.fallback
      });
    } catch (err) {
      process.stderr.write('error: ' + (err instanceof Error ? err.message : String(err)) + '\n');
      process.exit(1);
    }

    // Annotation is a debug aid: never let it fail the run.
    let annotatedPath: string | null = null;
    if (opts.annotate) {
      const target = path.join(opts.annotate, base + '-' + method + '.png');
      try {
        annotatedPath = await annotateResult({
          image,
          result,
          outPath: target,
          category: categoryFromTarget(result.target),
          fallbackEnabled: opts.fallback
        });
      } catch (err) {
        process.stderr.write(
          'warning: could not annotate ' + method + ': ' + (err instanceof Error ? err.message : String(err)) + '\n'
        );
      }
    }

    results.push(result);
    annotated.push(annotatedPath);
    printResult(result, opts, annotatedPath);
    appendRecord(opts.out, recordFor(result, opts, annotatedPath));
  }

  summarise(results, opts, annotated);
}

await main();
