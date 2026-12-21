// Снимки экранов приложения для сверки с макетами: node shoot-app.mjs <base> <outdir> [theme] [w] [h]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base = "http://127.0.0.1:8790", out = "../build/compare/app", theme = "light", w = "1440", h = "900"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg" });
await ctx.addInitScript((t) => { localStorage.setItem("th-theme", t); localStorage.setItem("th-herm", "on"); }, theme);
const page = await ctx.newPage();
const day = await (await page.request.get(base + "/api/day")).json();
const chains = await (await page.request.get(base + "/api/chains")).json();
const nowId = day.now_id;
const p7 = chains.find((c) => c.name === "П-07")?.id || chains[0]?.id;
const pages = { day: "/", task: `/task/${nowId}`, carry: "/carry", backlog: "/backlog", chains: `/chains/${p7 || ""}`, templates: "/templates", types: "/types/" + "", journal: "/journal", settings: "/settings" };
for (const [name, path] of Object.entries(pages)) {
  await page.goto(base + path);
  await page.locator(".main").first().waitFor();
  await page.locator(".hsb").first().waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${name}-${theme}.png` });
  console.log("shot", name);
}
await browser.close();
