---
title: 滑块图片分析
description: 不用浏览器，从一张拼图图片得到滑动距离。
---

`geetest-v4-slider-analysis` 服务接收一张滑块拼图的图片，返回拼图块需要移动的距离。它不打开浏览器，也不访问验证码服务。

:::caution
此服务需要 Liquid API。它必须同时找到拼图块和缺口，而 OpenRouter 和本地服务使用的 Decisions API 每个问题只返回一个边界框。
:::

## 示例

```json
{
  "type": "geetest-v4-slider-analysis",
  "image": "data:image/png;base64,iVBORw0…",
  "dpr": 2
}
```

token 是以 CSS 像素表示的距离，例如 `dx=110.2,dy=0.0`。

## 字段

| 字段 | 必填 | 说明 |
|---|:-:|---|
| `image` | 是 | base64 编码的 PNG 或 JPEG，可带 data URL 前缀 |
| `dpr` | | 截图的设备像素比，默认 1 |
| `tolerance` | | 缺口与拼图块的高度差上限，以拼图块高度的比例表示，默认 0.15 |
| `metric` | | 形状比较方式：`bboxIou`（默认）或 `alignedIou` |
| `instructions` | | 替换发送给模型的问题 |
| `verify` | | 在运行记录中加入本地纹理检查，不影响答案，默认 `true` |

## 工作方式

1. 模型框出图中每个不同的形状。
2. 比周围更亮的形状中，最靠左的是拼图块。
3. 排除与拼图块不在同一高度的缺口。
4. 剩余缺口中，形状与拼图块最接近的就是目标。

如果没有找到拼图块或缺口，任务会以 `slide_no_target` 失败。`GET /v1/runs/:id` 返回的运行记录会列出每个形状及其被排除的原因。

## 限制

此服务只在三张保存的截图上试过，三次都选对了缺口。如果拼图块不比背景亮，就会漏掉它。[模型测试结果](/zh-cn/models/)页面上的 40/40 属于[浏览器滑块服务](/zh-cn/captchas/geetest-v4-slider/)，它知道拼图块的准确形状。
