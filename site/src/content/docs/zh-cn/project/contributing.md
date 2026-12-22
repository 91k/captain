---
title: 参与贡献
description: 搭建项目、测试模型或添加验证码。
---

目前最有用的贡献是测试新模型和支持新的验证码类型。欢迎在 [GitHub issues](https://github.com/ichioda/captain/issues) 报告问题。

## 搭建项目

```sh
npm install
npm run check
npm run build
node --test "dist/**/*.test.js"
```

`npm run check` 运行类型检查和导入规则检查。测试不需要浏览器或模型密钥。

## 测试一个模型

1. [连接模型](/zh-cn/guides/models/)。如果它不在 OpenRouter 上，请像 `model/server.py` 那样，用一个响应 `POST /api/v1/decisions` 的小型服务包装它。
2. 每种验证码在公开演示页面或你自己的站点上至少运行 25 个任务。设置 `verifyEndpoint`，让目标站点确认每个 token。
3. 把结果加入 `site/src/data/models.ts`。[模型测试结果](/zh-cn/models/)中的表格由该文件生成。
4. 提交 pull request，注明日期、并发数、代理类型和失败情况。

`scripts/solve-batch.mjs` 可以批量发送 reCAPTCHA 任务并输出汇总，配置方法见文件开头的注释。

## 添加验证码

代码分为三层：

| 文件夹 | 内容 | 可以导入 |
|---|---|---|
| `src/core/` | 队列、HTTP API、浏览器、代理、模型客户端 | `core` |
| `src/services/` | 每种验证码一个文件夹 | `core` 和自己的文件夹 |
| `src/apps/` | API 服务和命令行工具 | 全部 |

1. 创建 `src/services/<vendor>/<version>/`。如果有多种类型，再加一层类型文件夹。
2. 实现 [`src/core/contract.ts`](https://github.com/ichioda/captain/blob/main/src/core/contract.ts) 中的 `Service`，包括 `id`、严格的输入 schema 和 `run()` 函数。
3. 在该文件夹的 `index.ts` 中导出服务，并加入 `src/services/index.ts`。
4. 运行[搭建项目](#搭建项目)中的检查和测试。
5. 在 `site/src/content/docs/captchas/` 下添加页面，并列入 `site/astro.config.mjs`。

最重要的两条规则：

- **没有解出验证码时返回 `fail`，其他环节出错时抛出 `AppError`。** 调用者依赖这一区别。
- **不要把机密信息放进 `detail`。** 它会写入运行记录，因此不要包含 token、密钥、代理账号、IP 地址和 user agent。

## 发布新版本

1. 提高 `package.json` 中的 `version`。
2. 运行 `npm run release`，它会把构建结果打包到 `site/public/release/`。
3. 部署站点。已安装的 Captain 会自动更新。

## 修改文档

文档站点位于 `site/`。在其中运行 `npm install` 和 `npm run dev` 即可预览。每个英文页面在 `zh-cn/` 下都有相同路径的中文版本，请同时修改。
