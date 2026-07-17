const now = () => new Date().toISOString();

/**
 * 同一运营账号只允许一个串行发布任务，避免多个页面争用评论输入框和账号限额。
 */
export class BatchPublisher {
  constructor({ repository, automation, waitImpl = null }) {
    this.repository = repository;
    this.automation = automation;
    this.waitImpl = waitImpl || ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.running = new Map();
  }

  start(batchId) {
    if (this.running.has(batchId)) return this.running.get(batchId);
    const promise = this.run(batchId)
      .catch((error) => {
        const batch = this.repository.getPublishBatch(batchId);
        if (batch && !["cancelled", "completed"].includes(batch.status)) {
          this.repository.updatePublishBatch(batchId, {
            status: "paused",
            error: error instanceof Error ? error.message : "自动发布任务失败",
            currentDraftId: null
          });
        }
      })
      .finally(() => this.running.delete(batchId));
    this.running.set(batchId, promise);
    return promise;
  }

  async run(batchId) {
    let batch = this.repository.getPublishBatch(batchId);
    if (!batch || ["completed", "cancelled"].includes(batch.status)) return batch;
    batch = this.repository.updatePublishBatch(batchId, {
      status: "running",
      error: null,
      stopRequested: false,
      startedAt: batch.startedAt || now(),
      finishedAt: null
    });

    while (batch) {
      batch = this.repository.getPublishBatch(batchId);
      if (batch.stopRequested) {
        const skipped = this.repository.skipWaitingPublishBatchItems(batchId, "用户停止自动发布");
        return this.repository.updatePublishBatch(batchId, {
          status: "cancelled",
          skipped: batch.skipped + skipped,
          currentDraftId: null,
          finishedAt: now()
        });
      }
      if (batch.status === "paused") return batch;

      const item = this.repository.getNextPublishBatchItem(batchId);
      if (!item) {
        return this.repository.updatePublishBatch(batchId, {
          status: "completed",
          currentDraftId: null,
          error: null,
          finishedAt: now()
        });
      }

      const draft = this.repository.getDraft(item.draft_id);
      if (!draft || draft.status !== "ready") {
        this.repository.updatePublishBatchItem(item.id, {
          status: "skipped",
          error: "文案已删除或不再处于待发布状态",
          finishedAt: now()
        });
        batch = this.repository.updatePublishBatch(batchId, { skipped: batch.skipped + 1 });
        continue;
      }

      const guard = this.repository.getPublishGuard(draft.id);
      if (!guard.allowed) {
        if (guard.retryAt) {
          batch = this.repository.updatePublishBatch(batchId, {
            status: "waiting",
            error: guard.reason,
            currentDraftId: null
          });
          const continued = await this.waitUntil(batchId, new Date(guard.retryAt));
          if (!continued) continue;
          batch = this.repository.updatePublishBatch(batchId, { status: "running", error: null });
          continue;
        }
        return this.repository.updatePublishBatch(batchId, {
          status: "paused",
          error: guard.reason,
          currentDraftId: null
        });
      }

      this.repository.updatePublishBatchItem(item.id, { status: "running", startedAt: now(), error: null });
      batch = this.repository.updatePublishBatch(batchId, {
        status: "running",
        currentDraftId: draft.id,
        error: null
      });
      try {
        await this.automation.sendDraft(draft.id);
        this.repository.updatePublishBatchItem(item.id, { status: "published", finishedAt: now(), error: null });
        batch = this.repository.updatePublishBatch(batchId, {
          succeeded: batch.succeeded + 1,
          currentDraftId: null
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "发布失败";
        this.repository.updatePublishBatchItem(item.id, { status: "failed", error: message, finishedAt: now() });
        batch = this.repository.updatePublishBatch(batchId, {
          failed: batch.failed + 1,
          currentDraftId: null,
          error: message
        });
        if (/安全验证|登录|账号异常|操作频繁|连续失败/.test(message)) {
          return this.repository.updatePublishBatch(batchId, { status: "paused", error: message });
        }
        const failureGuard = this.repository.getPublishGuard(draft.id);
        if (!failureGuard.allowed && /连续失败/.test(failureGuard.reason || "")) {
          return this.repository.updatePublishBatch(batchId, { status: "paused", error: failureGuard.reason });
        }
      }
    }
    return null;
  }

  async waitUntil(batchId, target) {
    while (Date.now() < target.getTime()) {
      const batch = this.repository.getPublishBatch(batchId);
      if (!batch || batch.stopRequested || batch.status === "paused") return false;
      await this.waitImpl(Math.min(1_000, Math.max(1, target.getTime() - Date.now())));
    }
    return true;
  }

  pause(batchId) {
    const batch = this.repository.getPublishBatch(batchId);
    if (!batch || !["queued", "running", "waiting"].includes(batch.status)) return batch;
    return this.repository.updatePublishBatch(batchId, { status: "paused", error: "已暂停" });
  }

  resume(batchId) {
    const batch = this.repository.getPublishBatch(batchId);
    if (!batch || batch.status !== "paused") return batch;
    const updated = this.repository.updatePublishBatch(batchId, { status: "queued", error: null, stopRequested: false });
    this.start(batchId);
    return updated;
  }

  cancel(batchId) {
    const batch = this.repository.getPublishBatch(batchId);
    if (!batch || ["completed", "cancelled"].includes(batch.status)) return batch;
    if (this.running.has(batchId)) return this.repository.updatePublishBatch(batchId, { stopRequested: true });
    const skipped = this.repository.skipWaitingPublishBatchItems(batchId, "用户停止自动发布");
    return this.repository.updatePublishBatch(batchId, {
      status: "cancelled",
      skipped: batch.skipped + skipped,
      currentDraftId: null,
      stopRequested: true,
      finishedAt: now()
    });
  }

  stopAll() {
    for (const batchId of this.running.keys()) {
      this.repository.updatePublishBatch(batchId, { stopRequested: true });
    }
  }
}
