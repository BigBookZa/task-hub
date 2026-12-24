// 1.8.2 «Балансы в Оплатах»: у записи «Оплат» «Следить за балансом» → «свой сервис» на пробном сервере → ключ после
// сохранения нигде на странице не виден (только …wxyz) → баланс ниже порога: строка красным, плитка «Ниже порога: 1»,
// вид «Балансы», задача «Пополнить» в «Моём дне» → пополнение закрывает задачу и пишет «пополнено» в «Историю оплат»
// → «Не следить» убирает баланс. Раздела «Ключи сервисов» в «Настройках» нет. Платёж «за 2 дня» ставит задачу за
// 2 дня. Оба вида, карточка и форма — без прокрутки на 1366×768 и 1920×1080.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { measure } from "./measure";

// снимки для просмотра глазами: TH_SHOTS=<папка>
const shot = async (page: Page, name: string) => {
  if (process.env.TH_SHOTS) await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` });
};
const SIZES: [number, number][] = [[1366, 768], [1920, 1080]];
const noScroll = async (page: Page, what: string) => {
  for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    expect(await measure(page), `${what} ${w}×${h}`).toEqual([]);
    await shot(page, `${what.replace(/[^\p{L}\d]+/gu, "-")}-${w}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
};

const KEY = "sk-e2e-SECRETVALUE-9876wxyz";
let srv: Server;
let port = 0;
let balance = 312;
const auth: string[] = [];

test.beforeAll(async () => {
  srv = createServer((req: IncomingMessage, res) => {
    auth.push(String(req.headers.authorization || ""));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ wallet: { rub: balance } }));
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", () => ok()));
  port = (srv.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((ok) => srv.close(() => ok())));

test("балансы в «Оплатах»: следить → порог → «Пополнить» → пополнение в истории → не следить; платёж за 2 дня", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  const today = (await (await request.get("/api/counts")).json()).today as string;
  const inDays = (n: number) => new Date(Date.parse(today + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const reg = await (await request.post("/api/registries/template", { data: { key: "payments" } })).json();
  expect(reg.opts.system).toBe("payments");
  const fid = (n: string) => reg.fields.find((f: { name: string }) => f.name === n).id as number;
  const add = async (values: Record<number, unknown>) =>
    (await (await request.post(`/api/registries/${reg.id}/records`, { data: { values } })).json()).id as number;
  await add({ [fid("Сервис")]: "VPS", [fid("Описание")]: "Task Hub и Гермес", [fid("Сумма")]: 1290,
    [fid("Следующий платёж")]: { date: inDays(20), repeat: "month", remind: 3, task: true } });
  const sid = await add({ [fid("Сервис")]: "Тест-сервис", [fid("Описание")]: "модели для Гермеса" });

  // 1. Карточка записи без баланса: «Баланс на счёте» → «Следить за балансом» → «свой сервис»
  await page.goto(`/r/${reg.id}?rec=${sid}`);
  const card = page.getByRole("complementary", { name: "Карточка записи" });
  await expect(card.getByText("Баланс на счёте")).toBeVisible();
  await card.getByRole("button", { name: "Следить за балансом" }).click();
  const form = card.getByLabel("Следить за балансом");
  await form.getByLabel("Подключение").selectOption("custom");
  await form.getByLabel("Адрес проверки баланса").fill(`http://127.0.0.1:${port}/bal`);
  await form.getByLabel("Поле ответа").fill("wallet.rub");
  await form.getByLabel("Единица").fill("₽");
  await form.getByLabel("Ключ API").fill(KEY);
  await form.getByLabel("Порог", { exact: true }).fill("500");
  await expect(form).toContainText("Гермес видит баланс и порог, ключ — нет");
  await noScroll(page, "форма следить");
  await form.getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.locator(".toast").filter({ hasText: "«Тест-сервис»: 312 ₽" })).toBeVisible();

  // 2. Блок «Баланс»: 312 ₽ красным, «ниже порога», последние 4 знака ключа; самого ключа на странице нет
  const bal = card.getByLabel("Баланс", { exact: true });
  await expect(bal.locator(".balv b.low")).toHaveText("312 ₽");
  await expect(bal).toContainText("ниже порога");
  await expect(bal).toContainText("ключ …wxyz");
  await expect(card.locator(".ah .tt span")).toHaveText("баланс 312 ₽ · ниже порога");
  expect(auth.at(-1)).toBe(`Bearer ${KEY}`);
  expect(await page.content()).not.toContain("SECRETVALUE");
  for (const u of ["/api/balances", `/api/records/${sid}`, `/api/registries/${reg.id}/records`, "/api/journal"]) {
    expect(await (await request.get(u)).text(), u).not.toContain("SECRETVALUE");
  }

  // 3. Вид «Все»: строка с балансом красным и «Проверить», плитка «Ниже порога: 1», колонки «Напомнить за» нет
  const row = page.locator(`.svc[data-id="${sid}"]`);
  await expect(row.locator(".bl.low")).toContainText("312 ₽");
  await expect(row.locator(".bl.low")).toContainText("ниже 500 ₽");
  await expect(row.getByRole("button", { name: "Проверить" })).toBeVisible();
  await expect(page.locator(".svc.hd").first()).not.toContainText("Напомнить за");
  await expect(page.locator(".svc.hd").first()).toContainText("Баланс");
  const vps = page.locator(".svc[data-id]").filter({ hasText: "VPS" });
  await expect(vps.getByRole("button", { name: "Оплачено" })).toBeVisible();
  await expect(vps.locator(".dash")).toHaveText("—");
  const low = page.getByRole("button", { name: "Ниже порога: 1" });
  await expect(low).toHaveClass(/low/);
  await expect(low).toContainText("Тест-сервис · 312 из 500 ₽");
  await expect(page.locator(".top .sub")).toHaveText("2 записи · 1 с балансом");
  await expect(card).not.toContainText("Следующий платёж");  // у сервиса только с балансом — ни суммы, ни даты
  await noScroll(page, "оплаты все карточка баланса");

  // 4. «Ключ и подключение»: поле ключа пустое, «задан …wxyz», тип password
  await bal.getByRole("button", { name: "Ключ и подключение" }).click();
  const edit = card.getByLabel("Следить за балансом");
  const keyInput = edit.getByLabel("Ключ API");
  await expect(keyInput).toHaveValue("");
  await expect(keyInput).toHaveAttribute("placeholder", /задан …wxyz/);
  await expect(keyInput).toHaveAttribute("type", "password");
  await expect(edit.getByLabel("Порог", { exact: true })).toHaveValue("500");
  expect(await page.content()).not.toContain("SECRETVALUE");
  await noScroll(page, "форма ключ и подключение");
  await edit.getByRole("button", { name: "Отмена" }).click();

  // 5. Плитка «Ниже порога» открывает вид «Балансы»
  await low.click();
  await expect(page.getByRole("tab", { name: /Балансы/ })).toHaveAttribute("aria-selected", "true");
  const brow = page.locator(`.svc.b[data-id="${sid}"]`);
  await expect(brow).toContainText("312 ₽");
  await expect(brow).toContainText("500 ₽");
  await expect(brow.locator(".chip")).toHaveText("ниже порога");
  await expect(page.locator(".svc.b[data-id]")).toHaveCount(1);  // VPS без баланса в этом виде нет
  await noScroll(page, "оплаты балансы");

  // 6. «Мой день»: задача «Пополнить» на сегодня
  await page.goto("/");
  await expect(page.getByRole("listitem").getByText("Пополнить «Тест-сервис» — баланс 312 ₽, порог 500 ₽")).toBeVisible();

  // 7. Пополнение: «Проверить сейчас» закрывает задачу, в «Истории оплат» — «пополнено»
  await page.goto(`/r/${reg.id}?rec=${sid}`);
  balance = 2312;
  await card.getByLabel("Баланс", { exact: true }).getByRole("button", { name: "Проверить сейчас" }).click();
  await expect(page.locator(".toast").filter({ hasText: "«Тест-сервис»: 2 312 ₽" })).toBeVisible();
  await expect(card.locator(".balv b")).toHaveText("2 312 ₽");
  await expect(card.locator(".phist")).toContainText("пополнено: 312 → 2 312 ₽");
  await expect(card.locator(".phist td.up")).toHaveText("+2 000 ₽");
  await expect(page.getByRole("button", { name: "Ниже порога: 0" })).not.toHaveClass(/low/);
  const tasks = await (await request.get("/api/tasks?q=" + encodeURIComponent("Пополнить"))).json();
  const t = (Array.isArray(tasks) ? tasks : tasks.items)[0];
  expect(t.state).toBe("done");
  const full = await (await request.get(`/api/tasks/${t.id}`)).json();
  expect(JSON.stringify(full.comments)).toContain("Пополнено: 312 → 2 312 ₽");

  // 8. «Не следить»: блок «Баланс» уходит, в строке — «—», ключа больше нет
  await card.getByLabel("Баланс", { exact: true }).getByRole("button", { name: "Ключ и подключение" }).click();
  await card.getByRole("button", { name: "Не следить" }).click();
  await expect(page.locator(".toast").filter({ hasText: "«Тест-сервис»: баланс больше не проверяется" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Следить за балансом" })).toBeVisible();
  await expect(card.getByLabel("Баланс", { exact: true })).toHaveCount(0);
  await expect(page.locator(`.svc[data-id="${sid}"] .bl`)).toHaveCount(0);
  expect((await (await request.get("/api/balances")).json()).items).toEqual([]);

  // 9. «Настройки»: раздела «Ключи сервисов» нет
  await page.goto("/settings");
  await expect(page.locator("section#keys")).toHaveCount(0);
  await expect(page.getByText("Ключи сервисов")).toHaveCount(0);

  // 10. Платёж «за 2 дня»: задача «Оплатить» встаёт в «Мой день» за 2 дня до даты
  const r2 = await (await request.post("/api/registries", { data: { name: "Счета", fields: [
    { name: "Сервис", kind: "text" }, { name: "Сумма", kind: "money" }, { name: "Следующий платёж", kind: "reminder" }] } })).json();
  const f2 = (n: string) => r2.fields.find((f: { name: string }) => f.name === n).id as number;
  const rec = await (await request.post(`/api/registries/${r2.id}/records`, { data: { values: {
    [f2("Сервис")]: "Домен", [f2("Сумма")]: 990, [f2("Следующий платёж")]: { date: inDays(2) } } } })).json();
  await page.goto(`/r/${r2.id}?rec=${rec.id}`);
  const sel = page.getByLabel("Задача и напоминание");
  await expect(sel).toHaveValue("0");  // по умолчанию — в день платежа
  await sel.selectOption("2");
  await expect(page.getByText(/За 2 дня до платежа — задача «Оплатить» в «Мой день»/)).toBeVisible();
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Сохранено" })).toBeVisible();
  expect((await (await request.post("/api/dev/tick")).json()).tasks).toBe(1);
  await page.goto("/");
  await expect(page.getByRole("listitem").getByText(/Оплатить «Домен» — 990\s₽ до/)).toBeVisible();

  // 11. «Настройки → Напоминания»: значение для новых платежей
  await page.goto("/settings#reminders");
  await expect(page.getByLabel("pay_remind_days")).toHaveValue("0");
  console.log("BALANCES E2E OK");
});
