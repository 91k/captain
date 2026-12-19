---
title: GeeTest v4 滑块
description: 滑块拼图，可在浏览器中实时求解，也可只分析一张图。
---

**服务：** `geetest-v4-slider`、`geetest-v4-slider-analysis` · **模型问题：** `box`，可选 · **校验通过：** 48/50（d1.3-ultra）

## 实时：`geetest-v4-slider`

在目标站点的主机名下打开 GeeTest 组件，读取背景图和拼图块，找到拼图块的位置，然后像真人一样拖过去。token 是组件的 validate 数据。

| 字段 | 必填 | |
|---|:-:|---|
| `captchaId` | ✓ | 32 位的 GeeTest v4 id |
| `domain` | ✓ | 站点主机名（也可以改传 `url`） |
| `riskType` | | 默认 `slide` |
| `maxAttempts` | | 默认 3，最多 10 |
| `proxy`、`userAgent`、`pace` | | 同 reCAPTCHA |
| `verifyEndpoint` | | 站点自身的校验，GeeTest 演示页风格的 GET |

```json
{
  "type": "geetest-v4-slider",
  "captchaId": "54088bb07d2df3c46b79f80300b0abbe",
  "domain": "gt4.geetest.com",
  "verifyEndpoint": "https://gt4.geetest.com/demo/login"
}
```

### 如何找到缺口

在拼图块边缘内外几个像素处采样其轮廓，然后沿背景图中所在的那一行滑动。缺口所在的位置，轮廓内侧一圈都比外侧暗。当最佳位置明显领先第二名时，直接以它为准；当两个位置很接近时（例如同一行有一个干扰缺口），由模型的 `box` 来判定。

由于大多数情况下只靠扫描就能判定，滑块也可以用不支持 `box` 的模型。在 40 道存档题上，完全不用模型也是 40/40。

## 离线：`geetest-v4-slider-analysis`

输入一张拼图图片，输出滑动距离，不需要浏览器。它需要支持 `box` 的模型（Liquid API、Jev 或本地 `d1-2B`）。

| 字段 | 必填 | |
|---|:-:|---|
| `image` | ✓ | base64 PNG 或 JPEG，data URL 或纯 base64 |
| `dpr` | | 截图的设备像素比 |
| `instructions` | | 覆盖发给模型的问题 |

token 是以 CSS 像素表示的 `dx=…,dy=…`。

## 注意事项

- 求解器会通过代理再下载一次背景图和拼图块。代理不稳定时这次下载可能失败（基准测试中 50 次失败 2 次）。
