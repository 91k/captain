// Tests for core/stats.ts: the counts a run record set produces, and the
// reader that survives a malformed line or a file that cannot be opened.
//
// No network, no browser, no timers: temporary files live under os.tmpdir()
// and are removed when the test ends.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { computeStats, readRecords } from './stats.js';

interface RecordInput {
  service?: string;
  status?: string;
  reason?: string | null;
  latencyMs?: number;
  cost?: number;
  detail?: Record<string, unknown>;
}

function record(input: RecordInput): Record<string, unknown> {
  return {
    ts: '2026-12-07T00:00:00.000Z',
    service: input.service ?? 'recaptcha-v2',
    status: input.status ?? 'success',
    reason: input.reason ?? null,
    latencyMs: input.latencyMs ?? 0,
    usage: { requests: 1, inputTokens: 100, cost: input.cost ?? 0 },
    ...(input.detail ? { detail: input.detail } : {})
  };
}

test('a mixed set of records is grouped by service, domain and grid', () => {
  const records = [
    record({
      service: 'recaptcha-v2',
      status: 'success',
      cost: 0.001,
      latencyMs: 100,
      detail: { domain: 'capmonster.cloud', rounds: [{ grid: '3x3' }, { grid: '3x3' }, { grid: '4x4' }] }
    }),
    record({
      service: 'recaptcha-v2',
      status: 'fail',
      reason: 'rounds_exhausted',
      cost: 0.002,
      latencyMs: 200,
      detail: { domain: 'capmonster.cloud', rounds: [{ grid: '3x3' }] }
    }),
    record({
      service: 'recaptcha-v2',
      status: 'error',
      reason: 'model_unavailable',
      cost: 0.003,
      latencyMs: 300,
      detail: { domain: 'other.example', rounds: [{ grid: '4x4' }] }
    }),
    record({
      service: 'geetest-v4-slider-analysis',
      status: 'success',
      cost: 0.004,
      latencyMs: 400,
      detail: { domain: 'slide.example', rounds: [{ grid: '3x3' }] }
    }),
    record({
      service: 'recaptcha-v2',
      status: 'fail',
      reason: 'blocked',
      cost: 0,
      latencyMs: 500,
      detail: { domain: 'capmonster.cloud' }
    })
  ];

  const report = computeStats(records);

  assert.equal(report.records, 5);
  assert.deepEqual(report.unreadable, []);

  assert.equal(report.byService['recaptcha-v2']?.total, 4);
  assert.equal(report.byService['recaptcha-v2']?.success, 1);
  assert.equal(report.byService['recaptcha-v2']?.fail, 2);
  assert.equal(report.byService['recaptcha-v2']?.error, 1);
  assert.deepEqual(report.byService['recaptcha-v2']?.reasons, {
    rounds_exhausted: 1,
    model_unavailable: 1,
    blocked: 1
  });
  assert.equal(report.byService['geetest-v4-slider-analysis']?.total, 1);
  assert.equal(report.byService['geetest-v4-slider-analysis']?.success, 1);
  assert.deepEqual(report.byService['geetest-v4-slider-analysis']?.reasons, {});

  assert.equal(report.byDomain['capmonster.cloud']?.total, 3);
  assert.equal(report.byDomain['capmonster.cloud']?.success, 1);
  assert.equal(report.byDomain['capmonster.cloud']?.fail, 2);
  assert.deepEqual(report.byDomain['capmonster.cloud']?.reasons, { rounds_exhausted: 1, blocked: 1 });
  assert.equal(report.byDomain['other.example']?.error, 1);
  assert.equal(report.byDomain['slide.example']?.success, 1);

  // The first record used 3x3 twice and 4x4 once: it counts once per grid.
  assert.equal(report.byGrid['3x3']?.total, 3);
  assert.equal(report.byGrid['3x3']?.success, 2);
  assert.equal(report.byGrid['3x3']?.fail, 1);
  assert.deepEqual(report.byGrid['3x3']?.reasons, { rounds_exhausted: 1 });
  assert.equal(report.byGrid['4x4']?.total, 2);
  assert.equal(report.byGrid['4x4']?.success, 1);
  assert.equal(report.byGrid['4x4']?.error, 1);
  assert.deepEqual(report.byGrid['4x4']?.reasons, { model_unavailable: 1 });

  assert.equal(report.cost.totalUsd, 0.01);
  assert.equal(report.cost.perThousandSuccessUsd, 5);
  assert.equal(report.roundsPerSuccess, 2);
});

test('an unknown status counts as an error', () => {
  const report = computeStats([record({ status: 'weird' }), record({ status: 'success' })]);
  assert.equal(report.byService['recaptcha-v2']?.error, 1);
  assert.equal(report.byService['recaptcha-v2']?.success, 1);
});

test('latency percentiles and the maximum over a known set', () => {
  const records = Array.from({ length: 20 }, (_, i) => record({ latencyMs: i + 1 }));
  const report = computeStats(records);
  assert.deepEqual(report.latency, { p50: 10, p95: 19, max: 20 });
});

test('latency is null when no record carries one', () => {
  assert.equal(computeStats([]).latency, null);
  assert.equal(computeStats([{ service: 'recaptcha-v2', status: 'success' }]).latency, null);
});

test('cost sums every record and divides by the successes', () => {
  const report = computeStats([
    record({ status: 'success', cost: 0.001 }),
    record({ status: 'success', cost: 0.003 }),
    record({ status: 'fail', cost: 0.005 })
  ]);
  assert.ok(Math.abs(report.cost.totalUsd - 0.009) < 1e-12);
  assert.ok(Math.abs((report.cost.perThousandSuccessUsd ?? 0) - 4.5) < 1e-9);
});

test('cost per thousand successes is null when nothing succeeded', () => {
  const report = computeStats([record({ status: 'fail', cost: 0.005 })]);
  assert.equal(report.cost.totalUsd, 0.005);
  assert.equal(report.cost.perThousandSuccessUsd, null);
});

test('rounds per success averages the rounds of the successful records that carry them', () => {
  const report = computeStats([
    record({ status: 'success', detail: { rounds: [{ grid: '3x3' }, { grid: '3x3' }] } }),
    record({ status: 'success', detail: { rounds: [{ grid: '4x4' }] } }),
    record({ status: 'success', detail: { rounds: [] } }),
    record({ status: 'success', detail: { domain: 'capmonster.cloud' } }),
    record({ status: 'fail', detail: { rounds: [{ grid: '3x3' }] } })
  ]);
  assert.equal(report.roundsPerSuccess, 1);
});

test('rounds per success is null when no successful record carries rounds', () => {
  assert.equal(computeStats([]).roundsPerSuccess, null);
  assert.equal(computeStats([record({ status: 'success' })]).roundsPerSuccess, null);
});

test('readRecords keeps file order, skips a malformed line and reports an unreadable path', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'captain-stats-'));
  try {
    const file = path.join(dir, 'runs.jsonl');
    writeFileSync(
      file,
      [
        JSON.stringify({ service: 'recaptcha-v2', status: 'success' }),
        'not json at all',
        '42',
        JSON.stringify({ service: 'recaptcha-v2', status: 'fail', reason: 'blocked' })
      ].join('\n') + '\n'
    );
    const missing = path.join(dir, 'missing.jsonl');

    const { records, unreadable } = readRecords([file, missing]);

    assert.equal(records.length, 2);
    assert.equal(records[0]?.status, 'success');
    assert.equal(records[1]?.status, 'fail');
    assert.deepEqual(unreadable, [missing]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a record without a detail does not throw', () => {
  const report = computeStats([
    { service: 'recaptcha-v2', status: 'success' },
    { service: 'recaptcha-v2', status: 'fail', reason: 'blocked' }
  ]);
  assert.equal(report.records, 2);
  assert.equal(report.byService['recaptcha-v2']?.total, 2);
  assert.deepEqual(report.byDomain, {});
  assert.deepEqual(report.byGrid, {});
});
