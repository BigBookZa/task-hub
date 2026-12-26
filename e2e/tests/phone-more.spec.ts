// Разделы из «Ещё» на телефоне: «Оплаты» и «Цели» (1.9.2), «Справочник» (1.9.3), «Настройки» и «Журнал» (1.9.4), 390×844,
// касания. Платёж, баланс сервиса, цель, веха, статья и настройка проходят тот же путь, что на компьютере; ошибочное касание возвращает «Отменить», «Назад» не ведёт в уже отправленную форму.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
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

/** Фото с телефона: шум 2600×1950 точек, JPEG больше полутора мегабайт — как снимок камеры. */
async function photo(page: Page, name: string) {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 2600; c.height = 1950;
    const g = c.getContext("2d")!, d = g.createImageData(c.width, c.height);
    for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, Math.min(i + 65536, d.data.length)));
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
    g.putImageData(d, 0, 0);
    return c.toDataURL("image/jpeg", 0.7).split(",")[1];
  });
  const buffer = Buffer.from(b64, "base64");
  expect(buffer.length, "пробное фото — как с камеры").toBeGreaterThan(1_500_000);
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "image/jpeg", buffer });
  return buffer.length;
}

const kbId = async (r: APIRequestContext, title: string) => {
  const kb = await get(r, "/api/kb");
  return [...kb.guide, ...kb.quick].find((a: { title: string }) => a.title === title)?.id as number;
};
const foot = (page: Page) => page.locator(".p-foot");

test("«Справочник»: список, поиск помнит «Назад», правка Гермеса, комментарий, привязка, версии, удаление", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const sim = await kbId(request, "Регистрация через SIM"), one = () => get(request, `/api/kb/articles/${sim}`);
  await page.goto("/more");
  await page.locator("main").getByRole("link", { name: /Справочник/ }).tap();
  await expect(page).toHaveURL(/\/kb$/);
  await expect(h1(page)).toHaveText("Справочник");
  await expect(page.locator(".p-gh")).toHaveText(["Инфраструктура", "Конвейер"]);
  await expect(page.locator("main .p-li[data-id]")).toHaveCount(7);
  await expect(li(page, "Регистрация через SIM")).toContainText("версия 3");
  await expect(li(page, "Регистрация через SIM").locator(".chip")).toHaveText("1 правка");

  // экспресс-справка: вместо версии — начало ответа; вкладки не копятся в «Назад»
  await page.getByRole("tab", { name: /Экспресс-справка/ }).tap();
  await expect(li(page, "Код SMS не пришёл")).toContainText("Ждите 5 минут, потом отмените номер");
  await page.getByRole("tab", { name: /Комментарии/ }).tap();
  await expect(page.getByTestId("kb-comments").locator(".p-li")).toContainText("SMS-сервис тормозил вечером");
  await page.getByRole("tab", { name: /Инструкции/ }).tap();

  // поиск: регистр не важен, «Назад» из статьи возвращает к найденному, следующее «Назад» — в «Ещё»
  const find = page.getByLabel("Найти в справочнике"), hits = page.getByTestId("kb-search").locator(".p-li");
  await find.fill("СТОП-СИГНАЛ");
  await expect(hits.first()).toBeVisible();
  const n = await hits.count();
  expect(n).toBeGreaterThan(2);
  await find.fill("отпечаток");
  await expect(hits).toHaveCount(1);
  await expect(hits.locator("mark")).toHaveText(/отпечаток/i);
  await hits.tap();
  await expect(h1(page)).toHaveText("Подготовка аккаунтов");
  await expect(menu(page)).toBeHidden();
  await tap(page, "Назад");
  await expect(find).toHaveValue("отпечаток");
  await expect(hits).toHaveCount(1);
  await find.fill("такого слова нет");
  await expect(page.getByRole("heading", { name: "Ничего не нашлось" })).toBeVisible();
  await tap(page, "Очистить поиск");
  await expect(page.locator("main .p-li[data-id]")).toHaveCount(7);

  // правка Гермеса: «было — стало», почему, «Принять»
  const s = sheet(page), art = page.getByTestId("article"), sug = page.locator(".p-sug");
  await li(page, "Регистрация через SIM").tap();
  await expect(sug).toContainText("Гермес предлагает правку: код ждём 5 минут");
  await sug.getByRole("button", { name: "Посмотреть" }).tap();
  await expect(s).toHaveAttribute("aria-label", "Код ждём 5 минут");
  await expect(s.locator("del")).toContainText("3");
  await expect(s.locator("ins")).toContainText("5");
  await expect(s).toContainText("9 пришли на 4-й минуте");
  await s.getByRole("button", { name: "Принять" }).tap();
  await shut(page);
  await expect(art).toContainText("не пришёл за 5 минут");
  await expect(page.locator(".p-bar small")).toContainText("версия 4");
  await expect(sug).toHaveCount(0);

  // комментарий: добавить, удалить, вернуть
  const notes = page.getByTestId("article-comments");
  await expect(notes.locator(".p-hist")).toHaveCount(1);
  await notes.getByLabel("Комментарий к статье").fill("Вечером коды идут дольше");
  await tap(page, "Отправить комментарий");
  await expect(notes.locator(".p-hist")).toHaveCount(2);
  await expect(notes.getByLabel("Комментарий к статье")).toHaveValue("");
  await tap(page, "Удалить комментарий «Вечером коды идут дольше»");
  await expect(notes.locator(".p-hist")).toHaveCount(1);
  await page.locator(".toast").last().getByRole("button", { name: "Отменить" }).tap();
  await expect(notes.locator(".p-hist")).toHaveCount(2);

  // привязать к задаче — статья появляется в ней, переход и «Назад»
  const used = page.getByTestId("used-in"), was = await used.locator(".p-li").count();
  await more(page, "Привязать к задаче или шаблону");
  await s.getByLabel("Найти", { exact: true }).fill("ночную копию");
  const row = s.locator(".p-li").first(), title = (await row.locator("b").textContent())!;
  await row.tap();
  await expect(used.locator(".p-li")).toHaveCount(was + 1);
  await used.locator(".p-li").filter({ hasText: title }).tap();
  await expect(page).toHaveURL(/\/task\/\d+$/);
  await expect(page.locator(".p-app")).toContainText("Регистрация через SIM");
  await tap(page, "Назад");
  await expect(h1(page)).toHaveText("Регистрация через SIM");

  // версии: пара по умолчанию, другая пара, целиком, «Вернуть» = новая версия
  await foot(page).getByRole("link", { name: "Версии, 4" }).tap();
  await expect(h1(page)).toHaveText("Версии");
  const cmp = page.getByTestId("kb-compare");
  await expect(page.getByRole("button", { name: /^Было: версия 3/ })).toBeVisible();
  await expect(cmp.locator("ins").first()).toContainText("5");
  await tap(page, "Показать статью целиком");
  await expect(cmp).toContainText("Заполните имя и дату рождения");
  await choose(page, "Было", "версия 1");
  await expect(page).toHaveURL(/a=1&b=4/);
  await expect(cmp).toContainText("Стоп-сигнал");
  await tap(page, "Вернуть версию 1");
  await expect(toast(page, "Текст v1 вернулся версией 5")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/kb/${sim}$`));
  await expect(art).not.toContainText("Стоп-сигнал");
  expect((await one()).version).toBe(5);
  await undo(page, "Текст v1 вернулся");
  await expect(art).toContainText("Стоп-сигнал");

  // удаление — с вопросом; «Назад» после возврата не ведёт в удалённую статью
  await more(page, "Удалить статью");
  await expect(s).toHaveAttribute("aria-label", "Удалить статью «Регистрация через SIM»?");
  await s.getByRole("button", { name: "Не удалять" }).tap();
  await shut(page);
  await more(page, "Удалить статью");
  await s.getByRole("button", { name: "Удалить", exact: true }).tap();
  await expect(page).toHaveURL(/\/kb$/);
  await expect(li(page, "Регистрация через SIM")).toHaveCount(0);
  await undo(page, "Регистрация через SIM");
  await expect(li(page, "Регистрация через SIM")).toBeVisible();
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/more$/);
  await page.goto("/kb/999999");
  await expect(page.getByRole("heading", { name: "Статьи нет" })).toBeVisible();
  await page.getByRole("link", { name: "К справочнику" }).tap();
  await expect(li(page, "Регистрация через SIM")).toBeVisible();
});

test("статья с телефона: новая, разметка, фото легче, черновик возвращается, правка Гермеса со своим текстом", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  await page.goto("/kb");
  await expect(page.getByRole("heading", { name: "Справочник пуст" })).toBeVisible();
  await page.getByRole("link", { name: "Написать инструкцию" }).tap();
  const s = sheet(page), title = page.getByLabel("Название статьи"), text = page.getByLabel("Текст статьи"), save = foot(page).getByRole("button");
  await expect(save).toBeDisabled();
  await title.fill("Проверка прокси");
  await text.fill("Открыть чекер\nВставить список");

  // разметка: выделенные строки — шаги, просмотр показывает результат
  await text.evaluate((e: HTMLTextAreaElement) => { e.focus(); e.setSelectionRange(0, e.value.length); });
  await tap(page, "Шаги");
  await expect(text).toHaveValue(/1\. Открыть чекер\n2\. Вставить список/);
  await tap(page, "Просмотр");
  await expect(page.getByTestId("kb-preview").locator("ol li")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Жирный" })).toBeDisabled();
  await tap(page, "Просмотр");

  // раздел: новый из поиска; вид
  await tap(page, "Вид и раздел");
  await tap(page, "Раздел: без раздела");
  await s.getByLabel("Найти раздел или назвать новый").fill("Конвейер");
  await s.getByRole("button", { name: "Новый раздел «Конвейер»" }).tap();
  await expect(page.locator(".p-sheet")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Раздел: Конвейер" })).toBeVisible();
  await s.getByRole("button", { name: "Готово" }).tap();
  await expect(page.getByTestId("dirty")).toHaveText("Инструкция · Конвейер");
  // привязка новой статьи ждёт сохранения вместе с ней
  const t = await (await request.post("/api/tasks", { data: { title: "Проверить прокси партии 7" } })).json();
  await tap(page, "Вид и раздел");
  await tap(page, "Привязать");
  await s.locator(".p-li").filter({ hasText: "Проверить прокси партии 7" }).tap();
  await expect(s.getByRole("button", { name: "Отвязать: Проверить прокси партии 7" })).toBeVisible();
  await s.getByRole("button", { name: "Готово" }).tap();

  // фото с камеры уменьшается до отправки
  const big = await photo(page, "IMG_0412.jpg");
  await expect(page.getByTestId("kb-upload")).toContainText("в статье", { timeout: 20_000 });
  const src = (await text.inputValue()).match(/\]\((files\/[^)]+)\)/)![1];
  const sent = await request.get("/" + src);
  expect(sent.status()).toBe(200);
  expect((await sent.body()).length, "фото ушло легче").toBeLessThan(big * 0.8);
  await expect(text).toHaveValue(/!\[[^\]]*\]\(files\//);

  // страницу выгрузили из памяти — набранное вернулось; «Начать заново» забывает
  await page.reload();
  await expect(page.locator(".p-note.amb")).toContainText("Вернулась несохранённая статья: сегодня");
  await expect(title).toHaveValue("Проверка прокси");
  await expect(text).toHaveValue(/1\. Открыть чекер/);
  await save.tap();
  await expect(page).toHaveURL(/\/kb\/\d+$/);
  await expect(page.getByTestId("article").locator("img")).toHaveAttribute("src", "/" + src);
  const id = Number(page.url().match(/(\d+)$/)![1]);
  const made = await get(request, `/api/kb/articles/${id}`);
  expect([made.section, made.used_in.map((u: { id: number }) => u.id)]).toEqual(["Конвейер", [t.id]]);
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/kb$/); // не в пустую форму
  await page.getByRole("link", { name: "Статья", exact: true }).tap();
  await expect(title).toHaveValue("");
  await expect(page.locator(".p-note.amb")).toHaveCount(0);

  // закрыть с набранным — вопрос; пустую закрывает сразу
  await tap(page, "Закрыть");
  await expect(page).toHaveURL(/\/kb$/);
  await page.getByRole("link", { name: "Статья", exact: true }).tap();
  await title.fill("Лишнее");
  await tap(page, "Закрыть");
  await expect(s).toHaveAttribute("aria-label", "Закрыть без сохранения?");
  await s.getByRole("button", { name: "Вернуться" }).tap();
  await shut(page);
  await expect(title).toHaveValue("Лишнее");
  await tap(page, "Закрыть");
  await s.getByRole("button", { name: "Не сохранять" }).tap();
  await expect(page).toHaveURL(/\/kb$/);
  await page.getByRole("link", { name: "Статья", exact: true }).tap();
  await expect(title).toHaveValue("");

  // правка: подпись, номер версии на кнопке, черновик при сохранённой статье; статью тем временем изменили
  await page.goto(`/kb/${id}`);
  await foot(page).getByRole("link", { name: "Править" }).tap();
  await expect(save).toBeDisabled();
  await text.fill("1. Открыть чекер\n2. Вставить весь список");
  await page.getByLabel("Что изменили").fill("вставляем всё сразу");
  await expect(page.getByTestId("dirty")).toContainText("не сохранено");
  await expect(save).toHaveText("Сохранить версию 2");
  await request.patch(`/api/kb/articles/${id}`, { data: { body: "Другой текст с компьютера", note: "с компьютера" } });
  await page.reload();
  await expect(page.locator(".p-note.amb")).toContainText("С тех пор статья изменилась, сейчас версия 2");
  await expect(text).toHaveValue("1. Открыть чекер\n2. Вставить весь список");
  await tap(page, "Начать заново");
  await s.getByRole("button", { name: "Вернуться" }).tap();
  await shut(page);
  await expect(text).toHaveValue("1. Открыть чекер\n2. Вставить весь список");
  await tap(page, "Начать заново");
  await s.getByRole("button", { name: "Начать заново" }).tap();
  await expect(text).toHaveValue("Другой текст с компьютера");
  await expect(page.locator(".p-note.amb")).toHaveCount(0);

  // форма открыта и не тронута, статью сменили с компьютера, вернулись к телефону — в поле новый текст; тронута — предупреждение
  const seen = () => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await request.patch(`/api/kb/articles/${id}`, { data: { body: "Ещё один текст с компьютера" } });
  await seen();
  await expect(text).toHaveValue("Ещё один текст с компьютера");
  await expect(save).toBeDisabled();
  await text.fill("Своё");
  await request.patch(`/api/kb/articles/${id}`, { data: { body: "И ещё один" } });
  await seen();
  await expect(page.locator(".p-note.amb")).toContainText("Пока вы правили, статья изменилась, сейчас версия 4");
  await expect(text).toHaveValue("Своё");
  await text.fill("1. Открыть чекер\n2. Вставить весь список");
  await page.getByLabel("Что изменили").fill("вставляем всё сразу");
  await save.tap();
  await expect(page).toHaveURL(new RegExp(`/kb/${id}$`));
  const now = await get(request, `/api/kb/articles/${id}`);
  expect([now.version, now.versions[0].note]).toEqual([5, "вставляем всё сразу"]);

  // «Изменить» у правки Гермеса: его текст уже в поле, сохранили своё — предложение закрыто
  await request.post("/api/dev/reset", { data: { demo: true } });
  const sim = await kbId(request, "Регистрация через SIM");
  await page.goto(`/kb/${sim}`);
  await page.locator(".p-sug").getByRole("button", { name: "Посмотреть" }).tap();
  await s.getByRole("link", { name: "Изменить" }).tap();
  await expect(page.getByTestId("dirty")).toContainText("с правкой Гермеса");
  await expect(text).toHaveValue(/не пришёл за 5 минут/);
  await text.fill((await text.inputValue()).replace("за 5 минут", "за 6 минут"));
  await save.tap();
  await expect(page).toHaveURL(new RegExp(`/kb/${sim}$`));
  await expect(page.getByTestId("article")).toContainText("за 6 минут");
  await expect(page.locator(".p-sug")).toHaveCount(0);

  // «Отклонить»: предложение уходит, статья прежняя
  await request.post("/api/dev/reset", { data: { demo: true } });
  await page.goto(`/kb/${await kbId(request, "Регистрация через SIM")}`);
  await page.locator(".p-sug").getByRole("button", { name: "Посмотреть" }).tap();
  await s.getByRole("button", { name: "Отклонить" }).tap();
  await expect(toast(page, "Правка отклонена")).toBeVisible();
  await shut(page);
  await expect(page.locator(".p-sug")).toHaveCount(0);
  await expect(page.getByTestId("article")).toContainText("за 3 минуты");
});

test("«Настройки»: значения в списке, время в шторке, выбор, выключатели, вкладки, копия базы", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: {} });
  const saved = async (k: string) => (await get(request, "/api/settings"))[k];
  await page.goto("/more");
  await page.locator("main").getByRole("link", { name: /Настройки/ }).tap();
  await expect(h1(page)).toHaveText("Настройки");
  await expect(menu(page)).toBeVisible();
  for (const [name, now] of [["День и время", "Екатеринбург · переносы в 00:00"], ["Дайджесты", "утром в 08:30, вечером в 21:00"], ["Напоминания", "за 10 минут до дела"],
    ["Гермес", "сам меняет до 5 объектов за раз"], ["Вход", "пароль не задан"], ["Подключения", "Гермес не подключён"]]) await expect(li(page, name).first()).toContainText(now);
  await expect(li(page, "Копии базы").locator("small")).toHaveText(/^последняя |^пока ни одной$/);

  // часть дня: начало позже конца не сохранить, верное — сразу на экране и на сервере
  await li(page, "День и время").tap();
  await expect(page).toHaveURL(/\/settings\/day$/);
  await expect(menu(page)).toHaveCount(0); // у раздела внизу пусто: вкладки сверху
  await li(page, "Утро").tap();
  const save = sheet(page).getByRole("button", { name: "Сохранить" });
  await expect(save).toBeDisabled(); // ничего не меняли
  await sheet(page).getByLabel("Утро, до").fill("07:00");
  await expect(sheet(page).getByRole("alert")).toHaveText("Начало должно быть раньше конца.");
  await expect(save).toBeDisabled();
  await sheet(page).getByLabel("Утро, до").fill("11:30");
  await save.tap();
  await shut(page);
  await expect(li(page, "Утро")).toContainText("08:00 — 11:30");
  expect(await saved("parts")).toEqual({ morning: ["08:00", "11:30"], day: ["12:00", "18:00"], evening: ["18:00", "23:00"] });

  // не сохранилось: шторка с набранным на месте, на экране прежнее
  await page.route("**/api/settings", (r) => (r.request().method() === "PATCH" ? r.fulfill({ status: 500, json: { error: "Диск полон" } }) : r.continue()));
  await li(page, "Перенос незакрытых задач").tap();
  await sheet(page).getByLabel("Перенос незакрытых задач").last().fill("02:00");
  await save.tap();
  await expect(toast(page, "Диск полон")).toBeVisible();
  await expect(sheet(page).locator(".p-slc")).toHaveText("02:00");
  await expect(li(page, "Перенос незакрытых задач").locator(".r")).toHaveText("00:00");
  await page.unroute("**/api/settings");
  await save.tap();
  await shut(page);
  await expect(li(page, "Перенос незакрытых задач").locator(".r")).toHaveText("02:00");

  await choose(page, "Часовой пояс", "Москва");
  await expect.poll(() => saved("tz")).toBe("Europe/Moscow");
  await choose(page, "Часовой пояс", "Екатеринбург");
  await expect.poll(() => saved("tz")).toBe("Asia/Yekaterinburg");

  // вкладки не копятся в «Назад», выбранная видна целиком
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await tab("Дайджесты").tap();
  await expect(page).toHaveURL(/\/settings\/digests$/);
  const flip = page.getByRole("switch", { name: "Вечерний дайджест" });
  await expect(flip).toHaveAttribute("aria-checked", "true");
  await flip.tap();
  await expect(flip).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => saved("digest_evening_on")).toBe(false);
  await li(page, "Тихие часы").tap();
  await sheet(page).getByLabel("Тихие часы, с").fill("22:30"); // через полночь — можно
  await save.tap();
  await shut(page);
  await expect(li(page, "Тихие часы")).toContainText("22:30 — 08:00");

  await tab("Напоминания").tap();
  await li(page, "Задача со временем").tap();
  await sheet(page).locator(".p-li").filter({ hasText: "за 30 минут" }).tap();
  await expect(li(page, "Задача со временем").locator(".r")).toHaveText("за 30 минут");
  await li(page, "Оплата").tap();
  await sheet(page).locator(".p-li").filter({ hasText: "за 3 дня" }).tap();
  await expect.poll(() => saved("pay_remind_days")).toBe(3);

  await tab("Гермес").tap();
  await li(page, "Лимит без подтверждения").tap();
  await sheet(page).locator(".p-li").filter({ hasText: "до 10 объектов" }).tap();
  await expect.poll(() => saved("hermes_bulk_limit")).toBe(10);
  await page.getByRole("switch", { name: "Удаление и архив" }).tap();
  await expect.poll(() => saved("hermes_delete")).toBe("allow");
  // лимит не из списка мог поставить сам Гермес: показан как есть
  await request.patch("/api/settings", { data: { hermes_bulk_limit: 25 } });
  await page.reload();
  await expect(li(page, "Лимит без подтверждения").locator(".r")).toHaveText("до 25 объектов");

  await tab("Копии базы").tap();
  await expect.poll(() => tab("Копии базы").evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; }), { message: "вкладка видна целиком" }).toBe(true);
  await tap(page, "Сделать");
  await expect(toast(page, "Копия базы сделана")).toBeVisible();
  await expect(li(page, "Копия каждую ночь").locator("small")).toContainText("последняя сегодня");
  await tab("Вход").tap();
  await expect(li(page, "Вход по паролю")).toContainText("открывается без пароля, но только с этого компьютера");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/settings$/);
  await expect(li(page, "Дайджесты")).toContainText("утром в 08:30");
  await expect(li(page, "Дайджесты")).not.toContainText("вечером");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/more$/);

  // ссылки с компьютера и из писем: раздел-якорь, неизвестный раздел
  await page.goto("/settings#hermes");
  await expect(page).toHaveURL(/\/settings\/hermes$/);
  await expect(tab("Гермес")).toHaveAttribute("aria-selected", "true");
  await page.goto("/settings/nope");
  await expect(page).toHaveURL(/\/settings$/);
  // Telegram не подключён: объяснение вместо примеров
  await page.goto("/settings/telegram");
  await expect(page.getByRole("heading", { name: "Telegram ещё не связан с Task Hub" })).toBeVisible();
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/settings\/digests$/);
});

test("«Журнал Гермеса»: пусто, по дням, «Откатить» и вернуть, фильтр держится при «Назад»", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: {} });
  await page.goto("/more");
  await page.locator("main").getByRole("link", { name: /Журнал Гермеса/ }).tap();
  await expect(page.getByRole("heading", { name: "За 7 дней Гермес ничего не менял" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Что ему можно" })).toHaveAttribute("href", "/settings/hermes");
  await request.post("/api/tasks", { data: { title: "Моя задача" } });
  await tap(page, "Мои изменения");
  await expect(page).toHaveURL(/\/journal\?actor=me$/);
  const row = (text: string | RegExp) => page.locator("main .p-hist").filter({ hasText: text });
  await expect(row("Создал задачу «Моя задача»")).toContainText("вы");
  await expect(page.locator(".p-flt")).toContainText("Показаны мои действия");

  await request.post("/api/dev/reset", { data: { demo: true } });
  await page.goto("/journal");
  await expect(page.locator(".p-bar small")).toHaveText(/^сегодня \d+ изменени/);
  await expect(page.locator(".p-gh").first()).toHaveText(/^Сегодня, \d+ [а-я]+$/);
  const paid = row("Оплачено: «VPS · Ubuntu 24.04»").first();
  await expect(paid.locator("small")).toContainText("Telegram");
  await paid.getByRole("button", { name: "Откатить" }).tap();
  await expect(paid).toHaveClass(/gone/);
  await expect(paid.locator("small")).toContainText("откачено");
  await expect(paid.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".p-bar small")).toContainText("1 откачено");

  // фильтр: слово, чьи действия, срок; строка над списком говорит, что показано
  const all = await page.locator("main .p-hist").count();
  await tap(page, "Фильтр");
  await sheet(page).getByLabel("Найти в журнале").fill("отметил");
  await sheet(page).getByRole("button", { name: "Telegram" }).tap();
  await sheet(page).getByRole("button", { name: "30" }).tap();
  await tap(page, "Показать");
  await shut(page);
  await expect(page.locator(".p-flt")).toContainText("Показаны из Telegram, за 30 дней, «отметил»");
  await expect(page).toHaveURL(/from=telegram/);
  expect(await page.locator("main .p-hist").count()).toBeLessThan(all);
  for (const s of await page.locator("main .p-hist .p-x > span").allTextContents()) expect(s.toLowerCase()).toContain("отметил");
  // ушли на другой экран и вернулись — фильтр на месте
  await menu(page).getByRole("link", { name: "Мой день" }).tap();
  await page.goBack();
  await expect(page.locator(".p-flt")).toContainText("«отметил»");
  await tap(page, "Фильтр");
  await expect(sheet(page).getByLabel("Найти в журнале")).toHaveValue("отметил");
  await sheet(page).getByLabel("Найти в журнале").fill("такого слова нет");
  await tap(page, "Показать");
  await expect(page.getByRole("heading", { name: "Ничего не нашлось" })).toBeVisible();
  await tap(page, "Сбросить");
  await expect(page).toHaveURL(/\/journal$/);
  await expect(page.locator("main .p-hist").first()).toBeVisible();
  await tap(page, "Фильтр");
  await expect(sheet(page).getByLabel("Найти в журнале")).toHaveValue("");
});
