// Склейки «макет | приложение» для строки состояния Гермеса: node compare-hbar.mjs [base]
// Состояния подаёт build/hermes-demo.mjs (как плагин), макет — .impeccable/review/hstatus/day-<s>-<theme>.png.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { demo } from "../build/hermes-demo.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MOCK = join(ROOT, ".impeccable", "review", "hstatus");
const OUT = join(ROOT, "build", "compare", "hbar");
const base = process.argv[2] || "http://127.0.0.1:8790";
mkdirSync(OUT, { recursive: true });

// [состояние макета, сценарий, развернуть, тема]
const PLAN = [
  ["think", "think"], ["write", "write"], ["work", "work"], ["two", "two"], ["many", "many"], ["manyopen", "many", true],
  ["wait", "wait"], ["error", "error"], ["done", "done"], ["idle", "idle"], ["off", "off"],
  ["work", "work", false, "dark"], ["wait", "wait", false, "dark"], ["error", "error", false, "dark"], ["manyopen", "many", true, "dark"],
];
const b64 = (p) => "data:image/png;base64," + readFileSync(p).toString("base64");
const browser = await chromium.launch();
const made = [];
for (const [s, scen, expand, th = "light"] of PLAN) {
  await demo(scen, base);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg" });
  await ctx.addInitScript((t) => { localStorage.setItem("th-theme", t); localStorage.setItem("th-herm", "on"); }, th);
  const page = await ctx.newPage();
  await page.goto(base + "/");
  await page.locator(".main").first().waitFor();
  await page.locator(".hsb").first().waitFor();
  if (expand) await page.locator(".hs-exp").click();
  await page.waitForTimeout(700);
  const app = join(OUT, `app-${s}-${th}.png`);
  await page.screenshot({ path: app });
  const title = await page.title();
  await ctx.close();
  const mock = join(MOCK, `day-${s}-${th}.png`);
  if (!existsSync(mock)) { console.log("нет макета", s, th); continue; }
  const pg = await browser.newPage({ viewport: { width: 2930, height: 1000 } });
  const bg = th === "dark" ? "#16181d" : "#eef0f3", fg = th === "dark" ? "#e6e8ec" : "#1b1d22";
  await pg.setContent(`<body style="margin:0;background:${bg};color:${fg};font:600 18px system-ui;padding:16px;display:flex;gap:16px">
    <figure style="margin:0"><figcaption style="margin-bottom:8px">Макет · ${s}</figcaption><img src="${b64(mock)}" width="1440"></figure>
    <figure style="margin:0"><figcaption style="margin-bottom:8px">Приложение · ${s} · вкладка «${title}»</figcaption><img src="${b64(app)}" width="1440"></figure></body>`);
  const file = `${s}-${th}.png`;
  await pg.screenshot({ path: join(OUT, file), fullPage: true });
  await pg.close();
  made.push({ s, th, file, title });
  console.log("pair", s, th, "·", title);
}
await browser.close();
await demo("idle", base);
writeFileSync(join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>Строка состояния Гермеса · макет и приложение</title>
<style>body{font:15px system-ui;margin:24px;background:#f5f6f8;color:#1b1d22}h1{font-size:20px}section{margin:0 0 32px}
h2{font-size:16px;margin:0 0 8px}a img{width:100%;max-width:1800px;border:1px solid #d6d9de;border-radius:8px;display:block}</style>
<h1>Строка состояния Гермеса: макет слева, приложение справа (1440×900)</h1>
${made.map((x) => `<section><h2>${x.s} · ${x.th === "dark" ? "тёмная тема" : "светлая тема"} · вкладка «${x.title}»</h2><a href="${x.file}"><img src="${x.file}" loading="lazy"></a></section>`).join("\n")}`);
console.log("COMPARE OK", made.length);
