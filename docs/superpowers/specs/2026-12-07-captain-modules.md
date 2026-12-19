# captain — module standard

Date: 2026-12-07
Author: George (udp.re), with Claude
Status: **implemented.** The whole tree was migrated to this standard on
2026-12-07; `npm run check` (typecheck plus layer lint) is clean and every
entrypoint was smoke-run.
Companion to: `2026-12-07-captain-api.md` (the HTTP surface that will sit on the
registry), `2026-12-06-captain-design.md`, `2026-12-06-captain-slide.md`

## Intent

One standard for how a captcha is integrated, so that adding the next one is a
folder and a line, not an archaeology project. A contributor should be able to
read one service, copy its shape, and have the cost accounting, records,
redaction, validation and lifecycle come for free.

## Layers

Three layers, and imports only ever point downward:

    src/core/       framework and shared helpers   imports core only
    src/services/   one folder per captcha         imports core and itself only
    src/apps/       entrypoints                    imports anything under src/

`src/services/index.ts` is the registry: the one file that imports every
service, so a new service is one line there and nothing else changes.

## The contract

```ts
// src/core/contract.ts
export interface Service<I = unknown> {
  id: string;                                  // == API `type` == folder name
  kind: 'solve' | 'analyze';                   // solve = live target, analyze = no browser
  requires: { browser: boolean; model: boolean };
  input: ZodType<I>;                           // strict: unknown fields rejected
  run(input: I, env: ServiceEnv): Promise<ServiceOutcome>;
  verify?(input: VerifyInput, env: ServiceEnv): Promise<VerifyOutcome>;
}

export interface ServiceEnv {
  signal: AbortSignal;
  progress: Progress;                          // phase(name), round(current, max)
  workDir: string;                             // per-run scratch dir
  config: Readonly<Config>;
}

export interface ServiceOutcome {
  status: 'success' | 'fail' | 'error';
  token?: string | null;                       // the solution artifact
  reason?: Reason;
  usage: Usage;                                // { requests, inputTokens, cost }
  detail: Record<string, unknown>;             // service-specific, secret-free
}
```

What core owns, so no service ever writes it: input validation, cost
(`inputTokens x $2e-8`), latency, the run-record envelope, JSONL, redaction,
tasks, polling, queueing, auth and HTTP.

What a service must not do: import another service or an app, write a record,
compute a cost, build a response, log a secret, or put a token anywhere but
the outcome.

Two rules that keep the taxonomy honest:

- "attempted and not solved" is `status: 'fail'` with a reason. Anything
  infrastructure-shaped is a thrown `AppError`, never a fail.
- a verification that produced **no verdict** - the target cannot verify, or
  the check could not be reached - is `available: false`, never a rejection.

## Rules

| Rule | Detail |
|---|---|
| Naming | folder `kebab-case`; `service.id` == API `type` == folder name; files named by noun |
| Public surface | `services/<id>/index.ts` is the only file anything outside may import; it exports the service plus the hooks it deliberately publishes |
| Banned names | `utils.ts`, `helpers.ts`, `common.ts`, `misc.ts` |
| Exports | named only, no default exports |
| Header comment | every file starts with purpose and limits |
| Imports | services import core and themselves; never each other, never the registry, never apps |
| Promotion | code two services need moves to core, and must be service-agnostic |
| Secrets | through `env`/`config` only; nothing writes a token, key or proxy credential |
| Records | one shape via `core/records.ts` (`runRecord` + `appendRecord`), redacted on write |
| Tests | `*.test.ts` beside the module, on `node:test` and `node:assert/strict`; `npm test` builds and runs `node --test dist` |

## Enforcement

`node scripts/check-layers.mjs` (also `npm run check`, which runs it after the
typecheck) fails on: a file directly under `src/`, a banned file name, a
core file importing upward, a service importing another service, the registry
or an app, the registry importing an app, and any import cycle. It parses
imports itself, so it adds no dependency.

`npm test` builds and runs every `*.test.ts` through Node's own runner, so a
test needs no framework: a fake service, an injected clock and `app.request()`
cover the task store and the HTTP layer without a browser, a key or a network.

## Adding a service

1. `mkdir src/services/<id>` and write `service.ts` implementing `Service`.
2. Declare `input` as a strict zod schema.
3. Implement `run()` on top of core (`browser`, `proxy`, `model/liquid`,
   `humanize`, `usage`, `records`).
4. Export the service and any published hooks from `index.ts`.
5. Add one line to `src/services/index.ts`.
6. `npm run check && npm run build`.

## Migration record — 2026-12-07

| Before | After |
|---|---|
| `src/config.ts` | `src/core/config.ts` (plus `withConfig`) |
| `src/liquidClient.ts` | `src/core/model/liquid.ts` (`LiquidError` -> `AppError`, `Usage` from core, `outputTokens` dropped) |
| `src/modelClient.ts` | `src/core/model/local.ts` |
| `src/humanize.ts` | `src/core/humanize.ts` |
| `src/widgetProxy.ts` | `src/core/proxy.ts` |
| `src/widget.ts` | split: `src/core/browser.ts` (session) + `src/services/recaptcha/page.ts` (widget page) |
| `src/recaptcha.ts` | `src/services/recaptcha/dom.ts` |
| `src/tiles.ts`, `src/annotate.ts` | `src/services/recaptcha/tiles.ts`, `annotate.ts` |
| `src/solve.ts` | `src/services/recaptcha/solve.ts` (now reports progress) |
| `src/tokenReplay.ts` | `src/services/recaptcha/verify.ts` (launches through `core/browser.ts`) |
| `src/slide.ts`, `src/slideVerify.ts`, `src/slideAnnotate.ts` | `src/services/geetest-slide/analyze.ts`, `texture.ts`, `annotate.ts` |
| `src/solveCli.ts`, `src/replayCli.ts`, `src/slideCli.ts`, `src/methods.ts` | `src/apps/cli/{solve,verify,slide,methods}.ts` |
| `src/runner.ts`, `src/solver.ts`, `src/report.ts` | deleted (superseded legacy loop; `/v1/stats` replaces the report) |
| - | new: `core/{contract,errors,usage,records}.ts`, `services/*/service.ts`, `services/*/index.ts`, `services/index.ts` |
| - | new, same day: `core/{tasks,http,stats}.ts` and `apps/api.ts` — the task store, the Hono app and the stats reader behind `2026-12-07-captain-api.md`, each with a `*.test.ts` |

Dead configuration went with the legacy loop: `demos`, `attemptsPerDemo`,
`pacingMs`, `minOverlap`, `stealth` and `channel` are no longer read by
anything. The no-stealth arm and the paced attempt loop return as API options
or a separate driver, not as config keys nobody reads.

Verification after the migration, all re-run by the author:

- `npx tsc -p . --noEmit` clean; `node scripts/check-layers.mjs` clean
  (28 files); `npm run build` clean.
- All four CLIs answer `--help` with exit 0.
- `apps/cli/slide.js` on the labelled GeeTest sample reproduces the ledger:
  target `#3`, dx 375.6 px / 187.8 CSS px, margin 0.177, verification `flat`.
- `apps/cli/verify.js` against a dead endpoint: exit 1, one record, token only
  as length and sha256 prefix, `status: error`, `reason: verify_unavailable`
  (no verdict was read, so it is not recorded as a rejection).
- `apps/cli/solve.js` end to end without an API key: proxy up, widget page
  loaded under the target hostname (`co` decoded to `https://example.com:443`),
  solve attempted, teardown clean (`browserClosed` and `contextClosed` true),
  one record, exit 1.
- No live solve was run: no `LIQUID_API_KEY` and no reachable demo target in
  this slice.

## Decisions log

1. **Three layers, not four.** An earlier draft separated "capabilities" from
   core. It was dropped: two layers of shared code is one more boundary than
   this project needs, and core is small enough to read in one sitting.
2. **The registry is explicit.** No directory scanning, so a build never
   depends on filesystem order and an unregistered service cannot be reached.
3. **One `Usage` shape.** `outputTokens` is gone: a decision model generates
   nothing, so it was always zero.
4. **One error type.** `AppError` with a code and a `retryable` flag replaces
   per-module error classes; the retry policy reads the flag.
5. **Services launch what they need.** `ServiceEnv` has no browser handle:
   browser lifecycle stays inside the service that owns the page, and
   `requires` is declarative metadata.
6. **A verification without a verdict is never a rejection.** `available` is
   true only when a verdict was actually read.
7. **`index.ts` publishes hooks deliberately.** The offline CLIs run the same
   solver without a widget, so `solveTiles`, `analyseShapes` and friends are
   public; everything else stays internal.
8. **Legacy entrypoints were deleted, not deprecated.** `runner.ts`,
   `solver.ts` and `report.ts` implemented the superseded approach; keeping
   them would have left two ways to do everything.
9. **A service id is the API `type`.** The registry id, the folder name and
   the `type` field are one value, with no aliases: `recaptcha` and
   `geetest-slide`. An early draft of the API spec said `slide`; the spec was
   corrected to the registry rather than the other way round.

## Risks

| Risk | Effect | Mitigation |
|---|---|---|
| A service grows a dependency on another service | the standard breaks silently | layer lint fails the build |
| A contributor bypasses the contract with a direct core import | cost and records drift | the API and the CLIs both go through `Service`; review checks the diff |
| `detail` becomes a dumping ground | records stop being comparable | one envelope from `runRecord`; service-specific data stays under `detail` |
| No committed tests | regressions land unnoticed | selftests per service are an open item, not a claim |

## Open questions

1. How far should the committed tests go before the first live run: unit tests
   around core and the HTTP layer (in place), or a per-service smoke test that
   needs a saved image and a stubbed model?
2. Does `core` need a `image/` module (crop, downscale, decode) once a second
   analyze service exists, or does it stay inside the service that needs it?
3. Should the registry carry per-service metadata for the API (queue class,
   default timeout, cost ceiling)?
4. When a service gains a live target - GeeTest slide, most likely - does it
   change `kind` from `analyze` to `solve`, or does the contract grow a third
   kind?
