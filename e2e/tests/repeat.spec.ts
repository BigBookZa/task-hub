// Повторяющиеся задачи и «Жду ответа» (1.9.8). Правило словами и следующий день — по одной таблице со службой
// (repeat-cases.json, test_repeat.py), повтор из названия, окошко в карточке, «Готово» с переходом на следующий раз,
// пропущенный раз без копий, возврат задачи, по которой ждали ответа, — на компьютере и на телефоне.
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { after, text, type Rule } from "../../frontend/src/repeat";
import { offKeys, readTitle } from "../../frontend/src/when";
import { firstDay } from "../../frontend/src/repeat";
import { fit } from "./fit";
import { get, li, more, sheet, tap, toast, undo } from "./touch";

const MON = "2026-12-28", TUE = "2026-12-29", THU = "2026-12-31", NEXT = "2027-01-04";
const errs: string[] = [];
test.use({ actionTimeout: 10_000 });
test.afterEach(async ({ request }) => {
  expect(errs, errs.join("\n")).toEqual([]);
  await request.post("/api/dev/today", { data: { day: null } });
});
const day = (r: APIRequestContext, d: string) => r.post("/api/dev/today", { data: { day: d } });
async function start(page: Page, r: APIRequestContext, d = MON) {
  errs.length = 0;
  page.on("pageerror", (e) => errs.push(e.message));
  await r.post("/api/dev/reset", { data: { demo: false } });
  await day(r, d);
}
async function add(r: APIRequestContext, title: string, d: string | null, extra: Record<string, unknown> = {}) {
  const res = await r.post("/api/tasks", { data: { title, ...(d ? { day: d } : {}), ...extra } });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { id: number }).id;
}
const task = (r: APIRequestContext, id: number) => get(r, `/api/tasks/${id}`);
const like = async (r: APIRequestContext, q: string) => ((await get(r, `/api/tasks?q=${encodeURIComponent(q)}`)) as { id: number; day: string; state: string; missed: number }[]).sort((a, b) => a.id - b.id);
/** Снимок для просмотра глазами: TH_SHOTS=<папка>. */
const look = async (page: Page, name: string) => { if (process.env.TH_SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` }); } };
const dark = (page: Page) => page.addInitScript(() => localStorage.setItem("th-theme", "dark"));

test("правило словами и следующий раз — как у службы", () => {
  const { cases } = JSON.parse(readFileSync(new URL("./repeat-cases.json", import.meta.url), "utf8")) as { cases: [string, Rule, string, string, string][] };
  expect(cases.length).toBeGreaterThan(20);
  expect(cases.map(([at, rule, today]) => [text(rule, at), after(rule, at, today)])).toEqual(cases.map((c) => [c[3], c[4]]));
});

test("повтор в названии: что понимается и что остаётся словами", () => {
  const show = (s: string, off: string[] = []) => {
    const p = readTitle(s, "2026-12-25", off); // пятница
    return [p.title, p.rep ? text(p.rep, p.day ?? firstDay(p.rep, "2026-12-25")) : "", p.rep ? p.day ?? firstDay(p.rep, "2026-12-25") : p.day ?? "", p.time ?? ""].join(" | ");
  };
  const KNOWN: [string, string][] = [
    ["Проверить балансы каждый понедельник в 10:00", "Проверить балансы | каждый пн | 2026-12-28 | 10:00"],
    ["Отчёт по пятницам", "Отчёт | каждую пт | 2026-12-25 | "],
    ["Проверить почты по будням", "Проверить почты | по будням | 2026-12-25 | "],
    ["Проверить почты каждый день", "Проверить почты | каждый день | 2026-12-25 | "],
    ["Разбор раз в 2 недели", "Разбор | каждые 2 недели: пт | 2026-12-25 | "],
    ["Платёж 1 числа каждого месяца", "Платёж | каждый месяц, 1-го | 2027-01-01 | "],
  ];
  expect(KNOWN.map(([s]) => show(s))).toEqual(KNOWN.map((x) => x[1]));
  // крестик у метки оставляет слова
  const off = offKeys(readTitle("Отчёт по пятницам", "2026-12-25"), "rep");
  expect(show("Отчёт по пятницам", off)).toContain("Отчёт по пятницам | ");
  for (const s of ["Проверять каждые 20 мин", "Смотреть раз в 2 часа", "Сделать через день", "Созвоны в пн, ср, пт", "Ходить 30 мин в день"]) expect(readTitle(s, "2026-12-25").rep, s).toBeFalsy();
});

test("компьютер: повтор из названия и из карточки, «Готово» ставит следующий раз", async ({ page, request: r }) => {
  await start(page, r);
  await page.goto("/");
  await expect(page.locator(".nav .it").first()).toBeVisible();
  await page.getByRole("button", { name: "+ Задача", exact: true }).first().click();
  const dlg = page.locator(".dlg");
  await dlg.locator("#nt-title").fill("Проверить балансы каждый понедельник в 10:00");
  await expect(dlg.getByLabel("Повтор")).toHaveValue("own");
  await look(page, "pc-new");
  await page.keyboard.press("Enter");
  await expect(toast(page, "каждый пн")).toBeVisible();
  const row = page.locator(".row", { hasText: "Проверить балансы" });
  await expect(row.or(page.locator(".now", { hasText: "Проверить балансы" })).first()).toBeVisible();
  const id = (await like(r, "Проверить балансы"))[0].id;
  expect((await task(r, id)).repeat).toMatchObject({ every: "week", n: 1, days: [1], base: "plan", next: NEXT });

  // карточка: пн и чт
  await page.goto(`/task/${id}`);
  await page.getByRole("button", { name: "каждый пн" }).click();
  const form = page.getByTestId("repeat-form");
  await expect(form.getByRole("button", { name: "Сохранить" })).toBeDisabled();
  await form.getByRole("button", { name: "чт", exact: true }).click();
  await expect(form.locator(".nx")).toContainText("31 декабря");
  await look(page, "pc-form");
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("button", { name: "каждую неделю: пн, чт" })).toBeVisible();

  // готово — следующий раз в четверг, в «Запланированных» он один
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(toast(page, "Готово: «Проверить балансы»")).toContainText("31 декабря");
  let all = await like(r, "Проверить балансы");
  expect(all.map((t) => [t.state, t.day])).toEqual([["done", MON], ["planned", THU]]);
  await page.goto(`/planned?d=${THU}`);
  await expect(page.locator(".tr:not(.x)", { hasText: "Проверить балансы" })).toHaveCount(1);
  await look(page, "pc-planned");
  // вернули в работу — следующий раз убран, повтор на месте
  await page.goto("/");
  await page.getByRole("button", { name: "Вернуть в работу" }).click();
  await expect.poll(async () => (await like(r, "Проверить балансы")).map((t) => [t.state, t.day])).toEqual([["planned", MON]]);
  expect((await task(r, id)).repeat).toBeTruthy();

  // «Пропустить этот раз» и «Отменить»
  await page.goto(`/task/${id}`);
  await page.getByRole("button", { name: "каждую неделю: пн, чт" }).click();
  await page.getByRole("button", { name: "Пропустить этот раз" }).click();
  await expect(toast(page, "Пропущено")).toContainText("31 декабря");
  expect((await task(r, id)).day).toBe(THU);
  await toast(page, "Пропущено").getByRole("button", { name: "Отменить" }).click();
  await expect.poll(async () => (await task(r, id)).day).toBe(MON);
  // больше не повторять
  await page.getByRole("button", { name: "каждую неделю: пн, чт" }).click();
  await page.getByRole("button", { name: "Не повторять" }).click();
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("button", { name: "не повторяется" })).toBeVisible();
  all = await like(r, "Проверить балансы");
  expect((await task(r, all[0].id)).repeat).toBeNull();
});

test("пропущенный раз: задача одна, с пометкой, в «Переносах» ежедневной нет", async ({ page, request: r }) => {
  await start(page, r);
  const id = await add(r, "Проверить почты", MON, { repeat: { every: "day" } });
  await add(r, "Разовая", MON);
  await day(r, "2026-12-31");
  await page.goto("/");
  await expect(page.locator(".main")).toContainText("пропущено 3 раза");
  expect((await like(r, "Проверить почты")).map((t) => [t.id, t.day, t.missed])).toEqual([[id, THU, 3]]);
  await look(page, "pc-missed");
  await page.goto("/carry");
  await expect(page.locator(".cr", { hasText: "Разовая" })).toBeVisible();
  await expect(page.locator(".cr", { hasText: "Проверить почты" })).toHaveCount(0);
});

test("компьютер: «Жду ответа» — вкладка, возврат в свой день, «Ответ получен»", async ({ page, request: r }) => {
  await start(page, r);
  const id = await add(r, "Уточнить тариф", MON);
  await page.goto(`/task/${id}`);
  await page.getByRole("button", { name: "Жду ответа" }).click();
  const form = page.getByTestId("wait-form");
  await form.getByLabel("От кого ждёте").fill("поддержка");
  await form.getByRole("button", { name: "Завтра" }).click();
  await look(page, "pc-wait");
  await form.getByRole("button", { name: "Жду ответа" }).click();
  await expect(toast(page, "вернётся")).toContainText("29 декабря");
  await expect(page.locator(".chip", { hasText: "Жду ответа · поддержка" })).toBeVisible();
  expect(await task(r, id)).toMatchObject({ day: TUE, state: "planned", wait: { who: "поддержка" } });

  // в плане на сегодня её нет, в «Запланированных» есть ссылка, во вкладке — от кого ждём
  await page.goto("/planned");
  await page.getByRole("link", { name: /Жду ответа/ }).click();
  const row = page.locator(".row", { hasText: "Уточнить тариф" });
  await expect(row).toContainText("поддержка · ждём с сегодня · вернётся завтра");
  await row.getByRole("button", { name: "Ждать ещё" }).click();
  await look(page, "pc-tab");
  await page.keyboard.press("Escape");

  // настал день — в плане с пометкой, а не в «Переносах»
  await day(r, TUE);
  await page.goto("/");
  await expect(page.locator(".main")).toContainText("ждали ответа: поддержка");
  await page.goto("/backlog?tab=wait");
  await page.locator(".row", { hasText: "Уточнить тариф" }).getByRole("button", { name: "Ответ получен" }).click();
  await expect(toast(page, "Ответ получен")).toBeVisible();
  await expect(page.locator(".row", { hasText: "Уточнить тариф" })).toHaveCount(0);
  expect(await task(r, id)).toMatchObject({ day: TUE, state: "planned", wait: null });
  await toast(page, "Ответ получен").getByRole("button", { name: "Отменить" }).click();
  await expect(page.locator(".row", { hasText: "Уточнить тариф" })).toHaveCount(1);
});

test("компьютер: снимки в тёмной теме и на 1366, прокрутки вбок нет", async ({ page, request: r }) => {
  await start(page, r);
  await dark(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  const id = await add(r, "Сверить остатки прокси", MON, { repeat: { every: "week", n: 2, days: [1, 4] } });
  await page.goto(`/task/${id}`);
  await page.getByRole("button", { name: /каждые 2 недели/ }).click();
  await look(page, "pc-dark");
  const box = (await page.getByTestId("repeat-form").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1366);
  expect(box.y + box.height).toBeLessThanOrEqual(768);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test.describe("телефон", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("повтор: новая задача, шторка, готово и отмена", async ({ page, request: r }) => {
    await start(page, r);
    await page.goto("/");
    await tap(page, "Новая задача");
    await page.getByLabel("Название").fill("Проверить балансы");
    await page.locator(".p-rep").tap();
    await look(page, "ph-new-rep");
    await sheet(page).locator(".p-li", { hasText: "каждый пн" }).tap();
    await expect(page.locator(".p-rep")).toHaveText("каждый пн");
    await look(page, "ph-new");
    await sheet(page).getByRole("button", { name: "Добавить", exact: true }).tap();
    await expect(toast(page, "каждый пн")).toBeVisible();
    const id = (await like(r, "Проверить балансы"))[0].id;

    await page.goto(`/task/${id}`);
    await tap(page, "каждый пн");
    await sheet(page).getByRole("button", { name: "когда сделали" }).tap();
    await expect(sheet(page).locator(".nx")).toContainText("4 января");
    await sheet(page).getByRole("button", { name: "по календарю" }).tap();
    await sheet(page).getByRole("button", { name: "чт", exact: true }).tap();
    for (const width of [360, 390, 430]) { await page.setViewportSize({ width, height: 844 }); expect(await fit(page, `повтор ${width}`)).toEqual([]); }
    await page.setViewportSize({ width: 390, height: 844 });
    await look(page, "ph-form");
    await sheet(page).getByRole("button", { name: "Сохранить" }).tap();
    await expect(page.getByRole("button", { name: "каждую неделю: пн, чт" })).toBeVisible();
    await look(page, "ph-task");
    await tap(page, "Готово");
    await expect(toast(page, "Готово: «Проверить балансы»")).toContainText("31 декабря");
    expect((await like(r, "Проверить балансы")).map((t) => [t.state, t.day])).toEqual([["done", MON], ["planned", THU]]);
    await undo(page, "Готово: «Проверить балансы»");
    await expect.poll(async () => (await like(r, "Проверить балансы")).map((t) => [t.state, t.day])).toEqual([["planned", MON]]);
  });

  test("«Жду ответа»: из карточки, вкладка, дата шторкой, возврат в план", async ({ page, request: r }) => {
    await start(page, r);
    const id = await add(r, "Уточнить тариф", MON);
    await page.goto(`/task/${id}`);
    await more(page, "Жду ответа");
    await sheet(page).getByLabel("От кого ждёте").fill("Иван");
    for (const width of [360, 390, 430]) { await page.setViewportSize({ width, height: 844 }); expect(await fit(page, `жду ${width}`)).toEqual([]); }
    await page.setViewportSize({ width: 390, height: 844 });
    await look(page, "ph-wait");
    await sheet(page).getByRole("button", { name: "Дата", exact: true }).tap();
    await look(page, "ph-wait-date");
    await sheet(page).locator('[data-day="2026-12-30"]').tap();
    await expect(sheet(page).locator(".nx")).toContainText("30 декабря");
    await expect(sheet(page).getByLabel("От кого ждёте")).toHaveValue("Иван");
    await sheet(page).getByRole("button", { name: "Жду ответа" }).tap();
    await expect(toast(page, "вернётся")).toBeVisible();
    expect(await task(r, id)).toMatchObject({ day: "2026-12-30", wait: { who: "Иван" } });
    await look(page, "ph-task-wait");

    await page.goto("/planned");
    await li(page, "Жду ответа").tap();
    await expect(page.locator(".p-id", { hasText: "Уточнить тариф" })).toContainText("Иван · ждём с сегодня");
    for (const width of [360, 390, 430]) { await page.setViewportSize({ width, height: 844 }); expect(await fit(page, `вкладка ${width}`)).toEqual([]); }
    await page.setViewportSize({ width: 390, height: 844 });
    await look(page, "ph-tab");
    await day(r, "2026-12-30");
    await page.goto("/");
    await expect(page.locator("main")).toContainText("ждали ответа: Иван");
    await look(page, "ph-day");
    await page.goto("/backlog?tab=wait");
    await tap(page, "Ответ получен");
    await expect(page.locator(".p-id")).toHaveCount(0);
    expect((await task(r, id)).wait).toBeNull();
  });
});
