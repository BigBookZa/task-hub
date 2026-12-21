// Этап 2, часть 2 в браузере против поддельного Hermes (playwright.chat.config.ts):
// сообщение → поток ответа и строки действий; «Разбить на шаги» → карточка → «Изменить»/«Подтвердить» → пункты в
// чек-листе → «Откатить»; «Остановить» из панели и из строки состояния; просьба о разрешении; сбой хода;
// «Гермесу» у пункта → подтверждение → Гермес отмечает пункт; счётчик на свёрнутой полосе; история после перезагрузки;
// настройки «Подключения», пробное уведомление, страница «Гермес в Telegram»; без прокрутки с чатом, полным данных.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { measure } from "./measure";

const FAKE = "http://127.0.0.1:8795";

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
  await expect(panel(page).locator(".ah")).toContainText("по этой задаче");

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
  await expect(panel(page).locator(".ah")).toContainText("по этой задаче");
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
  await expect(panel(page).locator(".ah")).toContainText("в сети");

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

test("подключения, пробное уведомление, «Гермес в Telegram»", async ({ page, request }) => {
  await fresh(request);
  await page.goto("/settings");
  const conn = page.locator("section#conn");
  await expect(conn).toContainText("Hermes 1.0.8");
  await conn.getByRole("button", { name: "Сверить" }).click();
  await expect(conn).toContainText("Утренний дайджест, Вечерний дайджест — в расписании Гермеса");
  const jobs = (await (await request.get(`${FAKE}/_test/state`)).json()).jobs as { name: string; schedule_display: string }[];
  expect(jobs.map((j) => j.name).sort()).toEqual(["Task Hub · Вечерний дайджест", "Task Hub · Утренний дайджест"]);

  // утренний дайджест выключен — задание у Гермеса удаляется
  const off = await request.patch("/api/settings", { data: { digest_morning_on: false } });
  expect(off.ok()).toBeTruthy();
  await expect.poll(async () => ((await (await request.get(`${FAKE}/_test/state`)).json()).jobs as unknown[]).length,
    { timeout: 10_000 }).toBe(1);

  await conn.getByRole("button", { name: "Отправить пробное" }).click();
  await expect(page.locator(".toast").last()).toContainText("Пробное сообщение ушло в Telegram");
  const hooks = (await (await request.get(`${FAKE}/_test/state`)).json()).webhooks as string[];
  expect(hooks.at(-1)).toContain("Task Hub на связи");

  await conn.getByRole("link", { name: "Что приходит" }).click();
  await expect(page).toHaveURL(/\/settings\/telegram$/);
  await expect(page.locator("h1")).toHaveText("Гермес в Telegram");
  // утренний выключен выше — в примере только вечерний итог
  const phone = page.getByLabel("Пример переписки с ботом");
  await expect(phone).toContainText("Итог дня");
  await expect(phone).not.toContainText("Доброе утро");
  await expect(page.locator(".scr-tg")).toContainText("Что можно писать ему");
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
