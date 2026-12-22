---
title: Contributing
description: Set up the project, benchmark a model or add a captcha.
---

The most useful contributions are results for untested models and support for new captcha types. Bug reports are welcome as [GitHub issues](https://github.com/ichioda/captain/issues).

## Set up

```sh
npm install
npm run check
npm run build
node --test "dist/**/*.test.js"
```

`npm run check` runs the type checker and the import rules. The tests need neither a browser nor a model key.

## Benchmark a model

1. [Connect the model](/guides/models/). If it is not on OpenRouter, wrap it in a small server that answers `POST /api/v1/decisions`, as `model/server.py` does.
2. Run at least 25 tasks per captcha on a public demo page or a site you own. Set `verifyEndpoint`, so that the target confirms every token.
3. Add the result to `site/src/data/models.ts`. The tables on [Model results](/models/) are built from that file.
4. Open a pull request with the date, concurrency, proxy type and failures.

`scripts/solve-batch.mjs` sends a batch of reCAPTCHA tasks and prints a summary. The comment at the top of the file lists its settings.

## Add a captcha

The code has three layers:

| Folder | Contents | May import |
|---|---|---|
| `src/core/` | Queue, HTTP API, browser, proxy, model client | `core` |
| `src/services/` | One folder per captcha | `core` and its own folder |
| `src/apps/` | API server and command-line tools | Everything |

1. Create `src/services/<vendor>/<version>/`. Add a folder for the type if there are several.
2. Implement `Service` from [`src/core/contract.ts`](https://github.com/ichioda/captain/blob/main/src/core/contract.ts). It needs an `id`, a strict input schema and a `run()` function.
3. Export the service from the folder's `index.ts` and add it to `src/services/index.ts`.
4. Run the checks and tests from [Set up](#set-up).
5. Add a page under `site/src/content/docs/captchas/` and list it in `site/astro.config.mjs`.

Two rules matter most:

- **Return `fail` when the captcha was not solved, and throw an `AppError` when something else broke.** Callers rely on the difference.
- **Keep secrets out of `detail`.** It ends up in the run record, so leave out tokens, keys, proxy logins, IP addresses and user agents.

## Publish a release

1. Raise `version` in `package.json`.
2. Run `npm run release`. It packs the build into `site/public/release/`.
3. Deploy the site. Installed copies then update themselves.

## Edit these docs

The site is in `site/`. Run `npm install` and `npm run dev` there to preview it. Each English page has a Chinese version at the same path under `zh-cn/`, so change both.
