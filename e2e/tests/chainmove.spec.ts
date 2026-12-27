// «Цепочки» (1.9.11): сдвиг цепочки, «Сдвинуть и остальные» после переноса одного шага с одним «Отменить», веха, к которой не
// успеваем, шаблон из цепочки — на компьютере и на телефоне. Правила — в backend/tests/test_chain_moves.py.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { fit } from "./fit";
import { get, inDays, more, sheet, tap, toast } from "./touch";

const MON = "2026-12-28";
const errs: string[] = [];
test.use({ actionTimeout: 10_000 });
test.afterEach(async ({ request }) => {
  expect(errs, errs.join("\n")).toEqual([]);
  await request.post("/api/dev/today", { data: { day: null } });
});
const at = (r: APIRequestContext, day: string, time = "09:00") => r.post("/api/dev/today", { data: { day, time } });
const post = async (r: APIRequestContext, url: string, data: unknown = {}) => { const x = await r.post(url, { data }); expect(x.status(), await x.text()).toBe(200); return x.json(); };
let chain = 0, ids: number[] = [];
/** Партия П-07 с эскиза: пять шагов с 27.12, первый сделан, веха 05.01 — за день до неё цепочка кончается. */
async function start(page: Page, r: APIRequestContext) {
  errs.length = 0;
  page.on("pageerror", (e) => errs.push(e.message));
  await r.post("/api/dev/reset", { data: { demo: false } });
  await at(r, "2026-12-27");
  const type = async (name: string, checklist: unknown[] = [], hint = "") => (await post(r, "/api/types", { name, default_title: name, checklist, hint })).id as number;
  const t = await post(r, "/api/templates", { name: "Партия", steps: [
    { type_id: await type("Прокси", [{ text: "Все отвечают" }, { text: "Город совпадает" }]), title: "Проверить прокси", short: "Прокси", day_offset: 0 },
    { type_id: await type("Подготовка", [{ text: "Завести {N} почт" }, { text: "Профили" }]), title: "Подготовить {N} аккаунтов", short: "Аккаунты", day_offset: 1 },
    { title: "Зарегистрировать {N} аккаунтов", day_offset: 2 },
    { type_id: await type("Прогрев", [], "Лайки и подписки"), title: "Прогрев 5 дней", day_offset: 3, duration_days: 5 },
    { title: "Запустить постинг", day_offset: 8, part: "evening" }] });
  const c = await post(r, `/api/templates/${t.id}/run`, { start: "2026-12-27", name: "П-07", n: 20 });
  chain = c.id; ids = c.steps.map((s: { id: number }) => s.id);
  await post(r, `/api/tasks/${ids[0]}/complete`);
  const g = await post(r, "/api/goals", { name: "Аккаунты", kind: "result", deadline: "2027-03-01" });
  await post(r, `/api/goals/${g.id}/milestones`, { name: "100 аккаунтов", day: "2027-01-05", links: [{ type: "chain", id: chain }] });
  await at(r, MON);
}
const days = async (r: APIRequestContext) => ((await get(r, `/api/chains/${chain}`)) as { steps: { day: string }[] }).steps.map((s) => s.day.slice(5));
const WAS = ["12-27", "12-28", "12-29", "12-30", "01-04"];
const look = async (page: Page, name: string) => { if (process.env.TH_SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` }); } };
const dark = (page: Page) => page.addInitScript(() => localStorage.setItem("th-theme", "dark"));

test("компьютер: сдвиг из окна — что получится, веха, дата, отмена", async ({ page, request: r }) => {
  await start(page, r);
  await page.goto(`/chains/${chain}`);
  await expect(page.locator(".meta")).toContainText("веха «100 аккаунтов» · 05.01");
  await look(page, "c-pc-chain");
  await page.getByRole("button", { name: "Сдвинуть", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByRole("button", { name: "+1 день" })).toHaveAttribute("aria-pressed", "true");
  await expect(dlg.locator(".shw")).toHaveCount(0);
  await dlg.getByRole("button", { name: "+2 дня" }).click();
  await expect(dlg.getByLabel("На дату")).toHaveValue("30.12.2026");
  await expect(dlg.locator(".shp li")).toHaveText([/27\.12 готово/, /28\.12 → 30\.12/, /29\.12 → 31\.12/, /30\.12–03\.01 → 01–05\.01/, /04\.01 → 06\.01/]);
  await expect(dlg.locator(".shw")).toHaveText("Веха «100 аккаунтов» — 05.01. Последний шаг окажется на день позже.");
  await look(page, "c-pc-shift");
  await dlg.getByRole("button", { name: "Сдвинуть 4 шага" }).click();
  await expect(dlg).toHaveCount(0);
  expect(await days(r)).toEqual(["12-27", "12-30", "12-31", "01-01", "01-06"]);
  await toast(page, "Сдвинул 4 шага на 2 дня").getByRole("button", { name: "Отменить" }).click();
  await expect.poll(() => days(r)).toEqual(WAS);

  // с выбранного шага и на дату; назад в прошлое нельзя
  await page.getByRole("button", { name: "Сдвинуть", exact: true }).click();
  await dlg.getByLabel("Начиная с").selectOption({ label: "шаг 5. Запустить постинг" });
  await dlg.getByLabel("На дату").fill("08.01.2027");
  await page.keyboard.press("Enter");
  await expect(dlg.locator(".shp li").nth(4)).toContainText("04.01 → 08.01");
  await dlg.getByLabel("На дату").fill("20.12.2026");
  await page.keyboard.press("Enter");
  await expect(dlg.getByRole("alert")).toContainText("попал бы в прошлое");
  await expect(dlg.getByRole("button", { name: /^Сдвинуть/ })).toBeDisabled();
  await dlg.getByLabel("На дату").fill("08.01.2027");
  await page.keyboard.press("Enter");
  await dlg.getByRole("button", { name: "Сдвинуть 1 шаг" }).click();
  await expect.poll(() => days(r)).toEqual([...WAS.slice(0, 4), "01-08"]);
});

test("компьютер: перенесли один шаг — «Сдвинуть и остальные», одно «Отменить» возвращает всё", async ({ page, request: r }) => {
  await start(page, r);
  await page.goto("/");
  await page.locator(".row", { hasText: "Подготовить 20" }).hover();
  await page.keyboard.press("j");
  await page.keyboard.press("s");
  const t = toast(page, "Подготовить 20 аккаунтов");
  await expect(t).toContainText("на завтра");
  await look(page, "c-pc-toast");
  expect(await days(r)).toEqual(["12-27", "12-29", "12-29", "12-30", "01-04"]);
  await t.getByRole("button", { name: "Сдвинуть и остальные 3" }).click();
  await expect(toast(page, "Цепочка «П-07» сдвинута на 1 день")).toBeVisible();
  expect(await days(r)).toEqual(["12-27", "12-29", "12-30", "12-31", "01-05"]);
  await toast(page, "Цепочка «П-07»").getByRole("button", { name: "Отменить" }).click();
  await expect.poll(() => days(r)).toEqual(WAS);
  // последний шаг — остальных нет, второй кнопки тоже
  await page.goto(`/task/${ids[4]}`);
  await page.getByRole("button", { name: "Перенести", exact: true }).click();
  await page.locator(".pop.when").getByRole("button", { name: "Завтра" }).click();
  await expect(toast(page, "Перенесено")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Сдвинуть и/ })).toHaveCount(0);
});

test("компьютер: шаблон из цепочки — дни, {N}, свой тип, отмена", async ({ page, request: r }) => {
  await start(page, r);
  await post(r, `/api/tasks/${ids[1]}/items`, { text: "Сверить 20 почт" });
  for (const [k, d] of [[1, "2026-12-29"], [2, "2026-12-30"], [3, "2027-01-04"], [4, "2027-01-06"]] as [number, string][]) { await at(r, d); await post(r, `/api/tasks/${ids[k]}/complete`); }
  await page.goto(`/chains/${chain}`);
  await expect(page.getByRole("button", { name: "Сдвинуть", exact: true })).toHaveCount(0); // всё сделано
  await page.getByRole("button", { name: "Сделать шаблон" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByRole("button", { name: "Как вышло" })).toHaveAttribute("aria-pressed", "true");
  await expect(dlg).toContainText("вышло 11 дней, планировали 9 дней");
  await expect(dlg.getByLabel("Шаг 2", { exact: true })).toHaveValue("Подготовить {N} аккаунтов");
  await expect(dlg).toContainText("У шага 2 чек-лист или подсказка не такие");
  await look(page, "c-pc-tpl");
  await dlg.getByLabel(/Число 20/).uncheck();
  await expect(dlg.getByLabel("Шаг 2", { exact: true })).toHaveValue("Подготовить 20 аккаунтов");
  await dlg.getByLabel(/Число 20/).check();
  await dlg.getByLabel("Название").fill("Партия, быстрая");
  await dlg.getByLabel("Шаг 5", { exact: true }).fill("Постинг");
  await dlg.getByRole("button", { name: "Создать шаблон" }).click();
  await expect(page).toHaveURL(/\/templates\/\d+$/);
  const t = await get(r, `/api/templates/${page.url().split("/").pop()}`);
  expect(t.name).toBe("Партия, быстрая");
  expect(t.steps.map((s: { title: string }) => s.title)).toEqual(["Проверить прокси", "Подготовить {N} аккаунтов", "Зарегистрировать {N} аккаунтов", "Прогрев 5 дней", "Постинг"]);
  expect(t.steps[1].type).toBe("Подготовка — Партия, быстрая");
  await toast(page, "Шаблон «Партия, быстрая» создан").getByRole("button", { name: "Отменить" }).click();
  await expect.poll(async () => ((await get(r, "/api/templates")) as unknown[]).length).toBe(1);
});

test("компьютер: тёмная тема, просроченная цепочка", async ({ page, request: r }) => {
  await start(page, r);
  await dark(page);
  await at(r, inDays(MON, 4));
  await page.goto(`/chains/${chain}`);
  await page.getByRole("button", { name: "Сдвинуть", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByRole("button", { name: "Сдвинуть 4 шага" })).toBeEnabled(); // сразу на 4 дня: раньше первый шаг остался бы в прошлом
  await expect(dlg.getByLabel("На дату")).toHaveValue("01.01.2027");
  await dlg.getByRole("button", { name: "+1 день" }).click();
  await expect(dlg.getByRole("alert")).toContainText("сдвиньте на 4 дня или больше");
  await expect(dlg.locator(".shp li").nth(3)).toContainText("30.12–03.01 → 31.12–04.01"); // ждёт предыдущие — ещё не начат
  await look(page, "c-pc-dark");
});

test.describe("телефон", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("сдвиг из шторки, перенос шага и «Сдвинуть и остальные»", async ({ page, request: r }) => {
    await start(page, r);
    await page.goto(`/chains/${chain}`);
    await expect(page.locator(".p-chips")).toContainText("05.01");
    expect(await fit(page), "цепочка").toEqual([]);
    await tap(page, "Сдвинуть");
    await sheet(page).getByRole("button", { name: "+2 дня" }).tap();
    await expect(sheet(page).locator(".shw")).toContainText("на день позже");
    await look(page, "c-ph-shift");
    expect(await fit(page), "сдвиг").toEqual([]);
    await sheet(page).getByRole("button", { name: "Сдвинуть 4 шага" }).tap();
    await expect.poll(() => days(r)).toEqual(["12-27", "12-30", "12-31", "01-01", "01-06"]);
    await toast(page, "Сдвинул 4 шага").getByRole("button", { name: "Отменить" }).tap();
    await expect.poll(() => days(r)).toEqual(WAS);

    await page.goto("/?d=2026-12-29");
    await page.getByRole("button", { name: /^Перенести и другие действия: Зарегистрировать/ }).tap();
    await sheet(page).getByRole("button", { name: "Дата" }).tap();
    await sheet(page).locator('[data-day="2026-12-30"]').tap();
    const t = toast(page, "Зарегистрировать 20");
    await look(page, "c-ph-toast");
    expect(await fit(page), "сообщение").toEqual([]);
    await t.getByRole("button", { name: "Сдвинуть и остальные 2" }).tap();
    await expect.poll(() => days(r)).toEqual(["12-27", "12-28", "12-30", "12-31", "01-05"]);
    await toast(page, "Цепочка «П-07»").getByRole("button", { name: "Отменить" }).tap();
    await expect.poll(() => days(r)).toEqual(WAS);
  });

  test("шаблон из цепочки", async ({ page, request: r }) => {
    await start(page, r);
    await page.goto(`/chains/${chain}`);
    await more(page, "Сделать шаблон");
    await expect(sheet(page).getByRole("button", { name: /^По плану/ })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet(page).locator(".shp")).toContainText("Подготовить {N} аккаунтов");
    await look(page, "c-ph-tpl");
    expect(await fit(page), "шаблон").toEqual([]);
    await sheet(page).getByLabel("Название").fill("Партия 2");
    await sheet(page).getByRole("button", { name: "Создать шаблон" }).tap();
    await expect(page).toHaveURL(/\/templates\/\d+$/);
    await expect(toast(page, "Шаблон «Партия 2» создан")).toBeVisible();
  });
});
