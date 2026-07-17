import { describe, expect, it, vi } from "vitest";
import { TaskScheduler } from "./scheduler.js";

describe("任务调度器", () => {
  it("到期后恢复会话、执行任务并推进下次时间", async () => {
    const task = { id: "task-1", name: "定时任务" };
    const repository = {
      listDueTasks: vi.fn(() => [task]),
      advanceTaskSchedule: vi.fn(),
      addAudit: vi.fn()
    };
    const automation = {
      getSessionState: vi.fn(async () => ({ status: "idle" })),
      openSession: vi.fn(async () => ({ status: "ready" })),
      runTask: vi.fn(async () => task)
    };
    const scheduler = new TaskScheduler({ repository, automation });

    await scheduler.tick();

    expect(automation.openSession).toHaveBeenCalledOnce();
    expect(automation.runTask).toHaveBeenCalledWith("task-1", "scheduled");
    expect(repository.advanceTaskSchedule).toHaveBeenCalledWith("task-1");
  });

  it("登录未完成时记录失败且仍推进下次时间", async () => {
    const repository = {
      listDueTasks: vi.fn(() => [{ id: "task-2", name: "待登录任务" }]),
      advanceTaskSchedule: vi.fn(),
      addAudit: vi.fn()
    };
    const automation = {
      getSessionState: vi.fn(async () => ({ status: "awaiting_login" })),
      openSession: vi.fn(),
      runTask: vi.fn()
    };
    const scheduler = new TaskScheduler({ repository, automation });

    await scheduler.tick();

    expect(automation.runTask).not.toHaveBeenCalled();
    expect(repository.addAudit).toHaveBeenCalledWith(
      "scheduled_task_failed",
      "task",
      "task-2",
      "定时任务等待账号登录"
    );
    expect(repository.advanceTaskSchedule).toHaveBeenCalledWith("task-2");
  });
});
