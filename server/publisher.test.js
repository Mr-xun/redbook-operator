import { describe, expect, it } from "vitest";
import { Repository } from "./db.js";
import { BatchPublisher } from "./publisher.js";

function createBatchFixture(count, settingOverrides = {}) {
  const repository = new Repository(":memory:");
  repository.updateOperationSettings({
    ...repository.getOperationSettings(),
    minIntervalMinutes: 0,
    verifyAfterPublish: false,
    ...settingOverrides
  });
  const task = repository.createTask({ source: "keyword", query: "充值", maxNotes: 50 });
  const drafts = [];
  for (let index = 0; index < count; index += 1) {
    const noteId = String(index + 1).padStart(24, "0");
    const note = repository.upsertNote(task.id, {
      noteId,
      title: `发布测试 ${index + 1}`,
      authorName: "测试作者",
      sourceUrl: `https://www.xiaohongshu.com/explore/${noteId}`,
      canonicalUrl: `https://www.xiaohongshu.com/explore/${noteId}`
    });
    drafts.push(repository.ensureDraft(note.id, `测试文案 ${index + 1}`));
  }
  const { batch } = repository.createPublishBatch(drafts.map((draft) => draft.id));
  return { repository, drafts, batch };
}

describe("自动发布执行器", () => {
  it("同一账号严格按队列顺序串行发布", async () => {
    const { repository, drafts, batch } = createBatchFixture(3);
    const order = [];
    let active = 0;
    let maxActive = 0;
    const automation = {
      async sendDraft(id) {
        active += 1;
        maxActive = Math.max(maxActive, active);
        order.push(id);
        repository.updateDraft(id, { status: "publishing", attempted: true });
        await Promise.resolve();
        repository.updateDraft(id, { status: "published" });
        active -= 1;
      }
    };
    const publisher = new BatchPublisher({ repository, automation });

    await publisher.start(batch.id);

    expect(order).toEqual(drafts.map((draft) => draft.id));
    expect(maxActive).toBe(1);
    expect(repository.getPublishBatch(batch.id)).toMatchObject({
      status: "completed",
      succeeded: 3,
      failed: 0,
      completed: 3
    });
    repository.close();
  });

  it("遇到登录或安全类错误立即暂停并保留后续队列", async () => {
    const { repository, drafts, batch } = createBatchFixture(2);
    const automation = {
      async sendDraft(id) {
        repository.updateDraft(id, {
          status: "failed",
          error: "登录已失效",
          attempted: true,
          incrementRetry: true
        });
        throw new Error("登录已失效");
      }
    };
    const publisher = new BatchPublisher({ repository, automation });

    await publisher.start(batch.id);

    expect(repository.getPublishBatch(batch.id)).toMatchObject({
      status: "paused",
      failed: 1,
      error: "登录已失效"
    });
    expect(repository.getNextPublishBatchItem(batch.id).draft_id).toBe(drafts[1].id);
    repository.close();
  });

  it("达到连续失败阈值时暂停，即使已经处理到队列末尾", async () => {
    const { repository, batch } = createBatchFixture(2, { pauseAfterFailures: 2 });
    const automation = {
      async sendDraft(id) {
        repository.updateDraft(id, {
          status: "failed",
          error: "页面发布失败",
          attempted: true,
          incrementRetry: true
        });
        throw new Error("页面发布失败");
      }
    };
    const publisher = new BatchPublisher({ repository, automation });

    await publisher.start(batch.id);

    expect(repository.getPublishBatch(batch.id)).toMatchObject({
      status: "paused",
      failed: 2,
      completed: 2
    });
    expect(repository.getPublishBatch(batch.id).error).toContain("连续失败 2 次");
    repository.close();
  });

  it("停止任务时等待当前条结束，再跳过剩余内容", async () => {
    const { repository, batch } = createBatchFixture(2);
    let releaseCurrent;
    const currentGate = new Promise((resolve) => { releaseCurrent = resolve; });
    let startedCurrent;
    const startedGate = new Promise((resolve) => { startedCurrent = resolve; });
    const automation = {
      async sendDraft(id) {
        repository.updateDraft(id, { status: "publishing", attempted: true });
        startedCurrent();
        await currentGate;
        repository.updateDraft(id, { status: "published" });
      }
    };
    const publisher = new BatchPublisher({ repository, automation });

    const running = publisher.start(batch.id);
    await startedGate;
    publisher.cancel(batch.id);
    releaseCurrent();
    await running;

    expect(repository.getPublishBatch(batch.id)).toMatchObject({
      status: "cancelled",
      succeeded: 1,
      skipped: 1,
      completed: 2
    });
    repository.close();
  });
});
