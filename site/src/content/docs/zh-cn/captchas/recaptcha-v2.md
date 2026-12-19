---
title: reCAPTCHA v2
description: 在真实浏览器中求解图片验证。
---

**服务：** `recaptcha-v2` · **模型问题：** `noul` · **校验通过：** 48/50（d1.3-ultra），9/10（Jev 1.14）

求解器在目标站点的主机名下加载 reCAPTCHA 组件，点击复选框，然后逐轮回答图片题，直到 Google 签发 token。

## 输入

| 字段 | 必填 | |
|---|:-:|---|
| `siteKey` | ✓ | 站点的 reCAPTCHA 密钥 |
| `domain` | ✓ | 站点主机名（也可以改传 `url`） |
| `maxRounds` | | 放弃前的轮数，默认 8 |
| `proxy` | | `http://user:pass@host:port`，每个任务一个 |
| `userAgent` | | 覆盖浏览器的 user agent |
| `pace` | | 缩放拟人化延迟，0 到 4 |
| `verifyUrl` | | 承载站点自身校验的页面，用于确认 token |
| `verifyEndpoint` | | 接受 `{"recaptchaToken": …}` 的接口 |

```json
{
  "type": "recaptcha-v2",
  "siteKey": "6LfAuT8rAAAAACJ5tdL0Tnl2rou_3Ypio5xKHXx0",
  "domain": "capmonster.cloud",
  "verifyUrl": "https://capmonster.cloud/en/demo/recaptcha-v2"
}
```

## 支持的题型

- **3x3 静态网格：** 每个方格位置一个问题，一次模型调用完成。
- **3x3 动态网格**（"click verify once there are none left"）：新方格出现时再询问。
- **4x4 方格题：** 在 Liquid API 上用一个区域问题，在 Decisions API 上用按位置的问题。
- **不确定的方格：** 概率在 0.35 到 0.65 之间的方格会被单独再问一次；如果仍不确定，求解器会刷新而不是猜测。

## 注意事项

- Google 很少接受一次尝试中的首次提交（实测 0/16），即使答案看起来正确，所以大多数求解需要第二轮。
- 单个 IP 大约在 9 到 17 次尝试后被封，取决于节奏。请为每个任务配置独立代理。
- 只有目标站点接受了 token，才算真正求解成功。请用 `verifyUrl` 或 `verifyEndpoint` 校验。
