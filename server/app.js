import Fastify from "fastify";
import cors from "@fastify/cors";
import { z } from "zod";
import { evaluateDraftRisk } from "./content.js";
import { BatchPublisher } from "./publisher.js";

const scheduleIntervalSchema = z.number().int().refine(
  (value) => [30, 60, 180, 360, 720, 1440].includes(value),
  "请选择正确的执行间隔"
);

const taskFields = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  source: z.enum(["keyword", "links"]),
  query: z.string().trim().max(500).nullable().optional(),
  urls: z.array(z.string().url()).max(30).optional(),
  maxNotes: z.number().int().min(1).max(50).default(20),
  generateDrafts: z.boolean().default(true),
  draftFilter: z.enum(["all", "high_intent"]).default("all"),
  commentTemplate: z.string().trim().min(1).max(500).nullable().optional(),
  scheduleIntervalMinutes: scheduleIntervalSchema.nullable().optional(),
  aiMode: z.enum(["inherit", "off", "rules", "ai_fallback"]).default("inherit"),
  leadThreshold: z.number().int().min(0).max(100).default(60),
  excludeKeywords: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
  aiPrompt: z.string().trim().max(500).nullable().optional(),
  captureComments: z.boolean().default(true),
  commentNoteLimit: z.number().int().min(1).max(20).default(3),
  maxCommentsPerNote: z.number().int().min(5).max(50).default(20),
  commentConcurrency: z.number().int().min(1).max(3).default(1),
  generateReplyDrafts: z.boolean().default(true),
  replyTemplate: z.string().trim().min(1).max(500).nullable().optional(),
  noteTemplateId: z.string().trim().max(100).nullable().optional(),
  replyTemplateId: z.string().trim().max(100).nullable().optional(),
  incrementalOnly: z.boolean().default(true),
  accountId: z.string().trim().max(100).optional()
});

function validateTaskSource(value, context) {
  if (value.source === "keyword" && !value.query) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["query"], message: "请输入关键词" });
  }
  if (value.source === "keyword" && value.query) {
    const keywords = value.query.split(/[、,，\r\n]+/u).map((item) => item.trim()).filter(Boolean);
    if (keywords.length > 10) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["query"], message: "关键词最多填写 10 条" });
    }
  }
  if (value.source === "links" && !value.urls?.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["urls"], message: "请至少输入一篇指定帖子链接" });
  }
}

const taskSchema = taskFields.superRefine(validateTaskSource);

const draftSchema = z.object({
  content: z.string().trim().min(1).max(500).optional(),
  variantIndex: z.number().int().min(0).max(1).optional(),
  status: z.enum(["ready", "skipped"]).optional()
}).refine((value) => value.content !== undefined || value.status !== undefined, {
  message: "没有需要更新的内容"
});

const taskUpdateSchema = taskFields.partial().refine((value) => Object.keys(value).length > 0, {
  message: "没有需要更新的内容"
});

const lifecycleSchema = z.object({
  status: z.enum(["active", "paused", "archived"])
});

const batchIdsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100)
});

const dismissSchema = z.object({
  reason: z.string().trim().min(1).max(60)
});

const copyTemplateFields = z.object({
  name: z.string().trim().min(1).max(40),
  targetType: z.enum(["note", "comment", "both"]),
  category: z.string().trim().min(1).max(30).default("通用"),
  content: z.string().trim().min(1).max(500),
  lockedSuffix: z.string().trim().max(500).default(""),
  defaultNote: z.boolean().default(false),
  defaultComment: z.boolean().default(false),
  enabled: z.boolean().default(true)
});

const copyTemplateSchema = copyTemplateFields.superRefine((value, context) => {
  if (`${value.content}${value.lockedSuffix}`.length > 500) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["lockedSuffix"], message: "主体与固定后缀合计不能超过 500 字" });
  }
  if (!value.enabled && (value.defaultNote || value.defaultComment)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["enabled"], message: "默认文案必须保持启用" });
  }
  if (value.targetType === "comment" && value.defaultNote) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["defaultNote"], message: "用户回复文案不能设为帖子评论默认" });
  }
  if (value.targetType === "note" && value.defaultComment) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["defaultComment"], message: "帖子评论文案不能设为用户回复默认" });
  }
});

const operationSettingsSchema = z.object({
  dailyPublishLimit: z.number().int().min(1).max(100),
  minIntervalMinutes: z.number().int().min(0).max(180),
  maxPerNote: z.number().int().min(1).max(10),
  pauseAfterFailures: z.number().int().min(1).max(10),
  retentionDays: z.number().int().min(7).max(365),
  staleOpportunityDays: z.number().int().min(7).max(180),
  verifyAfterPublish: z.boolean()
});

const accountSchema = z.object({
  name: z.string().trim().min(1).max(30),
  phoneMasked: z.string().trim().max(30).nullable().optional()
});

const smsCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{4,8}$/, "请输入正确的验证码")
});

const noteOpenSchema = z.object({
  url: z.string().trim().url("帖子链接无效").refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "www.xiaohongshu.com";
  }, "仅支持打开小红书网页链接"),
  targetCommentId: z.string().trim().min(1).max(100).nullable().optional(),
  parentCommentId: z.string().trim().min(1).max(100).nullable().optional()
});

const mediaUrlSchema = z.string().trim().url("图片地址无效").refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && (url.hostname === "xhscdn.com" || url.hostname.endsWith(".xhscdn.com"));
}, "仅支持小红书图片地址");

const aiProviderFields = z.object({
  name: z.string().trim().min(1).max(40),
  provider: z.string().trim().min(1).max(40),
  apiType: z.enum(["chat_completions", "responses", "anthropic_messages"]),
  authMode: z.enum(["bearer", "x_api_key", "none"]),
  baseUrl: z.string().trim().url("请输入正确的接口地址").refine((value) => {
    const protocol = new URL(value).protocol;
    return protocol === "https:" || protocol === "http:";
  }, "接口地址仅支持 HTTP 或 HTTPS"),
  model: z.string().trim().max(100),
  enabled: z.boolean(),
  active: z.boolean().optional(),
  apiKey: z.string().trim().max(500).optional(),
  clearApiKey: z.boolean().default(false)
});

const aiProviderSchema = aiProviderFields.superRefine((value, context) => {
  if (value.enabled && !value.model) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["model"], message: "请填写模型名称" });
  }
});
const aiProviderUpdateSchema = aiProviderFields.partial().refine((value) => Object.keys(value).length > 0, {
  message: "没有需要更新的内容"
});

const opportunityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().refine((value) => [20, 50, 100].includes(value)).default(20),
  search: z.string().trim().max(100).optional(),
  taskId: z.string().trim().max(100).optional(),
  intent: z.enum(["all", "high", "need", "inquiry", "problem", "solved", "peer_promo", "irrelevant", "risk"]).optional(),
  state: z.enum(["all", "active", "skipped"]).optional(),
  days: z.coerce.number().int().refine((value) => [1, 3, 7, 30].includes(value)).optional(),
  sort: z.enum(["value", "newest", "engagement"]).optional()
});

export async function buildApp({ repository, automation, aiService, scheduler = null, publisher = null, logger = false }) {
  const app = Fastify({ logger });
  await app.register(cors, { origin: true });
  const batchPublisher = publisher || new BatchPublisher({ repository, automation });

  const createDraftPackage = ({ targetType, context, task, aiDraft = "" }) => {
    if (typeof automation.createDraftPackage === "function") {
      return automation.createDraftPackage({ targetType, context, task, aiDraft });
    }
    const content = aiDraft || (targetType === "comment"
      ? automation.createReplyDraft(context, task?.replyTemplate || "")
      : automation.createDraft(context.title, task?.commentTemplate || ""));
    const accountId = task?.accountId || repository.getActiveAccount()?.id || "default";
    return {
      content,
      variants: [content],
      accountId,
      ...evaluateDraftRisk(content, repository.recentPublishedContents(accountId))
    };
  };

  const analyzeDraftContexts = async ({ targetType, contexts, task }) => {
    if (!contexts.length || !task || ["off", "rules"].includes(task.aiMode)) return new Map();
    const analyze = targetType === "comment" ? aiService?.analyzeComments : aiService?.analyzeNotes;
    if (typeof analyze !== "function") return new Map();
    const draftTemplate = typeof automation.resolveDraftTemplate === "function"
      ? automation.resolveDraftTemplate(targetType, task)
      : { content: targetType === "comment" ? task.replyTemplate || "" : task.commentTemplate || "", lockedSuffix: "" };
    try {
      return await analyze.call(aiService, contexts, task, draftTemplate);
    } catch (error) {
      repository.addAudit(
        "manual_draft_ai_failed",
        "task",
        task.id,
        `手动生成时 AI 不可用，已使用文案模板：${error.message}`
      );
      return new Map();
    }
  };

  const createDraftBatch = async (targetType, ids) => {
    const result = { requested: ids.length, created: 0, existing: 0, missing: 0 };
    const getContext = targetType === "comment"
      ? (id) => repository.getComment(id)
      : (id) => repository.getNote(id);
    const items = [];
    for (const id of ids) {
      const context = getContext(id);
      if (!context) {
        result.missing += 1;
        continue;
      }
      items.push({ context, task: repository.getTask(context.taskId) });
    }

    const groups = new Map();
    for (const item of items.filter(({ context }) => !context.draftStatus)) {
      if (!groups.has(item.task.id)) groups.set(item.task.id, { task: item.task, contexts: [] });
      groups.get(item.task.id).contexts.push(item.context);
    }
    const analysesByTask = new Map();
    for (const [taskId, group] of groups) {
      analysesByTask.set(taskId, await analyzeDraftContexts({ targetType, ...group }));
    }

    for (const { context, task } of items) {
      const externalId = targetType === "comment" ? context.commentId : context.noteId;
      const aiDraft = analysesByTask.get(task.id)?.get(externalId)?.draft || "";
      const draftPackage = createDraftPackage({ targetType, context, task, aiDraft });
      repository.ensureDraft(
        targetType === "comment" ? context.noteDbId : context.id,
        draftPackage.content,
        targetType === "comment" ? context.id : null,
        draftPackage
      );
      if (context.draftStatus) result.existing += 1;
      else result.created += 1;
    }
    return result;
  };

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      return reply.code(400).send({ message: issue?.message || "提交内容不完整" });
    }
    const statusCode = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    return reply.code(statusCode).send({ message: error.message || "操作失败" });
  });

  app.get("/api/health", async () => ({ ok: true, time: new Date().toISOString() }));

  app.get("/api/dashboard", async () => ({
    session: await automation.getSessionState(),
    ai: await aiService.getPublicSettings(),
    stats: repository.getStats(),
    tasks: repository.listTasks(),
    drafts: repository.listDrafts(),
    runs: repository.listTaskRuns(),
    auditLogs: repository.listAuditLogs(),
    accounts: repository.listAccounts(),
    copyTemplates: repository.listCopyTemplates(),
    operationSettings: repository.getOperationSettings(),
    keywordStats: repository.listKeywordStats(),
    publishBatches: repository.listPublishBatches(),
    activePublishBatch: repository.getActivePublishBatch()
  }));

  app.get("/api/notes", async (request) => repository.paginateNotes(opportunityQuerySchema.parse(request.query || {})));
  app.get("/api/comments", async (request) => repository.paginateComments(opportunityQuerySchema.parse(request.query || {})));

  app.delete("/api/notes/:id", async (request, reply) => {
    const result = repository.deleteOpportunities("note", [request.params.id]);
    if (!result.deleted && !result.blocked.length) return reply.code(404).send({ message: "帖子不存在" });
    if (result.blocked.length) return reply.code(409).send({ message: result.blocked[0].reason });
    return result;
  });
  app.post("/api/notes/delete-batch", async (request) => {
    const { ids } = batchIdsSchema.parse(request.body);
    return repository.deleteOpportunities("note", ids);
  });
  app.delete("/api/comments/:id", async (request, reply) => {
    const result = repository.deleteOpportunities("comment", [request.params.id]);
    if (!result.deleted && !result.blocked.length) return reply.code(404).send({ message: "评论不存在" });
    if (result.blocked.length) return reply.code(409).send({ message: result.blocked[0].reason });
    return result;
  });
  app.post("/api/comments/delete-batch", async (request) => {
    const { ids } = batchIdsSchema.parse(request.body);
    return repository.deleteOpportunities("comment", ids);
  });

  app.get("/api/media", async (request, reply) => {
    const url = mediaUrlSchema.parse(request.query?.url);
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return reply.code(502).send({ message: "图片加载失败" });
    const contentType = response.headers.get("content-type") || "";
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (!contentType.startsWith("image/") || contentLength > 8 * 1024 * 1024) {
      return reply.code(400).send({ message: "图片内容无效" });
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > 8 * 1024 * 1024) return reply.code(400).send({ message: "图片过大" });
    return reply.header("Content-Type", contentType).header("Cache-Control", "public, max-age=3600").send(body);
  });

  app.get("/api/session", async () => automation.getSessionState());
  if (process.env.NODE_ENV !== "production") {
    app.get("/api/diagnostics/page", async () => automation.getPageDiagnostics());
  }
  app.post("/api/session/open", async () => automation.openSession());
  app.post("/api/session/close", async () => automation.closeSession());
  app.post("/api/session/open-note", async (request) => {
    const { url, targetCommentId, parentCommentId } = noteOpenSchema.parse(request.body);
    return automation.openNote(url, targetCommentId ? { targetCommentId, parentCommentId } : null);
  });
  app.post("/api/session/request-code", async () => automation.requestSmsCode());
  app.post("/api/session/verify-code", async (request) => {
    const { code } = smsCodeSchema.parse(request.body);
    return automation.submitSmsCode(code);
  });

  app.get("/api/accounts", async () => repository.listAccounts());
  app.post("/api/accounts", async (request, reply) => {
    const account = repository.createAccount(accountSchema.parse(request.body));
    return reply.code(201).send(account);
  });
  app.post("/api/accounts/:id/activate", async (request) => automation.switchAccount(request.params.id));
  app.delete("/api/accounts/:id", async (request, reply) => {
    const removed = repository.deleteAccount(request.params.id);
    if (!removed) return reply.code(409).send({ message: "主账号、当前账号或不存在的账号不能删除" });
    return reply.code(204).send();
  });

  app.get("/api/ai/providers", async () => (await aiService.getPublicSettings()).providers);
  app.get("/api/ai/providers/:id/key", async (request, reply) => {
    const secret = await aiService.getProviderKey(request.params.id);
    if (!secret) return reply.code(404).send({ message: "AI 配置不存在" });
    return secret;
  });
  app.post("/api/ai/providers", async (request, reply) => {
    const provider = await aiService.createProvider(aiProviderSchema.parse(request.body));
    return reply.code(201).send(provider);
  });
  app.patch("/api/ai/providers/:id", async (request, reply) => {
    const provider = await aiService.updateProvider(request.params.id, aiProviderUpdateSchema.parse(request.body));
    if (!provider) return reply.code(404).send({ message: "AI 配置不存在" });
    return provider;
  });
  app.delete("/api/ai/providers/:id", async (request, reply) => {
    const provider = await aiService.deleteProvider(request.params.id);
    if (!provider) return reply.code(404).send({ message: "AI 配置不存在" });
    return reply.code(204).send();
  });
  app.post("/api/ai/providers/:id/activate", async (request, reply) => {
    const provider = await aiService.activateProvider(request.params.id);
    if (!provider) return reply.code(404).send({ message: "AI 配置不存在" });
    return provider;
  });
  app.post("/api/ai/providers/:id/models", async (request) => aiService.loadModels({ id: request.params.id }));
  app.post("/api/ai/providers/:id/test", async (request) => aiService.testConnection({ id: request.params.id }));

  app.get("/api/copy-templates", async () => repository.listCopyTemplates());
  app.post("/api/copy-templates", async (request, reply) => {
    const template = repository.createCopyTemplate(copyTemplateSchema.parse(request.body));
    return reply.code(201).send(template);
  });
  app.patch("/api/copy-templates/:id", async (request, reply) => {
    const current = repository.getCopyTemplate(request.params.id);
    if (!current) return reply.code(404).send({ message: "文案不存在" });
    const changes = copyTemplateFields.partial().parse(request.body);
    if (!Object.keys(changes).length) return reply.code(400).send({ message: "没有需要更新的内容" });
    return repository.updateCopyTemplate(request.params.id, copyTemplateSchema.parse({ ...current, ...changes }));
  });
  app.delete("/api/copy-templates/:id", async (request, reply) => {
    const removed = repository.deleteCopyTemplate(request.params.id);
    if (!removed) return reply.code(404).send({ message: "文案不存在" });
    return reply.code(204).send();
  });

  app.get("/api/operation-settings", async () => repository.getOperationSettings());
  app.put("/api/operation-settings", async (request) => (
    repository.updateOperationSettings(operationSettingsSchema.parse(request.body))
  ));
  app.post("/api/data/cleanup", async () => repository.cleanBusinessData());
  app.get("/api/keyword-stats", async (request) => repository.listKeywordStats(request.query?.taskId || null));

  app.post("/api/tasks", async (request, reply) => {
    const input = taskSchema.parse(request.body);
    const task = repository.createTask(input);
    return reply.code(201).send(task);
  });

  app.get("/api/tasks/:id", async (request, reply) => {
    const detail = repository.getTaskDetail(request.params.id);
    if (!detail) return reply.code(404).send({ message: "任务不存在" });
    return detail;
  });

  app.get("/api/tasks/:id/keyword-suggestions", async (request, reply) => {
    const task = repository.getTask(request.params.id);
    if (!task) return reply.code(404).send({ message: "任务不存在" });
    if (task.source !== "keyword") return reply.code(409).send({ message: "指定帖子任务不需要关键词建议" });
    const aiSettings = await aiService.getPublicSettings();
    if (aiSettings.status !== "ready") {
      return reply.code(409).send({ message: "请先在设置中配置并启用 AI 模型" });
    }
    if (typeof aiService.suggestKeywords !== "function") {
      return reply.code(503).send({ message: "AI 关键词建议服务暂不可用" });
    }
    const titles = repository.listTaskOpportunityTitles(task.id);
    try {
      return { source: "ai", suggestions: await aiService.suggestKeywords(task, titles) };
    } catch (error) {
      repository.addAudit("keyword_suggestion_failed", "task", task.id, `AI 关键词建议失败：${error.message}`);
      return reply.code(502).send({ message: `AI 关键词建议失败：${error.message}` });
    }
  });

  app.post("/api/tasks/:id/run", async (request) => {
    return automation.runTask(request.params.id, "manual");
  });

  app.patch("/api/tasks/:id", async (request, reply) => {
    const changes = taskUpdateSchema.parse(request.body);
    const current = repository.getTask(request.params.id);
    if (!current) return reply.code(404).send({ message: "任务不存在" });
    if (current.status === "running") return reply.code(409).send({ message: "任务执行中，暂时不能修改" });
    const merged = taskSchema.parse({ ...current, ...changes });
    return repository.updateTask(request.params.id, merged);
  });

  app.patch("/api/tasks/:id/lifecycle", async (request, reply) => {
    const { status } = lifecycleSchema.parse(request.body);
    const current = repository.getTask(request.params.id);
    if (!current) return reply.code(404).send({ message: "任务不存在" });
    if (current.status === "running") return reply.code(409).send({ message: "任务执行中，暂时不能更改状态" });
    return repository.updateTaskLifecycle(request.params.id, status);
  });

  app.post("/api/tasks/:id/duplicate", async (request, reply) => {
    const task = repository.duplicateTask(request.params.id);
    if (!task) return reply.code(404).send({ message: "任务不存在" });
    return reply.code(201).send(task);
  });

  app.delete("/api/tasks/:id", async (request, reply) => {
    const removed = repository.deleteTask(request.params.id);
    if (!removed) return reply.code(404).send({ message: "任务不存在" });
    return reply.code(204).send();
  });

  app.post("/api/notes/:id/draft", async (request, reply) => {
    const note = repository.getNote(request.params.id);
    if (!note) return reply.code(404).send({ message: "帖子不存在" });
    const task = repository.getTask(note.taskId);
    const analyses = note.draftStatus ? new Map() : await analyzeDraftContexts({ targetType: "note", contexts: [note], task });
    const draftPackage = createDraftPackage({ targetType: "note", context: note, task, aiDraft: analyses.get(note.noteId)?.draft || "" });
    const draft = repository.ensureDraft(note.id, draftPackage.content, null, draftPackage);
    return reply.code(note.draftStatus ? 200 : 201).send(draft);
  });

  app.post("/api/notes/drafts/batch", async (request) => {
    const { ids } = batchIdsSchema.parse(request.body);
    return createDraftBatch("note", ids);
  });

  app.post("/api/comments/:id/draft", async (request, reply) => {
    const comment = repository.getComment(request.params.id);
    if (!comment) return reply.code(404).send({ message: "评论线索不存在" });
    const task = repository.getTask(comment.taskId);
    const analyses = comment.draftStatus ? new Map() : await analyzeDraftContexts({ targetType: "comment", contexts: [comment], task });
    const draftPackage = createDraftPackage({ targetType: "comment", context: comment, task, aiDraft: analyses.get(comment.commentId)?.draft || "" });
    const draft = repository.ensureDraft(comment.noteDbId, draftPackage.content, comment.id, draftPackage);
    return reply.code(comment.draftStatus ? 200 : 201).send(draft);
  });

  app.post("/api/comments/drafts/batch", async (request) => {
    const { ids } = batchIdsSchema.parse(request.body);
    return createDraftBatch("comment", ids);
  });

  app.post("/api/notes/:id/dismiss", async (request, reply) => {
    const { reason } = dismissSchema.parse(request.body);
    const item = repository.dismissOpportunity("note", request.params.id, reason);
    if (!item) return reply.code(404).send({ message: "帖子不存在" });
    return item;
  });
  app.post("/api/notes/:id/restore", async (request, reply) => {
    const item = repository.restoreOpportunity("note", request.params.id);
    if (!item) return reply.code(404).send({ message: "帖子不存在" });
    return item;
  });
  app.post("/api/comments/:id/dismiss", async (request, reply) => {
    const { reason } = dismissSchema.parse(request.body);
    const item = repository.dismissOpportunity("comment", request.params.id, reason);
    if (!item) return reply.code(404).send({ message: "评论不存在" });
    return item;
  });
  app.post("/api/comments/:id/restore", async (request, reply) => {
    const item = repository.restoreOpportunity("comment", request.params.id);
    if (!item) return reply.code(404).send({ message: "评论不存在" });
    return item;
  });

  app.patch("/api/drafts/:id", async (request, reply) => {
    const changes = draftSchema.parse(request.body);
    const current = repository.getDraft(request.params.id);
    if (!current) return reply.code(404).send({ message: "评论草稿不存在" });

    if (changes.content !== undefined && changes.content !== current.content) {
      Object.assign(changes, evaluateDraftRisk(
        changes.content,
        repository.recentPublishedContents(current.accountId).filter((content) => content !== current.content)
      ));
      const variants = current.variants.length ? current.variants.slice(0, 2) : [current.content];
      const selectedIndex = changes.variantIndex ?? current.variants.findIndex((item) => item === current.content);
      const safeIndex = selectedIndex >= 0 && selectedIndex < variants.length ? selectedIndex : 0;
      variants[safeIndex] = changes.content;
      changes.variants = [...new Set(variants.filter(Boolean))].slice(0, 2);
      changes.error = null;
      changes.failureStage = null;
    }
    delete changes.variantIndex;
    return repository.updateDraft(request.params.id, changes);
  });

  app.post("/api/drafts/:id/regenerate", async (request, reply) => {
    const draft = repository.getDraft(request.params.id);
    if (!draft) return reply.code(404).send({ message: "待发布文案不存在" });
    if (!["ready", "failed", "skipped"].includes(draft.status)) {
      return reply.code(409).send({ message: "发布中或已发布文案不能重新生成" });
    }
    const context = draft.targetType === "comment"
      ? repository.getComment(draft.commentDbId)
      : repository.getNote(draft.noteDbId);
    if (!context) return reply.code(404).send({ message: "原始线索不存在，不能重新生成" });
    const task = repository.getTask(context.taskId);
    const analyses = await analyzeDraftContexts({ targetType: draft.targetType, contexts: [context], task });
    const externalId = draft.targetType === "comment" ? context.commentId : context.noteId;
    const draftPackage = createDraftPackage({
      targetType: draft.targetType,
      context,
      task,
      aiDraft: analyses.get(externalId)?.draft || ""
    });
    return repository.regenerateDraft(draft.id, draftPackage);
  });

  app.delete("/api/drafts/:id", async (request, reply) => {
    const result = repository.deleteDrafts([request.params.id]);
    if (!result.deleted && !result.blocked.length) return reply.code(404).send({ message: "待发布文案不存在" });
    if (result.blocked.length) return reply.code(409).send({ message: result.blocked[0].reason });
    return result;
  });
  app.post("/api/drafts/delete-batch", async (request) => {
    const { ids } = batchIdsSchema.parse(request.body);
    return repository.deleteDrafts(ids);
  });

  app.post("/api/drafts/:id/send", async (request, reply) => {
    const draft = repository.getDraft(request.params.id);
    if (!draft) return reply.code(404).send({ message: "评论草稿不存在" });
    if (draft.status !== "ready") return reply.code(409).send({ message: "只有待发布文案可以执行发布" });
    return automation.sendDraft(request.params.id);
  });

  app.post("/api/drafts/:id/retry", async (request, reply) => {
    const draft = repository.getDraft(request.params.id);
    if (!draft) return reply.code(404).send({ message: "评论草稿不存在" });
    if (draft.status !== "failed") return reply.code(409).send({ message: "只有失败的评论可以重试" });
    return repository.updateDraft(draft.id, { status: "ready", error: null, failureStage: null });
  });

  app.post("/api/drafts/:id/verify", async (request) => automation.verifyDraft(request.params.id));

  app.post("/api/publish-batches/preview", async (request) => {
    const { ids } = batchIdsSchema.parse(request.body);
    return repository.previewPublishBatch(ids);
  });
  app.post("/api/publish-batches", async (request, reply) => {
    const { ids } = batchIdsSchema.parse(request.body);
    try {
      const result = repository.createPublishBatch(ids);
      batchPublisher.start(result.batch.id);
      return reply.code(201).send(result);
    } catch (error) {
      return reply.code(409).send({ message: error.message || "无法启动自动发布" });
    }
  });
  app.get("/api/publish-batches", async () => repository.listPublishBatches());
  app.post("/api/publish-batches/:id/pause", async (request, reply) => {
    const batch = batchPublisher.pause(request.params.id);
    if (!batch) return reply.code(404).send({ message: "自动发布任务不存在" });
    return batch;
  });
  app.post("/api/publish-batches/:id/resume", async (request, reply) => {
    const batch = batchPublisher.resume(request.params.id);
    if (!batch) return reply.code(404).send({ message: "自动发布任务不存在" });
    return batch;
  });
  app.post("/api/publish-batches/:id/cancel", async (request, reply) => {
    const batch = batchPublisher.cancel(request.params.id);
    if (!batch) return reply.code(404).send({ message: "自动发布任务不存在" });
    return batch;
  });

  app.addHook("onClose", async () => {
    scheduler?.stop();
    batchPublisher.stopAll();
    await automation.closeSession();
    repository.close();
  });

  return app;
}
