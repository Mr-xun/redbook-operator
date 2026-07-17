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
    const settings = this.repository.getAiSettings();
    const apiKey = await this.readApiKey();
    const keyConfigured = Boolean(apiKey);
    const ready = settings.enabled && keyConfigured && Boolean(settings.model);
    return {
      ...settings,
      keyConfigured,
      apiKeyMasked: keyConfigured ? this.maskKey(apiKey) : null,
      status: ready ? "ready" : "idle"
    };
  }

  async saveSettings(input) {
    const previousKey = await this.readApiKey();
    const nextKey = input.clearApiKey ? "" : input.apiKey?.trim() || previousKey;
    if (input.enabled && !nextKey) throw new Error("启用 AI 前请填写 API Key");

    if (input.clearApiKey) {
      await unlink(this.keyFile).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    } else if (input.apiKey?.trim()) {
      await mkdir(dirname(this.keyFile), { recursive: true });
      await writeFile(this.keyFile, input.apiKey.trim(), { encoding: "utf8", mode: 0o600 });
      await chmod(this.keyFile, 0o600);
    }

    this.repository.updateAiSettings(input);
    return this.getPublicSettings();
  }

  async testConnection(overrides = {}) {
    const settings = this.resolveSettings(overrides);
    const apiKey = overrides.apiKey?.trim() || await this.readApiKey();
    if (!settings.model) throw new Error("请填写模型名称");
    if (!apiKey) throw new Error("请填写 API Key");

    const payload = await this.requestCompletion(settings, apiKey, [
      { role: "system", content: "仅返回 JSON：{\"ok\":true}" },
      { role: "user", content: "请返回连接测试结果。" }
    ], "connection_test");
    const content = this.extractContent(payload);
    if (!content) throw new Error("模型未返回内容");
    return { ok: true, model: payload.model || settings.model, message: "模型连接正常" };
  }

  async analyzeNotes(notes, task) {
    const settings = this.repository.getAiSettings();
    const apiKey = await this.readApiKey();
    if (["off", "rules"].includes(task.aiMode) || !notes.length) return new Map();
    if (!settings.enabled || !settings.model || !apiKey) return new Map();

    const systemPrompt = [
      "你是小红书公开内容的评论机会分析器。",
      "请判断帖子标题是否表达了对目标服务的明确需求、询价、求助或支付失败。",
      "成功分享、教程、泛讨论和同行推广应给低分。",
      "将内容分为 need（明确需求）、inquiry（咨询比较）、solved（已经解决）、peer_promo（同行推广）、irrelevant（无关）或 risk（不适合互动）。",
      "返回 JSON 对象，格式为 {\"results\":[{\"noteId\":\"...\",\"score\":0,\"reason\":\"...\",\"category\":\"need\",\"draft\":null}]}。",
      `score 为 0 到 100；${task.leadThreshold ?? 60} 分以上才给 draft。`,
      "draft 必须自然、简短，不冒充买家，明确以服务提供方身份表达，不包含站外联系方式，不超过 500 个字符。",
      "保留业务文案中的价格和售后事实，不得自行编造保障。",
      task.aiPrompt ? `本任务补充要求：${task.aiPrompt}` : ""
    ].join("\n");
    const requestBody = {
      taskQuery: task.query || task.name,
      offerTemplate: task.commentTemplate || "",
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

  async analyzeComments(comments, task) {
    const settings = this.repository.getAiSettings();
    const apiKey = await this.readApiKey();
    if (["off", "rules"].includes(task.aiMode) || !comments.length) return new Map();
    if (!settings.enabled || !settings.model || !apiKey) return new Map();

    const systemPrompt = [
      "你是小红书公开评论的回复机会分析器。",
      "判断评论者是否正在询价、求充值渠道、遇到支付或订阅问题，或明确需要目标服务。",
      "将评论分为 need（明确需求）、inquiry（询问比较）、problem（支付或使用问题）、solved（已经解决）、peer_promo（同行推广）、irrelevant（无关）或 risk（不适合互动）。",
      "返回 JSON 对象，格式为 {\"results\":[{\"commentId\":\"...\",\"score\":0,\"reason\":\"...\",\"category\":\"need\",\"draft\":null}]}。",
      `score 为 0 到 100；${task.leadThreshold ?? 60} 分以上才给 draft。`,
      "draft 是对该评论用户的直接回复，必须自然简短，不冒充买家，不包含站外联系方式，不超过 500 个字符。",
      "保留业务模板中的价格和售后事实，不得自行编造保障。",
      task.aiPrompt ? `本任务补充要求：${task.aiPrompt}` : ""
    ].join("\n");
    const requestBody = {
      taskQuery: task.query || task.name,
      replyTemplate: task.replyTemplate || task.commentTemplate || "",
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
    const settings = this.repository.getAiSettings();
    const apiKey = await this.readApiKey();
    if (!settings.enabled || !settings.model || !apiKey) {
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

  resolveSettings(overrides) {
    const stored = this.repository.getAiSettings();
    return {
      baseUrl: overrides.baseUrl?.trim() || stored.baseUrl,
      model: overrides.model?.trim() || stored.model
    };
  }

  async requestCompletion(settings, apiKey, messages, kind = "completion") {
    const endpoint = this.completionEndpoint(settings.baseUrl);
    const requestBody = {
      model: settings.model,
      messages,
      temperature: 0.1,
      response_format: { type: "json_object" }
    };
    let response = await this.fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(45_000)
    });

    // 部分兼容服务不实现 response_format，收到参数错误时回退到纯 JSON 提示。
    if (response.status === 400) {
      delete requestBody.response_format;
      response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(45_000)
      });
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload.error?.message || payload.message || `HTTP ${response.status}`;
      throw new Error(`AI 调用失败：${detail}`);
    }
    this.repository.recordAiUsage(kind, {
      model: payload.model || settings.model,
      promptTokens: payload.usage?.prompt_tokens,
      completionTokens: payload.usage?.completion_tokens
    });
    return payload;
  }

  extractContent(payload) {
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content === "string") return content.trim();
    if (Array.isArray(content)) {
      return content.map((item) => item?.text || item?.content || "").join("").trim();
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

  completionEndpoint(baseUrl) {
    const normalized = baseUrl.trim().replace(/\/+$/, "");
    return normalized.endsWith("/chat/completions")
      ? normalized
      : `${normalized}/chat/completions`;
  }

  async readApiKey() {
    try {
      return (await readFile(this.keyFile, "utf8")).trim();
    } catch (error) {
      if (error.code === "ENOENT") return "";
      throw error;
    }
  }

  maskKey(apiKey) {
    if (apiKey.length <= 8) return "已配置";
    return `${apiKey.slice(0, 3)}****${apiKey.slice(-4)}`;
  }
}
