// Этап 2, часть 2 в браузере против поддельного Hermes (playwright.chat.config.ts):
// сообщение → поток ответа и строки действий; «Разбить на шаги» → карточка → «Изменить»/«Подтвердить» → пункты в
// чек-листе → «Откатить»; «Остановить» из панели и из строки состояния; просьба о разрешении; сбой хода;
// «Гермесу» у пункта → подтверждение → Гермес отмечает пункт; счётчик на свёрнутой полосе; история после перезагрузки;
// настройки «Подключения», пробное уведомление, страница «Гермес в Telegram»; без прокрутки с чатом, полным данных.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { measure } from "./measure";

const FAKE = process.env.TH_FAKE_HERMES!; // задаёт playwright.chat.config.ts

async function fresh(api: APIRequestContext) {
  await api.post("/api/dev/reset", { data: {} });
  await api.post("/api/dev/hermes/reset");
  await api.post(`${FAKE}/_test/state`);
  // плагин Гермеса шлёт hello каждые 30 с — здесь вместо него
  await api.post("/api/hermes/events", { data: { events: [{ type: "hello" }] }, headers: { authorization: "Bearer e2e" } });
}

async function task(api: APIRequestContext, title: string, items: string[] = []) {
  const t = await (await api.post("/api/tasks", { data: { title } })).json();
  for (const text of items) await api.post(`/api/tasks/${t.id}/items`, { data: { text } });
  return (await (await api.get(`/api/tasks/${t.id}`)).json()) as { id: number; items: { id: number; text: string }[] };
}

const panel = (page: Page) => page.locator("aside.aside[aria-label='Гермес']");
const box = (page: Page) => panel(page).getByLabel("Сообщение Гермесу");
const send = async (page: Page, text: string) => {
  await expect(panel(page).getByRole("button", { name: "Отправить" })).toBeVisible();
  await box(page).fill(text);
  await box(page).press("Enter");
};
const idle = (page: Page) => expect(panel(page).getByRole("button", { name: "Отправить" })).toBeVisible({ timeout: 20_000 });

test("чат задачи: ответ потоком, предложение, «Подтвердить», «Откатить»", async ({ page, request }) => {
  await fresh(request);
  const t = await task(request, "Подготовить 20 аккаунтов");
  await page.goto(`/task/${t.id}`);
  await expect(panel(page).getByTestId("chat-scope")).toContainText("Задача · Подготовить 20 аккаунтов");

  // обычное сообщение: пузырь «я», строка действия словами, ответ потоком
  await send(page, "на двух старых почта не подтвердилась");
  await expect(panel(page).locator(".u").last()).toContainText("на двух старых почта не подтвердилась");
  await expect(panel(page)).toContainText("Читает задачу «Подготовить 20 аккаунтов»");
  await expect(panel(page).locator(".say").last()).toContainText("Принял: на двух старых почта не подтвердилась.");
  await idle(page);
  await expect(panel(page)).not.toContainText("get_task"); // без имён инструментов

  // «Разбить на шаги» в шапке задачи → карточка на подтверждение; в чек-листе пока ничего нет
  await page.getByRole("button", { name: "Разбить на шаги" }).click();
  const card = panel(page).locator(".conf", { hasText: "Чек-лист на 8 аккаунтов" });
  await expect(card).toContainText("нужно подтверждение", { timeout: 20_000 });
  await expect(card.locator("li")).toHaveCount(3);
  await idle(page);
  await expect(page.locator(".cl > li")).toHaveCount(0);

  // свёрнутая панель показывает, сколько ждёт подтверждения
  await panel(page).getByRole("button", { name: "Свернуть панель Гермеса" }).click();
  await expect(page.getByRole("button", { name: "Развернуть панель Гермеса" }).locator("b.num")).toHaveText("1");
  await page.getByRole("button", { name: "Развернуть панель Гермеса" }).click();

  // «Изменить»: снять один пункт, переименовать другой, подтвердить два
  await card.getByRole("button", { name: "Изменить" }).click();
  await card.getByRole("checkbox", { name: "Проверить отпечатки" }).click();
  await card.getByLabel("Пункт 1").fill("Завести 8 почт на новых прокси");
  await card.getByRole("button", { name: "Подтвердить 2" }).click();
  await expect(page.locator(".toast").last()).toContainText("Подтверждено: Чек-лист на 8 аккаунтов");
  await expect(card).toContainText("подтверждено");
  await expect(page.locator(".cl > li")).toHaveCount(2);
  await expect(page.locator(".cl")).toContainText("Завести 8 почт на новых прокси");
  await expect(page.locator(".cl")).not.toContainText("Проверить отпечатки");

  // в ленте — действие Гермеса «подтверждено вами» с «Откатить»; откат убирает оба пункта
  const act = panel(page).locator(".acts2 > div", { hasText: "подтверждено вами" });
  await expect(act).toHaveCount(1);
  await act.getByRole("button", { name: "Откатить" }).click();
  await expect(page.locator(".cl > li")).toHaveCount(0);
  await expect(act).toContainText("откачено");

  // история переживает перезагрузку: сообщения, карточка, действие
  await page.reload();
  await expect(panel(page).locator(".u", { hasText: "на двух старых почта не подтвердилась" })).toBeVisible();
  await expect(panel(page).locator(".conf", { hasText: "Чек-лист на 8 аккаунтов" })).toContainText("подтверждено");
  await expect(panel(page).locator(".acts2")).toContainText("откачено");

  // «Не надо» у нового предложения
  await send(page, "разбей ещё раз");
  const again = panel(page).locator(".conf").last();
  await expect(again).toContainText("нужно подтверждение", { timeout: 20_000 });
  await idle(page);
  await again.getByRole("button", { name: "Не надо" }).click();
  await expect(again).toContainText("не надо");
  await expect(page.locator(".cl > li")).toHaveCount(0);
});

test("«Остановить»: из панели и из строки состояния", async ({ page, request }) => {
  await fresh(request);
  const t = await task(request, "Сверить расходы на прокси");
  await page.goto(`/task/${t.id}`);
  await expect(panel(page).getByTestId("chat-scope")).toContainText("Задача · Сверить расходы на прокси");
  await send(page, "расскажи долго про прокси");
  await expect(panel(page).locator(".say").last()).toContainText("слово3", { timeout: 15_000 });
  // строка состояния знает, что это чат этой задачи, и даёт «Остановить»
  await expect(page.locator(".hsb").first()).toContainText("чат задачи");
  await expect(page.locator(".hsb").first()).toHaveAttribute("data-job", new RegExp(`^taskhub-task-${t.id}-`));
  await panel(page).getByRole("button", { name: "Остановить ответ Гермеса" }).click();
  await expect(panel(page)).toContainText("Остановлено", { timeout: 15_000 });
  await idle(page);

  // второй раз — кнопкой в строке состояния, с другой страницы
  await send(page, "ещё раз долго");
  await expect(panel(page).locator(".say").last()).toContainText("слово2", { timeout: 15_000 });
  await page.reload(); // страницу открыли посреди ответа: просьба видна один раз
  await expect(panel(page).locator(".say").last()).toContainText("слово4", { timeout: 15_000 });
  await expect(panel(page).locator(".u").filter({ hasText: "ещё раз долго" })).toHaveCount(1);
  await page.goto("/");
  const stopBtn = page.locator(".hsb").first().getByRole("button", { name: "Остановить" });
  await expect(stopBtn).toBeVisible({ timeout: 10_000 });
  await stopBtn.click();
  await expect(stopBtn).toHaveCount(0, { timeout: 15_000 }); // ход остановлен — кнопка ушла вместе с делом
  await expect.poll(async () => (await (await request.get("/api/chat", { params: { task_id: t.id } })).json()).busy,
    { timeout: 15_000 }).toBe(false);
  await page.goto(`/task/${t.id}`);
  await expect(panel(page).locator(".say").last()).toContainText("слово0"); // начатый ответ остался в ленте
  await idle(page);
});

test("общий чат: разрешение, сбой, «Собрать день»", async ({ page, request }) => {
  await fresh(request);
  await page.goto("/");
  await expect(panel(page).getByTestId("chat-scope")).toContainText("Общий чат · ");

  await send(page, "разреши почистить папку");
  const ask = panel(page).locator(".conf.ask");
  await expect(ask).toContainText("Удалить папку build/tmp", { timeout: 15_000 });
  await expect(page.locator(".hsb").first()).toContainText("ждёт", { ignoreCase: true });
  await ask.getByRole("button", { name: "Разрешить один раз" }).click();
  await expect(panel(page).locator(".say").last()).toContainText("Разрешено, удалил.");
  await expect(ask).toHaveCount(0);
  await idle(page);

  await send(page, "сломайся");
  await expect(panel(page).locator(".say.err")).toContainText("модель не ответила", { timeout: 15_000 });
  await idle(page);

  // «Собрать день» уходит в общий чат
  await page.getByRole("button", { name: "Собрать день" }).click();
  await expect(panel(page).locator(".u").last()).toContainText("Собери мне день");
  await idle(page);
});

test("«Гермесу» у пункта: подтверждение → Гермес делает пункт сам", async ({ page, request }) => {
  await fresh(request);
  const t = await task(request, "Подготовить 20 аккаунтов", ["Завести 8 почт", "Профили в антидетекте"]);
  await page.goto(`/task/${t.id}`);
  const row = page.locator(".cl > li", { hasText: "Профили в антидетекте" });
  await row.getByRole("button", { name: "Гермесу" }).click();
  await row.getByRole("button", { name: "Отмена" }).click(); // передумал — ничего не случилось
  await expect(page.locator("div.prog")).not.toContainText("у Гермеса");
  await row.getByRole("button", { name: "Гермесу" }).click();
  await row.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page.locator(".toast").last()).toContainText("Пункт у Гермеса");
  await expect(panel(page).locator(".u").last()).toContainText("Возьми пункт чек-листа «Профили в антидетекте»");
  await expect(panel(page).locator(".say").last()).toContainText("Сделал пункт и записал «Что сделано».", { timeout: 15_000 });
  await idle(page);
  await expect(row.getByRole("checkbox", { name: "Профили в антидетекте" })).toHaveAttribute("aria-checked", "true");
  await expect(row.locator(".done-n")).toContainText("Сделал сам");
});

const hooks = async (api: APIRequestContext) => (await (await api.get(`${FAKE}/_test/state`)).json()).webhooks as string[];
/** Часы Екатеринбурга через min минут: день и ЧЧ:ММ */
const ekb = (min = 0) => {
  const s = new Date(Date.now() + min * 60_000 + 5 * 3600_000).toISOString();
  return { day: s.slice(0, 10), hhmm: s.slice(11, 16) };
};

test("дайджест и напоминание приходят сами, отказ виден в «Настройках»", async ({ page, request }) => {
  await fresh(request);
  const soon = ekb(8), text = `${soon.hhmm} — Созвон с провайдером, 20 мин`;
  await request.patch("/api/settings", { data: { digest_morning: ekb().hhmm, digest_evening_on: false } });
  const t = await (await request.post("/api/tasks", { data: { title: "Созвон с провайдером", day: soon.day, time: soon.hhmm, estimate_min: 20 } })).json();
  await request.post("/api/dev/notices");
  const got = await hooks(request);
  expect(got).toHaveLength(2);
  expect(got[0]).toMatch(/^Доброе утро\./);
  expect(got[1]).toBe(text);
  await request.post("/api/dev/notices"); // следующий проход ничего не повторяет
  expect(await hooks(request)).toHaveLength(2);

  // напоминание осталось в чате задачи
  await page.goto(`/task/${t.id}`);
  await expect(panel(page).locator(".say.first")).toContainText(text);
  await expect(panel(page).locator(".say.first")).toContainText(/написал первым · в Telegram \d\d:\d\d/);

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.screenshot({ path: "test-results/shots/task-reminder-1366.png" });

  // «Настройки»: дошёл ли дайджест; за сколько напоминать
  await page.goto("/settings");
  const dig = page.locator("section#digests"), lead = page.locator("section#reminders").getByLabel("remind_min");
  await expect(dig).toContainText(/последний пришёл сегодня, \d\d:\d\d/);
  await expect(dig.locator(".err")).toHaveCount(0);
  await expect(lead).toHaveValue("10");
  const saved = async () => (await (await request.get("/api/settings")).json()).remind_min;
  await lead.selectOption({ label: "за час" });
  await expect.poll(saved).toBe(60);
  await lead.selectOption({ label: "не напоминать" });
  await expect.poll(saved).toBe(0);

  // Telegram не принял вечерний — причина на месте, а не «всё в порядке»
  await request.post(`${FAKE}/_test/state`, { data: { hook_error: "bot was blocked by the user" } });
  await request.patch("/api/settings", { data: { digest_evening: ekb().hhmm, digest_evening_on: true } });
  await request.post("/api/dev/notices");
  await page.reload();
  await expect(dig.locator(".err")).toContainText(/не пришёл сегодня, \d\d:\d\d: .*bot was blocked by the user/);
  await expect(dig).toContainText("последний пришёл сегодня"); // утренний
  const bad: string[] = [];
  for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    bad.push(...(await measure(page)).map((m) => `${size.width}: ${m}`));
    for (const id of ["digests", "reminders"]) {
      await page.locator(`section#${id}`).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/shots/settings-${id}-${size.width}.png` });
    }
  }
  expect(bad, bad.join("\n")).toEqual([]);
});

test("подключения, пробное уведомление, «Гермес в Telegram»", async ({ page, request }) => {
  await fresh(request);
  await page.goto("/settings");
  const conn = page.locator("section#conn");
  await expect(conn).toContainText("Hermes 1.0.8");
  await expect(conn).toContainText("целей пока нет — подсказывать нечего");
  // цель есть — у Гермеса одно задание: дайджесты Task Hub отправляет сам
  await request.post("/api/goals", { data: { name: "Посты", kind: "level", target: 3 } });
  await conn.getByRole("button", { name: "Сверить" }).click();
  await expect(conn).toContainText("Гермес готовит их к утреннему дайджесту");
  const jobs = (await (await request.get(`${FAKE}/_test/state`)).json()).jobs as { name: string; deliver: string }[];
  expect(jobs.map((j) => [j.name, j.deliver])).toEqual([["Task Hub · Цели", "local"]]);
  await request.post(`${FAKE}/_test/state`, { data: { jobs: { "Task Hub · Цели": { last_status: "error", last_error: "модель не ответила" } } } });
  await conn.getByRole("button", { name: "Проверить" }).click();
  await expect(conn).toContainText("не сработали: модель не ответила");
  await conn.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/shots/settings-conn-1440.png" });
  expect((await request.patch("/api/settings", { data: { digest_morning_on: false } })).ok()).toBeTruthy();

  await conn.getByRole("button", { name: "Отправить пробное" }).click();
  await expect(page.locator(".toast").last()).toContainText("Пробное сообщение ушло в Telegram");
  expect((await hooks(request)).at(-1)).toContain("Task Hub на связи");

  await conn.getByRole("link", { name: "Что приходит" }).click();
  await expect(page).toHaveURL(/\/settings\/telegram$/);
  await expect(page.locator("h1")).toHaveText("Гермес в Telegram");
  // утренний выключен выше — в примере только вечерний итог
  const phone = page.getByLabel("Пример переписки с ботом");
  await expect(phone).toContainText("Итог дня");
  await expect(phone).not.toContainText("Доброе утро");
  await expect(phone).toContainText("15:30 — Созвон с провайдером, 20 мин");
  await expect(page.locator(".scr-tg")).toContainText("За 10 минут");
  await expect(page.locator(".scr-tg")).toContainText("Что можно писать ему");
  for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    expect(await measure(page), `«Гермес в Telegram» ${size.width}`).toEqual([]);
    await page.screenshot({ path: `test-results/shots/telegram-${size.width}.png` });
  }
});

test("без прокрутки: экран задачи с длинным чатом", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await request.post(`${FAKE}/_test/state`);
  const day = await (await request.get("/api/day")).json();
  const id = day.now_id || (await (await request.get("/api/tasks")).json())[0].id;
  await page.goto(`/task/${id}`);
  for (const text of ["первое сообщение с длинным текстом, чтобы лента заполнилась и ушла за край панели справа",
    "второе", "разбей на шаги", "третье"]) {
    await send(page, text);
    await idle(page);
  }
  const bad: string[] = [];
  for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(300);
    const m = await measure(page);
    if (m.length) bad.push(`${size.width}×${size.height}: ${m.join("; ")}`);
    // лента листается внутри панели, поле ввода остаётся на месте
    const inView = await box(page).evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight);
    if (!inView) bad.push(`${size.width}×${size.height}: поле ввода ушло за край`);
    await page.screenshot({ path: `test-results/shots/chat-${size.width}.png` });
  }
  expect(bad, bad.join("\n")).toEqual([]);
});

// Этап 6: чат = область страницы; «Новый разговор», «Прошлые разговоры» (только чтение), чат цели и статьи
async function mcp(api: APIRequestContext, name: string, args: Record<string, unknown>) {
  const headers = { Accept: "application/json, text/event-stream", "Content-Type": "application/json",
    "MCP-Protocol-Version": "2025-06-18", Authorization: "Bearer e2e" };
  await api.post("/mcp", { headers, data: { jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } } });
  const r = await (await api.post("/mcp", { headers, data: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } } })).json();
  expect(r.result.isError, JSON.stringify(r.result)).toBeFalsy();
  return JSON.parse(r.result.content[0].text);
}

test("шаблон и тип со слов: «Описать Гермесу» на компьютере, шаги в карточке, «Подтвердить» и «Откатить» сразу видны в списке", async ({ page, request }) => {
  await fresh(request);
  await page.goto("/templates");
  // пусто: кнопка и в шапке, и посередине — главная, как на макете
  await expect(page.getByRole("heading", { name: "Шаблонов цепочек нет" })).toBeVisible();
  await expect(page.locator(".top").getByRole("button", { name: "Описать Гермесу" })).toBeEnabled();
  await expect(page.locator(".empty .chip")).toHaveText("партия: прокси, аккаунты, регистрация, прогрев 5 дней, постинг");
  await page.locator(".empty").getByRole("button", { name: "Описать Гермесу" }).click();
  const dlg = page.getByRole("dialog", { name: "Описать Гермесу" });
  const words = dlg.getByLabel("Что за шаблон");
  await expect(words).toBeFocused();
  await expect(dlg.getByRole("button", { name: "Отправить" })).toBeDisabled();
  for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    expect(await measure(page), `окно «Описать Гермесу» ${size.width}`).toEqual([]);
  }
  // закрыли окно мимо — написанное не пропало
  await words.fill("прокси, подготовка, прогрев пять дней");
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await page.locator(".top").getByRole("button", { name: "Описать Гермесу" }).click();
  await expect(words).toHaveValue("прокси, подготовка, прогрев пять дней");
  await dlg.getByRole("button", { name: "Отправить" }).click();
  await expect(dlg).toHaveCount(0);

  // панель развернулась сама: просьба и карточка, в ней видно, что внутри; до «Подтвердить» шаблона нет
  await expect(panel(page).getByTestId("chat-scope")).toContainText("Конвейер");
  await expect(panel(page).locator(".u").last()).toContainText("Собери шаблон цепочки: прокси, подготовка, прогрев пять дней");
  const card = panel(page).locator(".conf", { hasText: "Шаблон «Партия»" });
  await expect(card).toContainText("нужно подтверждение", { timeout: 20_000 });
  await expect(card.getByTestId("proposal-inside").last()).toContainText("3. Прогрев — день 0–4, день");
  await idle(page);
  await expect(page.getByRole("heading", { name: "Шаблонов цепочек нет" })).toBeVisible();
  await card.getByRole("button", { name: /^Подтвердить/ }).click();
  await expect(card).toContainText("подтверждено");
  await expect(page.locator(".tlist")).toContainText("Партия");
  await page.goto("/types");
  await expect(page.locator(".tlist")).toContainText("Прогрев");

  // тип: своя подсказка в окне, отправка с клавиатуры, написанное для шаблона сюда не попало
  await page.locator(".top").getByRole("button", { name: "Описать Гермесу" }).click();
  const kind = dlg.getByLabel("Что за тип задачи");
  await expect(kind).toHaveValue("");
  await kind.fill("проверка прокси, 30 минут, утром");
  await kind.press("Control+Enter");
  await expect(dlg).toHaveCount(0);
  await expect(panel(page).locator(".u").last()).toContainText("Заведи тип задачи: проверка прокси, 30 минут, утром");
  await idle(page);

  // «Откатить» убирает и шаблон, и тип — список пустеет сам
  await panel(page).locator(".acts2 > div", { hasText: "подтверждено вами" }).getByRole("button", { name: "Откатить" }).click();
  await expect(page.getByRole("heading", { name: "Типов задач нет" })).toBeVisible();
  await expect(page.locator(".empty").getByRole("button", { name: "Описать Гермесу" })).toBeVisible();
});

test("чаты по разделам: подпись, «Новый разговор», прошлый только для чтения, чат цели и статьи", async ({ page, request }) => {
  await fresh(request);
  // общий чат дня: подпись с датой, разговор → «Новый разговор» → пусто с подсказками
  await page.goto("/");
  await expect(panel(page).getByTestId("chat-scope")).toContainText(/Общий чат · (пн|вт|ср|чт|пт|сб|вс), \d+ /);
  await send(page, "что у меня сегодня?");
  await expect(panel(page).locator(".say").last()).toContainText("Принял: что у меня сегодня?.", { timeout: 15_000 });
  await idle(page);
  await panel(page).getByRole("button", { name: "Новый разговор" }).click();
  const freshBox = panel(page).getByTestId("chat-fresh");
  await expect(freshBox).toContainText("Новый разговор");
  await expect(freshBox.getByRole("button", { name: "Собери день" })).toBeVisible();
  await expect(panel(page).locator(".u")).toHaveCount(0);
  // «Прошлые разговоры» → вчерашний… сегодняшний закрытый → только чтение, писать некуда
  await panel(page).getByRole("button", { name: "Прошлые разговоры" }).click();
  const past = panel(page).getByTestId("past-list");
  await expect(past).toContainText("Общий чат: каждое утро новый");
  await expect(past).toContainText("«что у меня сегодня?»");
  for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    expect(await measure(page), `список прошлых разговоров ${size.width}`).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await past.getByRole("menuitem").filter({ hasText: "что у меня сегодня?" }).click();
  await expect(panel(page).getByTestId("chat-readonly")).toContainText("только чтение");
  await expect(panel(page).locator(".u")).toContainText("что у меня сегодня?");
  await expect(box(page)).toHaveCount(0);
  await expect(panel(page).getByTestId("chat-roc")).toContainText("сюда не пишут");
  expect(await measure(page), "прошлый разговор").toEqual([]);
  await panel(page).getByRole("button", { name: "К текущему разговору" }).click();
  await expect(box(page)).toBeVisible();
  await expect(panel(page).locator(".u")).toHaveCount(0);

  // чат цели: своя подпись и своя лента — в общий чат его сообщения не попадают
  const g = await (await request.post("/api/goals", { data: { name: "Английский до B1", kind: "result",
    milestones: [{ name: "Тест A2", day: "2027-01-20" }, { name: "Тест B1", day: "2027-09-01" }] } })).json();
  await page.goto(`/goals/${g.id}`);
  await expect(panel(page).getByTestId("chat-scope")).toHaveText("Цель · Английский до B1");
  await expect(box(page)).toHaveAttribute("placeholder", "Написать про эту цель…");
  await send(page, "как успеть к сентябрю?");
  await expect(panel(page).locator(".say").last()).toContainText("Принял: как успеть к сентябрю?.", { timeout: 15_000 });
  await idle(page);
  await page.goto("/");
  await expect(panel(page).getByTestId("chat-scope")).toContainText("Общий чат");
  await expect(panel(page).getByTestId("chat-stream")).not.toContainText("как успеть к сентябрю?");
  await page.goto("/goals");
  await expect(panel(page).getByTestId("chat-scope")).toContainText("Цель · ");

  // статья: вкладки панели, правка Гермеса карточкой в чате статьи
  const a = await (await request.post("/api/kb/articles", { data: { title: "Регистрация через SIM", kind: "guide", section: "Аккаунты",
    body: "1. Взять номер.\n2. Если код не пришёл за 3 минуты, отмените номер." } })).json();
  await mcp(request, "propose_article_edit", { article_id: a.id, why: "коды приходят на 4-й минуте",
    edits: [{ find: "3 минуты", replace: "5 минут" }] });
  await page.goto(`/kb/${a.id}`);
  const side = page.locator("aside.aside[aria-label='Гермес и история статьи']");
  await expect(side.getByTestId("chat-scope")).toContainText("Статья · Регистрация через SIM");
  await expect(side.getByRole("tab", { name: /^Гермес/ }).locator(".dot")).toHaveCount(1);
  await expect(side.getByTestId("kb-edit-card")).toContainText("коды приходят на 4-й минуте");
  await expect(side.getByLabel("Сообщение Гермесу")).toHaveAttribute("placeholder", "Попросить Гермеса про эту статью…");
  await side.getByRole("tab", { name: /^История версий/ }).click();
  await expect(side.getByTestId("versions").locator("li")).toHaveCount(1);
  await side.getByRole("tab", { name: /^Комментарии/ }).click();
  await expect(side.getByLabel("Комментарий к статье")).toBeVisible();
  for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    expect(await measure(page), `статья с вкладками ${size.width}`).toEqual([]);
  }
});
