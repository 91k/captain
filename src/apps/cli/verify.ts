// Replay one token into a target's own check and record the verdict.
//
//   node dist/apps/cli/verify.js --token-file <path> [--page <url>] [--endpoint <url>] \
//     [--out <jsonl>] [--headless] [--corrupt] [--timeout-ms <n>]
//
// stdout carries one JSON summary, the human-readable summary goes to stderr,
// and one self-describing JSONL record is appended per run. The token is read
// from the file into memory and never printed, never written and never put in
// an error message.

import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { noopProgress, type ServiceEnv } from '../../core/contract.js';
import { config, withConfig } from '../../core/config.js';
import { appendRecord, pageLabel, runRecord } from '../../core/records.js';
import { emptyUsage } from '../../core/usage.js';
import { recaptchaService, type ReplayResult } from '../../services/recaptcha/v2/index.js';

interface Options {
  tokenFile: string;
  page: string | null;
  endpoint: string | null;
  out: string;
  headless: boolean;
  corrupt: boolean;
  timeoutMs: number;
}

function usage(): string {
  return [
    'usage: node dist/apps/cli/verify.js --token-file <path> [--page <url>] [--endpoint <url>]',
    '         [--out <jsonl>] [--headless] [--corrupt] [--timeout-ms <n>]',
    '',
    '  --token-file  file holding the response token (read into memory only)',
    '  --page        page that hosts the target\'s own check',
    '  --endpoint    direct verification endpoint (wins over --page)',
    '  --out         JSONL file for the run record (default ' + config.replayOutDir + '/runs.jsonl)',
    '  --headless    run the browser headless (default: ' + (config.headless ? 'headless' : 'headed') + ')',
    '  --corrupt     send a corrupted token, as a negative control',
    '  --timeout-ms  total budget for the run (default ' + config.replayTimeoutMs + ')'
  ].join('\n');
}

function fail(message: string): never {
  process.stderr.write('error: ' + message + '\n');
  process.stderr.write(usage() + '\n');
  process.exit(1);
}

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    tokenFile: '',
    page: null,
    endpoint: null,
    out: path.join(config.replayOutDir, 'runs.jsonl'),
    headless: config.headless,
    corrupt: false,
    timeoutMs: config.replayTimeoutMs
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = (): string => {
      const value = argv[++i];
      if (value === undefined) fail('missing value for ' + arg);
      return value;
    };
    if (arg === '--token-file') opts.tokenFile = next();
    else if (arg === '--page') opts.page = next();
    else if (arg === '--endpoint') opts.endpoint = next();
    else if (arg === '--out') opts.out = next();
    else if (arg === '--headless') opts.headless = true;
    else if (arg === '--corrupt') opts.corrupt = true;
    else if (arg === '--timeout-ms') {
      const value = Number(next());
      if (!Number.isFinite(value) || value < 1) fail('--timeout-ms must be a positive number');
      opts.timeoutMs = value;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(usage() + '\n');
      process.exit(0);
    } else fail('unknown argument ' + arg);
  }

  if (!opts.tokenFile) fail('missing required --token-file');
  if (!opts.page && !opts.endpoint) fail('one of --page or --endpoint is required');
  return opts;
}

function summarise(result: ReplayResult, token: string): void {
  const lines: string[] = [];
  lines.push(
    'summary  mode=' +
      result.mode +
      '  ok=' +
      result.ok +
      '  status=' +
      (result.httpStatus === null ? 'none' : result.httpStatus) +
      '  elapsed=' +
      result.elapsedMs +
      'ms'
  );
  lines.push(
    'endpoint=' +
      (result.endpointHost === null ? 'none' : result.endpointHost + result.endpointPath) +
      '  pageConfirmed=' +
      (result.pageConfirmed === null ? 'n/a' : result.pageConfirmed) +
      '  corrupted=' +
      result.corrupted
  );
  if (result.responseBody !== null) lines.push('response: ' + result.responseBody);
  if (result.error) lines.push('error: ' + result.error);
  if (token) lines.push('token: ' + token.length + ' characters (not printed)');
  process.stderr.write(lines.join('\n') + '\n');
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const started = Date.now();

  // The token is read into memory and stays there.
  const token = readFileSync(opts.tokenFile, 'utf8').trim();

  const env: ServiceEnv = {
    signal: new AbortController().signal,
    progress: noopProgress,
    workDir: mkdtempSync(path.join(os.tmpdir(), 'captain-verify-')),
    config: withConfig({ headless: opts.headless, replayTimeoutMs: opts.timeoutMs })
  };

  const outcome = await recaptchaService.verify(
    {
      token,
      url: opts.page ?? undefined,
      endpoint: opts.endpoint ?? undefined,
      corrupt: opts.corrupt
    },
    env
  );

  const detail = outcome.detail as unknown as ReplayResult & {
    tokenLength: number;
    tokenSha256Prefix: string | null;
  };
  const record = runRecord({
    service: 'recaptcha-v2',
    status: outcome.ok ? 'success' : outcome.available ? 'fail' : 'error',
    reason: outcome.ok ? undefined : outcome.available ? 'verify_rejected' : 'verify_unavailable',
    token,
    usage: emptyUsage(),
    latencyMs: Date.now() - started,
    detail: outcome.detail,
    extra: { out: path.resolve(opts.out) }
  });
  appendRecord(opts.out, record);

  process.stdout.write(
    JSON.stringify(
      {
        ts: record.ts,
        mode: detail.mode,
        pageUrl: detail.mode === 'page' ? pageLabel(opts.page) : null,
        endpointHost: detail.endpointHost,
        endpointPath: detail.endpointPath,
        ok: outcome.ok,
        available: outcome.available,
        httpStatus: detail.httpStatus,
        responseBody: detail.responseBody,
        pageConfirmed: detail.pageConfirmed,
        corrupted: detail.corrupted,
        elapsedMs: detail.elapsedMs,
        error: detail.error,
        tokenLength: token.length,
        tokenSha256Prefix: detail.tokenSha256Prefix,
        out: path.resolve(opts.out)
      },
      null,
      2
    ) + '\n'
  );

  summarise(detail, token);

  if (!outcome.ok) process.exitCode = 1;
}

await main().catch((err) => {
  process.stderr.write('error: ' + (err instanceof Error ? err.message : String(err)) + '\n');
  process.exit(1);
});
