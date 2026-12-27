// Вход в браузере: Task Hub в режиме «вход обязателен» (как на сервере), без режима разработки.
// База — во временной папке, которую задаёт build/run.mjs (TH_AUTH_DB): спецификации нужна та же база, чтобы
// получить одноразовую ссылку настройки командой python -m taskhub.auth link.
import { defineConfig } from "@playwright/test";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8797;
const DB = process.env.TH_AUTH_DB;
if (!DB) throw new Error("TH_AUTH_DB не задана — запускайте через node build/run.mjs auth");

export default defineConfig({
  testDir: "./tests",
  testMatch: /auth\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  use: { baseURL: `http://127.0.0.1:${PORT}`, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg", trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 } },
  projects: [{ name: "auth" }],
  outputDir: "test-results/auth",
  webServer: {
    command: `"${join(ROOT, "backend", ".venv", "Scripts", "python.exe")}" -m uvicorn taskhub.app:create_app --factory --port ${PORT} --timeout-keep-alive 75 --log-level warning`,
    cwd: join(ROOT, "backend"),
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      PYTHONIOENCODING: "utf-8", TASKHUB_DB: DB, TASKHUB_SCHEDULER: "0", TASKHUB_MCP_TOKEN: "e2e-auth",
      TASKHUB_AUTH: "required", TASKHUB_STATIC: process.env.TH_STATIC || join(ROOT, "frontend", "dist"),
    },
  },
});
