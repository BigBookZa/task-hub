// Клавиатура iPhone и палец (1.9.1): модель Safari — iphone.ts, поддельный Hermes — playwright.chat.config.ts. Поле ввода
// стоит на клавиатуре, шапка на месте, лента под пальцем не дёргается — и в чате, и в «Новой задаче». С 1.9.2 — шторки и
// форма «Оплат» и «Целей», с 1.9.3 — правка статьи, с 1.9.4 — поиск в журнале и смена пароля, с 1.9.5 — цепочки, шаблоны и
// реестры: поле, где печатают, на виду, кнопка нажимается с открытой клавиатурой.
import { devices, expect, test, type Page } from "@playwright/test";
import { iphone, KB, overKeys } from "./iphone";

const FAKE = process.env.TH_FAKE_HERMES!;
test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, userAgent: devices["iPhone 14"].userAgent, actionTimeout: 10_000 });
let errs: string[] = [];
test.beforeEach(async ({ page, request }) => {
  errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await request.post("/api/dev/reset", { data: {} });
  await request.post("/api/dev/hermes/reset");
  await request.post(`${FAKE}/_test/state`);
  await request.post("/api/hermes/events", { data: { events: [{ type: "hello" }] }, headers: { authorization: "Bearer e2e" } });
  await iphone(page);
});
test.afterEach(() => expect(errs, errs.join("\n")).toEqual([]));

const talk = (page: Page) => page.getByTestId("chat-stream");
const field = (page: Page) => page.getByLabel("Сообщение Гермесу");
const menu = (page: Page) => page.getByRole("navigation", { name: "Главное меню" });
const idle = (page: Page) => expect(page.getByRole("button", { name: "Отправить" })).toBeVisible({ timeout: 20_000 });
const keys = (page: Page, open = true) => expect.poll(() => page.evaluate(() => window.iphone.kb())).toBe(open ? KB : 0);
const hide = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).blur());
/** Место на экране: сдвиг видимой части вычтен. */
const at = (page: Page, sel: string, side: "top" | "bottom" = "top") => page.evaluate(([s, d]) => {
  const all = document.querySelectorAll(s);
  return Math.round(all[all.length - 1].getBoundingClientRect()[d as "top" | "bottom"] - window.visualViewport!.offsetTop);
}, [sel, side] as const);
const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);

/** Снимок для просмотра глазами: TH_SHOTS=<папка>. Серое поле — место клавиатуры. */
async function look(page: Page, name: string) {
  if (!process.env.TH_SHOTS) return;
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const d = document.createElement("div"), v = window.visualViewport!;
    d.id = "look";
    d.style.cssText = `position:fixed;z-index:99;left:0;right:0;top:${v.offsetTop + v.height}px;bottom:0;background:#8a8f98`;
    document.body.append(d);
  });
  await page.screenshot({ path: `${process.env.TH_SHOTS}/${test.info().project.name}-${name}.png` });
  await page.evaluate(() => document.getElementById("look")!.remove());
}

/** Разговор длиннее экрана. */
async function longTalk(page: Page, path = "/hermes") {
  await page.goto(path);
  await idle(page);
  await field(page).fill(Array.from({ length: 40 }, (_, i) => `строка ${i + 1}`).join("\n"));
  await page.getByRole("button", { name: "Отправить" }).tap();
  await expect(talk(page).locator(".say").last()).toContainText("Принял: строка 1", { timeout: 20_000 });
  await idle(page);
  await hide(page);
  await keys(page, false);
}

for (const [name, path] of [["общий чат", "/hermes"], ["чат раздела", "/hermes/kb"]]) {
  test(`${name}: поле ввода встаёт на клавиатуру, шапка и конец разговора видны`, async ({ page }) => {
    await longTalk(page, path);
    const pic = path.split("/").pop()!;
    await look(page, `${pic}-0`);
    await field(page).tap();
    await keys(page);
    await expect.poll(() => overKeys(page, ".p-comp"), { message: "низ поля — верх клавиатуры" }).toBe(0);
    expect(await at(page, ".p-bar"), "шапка у верхнего края").toBe(0);
    expect(await at(page, ".p-talk .say", "bottom"), "последний ответ над полем").toBeLessThanOrEqual(await at(page, ".p-comp"));
    await expect(menu(page)).toHaveCount(0);
    await look(page, `${pic}-1-keys`);

    // первая буква прячет подсказки, длинное сообщение растит поле вверх — конец разговора остаётся виден
    await field(page).pressSequentially("п");
    await expect.poll(async () => (await at(page, ".p-talk .say", "bottom")) - (await at(page, ".p-comp"))).toBeLessThanOrEqual(0);
    await field(page).fill("первая\nвторая\nтретья\nчетвёртая");
    await expect.poll(() => overKeys(page, ".p-comp")).toBe(0);
    await expect.poll(async () => (await at(page, ".p-talk .say", "bottom")) - (await at(page, ".p-comp"))).toBeLessThanOrEqual(0);

    await look(page, `${pic}-2-long`);

    // отправили: клавиатура открыта, поле на ней, новое сообщение видно
    await page.getByRole("button", { name: "Отправить" }).tap();
    await expect(field(page)).toBeFocused();
    await expect(talk(page).locator(".say").last()).toContainText("Принял: первая", { timeout: 20_000 });
    await idle(page);
    await expect.poll(() => overKeys(page, ".p-comp")).toBe(0);
    await expect.poll(async () => (await at(page, ".p-talk .say", "bottom")) - (await at(page, ".p-comp"))).toBeLessThanOrEqual(0);

    // убрали клавиатуру: всё на прежних местах
    await hide(page);
    await keys(page, false);
    const low = path === "/hermes" ? "верх меню" : "низ экрана";
    if (path === "/hermes") await expect(menu(page)).toBeVisible();
    const floor = path === "/hermes" ? await at(page, ".p-tabbar") : 664;
    await expect.poll(() => at(page, ".p-comp", "bottom"), { message: `поле снова внизу: ${low}` }).toBe(floor);
    expect(await at(page, ".p-bar")).toBe(0);
  });
}

test("Safari всё-таки сдвинула страницу, клавиатура сменила высоту, телефон повернули: чат в видимой части", async ({ page }) => {
  await page.addInitScript(() => window.iphone.worst(true, 24));
  await longTalk(page);
  const seen = async (what: string, bar = true) => {
    await expect.poll(() => overKeys(page, ".p-comp"), { message: `${what}: поле на клавиатуре` }).toBe(0);
    if (bar) await expect.poll(() => at(page, ".p-bar"), { message: `${what}: шапка наверху` }).toBe(0);
    await expect.poll(async () => (await at(page, ".p-talk .say", "bottom")) - (await at(page, ".p-comp")), { message: `${what}: конец разговора виден` }).toBeLessThanOrEqual(0);
  };
  await field(page).tap();
  await keys(page);
  expect(await page.evaluate(() => window.iphone.pan()), "модель сдвинула страницу").toBeGreaterThan(50);
  await seen("сдвиг");
  await page.evaluate(() => window.iphone.size(390));
  await seen("эмодзи");
  await page.setViewportSize({ width: 750, height: 342 });
  await page.evaluate(() => window.iphone.size(209));
  await seen("поворот", false);
  expect(await page.locator(".p-talk").evaluate((e) => e.clientHeight), "лента не схлопнулась").toBeGreaterThan(40);
  await look(page, "side");
  await page.setViewportSize({ width: 390, height: 664 });
  await page.evaluate((n) => window.iphone.size(n), KB);
  await seen("снова прямо");
  // убрали клавиатуру, а экран остался сдвинутым: чат сам возвращает его
  await hide(page);
  await expect.poll(() => page.evaluate(() => window.iphone.pan()), { message: "экран на месте" }).toBe(0);
  await expect.poll(() => at(page, ".p-bar")).toBe(0);
  await expect.poll(async () => (await at(page, ".p-comp", "bottom")) - (await at(page, ".p-tabbar"))).toBe(0);
});

test("палец при открытой клавиатуре: лента едет, поле и шапка стоят, экран не дрожит", async ({ page }) => {
  await longTalk(page);
  await field(page).tap();
  await keys(page);
  const soft = expect.configure({ soft: true }); // показать все расхождения сразу
  await soft.poll(() => overKeys(page, ".p-comp")).toBe(0);
  const was = await at(page, ".p-talk .u");
  for (const [from, dy] of [[".p-talk .u", -160], [".p-talk .u", 400], [".p-comp", 150], [".p-comp textarea", 150], [".p-bar", 150], [".p-bar", -150]] as const) {
    const seen = await page.evaluate(([f, d]) => window.iphone.drag(f, d), [from, dy] as const);
    const what = `палец от ${from} на ${dy}`;
    soft(spread(seen.map((s) => s.comp)), `${what}: поле ввода`).toBeLessThanOrEqual(1);
    soft(spread(seen.map((s) => s.bar)), `${what}: шапка`).toBeLessThanOrEqual(1);
    if (dy === -160) soft((await at(page, ".p-talk .u")) - was, "лента проехала за пальцем").toBeGreaterThan(140);
  }
  expect(await overKeys(page, ".p-comp")).toBe(0);
});

test("Гермес пишет, а ленту держат пальцем: она стоит, отпустили внизу — снова едет за ответом", async ({ page }) => {
  await longTalk(page);
  await field(page).fill("расскажи долго про прокси");
  await page.getByRole("button", { name: "Отправить" }).tap();
  await expect(talk(page).locator(".say").last()).toContainText("слово2", { timeout: 20_000 });
  // чуть отлистали вверх и держим палец: ответ растёт, строка под пальцем не двигается
  const seen = await page.evaluate(() => window.iphone.drag(".p-talk .u", -60, 90));
  const held = seen.slice(30).map((s) => s.row);
  expect(spread(held), `строка под пальцем: ${held.join(" ")}`).toBeLessThanOrEqual(1);
  // отпустили — лента не убегает
  const row = await at(page, ".p-talk .u");
  await page.waitForTimeout(700);
  expect(Math.abs((await at(page, ".p-talk .u")) - row)).toBeLessThanOrEqual(1);
  // вернулись к концу — дальше лента снова сама держит конец
  await page.evaluate(() => window.iphone.drag(".p-talk .u", 900));
  await page.waitForTimeout(700);
  await expect.poll(async () => (await at(page, ".p-talk .say", "bottom")) - (await at(page, ".p-comp"))).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Остановить ответ Гермеса" }).tap();
  await expect(talk(page)).toContainText("Остановлено", { timeout: 20_000 });
});

test("«Новая задача»: шторка стоит на клавиатуре, «Добавить» видно, палец её не сдвигает", async ({ page, browserName }) => {
  await page.goto("/");
  await menu(page).getByRole("button", { name: "Новая задача" }).tap();
  await expect(page.getByLabel("Название")).toBeFocused();
  await keys(page);
  await expect.poll(() => overKeys(page, ".p-sheet")).toBe(0);
  expect(await at(page, ".p-sheet")).toBeGreaterThanOrEqual(0);
  // «Добавить» целиком над клавиатурой и до прокрутки, и после
  for (const top of [0, 999]) {
    await page.locator(".p-sheet").evaluate((e, y) => { e.scrollTop = y; }, top);
    await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: `«Добавить», прокрутка ${top}` }).toBeLessThanOrEqual(0);
  }
  await page.locator(".p-sheet").evaluate((e) => { e.scrollTop = 0; });
  // принятый макет: всё над клавиатурой, прокручивать нечего (1px — запас, чтобы шторка держала палец)
  expect(await page.locator(".p-sheet").evaluate((e) => e.scrollHeight - e.clientHeight), "шторка помещается").toBeLessThanOrEqual(1);
  await look(page, "add");
  if (browserName === "webkit") { // водить пальцем в этом движке нечем — сразу добавляем
    await page.getByLabel("Название").fill("Задача с клавиатуры");
    await page.getByRole("button", { name: "Добавить", exact: true }).tap();
    await expect(page.getByRole("heading", { name: "Задача с клавиатуры" })).toBeVisible(); // одна на день — в «Сейчас»
    await expect(page.locator(".p-sheet")).toHaveCount(0);
    return;
  }
  const seen = await page.evaluate(() => window.iphone.drag(".p-sheet .p-go", 150).then(() => window.iphone.pan()));
  expect(seen, "видимая часть не уехала").toBe(0);
  await expect.poll(() => overKeys(page, ".p-sheet")).toBe(0);
});

test("длинный текст в шторке: строка, где печатают, не под кнопкой, «Сохранить» над клавиатурой", async ({ page, request }) => {
  const { today } = await (await request.get("/api/counts")).json();
  const t = await (await request.post("/api/tasks", { data: { title: "Завести аккаунты", day: today } })).json();
  await page.goto(`/task/${t.id}`);
  await page.getByRole("button", { name: "Ещё действия" }).tap();
  await page.locator(".p-sheet").getByRole("button", { name: "Написать подсказку" }).tap();
  const text = page.locator(".p-sheet textarea");
  await expect(text).toBeFocused();
  await keys(page);
  await text.fill(Array.from({ length: 14 }, (_, i) => `шаг ${i + 1}`).join("\n"));
  await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: "«Сохранить» над клавиатурой" }).toBeLessThanOrEqual(0);
  expect(await at(page, ".p-sheet textarea", "bottom"), "поле кончается над кнопкой").toBeLessThanOrEqual(await at(page, ".p-sheet .p-go"));
  expect(await at(page, ".p-sheet textarea"), "поле не уехало вверх").toBeGreaterThan(40);
  expect(await text.evaluate((e) => [e.clientHeight >= 100, e.scrollHeight > e.clientHeight, getComputedStyle(e).overflowY]), "длинное прокручивается в самом поле").toEqual([true, true, "auto"]);
  await look(page, "text");
  await page.locator(".p-sheet").getByRole("button", { name: "Сохранить" }).tap();
  await expect(page.locator(".p-sheet")).toHaveCount(0);
  await expect(page.locator(".p-app")).toContainText("шаг 14");
});

/** Поле по началу подписи: у растущего поля в подпись попадает и набранный текст. */
const named = (page: Page, label: string) => page.getByLabel(new RegExp("^" + label.replace(/[{}().+?*]/g, (x) => "[" + x + "]"))).last();
/** Поле, где печатают: целиком в видимой части и не под кнопкой шторки. */
const inSight = (page: Page, label: string) => expect.poll(() => named(page, label).evaluate((e) => {
  const v = window.visualViewport!, r = e.getBoundingClientRect(), go = e.closest(".p-sheet")?.querySelector(".p-go")?.getBoundingClientRect().top ?? 1e9;
  return [r.top >= v.offsetTop, Math.round(r.bottom) <= Math.round(Math.min(v.offsetTop + v.height, go))];
}), { message: `«${label}» на виду` }).toEqual([true, true]);

test("«Новая оплата» и «Внести значение»: шторка на клавиатуре, поле и кнопка на виду, запись прошла", async ({ page, request }) => {
  const reg = await (await request.post("/api/registries/template", { data: { key: "payments" } })).json();
  const goal = await (await request.post("/api/goals", { data: { name: "Подушка", kind: "accum", target: 600000, unit: "₽", deadline: "2035-06-01" } })).json();
  const box = page.locator(".p-sheet");
  const stands = async (what: string) => {
    await expect.poll(() => overKeys(page, ".p-sheet"), { message: `${what}: шторка на клавиатуре` }).toBe(0);
    await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: `${what}: кнопка над клавиатурой` }).toBeLessThanOrEqual(0);
    expect(await at(page, ".p-sheet"), `${what}: верх шторки на экране`).toBeGreaterThanOrEqual(0);
  };
  await page.goto(`/r/${reg.id}`);
  await page.getByRole("button", { name: "Запись", exact: true }).tap();
  await expect(page.getByLabel("Сервис", { exact: true })).toBeFocused();
  await keys(page);
  await stands("«Сервис»");
  await inSight(page, "Сервис");
  await page.getByLabel("Сервис", { exact: true }).fill("VPS");
  await page.getByLabel("Сумма, ₽", { exact: true }).tap();
  await expect(page.getByLabel("Сумма, ₽", { exact: true })).toBeFocused();
  await stands("«Сумма»");
  await inSight(page, "Сумма, ₽");
  await page.getByLabel("Сумма, ₽", { exact: true }).fill("1 290");
  await look(page, "pay-add");
  await box.getByRole("button", { name: "Добавить" }).tap(); // клавиатура открыта: первое же касание — запись
  await expect(box).toHaveCount(0);
  await expect(page.locator("main .p-li").filter({ hasText: "VPS" })).toContainText("1 290 ₽");

  await page.goto(`/goals/${goal.id}`);
  await page.getByRole("button", { name: "Внести значение" }).tap();
  await expect(page.getByLabel("Новое значение")).toBeFocused();
  await keys(page);
  await stands("значение");
  await inSight(page, "Новое значение");
  await page.getByLabel("Новое значение").fill("80 000");
  await look(page, "goal-value");
  await box.getByRole("button", { name: "Прибавить" }).tap();
  await expect(box).toHaveCount(0);
  await expect(page.locator(".p-bigv")).toContainText("80 000 ₽");
});

test("«Жду ответа» и «Повтор»: поле и кнопка над клавиатурой, первое касание записывает", async ({ page, request }) => {
  const { today } = await (await request.get("/api/counts")).json();
  const t = await (await request.post("/api/tasks", { data: { title: "Уточнить тариф", day: today } })).json();
  const stands = async (what: string) => {
    await expect.poll(async () => Math.abs(await overKeys(page, ".p-sheet")), { message: `${what}: шторка на клавиатуре` }).toBe(0);
    await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: `${what}: кнопка над клавиатурой` }).toBeLessThanOrEqual(0);
    expect(await at(page, ".p-sheet"), `${what}: верх шторки на экране`).toBeGreaterThanOrEqual(0);
  };
  const box = page.locator(".p-sheet");
  await page.goto(`/task/${t.id}`);
  await page.getByRole("button", { name: "не повторяется" }).tap();
  await box.getByRole("button", { name: "Неделя" }).tap();
  await page.getByLabel("Раз в сколько").tap();
  await keys(page);
  await stands("повтор");
  await inSight(page, "Раз в сколько");
  await page.getByLabel("Раз в сколько").fill("2");
  await look(page, "repeat");
  await box.getByRole("button", { name: "Сохранить" }).tap();
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^каждые 2 недели/ })).toBeVisible();

  await keys(page, false);
  await page.getByRole("button", { name: "Ещё действия" }).tap();
  await box.locator(".p-li", { hasText: "Жду ответа" }).tap();
  await page.getByLabel("От кого ждёте").tap();
  await keys(page);
  await stands("от кого");
  await inSight(page, "От кого ждёте");
  await page.getByLabel("От кого ждёте").fill("Иван");
  await look(page, "wait");
  await box.getByRole("button", { name: "Жду ответа", exact: true }).tap();
  await expect(box).toHaveCount(0);
  await expect(page.locator(".chip", { hasText: "Жду ответа · Иван" })).toBeVisible();
});

test("«Сколько займёт?»: своё время и кнопка над клавиатурой, первое касание записывает", async ({ page, request }) => {
  const { today } = await (await request.get("/api/counts")).json();
  await request.post("/api/tasks", { data: { title: "Первая", day: today, part: "morning", estimate_min: 10 } });
  await request.post("/api/tasks", { data: { title: "Разобрать почту", day: today, part: "evening" } });
  const box = page.locator(".p-sheet");
  await page.goto("/");
  await page.getByRole("button", { name: "Оценить время: Разобрать почту" }).tap();
  await page.getByLabel("Своё время").tap();
  await keys(page);
  await page.getByLabel("Своё время").fill("1 ч 20 мин");
  await expect.poll(async () => Math.abs(await overKeys(page, ".p-sheet")), { message: "шторка на клавиатуре" }).toBe(0);
  await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: "кнопка над клавиатурой" }).toBeLessThanOrEqual(0);
  expect(await at(page, ".p-sheet"), "верх шторки на экране").toBeGreaterThanOrEqual(0);
  await inSight(page, "Своё время");
  await look(page, "est");
  await box.getByRole("button", { name: "Сохранить" }).tap();
  await expect(box).toHaveCount(0);
  await expect(page.locator(".p-row", { hasText: "Разобрать почту" }).locator("small")).toHaveText("1 ч 20 мин");
});

test("шаблон из цепочки: название и кнопка над клавиатурой, первое касание создаёт", async ({ page, request }) => {
  const { today } = await (await request.get("/api/counts")).json();
  const ids: number[] = [];
  for (const title of ["Проверить прокси", "Подготовить 20 аккаунтов", "Зарегистрировать 20 аккаунтов", "Прогрев 5 дней", "Запустить постинг"]) ids.push((await (await request.post("/api/tasks", { data: { title, day: today } })).json()).id);
  const c = await (await request.post("/api/chains", { data: { name: "П-07", task_ids: ids } })).json();
  const box = page.locator(".p-sheet");
  await page.goto(`/chains/${c.id}`);
  await page.getByRole("button", { name: "Ещё действия" }).tap();
  await box.getByRole("button", { name: "Сделать шаблон" }).tap();
  await page.getByLabel("Название", { exact: true }).tap();
  await keys(page);
  await page.getByLabel("Название", { exact: true }).fill("Из цепочки");
  await expect.poll(async () => Math.abs(await overKeys(page, ".p-sheet")), { message: "шторка на клавиатуре" }).toBe(0);
  await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: "кнопка над клавиатурой" }).toBeLessThanOrEqual(0);
  expect(await at(page, ".p-sheet"), "верх шторки на экране").toBeGreaterThanOrEqual(0);
  await inSight(page, "Название");
  await look(page, "tpl");
  await box.getByRole("button", { name: "Создать шаблон" }).tap();
  await expect(page).toHaveURL(/\/templates\/\d+$/);
  await expect(page.locator("body")).toContainText("Из цепочки");
});

test("«Слежение», новый адрес: поля и кнопка над клавиатурой, первое касание записывает", async ({ page }) => {
  const box = page.locator(".p-sheet");
  await page.goto("/watch");
  await page.getByRole("button", { name: "Адрес", exact: true }).tap();
  await keys(page); // поле уже в работе: пока клавиатура выезжает, шторка переезжает, и касание попало бы мимо неё
  for (const label of ["Название", "Адрес сайта"]) {
    await page.getByLabel(label, { exact: true }).tap();
    await keys(page);
    await expect.poll(async () => Math.abs(await overKeys(page, ".p-sheet")), { message: `${label}: шторка на клавиатуре` }).toBe(0);
    await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: `${label}: кнопка над клавиатурой` }).toBeLessThanOrEqual(0);
    expect(await at(page, ".p-sheet"), `${label}: верх шторки на экране`).toBeGreaterThanOrEqual(0);
    await inSight(page, label);
    // пока форма не заполнена, кнопка приглушена, но не прозрачна: сквозь неё не видно строку под ней
    expect(await page.locator(".p-sheet .p-go").evaluate((e) => [(e as HTMLButtonElement).disabled, getComputedStyle(e).opacity])).toEqual([true, "1"]);
    await look(page, `watch-${label.slice(0, 5)}`);
  }
  await page.getByLabel("Название", { exact: true }).fill("Внутренний");
  await page.getByLabel("Адрес сайта").fill("https://10.0.0.5");
  await box.getByRole("button", { name: "Сохранить и проверить" }).tap();
  await expect(box.getByRole("alert")).toContainText("внутреннюю сеть");
});

test("форма на всю страницу: поле над клавиатурой, кнопки внизу уступают место и возвращаются", async ({ page }) => {
  await page.goto("/goals/new");
  const foot = page.locator(".p-foot");
  await expect(foot).toBeVisible();
  for (const label of ["Название", "Сколько", "Правила расчёта, по строке"]) {
    await page.getByLabel(label, { exact: true }).tap();
    await keys(page);
    await expect(foot).toBeHidden();
    await inSight(page, label);
    await look(page, `goal-new-${label.slice(0, 5)}`);
  }
  await page.getByLabel("Название", { exact: true }).fill("Подушка");
  await hide(page);
  await keys(page, false);
  await expect(foot).toBeVisible();
  await expect.poll(() => at(page, ".p-foot", "bottom")).toBe(664);
  await expect(page.getByLabel("Название")).toHaveValue("Подушка");
});

test("статья: поля над клавиатурой, разметка и «Отправить» её не закрывают, текст растёт без прокрутки в поле", async ({ page }) => {
  await page.goto("/kb/new");
  const foot = page.locator(".p-foot"), text = page.getByLabel("Текст статьи"), title = page.getByLabel("Название статьи");
  await title.tap();
  await keys(page);
  await expect(foot).toBeHidden();
  await inSight(page, "Название статьи");
  await title.fill("Проверка прокси");
  await text.tap();
  await keys(page);
  await expect.poll(() => text.evaluate((e) => { const v = window.visualViewport!, r = e.getBoundingClientRect(); return r.top >= v.offsetTop && r.top + 60 <= v.offsetTop + v.height; }), { message: "начало текста на виду" }).toBe(true);
  await text.fill("открыть чекер\n" + Array.from({ length: 30 }, (_, i) => `строка ${i + 1}`).join("\n"));
  expect(await text.evaluate((e) => [e.scrollHeight <= e.clientHeight + 1, getComputedStyle(e).overflowY]), "поле растёт, внутри не прокручивается").toEqual([true, "hidden"]);
  // выделили слово, нажали «Жирный»: слово жирное, поле в работе, клавиатура не закрылась, место на странице прежнее
  await text.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(0, 7));
  await page.evaluate(() => window.scrollTo(0, 0));
  const y = await page.evaluate(() => document.documentElement.scrollTop);
  await page.getByRole("button", { name: "Жирный" }).tap();
  await expect(text).toHaveValue(/^\*\*открыть\*\* чекер\n/);
  await expect(text).toBeFocused();
  expect(await page.evaluate(() => window.iphone.kb()), "клавиатура открыта").toBe(KB);
  expect(await page.evaluate(() => document.documentElement.scrollTop), "страница не прыгнула").toBe(y);
  await look(page, "kb-edit");
  await hide(page);
  await keys(page, false);
  await expect(foot).toBeVisible();
  // фото: клавиатура сама не выезжает, «Сохранить» с места не уходит, второе фото встаёт после первого
  await page.evaluate(() => {
    const w = window as unknown as { typed: number };
    w.typed = 0;
    new MutationObserver(() => { if (document.documentElement.classList.contains("p-typing")) w.typed++; }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  });
  const px = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  for (const n of [1, 2]) {
    await page.locator('input[type="file"]').setInputFiles({ name: `снимок-${n}.png`, mimeType: "image/png", buffer: px });
    await expect.poll(async () => (await text.inputValue()).match(/!\[Скриншот\]\(files\//g)?.length).toBe(n);
  }
  const both = await text.inputValue();
  expect(both.indexOf("снимок-1"), "по порядку").toBeLessThan(both.indexOf("снимок-2"));
  await expect(text).not.toBeFocused();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as { typed: number }).typed), "клавиатура не выезжала").toBe(0);
  await foot.getByRole("button", { name: "Сохранить первую версию" }).tap();
  await expect(page).toHaveURL(/\/kb\/\d+$/);

  // комментарий внизу статьи: поле и кнопка над клавиатурой, после отправки можно писать дальше
  const note = page.getByLabel("Комментарий к статье");
  await note.tap();
  await keys(page);
  await inSight(page, "Комментарий к статье");
  await note.fill("Вечером дольше");
  await expect.poll(() => overKeys(page, ".p-add .p-send"), { message: "«Отправить» над клавиатурой" }).toBeLessThanOrEqual(0);
  await look(page, "kb-note");
  await page.getByRole("button", { name: "Отправить комментарий" }).tap();
  await expect(page.getByTestId("article-comments").locator(".p-hist")).toHaveCount(1);
  await expect(note).toBeFocused();
  await expect(note).toHaveValue("");
});

test("поиск в журнале и смена пароля: поля и кнопка над клавиатурой, ошибка оставляет набранное", async ({ page }) => {
  const go = () => expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: "кнопка над клавиатурой" }).toBeLessThanOrEqual(0);
  await page.goto("/journal");
  await page.getByRole("button", { name: "Фильтр" }).tap();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.iphone.kb()), "сама клавиатура не выезжает").toBe(0);
  await page.getByLabel("Найти в журнале").tap();
  await keys(page);
  await inSight(page, "Найти в журнале");
  await go();
  await page.getByLabel("Найти в журнале").fill("прокси");
  await look(page, "journal");
  await page.getByRole("button", { name: "Показать" }).tap();
  await expect(page.locator(".p-sheet")).toHaveCount(0);
  await expect(page.locator(".p-flt")).toContainText("«прокси»");
  await keys(page, false);

  // пароль на пробной службе не задан: список устройств и отказ — ответом
  const at0 = new Date().toISOString();
  await page.route("**/api/auth/devices", (r) => r.fulfill({ json: { configured: true, required: true, devices: [{ id: 1, label: "iPhone, Safari", created_at: at0, last_seen: at0, current: true }] } }));
  await page.route("**/api/auth/password", (r) => r.fulfill({ status: 401, json: { error: "Неверный текущий пароль или код" } }));
  await page.goto("/settings/login");
  await page.getByRole("button", { name: "Сменить" }).tap();
  for (const [name, text] of [["Текущий пароль", "старый пароль"], ["Новый, от 10 знаков", "новый пароль 2"], ["Код из приложения", "123 456"]]) {
    await page.getByLabel(name).tap();
    await keys(page);
    await inSight(page, name);
    await go();
    await page.getByLabel(name).fill(text);
  }
  await expect(page.getByLabel("Код из приложения")).toHaveValue("123456"); // пробел из приложения кодов не мешает
  await look(page, "password");
  await page.getByRole("button", { name: "Сменить пароль" }).tap();
  await expect(page.locator(".toast").filter({ hasText: "Неверный текущий пароль или код" })).toBeVisible();
  await expect(page.getByLabel("Новый, от 10 знаков")).toHaveValue("новый пароль 2");
});

/** Поле в шторке: коснулись — клавиатура открыта, поле на виду, кнопка шторки над клавиатурой. */
async function types(page: Page, label: string, text: string) {
  const el = named(page, label);
  await el.tap();
  await expect(el).toBeFocused();
  await keys(page);
  await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: `«${label}»: кнопка над клавиатурой` }).toBeLessThanOrEqual(0);
  await inSight(page, label);
  await el.fill(text);
  await inSight(page, label);
}

test("цепочки и шаблоны: поля шторок над клавиатурой, список под поиском виден, кнопка срабатывает сразу", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const box = page.locator(".p-sheet");
  const gone = async () => { await expect(box).toHaveCount(0); await hide(page); await keys(page, false); };
  // под полем поиска, над клавиатурой и над кнопкой видна хотя бы одна строка
  const seen = (sel: string) => expect.poll(() => page.evaluate((s) => {
    const v = window.visualViewport!, r = document.querySelector(s)!.getBoundingClientRect(), go = document.querySelector(".p-sheet .p-go")?.getBoundingClientRect().top ?? 1e9;
    return r.height > 0 && r.top >= v.offsetTop && r.bottom <= Math.min(v.offsetTop + v.height, go) + 1;
  }, sel), { message: `${sel} на виду` }).toBe(true);

  await page.goto("/chains");
  await page.getByRole("button", { name: "Цепочка" }).tap();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.iphone.kb()), "сама клавиатура не выезжает").toBe(0);
  await types(page, "Название", "Прокси: порядок");
  await types(page, "Найти задачу", "прокси");
  await expect(box.locator(".p-it")).not.toHaveCount(0);
  await seen(".p-sheet .p-it");
  await look(page, "chain-new");
  await box.getByRole("checkbox").first().tap();
  await expect(box.getByRole("checkbox").first()).toHaveAttribute("aria-checked", "true");
  // галочка увела фокус из поля: клавиатура ушла, шторка встала вниз. Человек видит это и целится уже туда
  await keys(page, false);
  await expect.poll(async () => Math.abs(await overKeys(page, ".p-sheet"))).toBe(0);
  await box.getByRole("button", { name: "Собрать из 1 задачи" }).tap();
  await expect(page).toHaveURL(/\/chains\/\d+$/);
  await gone();
  await page.getByRole("button", { name: "Ещё действия" }).tap();
  await box.getByRole("button", { name: "Добавить задачу в цепочку" }).tap();
  await page.getByLabel("Найти задачу").tap();
  await keys(page);
  await page.getByLabel("Найти задачу").fill("копию");
  await expect(box.locator(".p-li")).toHaveCount(1);
  await inSight(page, "Найти задачу");
  await seen(".p-sheet .p-li");
  await box.locator(".p-li").tap(); // первое же касание — добавлена
  await expect(page.locator("[data-step]")).toHaveCount(2);
  await gone();

  // номера не повторяются и после сброса: берём по порядку, а не «1» и «4»
  const ids = async (url: string) => ((await (await request.get(url)).json()) as { id: number }[]).map((x) => x.id).sort((a, b) => a - b);
  await page.goto(`/templates/${(await ids("/api/templates"))[0]}`);
  await page.locator(".p-steps .t").nth(3).tap();
  await types(page, "Название", "Отправить на прогрев, все {N} аккаунтов, по расписанию из справочника");
  await types(page, "День от запуска", "2");
  await hide(page);
  await keys(page, false); // шторка выросла и встала на место
  await box.getByRole("button", { name: /^Сколько дней, подпись, статья/ }).tap();
  await types(page, "Сколько дней", "4");
  await types(page, "Подпись в полосе цепочки", "Прогрев 4 дня");
  await look(page, "tpl-step");
  await box.getByRole("button", { name: "Сохранить" }).tap();
  await expect(page.locator(".p-steps li").nth(3)).toContainText("день 2–5");
  await gone();
  await page.getByRole("button", { name: "Запустить на дату" }).tap();
  await types(page, "Название", "П-08");
  await types(page, "Сколько, {N}", "20");
  await look(page, "tpl-run");
  await box.getByRole("button", { name: "Запустить" }).tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Партия П-08");
  await gone();

  await page.goto(`/types/${(await ids("/api/types"))[3]}`);
  await page.getByRole("button", { name: "Добавить" }).tap();
  await types(page, "Текст", "Сверить лимиты");
  await types(page, "Оценка", "10 мин");
  await box.getByRole("button", { name: "Добавить" }).tap();
  await expect(page.locator("main .p-li").filter({ hasText: "Сверить лимиты" })).toBeVisible();
  await gone();
});

test("реестр: поиск, запись, поле, импорт и новый реестр — поля над клавиатурой, набранное и место на месте", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const box = page.locator(".p-sheet"), foot = page.locator(".p-foot");
  const gone = async () => { await expect(box).toHaveCount(0); await hide(page); await keys(page, false); };
  const id = (await (await request.get("/api/registries")).json()).items.find((r: { name: string }) => r.name === "Аккаунты").id;

  // поиск: шапка и поле на месте, меню ушло; запись открывается первым касанием
  await page.goto(`/r/${id}`);
  const find = page.getByLabel("Поиск по записям");
  await find.tap();
  await keys(page);
  await inSight(page, "Поиск по записям");
  const y = await at(page, ".p-srch");
  await find.pressSequentially("acc-0707");
  await expect(page.locator("main .p-li[data-id]")).toHaveCount(1);
  expect(await at(page, ".p-srch"), "поле не прыгает, пока список меняется").toBe(y);
  expect(await at(page, ".p-bar"), "шапка у верхнего края").toBe(0);
  await expect(menu(page)).toBeHidden();
  await expect.poll(() => overKeys(page, "main .p-li[data-id]"), { message: "найденное над клавиатурой" }).toBeLessThanOrEqual(0);
  await look(page, "reg-find");
  await page.getByRole("button", { name: "Очистить поиск" }).tap();
  await expect(find).toHaveValue("");
  await expect(find).toBeFocused(); // клавиатура не закрылась — можно искать другое
  await find.fill("acc-0702");
  await expect(page.locator("main .p-li[data-id] b")).toHaveText(["acc-0702"]);
  await page.locator("main .p-li[data-id]").tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("acc-0702");

  // правка: текст, связь со своим поиском
  await page.getByRole("button", { name: "Изменить" }).tap();
  await types(page, "Почта", "a.0702@mail.example");
  await types(page, "Телефон", "+7 900 000-07-02");
  await hide(page);
  await box.getByRole("button", { name: /^Прокси: / }).tap();
  await page.getByLabel("Найти", { exact: true }).tap();
  await keys(page);
  await page.getByLabel("Найти", { exact: true }).fill("rs-de-04");
  await inSight(page, "Найти");
  await expect(box.last().locator(".p-li").first()).toContainText("rs-de-04");
  await look(page, "rec-link");
  await box.last().locator(".p-li").first().tap();
  await expect(box).toHaveCount(1);
  await keys(page, false);
  await box.getByRole("button", { name: "Сохранить" }).tap();
  await expect(page.locator(".p-dl")).toContainText("rs-de-04");
  await gone();

  // новое поле-список: «Добавить» рядом с полем клавиатуру не закрывает
  await page.goto(`/r/${id}/fields`);
  await foot.getByRole("button", { name: "Поле" }).tap();
  await types(page, "Название", "Антидетект");
  await hide(page);
  await box.getByRole("button", { name: /^Тип поля: / }).tap();
  await box.last().locator(".p-li").filter({ hasText: "Список-статус" }).tap();
  for (const v of ["Dolphin", "AdsPower"]) {
    await types(page, "Новое значение", v);
    await box.getByRole("button", { name: "Добавить", exact: true }).tap();
    await expect(page.getByLabel("Новое значение")).toHaveValue("");
    await expect(page.getByLabel("Новое значение")).toBeFocused();
    expect(await page.evaluate(() => window.iphone.kb()), "клавиатура открыта").toBe(KB);
    await inSight(page, "Новое значение"); // список вырос на строку, поле не ушло под кнопку
  }
  await look(page, "fld-values");
  await box.getByRole("button", { name: "Добавить поле" }).tap();
  await expect(page.locator(".p-fld").last()).toContainText("Антидетект");
  await gone();

  // вставить список: кнопки внизу уступают место, поле растёт без своей прокрутки до предела
  await page.goto(`/r/${id}/import`);
  await page.getByRole("button", { name: "Вставить список" }).tap();
  const list = page.getByLabel("Список для импорта");
  await list.tap();
  await keys(page);
  await expect(foot).toBeHidden();
  await inSight(page, "Список для импорта");
  await list.fill("acc-9101\nacc-9102");
  await look(page, "imp-paste");
  await hide(page);
  await keys(page, false);
  await expect(foot.getByRole("button", { name: "Загрузить 2 строки" })).toBeVisible();

  // новый реестр: форма на всю страницу и «Описать Гермесу»
  await page.goto("/registries/new");
  await page.getByLabel("Название").tap();
  await keys(page);
  await expect(foot).toBeHidden();
  await inSight(page, "Название");
  await page.getByLabel("Название").fill("SIM-карты");
  await hide(page);
  await expect(foot.getByRole("button", { name: "Создать реестр" })).toBeEnabled();
  await page.getByRole("button", { name: "Описать Гермесу" }).tap();
  await expect(named(page, "Описать Гермесу")).toBeFocused();
  await keys(page);
  await inSight(page, "Описать Гермесу");
  await named(page, "Описать Гермесу").fill("SIM-карты: номер, оператор, баланс, продлить до");
  await expect.poll(() => overKeys(page, ".p-sheet .p-go"), { message: "«Отправить» над клавиатурой" }).toBeLessThanOrEqual(0);
  await look(page, "reg-ask");
  await box.getByRole("button", { name: "Отправить" }).tap();
  await expect(page).toHaveURL(/\/hermes\/registries$/);
  await expect(talk(page).locator(".u").last()).toContainText("SIM-карты: номер, оператор");
});

test("свернулась или развернулась панель Safari — это не клавиатура: меню на месте", async ({ page }) => {
  await page.goto("/");
  await expect(menu(page)).toBeVisible();
  for (const n of [140, 0, 140]) {
    await page.evaluate((x) => window.iphone.panel(x), n);
    await page.waitForTimeout(200);
    await expect(menu(page)).toBeVisible();
  }
});
