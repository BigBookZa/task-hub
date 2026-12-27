// Экран обновляется сам (1.9.7): что сделано на телефоне или Гермесом, на открытой странице компьютера видно без F5, и
// наоборот; вкладка со вчера переходит на сегодня; начатое не сбивается; после обновления Task Hub страница открывается
// заново. И «Готово» прямо в «Переносах» — на компьютере и на телефоне.
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { sheet, tap, toast, undo } from "./touch";

const TODAY = "2026-12-24", NEXT = "2026-12-25";
const errs: string[] = [];
test.use({ actionTimeout: 10_000 });
test.afterEach(async ({ request }) => {
  expect(errs, errs.join("\n")).toEqual([]);
  await request.post("/api/dev/today", { data: { day: null } });
});

const day = (r: APIRequestContext, d: string) => r.post("/api/dev/today", { data: { day: d } });
async function add(r: APIRequestContext, title: string, d: string | null, extra: Record<string, unknown> = {}) {
  const res = await r.post("/api/tasks", { data: { title, ...(d ? { day: d } : {}), ...extra } });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as { id: number };
}
const task = async (r: APIRequestContext, id: number) => (await r.get(`/api/tasks/${id}`)).json();
async function reset(r: APIRequestContext) {
  errs.length = 0;
  await r.post("/api/dev/reset", { data: { demo: false } });
  await day(r, TODAY);
}
/** Страница, которую никто не перезагружал: метка в окне пропала бы при загрузке заново. */
async function open(page: Page, path: string) {
  page.on("pageerror", (e) => errs.push(e.message));
  const live = page.waitForResponse("**/api/hermes/stream");
  await page.goto(path);
  await live;
  await page.evaluate(() => { (window as unknown as { mark: number }).mark = 1; });
}
const same = (page: Page) => page.evaluate(() => (window as unknown as { mark?: number }).mark === 1);
const phoneOf = async (b: Browser) => (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "ru-RU", timezoneId: "Asia/Yekaterinburg" })).newPage();

test("телефон и компьютер показывают одно и то же без обновления страницы", async ({ page, browser, request: r }) => {
  await reset(r);
  await add(r, "Позвонить провайдеру", TODAY); // на телефоне она в блоке «Сейчас», без кружка
  const a = await add(r, "Проверить почты", TODAY);
  const phone = await phoneOf(browser);
  await Promise.all([open(page, "/"), open(phone, "/")]);
  const pc = page.locator(".row", { hasText: "Проверить почты" });
  await expect(pc).toBeVisible();

  // отметили на телефоне — на компьютере готово, и счётчик в меню тоже
  await phone.getByRole("button", { name: "Отметить готовой: Проверить почты" }).tap();
  await expect(pc).toHaveClass(/\bx\b/, { timeout: 5000 });
  await expect(page.locator(".nav .it", { hasText: "Мой день" }).locator(".num")).toHaveText("1");
  // вернули на компьютере — на телефоне снова в работе
  await pc.getByRole("button", { name: "Вернуть в работу" }).click();
  await expect(phone.getByRole("button", { name: "Отметить готовой: Проверить почты" })).toBeVisible({ timeout: 5000 });
  expect((await task(r, a.id)).state).toBe("planned");

  // Гермес добавил задачу мимо чата (Telegram, расписание)
  const mcp = await r.post("/mcp", { headers: { authorization: "Bearer e2e", accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_task", arguments: { title: "Купить прокси", day: TODAY } } } });
  expect(mcp.status(), await mcp.text()).toBe(200);
  await expect(page.locator(".row", { hasText: "Купить прокси" })).toBeVisible({ timeout: 5000 });
  await expect(phone.locator(".p-row", { hasText: "Купить прокси" })).toBeVisible({ timeout: 5000 });
  expect([await same(page), await same(phone)]).toEqual([true, true]);
  await phone.context().close();
});

test("свою правку страница второй раз не перечитывает", async ({ page, request: r }) => {
  await reset(r);
  await add(r, "Проверить почты", TODAY);
  await open(page, "/");
  await expect(page.locator(".row")).toHaveCount(1);
  await page.waitForTimeout(500);
  let n = 0;
  page.on("request", (q) => { if (new URL(q.url()).pathname === "/api/day") n++; });
  await page.getByRole("button", { name: "Отметить готовой" }).click();
  await expect(toast(page, "Готово: «Проверить почты»")).toBeVisible();
  await page.waitForTimeout(2500);
  expect(n).toBe(1);
  await add(r, "Ещё одна", TODAY); // контроль: чужая правка — ещё одно чтение
  await expect(page.locator(".row")).toHaveCount(2);
  expect(n).toBe(2);
});

test("«Отменить» отменяет своё действие, а не последнее", async ({ page, browser, request: r }) => {
  await reset(r);
  await add(r, "Сейчас", TODAY);
  const a = await add(r, "С компьютера", TODAY);
  const b = await add(r, "С телефона", TODAY);
  const c = await add(r, "Вторая с компьютера", TODAY);
  const phone = await phoneOf(browser);
  await Promise.all([open(page, "/"), open(phone, "/")]);
  const state = async (x: { id: number }) => (await task(r, x.id)).state;
  await page.locator(".row", { hasText: /^С компьютера/ }).getByRole("button", { name: "Отметить готовой" }).click();
  await expect(toast(page, "Готово: «С компьютера»")).toBeVisible();
  await phone.getByRole("button", { name: "Отметить готовой: С телефона" }).tap();
  await expect(toast(phone, "Готово: «С телефона»")).toBeVisible();
  await page.locator(".row", { hasText: "Вторая с компьютера" }).getByRole("button", { name: "Отметить готовой" }).click();
  await expect(toast(page, "Готово: «Вторая с компьютера»")).toBeVisible();
  await toast(page, "Готово: «С компьютера»").getByRole("button", { name: "Отменить" }).click();
  await expect(toast(page, "Откатил")).toBeVisible();
  expect([await state(a), await state(b), await state(c)]).toEqual(["planned", "done", "done"]);
  await phone.context().close();
});

test("вкладка, открытая со вчера, сама переходит на сегодня", async ({ page, browser, request: r }) => {
  test.setTimeout(90_000);
  await reset(r);
  await add(r, "Вчерашнее", TODAY, { part: "day" });
  await add(r, "Завтрашнее", NEXT, { part: "day" });
  const phone = await phoneOf(browser);
  await Promise.all([open(page, "/"), open(phone, "/")]);
  await expect(page.locator(".row", { hasText: "Вчерашнее" })).toBeVisible();
  await expect(phone.getByTestId("day-pick")).toHaveText("четверг, 24 декабря");
  await day(r, NEXT);
  await expect(page.locator(".row", { hasText: "Завтрашнее" })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".carry")).toContainText("Вчерашнее");
  await expect(phone.getByTestId("day-pick")).toHaveText("пятница, 25 декабря", { timeout: 25_000 });
  // день сменился, а в базе ничего не поменялось: переносить нечего
  await r.post("/api/dev/reset", { data: { demo: false } });
  await day(r, "2026-12-26");
  await expect(phone.getByTestId("day-pick")).toHaveText("суббота, 26 декабря", { timeout: 25_000 });
  await day(r, "2026-12-27");
  await expect(phone.getByTestId("day-pick")).toHaveText("воскресенье, 27 декабря", { timeout: 25_000 });
  expect([await same(page), await same(phone)]).toEqual([true, true]);
  await phone.context().close();
});

test("начатое не сбивается: окно, правка шагов и запись ждут, потом экран догоняет", async ({ page, request: r }) => {
  await reset(r);
  await add(r, "Первая", TODAY);
  await open(page, "/");
  await expect(page.locator(".row")).toHaveCount(1);

  // окно новой задачи открыто — список под ним стоит, набранное цело; закрыли — догнал
  await page.keyboard.press("c");
  const field = page.locator(".dlg input,.dlg textarea").first();
  await field.fill("Недописанная зад");
  await add(r, "Со стороны", TODAY);
  await page.waitForTimeout(2500);
  await expect(field).toHaveValue("Недописанная зад");
  await expect(page.locator(".row")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".row")).toHaveCount(2, { timeout: 5000 });

  // чат перечитке не мешает и сам не теряет набранное
  const chat = page.locator(".comp textarea");
  if (await chat.isEnabled()) await chat.fill("Черновик Гермесу");
  await add(r, "Третья", TODAY);
  await expect(page.locator(".row")).toHaveCount(3, { timeout: 5000 });
  if (await chat.isEnabled()) await expect(chat).toHaveValue("Черновик Гермесу");

  // шаблон с несохранёнными шагами: шаблон переименовали на другом экране — шаги на месте
  const t = await (await r.post("/api/templates", { data: { name: "Партия", steps: [{ title: "Прокси" }] } })).json();
  await open(page, `/templates/${t.id}`);
  await page.getByRole("button", { name: "+ Шаг" }).click();
  await expect(page.getByRole("button", { name: "Сохранить шаги" })).toBeVisible();
  await r.put(`/api/templates/${t.id}`, { data: { name: "Партия 2" } });
  await page.waitForTimeout(2500);
  await expect(page.getByRole("button", { name: "Сохранить шаги" })).toBeVisible();
  await expect(page.locator(".sp2")).toHaveCount(2);
  await page.getByRole("button", { name: "Отменить", exact: true }).first().click();
  await expect(page.getByLabel("Название шаблона")).toHaveValue("Партия 2", { timeout: 5000 });

  // запись реестра в правке
  const reg = await (await r.post("/api/registries", { data: { name: "Аккаунты", fields: [{ name: "Логин", kind: "text" }] } })).json();
  const f = reg.fields[0].id;
  const rec = await (await r.post(`/api/registries/${reg.id}/records`, { data: { values: { [f]: "acc-1" } } })).json();
  await open(page, `/r/${reg.id}?rec=${rec.id}`);
  await page.getByRole("complementary").getByRole("button", { name: "Изменить" }).click();
  const login = page.getByRole("complementary").getByLabel("Логин");
  await login.fill("acc-1-новый");
  await login.blur();
  await r.patch(`/api/records/${rec.id}`, { data: { values: { [f]: "acc-чужой" } } });
  await page.waitForTimeout(2500);
  await expect(login).toHaveValue("acc-1-новый");
});

test("Task Hub обновили: страница открывается заново сама, но не посреди набранного", async ({ page, request: r }) => {
  await reset(r);
  await add(r, "Первая", TODAY);
  // поток недоступен — страница спрашивает состояние раз в 5 с; в нём и придёт новая версия
  let version = "1.0";
  await page.route("**/api/hermes/stream", (x) => x.abort());
  await page.route("**/api/hermes/status", async (x) => {
    const res = await x.fetch();
    await x.fulfill({ response: res, json: { ...(await res.json()), version } });
  });
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto("/");
  await expect(page.locator(".row")).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.evaluate(() => { (window as unknown as { mark: number }).mark = 1; });
  await page.keyboard.press("c");
  await page.locator(".dlg input,.dlg textarea").first().fill("Недописанная");
  version = "1.1";
  await page.waitForTimeout(7000);
  expect(await same(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(() => same(page).catch(() => false), { timeout: 10_000 }).toBe(false);
  await expect(page.locator(".row")).toHaveCount(1);
  await page.waitForTimeout(6000); // и дальше не перезагружается по кругу
  await page.evaluate(() => { (window as unknown as { mark: number }).mark = 1; });
  await page.waitForTimeout(6000);
  expect(await same(page)).toBe(true);
});

test("«Готово» прямо в «Переносах»: компьютер и телефон, с «Отменить»", async ({ page, browser, request: r }) => {
  await reset(r);
  const a = await add(r, "Сверить расходы", TODAY);
  const b = await add(r, "Обновить антидетект", TODAY);
  const c = await add(r, "Прогреть аккаунты", TODAY);
  expect((await r.post("/api/links", { data: { blocker_id: b.id, blocked_id: c.id } })).status()).toBe(200);
  await day(r, NEXT);
  const phone = await phoneOf(browser);
  await Promise.all([open(page, "/carry"), open(phone, "/carry")]);
  const card = (t: string) => page.locator(".cr", { hasText: t });
  await expect(page.locator(".cr")).toHaveCount(3);
  await expect(phone.locator(".p-cr")).toHaveCount(3);

  // кнопка на компьютере: карточка ушла с обоих экранов, задача закрыта сегодняшним днём
  await card("Сверить расходы").getByRole("button", { name: "Готово", exact: true }).click();
  await expect(toast(page, "Готово: «Сверить расходы»")).toBeVisible();
  await expect(page.locator(".cr")).toHaveCount(2);
  await expect(phone.locator(".p-cr")).toHaveCount(2, { timeout: 5000 });
  expect((await task(r, a.id)).state).toBe("done");
  await toast(page, "Готово: «Сверить расходы»").getByRole("button", { name: "Отменить" }).click();
  await expect(page.locator(".cr")).toHaveCount(3);
  expect((await task(r, a.id)).state).toBe("carry");

  // ждёт другую задачу — закрыть нельзя, сказано какую
  await card("Прогреть аккаунты").getByRole("button", { name: "Готово", exact: true }).click();
  await expect(toast(page, "Сначала нужно закрыть")).toContainText("Обновить антидетект");
  await expect(page.locator(".cr")).toHaveCount(3);
  // кружок — то же самое, что кнопка
  await card("Обновить антидетект").getByRole("button", { name: "Отметить готовой" }).click();
  await expect(toast(page, "больше не ждёт: «Прогреть аккаунты»")).toBeVisible();

  // телефон: кружок и «Готово» за точками
  await expect(phone.locator(".p-cr")).toHaveCount(2, { timeout: 5000 });
  await phone.getByRole("button", { name: "Отметить готовой: Прогреть аккаунты" }).tap();
  await expect(phone.locator(".p-cr")).toHaveCount(1);
  await undo(phone, "Готово: «Прогреть аккаунты»");
  await expect(phone.locator(".p-cr")).toHaveCount(2);
  await tap(phone, "Ещё действия: Сверить расходы");
  await sheet(phone).getByRole("button", { name: "Готово" }).tap();
  await expect(phone.locator(".p-cr")).toHaveCount(1);
  expect((await task(r, a.id)).state).toBe("done");
  await expect(page.locator(".cr")).toHaveCount(1, { timeout: 5000 });
  await phone.context().close();
});

test("запоздавший ответ о состоянии Гермеса не затирает новое из потока", async ({ page, request: r }) => {
  await reset(r);
  await r.post("/api/dev/hermes/reset");
  let late = false;
  await page.route("**/api/hermes/status", async (route) => { // ответ снят до начала дела, а дошёл после
    const old = await route.fetch();
    await new Promise((ok) => setTimeout(ok, 1500));
    await route.fulfill({ response: old });
    late = true;
  });
  await open(page, "/");
  await r.post("/api/hermes/events", { headers: { authorization: "Bearer e2e" }, data: { events: [{ type: "hello" }, { type: "start", job: "tg1", source: "telegram", title: "прокси готовы" }] } });
  const bar = page.locator(".hsb");
  await expect(bar).toContainText("прокси готовы");
  await expect.poll(() => late).toBe(true);
  await page.waitForTimeout(300);
  await expect(bar).toContainText("прокси готовы", { timeout: 1000 });
  await r.post("/api/dev/hermes/reset");
});
