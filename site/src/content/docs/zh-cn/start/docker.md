---
title: Docker
description: 在容器中运行 API 和浏览器池。
---

容器在 Sway 合成器下运行有头 Chromium，并提供 noVNC 画面，可以实时观看浏览器操作。基准测试使用的就是这套环境。

```sh
git clone https://github.com/ichioda/captain
cd captain
docker compose build
```

带上模型密钥和 API 令牌启动：

```sh
export OPENROUTER_API_KEY=sk-or-...
export CAPTAIN_MODEL_URL=https://openrouter.ai
export CAPTAIN_MODEL=typesafe/jev-1.14
export CAPTAIN_API_TOKEN=$(openssl rand -hex 24)
docker compose up -d
```

| 端口 | 用途 |
|---|---|
| `127.0.0.1:8787` | HTTP API |
| `127.0.0.1:6080` | noVNC：打开 http://127.0.0.1:6080/vnc.html 观看 |

两个端口都只绑定在本机。设置了 `CAPTAIN_API_TOKEN` 后，每个 API 请求都需要 `Authorization: Bearer $CAPTAIN_API_TOKEN` 请求头。

## 并发

`CAPTAIN_BROWSER_CONCURRENCY` 设置同时求解的浏览器数量（compose 文件默认 10）。每个都是完整的浏览器，请按机器的内存和 CPU 调整。多出的任务在队列中等待；等待超过 `CAPTAIN_QUEUE_TIMEOUT_MS`（5 分钟）的任务以 `queue_timeout` 失败。

## 在 Docker 中使用本地模型

要使用宿主机上运行的开源权重模型（见[模型](/zh-cn/guides/models/)），让容器指向宿主机：

```sh
export CAPTAIN_MODEL_URL=http://host.docker.internal:8765
export CAPTAIN_MODEL=d1-2B
docker compose up -d
```
