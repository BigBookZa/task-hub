// Разделы из «Ещё» на телефоне (1.9.2): «Оплаты» и «Цели», 390×844, касания. Платёж, баланс сервиса, цель и веха проходят
// тот же путь, что на компьютере; ошибочное касание возвращает «Отменить», «Назад» не ведёт в уже отправленную форму.
import { expect, test, type Page } from "@playwright/test";
import { choose, get, inDays, li, menu, more, ruDay, sheet, tap, toast, undo, wallet } from "./touch";

let errs: string[] = [];
test.use({ actionTimeout: 10_000, contextOptions: { reducedMotion: "reduce" } }); // движение шторок проверяет phone.spec.ts
test.beforeEach(({ page }) => { errs = []; page.on("pageerror", (e) => errs.push(e.message)); });
test.afterEach(() => expect(errs, errs.join("\n")).toEqual([]));

const h1 = (page: Page) => page.getByRole("heading", { level: 1 });
const big = (page: Page) => page.locator(".p-bigv").first();
/** Число в поле: пробел между тысячами — неразрывный. */
const num = (s: string) => s.replace(/ /g, String.fromCharCode(160));
const shut = (page: Page) => expect(page.locator(".p-sheet")).toHaveCount(0);

test("«Оплаты»: по срокам, «Оплачено» и «Отменить», новая оплата, правка, история, удаление", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const today = (await get(request, "/api/counts")).today as string;
  const reg = await get(request, `/api/registries/${(await get(request, "/api/registries")).items.find((r: { name: string }) => r.name === "Оплаты").id}`);
  const rem = async (title: string) => {
    const { rows } = await get(request, `/api/registries/${reg.id}/records`);
    return rows.find((r: { title: string }) => r.title === title)?.data[String(reg.pay.reminder)];
  };
  await page.goto("/more");
  const open = () => page.locator("main").getByRole("link", { name: /Оплаты/ }).tap();
  await open();
  await expect(h1(page)).toHaveText("Оплаты");
  await expect(page.locator(".p-bar small")).toHaveText("в месяц 13 180 ₽");
  await expect(page.locator(".p-gh").first()).toContainText("Ближайшие 7 дней");
  await expect(page.locator(".p-gh").first()).toContainText("4 780 ₽");
  expect(await page.locator("main .p-li[data-id] b").allTextContents()).toEqual(["VPS · Ubuntu 24.04", "MobileProxy", "Proxy-Seller", "Антидетект", "Elysium · модели Гермеса", "SMS-активации"]);

  // «Оплачено»: дата уехала на месяц, строка — в «Дальше»; «Отменить» возвращает
  const was = (await rem("VPS · Ubuntu 24.04")).date;
  const paid = page.getByRole("button", { name: "Оплачено: VPS · Ubuntu 24.04" });
  await paid.tap();
  await expect(toast(page, /Оплачено: «VPS · Ubuntu 24\.04», следующий \d\d\.\d\d/)).toBeVisible();
  await expect(paid).toHaveCount(0);
  expect((await rem("VPS · Ubuntu 24.04")).date > inDays(was, 25)).toBe(true);
  await undo(page, "Оплачено: «VPS");
  await expect(paid).toBeVisible();
  expect((await rem("VPS · Ubuntu 24.04")).date).toBe(was);

  // «История оплат»: отменённой оплаты в ней нет; вкладки не копятся в «Назад»
  await page.getByRole("tab", { name: "История оплат" }).tap();
  await expect(page).toHaveURL(/\?tab=log$/);
  await expect(li(page, "VPS · Ubuntu 24.04")).toHaveCount(2);
  await expect(li(page, "отметил Гермес из Telegram")).toContainText("1 290 ₽");
  await page.reload();
  await expect(page.getByRole("tab", { name: "История оплат" })).toHaveAttribute("aria-selected", "true");
  await page.goto("/more");
  await open();
  await page.getByRole("tab", { name: "История оплат" }).tap();
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/more$/);
  await open();

  // новая оплата: период, дата, свой срок напоминания, без задачи
  await tap(page, "Запись");
  const s = sheet(page);
  await expect(s).toHaveAttribute("aria-label", "Новая оплата");
  await expect(s.getByLabel("Сервис")).toBeFocused();
  await expect(s.getByRole("button", { name: "Добавить" })).toBeDisabled();
  await s.getByLabel("Сервис").fill("Домен");
  await s.getByLabel("Сумма, ₽").fill("1 100");
  await choose(page, "Период", "каждый год");
  await s.getByLabel("Следующий платёж").fill(inDays(today, 40));
  await s.getByRole("button", { name: "другой срок" }).tap();
  await sheet(page).getByRole("button", { name: "за 14 дней" }).tap();
  await expect(page.locator(".p-sheet")).toHaveCount(1);
  await expect(s.getByRole("button", { name: "за 14 дней" })).toHaveAttribute("aria-pressed", "true");
  await s.getByRole("switch", { name: "Ставить задачу «Оплатить»" }).tap();
  await s.getByRole("button", { name: "Добавить" }).tap();
  await expect(toast(page, "Добавлено: «Домен»")).toBeVisible();
  await shut(page);
  await expect(li(page, "Домен")).toContainText("раз в год");
  await expect(li(page, "Домен")).toContainText("1 100 ₽");
  expect(await rem("Домен")).toMatchObject({ date: inDays(today, 40), repeat: "year", remind: 14, task: false });

  // карточка: сумма с копейками и «Отменить», описание, «Оплачено сегодня»
  await li(page, "Домен").tap();
  await expect(h1(page)).toHaveText("Домен");
  await expect(menu(page)).toBeHidden();
  await expect(page.locator(".p-dl")).toContainText(ruDay(inDays(today, 40)));
  await expect(page.locator(".p-dl")).toContainText("каждый год");
  await tap(page, "Сумма, дата и напоминание");
  await expect(s.getByLabel("Сумма, ₽")).toHaveValue(num("1 100"));
  await s.getByLabel("Сумма, ₽").fill("1 250,50");
  await s.getByRole("button", { name: "Сохранить" }).tap();
  await expect(big(page)).toHaveText("1 250,5 ₽");
  await undo(page, "Сохранено");
  await expect(big(page)).toHaveText("1 100 ₽");
  await more(page, "Название и описание");
  await s.getByLabel("Описание").fill("serv.host, продление раз в год");
  await s.getByRole("button", { name: "Сохранить" }).tap();
  await expect(page.locator(".p-hd p")).toHaveText("serv.host, продление раз в год");
  await expect(page.getByText("Оплат ещё не отмечали.")).toBeVisible();
  await tap(page, "Оплачено сегодня");
  await expect(toast(page, "Оплачено: «Домен»")).toBeVisible();
  await expect(page.locator(".p-hist").first()).toContainText("1 100 ₽");
  await tap(page, "История изменений");
  await expect(page.locator(".p-hist").filter({ hasText: "Оплачено: «Домен»" })).toBeVisible();

  // удаление — назад в список, «Отменить» возвращает
  await more(page, "Удалить запись");
  await expect(page).toHaveURL(new RegExp(`/r/${reg.id}$`));
  await expect(li(page, "Домен")).toHaveCount(0);
  await undo(page, "Удалено: «Домен»");
  await expect(li(page, "Домен")).toBeVisible();

  // поля реестра, задача из записи, ссылка на удалённую запись
  await page.getByRole("link", { name: "Поля реестра" }).tap();
  await expect(page).toHaveURL(new RegExp(`/r/${reg.id}/fields$`));
  await tap(page, "Назад");
  await expect(li(page, "Домен")).toBeVisible();
  await page.goto(`/r/${reg.id}?rec=999999`);
  await expect(page.getByRole("heading", { name: "Записи нет" })).toBeVisible();
  await page.getByRole("link", { name: "К оплатам" }).tap();
  await expect(li(page, "Домен")).toBeVisible();
});

test("балансы в «Оплатах»: следить с ключом → ниже порога → пополнение → не следить; баланс вручную", async ({ page, request }) => {
  const KEY = "sk-e2e-SECRETVALUE-9876wxyz";
  await request.post("/api/dev/reset", { data: { demo: false } });
  const reg = await (await request.post("/api/registries/template", { data: { key: "payments" } })).json();
  const w = await wallet();
  try {
    // пусто → первая запись сразу со слежением: за шторкой оплаты — шторка баланса
    await page.goto(`/r/${reg.id}`);
    await expect(page.locator(".p-empty")).toBeVisible();
    await tap(page, "Добавить запись");
    const s = sheet(page);
    await s.getByLabel("Сервис").fill("Тест-сервис");
    await s.getByRole("switch", { name: "Следить за балансом" }).tap();
    await s.getByRole("button", { name: "Добавить" }).tap();
    await expect(s).toHaveAttribute("aria-label", "Следить за балансом");
    await choose(page, "Подключение", "Свой сервис");
    await s.getByLabel("Адрес проверки баланса").fill(w.url);
    await s.getByLabel("Поле ответа").fill("wallet.rub");
    await s.getByLabel("Единица").fill("₽");
    await s.getByLabel("Ключ API").fill(KEY);
    await s.getByLabel("Порог, ₽").fill("500");
    await s.getByRole("button", { name: "Сохранить и проверить" }).tap();
    await expect(toast(page, "«Тест-сервис»: 312 ₽")).toBeVisible();
    expect(w.state.auth.at(-1)).toBe(`Bearer ${KEY}`);
    await shut(page);

    // список, «Балансы», карточка: ниже порога, ключ виден только хвостом
    await expect(li(page, "Тест-сервис")).toContainText("ниже порога 500 ₽");
    await expect(li(page, "Тест-сервис").locator(".r.red")).toHaveText("312 ₽");
    await page.getByRole("tab", { name: /Балансы/ }).tap();
    await expect(li(page, "Тест-сервис").locator(".chip.red")).toHaveText("ниже порога");
    await tap(page, "Проверить сейчас");
    await expect(toast(page, "Проверено: 1 баланс")).toBeVisible();
    await li(page, "Тест-сервис").tap();
    await expect(big(page)).toHaveText("312 ₽");
    await expect(page.locator(".p-dl")).toContainText("задан, …wxyz");
    await expect(li(page, "Пополнить «Тест-сервис»")).toContainText("сегодня");
    expect(await page.content()).not.toContain("SECRETVALUE");

    // пополнили: задача закрыта, в истории — на сколько
    w.state.rub = 2312;
    await tap(page, "Проверить");
    await expect(toast(page, "«Тест-сервис»: 2 312 ₽")).toBeVisible();
    await expect(big(page)).toHaveText("2 312 ₽");
    await expect(page.locator(".p-hist").first()).toContainText("Пополнено");
    await expect(page.locator(".p-hist").first()).toContainText("+2 000 ₽");
    await expect(li(page, "Пополнить «Тест-сервис»")).toHaveCount(0);
    expect((await get(request, "/api/tasks?q=" + encodeURIComponent("Пополнить")))[0].state).toBe("done");

    // ключ в форму не возвращается; «Не следить» — и это снова обычная оплата
    await tap(page, "Ключ, порог и подключение");
    await expect(s.getByLabel("Ключ API")).toHaveValue("");
    await expect(s.getByLabel("Ключ API")).toHaveAttribute("placeholder", /…wxyz/);
    await expect(s.getByLabel("Ключ API")).toHaveAttribute("type", "password");
    expect(await page.content()).not.toContain("SECRETVALUE");
    await s.getByRole("button", { name: "Не следить" }).tap();
    await expect(toast(page, "баланс больше не проверяется")).toBeVisible();
    await expect(page.getByRole("button", { name: "Оплачено сегодня" })).toBeVisible();
    await expect(big(page)).toHaveText("Без суммы");

    // вручную: без ключа, «Вписать баланс»
    await more(page, "Следить за балансом");
    await choose(page, "Подключение", "Вручную");
    await s.getByLabel("Баланс сейчас").fill("4 860");
    await s.getByLabel("Единица").fill("кредиты");
    await s.getByLabel("Порог, кредиты").fill("1000");
    await s.getByRole("button", { name: "Сохранить" }).tap();
    await expect(big(page)).toHaveText("4 860 кр.");
    await expect(page.locator(".p-dl")).toContainText("вписываете сами");
    await tap(page, "Вписать баланс");
    await expect(s.getByLabel("Баланс сейчас")).toHaveValue("4860");
    await s.getByLabel("Баланс сейчас").fill("900");
    await s.getByRole("button", { name: "Сохранить" }).tap();
    await expect(big(page)).toHaveText("900 кр.");
    await expect(page.locator(".chip.red").first()).toHaveText("ниже порога");
    await tap(page, "Назад");
    await expect(page.getByRole("tab", { name: /Балансы/ })).toHaveAttribute("aria-selected", "true"); // вернулись на ту же вкладку
    await expect(page.getByText("Эти балансы вписываете вы")).toBeVisible();
  } finally { await w.close(); }
});

test("«Цели»: значение, карточка Гермеса, вехи, правила, главная, закрыть и вернуть, удалить", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const today = (await get(request, "/api/counts")).today as string;
  const all = (await get(request, "/api/goals")).goals as { id: number; kind: string; name: string }[];
  const id = all.find((g) => g.kind === "accum")!.id;
  const first = async () => (await get(request, `/api/goals/${id}`)).milestones[0] as { name: string; day: string };
  await page.goto("/more");
  await page.locator("main").getByRole("link", { name: /Цели/ }).tap();
  const goals = page.locator(".p-gl"), ms = page.locator("[data-ms]");
  await expect(goals).toHaveCount(4);
  await expect(goals.first()).toContainText("главная · до");
  await goals.filter({ hasText: "Машина за 5 млн" }).tap();
  await expect(h1(page)).toHaveText("Машина за 5 млн");
  await expect(page.getByTestId("goal-signal")).toContainText("Отстаём на 18 дней");

  // «Внести значение»: прибавить и отменить; пустым не отправить
  const s = sheet(page);
  await tap(page, "Внести значение");
  await expect(s.getByLabel("Новое значение")).toBeFocused();
  await expect(s.getByRole("button", { name: "Прибавить" })).toBeDisabled();
  await s.getByLabel("Новое значение").fill("80 000");
  await s.getByRole("button", { name: "Прибавить" }).tap();
  await expect(big(page)).toContainText("230 000 ₽");
  await undo(page, "Прибавил 80 000");
  await expect(big(page)).toContainText("150 000 ₽");

  // карточка Гермеса: «Подтвердить» двигает веху
  const was = await first();
  await tap(page, "Подтвердить");
  await expect(page.getByRole("button", { name: "Подтвердить" })).toHaveCount(0);
  const now = await first();
  expect(now.day > was.day).toBe(true);
  await expect(ms.first()).toContainText(ruDay(now.day));

  // веха: правка и «Отменить», новая веха по реестру с привязкой
  await ms.first().getByRole("link", { name: was.name }).tap();
  await expect(page).toHaveURL(new RegExp(`/goals/${id}/m/\\d+$`));
  await expect(page.getByLabel("Название")).toHaveValue(was.name);
  await page.getByLabel("Название").fill("120 живых аккаунтов");
  await page.getByLabel("Дата вехи").fill(inDays(today, 70));
  await tap(page, "Сохранить");
  await expect(page).toHaveURL(new RegExp(`/goals/${id}$`));
  await expect(ms.first()).toContainText("120 живых аккаунтов");
  await expect(ms.first()).toContainText(ruDay(inDays(today, 70)));
  await undo(page, "Веха «120 живых аккаунтов» сохранена");
  await expect(ms.first()).toContainText(was.name);
  await page.getByRole("link", { name: "Добавить", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Добавить веху" })).toBeDisabled();
  await page.getByLabel("Название").fill("Первые тридцать");
  await page.getByLabel("Дата вехи").fill(inDays(today, 20));
  await page.getByRole("group", { name: "Чем меряем" }).getByRole("button", { name: "По реестру" }).tap();
  await choose(page, "Реестр", "Аккаунты");
  await page.getByLabel("Записей").fill("30");
  await tap(page, "Привязать");
  await sheet(page).getByLabel("Найти цепочку или задачу").fill("П-0");
  const link = sheet(page).locator(".p-li").first(), chain = (await link.locator("b").textContent())!;
  await link.tap();
  await expect(li(page, chain).getByRole("button", { name: `Отвязать: ${chain}` })).toBeVisible();
  await tap(page, "Добавить веху");
  await expect(toast(page, "Веха «Первые тридцать» добавлена")).toBeVisible();
  const added = ms.filter({ hasText: "Первые тридцать" });
  await expect(added).toContainText(ruDay(inDays(today, 20)));
  await expect(added.locator(".chip")).toContainText(chain);
  await added.getByRole("link", { name: "Первые тридцать" }).tap();
  await tap(page, "Удалить веху");
  await expect(page).toHaveURL(new RegExp(`/goals/${id}$`));
  await expect(added).toHaveCount(0);

  // правила расчёта
  await tap(page, /^Правила расчёта/);
  await page.locator("main").getByRole("button", { name: "Изменить", exact: true }).tap();
  await s.locator("textarea").fill("Партия раз в неделю\nВыживает 80%");
  await s.getByRole("button", { name: "Сохранить" }).tap();
  await expect(toast(page, "Правила сохранены")).toBeVisible();
  await expect(page.locator("main .p-in li")).toHaveText(["Партия раз в неделю", "Выживает 80%"]);

  // закрыть → «Закрытые цели» → вернуть в работу
  await more(page, "Закрыть: не достигнута");
  await expect(page).toHaveURL(/\/goals$/);
  await expect(goals).toHaveCount(3);
  await tap(page, "Закрытые цели, 1");
  await li(page, "Машина за 5 млн").tap();
  await expect(page.getByTestId("goal-signal")).toHaveText("Цель закрыта: не достигнута.");
  await expect(page.getByRole("link", { name: "Добавить", exact: true })).toHaveCount(0);
  await tap(page, "Вернуть в работу");
  await expect(page.getByTestId("goal-signal")).toContainText("Отстаём");
  // удалить: с вопросом, «Не удалять» ничего не делает, «Отменить» возвращает
  await more(page, "Удалить цель");
  await expect(s).toHaveAttribute("aria-label", "Удалить цель «Машина за 5 млн»?");
  await s.getByRole("button", { name: "Не удалять" }).tap();
  await shut(page);
  await more(page, "Удалить цель");
  await s.getByRole("button", { name: "Удалить", exact: true }).tap();
  await expect(page).toHaveURL(/\/goals$/);
  await expect(goals.filter({ hasText: "Машина за 5 млн" })).toHaveCount(0);
  await undo(page, "Цель «Машина за 5 млн» удалена");
  await expect(goals.filter({ hasText: "Машина за 5 млн" })).toBeVisible();

  // «результат по вехам»: кнопка внизу и кружок у вехи
  await goals.filter({ hasText: "Английский до B1" }).tap();
  await expect(big(page)).toContainText("2 из 5 вех");
  await tap(page, "Веха пройдена");
  await expect(big(page)).toContainText("3 из 5 вех");
  await page.getByRole("checkbox", { name: /^Снять отметку с вехи/ }).last().tap();
  await expect(big(page)).toContainText("2 из 5 вех");
  await more(page, "Сделать главной");
  await expect(page.locator(".p-bar small")).toHaveText("Главная цель");
  await page.goto("/goals/999999");
  await expect(page.getByRole("heading", { name: "Цели нет" })).toBeVisible();
  await page.getByRole("link", { name: "К целям" }).tap();
  await expect(goals.first()).toBeVisible();
});

test("новая цель: виды, «Как посчитает Task Hub», «Назад» мимо формы, правка, вехи строками, по реестру", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  const today = (await get(request, "/api/counts")).today as string;
  await page.goto("/more");
  await page.locator("main").getByRole("link", { name: /Цели/ }).tap();
  await expect(page.getByRole("heading", { name: "Целей пока нет" })).toBeVisible();
  await page.getByRole("link", { name: "Новая цель" }).tap();
  await expect(page.getByRole("radio")).toHaveCount(4);
  await expect(page.getByRole("radio", { name: /Накопить к сроку/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "Создать цель" })).toBeDisabled();
  await page.getByLabel("Название").fill("Подушка 600 тыс.");
  await page.getByLabel("Сколько").fill("600 000");
  await page.getByLabel("Единица").fill("₽");
  await page.getByLabel("Срок цели").fill(inDays(today, 150));
  await expect(page.getByTestId("goal-preview")).toContainText("из 600 000 ₽");
  await expect(page.getByRole("switch", { name: "Главная цель" })).toHaveAttribute("aria-checked", "true"); // первая — главная сама
  await expect(page.getByRole("switch", { name: "Главная цель" })).toBeDisabled();
  await tap(page, /^Откуда значение/);
  await page.getByLabel("Сейчас").fill("50 000");
  await tap(page, "Создать цель");
  await expect(page).toHaveURL(/\/goals\/\d+$/);
  await expect(big(page)).toContainText("50 000 ₽ из 600 000 ₽");
  await expect(page.getByTestId("milestones")).toContainText(ruDay(inDays(today, 150)));

  // правка: поля заполнены, «Назад» из карточки — в список, а не в форму
  await more(page, "Изменить цель");
  await expect(h1(page)).toHaveText("Правка цели");
  await expect(page.getByLabel("Сколько")).toHaveValue(num("600 000"));
  await page.getByLabel("Сколько").fill("700 000");
  await tap(page, "Сохранить");
  await expect(big(page)).toContainText("из 700 000 ₽");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/goals$/);
  await expect(page.locator(".p-gl")).toHaveCount(1);

  // «результат по вехам»: вехи строками; неполная строка не даёт создать
  await page.getByRole("link", { name: "Цель", exact: true }).tap();
  await page.getByRole("radio", { name: /Результат по вехам/ }).tap();
  await page.getByLabel("Название").fill("Английский до B1");
  const rows = page.getByTestId("ms-rows");
  await rows.getByLabel("Веха 1", { exact: true }).fill("Базовый курс");
  await expect(page.getByText("У каждой вехи нужны название и дата.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Создать цель" })).toBeDisabled();
  await rows.getByLabel("Дата вехи 1").fill(inDays(today, 30));
  await page.getByRole("button", { name: "Веха", exact: true }).tap();
  await rows.getByLabel("Веха 3", { exact: true }).fill("Тест B1");
  await rows.getByLabel("Дата вехи 3").fill(inDays(today, 90));
  await tap(page, "Создать цель");
  await expect(big(page)).toContainText("0 из 2 вех");
  await expect(page.locator("[data-ms]")).toHaveCount(2);

  // «держать уровень» по реестру: значение считается само, внизу — «Открыть реестр»
  await request.post("/api/dev/reset", { data: { demo: true } });
  await page.goto("/goals/new");
  await page.getByRole("radio", { name: /Держать уровень/ }).tap();
  await page.getByLabel("Название").fill("Живые аккаунты");
  await page.getByLabel("Порог").fill("80");
  await tap(page, /^Откуда значение/);
  await choose(page, "Как считать", "По реестру");
  await choose(page, "Реестр", "Аккаунты");
  await expect(page.getByTestId("goal-preview")).toContainText(/Сейчас \d+, порог 80/);
  await tap(page, "Создать цель");
  await expect(h1(page)).toHaveText("Живые аккаунты");
  await page.getByRole("link", { name: "Открыть реестр" }).tap();
  await expect(page).toHaveURL(/\/r\/\d+$/);
  await expect(page.getByText("acc-0703", { exact: true })).toBeVisible();
});
