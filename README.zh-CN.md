<p align="center">
  <img src="docs/banner.jpg" alt="morioh" width="100%">
</p>

<h3 align="center">与模型无关的多服务验证码求解框架</h3>

<p align="center">
  真实浏览器，一个 HTTP API，视觉模型只需回答"是/否"和"在哪里"。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/docker-ready-2496ed?logo=docker&logoColor=white" alt="Docker">
  <img src="https://img.shields.io/badge/PRs-welcome-brightgreen" alt="PRs welcome">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b>
</p>

<br>

提交一个任务后，一组有头 Chromium 浏览器会打开验证码，询问视觉模型看到了什么，像真人一样点击或拖动，最后返回 token。每种验证码都是同一个 API 下的插件式服务，而模型只是一个配置项，不是硬依赖。

<br>

## 🎯 支持的验证码

| | 服务 | 覆盖范围 | 校验通过 | 中位耗时 | 单次成本 |
|:-:|---|---|:-:|:-:|:-:|
| 🟦 | `recaptcha-v2` | 图片网格：3×3 静态、3×3 动态、4×4 方格 | **96%** (48/50) | 15.9 s | $0.00005 |
| 🟩 | `geetest-v4-slider` | 滑块拼图，在浏览器中实时求解 | **96%** (48/50) | 12.3 s | $0.00003 |
| 🟩 | `geetest-v4-slider-analysis` | 滑块拼图离线分析：输入图片，输出偏移量 | **100%** (40/40) | 约 1 s | $0.00003 |

> [!NOTE]
> **测试方式。** 每个服务在 Docker 中求解 50 次，10 个并发，每个任务使用独立的住宅代理，目标为公开演示页（`capmonster.cloud`、`gt4.geetest.com`）。只有目标服务端接受了 token 才算通过。未通过的案例都不是模型答错：reCAPTCHA 是 Google 拒绝了会话，GeeTest 是通过代理下载图片失败。完整记录见 [`docs/results.md`](docs/results.md)。

<br>

## 🧠 模型

morioh 使用 [OpenRouter 的 Decisions API](https://openrouter.ai/docs/guides/features/decisions-v1)，这是决策模型的开放标准，任何通过它提供的模型都可以驱动所有服务。morioh 只提两类问题：

| 问题 | 示例 | 回答 | 用于 |
|---|---|---|---|
| `noul`（是 / 否） | "这个方格里有公交车吗？" | 0 到 1 之间的概率 | reCAPTCHA |
| `box`（在哪里） | "图中的缺口在哪里？" | 一个边界框 | 可选：GeeTest 没有它也能求解 |

用两个环境变量选择后端：

| 后端 | `MORIOH_MODEL_URL` | `MORIOH_MODEL` | 密钥 |
|---|---|---|---|
| 🌐 OpenRouter | `https://openrouter.ai` | `liquid/d1.2`、`typesafe/jev-1.14` 等 | `OPENROUTER_API_KEY` |
| ☁️ Liquid API | `https://api.liquid.ai` | `d1.3-ultra`、`d1.3`、`d1.2` | `LIQUID_API_KEY` |
| 💻 本地 | `http://127.0.0.1:8765` | `d1-2B` | 无 |

Liquid 自己的 API 保留其原生格式，下面的基准测试就是在那里跑的。其他所有地址（包括本地）都使用 Decisions API。`d1` 系列也已上架 OpenRouter（`liquid/d1.3-ultra` 等）。

> [!IMPORTANT]
> **已在 reCAPTCHA 上测试 OpenRouter 上的 10 个 decision 模型（每个 25 次）；GeeTest 只测了 `d1` 系列和 Jev。** 详细结果和每千次成本见 [docs/results.md](docs/results.md)。欢迎提交其他模型的结果，见[参与贡献](#-参与贡献)。

| 模型 | 提供方 | 服务方式 | reCAPTCHA v2 | GeeTest 滑块（40 道存档） | 状态 |
|---|---|---|:-:|:-:|:-:|
| `d1.3-ultra` | Liquid AI | Liquid API | 48/50 | 40/40 | ✅ 已测试 |
| `d1.3` | Liquid AI | Liquid API | 未测 | 40/40 | ✅ 已测试 |
| `d1.2` | Liquid AI | Liquid API | 有通过记录，未批量测试 | 40/40 | ✅ 已测试 |
| `d1-2B` | Liquid AI | 本地，开源权重 | 未测 | 40/40 | ✅ 已测试 |
| `liquid/d1.3` | Liquid AI | OpenRouter | 25/25 | 未测试 | ✅ 已测试 |
| `liquid/d1.3-ultra` | Liquid AI | OpenRouter | 25/25 | 未测试 | ✅ 已测试 |
| `typesafe/jev-1.14` | TypeSafe | OpenRouter | 24/25 | 40/40 | ✅ 已测试 |
| `cloudflare/clef-flash` | Cloudflare | OpenRouter | 24/25 | 未测试 | ✅ 已测试 |
| `respan/span-02` | Respan | OpenRouter | 23/25 | 未测试 | ✅ 已测试 |
| `microsoft/microsoft-decision-1.1` | Microsoft | OpenRouter | 22/25 | 未测试 | ✅ 已测试 |
| `perplexity/pplx-decider-v1.2` | Perplexity | OpenRouter | 21/25 | 未测试 | ✅ 已测试 |
| `perplexity/pplx-decider-flash-v1.2` | Perplexity | OpenRouter | 20/25 | 未测试 | ✅ 已测试 |
| `google/gemini-decision-2` | Google | OpenRouter | 20/25 | 未测试 | ✅ 已测试 |
| `baseten/joey-1` | Baseten | OpenRouter | 12/25 | 未测试 | ⚠️ 较弱 |
| *你的模型* | | OpenRouter 或本地 | | | ⏳ 征集中 |

<details>
<summary><b>在本地运行 <code>d1-2B</code></b></summary>

<br>

[`model/server.py`](model/server.py) 通过 Decisions API（`POST /api/v1/decisions`）提供开源权重：

```sh
uv venv -p 3.12 model/.venv
VIRTUAL_ENV=model/.venv uv pip install -r model/requirements.txt
cd model && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765
```

在 M3 Pro 上每张图约 1.3 s，一次处理一个请求。在 Docker 容器内请使用 `http://host.docker.internal:8765`。权重（3.6 GB）从 Hugging Face 下载，适用 LFM Open License v1.0。

</details>

<details>
<summary><b>测试其他模型</b></summary>

<br>

如果模型在 OpenRouter 上，设置 `MORIOH_MODEL_URL=https://openrouter.ai` 并在 `MORIOH_MODEL` 中填入模型 id。如果不在，就像 `model/server.py` 那样写一个响应 `POST /api/v1/decisions` 的小服务。然后为每个服务跑一批实时求解，并提交 PR 在上表中加一行。

</details>

<br>

## ✨ 特性

| | |
|---|---|
| 🧩 **插件式服务** | 每种验证码一个目录，有独立的输入校验。新增厂商不影响其他服务。 |
| ⚡ **为并发设计** | 异步任务队列驱动浏览器池，大小由 `MORIOH_BROWSER_CONCURRENCY` 设置。 |
| 🌍 **按任务配置代理** | 每个任务可以带自己的代理，每次求解使用独立的 IP 和会话。 |
| 🖱️ **拟人化操作** | 曲线鼠标轨迹、偏离中心的点击、有节奏的拖动。 |
| ✅ **服务端校验** | 可选择把 token 回放到目标站点自己的接口并返回结果。 |
| 📊 **记录与统计** | 每次求解一条 JSONL 记录（不含 token 和 IP），由 `/v1/stats` 汇总。 |
| 🐳 **Docker** | 在 Sway 下运行有头 Chromium，可通过 noVNC 实时观看。 |

<br>

## 🚀 快速开始

```sh
npm install
npm run check && npm test
OPENROUTER_API_KEY=... MORIOH_MODEL_URL=https://openrouter.ai MORIOH_MODEL=liquid/d1.2 npm run api
```

提交任务并轮询：

```sh
curl -s -X POST http://127.0.0.1:8787/v1/tasks \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'

curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

或者在 Docker 中运行，并在 http://127.0.0.1:6080/vnc.html 观看浏览器：

```sh
docker compose build
LIQUID_API_KEY=... MORIOH_API_TOKEN=... docker compose up -d   # 或 OPENROUTER_API_KEY，见“模型”
```

<details>
<summary><b>任务参数</b></summary>

<br>

| 服务 | 必填 | 可选 |
|---|---|---|
| `recaptcha-v2` | `siteKey`、`domain` | `maxRounds` |
| `geetest-v4-slider` | `captchaId`、`domain` | `maxAttempts`、`riskType` |
| 两者通用 | | `proxy`、`userAgent`、`pace`、`verifyEndpoint` |

在 `POST` 上加 `?wait=<秒数>` 可阻塞等待任务完成。带上 `Idempotency-Key` 请求头可以安全重试。

</details>

<details>
<summary><b>API 参考</b></summary>

<br>

| 方法 | 路径 | |
|---|---|---|
| `POST` | `/v1/tasks` | 提交任务 |
| `GET` | `/v1/tasks/:id` | 状态和结果 |
| `DELETE` | `/v1/tasks/:id` | 取消排队中的任务 |
| `GET` | `/v1/runs/:id` | 已完成任务的运行记录 |
| `POST` | `/v1/verify` | 把 token 回放到目标站点的校验接口 |
| `GET` | `/v1/stats` | 成功率、耗时和成本 |
| `GET` | `/v1/health` | 存活检查和模型配置 |

配置 `MORIOH_API_TOKEN` 后，每个请求都需要携带 `Authorization: Bearer $MORIOH_API_TOKEN`。

</details>

<br>

## 🏗️ 架构

```text
src/
├── core/        浏览器池 · 代理 · 任务队列 · HTTP API · 模型客户端
├── services/
│   ├── recaptcha/v2/
│   └── geetest/v4/slider/
└── apps/        API 服务 · CLI 工具
model/           本地 d1-2B 服务（Python）
```

依赖只能向下：各服务只引用 `core`，彼此之间不互相引用，由 `npm run check` 强制执行。

<br>

## 🤝 参与贡献

欢迎贡献！目前最需要的是：

- 🧠 **其他模型的基准测试**，补充[模型表](#-模型)
- 🧩 **新的验证码类型**（hCaptcha、Turnstile、GeeTest 其他模式等）
- 🌐 **演示页以外目标站点的实测结果**

接入新的验证码：新建 `src/services/<vendor>/<version>[/<type>]/`，实现 [`src/core/contract.ts`](src/core/contract.ts) 中的 `Service`，并在 [`src/services/index.ts`](src/services/index.ts) 中注册。提交 PR 前请运行 `npm run check && npm test`。

<br>

## ⚠️ 已知限制

- 测试只覆盖了公开演示页，真实站点对会话的风控可能更严格。
- 在 reCAPTCHA 上，每次尝试的首次提交从未被接受（0/16），即使答案看起来正确，所以大多数求解需要第二轮。
- 单个 IP 大约在 9 到 17 次尝试后被封，请使用轮换代理。
- GeeTest 求解器会再下载一次图片，而不是复用组件自己的响应。

<br>

## 🛡️ 负责任使用

morioh 是一个研究项目。请只在你拥有或获得授权的系统上运行。对他人的站点使用可能违反其服务条款和相关法律。

## 📄 许可证

[Apache-2.0](LICENSE)。模型权重不包含在本仓库中，适用各自的许可证。
