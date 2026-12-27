// «Цепочки», «Шаблоны», типы задач и свои реестры на телефоне (1.9.5), 390×844, касания. Всё проходит тот же путь, что
// на компьютере; ошибочное касание возвращает «Отменить», «Назад» возвращает тот же отбор и то же место.
import { expect, test, type Page } from "@playwright/test";
import { choose, get, inDays, li, more, ruDay, sheet, tap, toast, undo } from "./touch";

let errs: string[] = [];
test.use({ actionTimeout: 10_000, contextOptions: { reducedMotion: "reduce" } }); // движение шторок проверяет phone.spec.ts
test.beforeEach(async ({ page, request }) => {
  errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await request.post("/api/dev/reset", { data: { demo: true } });
});
test.afterEach(() => expect(errs, errs.join("\n")).toEqual([]));

const h1 = (page: Page) => page.getByRole("heading", { level: 1 });
const shut = (page: Page) => expect(page.locator(".p-sheet")).toHaveCount(0);
const under = (page: Page) => page.locator(".p-bar small");
const go = (page: Page) => sheet(page).locator(".p-go").last();
const inSheet = (page: Page, name: string | RegExp) => sheet(page).getByRole("button", { name });
/** Из «Ещё» в раздел — как это делает человек. */
const enter = async (page: Page, name: string) => { await page.goto("/more"); await li(page, name).tap(); };

test("«Цепочки»: вкладки, шаги, аккаунты партии, название, новая задача, архив, своя по порядку", async ({ page, request }) => {
  const rows = page.locator("[data-chain] b"), steps = page.locator("[data-step]");
  await enter(page, "Цепочки");
  await expect(h1(page)).toHaveText("Цепочки");
  await expect(rows).toHaveText(["П-07", "П-06", "П-05", "Переезд Гермеса на новый VPS"]);
  await page.getByRole("tab", { name: /^Без шаблона/ }).tap();
  await expect(rows).toHaveText(["Переезд Гермеса на новый VPS"]);
  await page.getByRole("tab", { name: /^Партия/ }).tap();
  await expect(rows).toHaveText(["П-07", "П-06", "П-05"]);

  // шаги: готовый, текущий с чек-листом, ждущий; веха цели, которой служит партия
  await li(page, "П-06").tap();
  await expect(h1(page)).toContainText("П-06");
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(0)).toContainText("готово");
  await expect(steps.nth(3)).toContainText("0 из 1");
  await expect(steps.nth(4)).toContainText("ждёт шаг 4");
  await expect(page.locator(".p-dl")).toContainText("3 из 5");
  await expect(page.getByRole("link", { name: "веха «100 живых аккаунтов в работе»" })).toBeVisible();
  await page.getByRole("link", { name: "Открыть текущий шаг" }).tap();
  await expect(h1(page)).toHaveText("Отправить на прогрев");
  await tap(page, "Назад");
  await expect(h1(page)).toContainText("П-06");

  // записи партии: «Все» — реестр уже отобран, «Назад» — обратно в цепочку
  const acc = page.getByRole("region", { name: "Аккаунты" });
  await expect(acc.locator(".p-li")).toHaveCount(5);
  await acc.getByRole("link", { name: "Все" }).tap();
  await expect(under(page)).toHaveText("найдено 18 из 164");
  await expect(page.locator(".p-flt:not(.her)")).toContainText("Партия: П-06");
  await tap(page, "Назад");
  await expect(h1(page)).toContainText("П-06");

  // название и «Отменить»
  await more(page, "Переименовать");
  await expect(sheet(page).getByLabel("Название цепочки")).toHaveValue("П-06");
  await sheet(page).getByLabel("Название цепочки").fill("П-06, Telegram");
  await go(page).tap();
  await expect(h1(page)).toContainText("П-06, Telegram");
  await undo(page, "Переименовал");
  await expect(h1(page)).not.toContainText("Telegram");

  // задача в конец цепочки
  await more(page, "Добавить задачу в цепочку");
  await sheet(page).getByLabel("Найти задачу").fill("запасного");
  await expect(sheet(page).locator(".p-li")).toHaveCount(1);
  await sheet(page).locator(".p-li").tap();
  await expect(toast(page, "«Найти запасного прокси-провайдера» — последний шаг цепочки")).toBeVisible();
  await expect(steps).toHaveCount(6);
  await expect(steps.nth(5)).toContainText("Найти запасного прокси-провайдера");
  await undo(page, "последний шаг цепочки");
  await expect(steps).toHaveCount(5);

  // архив: из списка ушла, лежит на своей вкладке, возвращается
  await more(page, "В архив");
  await expect(under(page)).toContainText("Цепочка в архиве");
  await tap(page, "Назад");
  await expect(rows).toHaveText(["П-07", "П-05"]);
  await page.getByRole("tab", { name: /^Архив/ }).tap();
  await expect(rows).toHaveText(["П-06"]);
  await li(page, "П-06").tap();
  await tap(page, "Вернуть из архива");
  await expect(toast(page, "Цепочка вернулась из архива")).toBeVisible();
  await expect(page.getByRole("link", { name: "Открыть текущий шаг" })).toBeVisible();
  await tap(page, "Назад");
  await expect(page.getByRole("tab", { name: /^Архив/ })).toHaveCount(0);
  await expect(rows).toHaveCount(4);

  // своя цепочка: порядок — в каком отмечали, а не как в списке
  await tap(page, "Цепочка");
  await expect(go(page)).toBeDisabled();
  const box = (name: string) => sheet(page).getByRole("checkbox", { name });
  await box("Перенести реестр прокси из старой таблицы").tap();
  await box("Найти запасного прокси-провайдера").tap();
  await box("Настроить ночную копию базы на ПК").tap();
  await box("Найти запасного прокси-провайдера").tap(); // передумал — номера сдвинулись
  await expect(sheet(page).locator(".p-no")).toHaveCount(2);
  await sheet(page).getByLabel("Название").fill("Прокси: порядок");
  await inSheet(page, "Собрать из 2 задач").tap();
  await expect(page).toHaveURL(/\/chains\/\d+$/);
  await expect(h1(page)).toHaveText("Прокси: порядок");
  await expect(steps.locator(".t")).toHaveText(["Перенести реестр прокси из старой таблицы", "Настроить ночную копию базы на ПК"]);
  await tap(page, "Назад");
  await expect(rows).toHaveCount(5);
  expect((await get(request, "/api/chains")).some((c: { name: string }) => c.name === "Прокси: порядок")).toBe(true);
});

test("«Шаблоны»: шаг, порядок, новый шаг, запуск к вехе; новый шаблон и удаление", async ({ page, request }) => {
  const today = (await get(request, "/api/counts")).today as string;
  const names = page.locator(".p-steps .t"), four = ["Проверить пачку прокси ({N} шт.)", "Подготовить {N} аккаунтов", "Зарегистрировать {N} аккаунтов", "Отправить на прогрев"];
  await enter(page, "Шаблоны");
  await expect(li(page, "Партия").first()).toContainText("5 шагов · запускался 3 раза");
  await li(page, "Малая партия").tap();
  await expect(names).toHaveText(four);

  // шаг: день и сколько дней, связь с предыдущим
  await names.nth(3).tap();
  await expect(sheet(page)).toHaveAttribute("aria-label", "Шаг 4");
  await sheet(page).getByLabel("День от запуска").fill("2");
  await inSheet(page, /^Сколько дней, подпись, статья/).tap();
  await sheet(page).getByLabel("Сколько дней", { exact: true }).fill("3");
  await sheet(page).getByRole("switch", { name: /Ждёт предыдущий шаг/ }).tap();
  await inSheet(page, "Сохранить").tap();
  await expect(toast(page, "Сохранил шаг 4")).toBeVisible();
  const step = page.locator(".p-steps li").nth(3);
  await expect(step).toContainText("день 2–4, день");
  await undo(page, "Сохранил шаг 4");
  await expect(step).toContainText("день 1–5, день");

  // порядок: набранное сохраняется вместе с перестановкой
  await names.nth(3).tap();
  await expect(inSheet(page, "Ниже")).toBeDisabled();
  await sheet(page).getByLabel("Название").fill("Отправить на прогрев, 5 аккаунтов");
  await inSheet(page, "Выше").tap();
  await expect(names.nth(2)).toHaveText("Отправить на прогрев, 5 аккаунтов");
  await undo(page, "Шаг поднялся");
  await expect(names).toHaveText(four);

  // новый шаг: название подставит тип, день — последний день предыдущего
  await tap(page, "Добавить");
  await expect(sheet(page).getByLabel("День от запуска")).toHaveValue("5");
  await expect(inSheet(page, "Добавить")).toBeDisabled();
  await choose(page, "Тип задачи: подсказка и чек-лист", "Запуск постинга");
  await expect(sheet(page).getByLabel("Название")).toHaveAttribute("placeholder", "Запустить постинг");
  await inSheet(page, "Добавить").tap();
  await expect(names).toHaveCount(5);
  await expect(names.nth(4)).toHaveText("Запустить постинг");
  await names.nth(4).tap();
  await inSheet(page, "Удалить").tap();
  await expect(names).toHaveCount(4);
  await undo(page, "Шаг удалён");
  await expect(names).toHaveCount(5);

  // запуск: число, день, веха цели
  const day = inDays(today, 3);
  await tap(page, "Запустить на дату");
  await sheet(page).getByLabel("Сколько, {N}").fill("5");
  await sheet(page).getByLabel("Первый день").fill(day);
  await choose(page, "Веха цели", "Первый пост");
  await sheet(page).getByLabel("Название").fill("Проба провайдера");
  await expect(sheet(page).locator(".p-note")).toContainText("Прокси, Аккаунты, Регистрация — " + ruDay(day).slice(0, 5));
  await inSheet(page, "Запустить").tap();
  await expect(toast(page, "Запущено: Проба провайдера, 5 задач")).toBeVisible();
  await expect(h1(page)).toHaveText("Малая партия (тест провайдера) Проба провайдера");
  await expect(page.locator("[data-step] .t").first()).toHaveText("Проверить пачку прокси (5 шт.)");
  await expect(page.getByRole("link", { name: "веха «Первый пост»" })).toBeVisible();
  await undo(page, "Запущено");
  await expect(page.getByText("Цепочки нет")).toBeVisible();

  // новый шаблон, описание, удаление
  await enter(page, "Шаблоны");
  await tap(page, "Шаблон");
  await sheet(page).getByLabel("Название").fill("Контент на неделю");
  await inSheet(page, "Создать и добавить шаги").tap();
  await expect(page).toHaveURL(/\/templates\/\d+$/);
  await expect(names).toHaveText(["Первый шаг"]);
  await more(page, "Название и описание");
  await sheet(page).getByLabel("Описание").fill("По понедельникам");
  await inSheet(page, "Сохранить").tap();
  await expect(page.locator(".p-say")).toContainText("По понедельникам");
  await more(page, "Удалить шаблон");
  await expect(sheet(page)).toContainText("Запущенные по нему цепочки останутся");
  await inSheet(page, "Удалить").tap();
  await expect(page).toHaveURL(/\/templates$/);
  await expect(li(page, "Контент на неделю")).toHaveCount(0);
  await undo(page, "Шаблон «Контент на неделю» удалён");
  await expect(li(page, "Контент на неделю")).toBeVisible();
});

test("тип задачи: подсказка с версиями, чек-лист, свойства, новая задача этого типа, удаление", async ({ page, request }) => {
  await enter(page, "Шаблоны");
  await page.getByRole("tab", { name: /^Типы задач/ }).tap();
  await expect(page).toHaveURL(/\/types$/);
  await li(page, "Прогрев").tap();
  await expect(h1(page)).toHaveText("Прогрев");
  await expect(li(page, "Шаблон «Партия», шаг 4")).toContainText("3 запуска");

  // подсказка: новая версия, старая — в истории
  await tap(page, /^Изменить$/);
  const was = await sheet(page).getByLabel("Подсказка").inputValue();
  await sheet(page).getByLabel("Подсказка").fill(was + "\nСтоп: не больше 20 действий в день");
  await inSheet(page, "Сохранить версию 2").tap();
  await shut(page);
  await expect(page.getByText("версия 2", { exact: true })).toBeVisible();
  await expect(page.locator(".p-hint .stop, .p-hint .red").first()).toContainText("не больше 20 действий в день");
  await tap(page, /^Изменить$/);
  await inSheet(page, "История версий").tap();
  await expect(sheet(page).locator("section")).toHaveCount(2);
  await expect(sheet(page).locator("section").first()).toContainText("версия 2, сейчас");
  await sheet(page).getByRole("button", { name: "Закрыть" }).tap();
  await shut(page);

  // чек-лист: пункт с оценкой и «может Гермес», правка, удаление
  await tap(page, "Добавить");
  await sheet(page).getByLabel("Текст").fill("Сверить лимиты");
  await sheet(page).getByLabel("Оценка").fill("как получится");
  await expect(inSheet(page, "Добавить")).toBeDisabled();
  await sheet(page).getByLabel("Оценка").fill("10 мин");
  await sheet(page).getByRole("switch", { name: /Может Гермес/ }).tap();
  await inSheet(page, "Добавить").tap();
  await expect(li(page, "Сверить лимиты")).toContainText("10 мин · может Гермес");
  await li(page, "Сверить лимиты").tap();
  await inSheet(page, "Удалить пункт").tap();
  await expect(li(page, "Сверить лимиты")).toHaveCount(0);
  await undo(page, "Пункт удалён");
  await expect(li(page, "Сверить лимиты")).toBeVisible();

  // свойства
  await tap(page, "Изменить название, оценку и часть дня");
  await sheet(page).getByLabel("Название типа").fill("Прогрев аккаунтов");
  await sheet(page).getByLabel("Оценка").fill("1,5 ч");
  await choose(page, "Часть дня", "Вечер");
  await inSheet(page, "Сохранить").tap();
  await expect(h1(page)).toHaveText("Прогрев аккаунтов");
  await expect(page.locator(".p-dl").first()).toContainText("1 ч 30 мин");
  await expect(page.locator(".p-dl").first()).toContainText("вечер");

  // новая задача этого типа: тип уже выбран, название — из типа
  await tap(page, "Новая задача этого типа");
  await expect(sheet(page)).toHaveAttribute("aria-label", "Новая задача");
  await expect(sheet(page).getByText("Прогрев аккаунтов").first()).toBeVisible();
  await go(page).tap();
  await shut(page);
  const id = Number(page.url().match(/\/types\/(\d+)/)![1]);
  await expect.poll(async () => (await get(request, "/api/types")).find((t: { id: number }) => t.id === id).single_tasks).toBe(1);

  // удаление возвращается одной кнопкой
  await tap(page, "Изменить название, оценку и часть дня");
  await inSheet(page, "Удалить тип").tap();
  await inSheet(page, "Удалить").tap();
  await expect(page).toHaveURL(/\/types$/);
  await expect(li(page, "Прогрев аккаунтов")).toHaveCount(0);
  await undo(page, "Тип «Прогрев аккаунтов» удалён");
  await expect(li(page, "Прогрев аккаунтов")).toBeVisible();

  // новый тип — тем же окном, что и шаблон
  await tap(page, "Шаблон");
  await inSheet(page, "Тип задачи").tap();
  await sheet(page).getByLabel("Название").fill("Сверка расходов");
  await inSheet(page, "Создать").tap();
  await expect(h1(page)).toHaveText("Сверка расходов");
  await expect(page.getByText("Подсказки нет.")).toBeVisible();
});

test("реестр: поиск, фильтр, вкладка, «Назад» помнит место, запись, выбор нескольких, доска", async ({ page }) => {
  const rows = page.locator("main .p-li[data-id]"), flt = page.locator(".p-flt:not(.her)");
  await enter(page, "Аккаунты");
  await expect(under(page)).toHaveText("164 записи");
  await expect(rows).toHaveCount(50);
  await tap(page, "Показать ещё 100");
  await expect(rows).toHaveCount(150);

  // поиск; «Назад» из записи — тот же поиск
  const find = page.getByLabel("Поиск по записям");
  await find.fill("acc-070");
  await expect(rows).toHaveCount(9);
  await rows.filter({ hasText: "acc-0707" }).tap();
  await expect(h1(page)).toHaveText("acc-0707");
  await tap(page, "Назад");
  await expect(find).toHaveValue("acc-070");
  await expect(rows).toHaveCount(9);
  await tap(page, "Очистить поиск");
  await expect(under(page)).toHaveText("164 записи");

  // фильтр меняет список сразу, кнопка говорит, сколько нашлось
  await tap(page, "Фильтр");
  await inSheet(page, "прогрев").tap();
  await expect(inSheet(page, "Показать 17")).toBeVisible();
  await inSheet(page, /^готов$/).tap();
  await expect(inSheet(page, "Показать 28")).toBeVisible();
  await choose(page, "Группировать", "Статус");
  await inSheet(page, "Показать 28").tap();
  await expect(under(page)).toHaveText("найдено 28 из 164");
  await expect(flt).toContainText("Статус: ");
  await expect(page.locator("main .p-gh")).toHaveText([/^готов\s*11$/, /^прогрев\s*17$/]);

  // отбор — вкладкой; она остаётся в реестре, убрать можно в меню
  await tap(page, "Фильтр, условий: 1");
  await inSheet(page, "Сохранить вкладкой").tap();
  await sheet(page).getByLabel("Сохранить вкладкой").fill("Скоро в работу");
  await go(page).tap();
  await shut(page);
  await expect(page.getByRole("tab", { name: "Скоро в работу 28" })).toHaveAttribute("aria-selected", "true");
  await expect(flt).toHaveCount(0);
  await expect(rows).toHaveCount(28);
  await tap(page, "Действия с реестром");
  await sheet(page).locator(".p-li").filter({ hasText: "Убрать вкладку «Скоро в работу»" }).tap();
  await expect(toast(page, "Вкладка «Скоро в работу» убрана")).toBeVisible();
  await expect(page.getByRole("tab", { name: /^Скоро в работу/ })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^Все/ })).toHaveAttribute("aria-selected", "true");

  // запись: статус в одно касание, правка, удаление
  await page.getByRole("tab", { name: /^Бан/ }).tap();
  await expect(rows).toHaveCount(4);
  const name = (await rows.first().locator("b").textContent())!;
  await rows.first().tap();
  await tap(page, "Сменить статус");
  await sheet(page).locator(".p-li").filter({ hasText: "пересоздать" }).tap();
  await expect(page.getByRole("button", { name: "Статус: пересоздать. Сменить" })).toBeVisible();
  await undo(page, "Статус: пересоздать");
  await expect(page.getByRole("button", { name: "Статус: бан. Сменить" })).toBeVisible();
  await tap(page, "Изменить");
  await sheet(page).getByLabel("Почта").fill("new@mail.example");
  await choose(page, "Партия", "П-07");
  await inSheet(page, "Сохранить").tap();
  await expect(toast(page, "Сохранено")).toBeVisible();
  await expect(page.locator(".p-dl")).toContainText("new@mail.example");
  await expect(page.locator(".p-dl").getByRole("link", { name: "П-07, 1 из 5" })).toBeVisible();
  await tap(page, "Удалить запись");
  await inSheet(page, "Удалить").tap();
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("tab", { name: /^Бан/ })).toHaveAttribute("aria-selected", "true");
  await undo(page, `Удалено: «${name}»`);
  await expect(rows).toHaveCount(4);

  // выбор нескольких: статус всем сразу и обратно
  await tap(page, "Действия с реестром");
  await sheet(page).locator(".p-li").filter({ hasText: "Выбрать несколько" }).tap();
  await expect(h1(page)).toHaveText("Выбрано 0");
  const boxes = page.locator("main").getByRole("checkbox");
  await expect(boxes).toHaveCount(4);
  await expect(page.locator(".p-foot").getByRole("button", { name: "Статус" })).toBeDisabled();
  for (const i of [0, 1, 2]) await boxes.nth(i).tap();
  await expect(h1(page)).toHaveText("Выбрано 3");
  await page.locator(".p-foot").getByRole("button", { name: "Статус" }).tap();
  await expect(sheet(page)).toHaveAttribute("aria-label", "Статус у 3 записей");
  await sheet(page).locator(".p-li").filter({ hasText: /^готов$/ }).tap();
  await expect(toast(page, "Изменено 3 записи: статус — готов")).toBeVisible();
  await expect(h1(page)).toHaveText("Аккаунты");
  await expect(rows).toHaveCount(1);
  await undo(page, "Изменено 3 записи");
  await expect(rows).toHaveCount(4);

  // доска: тот же отбор, перенос кнопкой; «Показать списком» возвращает вкладку
  await page.getByRole("tab", { name: /^На прогреве/ }).tap();
  await expect(rows).toHaveCount(17);
  await page.getByRole("link", { name: "Показать доской" }).tap();
  await expect(page).toHaveURL(/\/board$/);
  await expect(flt).toContainText("вкладка «На прогреве»");
  const warm = page.locator('[data-col="прогрев"] .p-card'), ready = page.locator('[data-col="готов"] .p-card');
  await expect(page.locator('[data-col="прогрев"] h2')).toContainText("17");
  const card = (await warm.first().locator("b").textContent())!;
  await tap(page, `Перенести ${card} в другую колонку`);
  await sheet(page).locator(".p-li").filter({ hasText: /^готов$/ }).tap();
  await expect(toast(page, `«${card}» → готов`)).toBeVisible();
  await expect(warm.filter({ hasText: card })).toHaveCount(0);
  await undo(page, `«${card}» → готов`);
  await expect(warm.filter({ hasText: card })).toHaveCount(1);
  await expect(ready).toHaveCount(0);
  await page.getByRole("link", { name: "Показать списком" }).tap();
  await expect(page.getByRole("tab", { name: /^На прогреве/ })).toHaveAttribute("aria-selected", "true");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/more$/);
});

test("свой реестр: поля, значения списка, порядок пальцем, запись, импорт списком и файлом, удаление", async ({ page, request }) => {
  await enter(page, "Новый реестр");
  await expect(page.getByRole("button", { name: "Создать реестр" })).toBeDisabled();
  await page.getByLabel("Название").fill("SIM-карты");
  // первое поле — название записи; оно и ключ импорта
  await li(page, "Название").tap();
  await sheet(page).getByLabel("Название").fill("Номер");
  await sheet(page).getByRole("switch", { name: /Уникальное/ }).tap();
  await go(page).tap();
  await tap(page, "Поле");
  await sheet(page).getByLabel("Название").fill("Оператор");
  await choose(page, "Тип поля", "Список-статус");
  for (const v of ["МТС", "Билайн", "мтс"]) { await sheet(page).getByLabel("Новое значение").fill(v); await inSheet(page, "Добавить").first().tap(); }
  await expect(sheet(page).locator(".p-vals li")).toHaveCount(4); // «новый» и «готов» стоят сразу, повтор не добавился
  for (const v of ["новый", "готов"]) await inSheet(page, `Убрать «${v}»`).tap();
  await sheet(page).getByRole("button", { name: /^МТС, цвет/ }).tap();
  await sheet(page).locator(".p-li").filter({ hasText: "красный" }).tap();
  await expect(sheet(page).getByRole("button", { name: "МТС, цвет красный" })).toBeVisible();
  await inSheet(page, "Добавить поле").tap();
  await tap(page, "Поле");
  await sheet(page).getByLabel("Название").fill("Баланс");
  await choose(page, "Тип поля", "Деньги");
  await inSheet(page, "Добавить поле").tap();
  await expect(page.locator("main .p-li[aria-haspopup]")).toHaveText([/^Номер/, /^Оператор/, /^Баланс/]);
  await tap(page, "Создать реестр");
  await expect(toast(page, "Реестр «SIM-карты» создан")).toBeVisible();
  await expect(page).toHaveURL(/\/r\/\d+$/);
  const id = Number(page.url().match(/\/r\/(\d+)/)![1]);
  await expect(page.getByText("Записей пока нет")).toBeVisible();

  // запись: деньги с пробелом понимает сервер
  await tap(page, "Добавить запись");
  await expect(inSheet(page, "Добавить")).toBeDisabled();
  await sheet(page).getByLabel("Номер").fill("+7 900 000-00-01");
  await choose(page, "Оператор", "Билайн");
  await sheet(page).getByLabel("Баланс, ₽").fill("1 290,50");
  await inSheet(page, "Добавить").tap();
  await expect(li(page, "+7 900 000-00-01")).toContainText("Билайн");
  await expect(li(page, "+7 900 000-00-01")).toContainText(/1.290,5/);

  // порядок полей: пальцем за точки и стрелками, «Отменить» возвращает
  await tap(page, "Действия с реестром");
  await sheet(page).locator(".p-li").filter({ hasText: "Поля реестра" }).tap();
  const fields = page.locator(".p-fld b");
  await expect(fields).toHaveText(["Номер", "Оператор", "Баланс"]);
  const grip = (n: string) => page.getByRole("button", { name: `Переставить поле «${n}»` });
  const box = async (n: string) => { const b = (await grip(n).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const from = await box("Баланс"), to = await box("Оператор");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y - 4, { steps: 4 });
  await expect(page.locator(".p-fld.drag")).toHaveCount(1);
  await page.mouse.up();
  await expect(toast(page, "Порядок сохранён")).toBeVisible();
  await expect(fields).toHaveText(["Номер", "Баланс", "Оператор"]);
  await expect(page.locator(".p-fld.drag")).toHaveCount(0);
  await undo(page, "Порядок сохранён");
  await expect(fields).toHaveText(["Номер", "Оператор", "Баланс"]);
  await grip("Баланс").press("ArrowUp");
  await expect(fields).toHaveText(["Номер", "Баланс", "Оператор"]);

  // «Ниже» в шторке поля сохраняет и набранное
  await page.getByRole("button", { name: /^Баланс / }).tap();
  await sheet(page).getByLabel("Название").fill("Остаток");
  await inSheet(page, "Ниже").tap();
  await expect(toast(page, "Порядок сохранён").last()).toBeVisible();
  await expect(fields).toHaveText(["Номер", "Оператор", "Остаток"]);
  await page.getByRole("button", { name: /^Остаток / }).tap();
  await sheet(page).getByLabel("Название").fill("");
  await expect(inSheet(page, "Выше")).toBeDisabled(); // без названия сохранять нечего
  await sheet(page).getByLabel("Название").fill("Баланс");
  await inSheet(page, "Выше").tap();
  await expect(fields).toHaveText(["Номер", "Баланс", "Оператор"]);

  // поле: скрыть в списке, удалить и вернуть
  await page.getByRole("button", { name: /^Баланс / }).tap();
  await sheet(page).getByRole("switch", { name: /Показывать в списке/ }).tap();
  await inSheet(page, "Сохранить").tap();
  await expect(page.locator(".p-fld").nth(1)).toContainText("скрыто в списке");
  await page.getByRole("button", { name: /^Баланс / }).tap();
  await inSheet(page, "Удалить").tap();
  await expect(sheet(page)).toContainText("Его значения пропадут во всех записях");
  await inSheet(page, "Удалить").tap();
  await expect(fields).toHaveText(["Номер", "Оператор"]);
  await undo(page, "Поле «Баланс» удалено");
  await expect(fields).toHaveCount(3);
  await tap(page, "Назад");

  // импорт списком: одна строка — одна запись, лишнего вопроса о колонках нет
  const open = async () => { await tap(page, "Действия с реестром"); await sheet(page).locator(".p-li").filter({ hasText: "Импорт CSV" }).tap(); };
  await open();
  await tap(page, "Вставить список");
  await page.getByLabel("Список для импорта").fill("+7 900 000-00-02\n+7 900 000-00-03");
  await tap(page, "Загрузить 2 строки");
  await expect(toast(page, "Импорт: 2 новых")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
  await expect(under(page)).toHaveText("3 записи");

  // файлом: номер уже есть — запись обновилась; непонятное значение — строка пропущена с причиной
  await open();
  await page.locator('input[type="file"]').setInputFiles({ name: "sim.csv", mimeType: "text/csv", buffer: Buffer.from("Номер;Кто;Лишнее\n+7 900 000-00-02;МТС;x\n+7 900 000-00-04;Мегафон;y\n+7 900 000-00-05;Билайн;z\n") });
  await expect(page.getByRole("button", { name: "Поле для «Номер»: Номер" })).toBeVisible();
  await tap(page, "Поле для «Кто»: не загружать");
  await sheet(page).locator(".p-li").filter({ hasText: "Оператор" }).tap();
  await expect(page.locator("main .p-note")).toContainText("Если номер уже есть в реестре, запись обновится");
  await tap(page, "Загрузить 3 строки");
  await expect(page.getByText("Добавлено 1, обновлено 1, пропущено 1.")).toBeVisible();
  await expect(page.locator(".p-hist")).toHaveCount(1);
  await expect(page.locator(".p-hist")).toContainText("Мегафон");
  await tap(page, "К списку");
  await expect(under(page)).toHaveText("4 записи");
  await expect(li(page, "+7 900 000-00-02")).toContainText("МТС");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/more$/); // «Поля» и «Импорт» в историю не наслоились

  // удаление реестра: вопрос говорит, что уйдёт; «Отменить» возвращает всё
  await page.goto(`/r/${id}/fields`);
  await tap(page, "Удалить реестр");
  await expect(sheet(page)).toContainText("Удалятся 4 записи, поля и вкладки");
  await inSheet(page, "Удалить").tap();
  await expect(page).toHaveURL(/\/more$/);
  await expect(li(page, "SIM-карты")).toHaveCount(0);
  await undo(page, "Реестр «SIM-карты» удалён");
  await expect(li(page, "SIM-карты")).toBeVisible();
  expect((await get(request, `/api/registries/${id}`)).count).toBe(4);
});


