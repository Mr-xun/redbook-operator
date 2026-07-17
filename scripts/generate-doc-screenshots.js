import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { buildApp } from "../server/app.js";
import { Repository } from "../server/db.js";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(rootDir, "docs", "images");

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

export function seedDemoData(repository) {
  // 文档截图只使用内存数据库中的虚构数据，绝不读取本机 data/ 目录。
  repository.db.prepare(`
    UPDATE accounts
    SET name = '演示运营账号', platform_user_id = 'demo-user',
        platform_user_name = '内容运营演示号', phone_masked = NULL
    WHERE id = 'default'
  `).run();

  const noteTemplate = repository.createCopyTemplate({
    name: "订阅咨询通用回复",
    targetType: "note",
    category: "订阅服务",
    content: "你好，我们提供合规的订阅协助服务，可以先说明账号地区和具体报错。",
    lockedSuffix: "",
    defaultNote: true,
    defaultComment: false,
    enabled: true
  });
  const replyTemplate = repository.createCopyTemplate({
    name: "支付问题用户回复",
    targetType: "comment",
    category: "问题排查",
    content: "看到你遇到了支付问题，可以先核对账号地区与支付方式，有需要可以进一步了解。",
    lockedSuffix: "",
    defaultNote: false,
    defaultComment: true,
    enabled: true
  });

  const primaryTask = repository.createTask({
    name: "AI 订阅需求线索",
    source: "keyword",
    query: "AI 工具订阅,会员支付失败,GPT Plus",
    maxNotes: 30,
    draftFilter: "high_intent",
    scheduleIntervalMinutes: 60,
    aiMode: "ai_fallback",
    leadThreshold: 70,
    excludeKeywords: ["免费教程", "问题已解决"],
    captureComments: true,
    commentConcurrency: 2,
    noteTemplateId: noteTemplate.id,
    replyTemplateId: replyTemplate.id
  });
  const focusedTask = repository.createTask({
    name: "重点帖子评论跟踪",
    source: "links",
    urls: ["https://www.xiaohongshu.com/explore/demo00000000000000000001"],
    maxNotes: 10,
    aiMode: "rules",
    leadThreshold: 60,
    captureComments: true,
    noteTemplateId: noteTemplate.id,
    replyTemplateId: replyTemplate.id
  });

  repository.updateTaskStatus(primaryTask.id, "running");
  repository.updateTaskStatus(primaryTask.id, "completed");
  repository.updateTaskStatus(focusedTask.id, "completed");

  const notes = [
    repository.upsertNote(primaryTask.id, {
      noteId: "demo00000000000000000001",
      title: "海外软件订阅支付失败，应该怎么排查？",
      authorName: "示例用户 A",
      sourceUrl: "https://www.xiaohongshu.com/explore/demo00000000000000000001",
      canonicalUrl: "https://www.xiaohongshu.com/explore/demo00000000000000000001",
      coverUrl: "/demo-covers/subscription-support.svg",
      metricsText: "386",
      leadScore: 92,
      leadReason: "明确描述支付失败并寻求解决方案",
      leadCategory: "problem",
      analysisSource: "ai",
      analysisModel: "demo-analysis-model",
      publishedAtText: "2小时前",
      publishedAt: hoursAgo(2),
      matchedKeywords: ["会员支付失败"],
      valueFactors: ["24小时内发布", "已有明显互动"]
    }),
    repository.upsertNote(primaryTask.id, {
      noteId: "demo00000000000000000002",
      title: "AI 工具会员该如何选择适合自己的方案？",
      authorName: "示例用户 B",
      sourceUrl: "https://www.xiaohongshu.com/explore/demo00000000000000000002",
      canonicalUrl: "https://www.xiaohongshu.com/explore/demo00000000000000000002",
      coverUrl: "/demo-covers/ai-membership.svg",
      metricsText: "128",
      leadScore: 78,
      leadReason: "正在比较方案并询问订阅方式",
      leadCategory: "inquiry",
      analysisSource: "ai",
      analysisModel: "demo-analysis-model",
      publishedAtText: "昨天",
      publishedAt: hoursAgo(26),
      matchedKeywords: ["AI 工具订阅"],
      valueFactors: ["3天内发布", "已有明显互动"]
    }),
    repository.upsertNote(focusedTask.id, {
      noteId: "demo00000000000000000003",
      title: "银行卡被拒后，还有哪些合规处理方式？",
      authorName: "示例用户 C",
      sourceUrl: "https://www.xiaohongshu.com/explore/demo00000000000000000003",
      canonicalUrl: "https://www.xiaohongshu.com/explore/demo00000000000000000003",
      coverUrl: "/demo-covers/payment-check.svg",
      metricsText: "56",
      leadScore: 86,
      leadReason: "支付受阻并明确寻求协助",
      leadCategory: "need",
      analysisSource: "rules",
      publishedAtText: "3天前",
      publishedAt: hoursAgo(68),
      matchedKeywords: ["支付失败"],
      valueFactors: ["3天内发布", "已有互动"]
    })
  ];

  const firstComment = repository.upsertComment(primaryTask.id, notes[0].id, {
    commentId: "demo-comment-01",
    authorId: "demo-comment-user-01",
    authorName: "示例咨询者 1",
    content: "我也遇到同样的支付提示，想了解怎么处理。",
    publishedAtText: "35分钟前",
    publishedAt: hoursAgo(0.6),
    location: "华东",
    likeCount: 12,
    replyCount: 2,
    leadScore: 95,
    leadReason: "明确遇到支付问题并主动咨询",
    leadCategory: "problem",
    analysisSource: "ai",
    analysisModel: "demo-analysis-model",
    valueFactors: ["24小时内发布", "已有互动"]
  });
  repository.upsertComment(primaryTask.id, notes[1].id, {
    commentId: "demo-comment-02",
    authorId: "demo-comment-user-02",
    authorName: "示例咨询者 2",
    content: "不同地区账号的订阅方案有什么区别？",
    publishedAtText: "4小时前",
    publishedAt: hoursAgo(4),
    location: "华南",
    likeCount: 6,
    replyCount: 1,
    leadScore: 80,
    leadReason: "正在比较方案",
    leadCategory: "inquiry",
    analysisSource: "ai",
    analysisModel: "demo-analysis-model",
    valueFactors: ["24小时内发布"]
  });

  const noteOriginal = "你好，我们提供合规的订阅协助服务，可以先说明账号地区和具体报错。";
  repository.ensureDraft(notes[0].id, noteOriginal, null, {
    accountId: "default",
    templateId: noteTemplate.id,
    variants: [
      noteOriginal,
      "看到你正在排查订阅支付失败。可以先确认账号地区和报错信息，若仍需协助可以进一步了解。"
    ],
    riskLevel: "low",
    riskReasons: [],
    similarityScore: 0.18
  });
  repository.ensureDraft(notes[0].id, replyTemplate.content, firstComment.id, {
    accountId: "default",
    templateId: replyTemplate.id,
    variants: [
      replyTemplate.content,
      "看到你遇到了相同提示。建议先核对账号地区和支付方式，需要进一步排查时可以继续了解。"
    ],
    riskLevel: "medium",
    riskReasons: ["与近期文案表达较为接近"],
    similarityScore: 0.76
  });
  const publishedDraft = repository.ensureDraft(notes[2].id, "建议先核对发卡行限制和账号地区，再选择合规处理方式。", null, {
    accountId: "default",
    templateId: noteTemplate.id,
    variants: ["建议先核对发卡行限制和账号地区，再选择合规处理方式。"],
    riskLevel: "low",
    riskReasons: [],
    similarityScore: 0.12
  });
  repository.updateDraft(publishedDraft.id, {
    status: "published",
    verificationStatus: "visible",
    verificationMessage: "平台评论区已显示"
  });

  const run = repository.createTaskRun(primaryTask.id, "manual");
  repository.completeTaskRun(run.id, {
    status: "completed",
    notesRead: 18,
    newNotes: 3,
    aiAnalyzed: 14,
    highIntentNotes: 3,
    draftsCreated: 2,
    commentsRead: 42,
    newComments: 2,
    highIntentComments: 2,
    replyDraftsCreated: 1
  });
}

export function createDemoServices(repository) {
  const session = {
    status: "ready",
    browserOpen: true,
    currentUrl: "https://www.xiaohongshu.com/explore",
    message: "演示账号已连接",
    phoneConfigured: false,
    phoneMasked: null,
    smsRequested: false,
    verificationRequired: false,
    checkedAt: new Date().toISOString()
  };
  const automation = {
    async getSessionState() {
      return session;
    },
    async closeSession() {
      return session;
    }
  };
  const aiService = {
    async getPublicSettings() {
      return {
        enabled: true,
        providerId: "demo-ai-provider",
        providerName: "演示 AI 服务",
        provider: "openai-compatible",
        apiType: "chat_completions",
        authMode: "bearer",
        baseUrl: "https://api.example.invalid/v1",
        model: "demo-analysis-model",
        keyConfigured: true,
        apiKeyMasked: null,
        connectionStatus: "ready",
        connectionMessage: "模型连接正常",
        status: "ready",
        providers: [{
          id: "demo-ai-provider",
          name: "演示 AI 服务",
          provider: "openai-compatible",
          apiType: "chat_completions",
          authMode: "bearer",
          baseUrl: "https://api.example.invalid/v1",
          model: "demo-analysis-model",
          enabled: true,
          active: true,
          keyConfigured: true,
          apiKeyMasked: null,
          connectionStatus: "ready",
          models: ["demo-analysis-model"]
        }]
      };
    }
  };
  const publisher = { stopAll() {} };
  return { repository, automation, aiService, publisher };
}

async function getFreePort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolvePromise);
  });
  const { port } = server.address();
  await new Promise((resolvePromise) => server.close(resolvePromise));
  return port;
}

async function waitForPreview(url, previewProcess, logs) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (previewProcess.exitCode !== null) {
      throw new Error(`Vite Preview 提前退出：\n${logs.join("")}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Preview 启动期间连接失败是正常状态，短暂等待后重试。
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
  }
  throw new Error("等待 Vite Preview 启动超时");
}

async function capturePage(page, origin, path, filename, prepare) {
  const separator = path.includes("?") ? "&" : "?";
  await page.goto(`${origin}${path}${separator}docsDemo=1`, { waitUntil: "networkidle" });
  await page.locator("main").waitFor({ state: "visible" });
  if (prepare) await prepare(page);
  await page.screenshot({
    path: resolve(outputDir, filename),
    fullPage: false,
    animations: "disabled",
    caret: "hide"
  });
}

async function main() {
  await mkdir(outputDir, { recursive: true });
  const previewPort = await getFreePort();
  const previewLogs = [];
  const previewProcess = spawn(process.execPath, [
    resolve(rootDir, "node_modules", "vite", "bin", "vite.js"),
    "preview",
    "--host", "127.0.0.1",
    "--port", String(previewPort),
    "--strictPort"
  ], {
    cwd: rootDir,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  previewProcess.stdout.on("data", (chunk) => previewLogs.push(chunk.toString()));
  previewProcess.stderr.on("data", (chunk) => previewLogs.push(chunk.toString()));

  let browser;
  try {
    const origin = `http://127.0.0.1:${previewPort}`;
    await waitForPreview(origin, previewProcess, previewLogs);
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
      colorScheme: "light",
      deviceScaleFactor: 1
    });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await capturePage(page, origin, "/overview", "overview.png");
    await capturePage(page, origin, "/leads/posts", "post-leads.png", async (currentPage) => {
      await currentPage.getByText("海外软件订阅支付失败，应该怎么排查？").waitFor();
    });

    if (pageErrors.length) throw new Error(`页面运行错误：${pageErrors.join("；")}`);
    console.log(`已生成 2 张脱敏文档截图：${outputDir}`);
  } finally {
    await browser?.close();
    if (previewProcess.exitCode === null) {
      previewProcess.kill("SIGTERM");
      await Promise.race([
        once(previewProcess, "exit"),
        new Promise((resolvePromise) => setTimeout(resolvePromise, 2_000))
      ]);
    }
  }
}

async function exportDemoPayloads(filename) {
  const repository = new Repository(":memory:");
  seedDemoData(repository);
  const app = await buildApp({ ...createDemoServices(repository), logger: false });
  try {
    const responses = {
      dashboard: (await app.inject({ method: "GET", url: "/api/dashboard" })).json(),
      notes: (await app.inject({ method: "GET", url: "/api/notes?page=1&pageSize=20&state=active&sort=value" })).json(),
      comments: (await app.inject({ method: "GET", url: "/api/comments?page=1&pageSize=20&state=active&sort=value" })).json()
    };
    await writeFile(filename, `${JSON.stringify(responses, null, 2)}\n`, "utf8");
    console.log(`已导出演示响应：${filename}`);
  } finally {
    await app.close();
  }
}

if (globalThis.process?.argv?.[1] && import.meta.url === pathToFileURL(globalThis.process.argv[1]).href) {
  if (globalThis.process.argv[2] === "--export-payloads") {
    const filename = globalThis.process.argv[3];
    if (!filename) throw new Error("请指定演示响应输出路径");
    await exportDemoPayloads(filename);
  } else {
    await main();
  }
}
