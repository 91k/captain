<p align="center">
  <img src="docs/banner.jpg" alt="morioh" width="100%">
</p>

<p align="center">
  <strong>基于决策模型与真实浏览器的验证码求解框架。</strong><br>
  输出概率与边界框，而不是文本。
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

---

**morioh** 驱动有头 Chromium 浏览器，向 Liquid 的 `d1` 决策模型发起关于验证码图片的结构化提问——例如 *“这个方格里有没有公交车？”* 或 *“缺口在哪里？”*。模型直接返回概率与边界框，而非自由文本。既可接入 Liquid 托管 API，也可在本地运行开源权重的 `d1-2B`。

## 支持的验证码

| 服务（API `type`） | 求解范围 | 校验通过 | 中位耗时 | 单次模型成本 |
| --- | --- | --- | --- | --- |
| `recaptcha-v2` | reCAPTCHA v2 图片验证：3×3 静态/动态网格、4×4 方格 | **48/50** | 15.9 s | 约 $5e-5 |
| `geetest-v4-slider` | GeeTest v4 滑块，浏览器实时求解 | **48/50** | 12.3 s | 约 $3e-5 |
| `geetest-v4-slider-analysis` | GeeTest v4 滑块，离线模式：输入图片，输出滑动偏移量 | **40/40** 存档 | n/a | 1 次调用 |

“校验通过”指目标服务端接受了最终 token。50 次测试在 Docker 中并发 10 个任务、通过住宅代理运行，使用 `d1.3-ultra` 针对公开演示页（reCAPTCHA 使用 `capmonster.cloud`，GeeTest 使用 `gt4.geetest.com`）。在保存的 40 道 GeeTest 样本上，`d1.2`、`d1.3`、`d1.3-ultra` 以及本地 `d1-2B` 均为 **40/40**。完整实验记录、成本与失败分析见 [docs/results.md](docs/results.md)。

少量未通过的案例均源于会话或网络问题，而非模型本身：reCAPTCHA 是 Google 拒绝了会话，GeeTest 则是代理下载图片失败。

## 快速开始

```sh
npm install
npm run check && npm test
LIQUID_API_KEY=... npm run api        # http://127.0.0.1:8787
```

创建并查询任务：

```sh
curl -s -X POST http://127.0.0.1:8787/v1/tasks \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'

curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

**任务参数：**
- `recaptcha-v2` 必填 `siteKey` 和 `domain`（可选 `maxRounds`）。
- `geetest-v4-slider` 必填 `captchaId` 和 `domain`（可选 `maxAttempts`）。
- 两者均支持可选的 `proxy`、`userAgent`、`pace` 和 `verifyEndpoint`。

### Docker 部署

在 Sway 下运行有头 Chromium，可通过 noVNC（`http://127.0.0.1:6080/vnc.html`）实时查看画面：

```sh
docker compose build
LIQUID_API_KEY=... MORIOH_API_TOKEN=... docker compose up -d
```

配置 `MORIOH_API_TOKEN` 后，所有 API 请求均需携带 `Authorization: Bearer $MORIOH_API_TOKEN`。

## 选择模型

| 后端 | `MORIOH_LIQUID_BASE_URL` | `MORIOH_LIQUID_MODEL` | 密钥 |
| --- | --- | --- | --- |
| Liquid API（默认） | `https://api.liquid.ai` | `d1.2`, `d1.3`, `d1.3-ultra` | `LIQUID_API_KEY` |
| 开源权重（本地） | `http://127.0.0.1:8765` | `d1-2B` | 无 |

[`model/server.py`](model/server.py) 使用与托管 API 完全一致的请求/响应格式提供 `d1-2B` 服务，因此客户端无需修改任何代码：

```sh
uv venv -p 3.12 model/.venv
VIRTUAL_ENV=model/.venv uv pip install -r model/requirements.txt
cd model && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765
```

在 M3 Pro 上单张图片推理约需 1.3 s（串行处理）。从 Docker 容器内访问时，请将 `MORIOH_LIQUID_BASE_URL` 指向 `http://host.docker.internal:8765`。

## 目录结构

```text
src/core/       浏览器、代理、任务存储、HTTP 服务、模型客户端
src/services/   每种验证码一个目录：recaptcha/v2、geetest/v4/slider
src/apps/       API 服务与 CLI 工具
model/          本地 d1-2B 服务（Python）
```

`node scripts/check-layers.mjs` 负责校验单向依赖规则：各 service 只能引用 `core`，彼此之间不能相互引用。

## 已知限制

- 目前仅在公开演示页完成测试，真实生产站点可能对会话风控更严格。
- 在 reCAPTCHA 上，每次尝试的首次提交均未被接受（0/16），即使答案看起来正确。
- 根据请求节奏不同，单个 IP 大约在 9–17 次尝试后会被封禁。
- GeeTest 求解器目前会通过代理重复下载图片，后续应直接复用组件自身的响应。

## 参与贡献

欢迎贡献新的验证码类型及更多目标站点的实测结果。

1. 新建目录 `src/services/<vendor>/<version>[/<type>]/`。
2. 实现 [`src/core/contract.ts`](src/core/contract.ts) 中的 `Service` 接口，并在该目录的 `index.ts` 中导出。
3. 在 [`src/services/index.ts`](src/services/index.ts) 中注册。
4. 提交 PR 前运行 `npm run check && npm test`。

## 负责任使用

本项目仅用于研究目的。请仅在你拥有或获得明确授权的系统上使用；对第三方站点运行可能违反其服务条款及相关法律法规。

## 许可证

Apache-2.0。`LiquidAI/d1-2B` 模型权重不包含在本仓库中，其使用受 LFM Open License v1.0 约束。
