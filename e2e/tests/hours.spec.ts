// «Часы в дне» (1.9.10): сумма часов в заголовках частей дня, «Сколько займёт?», что не помещается и перенос одной задачи
// с «Отменить» — на компьютере и на телефоне. Сам расчёт проверяет backend/tests/test_hours.py.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { fit } from "./fit";
import { get, sheet, tap, toast, undo } from "./touch";

const MON = "2026-12-28", TUE = "2026-12-29", FRI = "2027-01-01";
const errs: string[] = [];
test.use({ actionTimeout: 10_000 });
test.afterEach(async ({ request }) => {
  expect(errs, errs.join("\n")).toEqual([]);
  await request.post("/api/dev/today", { data: { day: null } });
});
const at = (r: APIRequestContext, time: string, day = MON) => r.post("/api/dev/today", { data: { day, time } });
const ids: Record<string, number> = {};
/** День с эскиза: утром 1 ч 40 мин из 1 ч 50 мин, днём 8 ч из 7 ч, вечером 50 мин из 2 ч и одна без оценки. */
async function start(page: Page, r: APIRequestContext) {
  errs.length = 0;
  page.on("pageerror", (e) => errs.push(e.message));
  await r.post("/api/dev/reset", { data: { demo: false } });
  await r.patch("/api/settings", { data: { parts: { morning: ["05:20", "07:10"], day: ["11:00", "18:00"], evening: ["21:00", "23:00"] } } });
  await at(r, "05:45");
  const add = async (key: string, title: string, part: string, extra: Record<string, unknown> = {}) => {
    const res = await r.post("/api/tasks", { data: { title, day: MON, part, ...extra } });
    expect(res.status(), await res.text()).toBe(200);
    ids[key] = ((await res.json()) as { id: number }).id;
  };
  await add("proxy", "Проверить пачку прокси (50 шт.)", "morning", { estimate_min: 40 });
  await add("warm", "Прогрев П-06: лайки и подписки", "morning", { estimate_min: 60 });
  await add("prep", "Подготовить 20 аккаунтов", "day", { estimate_min: 180 });
  await add("reg", "Зарегистрировать 20 аккаунтов", "day", { estimate_min: 150, time: "14:00" });
  await add("sim", "Экспресс-справка «Регистрация через SIM»", "day", { estimate_min: 90 });
  await add("anti", "Обновить антидетект до 3.4", "day", { estimate_min: 60 });
  await add("post", "Запустить постинг", "evening", { estimate_min: 50, time: "21:30" });
  await add("notes", "Разобрать заметки по контенту", "evening");
  await r.post(`/api/tasks/${ids.proxy}/complete`, { data: {} });
}
const task = (r: APIRequestContext, key: string) => get(r, `/api/tasks/${ids[key]}`);
const look = async (page: Page, name: string) => { if (process.env.TH_SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` }); } };
const hrs = (page: Page, part: string) => page.getByTestId(`hours-${part}`);
const dark = (page: Page) => page.addInitScript(() => localStorage.setItem("th-theme", "dark"));

test("компьютер: часы в заголовках, перенос на вечер и на завтра, отмена", async ({ page, request: r }) => {
  await start(page, r);
  await page.goto("/");
  await expect(hrs(page, "morning")).toHaveText("1 ч 40 мин из 1 ч 50 мин");
  await expect(hrs(page, "day")).toHaveText("8 ч из 7 ч");
  await expect(hrs(page, "day")).toHaveClass(/over/);
  await expect(hrs(page, "evening")).toHaveText("50 мин из 2 ч · 1 без оценки");
  await expect(hrs(page, "evening")).not.toHaveClass(/over/);
  const strip = page.getByTestId("fit");
  await expect(strip).toContainText("Днём не поместится 1 ч. Можно сдвинуть: Обновить антидетект до 3.4");
  await look(page, "h-pc");

  await strip.getByRole("button", { name: "На вечер" }).click();
  await expect(toast(page, "Обновить антидетект до 3.4")).toContainText("на вечер");
  await expect(strip).toHaveCount(0);
  await expect(hrs(page, "day")).toHaveText("7 ч из 7 ч");
  await expect(hrs(page, "day")).not.toHaveClass(/over/);
  expect((await task(r, "anti")).part).toBe("evening");
  await toast(page, "на вечер").last().getByRole("button", { name: "Отменить" }).click();
  await expect(strip).toBeVisible();

  await strip.getByRole("button", { name: "На завтра" }).click();
  await expect(strip).toHaveCount(0);
  expect((await task(r, "anti")).day).toBe(TUE);
  await toast(page, "на завтра").last().getByRole("button", { name: "Отменить" }).click();
  await expect(strip).toBeVisible();

  // в четыре часа дня считается то, что осталось
  await at(r, "16:00");
  await page.reload();
  await expect(strip).toContainText("до 18:00 осталось 2 ч");
  await expect(hrs(page, "day")).toHaveText("8 ч из 7 ч");
  await look(page, "h-pc-late");
});

test("компьютер: «Сколько займёт?» — варианты, своё время, ошибка, убрать; время по пунктам не правится", async ({ page, request: r }) => {
  await start(page, r);
  await page.goto("/");
  const row = page.locator(".row", { hasText: "Разобрать заметки" }), es = row.locator(".es"), pop = page.locator(".epop");
  await es.click();
  await expect(pop).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await look(page, "h-pc-est");
  const box = (await pop.boundingBox())!, view = page.viewportSize()!;
  expect(box.y >= 0 && box.y + box.height <= view.height && box.x >= 0 && box.x + box.width <= view.width, JSON.stringify(box)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);

  await es.click();
  await pop.getByRole("button", { name: "30 мин" }).click();
  await expect(es).toHaveText("30 мин");
  await expect(hrs(page, "evening")).toHaveText("1 ч 20 мин из 2 ч");

  await es.click();
  await pop.getByLabel("Своё время").fill("скоро");
  await page.keyboard.press("Enter");
  await expect(pop.getByRole("alert")).toBeVisible();
  await pop.getByLabel("Своё время").fill("1 ч 20 мин");
  await page.keyboard.press("Enter");
  await expect(es).toHaveText("1 ч 20 мин");
  await expect(hrs(page, "evening")).toHaveText("2 ч 10 мин из 2 ч");

  await es.click();
  await pop.getByRole("button", { name: "Убрать оценку" }).click();
  await expect(es).toHaveText("оценить");
  expect((await task(r, "notes")).estimate_min).toBeNull();

  // оценки у пунктов важнее оценки задачи и правятся в карточке
  await r.post(`/api/tasks/${ids.notes}/items`, { data: { text: "Собрать", estimate_min: 25 } });
  await expect(es).toHaveText("25 мин");
  await expect(row.locator("button.es")).toHaveCount(0);
  // прошедший день — только просмотр: ни «оценить», ни подсказки
  await at(r, "05:45", TUE);
  await page.goto(`/?d=${MON}`);
  await expect(page.getByTestId("other-day")).toContainText("только просмотр");
  await expect(page.locator("button.es")).toHaveCount(0);
  await expect(page.getByTestId("fit")).toHaveCount(0);
});

test("компьютер: другой день, многодневная задача и тёмная тема", async ({ page, request: r }) => {
  await start(page, r);
  await dark(page);
  await r.post("/api/tasks", { data: { title: "Прогреть 20 аккаунтов", day: TUE, until_day: FRI, part: "day", estimate_min: 1200 } });
  await r.post("/api/tasks", { data: { title: "Ответы в чатах", day: TUE, part: "day", estimate_min: 150 } });
  await page.goto(`/?d=${TUE}`);
  await expect(hrs(page, "day")).toHaveText("7 ч 30 мин из 7 ч");
  const strip = page.getByTestId("fit");
  await expect(strip).toContainText("Днём не поместится 30 мин. Можно сдвинуть: Ответы в чатах");
  await expect(strip.getByRole("button", { name: "На день позже" })).toBeVisible();
  await page.locator(".row", { hasText: "Прогреть 20" }).locator(".es").click();
  await expect(page.locator(".epop")).toContainText("Всего на 4 дня, сейчас 20 ч");
  await look(page, "h-pc-dark");
});

test.describe("телефон", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("часы, перенос на вечер, оценка со строки и из трёх точек", async ({ page, request: r }) => {
    await start(page, r);
    await page.goto("/");
    await expect(page.getByTestId("now")).toContainText("1 ч");
    await expect(hrs(page, "day")).toHaveText("8 ч из 7 ч");
    await expect(hrs(page, "evening")).toHaveText("50 мин из 2 ч");
    await look(page, "h-ph");
    expect(await fit(page), "день").toEqual([]);
    const block = page.getByTestId("fit");
    await expect(block).toContainText("Днём не поместится 1 ч. Можно сдвинуть: Обновить антидетект до 3.4");
    await block.getByRole("button", { name: "На вечер" }).tap();
    await expect(block).toHaveCount(0);
    expect((await task(r, "anti")).part).toBe("evening");
    await undo(page, "на вечер");
    await expect(block).toBeVisible();

    await tap(page, "Оценить время: Разобрать заметки по контенту");
    await expect(sheet(page)).toContainText("Сколько займёт?");
    await look(page, "h-ph-est");
    expect(await fit(page), "шторка").toEqual([]);
    await sheet(page).getByRole("button", { name: "30 мин" }).tap();
    const row = page.locator(".p-row", { hasText: "Разобрать заметки" });
    await expect(row.locator("small")).toHaveText("30 мин");
    await expect(row.getByRole("button", { name: /^Оценить/ })).toHaveCount(0);

    await row.getByRole("button", { name: /^Перенести/ }).tap();
    await look(page, "h-ph-acts");
    await sheet(page).locator(".p-li", { hasText: "Сколько займёт" }).tap();
    await sheet(page).getByLabel("Своё время").fill("1,5 ч");
    await sheet(page).getByRole("button", { name: "Сохранить" }).tap();
    await expect(row.locator("small")).toHaveText("1 ч 30 мин");
    await expect(hrs(page, "evening")).toHaveText("2 ч 20 мин из 2 ч");
  });

  test("тёмная тема", async ({ page, request: r }) => {
    await start(page, r);
    await dark(page);
    await page.goto("/");
    await expect(page.getByTestId("fit")).toBeVisible();
    await look(page, "h-ph-dark");
  });
});
