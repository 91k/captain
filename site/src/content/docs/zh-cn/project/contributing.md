---
title: 参与贡献
description: 接入验证码、测试模型，或分享你的发现。
---

欢迎贡献。目前最需要的是：

- **其他模型的基准测试**，补充[模型表](/zh-cn/models/)。
- **新的验证码类型**：hCaptcha、Turnstile、GeeTest 其他模式。
- **演示页以外目标站点的实测结果**。

也欢迎通过 issue 提交 bug 和想法。

## 测试一个模型

1. 让 captain 指向它：设置 `CAPTAIN_MODEL_URL` 和 `CAPTAIN_MODEL`，见[模型](/zh-cn/guides/models/)。不在 OpenRouter 上的模型，可以像 `model/server.py` 那样包装成一个响应 `POST /api/v1/decisions` 的小服务。
2. 为每个服务跑一批，并设置校验选项，让目标站点确认每个 token。
3. 提交 PR，在模型表中加一行，并在数字旁注明环境（代理、并发、日期）。

## 接入新的验证码

代码分三层，依赖只能向下：

```text
src/
├── core/        浏览器池 · 代理 · 任务队列 · HTTP API · 模型客户端
├── services/    每种验证码一个目录
│   ├── recaptcha/v2/
│   └── geetest/v4/slider/
└── apps/        API 服务 · CLI 工具
```

1. 新建 `src/services/<vendor>/<version>[/<type>]/`。
2. 实现 `src/core/contract.ts` 中的 `Service`：一个 `id`（即 API 的 `type`）、严格的输入校验和 `run()`。
3. 在该目录的 `index.ts` 中导出，并在 `src/services/index.ts` 中注册。
4. 运行 `npm run check && npm test`。`check` 也会检查分层：服务可以引用 `core`，但不能引用其他服务。

运行记录中不要包含机密：不要有 token、密钥、IP 或 user agent。core 会尽量脱敏，但服务本来就不应该把机密交给它。
