// Снимки живых экранов целей (этап 4): node shoot-goals-live.mjs <base> <outdir> [ширины]
// Порядок: сброс с демо → снимки с данными → сброс пустой → пустые снимки. Печатает прокрутку, если есть.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base = "http://127.0.0.1:8790", out = "../build/compare/goals-live", ws = "1440,1366"] = process.argv.slice(2);
const H = { 1440: 900, 1366: 768, 1920: 1080 };
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();

async function reset(demo) {
  const ctx = await browser.newContext();
  await ctx.request.post(base + "/api/dev/reset", { data: { demo } });
  const goals = await (await ctx.request.get(base + "/api/goals")).json();
  await ctx.close();
  return goals;
}

async function shoot(pages, theme, w, tag) {
  const ctx = await browser.newContext({ viewport: { width: w, height: H[w] || 900 }, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg" });
  await ctx.addInitScript((t) => { localStorage.setItem("th-theme", t); localStorage.setItem("th-herm", "on"); }, theme);
  const page = await ctx.newPage();
  for (const [name, path] of pages) {
    await page.goto(base + path);
    await page.locator(".main").first().waitFor();
    await page.waitForTimeout(700);
    const bad = await page.evaluate(() => {
      const r = [];
      const s = document.scrollingElement;
      if (s.scrollHeight > innerHeight + 4) r.push(`страница ${s.scrollHeight}>${innerHeight}`);
      if (s.scrollWidth > innerWidth + 4) r.push(`ширина ${s.scrollWidth}>${innerWidth}`);
      for (const el of document.querySelectorAll("div,main,aside,section")) {
        const cs = getComputedStyle(el);
        if (!el.offsetParent) continue;
        if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4) r.push(`y:${el.className} ${el.scrollHeight}>${el.clientHeight}`);
        if (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 4) r.push(`x:${el.className} ${el.scrollWidth}>${el.clientWidth}`);
      }
      return r;
    });
    const file = `${out}/${name}-${tag}-${theme}-${w}.png`;
    await page.screenshot({ path: file });
    console.log("shot", file, bad.length ? "ПРОКРУТКА: " + bad.join("; ") : "");
  }
  await ctx.close();
}

const widths = ws.split(",").map(Number);
const g = await reset(true);
const [car, posts, cushion] = g.goals;
const ms = (await (await (await browser.newContext()).request.get(`${base}/api/goals/${car.id}`)).json()).milestones[0];
const full = [
  ["goals", "/goals"], ["car", `/goals/${car.id}`], ["posts", `/goals/${posts.id}`], ["cushion", `/goals/${cushion.id}`],
  ["ms-edit", `/goals/${car.id}/m/${ms.id}`], ["ms-new", `/goals/${car.id}/m/new`], ["new", "/goals/new"],
  ["edit", `/goals/${posts.id}/edit`], ["day", "/"],
];
for (const w of widths) for (const th of ["light", "dark"]) await shoot(full, th, w, "data");
await reset(false);
const empty = [["goals", "/goals"], ["new", "/goals/new"], ["day", "/"]];
for (const w of widths) await shoot(empty, "light", w, "empty");
await reset(true);
await browser.close();
