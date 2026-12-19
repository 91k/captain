---
title: 模型
description: 选择托管或本地的决策模型，并查看已测试的模型。
---

captain 使用 [OpenRouter 的 Decisions API](https://openrouter.ai/docs/guides/features/decisions-v1)，这是决策模型的开放标准。决策模型不生成文本，而是在一次前向计算中回答结构化问题。captain 只提两类问题：

| 问题 | 示例 | 回答 | 用于 |
|---|---|---|---|
| `noul`（是或否） | "这个方格里有公交车吗？" | 0 到 1 之间的概率 | reCAPTCHA v2 |
| `box`（在哪里） | "图中的缺口在哪里？" | 一个边界框 | GeeTest 可选 |

任何能用图片回答 `noul` 的模型都可以驱动所有实时服务。`box` 是可选的：GeeTest 滑块通过扫描拼图块的轮廓来定位缺口，只在难以区分时才用边界框来判定。

## 选择后端

用两个环境变量选择模型：

| 后端 | `CAPTAIN_MODEL_URL` | `CAPTAIN_MODEL` | 密钥 |
|---|---|---|---|
| OpenRouter | `https://openrouter.ai` | `typesafe/jev-1.14`、`liquid/d1.3-ultra` 等 | `OPENROUTER_API_KEY` |
| Liquid API | `https://api.liquid.ai` | `d1.3-ultra`、`d1.3`、`d1.2` | `LIQUID_API_KEY` |
| 本地 | `http://127.0.0.1:8765` | `d1-2B` | 无 |

Liquid 自己的 API 保留其原生格式。其他所有地址（包括本地）都使用 Decisions API。

模型 id 必须固定：`~typesafe/jev-latest` 这类别名会被拒绝，因为基准测试不能中途换模型。

列出 OpenRouter 上支持图片输入的决策模型：

```sh
curl -s 'https://openrouter.ai/api/v1/models?output_modalities=decisions&input_modalities=image'
```

## 已测试的模型

哪些模型测试过、成功率和每千次求解的成本，见[模型兼容性](/zh-cn/models/)。

## 提供方之间的差异

Decisions API 的各个提供方行为并不完全一致。captain 已处理目前遇到的差异：

- **图片尺寸。** Jev 拒绝短边小于约 290 px 的图片，而 reCAPTCHA 的方格约 100 px。客户端在发送给 Decisions API 之前，会把所有图片放大到至少 300 px。
- **边界框。** Decisions API 每个问题只返回一个框，而且大多数提供方根本不支持 `box`。提供方拒绝时，GeeTest 滑块只靠轮廓扫描判定，4x4 reCAPTCHA 网格改用按位置的是/否问题。
- **拒答。** 模型拒绝回答的问题会被视为未回答。

## 在本地运行开源权重

[`model/server.py`](https://github.com/ichioda/captain/blob/main/model/server.py) 在你自己的机器上通过 Decisions API 提供 Liquid 的开源权重 `d1-2B`：

```sh
uv venv -p 3.12 model/.venv
VIRTUAL_ENV=model/.venv uv pip install -r model/requirements.txt
cd model && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765
```

在 Apple M3 Pro 上每张图约 1.3 s，一次处理一个请求，所以本地调用免费但是串行。权重（3.6 GB）首次使用时从 Hugging Face 下载，适用 LFM Open License v1.0。该服务没有认证，请只在本机使用。
