---
title: 配置
description: 所有环境变量及其默认值。
---

captain 只通过环境变量配置。密钥在调用时读取，从不写入磁盘、日志或运行记录。

## 模型

| 变量 | 默认值 | |
|---|---|---|
| `CAPTAIN_MODEL_URL` | `https://api.liquid.ai` | 模型服务地址，见[模型](/zh-cn/guides/models/) |
| `CAPTAIN_MODEL` | `d1.2` | 固定的模型 id |
| `OPENROUTER_API_KEY` | | 地址为 openrouter.ai 时需要 |
| `LIQUID_API_KEY` | | 地址为 api.liquid.ai 时需要 |
| `CAPTAIN_MODEL_TIMEOUT_MS` | `5000` | 每次尝试的超时；本地模型较慢时调大 |
| `CAPTAIN_MODEL_RETRY_ATTEMPTS` | `3` | 每次调用的总尝试次数 |

## API 与队列

| 变量 | 默认值 | |
|---|---|---|
| `CAPTAIN_API_HOST` | `127.0.0.1` | 绑定地址 |
| `CAPTAIN_API_PORT` | `8787` | |
| `CAPTAIN_API_TOKEN` | | Bearer 令牌；绑定非本机地址时必填 |
| `CAPTAIN_BROWSER_CONCURRENCY` | `1` | 同时求解的浏览器数量 |
| `CAPTAIN_ANALYZE_CONCURRENCY` | `2` | 同时进行的无浏览器分析数量 |
| `CAPTAIN_QUEUE_TIMEOUT_MS` | `300000` | 任务等待浏览器的最长时间 |
| `CAPTAIN_TASK_RETENTION_MS` | `600000` | 完成的任务保留多久 |

## 浏览器

| 变量 | 默认值 | |
|---|---|---|
| `CAPTAIN_HEADLESS` | `false` | 测试过的是有头模式 |
| `CAPTAIN_VIEWPORT_W`、`CAPTAIN_VIEWPORT_H` | `1280`、`800` | |
| `CAPTAIN_BROWSER_ARGS` | | 额外的 Chromium 参数，用空格分隔 |
| `CAPTAIN_PACE` | `0.05` | 缩放所有拟人化延迟；任务的 `pace` 会覆盖它 |
| `CAPTAIN_WIDGET_TIMEOUT_MS` | `15000` | 组件加载的时间预算 |
| `CAPTAIN_WIDGET_RETRIES` | `2` | 组件未加载时的重试次数 |

## reCAPTCHA

| 变量 | 默认值 | |
|---|---|---|
| `CAPTAIN_MAX_ROUNDS` | `8` | 每次求解的轮数 |
| `CAPTAIN_THRESHOLD` | `0.5` | 概率高于此值的方格会被点击 |
| `CAPTAIN_MODEL_BAND_LOW`、`CAPTAIN_MODEL_BAND_HIGH` | `0.35`、`0.65` | 落在此区间的方格会被重新询问 |
| `CAPTAIN_RELOAD_UNCERTAIN` | `true` | 方格仍不确定时刷新而不是猜测 |
| `CAPTAIN_RELOAD_MULTICAPTCHA` | `true` | 刷新 4x4 多图题 |
| `CAPTAIN_METHOD` | `positional` | 3x3 网格的提问方式 |
| `CAPTAIN_METHOD_4X4` | `boxes` | 4x4 网格的提问方式；Decisions API 下为 `positional` |

## 输出与调试

| 变量 | 默认值 | |
|---|---|---|
| `CAPTAIN_OUT_DIR` | `./out` | 运行记录 |
| `CAPTAIN_SOLVE_OUT_DIR` | `./out/solve` | reCAPTCHA 运行记录 |
| `CAPTAIN_SCREENSHOTS_DIR` | | 每次运行的裁剪图和标注图；为空则不保存 |
| `CAPTAIN_RECORD_DIR` | | 每个会话的 Playwright trace 和视频 |

:::caution
trace 包含所有响应，其中也有 token。请只在本地保存 `CAPTAIN_RECORD_DIR`。
:::
