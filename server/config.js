import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

loadEnv({ path: resolve(process.cwd(), ".env.local") });

export const appConfig = Object.freeze({
  xhsPhone: process.env.XHS_PHONE?.trim() || ""
});
