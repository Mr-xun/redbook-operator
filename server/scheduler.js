export class TaskScheduler {
  constructor({ repository, automation, intervalMs = 30_000 }) {
    this.repository = repository;
    this.automation = automation;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.checking = false;
  }

  start() {
    if (this.timer) return;
    const check = () => this.tick().catch((error) => {
      const message = error instanceof Error ? error.message : "调度器检查失败";
      this.repository.addAudit("scheduler_failed", "settings", "scheduler", message);
    });
    this.timer = setInterval(check, this.intervalMs);
    this.timer.unref?.();
    check();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick() {
    if (this.checking) return;
    this.checking = true;
    try {
      const tasks = this.repository.listDueTasks();
      for (const task of tasks) {
        try {
          let session = await this.automation.getSessionState();
          if (session.status === "idle") session = await this.automation.openSession();
          if (session.status !== "ready") throw new Error("定时任务等待账号登录");
          await this.automation.runTask(task.id, "scheduled");
        } catch (error) {
          const message = error instanceof Error ? error.message : "定时任务执行失败";
          this.repository.addAudit("scheduled_task_failed", "task", task.id, message);
        } finally {
          this.repository.advanceTaskSchedule(task.id);
        }
      }
    } finally {
      this.checking = false;
    }
  }
}
