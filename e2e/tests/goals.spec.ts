// Сценарий этапа 4 «Цели»: пусто → «+ Цель» темп по реестру с предпросмотром → столбики → цель «накопить» вручную:
// «Прибавить» и откат → веха с мерой и задачей отстаёт → полоса «Моего дня» и значок у задачи → «Сделать главной» →
// цель «держать уровень» → «Достигнута» уводит в архив и «Вернуть».
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const toastUndo = (page: Page, text: string | RegExp) =>
  page.locator(".toast").filter({ hasText: text }).getByRole("button", { name: "Отменить" });

async function postsRegistry(api: APIRequestContext) {
  const r = await (await api.post("/api/registries", {
    data: {
      name: "Посты", fields: [
        { name: "Название", kind: "text" },
        { name: "Статус", kind: "status", opts: { values: [{ v: "черновик", c: "gray" }, { v: "опубликован", c: "teal" }] } },
        { name: "Дата публикации", kind: "date" },
      ],
    },
  })).json();
  const st = r.fields.find((f: { name: string }) => f.name === "Статус").id;
  await api.post(`/api/registries/${r.id}/views`, { data: { name: "Опубликованы", filters: [{ field_id: st, op: "eq", value: "опубликован" }] } });
  const add = (n: number, d: string, s = "опубликован") =>
    api.post(`/api/registries/${r.id}/records`, { data: { values: { "Название": `Пост ${n}`, "Статус": s, "Дата публикации": d } } });
  let n = 0;
  for (let i = 0; i < 31; i++) await add(++n, `2026-11-${String(1 + (i % 28)).padStart(2, "0")}`);
  for (let i = 0; i < 18; i++) await add(++n, `2026-12-${String(1 + (i % 18)).padStart(2, "0")}`);
  await add(++n, "2026-12-05", "черновик");
  return r.id as number;
}

const gid = (page: Page) => Number(page.url().match(/\/goals\/(\d+)/)![1]);

test("цели: темп по реестру → накопить вручную → веха → полоса дня → главная → уровень → архив", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  await request.post("/api/dev/today", { data: { day: "2026-12-21" } });
  await postsRegistry(request);

  // 1. Пустой экран → «+ Цель»: держать темп по реестру, предпросмотр справа
  await page.goto("/goals");
  await expect(page.getByText("Целей пока нет")).toBeVisible();
  await page.getByRole("link", { name: "+ Цель" }).first().click();
  await expect(page).toHaveURL(/\/goals\/new$/);
  await page.getByLabel("Название").fill("Посты в Telegram");
  await page.getByRole("radio", { name: /Держать темп/ }).click();
  await page.getByLabel("Сколько").fill("30");
  await page.getByLabel("Единица").fill("постов");
  await page.getByRole("radio", { name: /Считать по реестру/ }).click();
  await page.getByLabel("Только вкладка").selectOption({ label: "Опубликованы" });
  const prev = page.getByTestId("goal-preview");
  await expect(prev).toContainText("18");
  await expect(prev).toContainText("из 30\u00a0постов за декабрь");
  await expect(prev).toContainText("отстаём на 2\u00a0поста");
  await expect(page.getByRole("switch", { name: "Главная цель" })).toBeDisabled(); // первая цель — главная сама
  await page.getByRole("button", { name: "Создать цель" }).click();

  // 2. Страница цели: столбики по месяцам, сигнал, дайджест
  await expect(page).toHaveURL(/\/goals\/\d+$/);
  const postsId = gid(page);
  await expect(page.getByTestId("goal-signal")).toContainText("отстаём на 2\u00a0поста");
  await expect(page.getByTestId("bars").locator(".bar")).toHaveCount(6);
  await expect(page.getByTestId("bars")).toContainText("ноя");
  await expect(page.getByTestId("goal-digest")).toContainText("«Посты в Telegram»: 18 из 30\u00a0постов за декабрь");
  await expect(page.locator(".chip").filter({ hasText: "главная" })).toBeVisible();

  // 3. Цель «накопить к сроку», вручную: «Прибавить» и откат
  await page.getByRole("link", { name: "+ Цель" }).click();
  await page.getByLabel("Название").fill("Машина за 5 млн");
  await page.getByLabel("Цель", { exact: true }).fill("5 000 000");
  await page.getByLabel("Единица").fill("₽");
  await page.getByLabel("Срок").fill("2027-12-12");
  await page.getByLabel("Сейчас").fill("150000");
  await expect(prev).toContainText("150\u00a0000\u00a0₽");
  // «по плану» — полоска в 3% ширины, а не кружок с галочкой (так было до 1.9.2)
  const bar = (sel: string) => expect.poll(() => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return [r.height, Math.round((r.width / e.parentElement!.getBoundingClientRect().width) * 100)]; }));
  await bar('[data-testid="goal-preview"] .pbar .f.ok').toEqual([8, 3]);
  await page.getByRole("button", { name: "Создать цель" }).click();
  await expect(page).toHaveURL(/\/goals\/\d+$/);
  await bar(".track .fact.ok").toEqual([6, 3]);
  const carId = gid(page);
  await request.patch(`/api/goals/${carId}`, { data: { since: "2026-11-21" } }); // начали месяц назад
  await page.reload();
  await expect(page.getByTestId("timeline")).toBeVisible();
  await expect(page.getByTestId("goal-signal")).toContainText("отстаём");
  await page.getByLabel("Новое значение").fill("50000");
  await page.getByRole("button", { name: "Прибавить" }).click();
  await expect(page.locator(".gh2 .val")).toContainText("200\u00a0000\u00a0₽");
  await toastUndo(page, "Прибавил").click();
  await expect(page.locator(".gh2 .val")).toContainText("150\u00a0000\u00a0₽");

  // 4. Веха с мерой «вручную» и привязанной задачей: по плану к сегодня больше — отстаёт
  const task = await (await request.post("/api/tasks", { data: { title: "Подготовить партию аккаунтов", day: "2026-12-21" } })).json();
  await page.getByRole("button", { name: "+ Веха" }).click();
  const ed = page.getByTestId("ms-editor");
  await ed.getByLabel("Название").fill("100 живых аккаунтов");
  await ed.getByLabel("Дата").fill("2027-02-01");
  await ed.getByRole("radio", { name: "вручную" }).click();
  await ed.getByLabel("Цель", { exact: true }).fill("100");
  await ed.getByLabel("Сейчас").fill("35");
  await ed.getByLabel("Привязать цепочку, задачу или шаблон").selectOption(`task:${task.id}`);
  await expect(ed.locator(".lk")).toContainText("Подготовить партию аккаунтов");
  await ed.getByRole("button", { name: "Добавить веху" }).click();
  const row = page.locator(".veh").filter({ hasText: "100 живых аккаунтов" });
  await expect(row).toContainText("Сейчас 35 из 100");
  await expect(row.locator(".chip")).toContainText(/−\d+ дн/);
  await expect(page.locator(".gtl .ms.m-lag")).toHaveCount(1);

  // 5. «Мой день»: полоса главной цели и значок цели у задачи, которая ведёт к вехе
  await page.getByRole("link", { name: /Мой день/ }).click();
  await expect(page.getByTestId("goal-strip")).toContainText("Посты в Telegram");
  const trow = page.locator(`.row[data-task="${task.id}"]`);
  await expect(trow.locator(".gmark")).toBeVisible();

  // 6. «Сделать главной» — полоса дня переходит на «Машину»
  await page.goto(`/goals/${carId}`);
  await page.getByRole("button", { name: "Сделать главной" }).click();
  await expect(page.locator(".toast").filter({ hasText: "главная цель" })).toBeVisible();
  await expect(page.locator(".chip").filter({ hasText: "главная" })).toBeVisible();
  await page.getByRole("link", { name: /Мой день/ }).click();
  await expect(page.getByTestId("goal-strip")).toContainText("Машина за 5 млн");
  await expect(page.getByTestId("goal-strip")).toContainText("100 живых аккаунтов");

  // 7. Цель «держать уровень»: порог, «ниже порога»
  await page.goto("/goals/new");
  await page.getByLabel("Название").fill("Подушка не ниже 200 тыс.");
  await page.getByRole("radio", { name: /Держать уровень/ }).click();
  await page.getByLabel("Порог").fill("200000");
  await page.getByLabel("Единица").fill("₽");
  await page.getByLabel("Сейчас").fill("188500");
  await page.getByRole("button", { name: "Создать цель" }).click();
  await expect(page).toHaveURL(/\/goals\/\d+$/);
  const cushionId = gid(page);
  await expect(page.getByTestId("goal-signal")).toContainText("ниже порога 1 день");
  await expect(page.getByTestId("goal-signal")).toContainText("не хватает 11\u00a0500\u00a0₽");
  await expect(page.getByTestId("bars")).toBeVisible();
  await expect(page.getByTestId("goal-digest")).toContainText("188\u00a0500\u00a0₽ при пороге 200\u00a0000\u00a0₽");

  // 8. «Достигнута» → архив, «Вернуть» — снова в работе
  await page.getByRole("button", { name: "Достигнута", exact: true }).click();
  await expect(page).toHaveURL(/\/goals$/);
  const list = page.getByTestId("goal-list");
  await expect(list.getByRole("link", { name: /Подушка/ })).toHaveCount(0);
  await list.getByRole("button", { name: /Архив · 1/ }).click();
  await expect(list).toContainText("достигнута");
  await list.getByRole("button", { name: "Вернуть" }).click();
  await expect(list.getByRole("link", { name: /Подушка/ })).toBeVisible();
  const g = await (await request.get(`/api/goals/${cushionId}`)).json();
  expect(g.state).toBe("active");
  const posts = await (await request.get(`/api/goals/${postsId}`)).json();
  expect(posts.is_main).toBe(false);

  // 9. «Удалить» с подтверждением → цели нет; «Отменить» возвращает её с вехой
  await page.goto(`/goals/${carId}`);
  await page.getByRole("button", { name: "Удалить", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("Удалить цель «Машина за 5 млн»?");
  await dlg.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(page).toHaveURL(/\/goals$/);
  await expect(page.getByTestId("goal-list").getByRole("link", { name: /Машина/ })).toHaveCount(0);
  await toastUndo(page, "удалена").click();
  await expect(page.getByTestId("goal-list").getByRole("link", { name: /Машина/ })).toBeVisible();
  const back = await (await request.get(`/api/goals/${carId}`)).json();
  expect(back.milestones.map((m: { name: string }) => m.name)).toContain("100 живых аккаунтов");
});

test("цели: карточка Гермеса на странице цели — дата и «Откуда даты», «Подтвердить» сдвигает веху", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const list = await (await request.get("/api/goals")).json();
  const car = list.goals.find((g: { name: string }) => g.name === "Машина за 5 млн");
  await page.goto(`/goals/${car.id}`);
  const card = page.locator(".gprop .conf").first();
  await expect(card).toContainText("100 живых аккаунтов в работе — ");
  await expect(card.getByTestId("proposal-why")).toContainText("правило 4");
  const before = (await (await request.get(`/api/goals/${car.id}`)).json()).milestones[0].day;
  await card.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page.locator(".gprop .conf")).toHaveCount(0);
  const after = (await (await request.get(`/api/goals/${car.id}`)).json()).milestones.find((m: { name: string }) => m.name === "100 живых аккаунтов в работе").day;
  expect(after > before).toBe(true);
});

test("цель «результат по вехам»: форма с вехами без срока → лесенка «0 из 3» → галочка даёт «1 из 3» и строку журнала", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  await page.goto("/goals/new");
  await page.getByRole("radio", { name: /Результат по вехам/ }).click();
  await page.getByLabel("Название").fill("Английский до B1");
  await expect(page.getByText("Откуда значение")).toHaveCount(0); // числа нет — и источника тоже
  const rows = page.getByTestId("ms-rows");
  await rows.getByLabel("Веха 1", { exact: true }).fill("A1: базовый курс");
  await rows.getByLabel("Дата вехи 1").fill("2027-01-20");
  await rows.getByLabel("Веха 2", { exact: true }).fill("Тест A2");
  await rows.getByLabel("Дата вехи 2").fill("2027-04-01");
  await rows.getByRole("button", { name: "+ Веха" }).click();
  await rows.getByLabel("Веха 3", { exact: true }).fill("Тест B1");
  await rows.getByLabel("Дата вехи 3").fill("2027-09-01");
  await page.getByRole("switch", { name: "Разложить на вехи с Гермесом" }).click();
  const prev = page.getByTestId("goal-preview");
  await expect(prev).toContainText("из 3 вех пройдено");
  await expect(prev).toContainText("«Английский до B1»: 0 из 3 вех, следующая — A1: базовый курс к 20.01.");
  await page.getByRole("button", { name: "Создать цель" }).click();
  await expect(page).toHaveURL(/\/goals\/\d+$/);
  const id = gid(page);
  await expect(page.locator(".gh2 .val")).toContainText("из 3 вех");
  await expect(page.locator(".gh2 .sub2")).toHaveText("без срока — по вехам");
  const ladder = page.getByTestId("ladder");
  await expect(ladder.locator(".rung")).toHaveCount(3);
  await expect(ladder.locator(".rung.done")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Отметить веху «A1: базовый курс» пройденной" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Веха «A1: базовый курс» пройдена" })).toBeVisible();
  await expect(ladder.locator(".rung.done")).toHaveCount(1);
  await expect(page.locator(".gh2 .val b")).toHaveText("1");
  await expect(page.getByTestId("goal-digest")).toContainText("1 из 3 вех, следующая — Тест A2 к 01.04.");
  const j = (await (await request.get("/api/journal")).json())[0];
  expect(j.summary).toBe("Веха «A1: базовый курс» выполнена");
  const g = await (await request.get(`/api/goals/${id}`)).json();
  expect([g.kind, g.milestones_done, g.deadline]).toEqual(["result", 1, null]);
  // «Отменить» снимает отметку
  await toastUndo(page, "пройдена").click();
  await expect(ladder.locator(".rung.done")).toHaveCount(0);
});
