// Сценарий этапа 5 «Справочник»: пусто → «+ Инструкция» со скриншотом через Ctrl+V → просмотр → v2 → «Сравнить» →
// «Вернуть v1» = v3 → статья у задачи и «Используется в» → статья шага шаблона и типа приходит в задачу цепочки,
// «Подробнее в Справочнике» → поиск → «В статью» → удалить и «Отменить».
// Демо: карточка правки Гермеса «Принять» → «Гермес, вы приняли»; «Изменить» открывает правку с текстом Гермеса.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const toastUndo = (page: Page, text: string | RegExp) =>
  page.locator(".toast").filter({ hasText: text }).getByRole("button", { name: "Отменить" });

const aidOf = (page: Page) => Number(page.url().match(/\/kb\/(\d+)/)![1]);

async function today(api: APIRequestContext): Promise<string> {
  return (await (await api.get("/api/counts")).json()).today;
}

/** Вставить картинку в поле текста так, как это делает Ctrl+V из буфера: событие paste с файлом PNG. */
async function pasteScreenshot(page: Page) {
  await page.getByLabel("Текст статьи").evaluate(async (el) => {
    const c = document.createElement("canvas");
    c.width = 40; c.height = 24;
    const g = c.getContext("2d")!;
    g.fillStyle = "#2f6f5e"; g.fillRect(0, 0, 40, 24);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/png"));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
}

/** Этап 6: история версий — вкладка панели статьи рядом с «Гермес» и «Комментарии». */
async function vers(page: Page) {
  const tab = page.getByRole("tab", { name: /^История версий/ });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  return page.getByTestId("versions");
}

async function mcp(api: APIRequestContext, name: string, args: Record<string, unknown>) {
  const headers = { Accept: "application/json, text/event-stream", "Content-Type": "application/json",
    "MCP-Protocol-Version": "2025-06-18", Authorization: "Bearer e2e" };
  await api.post("/mcp", { headers, data: { jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } } });
  const r = await (await api.post("/mcp", { headers, data: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } } })).json();
  expect(r.result.isError, JSON.stringify(r.result)).toBeFalsy();
  return JSON.parse(r.result.content[0].text);
}

test("справочник: статья со скриншотом → версии → сравнить и вернуть → привязки → поиск → «В статью» → удалить и вернуть", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  const day = await today(request);
  const task = await (await request.post("/api/tasks", { data: { title: "Проверить прокси партии 7", day, part: "morning" } })).json();

  // 1. Пустой справочник → «+ Инструкция»
  await page.goto("/kb");
  await expect(page.getByText("Справочник пуст")).toBeVisible();
  await page.getByRole("link", { name: "+ Инструкция" }).click();
  await expect(page).toHaveURL(/\/kb\/new$/);
  await page.getByLabel("Название статьи").fill("Проверка прокси");
  await page.getByLabel("Раздел", { exact: true }).fill("Конвейер");
  await page.getByLabel("Текст статьи").fill("Проверяем каждый прокси до регистрации.\n\n### Порядок\n1. Открыть чекер.\n2. Вставить список прокси.\n");

  // 2. Скриншот через Ctrl+V: файл загружен, в тексте ссылка на него, в просмотре картинка
  await pasteScreenshot(page);
  await expect(page.getByTestId("kb-upload")).toContainText("загружен");
  await expect(page.getByLabel("Текст статьи")).toHaveValue(/!\[Скриншот\]\(files\/[^)]+\.png\)/);
  await page.getByRole("button", { name: "Просмотр", exact: true }).click();
  const img = page.getByTestId("kb-preview").locator("img");
  await expect(img).toHaveCount(1);
  const src = (await img.getAttribute("src"))!;
  expect(src).toMatch(/^\/files\/.+\.png$/);
  const file = await request.get(src);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("image/png");
  await expect(page.getByTestId("kb-preview").locator("h3")).toHaveText("Порядок");
  await expect(page.getByTestId("kb-preview").locator("ol li")).toHaveCount(2);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await page.getByRole("button", { name: "Сохранить первую версию" }).click();
  await expect(page).toHaveURL(/\/kb\/\d+$/);
  const aid = aidOf(page);
  const art = page.getByTestId("article");
  await expect(art.locator("h2")).toHaveText("Проверка прокси");
  await expect(art).toContainText("версия 1");
  await expect(art.locator(".mdv img")).toHaveAttribute("src", src);
  await expect(page.locator(".kbl")).toContainText("Конвейер");
  await expect((await vers(page)).locator("li")).toHaveCount(1);

  // 3. Правка → v2 с подписью
  await art.getByRole("link", { name: "Править" }).click();
  await expect(page).toHaveURL(new RegExp(`/kb/${aid}/edit$`));
  await page.getByLabel("Текст статьи").fill((await page.getByLabel("Текст статьи").inputValue()).replace("2. Вставить список прокси.", "2. Вставить список прокси.\n3. Мёртвые прокси вернуть продавцу."));
  await expect(page.getByTestId("dirty")).toContainText("текст");
  await page.getByLabel("Что изменили").fill("шаг про мёртвые прокси");
  await page.getByRole("button", { name: "Сохранить версию 2" }).click();
  await expect(page).toHaveURL(new RegExp(`/kb/${aid}$`));
  await expect((await vers(page)).locator("li")).toHaveCount(2);
  await expect((await vers(page)).locator("li").first()).toContainText("вы: шаг про мёртвые прокси");
  await expect(art).toContainText("Мёртвые прокси вернуть продавцу");

  // 4. «Сравнить» → вставка видна → «Вернуть v1» = v3
  await (await vers(page)).getByRole("link", { name: "Сравнить" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/kb/${aid}/compare\\?a=1&b=2`));
  await expect(page.getByTestId("cmp-stat")).toContainText("+ 1 вставка");
  await expect(page.getByTestId("kb-compare").locator("ins").first()).toContainText("Мёртвые прокси");
  await page.getByRole("button", { name: "Вернуть v1" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Текст v1 вернулся версией 3" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/kb/${aid}$`));
  await expect((await vers(page)).locator("li")).toHaveCount(3);
  await expect((await vers(page)).locator("li").first()).toContainText("вернул v1");
  await expect(art).not.toContainText("Мёртвые прокси");

  // 5. Статья у задачи: «+ привязать статью» → чип → «Используется в» на статье
  await page.goto(`/task/${task.id}`);
  const ta = page.getByTestId("task-articles");
  await ta.getByRole("button", { name: "+ привязать статью" }).click();
  await page.locator(".dlg").getByRole("button", { name: /Проверка прокси/ }).click();
  await expect(ta.locator(".achip")).toHaveCount(1);
  await expect(ta).toContainText("Проверка прокси");
  await ta.getByRole("link", { name: /Проверка прокси/ }).click();
  await expect(page).toHaveURL(new RegExp(`/kb/${aid}$`));
  await expect(page.getByTestId("used-in")).toContainText("Проверить прокси партии 7");

  // 6. Статья шага шаблона и типа: задача цепочки получает её сама, «Подробнее в Справочнике →» в подсказке
  const type = await (await request.post("/api/types", { data: { name: "Проба прокси", hint: "Проверить прокси чекером." } })).json();
  await page.goto("/types");
  await page.getByRole("link", { name: /Проба прокси/ }).first().click();
  const tr = page.getByTestId("type-article");
  await tr.getByRole("button", { name: "выбрать статью" }).click();
  await page.locator(".dlg").getByRole("button", { name: /Проверка прокси/ }).click();
  await expect(tr).toContainText("Проверка прокси");
  expect((await (await request.get(`/api/types/${type.id}`)).json()).article?.id).toBe(aid);
  const tpl = await (await request.post("/api/templates", { data: { name: "Проба цепочки", steps: [
    { title: "Проверить прокси", type_id: type.id, short: "Прокси", day_offset: 0, duration_days: 1, part: "morning", article_id: aid },
  ] } })).json();
  await page.goto(`/templates/${tpl.id}`);
  await expect(page.locator(".main")).toContainText("статья «Проверка прокси»");
  const chain = await (await request.post(`/api/templates/${tpl.id}/run`, { data: { start: day, name: "Партия 8" } })).json();
  const stepTask = chain.steps[0].id;
  await page.goto(`/task/${stepTask}`);
  await expect(page.getByTestId("task-articles").locator(".achip")).toHaveCount(1);
  await expect(page.getByTestId("task-articles")).toContainText(/шаг шаблона|тип задачи/);
  await expect(page.getByTestId("hint-more")).toBeVisible();
  await page.getByTestId("hint-more").click();
  await expect(page).toHaveURL(new RegExp(`/kb/${aid}$`));
  await expect(page.getByTestId("used-in")).toContainText("Проба прокси");
  await expect(page.getByTestId("used-in")).toContainText("Проба цепочки");

  // 7. Поиск: регистр и «ё» не важны, найденное подсвечено
  await page.goto("/kb");
  await page.getByLabel("Найти в справочнике").fill("ЧЕКЕР");
  const hits = page.getByTestId("kb-search");
  await expect(hits.locator(".res")).toHaveCount(1);
  await expect(hits.locator("mark")).toHaveText(/чекер/i);
  await page.getByLabel("Найти в справочнике").fill("нет такого слова");
  await expect(hits).toContainText("Ничего не нашлось");

  // 8. «В статью»: комментарий задачи уходит в статью и в ленту «Комментарии»
  await page.goto(`/task/${task.id}`);
  await page.getByLabel("Комментарий", { exact: true }).fill("Чекер врёт на IPv6 — проверять вручную");
  await page.getByLabel("Комментарий", { exact: true }).press("Enter");
  await expect(page.locator(".cm").filter({ hasText: "Чекер врёт на IPv6" })).toBeVisible();
  await page.locator(".cm").filter({ hasText: "Чекер врёт на IPv6" }).getByRole("button", { name: "В статью" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Комментарий добавлен в статью" })).toBeVisible();
  await page.goto(`/kb/${aid}`);
  await page.getByRole("tablist", { name: "Панель статьи" }).getByRole("tab", { name: /Комментарии/ }).click();
  await expect(page.locator(".kcm")).toContainText("Чекер врёт на IPv6");
  await expect(page.locator(".kcm")).toContainText("из задачи");
  await page.locator(".tabs").getByRole("tab", { name: /Комментарии/ }).click();
  await expect(page.getByTestId("kb-comments")).toContainText("Чекер врёт на IPv6");

  // 9. Удалить статью → ссылки уходят → «Отменить» возвращает статью и ссылки
  await page.goto(`/kb/${aid}`);
  await page.getByTestId("article").getByRole("button", { name: "Удалить" }).click();
  await expect(page.locator(".dlg")).toContainText("Удалить статью «Проверка прокси»?");
  await page.locator(".dlg").getByRole("button", { name: "Удалить" }).click();
  await expect(page).toHaveURL(/\/kb$/);
  await expect(page.getByText("Справочник пуст")).toBeVisible();
  expect((await request.get(`/api/kb/articles/${aid}`)).status()).toBe(404);
  expect((await (await request.get(`/api/tasks/${task.id}`)).json()).articles).toEqual([]);
  await toastUndo(page, "удалена").click();
  await expect(page.locator(".kbl")).toContainText("Проверка прокси");
  const back = await (await request.get(`/api/kb/articles/${aid}`)).json();
  expect(back.versions.length).toBe(3);
  expect(back.comments.length).toBe(1);
  expect((await (await request.get(`/api/tasks/${task.id}`)).json()).articles.map((a: { id: number }) => a.id)).toEqual([aid]);
  expect((await (await request.get(`/api/types/${type.id}`)).json()).article?.id).toBe(aid);
});

test("справочник, демо: правка Гермеса «Принять» → «Гермес, вы приняли»; «Изменить» → правка с его текстом", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await page.goto("/kb");
  await expect(page.locator(".nav .navpend")).toHaveText("1 правка");
  const list = await (await request.get("/api/kb")).json();
  const sim = list.guide.find((a: { title: string }) => a.title.includes("SIM"));
  await page.goto(`/kb/${sim.id}`);
  // карточка правки — в чате статьи (вкладка «Гермес»), решённые остаются в ленте разговора
  const card = page.getByTestId("kb-edit-card").filter({ has: page.getByRole("button", { name: "Принять" }) });
  await expect(page.getByRole("tab", { name: /^Гермес/ }).locator(".dot")).toHaveCount(1);
  await expect(card).toHaveCount(1);
  await expect(card.locator("del")).toContainText("3");
  await expect(card.locator("ins")).toContainText("5");
  const v0 = sim.version;
  await card.getByRole("button", { name: "Принять" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Правка принята" })).toBeVisible();
  await expect((await vers(page)).locator("li").first()).toContainText(`v${v0 + 1}`);
  await expect((await vers(page)).locator("li").first()).toContainText("Гермес, вы приняли");
  await expect(page.getByTestId("article")).toContainText("5 минут");
  await expect(page.getByTestId("article")).toContainText("принято вами");
  await expect(page.locator(".nav .navpend")).toHaveCount(0);

  // правка Гермеса по MCP в режиме «только предлагать»: текст не меняется, приходит карточка
  const before = (await (await request.get(`/api/kb/articles/${sim.id}`)).json()).body as string;
  await mcp(request, "propose_article_edit", { article_id: sim.id, why: "оператор сменил тариф",
    edits: [{ find: "5 минут", replace: "7 минут" }] });
  expect((await (await request.get(`/api/kb/articles/${sim.id}`)).json()).body).toBe(before);
  await page.reload();
  await expect(page.locator(".nav .navpend")).toHaveText("1 правка");
  await expect(card).toContainText("оператор сменил тариф");
  await card.getByRole("button", { name: "Изменить" }).click();
  await expect(page).toHaveURL(new RegExp(`/kb/${sim.id}/edit\\?p=\\d+`));
  await expect(page.getByLabel("Текст статьи")).toHaveValue(/7 минут/);
  await page.getByRole("button", { name: `Сохранить версию ${v0 + 2}` }).click();
  await expect(page).toHaveURL(new RegExp(`/kb/${sim.id}$`));
  await expect((await vers(page)).locator("li").first()).toContainText(`v${v0 + 2}`);
  await page.getByRole("tab", { name: /^Гермес/ }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId("kb-edit-card").filter({ hasText: `учтено в версии ${v0 + 2}` })).toHaveCount(1);
  const props = await (await request.get("/api/proposals?state=accepted")).json();
  const mine = props.find((x: { article_id: number; outcome: string | null }) => x.article_id === sim.id && x.outcome);
  expect(mine?.outcome).toBe(`учтено в версии ${v0 + 2} вашей правкой`);
});
