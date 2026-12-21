// Склейки «макет | приложение» для чата Гермеса, карточек «Подтвердить», «Гермес в Telegram» и подключений:
// node compare-chat.mjs [base]. Приложение снимает shoot-chat.mjs (dev-сервер с поддельным Hermes), макеты —
// mockups/*.html напрямую из файлов. Итог — build/compare/chat/index.html.
import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const OUT = join(ROOT, "build", "compare", "chat");
const base = process.argv[2] || "http://127.0.0.1:8790";

// [имя, макет, снимок приложения, подпись, действие над макетом]
const PLAN = [
  ["task", "task.html", "task-chat", "Задача: чат, действия Гермеса, карточка «Подтвердить»"],
  ["day", "day.html", "day-chat", "«Мой день»: общий чат"],
  ["telegram", "telegram.html", "telegram", "«Гермес в Telegram»"],
  ["settings", "settings.html", "settings-conn", "Настройки: подключения", async (p) => {
    await p.getByRole("heading", { name: "Подключения" }).first().scrollIntoViewIfNeeded();
  }],
];
const THEMES = ["light", "dark"];

for (const th of THEMES) {
  const r = spawnSync(process.execPath, [join(HERE, "shoot-chat.mjs"), base, OUT, th], { encoding: "utf8", cwd: HERE });
  process.stdout.write(r.stdout);
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
}

const b64 = (p) => "data:image/png;base64," + readFileSync(p).toString("base64");
const browser = await chromium.launch();
const made = [];
for (const th of THEMES) {
  for (const [name, mockFile, appShot, caption, act] of PLAN) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(join(ROOT, "mockups", mockFile)).href + `?theme=${th}`);
    await page.waitForTimeout(400);
    if (act) await act(page);
    await page.waitForTimeout(300);
    const mock = join(OUT, `mock-${name}-${th}.png`);
    await page.screenshot({ path: mock });
    await ctx.close();
    const app = join(OUT, `${appShot}-${th}-1440.png`);
    if (!existsSync(app)) { console.log("нет снимка приложения", app); continue; }
    const pg = await browser.newPage({ viewport: { width: 2930, height: 1000 } });
    const bg = th === "dark" ? "#16181d" : "#eef0f3", fg = th === "dark" ? "#e6e8ec" : "#1b1d22";
    await pg.setContent(`<body style="margin:0;background:${bg};color:${fg};font:600 18px system-ui;padding:16px;display:flex;gap:16px">
      <figure style="margin:0"><figcaption style="margin-bottom:8px">Макет · ${mockFile}</figcaption><img src="${b64(mock)}" width="1440"></figure>
      <figure style="margin:0"><figcaption style="margin-bottom:8px">Приложение · ${caption}</figcaption><img src="${b64(app)}" width="1440"></figure></body>`);
    const file = `pair-${name}-${th}.png`;
    await pg.screenshot({ path: join(OUT, file), fullPage: true });
    await pg.close();
    made.push({ name, th, file, caption });
    console.log("pair", name, th);
  }
}
await browser.close();
writeFileSync(join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>Чат Гермеса · макет и приложение</title>
<style>body{font:15px system-ui;margin:24px;background:#f5f6f8;color:#1b1d22}h1{font-size:20px}section{margin:0 0 32px}
h2{font-size:16px;margin:0 0 8px}a img{width:100%;max-width:1800px;border:1px solid #d6d9de;border-radius:8px;display:block}</style>
<h1>Чат Гермеса, «Подтвердить», «Гермес в Telegram», подключения: макет слева, приложение справа (1440×900)</h1>
<p>Данные приложения — демо-база и поддельный Hermes (те же ответы, что в автотестах), поэтому тексты сообщений отличаются от макета.</p>
${made.map((x) => `<section><h2>${x.caption} · ${x.th === "dark" ? "тёмная тема" : "светлая тема"}</h2><a href="${x.file}"><img src="${x.file}" loading="lazy"></a></section>`).join("\n")}`);
console.log("COMPARE OK", made.length);
