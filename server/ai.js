import { chmod, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

const analysisSchema = z.object({
  results: z.array(z.object({
    noteId: z.string(),
    score: z.number().min(0).max(100),
    reason: z.string().trim().max(120),
    category: z.enum(["need", "inquiry", "problem", "solved", "peer_promo", "irrelevant", "risk"]),
    draft: z.string().trim().max(500).nullable().optional()
  })).max(50)
});

const commentAnalysisSchema = z.object({
  results: z.array(z.object({
    commentId: z.string(),
    score: z.number().min(0).max(100),
    reason: z.string().trim().max(120),
    category: z.enum(["need", "inquiry", "problem", "solved", "peer_promo", "irrelevant", "risk"]),
    draft: z.string().trim().max(500).nullable().optional()
  })).max(50)
});

const keywordSuggestionSchema = z.object({
  suggestions: z.array(z.object({
    keyword: z.string().trim().min(2).max(30),
    reason: z.string().trim().min(1).max(80)
  })).max(8)
});

export class AiService {
  constructor({ repository, keyFile, fetchImpl = globalThis.fetch }) {
    this.repository = repository;
    this.keyFile = keyFile;
    this.fetchImpl = fetchImpl;
  }

  async getPublicSettings() {
    const providers = await Promise.all(this.repository.listAiProviders().map((provider) => this.toPublicProvider(provider)));
    const active = providers.find((provider) => provider.active) || providers[0] || null;
    const ready = Boolean(
      active?.enabled
      && active.model
      && (active.authMode === "none" || active.keyConfigured)
      && active.connectionStatus === "ready"
    );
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
      connectionMessage: active?.connectionMessage || null,
      providers,
      status: ready ? "ready" : "idle"
    };
  }

  async getProviderKey(id) {
    if (!this.repository.getAiProvider(id)) return null;
    return { apiKey: await this.readApiKey(id) };
  }

  async createProvider(input) {
    if (input.enabled && input.authMode !== "none" && !input.apiKey?.trim()) {
      throw new Error("启用 AI 前请填写 API Key");
    }
    const provider = this.repository.createAiProvider(input);
    await this.updateProviderKey(provider.id, input);
    return this.toPublicProvider(provider);
  }

  async updateProvider(id, input) {
    const current = this.repository.getAiProvider(id);
    if (!current) return null;
    const nextEnabled = input.enabled ?? current.enabled;
    const nextModel = input.model === undefined ? current.model : input.model.trim();
    if (nextEnabled && !nextModel) throw new Error("启用 AI 前请选择模型");
    await this.assertProviderKey(current, input);
    const currentKey = await this.readApiKey(id);
    const submittedKey = input.apiKey?.trim();
    const keyChanged = input.clearApiKey
      ? Boolean(currentKey)
      : submittedKey !== undefined && submittedKey !== currentKey;
    const connectionFields = ["provider", "apiType", "authMode", "baseUrl", "model"];
    const connectionChanged = connectionFields.some((field) => (
      input[field] !== undefined && String(input[field]).trim() !== String(current[field] || "").trim()
    )) || keyChanged;
    const provider = this.repository.updateAiProvider(id, { ...input, resetConnection: connectionChanged });
    await this.updateProviderKey(id, input);
    return this.toPublicProvider(provider);
  }

  async deleteProvider(id) {
    const provider = this.repository.deleteAiProvider(id);
    if (!provider) return null;
    await this.removeApiKey(id);
    return provider;
  }

  async activateProvider(id) {
    const provider = this.repository.activateAiProvider(id);
    return provider ? this.toPublicProvider(provider) : null;
  }

  async testConnection(overrides = {}) {
    const settings = this.resolveProvider(overrides);
    const apiKey = await this.resolveApiKey(settings, overrides);
    if (!settings.model) throw new Error("请填写模型名称");
    if (settings.authMode !== "none" && !apiKey) throw new Error("请填写 API Key");

    try {
      const payload = await this.requestCompletion(settings, apiKey, [
        { role: "system", content: "仅返回 JSON：{\"ok\":true}" },
        { role: "user", content: "请返回连接测试结果。" }
      ], "connection_test");
      const content = this.extractContent(payload);
      if (!content) throw new Error("模型未返回内容");
      if (settings.id) {
        this.repository.updateAiProviderState(settings.id, {
          connectionStatus: "ready",
          connectionMessage: "模型连接正常",
          tested: true
        });
      }
      return { ok: true, model: payload.model || settings.model, message: "模型连接正常" };
    } catch (error) {
      if (settings.id) {
        this.repository.updateAiProviderState(settings.id, {
          connectionStatus: "error",
          connectionMessage: error.message,
          tested: true
        });
      }
      throw error;
    }
  }

  async loadModels(overrides = {}) {
    const settings = this.resolveProvider(overrides);
    const apiKey = await this.resolveApiKey(settings, overrides);
    if (settings.authMode !== "none" && !apiKey) throw new Error("请填写 API Key");
    const response = await this.fetchImpl(this.modelListEndpoint(settings), {
      method: "GET",
      headers: this.requestHeaders(settings, apiKey, false),
      signal: AbortSignal.timeout(20_000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload.error?.message || payload.message || `HTTP ${response.status}`;
      throw new Error(`模型列表加载失败：${detail}`);
    }
    const models = this.extractModels(settings, payload);
    if (!models.length) throw new Error("接口未返回可用模型，请手动填写模型名称");
    if (settings.id) this.repository.updateAiProviderState(settings.id, { models });
    return { models, loadedAt: new Date().toISOString() };
  }

  async analyzeNotes(notes, task, draftTemplate = {}) {
    const settings = this.repository.getActiveAiProvider();
    const apiKey = settings ? await this.readApiKey(settings.id) : "";
    if (["off", "rules"].includes(task.aiMode) || !notes.length) return new Map();
    if (!this.isProviderReady(settings, apiKey)) return new Map();

    const systemPrompt = [
      "你是小红书公开内容的评论机会分析器。",
      "请判断帖子标题是否表达了对目标服务的明确需求、询价、求助或支付失败。",
      "成功分享、教程、泛讨论和同行推广应给低分。",
      "将内容分为 need（明确需求）、inquiry（咨询比较）、solved（已经解决）、peer_promo（同行推广）、irrelevant（无关）或 risk（不适合互动）。",
      "返回 JSON 对象，格式为 {\"results\":[{\"noteId\":\"...\",\"score\":0,\"reason\":\"...\",\"category\":\"need\",\"draft\":null}]}。",
      `score 为 0 到 100；${task.leadThreshold ?? 60} 分以上才给 draft。`,
      "draft 必须自然、简短，不冒充买家，明确以服务提供方身份表达，不包含站外联系方式，不超过 500 个字符。",
      "保留业务文案中的价格和售后事实，不得自行编造保障。",
      "fixedSuffix 由系统自动追加，draft 中不要重复输出 fixedSuffix。",
      task.aiPrompt ? `本任务补充要求：${task.aiPrompt}` : ""
    ].join("\n");
    const requestBody = {
      taskQuery: task.query || task.name,
      offerTemplate: draftTemplate.content || task.commentTemplate || "",
      fixedSuffix: draftTemplate.lockedSuffix || "",
      notes: notes.map((note) => ({
        noteId: note.noteId,
        title: note.title,
        author: note.authorName || "",
        metrics: note.metricsText || ""
      }))
    };
    const payload = await this.requestCompletion(settings, apiKey, [
      { role: "system", content: systemPrompt },
      { role: "user", content: JSON.stringify(requestBody) }
    ], "note_analysis");
    const parsed = analysisSchema.parse(this.parseJson(this.extractContent(payload)));
    const validIds = new Set(notes.map((note) => note.noteId));

    const model = payload.model || settings.model;
    return new Map(parsed.results
      .filter((item) => validIds.has(item.noteId))
      .map((item) => [item.noteId, { ...item, model }]));
  }

  async analyzeComments(comments, task, draftTemplate = {}) {
    const settings = this.repository.getActiveAiProvider();
    const apiKey = settings ? await this.readApiKey(settings.id) : "";
    if (["off", "rules"].includes(task.aiMode) || !comments.length) return new Map();
    if (!this.isProviderReady(settings, apiKey)) return new Map();

    const systemPrompt = [
      "你是小红书公开评论的回复机会分析器。",
      "判断评论者是否正在询价、求充值渠道、遇到支付或订阅问题，或明确需要目标服务。",
      "将评论分为 need（明确需求）、inquiry（询问比较）、problem（支付或使用问题）、solved（已经解决）、peer_promo（同行推广）、irrelevant（无关）或 risk（不适合互动）。",
      "返回 JSON 对象，格式为 {\"results\":[{\"commentId\":\"...\",\"score\":0,\"reason\":\"...\",\"category\":\"need\",\"draft\":null}]}。",
      `score 为 0 到 100；${task.leadThreshold ?? 60} 分以上才给 draft。`,
      "draft 是对该评论用户的直接回复，必须自然简短，不冒充买家，不包含站外联系方式，不超过 500 个字符。",
      "保留业务模板中的价格和售后事实，不得自行编造保障。",
      "fixedSuffix 由系统自动追加，draft 中不要重复输出 fixedSuffix。",
      task.aiPrompt ? `本任务补充要求：${task.aiPrompt}` : ""
    ].join("\n");
    const requestBody = {
      taskQuery: task.query || task.name,
      replyTemplate: draftTemplate.content || task.replyTemplate || "",
      fixedSuffix: draftTemplate.lockedSuffix || "",
      comments: comments.map((comment) => ({
        commentId: comment.commentId,
        noteTitle: comment.noteTitle || "",
        content: comment.content,
        isReply: Boolean(comment.isReply)
      }))
    };
    const payload = await this.requestCompletion(settings, apiKey, [
      { role: "system", content: systemPrompt },
      { role: "user", content: JSON.stringify(requestBody) }
    ], "comment_analysis");
    const parsed = commentAnalysisSchema.parse(this.parseJson(this.extractContent(payload)));
    const validIds = new Set(comments.map((comment) => comment.commentId));
    const model = payload.model || settings.model;
    return new Map(parsed.results
      .filter((item) => validIds.has(item.commentId))
      .map((item) => [item.commentId, { ...item, model }]));
  }

  async suggestKeywords(task, titles = []) {
    const settings = this.repository.getActiveAiProvider();
    const apiKey = settings ? await this.readApiKey(settings.id) : "";
    if (!this.isProviderReady(settings, apiKey)) {
      throw new Error("请先配置并启用 AI 模型");
    }
    const existing = String(task.query || "").split(/[、,，\r\n]+/u).map((item) => item.trim()).filter(Boolean);
    const payload = await this.requestCompletion(settings, apiKey, [
      {
        role: "system",
        content: [
          "你是小红书搜索词优化助手。",
          "先只根据现有关键词识别任务的核心主题和所属领域，再给出最多8个新的中文搜索关键词。",
          "所有推荐词必须与现有关键词处于同一主题、同一领域，不能把其他行业的需求词或营销词套入当前主题。",
          "帖子标题只能作为同领域的辅助证据；标题与核心主题不一致时必须忽略。",
          "不要从评论文案、回复模板或常见营销场景推断当前业务，也不要无依据加入充值、支付、会员、订阅、代充、价格或售后等产品词。",
          "例如现有关键词是“北京游玩路线”，只能推荐旅游领域的路线、景点、交通、行程或攻略相关词，绝不能推荐充值、支付或会员相关词。",
          "推荐词应覆盖同领域内真实的搜索表达、具体问题和选择需求，不要推荐成功分享或同行广告词。",
          "每条 reason 要简短说明它与原主题的直接关系。",
          "不要返回已有关键词。仅返回 JSON：{\"suggestions\":[{\"keyword\":\"...\",\"reason\":\"...\"}]}。"
        ].join("\n")
      },
      { role: "user", content: JSON.stringify({ existing, sameTopicTitles: titles.slice(0, 20) }) }
    ], "keyword_suggestion");
    const parsed = keywordSuggestionSchema.parse(this.parseJson(this.extractContent(payload)));
    const existingSet = new Set(existing.map((item) => item.toLowerCase()));
    return parsed.suggestions.filter((item) => !existingSet.has(item.keyword.toLowerCase()));
  }

  resolveProvider(overrides = {}) {
    const hasInlineConfig = Boolean(overrides.baseUrl || overrides.provider || overrides.apiType || overrides.authMode);
    const stored = overrides.id
      ? this.repository.getAiProvider(overrides.id)
      : hasInlineConfig
        ? null
        : this.repository.getActiveAiProvider();
    if (overrides.id && !stored) {
      const error = new Error("AI 配置不存在");
      error.statusCode = 404;
      throw error;
    }
    const fallback = stored || {
      id: null,
      name: "临时配置",
      provider: "custom",
      apiType: "chat_completions",
      authMode: "bearer",
      baseUrl: "https://api.openai.com/v1",
      model: ""
    };
    return {
      ...fallback,
      name: overrides.name?.trim() || fallback.name,
      provider: overrides.provider || fallback.provider,
      apiType: overrides.apiType || fallback.apiType,
      authMode: overrides.authMode || fallback.authMode,
      baseUrl: overrides.baseUrl?.trim() || fallback.baseUrl,
      model: overrides.model?.trim() || fallback.model
    };
  }

  isProviderReady(settings, apiKey) {
    return Boolean(
      settings?.enabled
      && settings.model
      && settings.connectionStatus === "ready"
      && (settings.authMode === "none" || apiKey)
    );
  }

  async requestCompletion(settings, apiKey, messages, kind = "completion") {
    const endpoint = this.completionEndpoint(settings);
    const requestBody = this.completionBody(settings, messages);
    const request = () => this.fetchImpl(endpoint, {
      method: "POST",
      headers: this.requestHeaders(settings, apiKey),
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(45_000)
    });
    let response = await request();

    // 兼容服务可能不实现结构化输出参数，参数错误时保留 JSON 提示并降级重试。
    if (response.status === 400 && (requestBody.response_format || requestBody.text)) {
      delete requestBody.response_format;
      delete requestBody.text;
      response = await request();
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload.error?.message || payload.message || `HTTP ${response.status}`;
      throw new Error(`AI 调用失败：${detail}`);
    }
    this.repository.recordAiUsage(kind, {
      model: payload.model || settings.model,
      promptTokens: payload.usage?.prompt_tokens || payload.usage?.input_tokens,
      completionTokens: payload.usage?.completion_tokens || payload.usage?.output_tokens
    });
    return payload;
  }

  completionBody(settings, messages) {
    if (settings.apiType === "anthropic_messages") {
      return {
        model: settings.model,
        system: messages.filter((item) => item.role === "system").map((item) => item.content).join("\n"),
        messages: messages.filter((item) => item.role !== "system"),
        max_tokens: 2_048,
        temperature: 0.1
      };
    }
    if (settings.apiType === "responses") {
      return {
        model: settings.model,
        input: messages,
        text: { format: { type: "json_object" } }
      };
    }
    return {
      model: settings.model,
      messages,
      temperature: 0.1,
      response_format: { type: "json_object" }
    };
  }

  requestHeaders(settings, apiKey, includeContentType = true) {
    const headers = {};
    if (includeContentType) headers["Content-Type"] = "application/json";
    if (settings.authMode === "bearer" && apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (settings.authMode === "x_api_key" && apiKey) headers["x-api-key"] = apiKey;
    if (settings.apiType === "anthropic_messages") headers["anthropic-version"] = "2023-06-01";
    return headers;
  }

  extractContent(payload) {
    if (typeof payload?.output_text === "string") return payload.output_text.trim();
    const chatContent = payload?.choices?.[0]?.message?.content;
    if (typeof chatContent === "string") return chatContent.trim();
    if (Array.isArray(chatContent)) {
      return chatContent.map((item) => item?.text || item?.content || "").join("").trim();
    }
    if (Array.isArray(payload?.content)) {
      return payload.content.map((item) => item?.text || "").join("").trim();
    }
    if (Array.isArray(payload?.output)) {
      return payload.output.flatMap((item) => item?.content || []).map((item) => item?.text || "").join("").trim();
    }
    return "";
  }

  parseJson(content) {
    const cleaned = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
      throw new Error("AI 返回内容不是有效 JSON");
    }
  }

  apiRoot(baseUrl) {
    return baseUrl.trim().replace(/\/+$/, "").replace(/\/(?:chat\/completions|responses|messages|models)$/i, "");
  }

  completionEndpoint(settings) {
    const normalized = settings.baseUrl.trim().replace(/\/+$/, "");
    const suffix = settings.apiType === "responses"
      ? "/responses"
      : settings.apiType === "anthropic_messages"
        ? "/messages"
        : "/chat/completions";
    return normalized.endsWith(suffix) ? normalized : `${this.apiRoot(normalized)}${suffix}`;
  }

  modelListEndpoint(settings) {
    if (settings.provider === "ollama") {
      return `${new URL(settings.baseUrl).origin}/api/tags`;
    }
    return `${this.apiRoot(settings.baseUrl)}/models`;
  }

  extractModels(settings, payload) {
    const values = settings.provider === "ollama"
      ? (payload.models || []).map((item) => item.model || item.name)
      : (payload.data || payload.models || []).map((item) => item.id || item.model || item.name);
    return [...new Set(values
      .map((item) => String(item || "").trim())
      .filter((item) => item && item.length <= 200))]
      .sort((left, right) => left.localeCompare(right))
      .slice(0, 500);
  }

  keyPath(providerId) {
    const safeId = String(providerId || "temporary").replace(/[^a-zA-Z0-9_-]/g, "");
    return `${dirname(this.keyFile)}/ai-provider-${safeId}.key`;
  }

  async readApiKey(providerId) {
    try {
      return (await readFile(this.keyPath(providerId), "utf8")).trim();
    } catch (error) {
      if (error.code === "ENOENT") return "";
      throw error;
    }
  }

  async resolveApiKey(settings, overrides = {}) {
    return overrides.apiKey?.trim() || (settings.id ? await this.readApiKey(settings.id) : "");
  }

  async toPublicProvider(provider) {
    const apiKey = await this.readApiKey(provider.id);
    return {
      ...provider,
      keyConfigured: Boolean(apiKey),
      apiKeyMasked: apiKey ? this.maskKey(apiKey) : null
    };
  }

  async assertProviderKey(current, input) {
    const authMode = input.authMode || current.authMode;
    const enabled = input.enabled ?? current.enabled;
    if (!enabled || authMode === "none") return;
    const nextKey = input.clearApiKey ? "" : input.apiKey?.trim() || await this.readApiKey(current.id);
    if (!nextKey) throw new Error("启用 AI 前请填写 API Key");
  }

  async updateProviderKey(id, input) {
    if (input.clearApiKey) {
      await this.removeApiKey(id);
      return;
    }
    if (!input.apiKey?.trim()) return;
    const path = this.keyPath(id);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, input.apiKey.trim(), { encoding: "utf8", mode: 0o600 });
    await chmod(path, 0o600);
  }

  async removeApiKey(id) {
    await unlink(this.keyPath(id)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }

  maskKey(apiKey) {
    if (apiKey.length <= 8) return "已配置";
    return `${apiKey.slice(0, 3)}****${apiKey.slice(-4)}`;
  }
}
