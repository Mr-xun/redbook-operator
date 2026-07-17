import { describe, expect, it } from "vitest";
import {
  BrowserAutomation,
  classifyCommentIntent,
  classifyLeadIntent,
  normalizeXhsUrl,
  parseCommentSnapshots,
  parseSearchResultSnapshots,
  parseXhsTime,
  splitTaskKeywords,
  truncateComment
} from "./automation.js";

describe("运营浏览器链接", () => {
  it("保留小红书帖子令牌并拒绝站外链接", () => {
    const url = "https://www.xiaohongshu.com/explore/0123456789abcdef01234567?xsec_token=test";

    expect(normalizeXhsUrl(url)).toBe(url);
    expect(() => normalizeXhsUrl("https://example.com/post")).toThrow("仅支持打开小红书网页链接");
  });
});

describe("搜索结果解析", () => {
  it("拆分并去重多个任务关键词", () => {
    expect(splitTaskKeywords("ChatGPT 充值\nGPT Plus，ChatGPT 充值\n代充", 10)).toEqual([
      "ChatGPT 充值",
      "GPT Plus",
      "代充"
    ]);
  });

  it("提取标题、作者并优先保留带访问令牌的链接", () => {
    const notes = parseSearchResultSnapshots([{
      exploreHref: "/explore/69d6fc08000000001f007646",
      titleHref: "/search_result/69d6fc08000000001f007646?xsec_token=test-token&xsec_source=",
      coverHref: "",
      title: "新手露营有哪些好用建议？",
      authorText: "郑小喜04-09",
      authorName: "",
      authorHref: "/user/profile/test-user",
      coverUrl: "https://example.com/cover.jpg",
      metricsText: "5778"
    }], 10, "https://www.xiaohongshu.com/search_result?keyword=露营");

    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      noteId: "69d6fc08000000001f007646",
      title: "新手露营有哪些好用建议？",
      authorName: "郑小喜",
      metricsText: "5778"
    });
    expect(notes[0].sourceUrl).toContain("xsec_token=test-token");
    expect(notes[0].publishedAtText).toBe("04-09");
    expect(notes[0].publishedAt).toBeTruthy();
  });

  it("按笔记 ID 去重并保留信息更完整的快照", () => {
    const notes = parseSearchResultSnapshots([
      {
        exploreHref: "/explore/69d6fc08000000001f007646",
        title: "",
        authorText: "",
        coverUrl: "https://example.com/cover.jpg"
      },
      {
        exploreHref: "/explore/69d6fc08000000001f007646",
        titleHref: "/search_result/69d6fc08000000001f007646?xsec_token=better-token",
        title: "完整标题",
        authorName: "完整作者"
      }
    ], 10, "https://www.xiaohongshu.com/search_result");

    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      title: "完整标题",
      authorName: "完整作者",
      coverUrl: "https://example.com/cover.jpg"
    });
    expect(notes[0].sourceUrl).toContain("better-token");
  });
});

describe("评论解析", () => {
  it("保存一级评论、楼中楼关系和可筛选时间", () => {
    const comments = parseCommentSnapshots([
      {
        commentId: "comment-root-1",
        authorId: "user-1",
        authorName: "咨询用户",
        authorHref: "/user/profile/user-1",
        content: "怎么充值 GPT Plus？",
        publishedAtText: "2小时前",
        location: "上海",
        likeText: "8",
        replyText: "2",
        isReply: false
      },
      {
        commentId: "comment-reply-1",
        parentCommentId: "comment-root-1",
        authorName: "楼中楼用户",
        content: "我也想了解",
        publishedAtText: "30分钟前",
        likeText: "赞",
        replyText: "回复",
        isReply: true
      },
      {
        commentId: "comment-self",
        authorId: "current-user",
        authorName: "当前账号",
        content: "这是本人发布的回复",
        publishedAtText: "刚刚",
        isReply: true,
        isOwn: true
      }
    ], 20, "https://www.xiaohongshu.com/explore/test", new Date("2026-07-17T10:00:00+08:00"));

    expect(comments).toHaveLength(2);
    expect(comments[0]).toMatchObject({
      commentId: "root-1",
      authorName: "咨询用户",
      likeCount: 8,
      replyCount: 2,
      isReply: false
    });
    expect(comments[1]).toMatchObject({
      commentId: "reply-1",
      parentCommentId: "root-1",
      isReply: true
    });
    expect(new Date(comments[1].publishedAt).getTime()).toBeGreaterThan(new Date(comments[0].publishedAt).getTime());
  });

  it("将相对时间和月日转换为时间戳", () => {
    const reference = new Date("2026-07-17T10:00:00+08:00");
    expect(parseXhsTime("2小时前", reference)).toBe("2026-07-17T00:00:00.000Z");
    expect(parseXhsTime("07-08", reference)).toContain("2026-07-08");
  });
});

describe("评论草稿", () => {
  it("支持任务模板中的标题变量", () => {
    const automation = new BrowserAutomation({ profileDir: "", repository: null });
    const content = automation.createDraft(
      "ChatGPT Plus 充值失败怎么办",
      "看到你在聊“{title}”。我这边提供本人账号充值服务。"
    );

    expect(content).toBe("看到你在聊“ChatGPT Plus 充值失败怎么办”。我这边提供本人账号充值服务。");
  });

  it("按工作台 500 字限制截断且不拆分表情字符", () => {
    const content = `${"a".repeat(499)}🍍尾部`;

    expect(truncateComment(content)).toBe("a".repeat(499));
    expect(truncateComment("完整文案🍍")).toBe("完整文案🍍");
  });
});

describe("会话状态", () => {
  it("页面渲染进程无响应时快速返回可恢复错误", async () => {
    const automation = new BrowserAutomation({
      profileDir: "",
      repository: null,
      sessionCheckTimeoutMs: 10
    });
    automation.context = {};
    automation.page = {
      isClosed: () => false,
      url: () => "https://www.xiaohongshu.com/explore",
      evaluate: () => new Promise(() => {})
    };

    const state = await automation.getSessionState();

    expect(state).toMatchObject({
      status: "error",
      browserOpen: true,
      message: "检查小红书登录状态超时，请关闭并重新打开浏览器"
    });
  });
});

describe("线索意向识别", () => {
  it("识别求助、失败和明确代充需求", () => {
    expect(classifyLeadIntent("有无靠谱的chatgpt充值").leadScore).toBeGreaterThanOrEqual(60);
    expect(classifyLeadIntent("chatgpt订阅失败").leadScore).toBeGreaterThanOrEqual(60);
    expect(classifyLeadIntent("求代充 不拼自用").leadScore).toBeGreaterThanOrEqual(60);
  });

  it("不把成功分享和同行推广标记为高意向", () => {
    expect(classifyLeadIntent("chatgpt plus充值终于成功了！！").leadScore).toBeLessThan(60);
    expect(classifyLeadIntent("GPT升级到Plus！只要150！！！").leadScore).toBeLessThan(60);
    expect(classifyLeadIntent("不想找代充了，自己跑通了订阅 GPT Plus")).toMatchObject({
      leadScore: 0,
      leadCategory: "solved"
    });
  });

  it("识别评论中的咨询、支付问题和同行推广", () => {
    expect(classifyCommentIntent("您的发卡机构拒绝了此请求", "ChatGPT Plus 充值")).toMatchObject({
      leadScore: 70,
      leadCategory: "problem"
    });
    expect(classifyCommentIntent("怎么充值 GPT Plus？")).toMatchObject({
      leadScore: 100,
      leadCategory: "need"
    });
    const channelInquiry = classifyCommentIntent("哪里冲的");
    expect(channelInquiry.leadScore).toBeGreaterThanOrEqual(60);
    expect(channelInquiry.leadCategory).toBe("need");
    expect(classifyCommentIntent("有代冲会员吗")).toMatchObject({
      leadScore: 100,
      leadCategory: "need"
    });
    expect(classifyCommentIntent("充自己号的，求个带充", "ChatGPT Plus")).toMatchObject({
      leadScore: 80,
      leadCategory: "need"
    });
    expect(classifyCommentIntent("有链接不")).toMatchObject({
      leadScore: 60,
      leadCategory: "need"
    });
    expect(classifyCommentIntent("低价代充接单，私我")).toMatchObject({
      leadScore: 0,
      leadCategory: "peer_promo"
    });
  });
});
