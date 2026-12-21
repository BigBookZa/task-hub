// Склейки «макет | приложение» для сверки этапа: node compare.mjs <base>
// Берёт снимки макетов из .impeccable/review/mockups и снимки приложения из build/compare/app,
// кладёт склейки и index.html в build/compare.
import { chromium } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MOCK = join(ROOT, ".impeccable", "review", "mockups");
const APP = join(ROOT, "build", "compare", "app");
const OUT = join(ROOT, "build", "compare");
const SCREENS = ["day", "task", "carry", "backlog", "chains", "templates", "types", "journal", "settings"];
const NAMES = { day: "Мой день", task: "Задача", carry: "Переносы", backlog: "Беклог и идеи", chains: "Цепочки",
  templates: "Шаблоны", types: "Типы задач", journal: "Журнал Гермеса", settings: "Настройки" };

const b64 = (p) => "data:image/png;base64," + readFileSync(p).toString("base64");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2900, height: 1000 } });
const made = [];
for (const s of SCREENS) {
  for (const th of ["light", "dark"]) {
    const m = join(MOCK, `${s}-${th}-data.png`);
    const a = join(APP, `${s}-${th}.png`);
    if (!existsSync(m) || !existsSync(a)) { console.log("нет пары", s, th); continue; }
    const bg = th === "dark" ? "#16181d" : "#eef0f3";
    const fg = th === "dark" ? "#e6e8ec" : "#1b1d22";
    await page.setContent(`<body style="margin:0;background:${bg};color:${fg};font:600 18px system-ui;padding:16px;display:flex;gap:16px">
      <figure style="margin:0"><figcaption style="margin-bottom:8px">Макет · ${NAMES[s]}</figcaption><img src="${b64(m)}" width="1440"></figure>
      <figure style="margin:0"><figcaption style="margin-bottom:8px">Приложение · ${NAMES[s]}</figcaption><img src="${b64(a)}" width="1440"></figure></body>`);
    const file = `${s}-${th}.png`;
    await page.screenshot({ path: join(OUT, file), fullPage: true });
    made.push({ s, th, file });
    console.log("pair", s, th);
  }
}
await browser.close();
writeFileSync(join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>Task Hub · этап 1 · макет и приложение</title>
<style>body{font:15px system-ui;margin:24px;background:#f5f6f8;color:#1b1d22}h1{font-size:20px}section{margin:0 0 32px}
h2{font-size:16px;margin:0 0 8px}a img{width:100%;max-width:1800px;border:1px solid #d6d9de;border-radius:8px;display:block}</style>
<h1>Этап 1: макет слева, приложение справа (демо-данные, 1440×900)</h1>
${made.map((x) => `<section><h2>${NAMES[x.s]} · ${x.th === "dark" ? "тёмная тема" : "светлая тема"}</h2><a href="${x.file}"><img src="${x.file}" loading="lazy"></a></section>`).join("\n")}`);
console.log("COMPARE OK", made.length);
