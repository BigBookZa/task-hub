// Общие шаги сценариев телефона: меню внизу, шторки, сообщения с «Отменить», пробный сервис с балансом.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { APIRequestContext, Page } from "@playwright/test";

export const sheet = (page: Page) => page.locator(".p-sheet").last();
export const menu = (page: Page) => page.getByRole("navigation", { name: "Главное меню" });
export const tap = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).tap();
export const toast = (page: Page, text: string | RegExp) => page.locator(".toast").filter({ hasText: text });
export const undo = (page: Page, text: string | RegExp) => toast(page, text).last().getByRole("button", { name: "Отменить" }).tap();
/** Строка списка на экране. */
export const li = (page: Page, text: string | RegExp) => page.locator("main .p-li").filter({ hasText: text });
/** Пункт меню «три точки» в шапке. */
export async function more(page: Page, item: string) {
  await tap(page, "Ещё действия");
  await sheet(page).locator(".p-li").filter({ hasText: item }).tap();
}
/** Поле с выбором из списка: открыть и выбрать строку. */
export async function choose(page: Page, label: string, item: string | RegExp) {
  await page.getByRole("button", { name: new RegExp(`^${label}: `) }).last().tap();
  await sheet(page).locator(".p-li").filter({ hasText: item }).first().tap();
}

export const get = async (r: APIRequestContext, path: string) => (await r.get(path)).json();
export const inDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const ruDay = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Пробный сервис с балансом на этой машине: {"wallet":{"rub":312}}. */
export async function wallet(rub = 312) {
  const w = { rub, auth: [] as string[] };
  const srv = createServer((q, r) => { w.auth.push(String(q.headers.authorization || "")); r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ wallet: { rub: w.rub } })); });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", () => ok()));
  return { state: w, url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/bal`, close: () => new Promise<void>((ok) => { srv.closeAllConnections(); srv.close(() => ok()); }) };
}
