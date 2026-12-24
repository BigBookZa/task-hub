// Этап 1.8.0 «Балансы сервисов»: «Настройки → Ключи сервисов» → «свой сервис» на пробном сервере → ключ после
// сохранения нигде на странице не виден → баланс ниже порога → задача «Пополнить» в «Моём дне» → реестр «Балансы»
// и карточка с «Проверить сейчас» → пополнение закрывает задачу. Платёж «за 2 дня» ставит задачу за 2 дня.
// Без прокрутки на 1366×768 и 1920×1080.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { measure } from "./measure";

// снимки для просмотра глазами: TH_SHOTS=<папка>
const shot = async (page: import("@playwright/test").Page, name: string) => {
  if (process.env.TH_SHOTS) await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` });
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

test("балансы: ключ сервиса → порог → задача «Пополнить» → пополнение закрывает; платёж за 2 дня", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });

  // 1. «Настройки → Ключи сервисов»: пусто, «Добавить сервис»
  await page.goto("/settings#keys");
  const sec = page.locator("section#keys");
  await expect(sec.getByText("Сервисов пока нет")).toBeVisible();
  await sec.getByRole("button", { name: "Добавить сервис" }).click();
  const form = sec.getByLabel("Новый сервис");
  await form.getByLabel("Подключение").selectOption("custom");
  await form.getByLabel("Название").fill("Тест-сервис");
  await form.getByLabel("Адрес проверки баланса").fill(`http://127.0.0.1:${port}/bal`);
  await form.getByLabel("Поле ответа").fill("wallet.rub");
  await form.getByLabel("Единица").fill("₽");
  await form.getByLabel("Ключ API").fill(KEY);
  await form.getByLabel("Порог", { exact: true }).fill("500");
  await form.getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.locator(".toast").filter({ hasText: "«Тест-сервис»: 312 ₽" })).toBeVisible();

  // 2. Строка сервиса: баланс, порог, «ниже порога», последние 4 знака ключа; самого ключа на странице нет
  const row = sec.locator(".set").filter({ hasText: "Тест-сервис" });
  await expect(row).toContainText("312 ₽ · порог 500 ₽");
  await expect(row).toContainText("ниже порога");
  await expect(row).toContainText("ключ …wxyz");
  expect(auth.at(-1)).toBe(`Bearer ${KEY}`);
  expect(await page.content()).not.toContain("SECRETVALUE");
  await row.getByRole("button", { name: "Изменить" }).click();
  const keyInput = sec.getByLabel("Подключение «Тест-сервис»").getByLabel("Ключ API");
  await expect(keyInput).toHaveValue("");
  await expect(keyInput).toHaveAttribute("placeholder", /задан …wxyz/);
  await expect(keyInput).toHaveAttribute("type", "password");
  expect(await page.content()).not.toContain("SECRETVALUE");
  const api = await (await request.get("/api/balances")).text();
  expect(api).not.toContain("SECRETVALUE");

  // 3. Без прокрутки страницы на двух размерах (раздел с открытой формой)
  for (const [w, h] of [[1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    expect(await measure(page), `настройки ${w}×${h}`).toEqual([]);
    await shot(page, `keys-${w}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // 4. «Мой день»: задача «Пополнить» на сегодня
  await page.goto("/");
  await expect(page.getByRole("listitem").getByText("Пополнить «Тест-сервис» — баланс 312 ₽, порог 500 ₽")).toBeVisible();

  // 5. Реестр «Балансы» и карточка: «Проверить сейчас» после пополнения закрывает задачу
  const ov = await (await request.get("/api/balances")).json();
  const recId = ov.items[0].record_id as number;
  await page.goto(`/r/${ov.registry_id}?rec=${recId}`);
  await expect(page.locator("h1")).toHaveText("Балансы");
  const card = page.getByLabel("Баланс", { exact: true });
  await expect(card).toContainText("312 ₽");
  await expect(page.getByLabel("Карточка записи")).toContainText("Пополнить «Тест-сервис»");
  for (const [w, h] of [[1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    expect(await measure(page), `реестр «Балансы» ${w}×${h}`).toEqual([]);
    await shot(page, `reg-${w}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  balance = 2312;
  await card.getByRole("button", { name: "Проверить сейчас" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Баланс: 2 312 ₽" })).toBeVisible();
  await expect(card).toContainText("2 312 ₽");
  const tasks = await (await request.get("/api/tasks?q=" + encodeURIComponent("Пополнить"))).json();
  const t = (Array.isArray(tasks) ? tasks : tasks.items)[0];
  expect(t.state).toBe("done");
  const full = await (await request.get(`/api/tasks/${t.id}`)).json();
  expect(JSON.stringify(full.comments)).toContain("Пополнено: 312 → 2 312 ₽");

  // 6. Платёж «за 2 дня»: задача «Оплатить» встаёт в «Мой день» за 2 дня до даты
  const today = (await (await request.get("/api/counts")).json()).today as string;
  const due = new Date(Date.parse(today + "T00:00:00Z") + 2 * 864e5).toISOString().slice(0, 10);
  const reg = await (await request.post("/api/registries", { data: { name: "Оплаты", fields: [
    { name: "Сервис", kind: "text" }, { name: "Сумма", kind: "money" }, { name: "Следующий платёж", kind: "reminder" }] } })).json();
  const fid = (n: string) => reg.fields.find((f: { name: string }) => f.name === n).id as number;
  const rec = await (await request.post(`/api/registries/${reg.id}/records`, { data: { values: {
    [fid("Сервис")]: "VPS", [fid("Сумма")]: 1290, [fid("Следующий платёж")]: { date: due } } } })).json();
  await page.goto(`/r/${reg.id}?rec=${rec.id}`);
  const sel = page.getByLabel("Задача и напоминание");
  await expect(sel).toHaveValue("0");  // по умолчанию — в день платежа
  await sel.selectOption("2");
  await expect(page.getByText(/За 2 дня до платежа — задача «Оплатить» в «Мой день»/)).toBeVisible();
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Сохранено" })).toBeVisible();
  expect((await (await request.post("/api/dev/tick")).json()).tasks).toBe(1);
  await page.goto("/");
  await expect(page.getByRole("listitem").getByText(/Оплатить «VPS» — 1\s290\s₽ до/)).toBeVisible();

  // 7. «Настройки → Напоминания»: значение для новых платежей
  await page.goto("/settings#reminders");
  await expect(page.getByLabel("pay_remind_days")).toHaveValue("0");
  console.log("BALANCES E2E OK");
});
