// Снимки экранов реестров для сверки с макетами: node shoot-reg.mjs <base> <outdir> [theme] [w] [h]
// С данными — демо-база (Аккаунты, Прокси, Оплаты), пустые — после сброса без демо. База сбрасывается!
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base = "http://127.0.0.1:8790", out = "../build/compare/reg/app", theme = "light", w = "1440", h = "900"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg" });
await ctx.addInitScript((t) => { localStorage.setItem("th-theme", t); localStorage.setItem("th-herm", "on"); }, theme);
const page = await ctx.newPage();
const api = async (path, opts) => (await page.request.fetch(base + path, opts)).json();

async function shot(name, path, prep) {
  await page.goto(base + path);
  await page.locator(".main").first().waitFor();
  await page.waitForTimeout(500);
  if (prep) await prep();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}-${theme}-${w}.png` });
  console.log("shot", name);
}

// ---------- с данными ----------
await api("/api/dev/reset", { method: "POST", data: { demo: true } });
const regs = (await api("/api/counts")).registries;
const id = (n) => regs.find((r) => r.name === n).id;
const acc = id("Аккаунты"), prox = id("Прокси"), pay = id("Оплаты");
const accRows = (await api(`/api/registries/${acc}/records?q=acc-0707`)).rows;
const payRows = (await api(`/api/registries/${pay}/records`)).rows;
await shot("accounts-data", `/r/${acc}?rec=${accRows[0].id}`);
await shot("board-data", `/r/${acc}/board`);
await shot("fields-data", `/r/${acc}/fields`, async () => { await page.getByRole("row", { name: /Прокси/ }).first().click(); });
await shot("proxies-data", `/r/${prox}`);
await shot("payments-data", `/r/${pay}?rec=${payRows[0].id}`);
await shot("new-data", "/registries/new");

// ---------- пусто ----------
await api("/api/dev/reset", { method: "POST", data: { demo: false } });
await shot("new-empty", "/registries/new");
const a2 = await api("/api/registries/template", { method: "POST", data: { key: "accounts" } });
const p2 = await api("/api/registries/template", { method: "POST", data: { key: "payments" } });
await shot("accounts-empty", `/r/${a2.id}`);
await shot("board-empty", `/r/${a2.id}/board`);
await shot("payments-empty", `/r/${p2.id}`);
const x2 = await api("/api/registries/template", { method: "POST", data: { key: "proxies" } });
await shot("proxies-empty", `/r/${x2.id}`);
const own = await api("/api/registries", { method: "POST", data: { name: "SIM-карты", fields: [{ name: "Номер" }] } });
await shot("own-board-empty", `/r/${own.id}/board`);
await shot("fields-empty", `/r/${own.id}/fields`);
await browser.close();
