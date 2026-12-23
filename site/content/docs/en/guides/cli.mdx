---
title: Command line
description: Run one solve, check a token or test a model without the API.
---

The command-line tools are for development. They run one job, print JSON to stdout and a summary to stderr, and add a line to a run record under `out/`.

Run `npm run build` first. Settings come from the [environment](/guides/configuration/), and you can load them from a file with `node --env-file=.env`.

## Solve one reCAPTCHA

```sh
node dist/apps/cli/solve.js --host example.com --sitekey <key> --token-out token.txt
```

The token is saved only if you pass `--token-out`. Other options are `--method`, `--max-rounds`, `--proxy`, `--user-agent`, `--headless`, `--screenshots`, `--cert-dir` and `--out`.

## Check a token

```sh
node dist/apps/cli/verify.js --token-file token.txt --page https://example.com/login
```

Use `--endpoint` instead of `--page` to post the token straight to an endpoint. Add `--corrupt` to send a wrong token on purpose, which the target should reject. Other options are `--headless`, `--timeout-ms` and `--out`.

## Analyze a slide image

```sh
node dist/apps/cli/slide.js --image puzzle.png --dpr 2
```

This also saves a marked-up copy of the image in `out/slide/annotated/`. Pass `--boxes <file>` to reuse saved boxes instead of calling the model. Other options are `--tolerance`, `--metric`, `--instructions`, `--annotate`, `--no-annotate`, `--no-verify` and `--out`.

## Compare ways to ask about a grid

```sh
node dist/apps/cli/methods.js --image grid.png --grid 3x3 --target "traffic light"
```

This runs every method on one saved grid. Use `--method` to pick one. Marked-up copies go to `out/methods/annotated/`. Other options are `--criteria`, `--min-overlap`, `--no-fallback`, `--annotate`, `--no-annotate` and `--out`.
