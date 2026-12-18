// The service contract: the one shape every captcha service implements.
//
// A service owns one captcha and nothing else. It validates its own input,
// does the work, and returns a ServiceOutcome. Core owns everything around it:
// cost, latency, records, redaction, tasks, polling, queueing and HTTP.
//
// Rules a service must keep:
//   - it imports core only, never another service and never apps
//   - it never writes a run record, never computes a cost, never builds an
//     HTTP response, never logs a secret
//   - "attempted and not solved" is status 'fail' with a reason; anything
//     infrastructure-shaped is a thrown AppError (see core/errors.ts)
//   - the token is returned in the outcome and nowhere else
//
// Limits:
//   - env.browser does not exist on purpose: a service launches what it needs
//     through core/browser.ts, so browser lifecycle stays inside the service
//     that owns the page. requires is declarative metadata, used for queueing
//     and documentation.

import type { ZodType } from 'zod';
import type { Config } from './config.js';
import type { Usage } from './usage.js';

export type ServiceKind = 'solve' | 'analyze';

export type FailReason =
  | 'rounds_exhausted'
  | 'blocked'
  | 'no_grid'
  | 'expired'
  | 'verify_rejected'
  | 'slide_no_target'
  | 'grid_stalled';

export type ErrorReason =
  | 'model_unavailable'
  | 'widget_unavailable'
  | 'proxy_unreachable'
  | 'queue_timeout'
  | 'teardown_failed'
  | 'verify_unavailable'
  | 'verify_failed'
  | 'cancelled'
  | 'internal';

export type Reason = FailReason | ErrorReason;

export type OutcomeStatus = 'success' | 'fail' | 'error';

export interface Progress {
  phase(name: 'solving' | 'verifying'): void;
  round(current: number, max: number): void;
}

/** A progress sink that drops everything, for CLIs and tests. */
export const noopProgress: Progress = {
  phase(): void {},
  round(): void {}
};

export interface ServiceEnv {
  /** Cancelled when the caller gives up. Long waits should honour it. */
  signal: AbortSignal;
  progress: Progress;
  /** Per-run scratch directory for crops, overlays and certificates. */
  workDir: string;
  /** The configuration snapshot this run was launched with. Read-only. */
  config: Readonly<Config>;
}

export interface ServiceOutcome {
  status: OutcomeStatus;
  /** The solution artifact: a response token, or a slide answer such as "dx=110.2,dy=0.0". */
  token?: string | null;
  reason?: Reason;
  usage: Usage;
  /** Service-specific run detail. Must be free of secrets; core redacts on write. */
  detail: Record<string, unknown>;
}

export interface VerifyInput {
  token: string;
  /** Page hosting the target's own check. */
  url?: string;
  /** Direct verification endpoint; wins over url. */
  endpoint?: string;
  /** Replace the token with a same-length dummy, as a negative control. */
  corrupt?: boolean;
}

export interface VerifyOutcome {
  /** True only when the target's own check accepted the token. */
  ok: boolean;
  /** False when no verdict could be read; that is not a rejection. */
  available: boolean;
  detail: Record<string, unknown>;
}

export interface Service<I = unknown> {
  /** Equals the API `type` value and the service's folder name. */
  id: string;
  kind: ServiceKind;
  requires: { browser: boolean; model: boolean };
  /** Strict schema: unknown fields are rejected. */
  input: ZodType<I>;
  run(input: I, env: ServiceEnv): Promise<ServiceOutcome>;
  /** Optional: replay a solution into a target's own check. */
  verify?(input: VerifyInput, env: ServiceEnv): Promise<VerifyOutcome>;
}
