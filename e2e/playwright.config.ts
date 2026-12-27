import { tmpDb } from "./tmpdb";
import { defineConfig } from "@playwright/test";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// у каждого проекта в общем прогоне (node build/run.mjs e2e-all) свой порт, своя база и своя папка результатов
const PORT = Number(process.env.TH_E2E_PORT || 8792);
const DB = tmpDb("taskhub-e2e-", "e2e.sqlite3");

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  use: { baseURL: `http://127.0.0.1:${PORT}`, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg", trace: "retain-on-failure" },
  projects: [
    { name: "e2e", testMatch: /scenario\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "hbar", testMatch: /hbar\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "no-scroll", testMatch: /noscroll\.spec\.ts/ },
    { name: "registries", testMatch: /registries\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "goals", testMatch: /goals\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "kb", testMatch: /kb\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "balances", testMatch: /balances\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "planned", testMatch: /planned\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "nav", testMatch: /nav\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "live", testMatch: /live\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "repeat", testMatch: /repeat\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "watch", testMatch: /watch\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "chainmove", testMatch: /chainmove\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "hours", testMatch: /hours\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "when", testMatch: /when\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", testMatch: /phone\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "phone-more", testMatch: /phone-more\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "phone-regs", testMatch: /phone-regs\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "phone-fit", testMatch: /phone-fit\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  outputDir: `test-results/${PORT}`,
  webServer: {
    // соединения живут дольше самых долгих пауз сценариев: по умолчанию 5 с, и запрос ровно на 5-й секунде обрывался
    command: `"${join(ROOT, "backend", ".venv", "Scripts", "python.exe")}" -m uvicorn taskhub.app:create_app --factory --port ${PORT} --timeout-keep-alive 75 --log-level warning`,
    cwd: join(ROOT, "backend"),
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      PYTHONIOENCODING: "utf-8", TASKHUB_DB: DB, TASKHUB_DEV: "1", TASKHUB_SCHEDULER: "0", TASKHUB_MCP_TOKEN: "e2e",
      TASKHUB_STATIC: process.env.TH_STATIC || join(ROOT, "frontend", "dist"),
      // только для сценариев: ключ шифрования ключей сервисов и «свой сервис» на 127.0.0.1 (пробный сервер балансов)
      TASKHUB_SECRET_KEY: "ZTJlLW9ubHktbm90LWEtcmVhbC1rZXktMzItYnl0ZXM", TASKHUB_BALANCE_ALLOW_LOCAL: "1",
    },
  },
});
