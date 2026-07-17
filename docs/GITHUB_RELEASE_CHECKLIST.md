# GitHub 发布清单

这份清单用于把 RedBook Operator 作为公开源码项目发布，并提高 GitHub 与搜索引擎中的可发现性。

## Repository About

建议填写以下仓库描述：

```text
本地自托管的小红书 / RedNote / XHS 内容采集、AI 线索分析、文案管理与串行发布工作台
```

Homepage 可以留空，或在有独立文档站后再填写。

建议添加以下 Topics，全部使用小写：

```text
xiaohongshu
rednote
xhs
browser-automation
content-operations
social-media-automation
ai-analysis
self-hosted
playwright
vue3
fastify
sqlite
nodejs
javascript
```

## 仓库设置

- 开启 Issues，允许用户直接提交普通 Issue。
- 开启 Discussions 仅在确实准备维护社区问答时使用。
- 开启 Dependabot alerts、Secret scanning 和 Push protection。
- 确认默认分支为 `main`。
- 在 About 区域勾选 Releases；Packages 和 Deployments 暂时可以关闭。

## Social Preview

GitHub 社交预览建议使用 `1280 x 640` 的 PNG 或 JPG，文件小于 1 MB。画面只保留：

- RedBook Operator / 红薯工作台
- 内容采集、AI 分析、文案与发布队列
- 使用虚构演示数据自动生成的工作台截图

截图中不得出现手机号、用户 ID、真实评论、访问令牌、API Key 或推广口令；优先执行 `npm run docs:screenshots` 重新生成。

## 首次公开前

```bash
npm ci
npm run install:browser
npm run check
git status --short
git ls-files
```

逐项确认：

- `.env.local` 未被 Git 跟踪。
- `data/`、`dist/`、浏览器 profile 和 AI 密钥未被 Git 跟踪。
- README 中的仓库地址、命令、端口和路由正确。
- 本地 `npm run check` 已通过。
- 普通 Issue 入口可用。
- 创建 `v0.1.0` Release，并概述主要功能、已知限制和升级注意事项。

## 推荐 Release 标题

```text
v0.1.0 - 首个公开版本
```

推荐 Release 摘要：

```text
RedBook Operator 首个公开版本，提供本地多账号会话、帖子与评论采集、可选 AI 线索分析、文案库、发布队列、串行批量发布和发布结果检查。
```
