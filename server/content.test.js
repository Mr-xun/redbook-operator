import { describe, expect, it } from "vitest";
import {
  applyOpportunitySignals,
  contentSimilarity,
  createDraftVariants,
  evaluateDraftRisk,
  renderTemplate
} from "./content.js";

describe("回复价值", () => {
  it("结合发布时间和互动量提升明确需求的排序分", () => {
    const result = applyOpportunitySignals({
      leadScore: 60,
      leadReason: "明确需求",
      leadCategory: "need"
    }, {
      publishedAt: "2026-07-17T01:00:00.000Z",
      metricsText: "120"
    }, new Date("2026-07-17T08:00:00.000Z"));

    expect(result).toMatchObject({ leadScore: 82 });
    expect(result.valueFactors).toEqual(expect.arrayContaining(["24小时内发布", "已有明显互动"]));
  });

  it("不把已解决内容因为发布时间新而抬高", () => {
    const result = applyOpportunitySignals({
      leadScore: 0,
      leadReason: "需求已经解决",
      leadCategory: "solved"
    }, { publishedAt: new Date().toISOString(), metricsText: "1万" });
    expect(result.leadScore).toBe(0);
  });
});

describe("文案版本与风险", () => {
  it("无 AI 时只生成原版本", () => {
    const suffix = "1【全文复制→开启🍠】 TEST123 :/#d🍍";
    const variants = createDraftVariants({
      targetType: "comment",
      context: { authorName: "小林", content: "哪里可以充" },
      template: "我是99元充到本人账号，有售后保障。",
      lockedSuffix: suffix
    });
    expect(variants).toEqual([`我是99元充到本人账号，有售后保障。${suffix}`]);
    expect(renderTemplate("回复 {author}：{comment}", { authorName: "小林", content: "请问价格" }))
      .toBe("回复 小林：请问价格");
  });

  it("有 AI 时按原版本、AI 优化版排序并保留固定后缀", () => {
    const suffix = "固定后缀";
    const variants = createDraftVariants({
      targetType: "note",
      context: { title: "示例帖子" },
      template: "原始文案",
      lockedSuffix: suffix,
      aiDraft: "优化后的自然表达"
    });
    expect(variants).toEqual(["原始文案固定后缀", "优化后的自然表达固定后缀"]);
  });

  it("识别群口令、身份表达和近期重复", () => {
    const content = "我是99元充到本人账号，有售后保障。1【全文复制→开启🍠】 TEST123 :/#d🍍";
    const result = evaluateDraftRisk(content, [content]);
    expect(result.riskLevel).toBe("high");
    expect(result.riskReasons).toEqual(expect.arrayContaining([
      "包含群口令或复制跳转内容",
      "身份表达容易被理解为买家体验",
      "与近期已发布文案高度重复"
    ]));
    expect(contentSimilarity(content, content)).toBe(1);
  });
});
