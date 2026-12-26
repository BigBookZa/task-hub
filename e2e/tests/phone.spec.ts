// Task Hub на телефоне, часть 1 (1.9.0): 390×844, касания. Сегодня — чт 24.12.2026 (часы режима разработки).
// «Мой день», новая задача и список разом, карточка с шторками, «Запланированные», переносы, беклог и идеи, «Ещё» и
// остальные разделы в одну колонку, «Нет связи», полоса Гермеса, значок на экране, телефон ↔ окно компьютера.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const TODAY = "2026-12-24";
let errs: string[] = [];
test.use({ actionTimeout: 10_000 });
test.beforeEach(({ page }) => { errs = []; page.on("pageerror", (e) => errs.push(e.message)); });
test.afterEach(() => expect(errs, errs.join("\n")).toEqual([]));

const sheet = (page: Page) => page.locator(".p-sheet").last();
const menu = (page: Page) => page.getByRole("navigation", { name: "Главное меню" });
const tap = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).tap();
const toast = (page: Page, text: string | RegExp) => page.locator(".toast").filter({ hasText: text });
const undo = (page: Page, text: string | RegExp) => toast(page, text).last().getByRole("button", { name: "Отменить" }).tap();
const row = (page: Page, title: string) => page.locator(".p-row").filter({ hasText: title });
const y = (page: Page) => page.evaluate(() => window.scrollY);
/** Потянуть шторку вниз за верх пальцем. */
async function swipe(page: Page, dy: number) {
  await sheet(page).evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
  const b = (await sheet(page).locator(".p-gr").boundingBox())!;
  const x = b.x + b.width / 2, y0 = b.y + 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [{ x, y: at }] });
  await touch("touchStart", y0);
  for (let i = 1; i <= 8; i++) { await touch("touchMove", y0 + (dy * i) / 8); await page.waitForTimeout(30); }
  await page.waitForTimeout(120);
  await touch("touchEnd");
  await cdp.detach();
}

type T = { id: number; title: string; time?: string; estimate_min?: number; day?: string; part?: string };
async function add(r: APIRequestContext, title: string, day: string | null, extra: Record<string, unknown> = {}) {
  const res = await r.post("/api/tasks", { data: { title, ...(day ? { day } : {}), ...extra } });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as T;
}
const dayOf = async (r: APIRequestContext, d: string) => (await (await r.get(`/api/day?d=${d}`)).json()) as { items: T[]; carry: T[]; now_id: number | null };
const titles = async (r: APIRequestContext, d: string) => (await dayOf(r, d)).items.map((t) => t.title);

async function seed(r: APIRequestContext) {
  await r.post("/api/dev/reset", { data: { demo: false } });
  await r.post("/api/dev/today", { data: { day: "2026-12-23" } });
  await add(r, "Сверить расходы", "2026-12-23", { part: "evening" });
  await add(r, "Обновить антидетект", "2026-12-23");
  await r.post("/api/dev/today", { data: { day: TODAY } }); // обе ушли в переносы
  await add(r, "Позвонить провайдеру", TODAY, { part: "morning", time: "09:00", estimate_min: 20 });
  await add(r, "Проверить почты", TODAY, { part: "day" });
  await add(r, "Разобрать чеки", "2026-12-25", { part: "day" });
}

test("«Мой день»: готово, перенести, другой день, месяц, переносы, шторка закрывается", async ({ page, request }) => {
  await seed(request);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мой день");
  // оболочка телефона: меню внизу; колонок и строки состояния компьютера нет
  await expect(menu(page).locator("a,button")).toHaveCount(5);
  await expect(page.locator(".nav,.hsb,aside.aside")).toHaveCount(0);
  await expect(menu(page).getByRole("link", { name: "Мой день" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("day-pick")).toHaveText("четверг, 24 декабря");

  // «Сейчас» → «Готово» → «Отменить»
  const d = await dayOf(request, TODAY);
  const now = d.items.find((t) => t.id === d.now_id)!.title, rest = d.items.find((t) => t.id !== d.now_id)!.title;
  await expect(page.getByTestId("now")).toContainText(now);
  await page.getByTestId("now").getByRole("button", { name: "Готово" }).tap();
  await expect(page.getByRole("button", { name: "Готово · 1" })).toBeVisible();
  await undo(page, `Готово: «${now}»`);
  await expect(page.getByRole("button", { name: "Готово · 1" })).toHaveCount(0);

  // три точки → «Завтра» → «Отменить»
  await tap(page, `Перенести и другие действия: ${rest}`);
  await expect(sheet(page)).toHaveAttribute("aria-label", rest);
  await sheet(page).getByRole("button", { name: "Завтра", exact: true }).tap();
  await expect(page.locator(".p-sheet")).toHaveCount(0);
  await expect(toast(page, `«${rest}» — на завтра`)).toBeVisible();
  expect(await titles(request, "2026-12-25")).toContain(rest);
  await undo(page, `«${rest}» — на завтра`);
  await expect(row(page, rest)).toBeVisible();
  expect(await titles(request, "2026-12-25")).not.toContain(rest);

  // шторка закрывается касанием мимо, движением вниз и кнопкой «Назад» телефона (Escape)
  const open = () => tap(page, `Перенести и другие действия: ${rest}`);
  await open();
  await page.locator(".p-scrim").tap({ position: { x: 180, y: 60 } });
  await expect(page.locator(".p-sheet")).toHaveCount(0);
  await open();
  await swipe(page, 40); // чуть-чуть — остаётся на месте
  await expect(page.locator(".p-sheet")).toHaveCount(1);
  await swipe(page, 160);
  await expect(page.locator(".p-sheet")).toHaveCount(0);
  await open();
  await page.keyboard.press("Escape");
  await expect(page.locator(".p-sheet")).toHaveCount(0);
  await expect(page.locator("html.p-lock")).toHaveCount(0); // страница снова прокручивается

  // пятница в ряду недели; «+» ставит задачу на открытый день
  await page.locator('.p-wk [data-day="2026-12-25"]').tap();
  await expect(page).toHaveURL(/\/\?d=2026-12-25$/);
  await expect(row(page, "Разобрать чеки")).toBeVisible();
  await tap(page, "Новая задача");
  await expect(sheet(page).getByRole("button", { name: "Завтра", exact: true })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByLabel("Название").fill("Купить прокси");
  await sheet(page).getByRole("button", { name: "Добавить", exact: true }).tap();
  await expect(row(page, "Купить прокси")).toBeVisible();
  expect(await titles(request, "2026-12-25")).toContain("Купить прокси");

  // месяц в шторке → пустой день → «Сегодня»; прошедший день — только просмотр
  await page.getByTestId("day-pick").tap();
  await sheet(page).locator('[data-day="2026-12-30"]').tap();
  await expect(page).toHaveURL(/\/\?d=2026-12-30$/);
  await expect(page.getByRole("heading", { name: "На этот день задач нет" })).toBeVisible();
  await tap(page, "Сегодня");
  await expect(page).toHaveURL(/:\d+\/$/);
  await page.locator('.p-wk [data-day="2026-12-23"]').tap();
  await expect(page.getByText("Прошедший день — только просмотр.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Перенести и другие действия/ })).toHaveCount(0);
  await tap(page, "Сегодня");

  // незакрытое вчера
  const carry = page.getByTestId("carry");
  await expect(carry).toContainText("Не закрыто: 2");
  const first = d.carry[0].title;
  await carry.getByRole("button", { name: "В беклог" }).tap();
  await expect(carry).toContainText("Со вчера не закрыта:");
  await undo(page, `«${first}» в беклоге`);
  await expect(carry).toContainText("Не закрыто: 2");
});

test("новая задача: дата, время и оценка из названия, части дня, список разом с одним «Отменить»", async ({ page, request }) => {
  await seed(request);
  await page.goto("/");
  await tap(page, "Новая задача");
  const name = sheet(page).getByLabel("Название");
  await expect(name).toBeFocused();
  await expect(sheet(page).getByRole("button", { name: "Добавить", exact: true })).toBeDisabled();
  await name.fill("завтра в 15:30 позвонить в банк 20 мин");
  await expect(sheet(page).locator(".p-marks .chip")).toHaveText(["пт, 25.12", "15:30", "≈ 20 мин"]);
  await expect(sheet(page).getByRole("button", { name: "Завтра", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet(page).getByRole("button", { name: /^День · 12–18/ })).toBeVisible(); // часть дня — из времени
  await sheet(page).getByRole("button", { name: "Добавить", exact: true }).tap();
  await expect(toast(page, "Задача на завтра, 15:30")).toBeVisible();
  const made = (await dayOf(request, "2026-12-25")).items.find((t) => /позвонить в банк/i.test(t.title))!;
  expect([made.title, made.time, made.estimate_min]).toEqual(["позвонить в банк", "15:30", 20]);

  // выбор из списка — вторая шторка поверх; «Назад» закрывает только её
  await tap(page, "Новая задача");
  await sheet(page).getByLabel("Название").fill("Почистить почту");
  await sheet(page).getByRole("button", { name: "Часть дня" }).tap();
  await expect(sheet(page)).toHaveAttribute("aria-label", "Часть дня");
  await page.keyboard.press("Escape");
  await expect(page.locator(".p-sheet")).toHaveCount(1);
  await sheet(page).getByRole("button", { name: "Часть дня" }).tap();
  await sheet(page).getByRole("button", { name: "Вечер" }).tap();
  await expect(sheet(page).getByRole("button", { name: /^Вечер · 18–23/ })).toBeVisible();
  await sheet(page).getByRole("button", { name: "Создать и открыть" }).tap();
  await expect(page).toHaveURL(/\/task\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Почистить почту");
  await expect(page.locator(".p-chips")).toContainText("сегодня, вечер");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/:\d+\/$/);

  // вставленный список: строка — задача, лишнюю снять, добавить разом, отменить разом
  await tap(page, "Новая задача");
  await sheet(page).getByLabel("Название").evaluate((el) => {
    const t = new DataTransfer();
    t.setData("text/plain", "купить прокси 30 мин\nпозвонить поставщику завтра в 10:00\nпроверить архив\nоплатить VPS 28.12");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: t, bubbles: true, cancelable: true }));
  });
  await expect(sheet(page)).toHaveAttribute("aria-label", "Новые задачи");
  await expect(sheet(page).getByRole("checkbox")).toHaveCount(4);
  await expect(sheet(page)).toContainText("завтра · 10:00");
  await sheet(page).getByRole("checkbox", { name: "Добавить: проверить архив" }).tap();
  await sheet(page).getByRole("button", { name: "Добавить 3 задачи" }).tap();
  await expect(page.locator(".p-sheet")).toHaveCount(0);
  expect(await titles(request, "2026-12-28")).toEqual(["оплатить VPS"]);
  expect(await titles(request, "2026-12-25")).toContain("позвонить поставщику");
  expect(await titles(request, TODAY)).not.toContain("проверить архив");
  await undo(page, "Добавлено: 3 задачи");
  await expect.poll(() => titles(request, "2026-12-28")).toEqual([]);
  expect(await titles(request, "2026-12-25")).not.toContain("позвонить поставщику");
});

test("«+» нажали раньше, чем с сервера пришёл сегодняшний день: новая задача — на сегодня", async ({ page, request }) => {
  await seed(request);
  let free = () => {};
  const late = new Promise<void>((r) => { free = r; });
  await page.route("**/api/counts", async (r) => { await late; await r.continue(); });
  await page.goto("/");
  await tap(page, "Новая задача");
  await page.waitForTimeout(300);
  free();
  await expect(sheet(page).getByRole("button", { name: "Сегодня", exact: true })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByLabel("Название").fill("Задача с медленной связи");
  await sheet(page).getByRole("button", { name: "Добавить", exact: true }).tap();
  await expect.poll(() => titles(request, TODAY)).toContain("Задача с медленной связи");
});

test("карточка задачи: чек-лист, «что сделано», время, название, связь, комментарий, готово и назад на то же место", async ({ page, request }) => {
  await seed(request);
  for (let i = 1; i <= 9; i++) await add(request, `Мелочь ${i}`, TODAY, { part: "evening" });
  const t = await add(request, "Подготовить аккаунты", TODAY, { part: "evening" });
  for (const text of ["Завести почты", "Профили в антидетекте"]) await request.post(`/api/tasks/${t.id}/items`, { data: { text } });
  await page.goto("/");
  await row(page, "Подготовить аккаунты").scrollIntoViewIfNeeded();
  const was = await y(page);
  expect(was).toBeGreaterThan(50);
  await row(page, "Подготовить аккаунты").getByRole("link").tap();
  await expect(page).toHaveURL(new RegExp(`/task/${t.id}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Подготовить аккаунты");
  expect(await y(page)).toBe(0); // новая страница — с начала
  await expect(menu(page)).toHaveCount(0); // внизу — кнопки задачи
  const foot = page.locator(".p-foot");

  // чек-лист: отметить, добавить два подряд, «что сделано», подпункт, правка и удаление с «Отменить»
  await page.getByRole("checkbox", { name: "Завести почты" }).tap();
  await expect(page.getByRole("checkbox", { name: "Завести почты" })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".p-sh .c")).toHaveText("1 из 2");
  await tap(page, "Добавить пункт");
  await page.getByLabel("Новый пункт").fill("Отпечатки 15 мин");
  await page.getByLabel("Новый пункт").press("Enter");
  await expect(page.locator(".p-cl")).toContainText("Отпечатки15 мин");
  await expect(page.getByLabel("Новый пункт")).toBeFocused(); // клавиатура не прячется: можно писать следующий
  await page.getByLabel("Новый пункт").fill("Внести в реестр");
  await page.getByLabel("Новый пункт").press("Enter");
  await expect(page.locator("[data-item]")).toHaveCount(4);
  await page.locator(".p-add").getByRole("button", { name: "Готово" }).tap();
  await tap(page, "Действия с пунктом: Завести почты");
  await sheet(page).getByRole("button", { name: "Записать, что сделано" }).tap();
  await sheet(page).getByLabel("Что сделано").fill("6 из 8 готовы");
  await sheet(page).getByRole("button", { name: "Сохранить" }).tap();
  await expect(page.locator(".p-note.did")).toHaveText("6 из 8 готовы");
  await tap(page, "Действия с пунктом: Профили в антидетекте");
  await sheet(page).getByRole("button", { name: "Добавить подпункт" }).tap();
  await sheet(page).getByLabel("Новый подпункт").fill("профиль 0717");
  await sheet(page).getByRole("button", { name: "Добавить", exact: true }).tap();
  await expect(page.locator(".p-cl.sub li")).toHaveText(["профиль 0717"]);
  await tap(page, "Действия с пунктом: Внести в реестр");
  await sheet(page).getByRole("button", { name: "Изменить текст и оценку" }).tap();
  await sheet(page).getByLabel("Оценка").fill("скоро");
  await sheet(page).getByRole("button", { name: "Сохранить" }).tap();
  await expect(sheet(page)).toContainText("Оценка в виде «20 мин» или «1,5 ч»"); // не понял — шторка на месте
  await sheet(page).getByLabel("Оценка").fill("10 мин");
  await sheet(page).getByRole("button", { name: "Сохранить" }).tap();
  await expect(page.locator("[data-item]").filter({ hasText: "Внести в реестр" })).toContainText("10 мин");
  await tap(page, "Действия с пунктом: Внести в реестр");
  await sheet(page).getByRole("button", { name: "Удалить пункт" }).tap();
  await expect(page.locator("[data-item]")).toHaveCount(3);
  await undo(page, "Пункт удалён");
  await expect(page.locator("[data-item]")).toHaveCount(4);

  // когда: часть дня и время в шторке
  await page.locator(".p-chips").getByRole("button", { name: "сегодня, вечер" }).tap();
  await sheet(page).getByLabel("Время").fill("9.30");
  await sheet(page).getByLabel("Время").press("Enter");
  await expect(toast(page, "Время: 09:30")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Утро" })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByRole("button", { name: "Закрыть" }).tap();
  await expect(page.locator(".p-chips")).toContainText("сегодня, 09:30");

  // название
  await tap(page, "Ещё действия");
  await sheet(page).getByRole("button", { name: "Изменить название и тип" }).tap();
  await sheet(page).getByLabel("Название").fill("Подготовить 20 аккаунтов");
  await sheet(page).getByRole("button", { name: "Сохранить" }).tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Подготовить 20 аккаунтов");

  // связь: ждёт другую — «Готово» объясняет, чего не хватает; «Отменить» связь убирает
  await tap(page, "Ещё действия");
  await sheet(page).getByRole("button", { name: "Связать с задачей" }).tap();
  await sheet(page).getByLabel("Найти задачу").fill("чеки");
  await sheet(page).getByRole("button", { name: /Разобрать чеки/ }).tap();
  await expect(page.locator(".p-deps")).toHaveText("Ждёт: Разобрать чеки");
  await expect(page.locator(".p-chips .chip.red")).toHaveText("Ждёт");
  await foot.getByRole("button", { name: "Готово" }).tap();
  await expect(toast(page, "Сначала нужно закрыть: «Разобрать чеки»")).toBeVisible();
  await undo(page, "Эта задача ждёт «Разобрать чеки»");
  await expect(page.locator(".p-deps")).toHaveCount(0);

  // комментарий и история
  await page.getByLabel("Комментарий").fill("Почты завёл вечером");
  await tap(page, "Отправить комментарий");
  await expect(page.locator(".p-hist").filter({ hasText: "Почты завёл вечером" })).toBeVisible();
  await page.getByRole("tab", { name: /История/ }).tap();
  await expect(page.locator(".p-hist").first()).toContainText("Вы · веб");

  // готово → вернуть → назад: день на том же месте
  await foot.getByRole("button", { name: "Готово" }).tap();
  await expect(foot.getByRole("button", { name: "Вернуть в работу" })).toBeVisible();
  await foot.getByRole("button", { name: "Вернуть в работу" }).tap();
  await expect(foot.getByRole("button", { name: "Перенести" })).toBeVisible();
  await tap(page, "Назад");
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect.poll(() => y(page)).toBe(was);

  // удалили — сразу назад, «Отменить» возвращает; нет задачи — понятный экран
  await row(page, "Мелочь 9").getByRole("link").tap();
  await tap(page, "Ещё действия");
  await sheet(page).getByRole("button", { name: "Удалить" }).tap();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(row(page, "Мелочь 9")).toHaveCount(0);
  await undo(page, "Удалено: «Мелочь 9»");
  await expect(row(page, "Мелочь 9")).toHaveCount(1);
  await page.goto("/task/999999");
  await expect(page.getByRole("heading", { name: "Задачи нет" })).toBeVisible();
});

test("«Запланированные»: день, «Добавить», перенос по неделе, свёрнутый месяц, платёж и назад", async ({ page, request }) => {
  await seed(request);
  await add(request, "Созвон с поставщиком", "2026-12-29", { part: "morning", time: "10:30" });
  const reg = await (await request.post("/api/registries", { data: { name: "Оплаты", fields: [
    { name: "Сервис", kind: "text" }, { name: "Сумма", kind: "money" }, { name: "Следующий платёж", kind: "reminder" }] } })).json();
  const fid = (n: string) => reg.fields.find((f: { name: string }) => f.name === n).id as number;
  await request.post(`/api/registries/${reg.id}/records`, { data: { values: {
    [fid("Сервис")]: "Домен example.com", [fid("Сумма")]: 890, [fid("Следующий платёж")]: { date: "2026-12-29", remind: 3, repeat: "year" } } } });
  await page.goto("/");
  await menu(page).getByRole("link", { name: "Календарь" }).tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Запланированные");
  await expect(page.locator(".mh")).toContainText("Декабрь");
  const cell = (d: string) => page.locator(`.p-cal [data-day="${d}"]`);
  const list = (d: string) => page.locator(`[data-day-list="${d}"]`);
  await expect(cell(TODAY)).toHaveAttribute("aria-pressed", "true");
  await expect(cell("2026-12-29").locator(".dots i")).toHaveCount(2); // задача и платёж
  await expect(page.locator(".p-wh")).toContainText("эта неделя");
  await expect(page.getByTestId("ahead")).toContainText("До конца декабря");

  // 29-е: его неделя, список дня виден на экране
  await cell("2026-12-29").tap();
  await expect(page).toHaveURL(/\/planned\?d=2026-12-29$/);
  await expect(page.locator(".p-wh")).toContainText("28 декабря — 3 января");
  await expect(list("2026-12-29")).toContainText("Созвон с поставщиком");
  await expect(list("2026-12-29")).toContainText("Платёж: Домен example.com");
  await expect(list("2026-12-29")).toBeInViewport();

  // «Добавить» у свободной среды — задача встаёт на неё
  await list("2026-12-30").getByRole("button", { name: /^Добавить задачу на/ }).tap();
  await expect(sheet(page).getByRole("button", { name: "Ср, 30.12" })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByLabel("Название").fill("Проверить домен");
  await sheet(page).getByLabel("Название").press("Enter");
  await expect(list("2026-12-30").locator(".p-row")).toHaveCount(1);

  // перенос на день этой же недели
  await list("2026-12-29").getByRole("button", { name: /Перенести и другие действия/ }).tap();
  await sheet(page).locator('[data-day="2026-12-31"]').tap();
  await expect(list("2026-12-31")).toContainText("Созвон с поставщиком");
  await undo(page, "«Созвон с поставщиком» — на чт, 31.12");
  await expect(list("2026-12-29")).toContainText("Созвон с поставщиком");
  // прошедшие дни недели для переноса закрыты
  await cell("2026-12-25").tap();
  await list("2026-12-25").getByRole("button", { name: /Перенести и другие действия/ }).tap();
  await expect(sheet(page).locator('[data-day="2026-12-23"]')).toBeDisabled();
  await page.keyboard.press("Escape");

  // месяц сворачивается до недели и помнит это
  const seen = () => page.locator(".p-cal .c").evaluateAll((xs) => xs.filter((x) => (x as HTMLElement).offsetParent).length);
  expect(await seen()).toBeGreaterThan(27);
  await tap(page, "Свернуть месяц до недели");
  expect(await seen()).toBe(7);
  await page.reload();
  await expect(page.getByRole("button", { name: "Показать месяц" })).toBeVisible();
  expect(await seen()).toBe(7);
  await tap(page, "Следующий месяц"); // свёрнутый месяц листается вместе с выбранным днём
  await expect(page.locator(".mh")).toContainText("Январь");
  await expect(cell("2027-01-01")).toBeVisible();
  await page.locator(".mh").getByRole("button", { name: "Сегодня" }).tap();
  await tap(page, "Показать месяц");

  // платёж открывает карточку записи, «Назад» возвращает в календарь
  await cell("2026-12-29").tap();
  await list("2026-12-29").getByRole("link", { name: /Платёж: Домен/ }).tap();
  await expect(page).toHaveURL(new RegExp(`/r/${reg.id}\\?rec=\\d+$`));
  await expect(page.locator(".p-side")).toContainText("Домен example.com");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/planned\?d=2026-12-29$/);
});

test("переносы и беклог: по одной, все разом, другая дата, идея в задачу, архив", async ({ page, request }) => {
  await seed(request);
  await add(request, "Настроить бэкапы", null);
  await add(request, "Купить лампу", null);
  await page.goto("/more");
  await page.getByRole("link", { name: /Переносы/ }).tap();
  const card = page.locator(".p-cr");
  await expect(page.locator(".p-bar")).toContainText("2 задачи не закрылись в свой день");
  await expect(card).toHaveCount(2);
  const one = (await card.first().getAttribute("aria-label"))!;
  await card.first().getByRole("button", { name: "Сегодня" }).tap();
  await expect(card).toHaveCount(1);
  await undo(page, `«${one}» — на сегодня`);
  await expect(card).toHaveCount(2);
  // другая дата: прошедший день не выбрать
  await tap(page, `Ещё действия: ${one}`);
  await sheet(page).getByRole("button", { name: "Другая дата" }).tap();
  await expect(sheet(page).locator('[data-day="2026-12-22"]')).toBeDisabled();
  await sheet(page).locator('[data-day="2026-12-31"]').tap();
  await expect(card).toHaveCount(1);
  expect(await titles(request, "2026-12-31")).toEqual([one]);
  await undo(page, `«${one}» — на чт, 31.12`);
  await expect(card).toHaveCount(2);
  await tap(page, "Все в беклог");
  await expect(page.getByRole("heading", { name: "Переносов нет" })).toBeVisible();
  await undo(page, "2 задачи в беклоге");
  await expect(card).toHaveCount(2);
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/more$/);

  // беклог: поиск, запланировать, «+» без даты
  await page.getByRole("link", { name: /Беклог и идеи/ }).tap();
  const li = page.locator(".p-li[data-task]");
  await expect(li).toHaveCount(2);
  await page.getByLabel("Поиск по беклогу").fill("ламп");
  await expect(li).toHaveCount(1);
  await tap(page, "Запланировать: Купить лампу");
  await sheet(page).getByRole("button", { name: "Завтра", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "Ничего не найдено" })).toBeVisible();
  expect(await titles(request, "2026-12-25")).toContain("Купить лампу");
  await page.getByLabel("Поиск по беклогу").fill("");
  await tap(page, "Новая задача");
  await expect(sheet(page).getByRole("button", { name: "Без даты" })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByRole("button", { name: "Закрыть" }).tap();

  // идеи: записать, сделать задачей; архив: вернуть
  await page.getByRole("tab", { name: /Идеи/ }).tap();
  await page.getByLabel("Новая идея").fill("Сделать лендинг");
  await tap(page, "Записать");
  const idea = page.locator(".p-id").filter({ hasText: "Сделать лендинг" });
  await idea.getByRole("button", { name: "В задачу" }).tap();
  await expect(idea).toHaveCount(0);
  await page.getByRole("tab", { name: /Беклог/ }).tap();
  await expect(li.filter({ hasText: "Сделать лендинг" })).toHaveCount(1);
  await tap(page, "Запланировать: Сделать лендинг");
  await sheet(page).getByRole("button", { name: "В архив" }).tap();
  await page.getByRole("tab", { name: /Архив/ }).tap();
  await li.filter({ hasText: "Сделать лендинг" }).getByRole("button", { name: "Вернуть" }).tap();
  await expect(li).toHaveCount(0);
});

test("«Ещё»: тема и все разделы открываются, «Назад» возвращает; запись реестра и статья — на весь экран", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await page.goto("/more");
  const links = page.locator("main .p-li[href]");
  await expect(links.filter({ hasText: "Оплаты" })).toBeVisible();
  const hrefs = await links.evaluateAll((xs) => xs.map((x) => x.getAttribute("href")!));
  expect(hrefs.length).toBeGreaterThanOrEqual(12);
  for (const h of hrefs) {
    await page.locator(`main .p-li[href="${h}"]`).tap();
    await expect(page).toHaveURL(new RegExp(h.replace("/", "\\/") + "($|\\?)"));
    await expect(page.locator("main h1,.p-bar h1").first(), h).toBeVisible();
    await expect(menu(page).getByRole("link", { name: "Ещё" }), h).toHaveAttribute("aria-current", "page");
    await tap(page, "Назад");
    await expect(page, h).toHaveURL(/\/more$/);
  }

  // тёмная тема: и цвет строки состояния телефона
  await tap(page, "Тёмная тема");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#15181D");
  await page.reload();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#15181D");
  await tap(page, "Светлая тема");

  // реестр: таблица → карточка записи → назад → новая запись
  await page.getByRole("link", { name: /Аккаунты/ }).tap();
  await page.getByText("acc-0702", { exact: true }).tap();
  await expect(page).toHaveURL(/\/r\/\d+\?rec=\d+$/);
  await expect(page.locator(".p-side")).toContainText("acc-0702");
  await expect(page.locator(".p-old .main")).toBeHidden();
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/r\/\d+$/);
  await expect(page.getByText("acc-0703", { exact: true })).toBeVisible();
  await tap(page, "+ Запись");
  await expect(page).toHaveURL(/\/r\/\d+\?new=1$/);
  await expect(page.locator(".p-side")).toBeVisible();
  await tap(page, "Назад");
  await expect(page.getByText("acc-0703", { exact: true })).toBeVisible();
  await tap(page, "Назад");

  // справочник: сначала список, статья — на весь экран; цель — так же
  await page.getByRole("link", { name: /Справочник/ }).tap();
  await expect(page).toHaveURL(/\/kb$/);
  await page.locator(".kbl a").filter({ hasText: "Регистрация через SIM" }).first().tap();
  await expect(page.locator(".art").getByRole("heading", { name: "Регистрация через SIM" })).toBeVisible();
  await expect(page.locator(".kbl")).toBeHidden();
  await tap(page, "Назад");
  await expect(page.locator(".kbl").first()).toBeVisible();
  await page.goto("/goals");
  await page.locator(".gi").first().tap();
  await expect(page).toHaveURL(/\/goals\/\d+$/);
  await expect(page.locator(".gi").first()).toBeHidden();
  await tap(page, "Назад");
  await expect(page.locator(".gi").first()).toBeVisible();
});

test("нет связи: полоса, ничего не потеряно, связь вернулась — экран сам оживает", async ({ page, context, request }) => {
  await seed(request);
  await page.goto("/");
  await expect(row(page, "Проверить почты").or(page.getByTestId("now"))).not.toHaveCount(0);
  await context.setOffline(true);
  await page.getByTestId("now").getByRole("button", { name: "Готово" }).tap();
  await expect(toast(page, "Нет связи, не сохранилось. Повторите позже")).toBeVisible();
  const off = page.locator(".p-hs.off");
  await expect(off).toContainText(/Нет связи.*данные на \d\d:\d\d/);
  await expect(page.getByTestId("now")).toBeVisible(); // прошлые данные на месте
  // набранное в новой задаче не пропадает
  await tap(page, "Новая задача");
  await sheet(page).getByLabel("Название").fill("Записать мысль");
  await sheet(page).getByRole("button", { name: "Добавить", exact: true }).tap();
  await expect(sheet(page).getByLabel("Название")).toHaveValue("Записать мысль");
  await sheet(page).getByRole("button", { name: "Закрыть" }).tap();
  // экран, который ещё не открывали
  await menu(page).getByRole("link", { name: "Календарь" }).tap();
  await expect(page.getByRole("heading", { name: "Нет связи" })).toBeVisible();
  await off.getByRole("button", { name: "Повторить" }).tap();
  await expect(off).toBeVisible(); // связи всё ещё нет
  await context.setOffline(false);
  await expect(off).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(".p-cal")).toBeVisible();
  const d = await dayOf(request, TODAY);
  expect(d.items.every((t) => (t as unknown as { state: string }).state !== "done")).toBe(true);

  // служба перезапускается: nginx отвечает своей страницей 502 — тоже «нет связи», а не «ошибка»
  await page.route("**/api/**", (r) => r.fulfill({ status: 502, contentType: "text/html", body: "<h1>502 Bad Gateway</h1>" }));
  await menu(page).getByRole("link", { name: "Мой день" }).tap();
  await expect(off).toBeVisible();
  await page.unroute("**/api/**");
  await off.getByRole("button", { name: "Повторить" }).tap();
  await expect(off).toHaveCount(0);
});

test("полоса Гермеса: работает, ждёт вас, ошибка; сводка дел в шторке", async ({ page, request }) => {
  await seed(request);
  await request.post("/api/dev/hermes/reset");
  const ev = async (...events: object[]) => { expect((await request.post("/api/hermes/events", { data: { events }, headers: { authorization: "Bearer e2e" } })).ok()).toBe(true); };
  await page.goto("/");
  const strip = page.getByTestId("hermes-strip");
  await expect(strip).toHaveCount(0); // дел нет — полосы нет
  await ev({ type: "hello" }, { type: "start", job: "tg1", source: "telegram", title: "прокси готовы" });
  await expect(strip).toContainText("Думает:");
  await expect(strip).toContainText("Разбирает сообщение «прокси готовы» из Telegram");
  await ev({ type: "start", job: "cr1", source: "schedule", title: "Утренний дайджест", cron_id: "j1" }, { type: "state", job: "tg1", state: "wait", what: "Предложил план на завтра" });
  await expect(strip).toContainText("Ждёт вас:");
  await expect(strip).toContainText("ещё 1");
  await strip.tap();
  await expect(sheet(page)).toHaveAttribute("aria-label", "Гермес сейчас");
  await expect(sheet(page).locator("[data-job]")).toHaveCount(2);
  await expect(sheet(page).locator('[data-job="tg1"]')).toContainText("ответьте в Telegram");
  await page.keyboard.press("Escape");
  await ev({ type: "end", job: "cr1", ok: true }, { type: "end", job: "tg1", ok: false, error: "задача уже закрыта" });
  await expect(strip).toContainText("Не смог");
  await strip.tap();
  await sheet(page).getByRole("button", { name: "Закрыть", exact: true }).last().tap();
});

test("значок на экране телефона: описание и картинки на месте, браузер готов установить", async ({ page, request }) => {
  await seed(request);
  await page.goto("/");
  const m = await page.evaluate(async () => {
    const r = await fetch(document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href);
    const d = await r.json();
    const size = async (src: string) => { const i = new Image(); i.src = src; await i.decode(); return `${i.naturalWidth}x${i.naturalHeight}`; };
    return { type: r.headers.get("content-type"), d, apple: await size(document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')!.href),
      icons: await Promise.all(d.icons.map(async (i: { src: string; sizes: string }) => [i.sizes, await size(i.src)])) };
  });
  expect(m.type).toContain("application/manifest+json");
  expect([m.d.name, m.d.display, m.d.start_url]).toEqual(["Task Hub", "standalone", "/"]);
  expect(m.apple).toBe("180x180");
  expect(m.icons.length).toBe(3);
  for (const [says, is] of m.icons) expect(is).toBe(says);
  const cdp = await page.context().newCDPSession(page);
  const app = await cdp.send("Page.getAppManifest");
  expect(app.errors).toEqual([]);
  const no = (await cdp.send("Page.getInstallabilityErrors")).installabilityErrors.map((e) => e.errorId);
  expect(no).toEqual([]);
});

test("телефон ↔ окно компьютера: адреса чата и меню телефона на компьютере ведут на свои страницы", async ({ page, request }) => {
  await seed(request);
  const t = await add(request, "Проверка окна", TODAY);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/hermes/task:${t.id}`);
  await expect(page).toHaveURL(new RegExp(`/task/${t.id}$`));
  await expect(page.locator(".nav")).toBeVisible();
  await expect(page.locator(".p-tabbar,.p-foot")).toHaveCount(0);
  await page.goto("/more");
  await expect(page).toHaveURL(/:\d+\/$/);
  await page.setViewportSize({ width: 390, height: 844 }); // окно сузили — сразу вид телефона
  await expect(menu(page)).toBeVisible();
  await expect(page.locator(".nav")).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".nav")).toBeVisible();
});
