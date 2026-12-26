// Гермес на телефоне (1.9.0) против поддельного Hermes (playwright.chat.config.ts), 390×844, касания: чат задачи с карточкой
// «ждёт вас», «Подтвердить» и «Откатить»; общий чат — ответ, «Стоп», разрешение, сбой, «Собрать день»; новый и прошлый
// разговор; пункт чек-листа Гермесу; чаты статьи и реестра; «Подключения» и «Гермес в Telegram» (1.9.4); шаблон цепочки
// со слов (1.9.5). Экраны с перепиской — тот же замер, что у остальных (fit.ts).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { fit } from "./fit";

const FAKE = process.env.TH_FAKE_HERMES!; // задаёт playwright.chat.config.ts
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, actionTimeout: 10_000 });
let errs: string[] = [];
test.beforeEach(async ({ page, request }) => {
  errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await request.post("/api/dev/reset", { data: {} });
  await request.post("/api/dev/hermes/reset");
  await request.post(`${FAKE}/_test/state`);
  await request.post("/api/hermes/events", { data: { events: [{ type: "hello" }] }, headers: { authorization: "Bearer e2e" } });
});
test.afterEach(() => expect(errs, errs.join("\n")).toEqual([]));

async function task(api: APIRequestContext, title: string, items: string[] = []) {
  const today = (await (await api.get("/api/counts")).json()).today;
  const t = await (await api.post("/api/tasks", { data: { title, day: today } })).json();
  for (const text of items) await api.post(`/api/tasks/${t.id}/items`, { data: { text } });
  return t as { id: number };
}
const talk = (page: Page) => page.getByTestId("chat-stream");
const sheet = (page: Page) => page.locator(".p-sheet").last();
const menu = (page: Page) => page.getByRole("navigation", { name: "Главное меню" });
const tap = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).tap();
const idle = (page: Page) => expect(page.getByRole("button", { name: "Отправить" })).toBeVisible({ timeout: 20_000 });
async function send(page: Page, text: string) {
  await idle(page);
  await page.getByLabel("Сообщение Гермесу").fill(text);
  await tap(page, "Отправить");
}
const says = (page: Page, text: string) => expect(talk(page).locator(".say").last()).toContainText(text, { timeout: 20_000 });

test("чат задачи: предложение «ждёт вас», «Изменить», «Подтвердить», «Откатить», счётчики", async ({ page, request }) => {
  const t = await task(request, "Подготовить 20 аккаунтов");
  await page.goto(`/task/${t.id}`);
  await page.getByRole("link", { name: "Гермес по этой задаче" }).tap();
  await expect(page).toHaveURL(new RegExp(`/hermes/task:${t.id}$`));
  await expect(page.getByTestId("chat-scope")).toContainText("Задача · Подготовить 20 аккаунтов");
  await expect(menu(page)).toHaveCount(0); // внизу — поле сообщения
  await expect(page.getByRole("heading", { name: "Гермес: задача" })).toBeVisible();

  // подсказка над полем: подпись короткая, Гермесу уходит полная фраза
  await tap(page, "С чего начать?");
  await expect(talk(page).locator(".u")).toContainText("С чего начать эту задачу?");
  await says(page, "Принял: С чего начать эту задачу?.");
  await idle(page);
  await expect(talk(page)).not.toContainText("get_task"); // без имён инструментов

  await tap(page, "Разбей на шаги");
  const card = talk(page).locator(".conf").filter({ hasText: "Чек-лист на 8 аккаунтов" });
  await expect(card).toContainText("ждёт вас", { timeout: 20_000 });
  await expect(card.locator("li")).toHaveCount(3);
  await idle(page);
  await expect(card).toBeInViewport(); // лента сама у конца
  expect(await fit(page, "чат задачи")).toEqual([]);

  // ждёт подтверждения — видно в карточке задачи и в нижнем меню
  await tap(page, "Назад");
  await expect(page.getByRole("link", { name: "Гермес по этой задаче, ждёт подтверждения: 1" })).toBeVisible();
  await tap(page, "Назад");
  await expect(menu(page).getByRole("link", { name: "Гермес, ждут подтверждения: 1" })).toBeVisible();
  await page.getByRole("link", { name: "Подготовить 20 аккаунтов" }).first().tap();
  await page.getByRole("link", { name: /^Гермес по этой задаче/ }).tap();

  await card.getByRole("button", { name: "Изменить" }).tap();
  await card.getByRole("checkbox", { name: "Проверить отпечатки" }).tap();
  await card.getByLabel("Пункт 1").fill("Завести 8 почт на новых прокси");
  expect(await fit(page, "правка предложения")).toEqual([]);
  await card.getByRole("button", { name: "Подтвердить 2" }).tap();
  await expect(card).toContainText("подтверждено");
  await tap(page, "Назад");
  await expect(page.locator("[data-item]")).toHaveCount(2);
  await expect(page.locator(".p-cl")).toContainText("Завести 8 почт на новых прокси");

  await page.getByRole("link", { name: "Гермес по этой задаче" }).tap();
  const act = talk(page).locator(".acts2 > div").filter({ hasText: "подтверждено вами" });
  await act.getByRole("button", { name: "Откатить" }).tap();
  await expect(act).toContainText("откачено");
  await tap(page, "Назад");
  await expect(page.locator("[data-item]")).toHaveCount(0);
});

test("общий чат: ответ, «Стоп», разрешение, сбой, новый и прошлый разговор", async ({ page }) => {
  await page.goto("/hermes");
  await expect(page.getByTestId("chat-scope")).toContainText(/Общий чат · (пн|вт|ср|чт|пт|сб|вс), \d+ /);
  await expect(menu(page).getByRole("link", { name: "Гермес" })).toHaveAttribute("aria-current", "page");
  // поле сообщения стоит над меню, а не под ним
  const comp = (await page.locator(".p-comp").boundingBox())!, bar = (await menu(page).boundingBox())!;
  expect(comp.y + comp.height).toBeLessThanOrEqual(bar.y + 1);

  await tap(page, "Что у меня сегодня?");
  await says(page, "Принял: Что у меня сегодня?.");
  await send(page, "расскажи долго про прокси");
  await says(page, "слово2");
  const asked = talk(page).locator(".u").filter({ hasText: "расскажи долго про прокси" });
  await page.reload(); // чат открыли посреди ответа: просьба одна, прошлый ответ на месте
  await says(page, "слово4");
  await expect(asked).toHaveCount(1);
  await expect(talk(page)).toContainText("Принял: Что у меня сегодня?.");
  await tap(page, "Остановить ответ Гермеса");
  await expect(talk(page)).toContainText("Остановлено", { timeout: 20_000 });
  await idle(page);
  await expect(asked).toHaveCount(1);

  await send(page, "разреши почистить папку");
  const ask = talk(page).locator(".conf.ask");
  await expect(ask).toContainText("Удалить папку build/tmp", { timeout: 20_000 });
  expect(await fit(page, "разрешение")).toEqual([]);
  await expect(asked).toHaveCount(1); // прошлая просьба не пропала
  await ask.getByRole("button", { name: "Разрешить один раз" }).tap();
  await says(page, "Разрешено, удалил.");
  await send(page, "сломайся");
  await expect(talk(page).locator(".say.err")).toContainText("модель не ответила", { timeout: 20_000 });
  await idle(page);
  expect(await fit(page, "общий чат")).toEqual([]);

  // длинная лента: открыли заново — сразу конец; полистали вверх — новое сообщение возвращает вниз
  const low = () => talk(page).evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop);
  await page.setViewportSize({ width: 390, height: 480 }); // низкий экран: лента длиннее него
  await page.reload();
  await expect(talk(page).locator(".u").filter({ hasText: "сломайся" })).toBeVisible();
  await expect.poll(low).toBeLessThan(4);
  expect(await talk(page).evaluate((e) => e.scrollTop)).toBeGreaterThan(100);
  await talk(page).evaluate((e) => e.scrollTo(0, 0));
  await send(page, "и ещё вопрос");
  await says(page, "Принял: и ещё вопрос.");
  await idle(page);
  await expect.poll(low).toBeLessThan(4);
  await page.setViewportSize({ width: 390, height: 844 });

  await tap(page, "Новый разговор");
  await expect(page.getByRole("heading", { name: "Новый разговор" })).toBeVisible();
  await expect(talk(page).locator(".u")).toHaveCount(0);
  await tap(page, "Прошлые разговоры");
  await expect(sheet(page)).toHaveAttribute("aria-label", "Прошлые разговоры");
  expect(await fit(page, "прошлые разговоры")).toEqual([]);
  await sheet(page).getByRole("button", { name: /«Что у меня сегодня\?»/ }).tap();
  await expect(page.getByTestId("chat-readonly")).toContainText("только чтение");
  await expect(talk(page).locator(".u").first()).toContainText("Что у меня сегодня?");
  await expect(page.getByLabel("Сообщение Гермесу")).toHaveCount(0);
  expect(await fit(page, "прошлый разговор")).toEqual([]);
  await tap(page, "К текущему разговору");
  await expect(page.getByLabel("Сообщение Гермесу")).toBeVisible();
  await expect(talk(page).locator(".u")).toHaveCount(0);
});

test("новая статья: «Попросить черновик у Гермеса» открывает разговор с просьбой, пустая форма потом чистая", async ({ page }) => {
  await page.goto("/kb/new?kind=quick");
  await expect(page.getByRole("button", { name: "Попросить черновик у Гермеса" })).toBeDisabled();
  await page.getByLabel("Название статьи").fill("Код SMS не пришёл");
  await tap(page, "Попросить черновик у Гермеса");
  await expect(page).toHaveURL(/\/hermes\/kb$/);
  await expect(talk(page).locator(".u")).toContainText("Напиши черновик экспресс-справки для справочника «Код SMS не пришёл»");
  await idle(page);
  await page.goto("/kb/new");
  await expect(page.getByLabel("Название статьи")).toHaveValue("");
  await expect(page.locator(".p-note.amb")).toHaveCount(0);
});

test("шаблон цепочки со слов: «Описать Гермесу», в карточке видно шаги, «Подтвердить» создаёт шаблон и тип, «Откатить» убирает", async ({ page }) => {
  await page.goto("/templates");
  await expect(page.getByRole("heading", { name: "Шаблонов цепочек нет" })).toBeVisible();
  await tap(page, "Описать Гермесу");
  await expect(sheet(page)).toContainText("на «Подтвердить»");
  await sheet(page).locator("textarea").fill("прокси, подготовка, прогрев пять дней");
  await sheet(page).getByRole("button", { name: "Отправить" }).tap();
  await expect(page).toHaveURL(/\/hermes\/pipeline$/);
  await expect(talk(page).locator(".u").last()).toContainText("Собери шаблон цепочки: прокси, подготовка, прогрев пять дней");
  const card = talk(page).locator(".conf").filter({ hasText: "Шаблон «Партия»" });
  await expect(card).toContainText("ждёт вас", { timeout: 20_000 });
  const inside = card.getByTestId("proposal-inside");
  await expect(inside).toHaveCount(2);
  await expect(inside.first()).toContainText("Чек-лист: Лента 15 минут; 10 лайков");
  for (const row of ["1. Проверить прокси — день 0, утро", "2. Подготовить {N} аккаунтов — день 0", "3. Прогрев — день 0–4, день"]) await expect(inside.last()).toContainText(row);
  await idle(page);
  expect(await fit(page, "карточка шаблона")).toEqual([]);

  // ещё не подтверждено — шаблона нет
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/templates$/);
  await expect(page.getByRole("heading", { name: "Шаблонов цепочек нет" })).toBeVisible();
  await page.goto("/hermes/pipeline");
  await card.getByRole("button", { name: /^Подтвердить/ }).tap();
  await expect(card).toContainText("подтверждено");
  await page.goto("/templates");
  await page.getByRole("link", { name: /^Партия/ }).tap();
  await expect(page.locator(".p-steps li")).toHaveCount(3);
  await expect(page.locator(".p-steps li").last()).toContainText("день 0–4");
  await page.goto("/types");
  await expect(page.getByRole("link", { name: /^Прогрев/ })).toBeVisible();

  await page.goto("/hermes/pipeline");
  await talk(page).locator(".acts2 > div").filter({ hasText: "подтверждено вами" }).getByRole("button", { name: "Откатить" }).tap();
  await page.goto("/templates");
  await expect(page.getByRole("heading", { name: "Шаблонов цепочек нет" })).toBeVisible();
});

test("«Подключения»: проверить, проба, сверить; «Гермес в Telegram» — настоящие тексты дайджестов", async ({ page, request }) => {
  await request.post("/api/goals", { data: { name: "Посты", kind: "level", target: 3 } });
  const line = (text: string) => page.locator("main .p-li").filter({ hasText: text });
  const said = (text: string) => expect(page.locator(".toast").filter({ hasText: text }).last()).toBeVisible();
  await page.goto("/settings");
  await line("Подключения").tap();
  await expect(line("Гермес по MCP")).toContainText("ещё не подключался");
  await expect(line("Чат и расписание")).toContainText("отвечает · Hermes 1.0.8");
  await tap(page, "Проверить");
  await said("Гермес отвечает");
  await tap(page, "Сверить");
  await said("Задание Гермеса сверено");
  await expect(line("Подсказки по целям")).toContainText("к утреннему дайджесту");
  await tap(page, "Проба");
  await said("Пробное сообщение ушло в Telegram");
  const state = async () => (await (await request.get(`${FAKE}/_test/state`)).json());
  expect((await state()).webhooks).toHaveLength(1);
  // задание не сработало — причина на месте, рядом «Сверить»
  await request.post(`${FAKE}/_test/state`, { data: { jobs: { "Task Hub · Цели": { last_status: "error", last_error: "модель не ответила" } } } });
  await tap(page, "Проверить");
  await expect(line("Подсказки по целям")).toContainText("не сработали: модель не ответила");

  await page.goto("/settings/digests");
  const show = page.getByRole("link", { name: "Как выглядят сообщения" });
  await show.tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Гермес в Telegram");
  await expect(menu(page)).toHaveCount(0);
  const msg = (title: string) => page.locator(".p-tgw").filter({ has: page.getByRole("heading", { name: title }) });
  for (const [kind, title] of [["morning", "Утро, 08:30"], ["evening", "Вечер, 21:00"]]) {
    const { text } = await (await request.get(`/api/digest/${kind}`)).json();
    await expect(msg(title).locator(".p-tg")).toHaveText(text);
  }
  await expect(msg("За 10 минут до дела")).toContainText("пример");
  await tap(page, "Назад");
  await expect(page).toHaveURL(/\/settings\/digests$/);
  await page.getByRole("switch", { name: "Вечерний дайджест" }).tap();
  await show.tap();
  await expect(msg("Вечер, 21:00")).toContainText("Выключено в настройках.");
});

test("Гермесу из других экранов: «Собрать день», пункт чек-листа, разбор переноса, статья", async ({ page, request }) => {
  const t = await task(request, "Подготовить 20 аккаунтов", ["Завести 8 почт", "Профили в антидетекте"]);
  await page.goto("/");
  await tap(page, "Собрать день");
  await expect(page).toHaveURL(/\/hermes$/);
  await expect(talk(page).locator(".u").last()).toContainText("Собери мне день");
  await idle(page);

  // пункт: сначала спрашивает, потом Гермес делает сам
  await page.goto(`/task/${t.id}`);
  await tap(page, "Действия с пунктом: Профили в антидетекте");
  await sheet(page).getByRole("button", { name: /Отдать Гермесу/ }).tap();
  await sheet(page).getByRole("button", { name: "Подтвердить" }).tap();
  await expect(page.locator(".toast").last()).toContainText("Пункт у Гермеса");
  const item = page.locator("[data-item]").filter({ hasText: "Профили в антидетекте" });
  await expect(item.getByRole("checkbox")).toHaveAttribute("aria-checked", "true", { timeout: 20_000 }); // экран обновился сам
  await expect(item.locator(".p-note.did")).toContainText("Сделал сам");
  await expect(page.getByTestId("hermes-strip")).toContainText(/Готово:|Выполняет:|Пишет ответ:/);

  // в журнале видно, что попросили в чате, а не в Telegram
  const acts = page.locator("main .p-hist");
  await page.goto("/journal");
  await expect(acts).toHaveCount(2); // отметил пункт и записал «Что сделано»
  for (const n of [0, 1]) await expect(acts.nth(n).locator("small")).toHaveText(/^чат/);
  const only = async (from: string) => {
    await tap(page, "Фильтр");
    await sheet(page).getByRole("button", { name: from, exact: true }).tap();
    await tap(page, "Показать");
  };
  await only("Чат");
  await expect(acts).toHaveCount(2);
  await only("Telegram");
  await expect(page.getByRole("heading", { name: "Ничего не нашлось" })).toBeVisible();

  // чат статьи — со страницы статьи, «Назад» возвращает к ней
  const a = await (await request.post("/api/kb/articles", { data: { title: "Регистрация через SIM", kind: "guide", section: "Аккаунты", body: "1. Взять номер." } })).json();
  await page.goto(`/kb/${a.id}`);
  await page.getByRole("link", { name: "Гермес по этой статье" }).tap();
  await expect(page).toHaveURL(new RegExp(`/hermes/article:${a.id}$`));
  await expect(page.getByTestId("chat-scope")).toContainText("Статья · Регистрация через SIM");
  await tap(page, "Назад");
  await expect(page).toHaveURL(new RegExp(`/kb/${a.id}$`));
  // открыли чат по ссылке — «Назад» ведёт к своей странице
  await page.goto(`/hermes/task:${t.id}`);
  await expect(page.getByTestId("chat-scope")).toContainText("Задача · ");
  await expect(talk(page).locator(".u").first()).toBeVisible();
});
