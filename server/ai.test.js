import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AiService } from "./ai.js";
import { Repository } from "./db.js";

const temporaryDirectories = [];

async function createService(fetchImpl) {
  const directory = await mkdtemp(join(tmpdir(), "redbook-ai-"));
  temporaryDirectories.push(directory);
  const repository = new Repository(":memory:");
  const service = new AiService({
    repository,
    keyFile: join(directory, "legacy-ai-api-key"),
    fetchImpl
  });
  return { repository, service, directory };
}

async function configureProvider(service, repository, overrides = {}) {
  const provider = await service.createProvider({
    name: "测试模型",
    provider: "openai",
    apiType: "chat_completions",
    authMode: "bearer",
    baseUrl: "https://api.openai.com/v1",
    model: "example-model",
    enabled: true,
    active: true,
    apiKey: "sk-example-secret",
    clearApiKey: false,
    ...overrides
  });
  repository.updateAiProviderState(provider.id, {
    connectionStatus: "ready",
    connectionMessage: "模型连接正常",
    tested: true
  });
  return provider;
}

afterEach(async () => {
  while (temporaryDirectories.length) {
    await rm(temporaryDirectories.pop(), { recursive: true, force: true });
  }
});

describe("AI 多服务商配置", () => {
  it("为每个服务商独立保存密钥且公开配置只返回掩码", async () => {
    const { service, directory } = await createService();
    const openai = await service.createProvider({
      name: "OpenAI 主配置",
      provider: "openai",
      apiType: "chat_completions",
      authMode: "bearer",
      baseUrl: "https://api.openai.com/v1",
      model: "example-model",
      enabled: true,
      active: true,
      apiKey: "sk-openai-secret",
      clearApiKey: false
    });
    const deepseek = await service.createProvider({
      name: "DeepSeek 备用",
      provider: "deepseek",
      apiType: "chat_completions",
      authMode: "bearer",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      enabled: false,
      active: false,
      apiKey: "sk-deepseek-secret",
      clearApiKey: false
    });

    const openaiKeyFile = join(directory, `ai-provider-${openai.id}.key`);
    const deepseekKeyFile = join(directory, `ai-provider-${deepseek.id}.key`);
    expect(await readFile(openaiKeyFile, "utf8")).toBe("sk-openai-secret");
    expect(await readFile(deepseekKeyFile, "utf8")).toBe("sk-deepseek-secret");
    expect((await stat(openaiKeyFile)).mode & 0o777).toBe(0o600);

    const settings = await service.getPublicSettings();
    expect(settings.providers).toHaveLength(3);
    expect(settings.providers.find((item) => item.id === openai.id).apiKeyMasked).toBe("sk-****cret");
    expect(JSON.stringify(settings)).not.toContain("sk-openai-secret");
    expect(JSON.stringify(settings)).not.toContain("sk-deepseek-secret");
    await expect(service.getProviderKey(openai.id)).resolves.toEqual({ apiKey: "sk-openai-secret" });
    await expect(service.getProviderKey("missing")).resolves.toBeNull();
  });

  it("从服务商接口加载模型并完成连接验证", async () => {
    const requests = [];
    const fetchImpl = async (url, options) => {
      requests.push({ url, options });
      if (options.method === "GET") {
        return {
          ok: true,
          status: 200,
          async json() {
            return { data: [{ id: "gpt-beta" }, { id: "gpt-alpha" }] };
          }
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return { model: "gpt-alpha", choices: [{ message: { content: "{\"ok\":true}" } }] };
        }
      };
    };
    const { repository, service } = await createService(fetchImpl);
    const provider = await service.createProvider({
      name: "OpenAI",
      provider: "openai",
      apiType: "chat_completions",
      authMode: "bearer",
      baseUrl: "https://api.openai.com/v1/chat/completions",
      model: "gpt-alpha",
      enabled: true,
      active: true,
      apiKey: "sk-example-secret",
      clearApiKey: false
    });

    const models = await service.loadModels({ id: provider.id });
    const tested = await service.testConnection({ id: provider.id });

    expect(models.models).toEqual(["gpt-alpha", "gpt-beta"]);
    expect(requests[0].url).toBe("https://api.openai.com/v1/models");
    expect(requests[0].options.headers.Authorization).toBe("Bearer sk-example-secret");
    expect(requests[1].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(tested).toMatchObject({ ok: true, model: "gpt-alpha" });
    expect(repository.getAiProvider(provider.id)).toMatchObject({
      connectionStatus: "ready",
      models: ["gpt-alpha", "gpt-beta"]
    });

    await service.updateProvider(provider.id, { name: "OpenAI 已改名" });
    expect(repository.getAiProvider(provider.id).connectionStatus).toBe("ready");
    await service.updateProvider(provider.id, { model: "gpt-beta" });
    expect(repository.getAiProvider(provider.id).connectionStatus).toBe("idle");
  });

  it("支持 Responses 与 Anthropic Messages 请求格式", async () => {
    const requests = [];
    const fetchImpl = async (url, options) => {
      requests.push({ url, options, body: JSON.parse(options.body) });
      if (url.endsWith("/responses")) {
        return { ok: true, status: 200, async json() { return { model: "response-model", output_text: "{\"ok\":true}" }; } };
      }
      return {
        ok: true,
        status: 200,
        async json() { return { model: "claude-model", content: [{ type: "text", text: "{\"ok\":true}" }] }; }
      };
    };
    const { service } = await createService(fetchImpl);
    const responses = await service.createProvider({
      name: "Responses",
      provider: "openai",
      apiType: "responses",
      authMode: "bearer",
      baseUrl: "https://api.openai.com/v1",
      model: "response-model",
      enabled: true,
      active: true,
      apiKey: "sk-response-secret",
      clearApiKey: false
    });
    await service.testConnection({ id: responses.id });
    const anthropic = await service.createProvider({
      name: "Anthropic",
      provider: "anthropic",
      apiType: "anthropic_messages",
      authMode: "x_api_key",
      baseUrl: "https://api.anthropic.com/v1/messages",
      model: "claude-model",
      enabled: true,
      active: true,
      apiKey: "sk-ant-secret",
      clearApiKey: false
    });
    await service.testConnection({ id: anthropic.id });

    expect(requests[0].url).toBe("https://api.openai.com/v1/responses");
    expect(requests[0].body.input).toHaveLength(2);
    expect(requests[1].url).toBe("https://api.anthropic.com/v1/messages");
    expect(requests[1].options.headers["x-api-key"]).toBe("sk-ant-secret");
    expect(requests[1].options.headers["anthropic-version"]).toBe("2023-06-01");
    expect(requests[1].body.system).toContain("仅返回 JSON");
  });
});

describe("AI 内容分析", () => {
  it("批量解析线索评分和评论建议", async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          model: "example-model",
          choices: [{
            message: {
              content: JSON.stringify({
                results: [{
                  noteId: "0123456789abcdef01234567",
                  score: 92,
                  reason: "明确求代充",
                  category: "need",
                  draft: "我这边提供本人账号充值服务，带售后保障。"
                }]
              })
            }
          }]
        };
      }
    });
    const { repository, service } = await createService(fetchImpl);
    await configureProvider(service, repository);
    const result = await service.analyzeNotes([{
      noteId: "0123456789abcdef01234567",
      title: "求 ChatGPT 代充"
    }], {
      name: "充值线索",
      query: "ChatGPT充值",
      commentTemplate: "我这边提供本人账号充值服务。"
    });

    expect(result.get("0123456789abcdef01234567")).toMatchObject({
      score: 92,
      reason: "明确求代充",
      category: "need",
      model: "example-model"
    });
  });

  it("任务关闭 AI 或选择本地规则时不请求模型", async () => {
    let requestCount = 0;
    const { service } = await createService(async () => {
      requestCount += 1;
      throw new Error("不应调用模型");
    });

    await service.analyzeNotes([{ noteId: "note-1", title: "求充值帮助" }], { name: "关闭 AI", aiMode: "off" });
    await service.analyzeNotes([{ noteId: "note-2", title: "求充值帮助" }], { name: "本地规则", aiMode: "rules" });
    expect(requestCount).toBe(0);
  });

  it("分析评论意向并生成针对用户的回复建议", async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          model: "example-model",
          choices: [{ message: { content: JSON.stringify({
            results: [{
              commentId: "comment-1",
              score: 95,
              reason: "支付失败并求解决方案",
              category: "problem",
              draft: "可以充到本人账号，也有售后保障。"
            }]
          }) } }]
        };
      }
    });
    const { repository, service } = await createService(fetchImpl);
    await configureProvider(service, repository);
    const result = await service.analyzeComments([{
      commentId: "comment-1",
      noteTitle: "ChatGPT 充值",
      content: "发卡机构拒绝了，怎么解决？",
      isReply: false
    }], {
      name: "充值线索",
      query: "ChatGPT充值",
      aiMode: "ai_fallback",
      leadThreshold: 60,
      replyTemplate: "本人账号充值，有售后保障。"
    });

    expect(result.get("comment-1")).toMatchObject({ score: 95, category: "problem", model: "example-model" });
  });

  it("关键词建议锁定原主题且不读取营销文案", async () => {
    let completionRequest = null;
    const fetchImpl = async (_url, options) => {
      completionRequest = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            model: "example-model",
            choices: [{ message: { content: JSON.stringify({
              suggestions: [
                { keyword: "北京三日游路线", reason: "与北京行程规划直接相关" },
                { keyword: "北京景点交通攻略", reason: "补充同领域的交通需求" }
              ]
            }) } }]
          };
        }
      };
    };
    const { repository, service } = await createService(fetchImpl);
    await configureProvider(service, repository);
    const suggestions = await service.suggestKeywords({
      query: "北京游玩路线",
      commentTemplate: "充值到本人账号，有售后保障。"
    }, ["北京三天两晚怎么玩"]);

    expect(suggestions.map((item) => item.keyword)).toEqual(["北京三日游路线", "北京景点交通攻略"]);
    expect(completionRequest.messages[0].content).toContain("同一主题、同一领域");
    expect(completionRequest.messages[1].content).not.toContain("充值");
  });
});
