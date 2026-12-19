---
title: API 参考
description: HTTP 接口、任务生命周期和错误。
---

所有接口都在 `/v1` 下，使用 JSON。设置了 `CAPTAIN_API_TOKEN` 后，每个请求都需要 `Authorization: Bearer <token>`。

| 方法 | 路径 | 作用 |
|---|---|---|
| `POST` | `/v1/tasks` | 提交任务 |
| `GET` | `/v1/tasks/:id` | 状态和结果 |
| `DELETE` | `/v1/tasks/:id` | 取消排队中的任务 |
| `GET` | `/v1/runs/:id` | 已完成任务的运行记录 |
| `POST` | `/v1/verify` | 把 token 回放到目标站点自己的校验 |
| `GET` | `/v1/stats` | 所有运行的成功率、耗时和成本 |
| `GET` | `/v1/health` | 存活检查、服务列表和模型配置 |

## 创建任务

```http
POST /v1/tasks?wait=60
Content-Type: application/json
Idempotency-Key: 7f3c…

{"type": "recaptcha-v2", "siteKey": "6Lf…", "domain": "example.com"}
```

请求体是扁平的：`type` 选择服务，其余字段都是该服务的输入，未知字段会被拒绝。输入见 [reCAPTCHA v2](/zh-cn/captchas/recaptcha-v2/) 和 [GeeTest v4 滑块](/zh-cn/captchas/geetest-v4-slider/)。

- `?wait=<秒数>`（最多 120）会让请求等到任务完成。如果仍在运行，会返回 `202`，之后可以轮询。
- `Idempotency-Key` 让重试变得安全：相同的 key 和相同的请求体返回同一个任务，相同的 key 配不同的请求体返回 `409`。

任务运行中返回 `202` 和 `Location` 请求头，完成后返回 `200`。

## 任务

```json
{ "id": "…", "status": "pending", "phase": "solving", "round": 1, "maxRounds": 8, "pollAfterMs": 2000 }
```

| 字段 | 何时出现 | 含义 |
|---|---|---|
| `status` | 始终 | `pending`、`success`、`fail` 或 `error` |
| `phase` | 进行中 | `queued`、`solving` 或 `verifying` |
| `pollAfterMs` | 进行中 | 何时再次轮询（同时以 `Retry-After` 发送） |
| `round`、`maxRounds` | 进行中，开始求解后 | 求解进度 |
| `token` | 完成后 | 结果：响应 token，或滑块分析的 `dx=…,dy=…` |
| `reason` | `fail` 或 `error` | 原因，见下表 |
| `estimatedCost` | 完成后 | 模型成本（美元） |
| `latency` | 完成后 | 求解耗时（毫秒），不含排队时间 |

`fail` 表示求解运行了但没拿到 token；`error` 表示周边环节出了问题。完成的任务保留 10 分钟（`CAPTAIN_TASK_RETENTION_MS`）。

| 原因 | 状态 | 含义 |
|---|---|---|
| `rounds_exhausted` | fail | 用完所有轮次仍无 token |
| `grid_stalled` | fail | 动态网格不再变化 |
| `verify_rejected` | fail | 目标站点的校验拒绝了 token |
| `blocked` | fail | 验证码拒绝出题（IP 或会话） |
| `slide_no_target` | fail | 找不到拼图块对应的缺口 |
| `expired`、`no_grid` | fail | 题目过期或从未出现网格 |
| `model_unavailable` | error | 模型 API 重试后仍失败 |
| `widget_unavailable` | error | 验证码组件没有加载 |
| `proxy_unreachable` | error | 任务的代理没有响应 |
| `queue_timeout` | error | 等待浏览器超时 |
| `verify_unavailable`、`verify_failed` | error | 无法读取目标站点的校验结果 |
| `cancelled`、`teardown_failed`、`internal` | error | 被取消、清理失败或程序错误 |

## 校验 token

把 token 回放到目标站点自己的校验：可以是承载校验的页面（`url`），也可以是接受 `{"recaptchaToken": …}` 的接口（`endpoint`）。`corrupt: true` 会改发一个等长的假 token，作为阴性对照。

```json
POST /v1/verify
{ "token": "03AF…", "url": "https://example.com/login" }
```

```json
{ "ok": true, "available": true, "reason": null, "detail": { … } }
```

只有目标站点接受了 token，`ok` 才为 true。`available: false` 表示读不到结论，这不等于被拒绝。

## 错误

错误格式统一，HTTP 状态码与错误码对应：

```json
{ "code": "invalid_request", "message": "siteKey is not a valid site key", "retryable": false }
```

| 错误码 | HTTP |
|---|---|
| `invalid_request` | 400 |
| `unauthorized` | 401 |
| `not_found` | 404 |
| `conflict`、`cancelled` | 409 |
| `gone` | 410 |
| `internal` | 500 |
| `model_unavailable`、`widget_unavailable`、`proxy_unreachable`、`verify_failed` | 502 |
| `queue_timeout` | 503 |

错误信息只指出出错的字段，从不回显其值。
