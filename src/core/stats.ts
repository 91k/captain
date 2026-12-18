// Statistics over the JSONL run records this project writes: the numbers the
// write-up needs, recomputed from the records rather than from a live counter.
//
// No HTTP, no services, no browser: this only reads files and counts.
//
// Limits:
//   - a record is grouped by the fields it happens to carry. A record without
//     a service is grouped under "unknown"; a record without a domain or
//     without rounds is not counted in those groups at all.
//   - a record counts once per distinct grid it used, so a solve that hit
//     3x3 and then 4x4 lands in both grid groups.
//   - cost is summed from usage.cost as recorded; it is not recomputed from
//     the token counts, so a provider figure wins over the identity.

import { readFileSync } from 'node:fs';

export interface RecordFile {
  path: string;
}

export interface StatsGroup {
  total: number;
  success: number;
  fail: number;
  error: number;
  /** reason -> count, over fail and error records that carry one. */
  reasons: Record<string, number>;
}

export interface StatsReport {
  /** Records read across every file. */
  records: number;
  /** Files that could not be read at all, by path. */
  unreadable: string[];
  /** Keyed by the record's `service` field, "unknown" when it has none. */
  byService: Record<string, StatsGroup>;
  /** Keyed by detail.domain when present (the reCAPTCHA target host). */
  byDomain: Record<string, StatsGroup>;
  /** Keyed by the grid of each round in detail.rounds, e.g. "3x3" and "4x4". A record counts once per distinct grid. */
  byGrid: Record<string, StatsGroup>;
  /** Latency in ms over records that carry one. Null when there are none. */
  latency: { p50: number; p95: number; max: number } | null;
  /** Sum of usage.cost, and cost per 1,000 successful records. Null when there are no successes. */
  cost: { totalUsd: number; perThousandSuccessUsd: number | null };
  /** Mean number of rounds over successful records that carry detail.rounds. Null when there are none. */
  roundsPerSuccess: number | null;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function emptyGroup(): StatsGroup {
  return { total: 0, success: 0, fail: 0, error: 0, reasons: {} };
}

function groupOf(groups: Record<string, StatsGroup>, key: string): StatsGroup {
  let group = groups[key];
  if (!group) {
    group = emptyGroup();
    groups[key] = group;
  }
  return group;
}

type Status = 'success' | 'fail' | 'error';

function statusOf(record: Json): Status {
  if (record.status === 'success') return 'success';
  if (record.status === 'fail') return 'fail';
  return 'error';
}

/** Adds one record to a group. The reason only counts on a non-success. */
function bump(group: StatsGroup, status: Status, reason: string | null): void {
  group.total += 1;
  if (status === 'success') group.success += 1;
  else if (status === 'fail') group.fail += 1;
  else group.error += 1;
  if (status !== 'success' && reason) {
    group.reasons[reason] = (group.reasons[reason] ?? 0) + 1;
  }
}

/** The distinct grids of a record's rounds, in first-seen order. */
function gridsOf(rounds: unknown[]): string[] {
  const grids: string[] = [];
  for (const round of rounds) {
    if (!isObject(round)) continue;
    const grid = nonEmptyString(round.grid);
    if (grid && !grids.includes(grid)) grids.push(grid);
  }
  return grids;
}

/** The value at index ceil(percent*n/100)-1 over the sorted list, clamped. */
function percentile(sorted: number[], percent: number): number {
  const n = sorted.length;
  const index = Math.min(n - 1, Math.max(0, Math.ceil((percent * n) / 100) - 1));
  return sorted[index];
}

/**
 * Reads JSONL files, skipping unreadable files and malformed lines. A line
 * without an object is malformed.
 */
export function readRecords(paths: string[]): { records: Record<string, unknown>[]; unreadable: string[] } {
  const records: Record<string, unknown>[] = [];
  const unreadable: string[] = [];
  for (const filePath of paths) {
    let text: string;
    try {
      text = readFileSync(filePath, 'utf8');
    } catch {
      unreadable.push(filePath);
      continue;
    }
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (!isObject(parsed)) continue;
      records.push(parsed);
    }
  }
  return { records, unreadable };
}

/**
 * Pure: turns records into a report. Never throws on a missing or oddly
 * shaped field.
 */
export function computeStats(records: Record<string, unknown>[]): StatsReport {
  const byService: Record<string, StatsGroup> = {};
  const byDomain: Record<string, StatsGroup> = {};
  const byGrid: Record<string, StatsGroup> = {};
  const latencies: number[] = [];
  let totalCost = 0;
  let successes = 0;
  let roundSum = 0;
  let roundRecords = 0;

  for (const record of records) {
    if (!isObject(record)) continue;
    const status = statusOf(record);
    const reason = nonEmptyString(record.reason);
    const service = nonEmptyString(record.service) ?? 'unknown';

    bump(groupOf(byService, service), status, reason);
    if (status === 'success') successes += 1;

    const detail = isObject(record.detail) ? record.detail : null;
    if (detail) {
      const domain = nonEmptyString(detail.domain);
      if (domain) bump(groupOf(byDomain, domain), status, reason);
      const rounds = detail.rounds;
      if (Array.isArray(rounds)) {
        for (const grid of gridsOf(rounds)) bump(groupOf(byGrid, grid), status, reason);
      }
    }

    const latency = record.latencyMs;
    if (typeof latency === 'number' && Number.isFinite(latency)) latencies.push(latency);

    const usage = record.usage;
    if (isObject(usage) && typeof usage.cost === 'number' && Number.isFinite(usage.cost)) {
      totalCost += usage.cost;
    }

    if (status === 'success' && detail && Array.isArray(detail.rounds)) {
      roundSum += detail.rounds.length;
      roundRecords += 1;
    }
  }

  latencies.sort((a, b) => a - b);

  return {
    records: records.length,
    unreadable: [],
    byService,
    byDomain,
    byGrid,
    latency:
      latencies.length === 0
        ? null
        : { p50: percentile(latencies, 50), p95: percentile(latencies, 95), max: latencies[latencies.length - 1] },
    cost: {
      totalUsd: totalCost,
      perThousandSuccessUsd: successes > 0 ? (totalCost / successes) * 1000 : null
    },
    roundsPerSuccess: roundRecords > 0 ? roundSum / roundRecords : null
  };
}
