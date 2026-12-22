---
title: GeeTest v4 滑块
description: geetest-v4-slider 服务的任务字段、方法和限制。
---

`geetest-v4-slider` 服务在浏览器中打开滑块拼图，找到缺口，并把拼图块拖进去。如果只有保存的图片、不需要浏览器，请使用[滑块图片分析](/zh-cn/captchas/slide-analysis/)。

## 示例

```json
{
  "type": "geetest-v4-slider",
  "captchaId": "54088bb07d2df3c46b79f80300b0abbe",
  "domain": "gt4.geetest.com",
  "verifyEndpoint": "https://gt4.geetest.com/demo/login"
}
```

token 是一个 JSON 字符串，包含 `lot_number`、`captcha_output`、`pass_token` 和 `gen_time`，也就是站点后端发送给 GeeTest 的值。

## 字段

| 字段 | 必填 | 说明 |
|---|:-:|---|
| `captchaId` | 是 | 32 位的 GeeTest v4 id |
| `domain` | 是 | 站点主机名。也可以传 `url`，Captain 会取其中的主机名。 |
| `verifyEndpoint` | | 站点自己的校验。Captain 按 GeeTest 演示的方式，用 `GET` 把 token 中的值作为查询参数发送。 |
| `maxAttempts` | | 放弃前的最大拖动次数，1 到 10，默认 3 |
| `riskType` | | GeeTest 的风险类型，默认 `slide` |
| `proxy` | | 此任务使用的 HTTP 代理：`http://user:pass@host:port` |
| `userAgent` | | 替换浏览器的 user agent |
| `pace` | | 缩放鼠标和等待的延迟，最大 4，默认 1 |

## 如何找到缺口

1. Captain 下载组件加载的背景图和拼图块，因此知道拼图块的准确形状。
2. 它让拼图块的轮廓沿所在的行滑动。缺口就是轮廓内侧比外侧更暗的位置。
3. 如果某个位置明显领先，就直接采用。如果两个位置接近，则由模型给出的边界框决定。

仅靠扫描就解出了全部 40 道存档题，因此不支持 `box` 的模型也能用于此服务，但仍需要配置一个模型。

## 限制

- 只支持滑块题，其他题型会以 `no_grid` 失败。
- Captain 会通过任务的代理再下载一次图片，下载失败会结束任务。50 次基准测试中的两次失败都由此造成。
- GeeTest 只接受几个像素以内的误差，偏差 6 px 的拖动会被拒绝。
