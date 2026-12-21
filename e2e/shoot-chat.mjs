// Снимки чата с Гермесом на поддельном Hermes (backend/tests/fake_hermes.py): задача с предложением, «Мой день»,
// пустые чаты. node shoot-chat.mjs <base> <outdir> [theme] [w] [h]
// Нужны: Task Hub (dev, демо-база) с TASKHUB_HERMES_URL на поддельный Hermes, и сам поддельный Hermes.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base = "http://127.0.0.1:8790", out = "../build/compare/chat", theme = "light", w = "1440", h = "900"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const post = (path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
await post("/api/dev/reset", { demo: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg" });
await ctx.addInitScript((t) => { localStorage.setItem("th-theme", t); localStorage.setItem("th-herm", "on"); }, theme);
const page = await ctx.newPage();
const day = await (await fetch(base + "/api/day")).json();
const task = day.items.find((t) => t.title === "Подготовить 20 аккаунтов") || day.items[0];

const shot = async (name) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${name}-${theme}-${w}.png` });
  console.log("shot", name);
};

// пустой чат задачи
await page.goto(`${base}/task/${task.id}`);
await page.locator(".aside .comp textarea").waitFor();
await shot("task-empty");
// разговор: вопрос, ответ потоком, предложение на «Подтвердить»
await page.locator(".aside .comp textarea").fill("на двух старых почта не подтвердилась, что делать?");
await page.keyboard.press("Enter");
await page.locator(".aside .say").filter({ hasText: "Принял" }).last().waitFor();
await page.locator(".aside .send:not(.stop)").waitFor();
await page.locator(".aside .comp textarea").fill("разбей остаток на шаги");
await page.keyboard.press("Enter");
await page.locator(".aside .conf").first().waitFor({ timeout: 20000 });
await page.locator(".aside .send:not(.stop)").waitFor();
await shot("task-chat");
// «Мой день»: общий чат
await page.goto(base + "/");
await page.locator(".aside .comp textarea").waitFor();
await shot("day-empty");
await page.locator(".aside .comp textarea").fill("что у меня сегодня?");
await page.keyboard.press("Enter");
await page.locator(".aside .say").filter({ hasText: "Принял" }).last().waitFor();
await shot("day-chat");
// «Гермес в Telegram» и подключения в настройках
await page.goto(base + "/settings/telegram");
await page.locator(".scr-tg .phone, .scr-tg .empty").first().waitFor();
await shot("telegram");
await page.goto(base + "/settings");
await page.locator("#conn").scrollIntoViewIfNeeded();
await page.getByText("Hermes 1.0.8").waitFor();
await shot("settings-conn");
await browser.close();
