---
title: Contributing
description: Add a captcha, benchmark a model, or report what you found.
---

Contributions are welcome. The most useful right now:

- **Benchmarks with other models**, to fill the [models table](/models/).
- **New captcha types**: hCaptcha, Turnstile, other GeeTest modes.
- **Results from targets** other than the demo pages.

Bug reports and ideas are welcome as issues too.

## Benchmark a model

1. Point captain at it: `CAPTAIN_MODEL_URL` and `CAPTAIN_MODEL`, see [Models](/guides/models/). A model that is not on OpenRouter can be wrapped in a small server that answers `POST /api/v1/decisions`, as `model/server.py` does.
2. Run a batch per service with a verify option set, so the target confirms every token.
3. Open a PR adding a row to the models table, with the setup (proxies, concurrency, date) next to the numbers.

## Add a captcha

The code is in three layers, and imports only point down:

```text
src/
├── core/        browser pool · proxy · task queue · HTTP API · model client
├── services/    one folder per captcha
│   ├── recaptcha/v2/
│   └── geetest/v4/slider/
└── apps/        API server · CLI tools
```

1. Create `src/services/<vendor>/<version>[/<type>]/`.
2. Implement `Service` from `src/core/contract.ts`: an `id` (the API `type`), a strict input schema, and `run()`.
3. Export it from the folder's `index.ts` and register it in `src/services/index.ts`.
4. Run `npm run check && npm test`. `check` also enforces the layers: a service may import `core`, never another service.

Keep run records free of secrets: no tokens, keys, IPs or user agents. Core redacts what it can, but a service should not hand it secrets in the first place.
