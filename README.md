# RedBook Operator（红薯工作台）

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Vue 3](https://img.shields.io/badge/Vue-3.x-42b883?logo=vue.js&logoColor=white)](https://vuejs.org/)

一个面向小红书、RedNote、XHS 的本地自托管内容运营工作台，覆盖公开内容采集、评论线索整理、AI 意向分析、文案管理、发布队列和串行评论发布。

项目采用 Vue 3、Fastify、SQLite 和 Playwright 构建，所有业务数据、登录会话与 AI 密钥默认只保存在本机，适合个人运营者、小团队和希望研究浏览器自动化工作流的开发者。

> [!IMPORTANT]
> 本项目是非官方社区项目，与小红书及其关联公司没有隶属、授权或合作关系。“小红书”“RedNote”和相关标识归其权利人所有。使用者必须遵守适用法律、平台规则和账号使用政策，不得用于垃圾营销、骚扰、绕过验证、规避风控或其他滥用行为。

## 项目亮点

- **本地优先**：SQLite、浏览器 profile、运行日志和 AI 密钥均保存在本机 `data/` 目录。
- **多账号隔离**：每个运营账号使用独立浏览器资料，登录会话不会混用。
- **两类线索**：同时管理帖子线索和公开评论线索，支持时间、任务、回复价值和关键词组合筛选。
- **AI 可选**：支持 OpenAI、DeepSeek、通义千问、SiliconFlow、Anthropic、Ollama 和 OpenAI 兼容服务。
- **文案可控**：帖子评论与用户回复分别设置默认文案，可跟随默认、指定文案或使用任务自定义文案。
- **发布有保护**：单账号严格串行，提供每日上限、最短间隔、同帖上限、连续失败暂停和发布后检查。
- **不保存采集截图**：只保存业务所需的结构化字段和远程封面地址，减少磁盘占用。
- **PC 工作流**：面向桌面端连续操作设计，支持独立路由、分页、批量处理和站内确认弹窗。

## 工作流程

```mermaid
flowchart LR
    A[登录运营账号] --> B[创建采集任务]
    B --> C[关键词搜索或指定帖子]
    C --> D[采集帖子与公开评论]
    D --> E[本地规则或 AI 分析]
    E --> F[帖子线索与评论线索]
    F --> G[按文案库生成草稿]
    G --> H[发布队列复核]
    H --> I[逐条或串行批量发布]
    I --> J[检查平台显示结果]
```

## 界面预览

以下截图由 `npm run docs:screenshots` 使用隔离的虚构演示数据自动生成，不读取本机账号、数据库、评论、访问令牌或 API Key。

### 总览

![红薯工作台总览](./docs/images/overview.png)

### 帖子线索

![帖子线索筛选与处理](./docs/images/post-leads.png)

## 功能概览

### 账号与浏览器

- 使用可见 Chromium 窗口完成扫码或手机号验证码登录。
- 自动预填 `.env.local` 中配置的手机号，不保存小红书密码。
- 多账号 profile 独立存储，可在工作台内切换当前账号。
- “查看帖子”和“定位评论”统一复用当前运营浏览器登录态。
- 遇到验证码、登录失效、频率限制或安全验证时暂停自动流程，不尝试绕过平台验证。

### 采集任务

- 支持关键词搜索和指定帖子链接两种范围。
- 关键词、排除词使用标签录入，单任务最多 10 个关键词。
- 支持定时执行、增量分析、任务暂停、恢复、复制和归档。
- 评论采集支持一级评论、楼中楼、发布时间、地区、点赞数、回复数和父评论关系。
- 自动跳过当前登录账号发表的评论，并按平台 ID 去重。
- 评论采集并发可设置为 1 至 3 个页面；同一账号的发布始终串行。

### 线索与 AI

- 帖子和评论分别使用服务端分页。
- 支持按任务、时间、回复价值、状态和关键词筛选，并按价值、时间或互动量排序。
- AI 模式可选择继承全局、AI 分析并规则回退、仅本地规则或关闭分析。
- AI 保存评分、分类、原因、模型和时效/互动因素。
- 关键词推荐只在 AI 可用时启用，不使用无关关键词拼接兜底。

### 文案与发布

- 文案库分别维护帖子评论默认文案和用户回复默认文案。
- 支持 `{title}`、`{author}`、`{comment}` 变量和不可改写的固定后缀。
- 手动或批量生成时，AI 会读取当前实际生效的文案；AI 不可用时回退到模板。
- 未使用 AI 时只保留原版本，不显示版本切换；AI 返回优化内容后可在“原版本”和“AI 优化版”之间选择。
- 待发布文案支持编辑、删除、重新生成、风险提示和失败重试。
- 自动发布只处理用户明确勾选并确认的内容，可暂停、继续或停止。
- 发布后重新读取评论区，记录已显示、未确认或帖子失效。

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 前端 | Vue 3、Vue Router、Vite、Lucide Icons |
| API | Node.js 20+、Fastify、Zod |
| 数据 | SQLite、better-sqlite3 |
| 浏览器自动化 | Playwright、Chromium Persistent Context |
| AI 协议 | OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Ollama |
| 测试 | Vitest |

## 快速开始

### 环境要求

- Node.js 20 或更高版本
- npm 10 或更高版本
- 可运行桌面 Chromium 的图形环境
- 一个由你本人合法使用的小红书账号

开发和实测环境以 macOS 为主；Linux 和 Windows 欢迎社区验证与贡献。

### 1. 克隆项目

```bash
git clone https://github.com/Mr-xun/redbook-operator.git
cd redbook-operator
```

### 2. 安装依赖与 Chromium

```bash
npm ci
npm run install:browser
```

Playwright 每个版本需要匹配的浏览器文件，因此更新依赖后建议重新执行 `npm run install:browser`。

### 3. 配置本地环境

```bash
cp .env.example .env.local
```

编辑 `.env.local`：

```env
# 可选，仅用于在登录窗口中预填手机号。
XHS_PHONE=
```

不要把验证码、密码或 AI API Key 写入 `.env.example`。AI Key 请在工作台“设置 -> AI 分析模型”中配置。

### 4. 启动开发环境

```bash
npm run dev
```

- 工作台：<http://127.0.0.1:5173/>
- API：<http://127.0.0.1:4318/>

首次打开后进入“设置 -> 小红书账号”，点击“打开登录”并在可见浏览器中完成扫码或验证码登录。

### 5. 本地构建运行

```bash
npm start
```

`npm start` 会先构建前端，再启动 API 与本地预览服务。访问 <http://127.0.0.1:4173/>。

## 推荐操作顺序

1. 在“设置 -> 小红书账号”完成登录并确认账号已连接。
2. 在“设置 -> AI 分析模型”添加模型、加载模型列表并验证连接；不使用 AI 时可跳过。
3. 在“文案库”分别设置帖子评论默认文案和用户回复默认文案。
4. 新建采集任务，设置关键词或指定帖子、排除词、采集范围、AI 模式和文案来源。
5. 执行任务后，在“线索中心”筛选帖子或评论并生成文案。
6. 在“发布队列”逐条复核内容和风险提示。
7. 逐条发布，或勾选多条后启动串行自动发布。
8. 在运行记录和发布检查结果中复盘执行情况。

## AI 模型配置

每个服务商拥有独立的接口类型、Base URL、模型、鉴权方式、启用状态和 API Key。

| 服务类型 | 常见用途 |
| --- | --- |
| OpenAI Chat Completions | OpenAI 及大多数兼容服务 |
| OpenAI Responses | 支持 Responses API 的服务 |
| Anthropic Messages | Anthropic Claude |
| Ollama | 本机模型服务 |

API Key 分别保存到 `data/secrets/ai-provider-*.key`，文件权限设置为 `0600`。总览和普通配置接口不会返回完整密钥；只有打开模型管理时，专用本地接口才会把密钥回填到密码框。

> [!WARNING]
> 服务默认只监听 `127.0.0.1`。不要在没有鉴权、TLS 和网络访问控制的情况下把 API 端口暴露到公网，因为模型管理页面可以读取本机保存的完整 API Key。

## 数据与隐私

以下内容全部位于被 Git 忽略的 `data/` 目录：

```text
data/
├── redbook.sqlite          # 任务、线索、草稿、日志和配置
├── browser-profile/        # 默认账号浏览器会话
├── browser-profiles/       # 其他账号浏览器会话
└── secrets/                # 各 AI 服务商 API Key
```

备份时应停止服务后复制整个 `data/` 目录。公开 Issue、日志或截图前，请移除手机号、用户 ID、帖子访问令牌、评论内容、API Key 和浏览器 profile 信息。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 同时启动 API 和 Vite 开发服务 |
| `npm run dev:api` | 仅启动带 watch 的 API |
| `npm run dev:web` | 仅启动前端开发服务 |
| `npm run install:browser` | 安装 Playwright Chromium |
| `npm test` | 运行全部 Vitest 测试 |
| `npm run test:watch` | 监听模式运行测试 |
| `npm run build` | 构建前端生产产物 |
| `npm run check` | 依次运行测试和构建 |
| `npm run docs:screenshots` | 使用虚构演示数据重新生成 README 截图 |
| `npm start` | 构建并启动本地 API 与预览服务 |

## 页面路由

| 路径 | 页面 |
| --- | --- |
| `/overview` | 总览 |
| `/tasks` | 采集任务 |
| `/runs` | 运行记录 |
| `/leads/posts` | 帖子线索 |
| `/leads/comments` | 评论线索 |
| `/reviews/queue` | 发布队列 |
| `/reviews/library` | 文案库 |
| `/settings` | 设置 |

## 项目结构

```text
redbook-operator/
├── .github/                # Dependabot 依赖更新配置
├── docs/                   # GitHub 发布与维护文档
├── public/                 # 文档演示数据与虚构封面
├── scripts/                # 文档截图自动化脚本
├── server/                 # Fastify、SQLite、AI、调度器和浏览器执行器
├── src/                    # Vue 3 工作台
├── data/                   # 本地数据、会话和密钥，不提交 Git
└── package.json
```

## 当前限制

- 这是早期版本，尚未承诺稳定 API 或数据库迁移兼容性。
- 小红书网页结构变化可能导致采集、定位或发布流程失效。
- 当前只面向 PC 桌面环境，不提供手机端界面。
- 单账号发布必须串行；并发页面只用于评论采集。
- 项目不会绕过验证码、登录验证、频率限制或平台风控。
- 自动评分和文案仅作为辅助，发布前仍需要人工复核。

## 常见问题

### 点击“打开登录”后提示找不到浏览器

```bash
npm run install:browser
```

Linux 环境可能还需要：

```bash
npx playwright install --with-deps chromium
```

### 端口被占用

开发服务会为前端自动选择其他可用端口，但 API 固定使用 `4318`。请先停止占用该端口的进程后重试。

### AI 模型列表加载失败

检查 Base URL、鉴权方式和 API Key；部分兼容服务不提供模型列表，可直接手动填写模型名称并验证连接。

### 修改文案库后，已有草稿没有变化

草稿是生成时快照。请在发布队列点击“重新生成”，系统会按当前任务配置和最新默认文案生成新版本。

## 合规与安全边界

- 仅操作你有权使用的账号和公开内容。
- 遵守平台服务条款、社区规范、robots 约定及适用的数据保护和广告法律。
- 控制采集频率和发布数量，不得批量骚扰用户或制造虚假互动。
- 不得移除或规避验证码、安全验证、频控和封禁机制。
- 不要发布冒充消费者、虚假承诺、误导性价格或未经授权的推广内容。
- 开启自动发布前，逐条检查文案、目标位置和风险提示。

使用本项目产生的账号、内容、合规和业务风险由使用者自行承担。

## 问题与建议

发现 Bug、兼容性问题或有功能建议时，可以直接[创建 GitHub Issue](https://github.com/Mr-xun/redbook-operator/issues/new)。提交前请确认内容中不包含手机号、验证码、API Key、浏览器 profile、访问令牌或其他隐私数据。
