---
title: 快速开始
description: 安装 Captain，启动 API，并求解一个演示验证码。
---

本页介绍如何直接在本机运行 Captain。如需在容器中运行，请看 [Docker](/zh-cn/start/docker/)。

## 1. 安装

**macOS 和 Linux**

```sh
curl -fsSL https://captain.udp.re/install.sh | sh
```

**Windows（PowerShell）**

```powershell
irm https://captain.udp.re/install.ps1 | iex
```

安装程序不需要管理员权限。它会下载 Captain 和 Chromium，如果没有 Node.js 22 或更高版本，也会一并下载。除浏览器外，所有内容都安装在 `~/.captain` 中，`captain` 命令会加入 `PATH`。

Captain 需要 `openssl` 来生成本地证书。macOS 和大多数 Linux 系统已自带。在 Windows 上可以使用 Git 自带的版本，如果找不到，安装程序会提示你。

## 2. 填写模型密钥

打开 `~/.captain/.env`，填入你的 [OpenRouter](https://openrouter.ai) 密钥：

```ini
OPENROUTER_API_KEY=sk-or-...
CAPTAIN_MODEL_URL=https://openrouter.ai
CAPTAIN_MODEL=liquid/d1.3
```

其他方式见[选择模型](/zh-cn/guides/models/)。

## 3. 启动 API

打开新的终端并运行：

```sh
captain start
```

在另一个终端中检查服务是否已启动：

```sh
curl -s http://127.0.0.1:8787/v1/health
```

`model.configured` 应为 `true`。如果是 `false`，说明缺少对应模型服务的密钥。

## 4. 求解验证码

下面的任务会求解 GeeTest 公开演示中的滑块拼图。运行时会打开一个浏览器窗口。

```sh
curl -s -X POST 'http://127.0.0.1:8787/v1/tasks?wait=60' \
  -H 'content-type: application/json' \
  -d '{"type":"geetest-v4-slider","captchaId":"54088bb07d2df3c46b79f80300b0abbe","domain":"gt4.geetest.com"}'
```

`?wait=60` 让请求最多等待 60 秒。完成的任务如下：

```json
{
  "id": "tsk_…",
  "status": "success",
  "token": "{\"lot_number\":\"…\", …}",
  "estimatedCost": 0.00003,
  "latency": 12300
}
```

如果 60 秒后任务仍在运行，会返回 `"status": "pending"`。继续轮询，直到状态改变：

```sh
curl -s http://127.0.0.1:8787/v1/tasks/<id>
```

如果 `status` 是 `fail` 或 `error`，请在[故障排查](/zh-cn/guides/troubleshooting/)中查找对应的 `reason`。

## 更新或移除 Captain

Captain 会在启动时以及运行期间每 6 小时检查一次新版本。更新在后台安装，空闲 10 分钟后自动重启。配置和运行记录会保留。

| 操作 | 命令 |
|---|---|
| 立即更新 | `captain update` |
| 关闭或开启自动更新 | `captain autoupdate off`、`captain autoupdate on` |
| 查看已安装的版本 | `captain version` |

要移除 Captain，请删除 `~/.captain`，并从 `PATH` 中去掉其中的 `bin` 文件夹。

## 下一步

- [工作原理](/zh-cn/start/how-it-works/)：从提交任务到拿到 token 之间发生了什么。
- [reCAPTCHA v2](/zh-cn/captchas/recaptcha-v2/) 和 [GeeTest v4 滑块](/zh-cn/captchas/geetest-v4-slider/)：每种验证码的字段。
- [Docker](/zh-cn/start/docker/)：同时运行多个浏览器。
