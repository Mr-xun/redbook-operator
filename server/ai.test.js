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
    keyFile: join(directory, "ai-api-key"),
    fetchImpl
  });
  return { repository, service, keyFile: join(directory, "ai-api-key") };
}

afterEach(async () => {
  while (temporaryDirectories.length) {
    await rm(temporaryDirectories.pop(), { recursive: true, force: true });
  }
});

describe("AI 模型服务", () => {
  it("将 API Key 写入受限文件且公开配置只返回掩码", async () => {
    const { service, keyFile } = await createService();
    const settings = await service.saveSettings({
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      model: "example-model",
      apiKey: "sk-example-secret",
      clearApiKey: false
    });

    expect(await readFile(keyFile, "utf8")).toBe("sk-example-secret");
    expect((await stat(keyFile)).mode & 0o777).toBe(0o600);
    expect(settings.apiKeyMasked).toBe("sk-****cret");
    expect(JSON.stringify(settings)).not.toContain("sk-example-secret");
  });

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
    await service.saveSettings({
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      model: "example-model",
      apiKey: "sk-example-secret",
      clearApiKey: false
    });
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
    repository.close();
  });

  it("任务关闭 AI 或选择本地规则时不请求模型", async () => {
    let requestCount = 0;
    const { repository, service } = await createService(async () => {
      requestCount += 1;
      throw new Error("不应调用模型");
    });

    await service.analyzeNotes([{ noteId: "note-1", title: "求充值帮助" }], {
      name: "关闭 AI",
      aiMode: "off"
    });
    await service.analyzeNotes([{ noteId: "note-2", title: "求充值帮助" }], {
      name: "本地规则",
      aiMode: "rules"
    });

    expect(requestCount).toBe(0);
    repository.close();
  });

  it("分析评论意向并生成针对用户的回复建议", async () => {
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
                  commentId: "comment-1",
                  score: 95,
                  reason: "支付失败并求解决方案",
                  category: "problem",
                  draft: "可以充到本人账号，也有售后保障。"
                }]
              })
            }
          }]
        };
      }
    });
    const { repository, service } = await createService(fetchImpl);
    await service.saveSettings({
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      model: "example-model",
      apiKey: "sk-example-secret",
      clearApiKey: false
    });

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

    expect(result.get("comment-1")).toMatchObject({
      score: 95,
      category: "problem",
      model: "example-model"
    });
    repository.close();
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
            choices: [{
              message: {
                content: JSON.stringify({
                  suggestions: [
                    { keyword: "北京三日游路线", reason: "与北京行程规划直接相关" },
                    { keyword: "北京景点交通攻略", reason: "补充同领域的交通需求" }
                  ]
                })
              }
            }]
          };
        }
      };
    };
    const { repository, service } = await createService(fetchImpl);
    await service.saveSettings({
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      model: "example-model",
      apiKey: "sk-example-secret",
      clearApiKey: false
    });

    const suggestions = await service.suggestKeywords({
      query: "北京游玩路线",
      commentTemplate: "充值到本人账号，有售后保障。"
    }, ["北京三天两晚怎么玩"]);

    expect(suggestions.map((item) => item.keyword)).toEqual([
      "北京三日游路线",
      "北京景点交通攻略"
    ]);
    expect(completionRequest.messages[0].content).toContain("同一主题、同一领域");
    expect(completionRequest.messages[1].content).not.toContain("充值");
    repository.close();
  });
});
