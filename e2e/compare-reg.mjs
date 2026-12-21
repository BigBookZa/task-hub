// Склейки «макет | приложение» для реестров: node compare-reg.mjs [base].
// Приложение снимает shoot-reg.mjs (dev-сервер, база сбрасывается: демо и пусто), макеты — готовые снимки
// .impeccable/review/mockups/*-<тема>-<data|empty>.png. Итог — build/compare/reg/index.html.
import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const OUT = join(ROOT, "build", "compare", "reg");
const APP = join(OUT, "app");
const MOCK = join(ROOT, ".impeccable", "review", "mockups");
const base = process.argv[2] || "http://127.0.0.1:8790";

// [макет, снимок приложения, подпись]
const PLAN = [
  ["accounts-%-data", "accounts-data", "«Аккаунты»: таблица, вкладки-фильтры, карточка записи"],
  ["board-%-data", "board-data", "«Аккаунты»: доска по «Статусу»"],
  ["fields-%-data", "fields-data", "Поля реестра и панель поля"],
  ["proxies-%-data", "proxies-data", "«Прокси»: плитки статусов и таблица"],
  ["payments-%-data", "payments-data", "«Оплаты»: сводка, список сервисов, карточка с «Оплачено»"],
  ["fields-%-empty", "new-empty", "Пусто: экран «Реестры» — заготовки, свой реестр, «Описать Гермесу»"],
  ["accounts-%-empty", "accounts-empty", "Пусто: «Аккаунты» без записей"],
  ["proxies-%-empty", "proxies-empty", "Пусто: «Прокси» без записей"],
  ["payments-%-empty", "payments-empty", "Пусто: «Оплаты» без записей"],
  ["board-%-empty", "own-board-empty", "Пусто: доска реестра без поля-списка"],
];
const THEMES = ["light", "dark"];

for (const th of THEMES) {
  const r = spawnSync(process.execPath, [join(HERE, "shoot-reg.mjs"), base, APP, th], { encoding: "utf8", cwd: HERE });
  process.stdout.write(r.stdout);
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
}

const b64 = (p) => "data:image/png;base64," + readFileSync(p).toString("base64");
const browser = await chromium.launch();
const made = [];
for (const th of THEMES) {
  for (const [mockName, appShot, caption] of PLAN) {
    const mock = join(MOCK, mockName.replace("%", th) + ".png");
    const app = join(APP, `${appShot}-${th}-1440.png`);
    if (!existsSync(mock) || !existsSync(app)) { console.log("нет снимка", existsSync(mock) ? app : mock); continue; }
    const pg = await browser.newPage({ viewport: { width: 2930, height: 1000 } });
    const bg = th === "dark" ? "#16181d" : "#eef0f3", fg = th === "dark" ? "#e6e8ec" : "#1b1d22";
    await pg.setContent(`<body style="margin:0;background:${bg};color:${fg};font:600 18px system-ui;padding:16px;display:flex;gap:16px">
      <figure style="margin:0"><figcaption style="margin-bottom:8px">Макет · ${mockName.replace("%", th)}</figcaption><img src="${b64(mock)}" width="1440"></figure>
      <figure style="margin:0"><figcaption style="margin-bottom:8px">Приложение · ${caption}</figcaption><img src="${b64(app)}" width="1440"></figure></body>`);
    const file = `pair-${appShot}-${th}.png`;
    await pg.screenshot({ path: join(OUT, file), fullPage: true });
    await pg.close();
    made.push({ file, th, caption });
    console.log("pair", appShot, th);
  }
}
await browser.close();
writeFileSync(join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>Реестры · макет и приложение</title>
<style>body{font:15px system-ui;margin:24px;background:#f5f6f8;color:#1b1d22}h1{font-size:20px}section{margin:0 0 32px}
h2{font-size:16px;margin:0 0 8px}a img{width:100%;max-width:1800px;border:1px solid #d6d9de;border-radius:8px;display:block}</style>
<h1>Свои реестры: макет слева, приложение справа (1440×900)</h1>
<p>Приложение — демо-база этапа 3 (164 аккаунта, 50 прокси, 6 оплат). В макете в меню есть «Цели» и «Справочник» — это следующие этапы.
Пустой экран «Реестры» по решению 1 объединяет заготовки, свой реестр и «Описать Гермесу», поэтому он сравнивается с макетом «Новый реестр».</p>
${made.map((x) => `<section><h2>${x.caption} · ${x.th === "dark" ? "тёмная тема" : "светлая тема"}</h2><a href="${x.file}"><img src="${x.file}" loading="lazy"></a></section>`).join("\n")}`);
console.log("COMPARE OK", made.length);
