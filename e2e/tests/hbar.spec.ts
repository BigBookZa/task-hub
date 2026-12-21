// Строка состояния Гермеса в браузере: события, как их шлёт плагин Hermes, → полоса над всем окном.
// Состояния, слова без имён инструментов, «Открыть», два дела рядом, «ещё N» и сворачивание, метка во вкладке,
// «Закрыть» ошибку, «Откатить» после «Готово», шапка панели «в сети / не подключён», полоса на каждом экране.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const AUTH = { authorization: "Bearer e2e" };
const ev = async (api: APIRequestContext, ...events: object[]) => {
  const r = await api.post("/api/hermes/events", { data: { events }, headers: AUTH });
  expect(r.ok()).toBeTruthy();
  expect((await r.json()).ok).toBe(true);
};
const mcp = async (api: APIRequestContext, name: string, args: object) => {
  const h = { ...AUTH, accept: "application/json, text/event-stream" };
  await api.post("/mcp", { headers: h, data: { jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } } });
  const r = await (await api.post("/mcp", { headers: h, data: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } } })).json();
  expect(r.result?.isError).toBeFalsy();
};
const bar = (page: Page) => page.locator(".hsb").first();

test("строка состояния Гермеса", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await request.post("/api/dev/hermes/reset");
  const t = await (await request.post("/api/tasks", { data: { title: "Подготовить 20 аккаунтов" } })).json();
  const it = (await (await request.post(`/api/tasks/${t.id}/items`, { data: { text: "Завести 8 почт" } })).json()).items[0];

  // не подключён: серая строка, панель справа — «не подключён»
  await page.goto("/");
  await expect(bar(page)).toHaveClass(/k-off/);
  await expect(bar(page)).toContainText("Гермес не подключён");
  await expect(page.locator(".aside .ah span").first()).toHaveText("не подключён");

  // на связи, дел нет: тихая строка, экран не прыгает (полоса той же высоты)
  const h0 = await bar(page).boundingBox();
  await ev(request, { type: "hello" });
  await expect(bar(page)).toContainText("Гермес свободен");
  await expect(page.locator(".aside .ah span").first()).toHaveText("в сети");
  expect((await bar(page).boundingBox())!.height).toBe(h0!.height);

  // думает → выполняет: человеческие слова и имя задачи, без имени инструмента
  await ev(request, { type: "start", job: "tg1", source: "telegram", title: "прокси готовы" });
  await expect(bar(page)).toContainText("Гермес думает");
  await expect(bar(page)).toContainText("Разбирает сообщение «прокси готовы» из Telegram");
  await ev(request, { type: "state", job: "tg1", state: "work", tool: "mcp__taskhub__check_item", args: { item_id: it.id } });
  await expect(bar(page)).toContainText("Отмечает пункты чек-листа в «Подготовить 20 аккаунтов»");
  await expect(bar(page)).not.toContainText("check_item");
  await expect(bar(page)).toContainText("из Telegram не остановить");
  await bar(page).getByRole("link", { name: "Открыть" }).click();
  await expect(page).toHaveURL(new RegExp(`/task/${t.id}$`));
  await expect(bar(page)).toContainText("Гермес выполняет"); // полоса и на экране задачи

  // ждёт вас: жёлтая полоса, метка во вкладке и на значке
  await ev(request, { type: "start", job: "c1", source: "chat", task_id: t.id },
    { type: "state", job: "c1", state: "wait", what: "Предложил чек-лист на 8 аккаунтов — нужно «Подтвердить»" });
  const segs = page.locator(".hs-seg");
  await expect(segs).toHaveCount(2); // два дела — рядом
  await expect(segs.first()).toHaveClass(/k-wait/); // важнее — первым
  await expect(page.locator(".hs-exp")).toHaveCount(0);
  await expect(page).toHaveTitle("● Ждёт вас — Task Hub");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/favicon-wait.svg");

  // третье дело: «ещё 1», развернуть — каждое дело своей строкой, поверх экрана
  await ev(request, { type: "start", job: "cr1", source: "schedule", title: "Утренний дайджест", cron_id: "j1" },
    { type: "state", job: "cr1", state: "write" });
  const exp = page.locator(".hs-exp");
  await expect(exp).toHaveText(/ещё 1/);
  const mainBox = await page.locator(".main").boundingBox();
  await exp.click();
  await expect(page.locator(".hsx .hsb")).toHaveCount(3);
  await expect(page.locator(".hs-sum")).toContainText("Гермес: 3 дела");
  await expect(page.locator(".hs-sum")).toContainText("одно ждёт вас");
  await expect(page.locator(".hsx")).toContainText("«Утренний дайджест»"); // имя задания
  expect((await page.locator(".main").boundingBox())!.y).toBe(mainBox!.y); // экран не сдвинулся
  await exp.click();
  await expect(page.locator(".hsx")).toHaveCount(0);
  await exp.click();
  await expect(page.locator(".hsx")).toHaveCount(1);
  // дело закончилось — осталось два, полоса свернулась сама
  await ev(request, { type: "end", job: "cr1", stopped: true });
  await expect(page.locator(".hsx")).toHaveCount(0);
  await expect(page.locator(".hs-exp")).toHaveCount(0);
  await expect(segs).toHaveCount(2);

  // ошибка: красная, висит, пока не закроют; вкладка — «● Ошибка»
  await ev(request, { type: "end", job: "c1", stopped: true }, { type: "end", job: "tg1", ok: false, error: "задача уже закрыта" });
  await expect(bar(page)).toHaveClass(/k-error/);
  await expect(bar(page)).toContainText("Гермес не смог");
  await expect(page).toHaveTitle("● Ошибка — Task Hub");
  await page.getByRole("button", { name: "Закрыть ошибку" }).click();
  await expect(bar(page)).toContainText("Гермес свободен");
  await expect(page).toHaveTitle("Задача — Task Hub");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/favicon.svg");

  // готово: настоящее действие Гермеса по MCP → «Откатить» его отменяет
  await ev(request, { type: "start", job: "c2", source: "chat", task_id: t.id },
    { type: "state", job: "c2", state: "work", tool: "mcp__taskhub__add_checklist_item", args: { task_id: t.id } });
  await expect(bar(page)).toContainText("Добавляет пункты чек-листа в «Подготовить 20 аккаунтов»");
  await mcp(request, "add_checklist_item", { task_id: t.id, text: "Проверить отпечатки" });
  await ev(request, { type: "end", job: "c2", ok: true });
  await expect(bar(page)).toHaveClass(/k-done/);
  await expect(bar(page)).toContainText("Добавил пункты чек-листа");
  await expect(bar(page)).toContainText(/скроется через \d+ с/);
  await expect(page.getByText("Проверить отпечатки", { exact: true })).toBeVisible();
  await bar(page).getByRole("button", { name: "Откатить" }).click();
  await expect(page.getByText("Проверить отпечатки", { exact: true })).toHaveCount(0);
  const j = await (await request.get("/api/journal?actor=hermes")).json();
  expect(j[0].undone_by).toBeTruthy();

  // полоса на каждом экране
  for (const path of ["/", "/carry", "/backlog", "/chains", "/templates", "/types", "/journal", "/settings", "/nope"]) {
    await page.goto(path);
    await expect(bar(page)).toBeVisible();
    const b = (await bar(page).boundingBox())!;
    expect(b.y).toBe(0);
    expect(b.height).toBe(38);
  }
});
