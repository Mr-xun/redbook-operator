import { resolve } from "node:path";
import { Repository } from "./db.js";
import { BrowserAutomation } from "./automation.js";
import { AiService } from "./ai.js";
import { TaskScheduler } from "./scheduler.js";
import { buildApp } from "./app.js";
import { appConfig } from "./config.js";

const dataDir = resolve(process.cwd(), "data");
const repository = new Repository(resolve(dataDir, "redbook.sqlite"));
const aiService = new AiService({
  repository,
  keyFile: resolve(dataDir, "secrets", "ai-api-key")
});
const automation = new BrowserAutomation({
  profileDir: resolve(dataDir, "browser-profile"),
  repository,
  aiService,
  phone: appConfig.xhsPhone
});
const scheduler = new TaskScheduler({ repository, automation });
const app = await buildApp({ repository, automation, aiService, scheduler, logger: true });
let closing = false;

async function shutdown(signal) {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, "Closing application");
  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error(error, "Failed to close application");
    process.exit(1);
  }
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

try {
  await app.listen({ host: "127.0.0.1", port: 4318 });
  scheduler.start();
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
