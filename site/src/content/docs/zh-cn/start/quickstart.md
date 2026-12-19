---
title: 快速开始
description: 在本机运行 API 并求解第一个验证码。
---

需要 Node.js 22 或更高版本，以及一个决策模型的 API 密钥。[OpenRouter](https://openrouter.ai) 最简单：一个密钥即可使用许多决策模型。

## 安装

```sh
git clone https://github.com/ichioda/captain
cd captain
npm install
npx patchright install chromium
npm run build
```

第二条命令会下载求解器使用的 Chromium。

## 启动 API

```sh
export OPENROUTER_API_KEY=sk-or-...
export CAPTAIN_MODEL_URL=https://openrouter.ai
export CAPTAIN_MODEL=typesafe/jev-1.14
npm run api
```

API 监听 `http://127.0.0.1:8787`。检查一下：

```sh
curl -s http://127.0.0.1:8787/v1/health
```

## 求解验证码

提交任务。`?wait=60` 会让请求阻塞到任务完成，最多 60 秒：

```sh
curl -s -X POST 'http://127.0.0.1:8787/v1/tasks?wait=60' \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'
```

完成的任务如下：

```json
{
  "id": "…",
  "status": "success",
  "token": "…",
  "estimatedCost": 0.00003,
  "latency": 12300
}
```

不加 `?wait` 时，请求会立即返回 `202`。轮询 `GET /v1/tasks/<id>`，直到 `status` 不再是 `pending`；响应中的 `pollAfterMs` 告诉你何时再次轮询。

## 下一步

- [用 Docker 运行](/zh-cn/start/docker/)，同时求解多个验证码。
- [选择模型](/zh-cn/guides/models/)，托管或本地。
- 阅读 [API 参考](/zh-cn/guides/api/)。
