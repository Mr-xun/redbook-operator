import { describe, expect, it } from "vitest";
import { Repository } from "./db.js";

describe("任务运行记录", () => {
  it("保存定时配置和每次运行结果", () => {
    const repository = new Repository(":memory:");
    const task = repository.createTask({
      source: "keyword",
      query: "ChatGPT充值",
      maxNotes: 10,
      scheduleIntervalMinutes: 60
    });
    const run = repository.createTaskRun(task.id, "scheduled");
    repository.completeTaskRun(run.id, {
      status: "completed",
      notesRead: 10,
      newNotes: 4,
      aiAnalyzed: 8,
      highIntentNotes: 3,
      draftsCreated: 2
    });

    expect(task).toMatchObject({
      scheduleEnabled: true,
      scheduleIntervalMinutes: 60
    });
    expect(task.nextRunAt).toBeTruthy();
    expect(repository.listTaskRuns()).toEqual([
      expect.objectContaining({
        taskName: "ChatGPT充值",
        triggerType: "scheduled",
        status: "completed",
        notesRead: 10,
        newNotes: 4,
        aiAnalyzed: 8,
        highIntentNotes: 3,
        draftsCreated: 2
      })
    ]);
    repository.close();
  });

  it("保存任务级 AI 配置并支持暂停、恢复、复制和归档", () => {
    const repository = new Repository(":memory:");
    const task = repository.createTask({
      name: "充值线索",
      source: "keyword",
      query: "ChatGPT充值",
      maxNotes: 30,
      scheduleIntervalMinutes: 60,
      aiMode: "ai_fallback",
      leadThreshold: 80,
      commentConcurrency: 2,
      excludeKeywords: ["教程", "已解决"],
      aiPrompt: "优先识别支付失败"
    });

    expect(task).toMatchObject({
      lifecycleStatus: "active",
      aiMode: "ai_fallback",
      leadThreshold: 80,
      commentConcurrency: 2,
      excludeKeywords: ["教程", "已解决"],
      scheduleEnabled: true
    });

    expect(repository.updateTaskLifecycle(task.id, "paused")).toMatchObject({
      lifecycleStatus: "paused",
      scheduleEnabled: false,
      scheduleIntervalMinutes: 60
    });
    expect(repository.listDueTasks("9999-01-01T00:00:00.000Z")).toHaveLength(0);
    expect(repository.updateTaskLifecycle(task.id, "active")).toMatchObject({
      lifecycleStatus: "active",
      scheduleEnabled: true
    });

    const copy = repository.duplicateTask(task.id);
    expect(copy).toMatchObject({
      name: "充值线索 副本",
      aiMode: "ai_fallback",
      commentConcurrency: 2,
      scheduleEnabled: false
    });
    expect(repository.updateTaskLifecycle(task.id, "archived")).toMatchObject({
      lifecycleStatus: "archived",
      scheduleEnabled: false
    });
    expect(repository.getStats().taskCount).toBe(1);
    repository.close();
  });

  it("保存评论线索、楼中楼时间和针对评论的回复草稿", () => {
    const repository = new Repository(":memory:");
    const task = repository.createTask({ source: "keyword", query: "ChatGPT充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "0123456789abcdef01234567",
      title: "ChatGPT 充值方法",
      authorName: "帖子作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      canonicalUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      coverUrl: "https://sns-webpic-qc.xhscdn.com/example.jpg",
      metricsText: "100",
      publishedAtText: "07-16",
      publishedAt: "2026-07-16T04:00:00.000Z"
    });
    const comment = repository.upsertComment(task.id, note.id, {
      commentId: "comment-1",
      parentCommentId: "root-comment",
      authorId: "user-1",
      authorName: "咨询用户",
      content: "怎么充值 GPT Plus？",
      publishedAtText: "2小时前",
      publishedAt: "2026-07-17T00:00:00.000Z",
      location: "上海",
      likeCount: 8,
      replyCount: 1,
      isReply: true,
      leadScore: 90,
      leadReason: "明确需求",
      leadCategory: "need",
      analysisSource: "rules"
    });
    const draft = repository.ensureDraft(note.id, "我是135元充到本人账号，有售后保障。", comment.id);

    expect(repository.listComments()).toEqual([
      expect.objectContaining({
        id: comment.id,
        noteTitle: "ChatGPT 充值方法",
        parentCommentId: "root-comment",
        publishedAtText: "2小时前",
        leadScore: 90,
        draftStatus: "ready"
      })
    ]);
    expect(draft).toMatchObject({
      targetType: "comment",
      targetCommentId: "comment-1",
      targetContent: "怎么充值 GPT Plus？",
      authorName: "咨询用户"
    });
    expect(repository.getTaskDetail(task.id).stats).toMatchObject({
      commentCount: 1,
      highIntentCommentCount: 1,
      replyDraftCount: 1
    });
    repository.close();
  });

  it("同一帖子可属于多个任务且删除来源任务不会误删共享数据", () => {
    const repository = new Repository(":memory:");
    const firstTask = repository.createTask({ source: "keyword", query: "ChatGPT充值", maxNotes: 10 });
    const secondTask = repository.createTask({ source: "links", urls: ["https://example.com/note"], maxNotes: 10 });
    const capture = {
      noteId: "0123456789abcdef01234567",
      title: "求 ChatGPT 充值",
      authorName: "测试作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      canonicalUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      coverUrl: null,
      metricsText: null
    };
    const note = repository.upsertNote(firstTask.id, capture);
    repository.ensureDraft(note.id, "测试草稿");
    repository.upsertNote(secondTask.id, capture);

    expect(repository.getTask(firstTask.id).noteCount).toBe(1);
    expect(repository.getTask(secondTask.id).noteCount).toBe(1);
    expect(repository.listNotes()).toHaveLength(1);
    expect(repository.listNotes()[0].taskIds).toHaveLength(2);

    repository.deleteTask(firstTask.id);
    expect(repository.getTask(secondTask.id).noteCount).toBe(1);
    expect(repository.getNote(note.id)).not.toBeNull();
    expect(repository.listDrafts()).toHaveLength(1);
    repository.close();
  });

  it("识别当前账号后清理本人评论和关联草稿", () => {
    const repository = new Repository(":memory:");
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "999999999999999999999999",
      title: "充值讨论",
      authorName: "帖子作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/999999999999999999999999",
      canonicalUrl: "https://www.xiaohongshu.com/explore/999999999999999999999999",
      coverUrl: null,
      metricsText: null
    });
    const ownComment = repository.upsertComment(task.id, note.id, {
      commentId: "own-comment",
      authorId: "current-user-id",
      authorName: "当前账号",
      content: "本人回复",
      leadScore: 0
    });
    const otherComment = repository.upsertComment(task.id, note.id, {
      commentId: "other-comment",
      authorId: "other-user-id",
      authorName: "其他用户",
      content: "怎么充值",
      leadScore: 80
    });
    repository.ensureDraft(note.id, "误生成草稿", ownComment.id);
    repository.ensureDraft(note.id, "正常草稿", otherComment.id);

    expect(repository.deleteOwnComments({ userId: "current-user-id", userName: "当前账号" })).toBe(1);
    expect(repository.listComments()).toEqual([expect.objectContaining({ authorId: "other-user-id" })]);
    expect(repository.listDrafts()).toEqual([expect.objectContaining({ commentDbId: otherComment.id })]);
    repository.close();
  });

  it("重复采集缺失字段时保留已有帖子元数据", () => {
    const repository = new Repository(":memory:");
    const task = repository.createTask({ source: "links", urls: ["https://example.com/note"], maxNotes: 10 });
    const capture = {
      noteId: "0123456789abcdef01234567",
      title: "完整标题",
      authorName: "真实作者",
      authorUrl: "https://www.xiaohongshu.com/user/profile/author",
      sourceUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      canonicalUrl: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567",
      coverUrl: "https://example.com/cover.jpg",
      metricsText: "28"
    };
    const note = repository.upsertNote(task.id, capture);

    repository.upsertNote(task.id, {
      ...capture,
      title: "未命名笔记",
      authorName: "未知作者",
      authorUrl: null,
      coverUrl: null,
      metricsText: null
    });

    expect(repository.getNote(note.id)).toMatchObject({
      title: "完整标题",
      authorName: "真实作者",
      authorUrl: "https://www.xiaohongshu.com/user/profile/author",
      coverUrl: "https://example.com/cover.jpg",
      metricsText: "28"
    });
    repository.close();
  });

  it("将可重试的失败草稿计入待处理数量", () => {
    const repository = new Repository(":memory:");
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "abcdef0123456789abcdef01",
      title: "求充值帮助",
      authorName: "测试作者",
      authorUrl: null,
      sourceUrl: "https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01",
      canonicalUrl: "https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01",
      coverUrl: null,
      metricsText: null
    });
    const draft = repository.ensureDraft(note.id, "测试评论");

    repository.updateDraft(draft.id, { status: "failed", error: "页面加载超时" });

    expect(repository.getStats()).toMatchObject({ pendingDraftCount: 1, publishedCount: 0 });
    repository.close();
  });

  it("保存账号、文案库、跳过记录和发布节奏", () => {
    const repository = new Repository(":memory:");
    const account = repository.createAccount({ name: "业务二号" });
    repository.activateAccount(account.id);
    const template = repository.createCopyTemplate({
      name: "价格回复",
      targetType: "both",
      category: "价格咨询",
      content: "135元充到本人账号，有售后保障。",
      lockedSuffix: "固定口令",
      defaultNote: true,
      defaultComment: true,
      enabled: true
    });
    expect(repository.getDefaultCopyTemplate("note")?.id).toBe(template.id);
    expect(repository.getDefaultCopyTemplate("comment")?.id).toBe(template.id);
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "9876543210abcdef98765432",
      title: "哪里可以充值",
      authorName: "测试作者",
      sourceUrl: "https://www.xiaohongshu.com/explore/9876543210abcdef98765432",
      canonicalUrl: "https://www.xiaohongshu.com/explore/9876543210abcdef98765432",
      matchedKeywords: ["充值"],
      valueFactors: ["24小时内发布"]
    });
    const comment = repository.upsertComment(task.id, note.id, {
      commentId: "comment-pacing",
      authorName: "咨询用户",
      content: "请问多少钱"
    });
    const draft = repository.ensureDraft(note.id, "第一条", null, {
      accountId: account.id,
      templateId: template.id,
      variants: ["第一条", "第二条"],
      riskLevel: "medium",
      riskReasons: ["发布前确认"]
    });
    const reply = repository.ensureDraft(note.id, "回复内容", comment.id, { accountId: account.id });

    expect(task.accountId).toBe(account.id);
    expect(repository.dismissOpportunity("note", note.id, "已经评论")).toMatchObject({ dismissReason: "已经评论" });
    expect(repository.restoreOpportunity("note", note.id)).toMatchObject({ dismissedAt: null });
    expect(repository.getDraft(draft.id)).toMatchObject({ variants: ["第一条", "第二条"], riskLevel: "medium" });

    repository.updateOperationSettings({
      ...repository.getOperationSettings(),
      minIntervalMinutes: 0,
      maxPerNote: 1
    });
    repository.updateDraft(draft.id, { status: "published" });
    const publishedAt = repository.getDraft(draft.id).publishedAt;
    repository.addPublicationCheck(draft.id, "visible", "已显示");
    expect(repository.getDraft(draft.id)).toMatchObject({ publishedAt, verificationStatus: "visible" });
    expect(repository.getPublishGuard(reply.id)).toMatchObject({ allowed: false, reason: "同一帖子最多发布 1 条评论或回复" });

    repository.recordKeywordStats(task.id, "充值", { found: 4, newCount: 3, valuable: 2, duplicates: 1 });
    expect(repository.listKeywordStats(task.id)).toEqual([
      expect.objectContaining({ keyword: "充值", foundCount: 4, newCount: 3, valuableCount: 2, valueRate: 50 })
    ]);
    repository.close();
  });

  it("分别维护帖子评论默认文案和用户回复默认文案", () => {
    const repository = new Repository(":memory:");
    const noteTemplate = repository.createCopyTemplate({
      name: "帖子默认",
      targetType: "note",
      category: "通用",
      content: "帖子评论内容",
      lockedSuffix: "",
      defaultNote: true,
      defaultComment: false,
      enabled: true
    });
    const commentTemplate = repository.createCopyTemplate({
      name: "回复默认",
      targetType: "comment",
      category: "通用",
      content: "用户回复内容",
      lockedSuffix: "",
      defaultNote: false,
      defaultComment: true,
      enabled: true
    });

    expect(repository.getDefaultCopyTemplate("note")?.id).toBe(noteTemplate.id);
    expect(repository.getDefaultCopyTemplate("comment")?.id).toBe(commentTemplate.id);
    expect(repository.getCopyTemplate(noteTemplate.id)).toMatchObject({ defaultNote: true, defaultComment: false });
    expect(repository.getCopyTemplate(commentTemplate.id)).toMatchObject({ defaultNote: false, defaultComment: true });
    repository.close();
  });

  it("发布过程中服务重启时保留中断状态，避免重复发送", () => {
    const repository = new Repository(":memory:");
    const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 10 });
    const note = repository.upsertNote(task.id, {
      noteId: "888888888888888888888888",
      title: "发布中断测试",
      authorName: "测试作者",
      sourceUrl: "https://www.xiaohongshu.com/explore/888888888888888888888888",
      canonicalUrl: "https://www.xiaohongshu.com/explore/888888888888888888888888"
    });
    const draft = repository.ensureDraft(note.id, "待发布内容");
    const { batch } = repository.createPublishBatch([draft.id]);
    const item = repository.getNextPublishBatchItem(batch.id);
    repository.updateDraft(draft.id, { status: "publishing", attempted: true });
    repository.updatePublishBatchItem(item.id, { status: "running", startedAt: new Date().toISOString() });
    repository.updatePublishBatch(batch.id, { status: "running", currentDraftId: draft.id });

    repository.migrate();

    expect(repository.getDraft(draft.id)).toMatchObject({
      status: "failed",
      failureStage: "interrupted"
    });
    expect(repository.getPublishBatch(batch.id)).toMatchObject({
      status: "paused",
      failed: 1,
      completed: 1,
      currentDraftId: null
    });
    repository.close();
  });
});
