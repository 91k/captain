// One usage shape for the whole project.
//
// A decision model generates nothing, so output tokens are always zero and are
// deliberately not tracked. Cost follows the measured identity
// cost = inputTokens x $2e-8 (d1.2 at $0.02 per 1M input tokens), so any cost
// in a run record can be recomputed offline from the token count alone.
//
// Limits:
//   - cost is the provider's own figure when a call returns one; costOf() is
//     the fallback and the cross-check, not the source of truth.

export const COST_PER_INPUT_TOKEN = 2e-8;

export interface Usage {
  /** Model calls made, including band re-asks and retries that reached the API. */
  requests: number;
  inputTokens: number;
  /** USD. */
  cost: number;
}

export function emptyUsage(): Usage {
  return { requests: 0, inputTokens: 0, cost: 0 };
}

export function addUsage(total: Usage, part: Usage): Usage {
  return {
    requests: total.requests + part.requests,
    inputTokens: total.inputTokens + part.inputTokens,
    cost: total.cost + part.cost
  };
}

export function costOf(inputTokens: number): number {
  return inputTokens * COST_PER_INPUT_TOKEN;
}

/** One call's usage. cost defaults to the identity above. */
export function usageFrom(requests: number, inputTokens: number, cost?: number): Usage {
  return { requests, inputTokens, cost: cost ?? costOf(inputTokens) };
}
