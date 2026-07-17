import { afterEach, describe, expect, it } from "vitest";
import { Repository } from "./db.js";
import { buildApp } from "./app.js";

const openApps = [];

function createFixture() {
  const repository = new Repository(":memory:");
  const aiService = {
    apiKeys: new Map(),
    providers: [{
      id: "default-openai",
      name: "OpenAI",
      provider: "openai",
      apiType: "chat_completions",
      authMode: "bearer",
      baseUrl: "https://api.openai.com/v1",
      model: "",
      enabled: false,
      active: true,
      keyConfigured: false,
      apiKeyMasked: null,
      connectionStatus: "idle",
      models: []
    }],
    async getPublicSettings() {
      const active = this.providers.find((item) => item.active) || this.providers[0];
      return {
        enabled: Boolean(active?.enabled),
        providerId: active?.id || null,
        providerName: active?.name || null,
        provider: active?.provider || null,
        apiType: active?.apiType || null,
        authMode: active?.authMode || null,
        baseUrl: active?.baseUrl || "",
        model: active?.model || "",
        keyConfigured: Boolean(active?.keyConfigured),
        apiKeyMasked: active?.apiKeyMasked || null,
        connectionStatus: active?.connectionStatus || "idle",
        providers: this.providers,
        status: active?.enabled && active?.connectionStatus === "ready" ? "ready" : "idle"
      };
    },
    async createProvider(input) {
      const provider = {
        ...input,
        id: `provider-${this.providers.length}`,
        active: Boolean(input.active),
        keyConfigured: Boolean(input.apiKey),
        apiKeyMasked: input.apiKey ? "sk-****test" : null,
        connectionStatus: "idle",
        models: []
      };
      if (provider.active) this.providers.forEach((item) => { item.active = false; });
      if (input.apiKey) this.apiKeys.set(provider.id, input.apiKey);
      delete provider.apiKey;
      delete provider.clearApiKey;
      this.providers.push(provider);
      return provider;
    },
    async updateProvider(id, input) {
      const provider = this.providers.find((item) => item.id === id);
      if (!provider) return null;
      Object.assign(provider, input, { connectionStatus: "idle" });
      if (input.apiKey) Object.assign(provider, { keyConfigured: true, apiKeyMasked: "sk-****test" });
      if (input.apiKey) this.apiKeys.set(id, input.apiKey);
      if (input.clearApiKey) this.apiKeys.delete(id);
      delete provider.apiKey;
      delete provider.clearApiKey;
      return provider;
    },
    async getProviderKey(id) {
      if (!this.providers.some((item) => item.id === id)) return null;
      return { apiKey: this.apiKeys.get(id) || "" };
    },
    async deleteProvider(id) {
      const index = this.providers.findIndex((item) => item.id === id);
      if (index < 0) return null;
      this.apiKeys.delete(id);
      return this.providers.splice(index, 1)[0];
    },
    async activateProvider(id) {
      const provider = this.providers.find((item) => item.id === id);
      if (!provider) return null;
      this.providers.forEach((item) => { item.active = item.id === id; });
      return provider;
    },
    async loadModels({ id }) {
      const provider = this.providers.find((item) => item.id === id);
      provider.models = ["example-model", "example-model-mini"];
      return { models: provider.models, loadedAt: new Date().toISOString() };
    },
    async testConnection({ id }) {
      const provider = this.providers.find((item) => item.id === id);
      provider.connectionStatus = "ready";
      return { ok: true, model: provider.model, message: "模型连接正常" };
    },
    async suggestKeywords(task) {
      return [{ keyword: `${task.query}相关问题`, reason: "与当前任务主题直接相关" }];
    }
  };
  const automation = {
    lastOpenTarget: null,
    state: {
      status: "idle",
      browserOpen: false,
      currentUrl: null,
      message: "浏览器未打开",
      checkedAt: new Date().toISOString()
    },
    async getSessionState() {
      return this.state;
    },
    async openSession() {
      this.state = { ...this.state, status: "awaiting_login", browserOpen: true, message: "请完成登录" };
      return this.state;
    },
    async closeSession() {
      this.state = { ...this.state, status: "idle", browserOpen: false, message: "浏览器未打开" };
      return this.state;
    },
    async openNote(url, target = null) {
      this.lastOpenTarget = target;
      this.state = { ...this.state, status: "ready", browserOpen: true, currentUrl: url, message: "账号已连接" };
      return this.state;
    },
    async requestSmsCode() {
      this.state = { ...this.state, smsRequested: true, message: "验证码已发送" };
      return this.state;
    },
    async submitSmsCode() {
      this.state = { ...this.state, status: "ready", message: "账号已连接" };
      return this.state;
    },
    async getPageDiagnostics() {
      return [];
    },
    async runTask(id) {
      repository.updateTaskStatus(id, "completed");
      return repository.getTask(id);
    },
    async sendDraft(id) {
      repository.updateDraft(id, { status: "publishing" });
      return repository.updateDraft(id, { status: "published" });
    },
    createDraft(title, template) {
      return template || `看到你在聊“${title}”。`;
    },
    createReplyDraft(comment, template) {
      return template || `回复 ${comment.authorName}：有需要可以了解。`;
    }
  };
  const publisher = {
    started: [],
    start(id) {
      this.started.push(id);
      return Promise.resolve();
    },
    pause(id) {
      return repository.updatePublishBatch(id, { status: "paused", error: "已暂停" });
    },
    resume(id) {
      const batch = repository.updatePublishBatch(id, { status: "queued", error: null });
      if (batch) this.start(id);
      return batch;
    },
    cancel(id) {
      const batch = repository.getPublishBatch(id);
      if (!batch) return null;
      const skipped = repository.skipWaitingPublishBatchItems(id, "用户停止自动发布");
      return repository.updatePublishBatch(id, {
        status: "cancelled",
        skipped: batch.skipped + skipped,
        finishedAt: new Date().toISOString()
      });
    },
    stopAll() {}
  };
  return { repository, automation, aiService, publisher };
}

async function createAppFixture() {
  const fixture = createFixture();
  const app = await buildApp(fixture);
  openApps.push(app);
  return { ...fixture, app };
}

afterEach(async () => {
  while (openApps.length) await openApps.pop().close();
});

describe("任务 API", () => {
  it("创建关键词任务并返回到总览", async () => {
    const { app } = await createAppFixture();
    const response = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        source: "keyword",
        query: "防晒",
        maxNotes: 10,
        generateDrafts: true,
        draftFilter: "high_intent",
        scheduleIntervalMinutes: 60,
        aiMode: "ai_fallback",
        leadThreshold: 80,
        commentConcurrency: 2,
        excludeKeywords: ["教程", "已解决"],
        aiPrompt: "优先识别支付失败",
        commentTemplate: "我这边提供相关服务，有需要可以了解。"
      }
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      name: "防晒",
      source: "keyword",
      maxNotes: 10,
      draftFilter: "high_intent",
      aiMode: "ai_fallback",
      leadThreshold: 80,
      commentConcurrency: 2,
      excludeKeywords: ["教程", "已解决"],
      scheduleEnabled: true,
      scheduleIntervalMinutes: 60,
      commentTemplate: "我这边提供相关服务，有需要可以了解。"
    });

    const updated = await app.inject({
      method: "PATCH",
      url: `/api/tasks/${response.json().id}`,
      payload: { scheduleIntervalMinutes: null }
    });
    expect(updated.json()).toMatchObject({ scheduleEnabled: false, nextRunAt: null });

    const dashboard = await app.inject({ method: "GET", url: "/api/dashboard" });
    expect(dashboard.json().stats.taskCount).toBe(1);
  });

  it("查看和编辑完整任务并支持生命周期与复制", async () => {
    const { app } = await createAppFixture();
    const created = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        name: "充值线索",
        source: "keyword",
        query: "ChatGPT充值",
        maxNotes: 20,
        aiMode: "rules",
        leadThreshold: 60
      }
    });
    const taskId = created.json().id;

    const updated = await app.inject({
      method: "PATCH",
      url: `/api/tasks/${taskId}`,
      payload: {
        name: "充值求助线索",
        query: "ChatGPT订阅失败",
        maxNotes: 30,
        aiMode: "off",
        excludeKeywords: ["成功了"]
      }
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      name: "充值求助线索",
      query: "ChatGPT订阅失败",
      maxNotes: 30,
      aiMode: "off",
      excludeKeywords: ["成功了"]
    });

    const paused = await app.inject({
      method: "PATCH",
      url: `/api/tasks/${taskId}/lifecycle`,
      payload: { status: "paused" }
    });
    expect(paused.json().lifecycleStatus).toBe("paused");

    const detail = await app.inject({ method: "GET", url: `/api/tasks/${taskId}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      id: taskId,
      stats: { noteCount: 0, highIntentCount: 0 },
      runs: []
    });

    const duplicated = await app.inject({ method: "POST", url: `/api/tasks/${taskId}/duplicate` });
    expect(duplicated.statusCode).toBe(201);
    expect(duplicated.json()).toMatchObject({ name: "充值求助线索 副本", lifecycleStatus: "active" });

    const archived = await app.inject({
      method: "PATCH",
      url: `/api/tasks/${taskId}/lifecycle`,
      payload: { status: "archived" }
    });
    expect(archived.json().lifecycleStatus).toBe("archived");
  });

  it("拒绝缺少关键词的任务", async () => {
    const { app } = await createAppFixture();
    const response = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: { source: "keyword", maxNotes: 20 }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe("请输入关键词");
  });
});

describe("登录 API", () => {
  it("请求验证码后更新登录状态", async () => {
    const { app } = await createAppFixture();
    const response = await app.inject({ method: "POST", url: "/api/session/request-code" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ smsRequested: true, message: "验证码已发送" });
  });

  it("拒绝格式错误的验证码", async () => {
    const { app } = await createAppFixture();
    const response = await app.inject({
      method: "POST",
      url: "/api/session/verify-code",
      payload: { code: "12ab" }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe("请输入正确的验证码");
  });

  it("在运营浏览器中打开帖子并携带原评论位置", async () => {
    const { app, automation } = await createAppFixture();
    const url = "https://www.xiaohongshu.com/explore/0123456789abcdef01234567?xsec_token=test";
    const response = await app.inject({
      method: "POST",
      url: "/api/session/open-note",
      payload: {
        url,
        targetCommentId: "comment-child",
        parentCommentId: "comment-parent"
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ready", currentUrl: url });
    expect(automation.lastOpenTarget).toEqual({
      targetCommentId: "comment-child",
      parentCommentId: "comment-parent"
    });
  });

  it("拒绝在运营浏览器打开站外链接", async () => {
    const { app } = await createAppFixture();
    const response = await app.inject({
      method: "POST",
      url: "/api/session/open-note",
      payload: { url: "https://example.com/post" }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe("仅支持打开小红书网页链接");
  });
});

describe("帖子 API", () => {
  it("为没有草稿的帖子生成任务评论", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({
      source: "keyword",
      query: "充值",
      maxNotes: 10,
      commentTemplate: "99元充到本人账号，有需要可以了解。"
    });
    const note = repository.upsertNote(task.id, {
      noteId: "fedcba9876543210fedcba98",
      title: "求充值帮助",
      authorName: "测试作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/fedcba9876543210fedcba98",
      canonicalUrl: "https://www.xiaohongshu.com/explore/fedcba9876543210fedcba98",
      coverUrl: null,
      metricsText: null
    });

    const response = await app.inject({ method: "POST", url: `/api/notes/${note.id}/draft` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      noteDbId: note.id,
      status: "ready",
      content: "99元充到本人账号，有需要可以了解。"
    });
  });

  it("为高意向用户评论生成定向回复草稿", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({
      source: "keyword",
      query: "充值",
      maxNotes: 10,
      replyTemplate: "我是99元充到本人账号，有售后保障。"
    });
    const note = repository.upsertNote(task.id, {
      noteId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      title: "ChatGPT 充值",
      authorName: "帖子作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa",
      canonicalUrl: "https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa",
      coverUrl: null,
      metricsText: null
    });
    const comment = repository.upsertComment(task.id, note.id, {
      commentId: "comment-1",
      authorName: "咨询用户",
      content: "怎么充值？",
      leadScore: 90,
      leadCategory: "need"
    });

    const response = await app.inject({ method: "POST", url: `/api/comments/${comment.id}/draft` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      targetType: "comment",
      targetCommentId: "comment-1",
      authorName: "咨询用户",
      content: "我是99元充到本人账号，有售后保障。"
    });
  });

  it("批量生成帖子和用户回复草稿", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({
      source: "keyword",
      query: "ChatGPT 充值\nGPT Plus",
      maxNotes: 10,
      commentTemplate: "帖子评论",
      replyTemplate: "用户回复"
    });
    const makeNote = (noteId, title) => repository.upsertNote(task.id, {
      noteId,
      title,
      authorName: "测试作者",
      authorUrl: null,
      sourceUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
      canonicalUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
      coverUrl: null,
      metricsText: null
    });
    const firstNote = makeNote("111111111111111111111111", "第一篇");
    const secondNote = makeNote("222222222222222222222222", "第二篇");
    const comment = repository.upsertComment(task.id, firstNote.id, {
      commentId: "comment-batch",
      authorName: "咨询用户",
      content: "有代冲吗",
      leadScore: 90,
      leadCategory: "need"
    });

    const notesResponse = await app.inject({
      method: "POST",
      url: "/api/notes/drafts/batch",
      payload: { ids: [firstNote.id, secondNote.id] }
    });
    const commentsResponse = await app.inject({
      method: "POST",
      url: "/api/comments/drafts/batch",
      payload: { ids: [comment.id] }
    });

    expect(notesResponse.json()).toMatchObject({ requested: 2, created: 2, existing: 0 });
    expect(commentsResponse.json()).toMatchObject({ requested: 1, created: 1, existing: 0 });
    expect(repository.listDrafts()).toHaveLength(3);
  });

  it("手动生成读取当前默认文案并支持按新默认重新生成", async () => {
    const { app, repository, automation, aiService } = await createAppFixture();
    const firstTemplate = repository.createCopyTemplate({
      name: "第一版",
      targetType: "note",
      category: "测试",
      content: "第一版主体",
      lockedSuffix: "固定后缀",
      defaultNote: true,
      defaultComment: false,
      enabled: true
    });
    const task = repository.createTask({ source: "keyword", query: "测试", maxNotes: 10, aiMode: "inherit" });
    const note = repository.upsertNote(task.id, {
      noteId: "333333333333333333333333",
      title: "需要服务",
      authorName: "测试作者",
      sourceUrl: "https://www.xiaohongshu.com/explore/333333333333333333333333",
      canonicalUrl: "https://www.xiaohongshu.com/explore/333333333333333333333333"
    });
    const receivedTemplates = [];
    automation.resolveDraftTemplate = (targetType) => {
      const template = repository.getDefaultCopyTemplate(targetType);
      return { content: template?.content || "", lockedSuffix: template?.lockedSuffix || "", templateId: template?.id || null };
    };
    automation.createDraftPackage = ({ targetType, task: draftTask, aiDraft }) => {
      const template = automation.resolveDraftTemplate(targetType, draftTask);
      const content = `${template.content}${template.lockedSuffix}`;
      const variants = [content, aiDraft ? `${aiDraft}${template.lockedSuffix}` : ""].filter(Boolean);
      return { content, variants, templateId: template.templateId, accountId: draftTask.accountId, riskLevel: "low", riskReasons: [], similarityScore: 0 };
    };
    aiService.analyzeNotes = async (notes, _task, template) => {
      receivedTemplates.push(template.content);
      return new Map(notes.map((item) => [item.noteId, { draft: `AI：${template.content}` }]));
    };

    const created = await app.inject({ method: "POST", url: `/api/notes/${note.id}/draft` });
    expect(created.json()).toMatchObject({
      templateId: firstTemplate.id,
      content: "第一版主体固定后缀",
      variants: ["第一版主体固定后缀", "AI：第一版主体固定后缀"]
    });
    expect(task).toMatchObject({ noteTemplateId: null, commentTemplate: null });

    const secondTemplate = repository.createCopyTemplate({
      name: "第二版",
      targetType: "note",
      category: "测试",
      content: "第二版主体",
      lockedSuffix: "新后缀",
      defaultNote: true,
      defaultComment: false,
      enabled: true
    });
    const regenerated = await app.inject({ method: "POST", url: `/api/drafts/${created.json().id}/regenerate` });
    expect(regenerated.json()).toMatchObject({
      templateId: secondTemplate.id,
      content: "第二版主体新后缀",
      variants: ["第二版主体新后缀", "AI：第二版主体新后缀"],
      status: "ready"
    });
    expect(receivedTemplates).toEqual(["第一版主体", "第二版主体"]);
  });
});

describe("AI 配置 API", () => {
  it("新增多服务商配置时不返回完整密钥", async () => {
    const { app } = await createAppFixture();
    const response = await app.inject({
      method: "POST",
      url: "/api/ai/providers",
      payload: {
        name: "OpenAI 主配置",
        provider: "openai",
        apiType: "chat_completions",
        authMode: "bearer",
        enabled: true,
        active: true,
        baseUrl: "https://api.openai.com/v1",
        model: "example-model",
        apiKey: "sk-example-secret",
        clearApiKey: false
      }
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      name: "OpenAI 主配置",
      enabled: true,
      model: "example-model",
      keyConfigured: true,
      connectionStatus: "idle"
    });
    expect(JSON.stringify(response.json())).not.toContain("sk-example-secret");

    const revealed = await app.inject({ method: "GET", url: `/api/ai/providers/${response.json().id}/key` });
    expect(revealed.json()).toEqual({ apiKey: "sk-example-secret" });
  });

  it("加载模型列表并验证指定服务商", async () => {
    const { app, aiService } = await createAppFixture();
    const provider = await aiService.createProvider({
      name: "DeepSeek",
      provider: "deepseek",
      apiType: "chat_completions",
      authMode: "bearer",
      enabled: true,
      active: true,
      baseUrl: "https://api.deepseek.com",
      model: "example-model",
      apiKey: "sk-example-secret"
    });
    const models = await app.inject({ method: "POST", url: `/api/ai/providers/${provider.id}/models` });
    const response = await app.inject({ method: "POST", url: `/api/ai/providers/${provider.id}/test` });

    expect(models.json().models).toEqual(["example-model", "example-model-mini"]);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true, message: "模型连接正常" });
  });
});

describe("发布队列 API", () => {
  it("批量删除可处理文案并保留发布记录", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const createDraft = (noteId) => {
      const note = repository.upsertNote(task.id, {
        noteId,
        title: "求充值帮助",
        authorName: "测试作者",
        authorUrl: null,
        sourceUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
        canonicalUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
        coverUrl: null,
        metricsText: null
      });
      return repository.ensureDraft(note.id, "测试草稿");
    };
    const ready = createDraft("333333333333333333333333");
    const published = createDraft("444444444444444444444444");
    repository.updateDraft(published.id, { status: "published" });

    const response = await app.inject({
      method: "POST",
      url: "/api/drafts/delete-batch",
      payload: { ids: [ready.id, published.id] }
    });

    expect(response.json()).toMatchObject({ requested: 2, deleted: 1, blocked: [{ id: published.id }] });
    expect(repository.getDraft(ready.id)).toBeNull();
    expect(repository.getDraft(published.id).status).toBe("published");
  });

  it("编辑待发布文案后保持队列状态并重新计算风险", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({ source: "keyword", query: "露营", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "0123456789abcdef01234567",
      title: "周末露营清单",
      authorName: "测试作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      canonicalUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      coverUrl: null,
      metricsText: null
    });
    const draft = repository.ensureDraft(note.id, "原评论", null, {
      variants: ["原评论", "AI 优化评论"]
    });

    const response = await app.inject({
      method: "PATCH",
      url: `/api/drafts/${draft.id}`,
      payload: { content: "加我微信了解充值", variantIndex: 1 }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ content: "加我微信了解充值", status: "ready", riskLevel: "high" });
    expect(response.json().variants).toEqual(["原评论", "加我微信了解充值"]);
    expect(response.json().riskReasons).toContain("包含站外联系引导");
  });

  it("待发布文案调用完整发布流程", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({ source: "keyword", query: "咖啡", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "abcdef0123456789abcdef01",
      title: "手冲咖啡记录",
      authorName: "测试作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01",
      canonicalUrl: "https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01",
      coverUrl: null,
      metricsText: null
    });
    const draft = repository.ensureDraft(note.id, "感谢分享");

    const response = await app.inject({ method: "POST", url: `/api/drafts/${draft.id}/send` });
    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe("published");
  });

  it("预览并创建单账号串行发布任务，阻止重复启动", async () => {
    const { app, repository, publisher } = await createAppFixture();
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const createDraft = (noteId) => {
      const note = repository.upsertNote(task.id, {
        noteId,
        title: "求充值帮助",
        authorName: "测试作者",
        sourceUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
        canonicalUrl: `https://www.xiaohongshu.com/explore/${noteId}`
      });
      return repository.ensureDraft(
        note.id,
        "我是99元充到本人账号，有售后保障，有需要可以了解。",
        null,
        { riskLevel: "medium", riskReasons: ["身份表达容易被理解为买家体验"] }
      );
    };
    const drafts = [
      createDraft("123456789abcdef012345678"),
      createDraft("223456789abcdef012345678")
    ];

    const preview = await app.inject({
      method: "POST",
      url: "/api/publish-batches/preview",
      payload: { ids: drafts.map((draft) => draft.id) }
    });
    expect(preview.json()).toMatchObject({ eligibleCount: 2, excludedCount: 0, riskCount: 2 });

    const response = await app.inject({
      method: "POST",
      url: "/api/publish-batches",
      payload: { ids: drafts.map((draft) => draft.id) }
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().batch).toMatchObject({ total: 2, status: "queued" });
    expect(publisher.started).toEqual([response.json().batch.id]);

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/publish-batches",
      payload: { ids: drafts.map((draft) => draft.id) }
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().message).toContain("已有自动发布任务");
  });
});

describe("线索分页和删除 API", () => {
  it("按服务端分页返回帖子和用户评论", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 50 });
    let firstNote = null;
    for (let index = 0; index < 25; index += 1) {
      const noteId = String(index + 1).padStart(24, "0");
      const note = repository.upsertNote(task.id, {
        noteId,
        title: `充值线索 ${index + 1}`,
        authorName: `作者 ${index + 1}`,
        sourceUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
        canonicalUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
        leadScore: index % 2 === 0 ? 80 : 20,
        leadCategory: index % 2 === 0 ? "need" : "irrelevant",
        publishedAt: new Date(Date.now() - index * 60_000).toISOString()
      });
      firstNote ||= note;
      repository.upsertComment(task.id, firstNote.id, {
        commentId: `comment-${index + 1}`,
        authorName: `咨询用户 ${index + 1}`,
        content: `怎么充值 ${index + 1}`,
        leadScore: index % 2 === 0 ? 90 : 30,
        leadCategory: index % 2 === 0 ? "need" : "inquiry",
        publishedAt: new Date(Date.now() - index * 60_000).toISOString()
      });
    }

    const notes = await app.inject({ method: "GET", url: "/api/notes?page=2&pageSize=20&sort=newest" });
    expect(notes.statusCode).toBe(200);
    expect(notes.json()).toMatchObject({ page: 2, pageSize: 20, total: 25, totalPages: 2 });
    expect(notes.json().items).toHaveLength(5);

    const comments = await app.inject({ method: "GET", url: "/api/comments?page=1&pageSize=20&intent=high" });
    expect(comments.statusCode).toBe(200);
    expect(comments.json()).toMatchObject({ page: 1, pageSize: 20, total: 13, totalPages: 1 });
    expect(comments.json().items).toHaveLength(13);
  });

  it("永久删除帖子并级联用户评论和未发布文案", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "999999999999999999999991",
      title: "待删除帖子",
      authorName: "测试作者",
      sourceUrl: "https://www.xiaohongshu.com/explore/999999999999999999999991",
      canonicalUrl: "https://www.xiaohongshu.com/explore/999999999999999999999991"
    });
    const comment = repository.upsertComment(task.id, note.id, {
      commentId: "delete-comment",
      authorName: "咨询用户",
      content: "怎么充值"
    });
    repository.ensureDraft(note.id, "待发布回复", comment.id);

    const response = await app.inject({ method: "DELETE", url: `/api/notes/${note.id}` });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ deleted: 1, commentsDeleted: 1, draftsDeleted: 1 });
    expect(repository.getNote(note.id)).toBeNull();
    expect(repository.getComment(comment.id)).toBeNull();
    expect(repository.isOpportunitySuppressed("note", note.noteId)).toBe(true);
  });

  it("存在发布记录时拒绝删除线索", async () => {
    const { app, repository } = await createAppFixture();
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "999999999999999999999992",
      title: "已发布帖子",
      authorName: "测试作者",
      sourceUrl: "https://www.xiaohongshu.com/explore/999999999999999999999992",
      canonicalUrl: "https://www.xiaohongshu.com/explore/999999999999999999999992"
    });
    const draft = repository.ensureDraft(note.id, "已发布内容");
    repository.updateDraft(draft.id, { status: "published" });

    const response = await app.inject({ method: "DELETE", url: `/api/notes/${note.id}` });
    expect(response.statusCode).toBe(409);
    expect(response.json().message).toContain("已发布记录");
    expect(repository.getNote(note.id)).not.toBeNull();
  });
});

describe("运营配置 API", () => {
  it("维护文案、执行规则和跳过状态", async () => {
    const { app, repository, aiService } = await createAppFixture();
    const templateResponse = await app.inject({
      method: "POST",
      url: "/api/copy-templates",
      payload: {
        name: "售后说明",
        targetType: "both",
        category: "售后",
        content: "99元充到本人账号，有售后保障。",
        lockedSuffix: "固定口令",
        defaultNote: true,
        defaultComment: true,
        enabled: true
      }
    });
    expect(templateResponse.statusCode).toBe(201);
    expect(templateResponse.json()).toMatchObject({ defaultNote: true, defaultComment: true });

    const settingsResponse = await app.inject({
      method: "PUT",
      url: "/api/operation-settings",
      payload: {
        dailyPublishLimit: 12,
        minIntervalMinutes: 8,
        maxPerNote: 2,
        pauseAfterFailures: 3,
        retentionDays: 45,
        staleOpportunityDays: 21,
        verifyAfterPublish: true
      }
    });
    expect(settingsResponse.json()).toMatchObject({ dailyPublishLimit: 12, minIntervalMinutes: 8 });

    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "777777777777777777777777",
      title: "哪里可以充值",
      authorName: "测试作者",
      sourceUrl: "https://www.xiaohongshu.com/explore/777777777777777777777777",
      canonicalUrl: "https://www.xiaohongshu.com/explore/777777777777777777777777"
    });
    const dismissResponse = await app.inject({
      method: "POST",
      url: `/api/notes/${note.id}/dismiss`,
      payload: { reason: "已经评论" }
    });
    expect(dismissResponse.json()).toMatchObject({ dismissReason: "已经评论" });
    const restoreResponse = await app.inject({ method: "POST", url: `/api/notes/${note.id}/restore` });
    expect(restoreResponse.json()).toMatchObject({ dismissedAt: null });
    const unavailableResponse = await app.inject({ method: "GET", url: `/api/tasks/${task.id}/keyword-suggestions` });
    expect(unavailableResponse.statusCode).toBe(409);
    expect(unavailableResponse.json().message).toContain("配置并启用 AI");

    Object.assign(aiService.providers[0], {
      enabled: true,
      model: "example-model",
      keyConfigured: true,
      connectionStatus: "ready"
    });
    const suggestionResponse = await app.inject({ method: "GET", url: `/api/tasks/${task.id}/keyword-suggestions` });
    expect(suggestionResponse.json()).toMatchObject({
      source: "ai",
      suggestions: [{ keyword: "充值相关问题", reason: "与当前任务主题直接相关" }]
    });
  });
});
