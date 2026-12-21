// Чат с Гермесом в браузере: Task Hub (8794) + поддельный Hermes (8795), который ведёт себя как Hermes 1.0.8 —
// поток событий, MCP-вызовы обратно в Task Hub, «Остановить», просьба о разрешении, задания и уведомления.
// Отдельный конфиг, чтобы остальные проекты по-прежнему шли без Гермеса.
import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = `"${join(ROOT, "backend", ".venv", "Scripts", "python.exe")}"`;
const PORT = 8794;
const HERMES = 8795;
const DB = join(mkdtempSync(join(tmpdir(), "taskhub-chat-")), "chat.sqlite3");

export default defineConfig({
  testDir: "./tests",
  testMatch: /chat\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  use: { baseURL: `http://127.0.0.1:${PORT}`, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg", trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 } },
  projects: [{ name: "chat" }],
  outputDir: "test-results",
  webServer: [
    {
      command: `${PY} -m uvicorn fake_hermes:app --app-dir tests --port ${HERMES} --log-level warning`,
      cwd: join(ROOT, "backend"),
      url: `http://127.0.0.1:${HERMES}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { PYTHONIOENCODING: "utf-8", FAKE_TASKHUB_URL: `http://127.0.0.1:${PORT}`, FAKE_TASKHUB_TOKEN: "e2e" },
    },
    {
      command: `${PY} -m uvicorn taskhub.app:create_app --factory --port ${PORT} --log-level warning`,
      cwd: join(ROOT, "backend"),
      url: `http://127.0.0.1:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PYTHONIOENCODING: "utf-8", TASKHUB_DB: DB, TASKHUB_DEV: "1", TASKHUB_SCHEDULER: "0", TASKHUB_MCP_TOKEN: "e2e",
        TASKHUB_STATIC: join(ROOT, "frontend", "dist"),
        TASKHUB_HERMES_URL: `http://127.0.0.1:${HERMES}`, TASKHUB_HERMES_KEY: "fake-key",
        TASKHUB_HERMES_WEBHOOK_URL: `http://127.0.0.1:${HERMES}/webhooks/taskhub`, TASKHUB_HERMES_WEBHOOK_SECRET: "fake-hook-secret",
      },
    },
  ],
});
