# Captain

[English](README.md) · 简体中文

Captain 在真实浏览器中解验证码。你向它的 HTTP API 提交任务，有界面的 Chromium 打开验证码，询问视觉模型看到了什么，然后点击或拖动，最后返回 token。

每种验证码是同一个 API 后面的独立服务。模型只是一个配置项。

## 服务

| 服务 | 覆盖 | 通过 | 中位耗时 |
|---|---|:-:|:-:|
| `recaptcha-v2` | 3x3 静态、3x3 动态、4x4 图片网格 | 48/50 | 15.9 s |
| `geetest-v4-slider` | 浏览器内的滑块拼图 | 48/50 | 12.3 s |
| `geetest-v4-slider-analysis` | 离线滑块拼图：输入图片，输出偏移 | 40/40 | ~1 s |

每个服务在 Docker 中实测 50 次，10 个并发，每个使用一个住宅代理，目标是公开的演示页面。只有目标服务器接受了 token 才算成功。详情见 [docs/results.md](docs/results.md)。

## 模型

Captain 通过 [OpenRouter 的 Decisions API](https://openrouter.ai/docs/guides/features/decisions-v1) 调用模型。它只问两类问题：是/否（“这个格子里有公交车吗？”）和位置（“缺口在哪里？”）。用两个环境变量选择后端：

| 后端 | `CAPTAIN_MODEL_URL` | `CAPTAIN_MODEL` | 密钥 |
|---|---|---|---|
| OpenRouter | `https://openrouter.ai` | `liquid/d1.3`、`typesafe/jev-1.14`、... | `OPENROUTER_API_KEY` |
| Liquid API | `https://api.liquid.ai` | `d1.3-ultra`、`d1.3`、`d1.2` | `LIQUID_API_KEY` |
| 本地 | `http://127.0.0.1:8765` | `d1-2B` | 无 |

reCAPTCHA v2，每个模型在 OpenRouter 上实测 25 次：

| 模型 | 通过 | 每千次成本 |
|---|:-:|:-:|
| `liquid/d1.3` | 25/25 | $0.044 |
| `liquid/d1.3-ultra` | 25/25 | $0.11 |
| `typesafe/jev-1.14` | 24/25 | $0.33 |
| `cloudflare/clef-flash` | 24/25 | $0.15 |
| `respan/span-02` | 23/25 | $0.12 |
| `microsoft/microsoft-decision-1.1` | 22/25 | $0.21 |
| `perplexity/pplx-decider-v1.2` | 21/25 | $0.089 |
| `perplexity/pplx-decider-flash-v1.2` | 20/25 | $0.037 |
| `google/gemini-decision-2` | 20/25 | $1.19 |
| `baseten/joey-1` | 12/25 | $0.25 |

GeeTest 只在 `d1` 系列和 Jev 上跑过（离线各 40/40）。31 个模型在 100 个 reCAPTCHA 网格上的离线测试和完整配置见 [docs/results.md](docs/results.md)。

本地运行 `d1-2B` 见 [`model/server.py`](model/server.py)，它用同一个 API 提供开放权重。

## 快速开始

```sh
npm install
npm run check && npm test
OPENROUTER_API_KEY=... CAPTAIN_MODEL_URL=https://openrouter.ai CAPTAIN_MODEL=liquid/d1.3 npm run api
```

提交任务并轮询：

```sh
curl -s -X POST http://127.0.0.1:8787/v1/tasks \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'

curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

使用 Docker 时，可以在 http://127.0.0.1:6080/vnc.html 观看浏览器：

```sh
docker compose build
OPENROUTER_API_KEY=... CAPTAIN_API_TOKEN=... docker compose up -d
```

任务参数：

| 服务 | 必填 | 可选 |
|---|---|---|
| `recaptcha-v2` | `siteKey`、`domain` | `maxRounds` |
| `geetest-v4-slider` | `captchaId`、`domain` | `maxAttempts`、`riskType` |
| 两者 | | `proxy`、`userAgent`、`pace`、`verifyEndpoint` |

API 还有 `GET /v1/runs/:id`、`POST /v1/verify`、`GET /v1/stats` 和 `GET /v1/health`。在 `POST` 上加 `?wait=<秒>` 可以等到任务完成。设置了 `CAPTAIN_API_TOKEN` 时，每个请求都需要 `Authorization: Bearer <token>`。

## 添加验证码

创建 `src/services/<vendor>/<version>[/<type>]/`，实现 [`src/core/contract.ts`](src/core/contract.ts) 中的 `Service`，并在 [`src/services/index.ts`](src/services/index.ts) 中注册。服务只从 `core` 导入，互不依赖，`npm run check` 会检查这一点。

也欢迎用其他模型和其他目标跑的基准结果。

## 限制

- 只在公开演示页面上做过基准测试，真实网站对会话的判断可能更严格。
- 一个 IP 大约在 9 到 17 次尝试后被封，需要轮换代理。

## 负责任地使用

Captain 是一个研究项目。只在你拥有或获准测试的系统上运行它。

## 许可证

[Apache-2.0](LICENSE)。模型权重不在本仓库中，遵循各自的许可证。
