// Сценарий этапа 1: шаблон «Партия» на дату → задачи в «Моём дне» → шаг 2 ждёт шаг 1 → «Готово» снимает
// блокировку → чек-лист с подпунктами и «Что сделано» → перенос после полуночи → разбор переноса → откат из журнала.
// Поле даты: набранное раньше ответа сервера не затирается днём по умолчанию, Enter принимает, Escape отменяет.
import { expect, test, type APIRequestContext } from "@playwright/test";
import { measure } from "./measure";

async function setup(api: APIRequestContext) {
  await api.post("/api/dev/reset", { data: {} });
  const mk = async (b: object) => (await (await api.post("/api/types", { data: b })).json()).id as number;
  const proxy = await mk({ name: "Проверка прокси", default_title: "Проверить прокси", estimate_min: 30, part: "morning",
    checklist: [{ text: "Прогнать пачку", estimate_min: 20 }] });
  const acc = await mk({ name: "Подготовка аккаунтов", default_title: "Подготовить {N} аккаунтов", estimate_min: 120, part: "morning",
    hint: "Почта — на отдельном прокси аккаунта.\nНе делать: больше 5 профилей подряд с одного прокси.",
    checklist: [{ text: "Завести {N} почт", estimate_min: 20 }, { text: "Профили в антидетекте", estimate_min: 30, hermes_can: true }] });
  const reg = await mk({ name: "Регистрация аккаунтов", default_title: "Зарегистрировать {N} аккаунтов", estimate_min: 120, part: "day" });
  const r = await api.post("/api/templates", { data: { name: "Партия", description: "От прокси до регистрации", steps: [
    { type_id: proxy, short: "Прокси", day_offset: 0, link_hard: true },
    { type_id: acc, short: "Аккаунты", day_offset: 0, link_hard: true },
    { type_id: reg, short: "Регистрация", day_offset: 0, link_hard: true },
  ] } });
  expect(r.ok()).toBeTruthy();
  return (await r.json()).id as number;
}

test("этап 1: шаблон → день → блокировка → чек-лист → перенос → откат", async ({ page, request }) => {
  const tplId = await setup(request);
  const today = (await (await request.get("/api/counts")).json()).today as string;

  // 1. Шаблон «Партия» на сегодня
  await page.goto(`/templates/${tplId}`);
  await page.getByLabel("Название цепочки").fill("П-01");
  await page.getByLabel("Сколько ({N})").fill("20");
  const ru = `${today.slice(8, 10)}.${today.slice(5, 7)}.${today.slice(0, 4)}`;
  await page.getByLabel(/Первый день/).fill(ru);
  await page.getByLabel(/Первый день/).press("Tab");
  await expect(page.locator(".pv")).toContainText("Подготовить 20 аккаунтов");
  await page.getByRole("button", { name: "Запустить на дату" }).click();
  await expect(page).toHaveURL(/\/chains\/\d+/);
  await expect(page.locator(".pipe .stp")).toHaveCount(3);
  // ждёт только шаг, чей блокер — текущий шаг; дальние шаги просто «позже»
  await expect(page.locator(".stp.b")).toHaveCount(1);
  await expect(page.locator(".stp.b")).toContainText("ждёт шаг 1");

  // 2. Задачи в «Моём дне», шаг 2 ждёт шаг 1
  await page.goto("/");
  const row = (t: string) => page.locator(".row", { hasText: t });
  await expect(row("Проверить прокси")).toBeVisible();
  await expect(row("Подготовить 20 аккаунтов").locator(".w")).toHaveText("ждёт");
  await expect(page.getByTestId("now")).toContainText("Проверить прокси");

  // 3. Закрыть шаг 2 раньше шага 1 нельзя; «Готово» у шага 1 снимает блокировку
  await row("Подготовить 20 аккаунтов").getByRole("button", { name: "Отметить готовой" }).click();
  await expect(page.locator(".toast.err")).toContainText("Сначала нужно закрыть");
  await page.getByTestId("now").getByRole("button", { name: "Готово" }).click();
  await expect(page.locator(".toast").last()).toContainText("больше не ждёт");
  await expect(row("Подготовить 20 аккаунтов").locator(".w")).toHaveCount(0);
  await expect(row("Проверить прокси")).toHaveClass(/\bx\b/);

  // 4. Карточка шага 2: подсказка из типа, чек-лист, подпункты, «Что сделано»
  await row("Подготовить 20 аккаунтов").click();
  await expect(page.locator(".hint-c")).toContainText("Почта — на отдельном прокси");
  await expect(page.locator(".hint-c .stop")).toContainText("Не делать:");
  await expect(page.locator(".chainbar a.c")).toContainText("эта задача");
  const mails = page.locator(".cl > li", { hasText: "Завести 20 почт" });
  await mails.hover();
  await mails.getByRole("button", { name: "+ подпункт" }).click();
  const sub = page.getByLabel("Новый подпункт");
  await sub.fill("a.0713@mail.example"); await sub.press("Enter");
  await sub.fill("a.0714@mail.example"); await sub.press("Enter");
  await page.getByRole("button", { name: "Готово" }).nth(1).click();
  await expect(mails.locator(".cnt")).toHaveText("0 из 2");
  await mails.getByRole("checkbox", { name: "a.0713@mail.example" }).click();
  await expect(mails.locator(".cnt")).toHaveText("1 из 2");
  await mails.hover();
  await mails.getByRole("button", { name: "Что сделано" }).first().click();
  await page.getByLabel("Что сделано").fill("a.0713 — готова. a.0714 не прошла SMS.");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(mails.locator(".done-n")).toContainText("a.0714 не прошла SMS");
  // «Гермесу» сначала спрашивает; без подключённого Гермеса пункт не отдаётся (весь путь — в chat.spec.ts)
  const prof = page.locator(".cl > li", { hasText: "Профили в антидетекте" });
  await prof.getByRole("button", { name: "Гермесу" }).click();
  await expect(prof.getByRole("group", { name: "Отдать пункт Гермесу" })).toBeVisible();
  await prof.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page.locator(".toast.err").last()).toContainText("Гермес не подключён");
  await expect(page.locator("div.prog")).not.toContainText("у Гермеса");

  // 5. Полночь: незакрытое уходит в «Переносы»
  const tomorrow = new Date(Date.parse(today + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
  const moved = await (await request.post("/api/dev/today", { data: { day: tomorrow } })).json();
  expect(moved.carried).toBe(2);
  await page.goto("/");
  await expect(page.locator(".carry")).toContainText("Не закрыто: 2");
  await page.getByRole("link", { name: "Все переносы" }).click();
  await expect(page.locator(".cr")).toHaveCount(2);

  // 6. Разбор переноса: «Зарегистрировать» — в беклог
  const card = page.locator(".cr", { hasText: "Зарегистрировать 20 аккаунтов" });
  await card.getByRole("button", { name: "В беклог" }).click();
  await expect(page.locator(".cr")).toHaveCount(1);
  await expect(page.locator(".cr")).toContainText("Подготовить 20 аккаунтов");

  // 7. Откат из журнала: задача возвращается в «Переносы»
  await page.goto("/journal?actor=me");
  const ev = page.locator(".ev", { hasText: "Вернул «Зарегистрировать 20 аккаунтов» в беклог", hasNotText: "Откат:" });
  await ev.getByRole("button", { name: "Откатить" }).click();
  await expect(ev).toHaveClass(/undone/);
  await page.goto("/carry");
  await expect(page.locator(".cr")).toHaveCount(2);

  // журнал показывает и действия расписания
  await page.goto("/journal");
  await expect(page.locator(".ev", { hasText: "в «Переносы»" })).toBeVisible();
  await request.post("/api/dev/today", { data: { day: null } });
});

test("откат с конфликтом спрашивает подтверждение", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: {} });
  const t = await (await request.post("/api/tasks", { data: { title: "Исходное" } })).json();
  await request.patch(`/api/tasks/${t.id}`, { data: { title: "Второе" } });
  await request.patch(`/api/tasks/${t.id}`, { data: { title: "Третье" } });
  await page.goto("/journal?actor=me");
  const ev = page.locator(".ev", { hasText: "Изменил задачу «Исходное»", hasNotText: "Откат:" });
  await ev.getByRole("button", { name: "Откатить" }).click();
  const dlg = page.getByRole("dialog", { name: "С тех пор это меняли" });
  await expect(dlg).toContainText("«Третье» будет заменено на «Исходное»");
  await dlg.getByRole("button", { name: "Откатить всё равно" }).click();
  await expect(ev).toHaveClass(/undone/);
  expect((await (await request.get(`/api/tasks/${t.id}`)).json()).title).toBe("Исходное");
});

const plus = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const ruDay = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

// «Сегодня» страница шаблона получает отдельным запросом. На медленном сервере дату успевают набрать до ответа: раньше
// день по умолчанию (завтра) затирал набранное, и цепочка молча вставала на завтра (найдено 25.12.2026 под нагрузкой).
for (const v of [{ name: "с годом, курсор ещё в поле", year: true }, { name: "без года, из поля уже ушли", year: false }]) {
  test(`дата набрана раньше ответа сервера (${v.name}): цепочка встаёт на введённый день`, async ({ page, request }) => {
    const tplId = await setup(request);
    const today = (await (await request.get("/api/counts")).json()).today as string;
    const want = plus(today, 5);
    let answer!: () => void;
    const held = new Promise<void>((ok) => { answer = ok; });
    await page.route("**/api/counts", async (route) => { await held; await route.continue(); });

    await page.goto(`/templates/${tplId}`);
    const day = page.getByLabel(/Первый день/);
    const run = page.getByRole("button", { name: "Запустить на дату" });
    await day.fill(v.year ? ruDay(want) : ruDay(want).slice(0, 5));
    if (!v.year) await day.press("Tab");
    await expect(run).toBeDisabled(); // контроль: «сегодня» ещё не пришло
    await expect.soft(day).not.toHaveAttribute("aria-invalid"); // дату без года пока не понять — это не ошибка

    answer();
    await expect(run).toBeEnabled();
    await expect.soft(day).toHaveValue(ruDay(want));
    await run.click();
    await expect(page).toHaveURL(/\/chains\/\d+/);
    const chain = await (await request.get(`/api/chains/${page.url().split("/").pop()}`)).json();
    expect(chain.steps.map((s: { day: string }) => s.day)).toEqual([want, want, want]);
  });
}

test("«Мой день»: «со вчера» — только о вчерашнем, застрявшее раньше — с датой", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: {} });
  const today = (await (await request.get("/api/counts")).json()).today as string;
  await request.post("/api/tasks", { data: { title: "Продлить домен", day: today } });
  for (const [days, text] of [[1, "Со вчера не закрыта: Продлить домен"],
    [5, `Не закрыта с ${ruDay(today).slice(0, 5)}: Продлить домен`]] as [number, string][]) {
    await request.post("/api/dev/today", { data: { day: plus(today, days) } });
    await page.goto("/");
    await expect(page.locator(".carry")).toContainText(text);
  }
  await request.post("/api/dev/today", { data: { day: null } });
});

test("«Настройки → Копии базы»: «Сделать сейчас», отказ с причиной, копия на ПК", async ({ page }) => {
  await page.goto("/settings");
  await page.locator(".toc").getByRole("link", { name: "Копии базы" }).click();
  const sec = page.locator("#backup");
  await expect(sec).toContainText("пока ни одной");
  await expect(sec).not.toContainText("Вторая копия на ПК");
  await sec.getByRole("button", { name: "Сделать сейчас" }).click();
  await expect(page.locator(".toast")).toContainText("Копия базы сделана");
  await expect(sec).toContainText(/последняя — сегодня, \d\d:\d\d · всего 1/);

  // чего на пустой базе не увидеть — ответом сервера: копия на ПК, отказ, старая копия на ПК
  const now = new Date().toISOString(), old = new Date(Date.now() - 9 * 86400_000).toISOString();
  const ok = { last: { at: now, size: 61000 }, kept: 14, late: false, error: null, pc: { at: now, days: 0, late: false } };
  const see = async (body: object, shot: string, ...texts: (string | RegExp)[]) => {
    await page.route("**/api/backup", (r) => r.fulfill({ json: body }));
    for (const width of [1366, 1920]) {
      await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
      await page.goto("/settings#backup");
      await page.reload(); // тот же адрес с # страницу не перезагружает
      for (const t of texts) await expect(sec).toContainText(t);
      expect(await measure(page), `${shot}, ${width}`).toEqual([]);
      await sec.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/shots/backup-${shot}-${width}.png` });
    }
    await page.unroute("**/api/backup");
  };
  await see(ok, "ok", /последняя — сегодня, \d\d:\d\d · всего 14/, /когда включён\s*последняя — сегодня, \d\d:\d\d/);
  await see({ ...ok, last: { at: old, size: 61000 }, error: { at: now, text: "мало места на диске, свободно 300 МБ" },
    pc: { at: old, days: 9, late: true } }, "bad",
  /не сделана сегодня, \d\d:\d\d: мало места на диске, свободно 300 МБ; последняя — /, /давно не забирал, последняя — /);
  await see({ ...ok, late: true }, "late", "сегодня не сделана; последняя — ");
});

test("поле даты: Escape отменяет, непонятная дата не принимается, Enter принимает", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: {} });
  const today = (await (await request.get("/api/counts")).json()).today as string;
  const t = await (await request.post("/api/tasks", { data: { title: "Продлить домен", day: today } })).json();
  await request.post("/api/dev/today", { data: { day: plus(today, 1) } });
  await page.goto("/carry");
  const card = page.locator(".cr", { hasText: "Продлить домен" });
  const field = card.getByLabel("Дата");
  const task = async () => (await (await request.get(`/api/tasks/${t.id}`)).json()) as { state: string; day: string };

  await card.getByRole("button", { name: "Дата…" }).click();
  await field.fill(ruDay(plus(today, 9)));
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  expect((await task()).state).toBe("carry");

  await card.getByRole("button", { name: "Дата…" }).click();
  await expect(field).toHaveValue(""); // отменённое не вернулось
  await field.fill("40.12");
  await field.press("Enter");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveValue("40.12");
  expect((await task()).state).toBe("carry");

  await field.fill(ruDay(plus(today, 9)).slice(0, 5));
  await expect(field).not.toHaveAttribute("aria-invalid");
  await field.press("Enter");
  await expect(card).toHaveCount(0);
  expect(await task()).toMatchObject({ state: "planned", day: plus(today, 9) });
  await request.post("/api/dev/today", { data: { day: null } });
});
