---
title: 命令行
description: 不用 API，直接运行一次求解、校验 token 或测试模型。
---

命令行工具用于开发。每个工具执行一项工作，把 JSON 输出到 stdout，把摘要输出到 stderr，并在 `out/` 下的运行记录中追加一行。

请先运行 `npm run build`。配置来自[环境变量](/zh-cn/guides/configuration/)，也可以用 `node --env-file=.env` 从文件加载。

## 求解一次 reCAPTCHA

```sh
node dist/apps/cli/solve.js --host example.com --sitekey <key> --token-out token.txt
```

只有传入 `--token-out` 才会保存 token。其他选项：`--method`、`--max-rounds`、`--proxy`、`--user-agent`、`--headless`、`--screenshots`、`--cert-dir` 和 `--out`。

## 校验 token

```sh
node dist/apps/cli/verify.js --token-file token.txt --page https://example.com/login
```

用 `--endpoint` 代替 `--page`，可以把 token 直接发送到接口。加上 `--corrupt` 会故意发送错误的 token，目标站点应当拒绝它。其他选项：`--headless`、`--timeout-ms` 和 `--out`。

## 分析滑块图片

```sh
node dist/apps/cli/slide.js --image puzzle.png --dpr 2
```

它还会把带标注的图片保存到 `out/slide/annotated/`。传入 `--boxes <文件>` 可以使用保存的边界框，不调用模型。其他选项：`--tolerance`、`--metric`、`--instructions`、`--annotate`、`--no-annotate`、`--no-verify` 和 `--out`。

## 比较网格的提问方式

```sh
node dist/apps/cli/methods.js --image grid.png --grid 3x3 --target "traffic light"
```

它会在一张保存的网格图片上运行所有提问方式，用 `--method` 可以只选一种。带标注的图片保存在 `out/methods/annotated/`。其他选项：`--criteria`、`--min-overlap`、`--no-fallback`、`--annotate`、`--no-annotate` 和 `--out`。
