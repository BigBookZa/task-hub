// 1.8.1 «Запланированные» и другие дни в «Моём дне». Сегодня — чт 24.12.2026 (часы режима разработки).
// Пункт меню с числом → месяц с неделей и точками → щелчок по дню → неделя списком с платежом → перетаскивание в списке
// и на день календаря, «Отменить» → «+ на этот день» → прошлый день только просмотр → клавиши ← → T. «Мой день»:
// ‹ › и календарь по дате, «Сегодня», полоса «План на …», S и C от показанного дня. Без прокрутки на 1366 и 1920.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { measure } from "./measure";

const shot = async (page: Page, name: string) => {
  if (process.env.TH_SHOTS) await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` });
};
const SIZES = [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }];

async function task(r: APIRequestContext, title: string, day: string, extra: Record<string, unknown> = {}) {
  const res = await r.post("/api/tasks", { data: { title, day, ...extra } });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as { id: number };
}
async function dayTitles(r: APIRequestContext, d: string) {
  return ((await (await r.get(`/api/day?d=${d}`)).json()).items as { title: string }[]).map((t) => t.title);
}

async function seed(r: APIRequestContext) {
  await r.post("/api/dev/reset", { data: { demo: false } });
  // прошлый день с выполненной задачей: ставим часы на 22.12, закрываем, возвращаемся на 24.12
  await r.post("/api/dev/today", { data: { day: "2026-12-22" } });
  const old = await task(r, "Прошлая выполненная", "2026-12-22");
  await r.post(`/api/tasks/${old.id}/complete`, { data: {} });
  await r.post("/api/dev/today", { data: { day: "2026-12-24" } });
  await task(r, "Сегодняшняя", "2026-12-24", { part: "morning" });
  await task(r, "Завтрашняя", "2026-12-25", { part: "morning", time: "09:00" });
  await task(r, "Созвон с поставщиком", "2026-12-29", { part: "morning", time: "10:30" });
  await task(r, "Запустить постинг", "2026-12-29", { part: "evening", time: "20:00" });
  const reg = await (await r.post("/api/registries", { data: { name: "Оплаты", fields: [
    { name: "Сервис", kind: "text" }, { name: "Сумма", kind: "money" }, { name: "Следующий платёж", kind: "reminder" }] } })).json();
  const fid = (n: string) => reg.fields.find((f: { name: string }) => f.name === n).id as number;
  await r.post(`/api/registries/${reg.id}/records`, { data: { values: {
    [fid("Сервис")]: "Домен example.com", [fid("Сумма")]: 890, [fid("Следующий платёж")]: { date: "2026-12-29", remind: 3, repeat: "year" } } } });
}

const dd = (page: Page, d: string) => page.locator(`.wl .dd[data-day="${d}"]`);
const cell = (page: Page, d: string) => page.locator(`.pside .mgrid .c[data-day="${d}"]`);

test("«Запланированные»: месяц, неделя, платёж, перетаскивание, прошлые дни, клавиши", async ({ page, request }) => {
  await seed(request);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  // 1. пункт меню сразу после «Мой день», с числом задач впереди (25, 29, 29)
  const items = page.locator(".nav .it");
  const labels = await items.allInnerTexts();
  const iDay = labels.findIndex((l) => l.startsWith("Мой день"));
  await expect(items.nth(iDay + 1)).toHaveText(/^Запланированные\s*3$/); // счётчики приходят после меню
  await items.nth(iDay + 1).click();
  await expect(page).toHaveURL(/\/planned$/);
  await expect(page.locator(".top h1")).toHaveText("Запланированные");

  // 2. месяц: декабрь 2026, сегодня — кольцо, неделя 21–27 — полоса, точки на днях с задачами и платежом
  await expect(page.locator(".pside .mh")).toContainText("Декабрь");
  await expect(page.locator(".pside .mh")).toContainText("2026");
  await expect(cell(page, "2026-12-24")).toHaveClass(/today/);
  await expect(cell(page, "2026-12-24")).toHaveClass(/sel/);
  await expect(page.locator(".pside .c.band")).toHaveCount(7);
  await expect(cell(page, "2026-12-21")).toHaveClass(/bs/);
  await expect(cell(page, "2026-12-29").locator(".dots i")).toHaveCount(3); // 2 задачи + платёж
  await expect(cell(page, "2026-12-29").locator(".dots i.py")).toHaveCount(1);
  await expect(cell(page, "2026-12-22").locator(".dots i.dn")).toHaveCount(1);
  // «Впереди»
  const ahead = page.getByTestId("ahead");
  await expect(ahead).toContainText("Завтра, пт 25");
  await expect(ahead).toContainText("1 задача");
  await expect(ahead).toContainText("До конца декабря");
  await expect(ahead).toContainText("3 задачи");
  await expect(ahead).toContainText("Домен example.com, 29.12");
  await expect(ahead).toContainText("890 ₽");

  // 3. неделя: «21 декабря — 27 декабря · эта неделя»; прошлый день 22 — только просмотр
  await expect(page.locator(".wvh")).toContainText("21 декабря — 27 декабря");
  await expect(page.locator(".wvh")).toContainText("эта неделя");
  await expect(dd(page, "2026-12-22")).toContainText("выполнено 1 из 1");
  await expect(dd(page, "2026-12-22").getByRole("button", { name: "+ на этот день" })).toHaveCount(0);
  await expect(dd(page, "2026-12-22").locator(".tr")).toHaveAttribute("draggable", "false");
  await expect(dd(page, "2026-12-22").locator(".tr button.ic")).toHaveCount(0);
  await expect(dd(page, "2026-12-23")).toContainText("свободно");
  await expect(dd(page, "2026-12-23")).toHaveClass(/free/);
  await shot(page, "planned-week-now");

  // 4. щелчок по 29 в календаре — его неделя: «28 декабря — 3 января · следующая неделя»
  await cell(page, "2026-12-29").click();
  await expect(page).toHaveURL(/\/planned\?d=2026-12-29$/);
  await expect(page.locator(".wvh")).toContainText("28 декабря — 3 января");
  await expect(page.locator(".wvh")).toContainText("следующая неделя");
  await expect(dd(page, "2026-12-29")).toHaveClass(/sel/);
  await expect(dd(page, "2027-01-01")).toContainText("пятница · январь");
  const pay = dd(page, "2026-12-29").locator(".payr");
  await expect(pay).toContainText("Платёж: Домен example.com — 890 ₽");
  await expect(pay).toContainText("«Оплатить» встанет 26.12");
  await expect(dd(page, "2026-12-29").locator(".tr .t")).toHaveText(["Созвон с поставщиком", "Запустить постинг"]);
  await expect(dd(page, "2026-12-29").locator(".tr").first()).toContainText("10:30");
  await shot(page, "planned-week-next");

  // 5. перетащить «Созвон» на среду 30 в списке → тост с «Отменить» → вернулся на 29
  await dd(page, "2026-12-29").locator(".tr", { hasText: "Созвон" }).dragTo(dd(page, "2026-12-30"));
  await expect(page.locator(".toast").filter({ hasText: "«Созвон с поставщиком» — на ср, 30.12" })).toBeVisible();
  await expect(dd(page, "2026-12-30").locator(".tr .t")).toHaveText(["Созвон с поставщиком"]);
  expect(await dayTitles(request, "2026-12-30")).toEqual(["Созвон с поставщиком"]);
  await page.locator(".toast").filter({ hasText: "Созвон" }).getByRole("button", { name: "Отменить" }).click();
  await expect(dd(page, "2026-12-29").locator(".tr .t")).toHaveText(["Созвон с поставщиком", "Запустить постинг"]);
  expect(await dayTitles(request, "2026-12-30")).toEqual([]);

  // 6. перетащить «Постинг» на 31 в календаре; время и часть дня остаются
  await dd(page, "2026-12-29").locator(".tr", { hasText: "постинг" }).dragTo(cell(page, "2026-12-31"));
  await expect(page.locator(".toast").filter({ hasText: "«Запустить постинг» — на чт, 31.12" })).toBeVisible();
  await expect(dd(page, "2026-12-31").locator(".tr")).toContainText("20:00");
  // на прошедший день бросить нельзя
  await dd(page, "2026-12-31").locator(".tr").dragTo(cell(page, "2026-12-22"));
  await page.waitForTimeout(400);
  expect(await dayTitles(request, "2026-12-31")).toEqual(["Запустить постинг"]);

  // 7. «+ на этот день» у среды 30
  await dd(page, "2026-12-30").hover();
  await dd(page, "2026-12-30").getByRole("button", { name: "+ на этот день" }).click();
  const dlg = page.locator(".dlg");
  await expect(dlg.locator(".seg button.on")).toHaveText("Ср, 30.12");
  await dlg.getByLabel("Название").fill("Новая на среду");
  await dlg.getByRole("button", { name: "Добавить" }).click();
  await expect(dd(page, "2026-12-30").locator(".tr .t")).toHaveText(["Новая на среду"]);
  await expect(page.locator(".nav .it", { hasText: "Запланированные" })).toContainText("4");

  // 8. платёж ведёт в запись реестра
  await expect(pay).toHaveAttribute("href", /\/r\/\d+\?rec=\d+/);

  // 9. клавиши: → неделя вперёд, T — сегодня, ← — неделя назад
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".wvh")).toContainText("4 января — 10 января");
  await expect(page.locator(".wvh")).toContainText("через 2 нед.");
  await expect(page.locator(".pside .mh")).toContainText("Январь");
  await page.keyboard.press("t");
  await expect(page).toHaveURL(/\/planned$/);
  await expect(page.locator(".wvh")).toContainText("эта неделя");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".wvh")).toContainText("прошлая неделя");
  // месяц листается отдельно от недели
  await page.getByRole("button", { name: "Следующий месяц" }).click();
  await expect(page.locator(".pside .mh")).toContainText("Январь");
  await expect(page.locator(".wvh")).toContainText("прошлая неделя");
});

test("«Мой день»: другой день — переключатель, календарь, полоса, S и C, прошлый день", async ({ page, request }) => {
  await seed(request);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByTestId("now")).toBeVisible();
  await expect(page.getByTestId("other-day")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Сегодня", exact: true })).toHaveCount(0);

  // ‹ › по дням
  await page.getByRole("button", { name: "Следующий день" }).click();
  await expect(page).toHaveURL(/\?d=2026-12-25$/);
  await expect(page.getByTestId("other-day")).toContainText("План на пятница, 25 декабря — завтра");
  await expect(page.locator(".list .row .t")).toHaveText(["Завтрашняя"]);
  await expect(page.getByTestId("now")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\?d=2026-12-26$/);
  await expect(page.locator(".main .empty h2")).toHaveText("На 26 декабря задач нет");

  // календарь по дате → 29 декабря
  await page.getByTestId("day-pick").click();
  const pop = page.getByRole("dialog", { name: "Календарь" });
  await expect(pop).toBeVisible();
  await expect(pop.locator('.c[data-day="2026-12-29"] .dots i')).toHaveCount(3);
  await pop.locator('.c[data-day="2026-12-29"]').click();
  await expect(page).toHaveURL(/\?d=2026-12-29$/);
  await expect(pop).toHaveCount(0);
  await expect(page.getByTestId("other-day")).toContainText("План на вторник, 29 декабря — через 5 дней");
  await expect(page.locator(".dsw .dt")).toHaveText("вт, 29 декабря");
  await expect(page.locator(".list .row .t")).toHaveText(["Созвон с поставщиком", "Запустить постинг"]);
  await shot(page, "day-other");

  // S — на день позже показанного (30.12), C — задача на показанный день
  await page.keyboard.press("j");
  await page.keyboard.press("s");
  await expect(page.locator(".toast").filter({ hasText: "«Созвон с поставщиком» — на ср, 30.12" })).toBeVisible();
  expect(await dayTitles(request, "2026-12-30")).toEqual(["Созвон с поставщиком"]);
  await page.keyboard.press("c");
  const dlg = page.locator(".dlg");
  await expect(dlg.locator(".seg button.on")).toHaveText("Вт, 29.12");
  await dlg.getByLabel("Название").fill("На вторник с клавиши C");
  await dlg.getByRole("button", { name: "Добавить" }).click();
  await expect(page.locator(".list .row .t")).toContainText(["На вторник с клавиши C"]);
  expect(await dayTitles(request, "2026-12-29")).toContain("На вторник с клавиши C");
  // «Готово» на будущем дне — можно
  await page.locator(".list .row", { hasText: "постинг" }).locator("button.ic").click();
  await expect(page.locator(".toast").filter({ hasText: "Готово: «Запустить постинг»" })).toBeVisible();

  // «Календарь» в полосе — «Запланированные» на этом дне
  await page.getByTestId("other-day").getByRole("link", { name: "Календарь" }).click();
  await expect(page).toHaveURL(/\/planned\?d=2026-12-29$/);
  await page.goBack();
  await expect(page.getByTestId("other-day")).toBeVisible();

  // T — сегодня: полосы нет, «Сейчас» есть
  await page.keyboard.press("t");
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await expect(page.getByTestId("other-day")).toHaveCount(0);
  await expect(page.getByTestId("now")).toBeVisible();

  // прошлый день — только просмотр: нет «+ Задача», отметка не кнопка, C и X не действуют
  await page.goto("/?d=2026-12-22");
  await expect(page.getByTestId("other-day")).toContainText("Прошедший день: вторник, 22 декабря — только просмотр");
  await expect(page.getByRole("button", { name: "+ Задача" })).toHaveCount(0);
  await expect(page.locator(".list .row button.ic")).toHaveCount(0);
  await page.keyboard.press("c");
  await expect(page.locator(".dlg")).toHaveCount(0);
  await page.getByRole("button", { name: "Сегодня", exact: true }).click();
  await expect(page.getByTestId("other-day")).toHaveCount(0);
});

test("без прокрутки: «Запланированные» и другой день, с данными и пустые", async ({ page, request }) => {
  const bad: string[] = [];
  for (const state of ["data", "empty"] as const) {
    if (state === "data") await seed(request);
    else {
      await request.post("/api/dev/reset", { data: { demo: false } });
      await request.post("/api/dev/today", { data: { day: "2026-12-24" } });
    }
    for (const size of SIZES) {
      await page.setViewportSize(size);
      for (const path of ["/planned", "/planned?d=2026-12-29", "/?d=2026-12-29", "/?d=2026-12-22"]) {
        for (const herm of ["on", "off"]) {
          await page.addInitScript((h) => localStorage.setItem("th-herm", h), herm);
          await page.goto(path);
          await page.locator(".main").first().waitFor();
          await page.locator(path.startsWith("/planned") ? ".wvh" : ".dsw").first().waitFor();
          await page.waitForTimeout(250);
          const m = await measure(page);
          if (m.length) bad.push(`${size.width}×${size.height} ${state} ${path} herm=${herm}: ${m.join("; ")}`);
          await shot(page, `ns-${state}-${size.width}-${path.replace(/\W+/g, "_")}-${herm}`);
        }
      }
      // открытый календарь по дате не вылезает за окно
      await page.goto("/?d=2026-12-29");
      await page.getByTestId("day-pick").click();
      const box = await page.getByRole("dialog", { name: "Календарь" }).boundingBox();
      if (!box || box.x + box.width > size.width || box.y + box.height > size.height) bad.push(`${size.width} календарь по дате за окном: ${JSON.stringify(box)}`);
      // всплывающий календарь шире своей кнопки по замыслу: .dsw здесь не считается, остальное — да
      const m = (await measure(page)).filter((x) => !x.startsWith(".dsw по ширине"));
      if (m.length) bad.push(`${size.width}×${size.height} ${state} календарь открыт: ${m.join("; ")}`);
      await shot(page, `ns-${state}-${size.width}-daypop`);
    }
  }
  // тёмная тема — для просмотра глазами
  await seed(request);
  await page.setViewportSize(SIZES[0]);
  await page.addInitScript(() => { localStorage.setItem("th-theme", "dark"); localStorage.setItem("th-herm", "on"); });
  for (const path of ["/planned?d=2026-12-29", "/?d=2026-12-29"]) {
    await page.goto(path);
    await page.locator(path.startsWith("/planned") ? ".wvh" : ".dsw").first().waitFor();
    await page.waitForTimeout(250);
    await shot(page, `dark-1366-${path.replace(/\W+/g, "_")}`);
  }
  expect(bad, bad.join("\n")).toEqual([]);
});

test("положительный контроль: «Запланированные» в окне 900×480 дают переполнение", async ({ page, request }) => {
  await seed(request);
  await page.setViewportSize({ width: 900, height: 480 });
  await page.goto("/planned?d=2026-12-29");
  await page.locator(".wvh").waitFor();
  const m = await measure(page);
  expect(m.length, "в узком окне замер должен найти переполнение").toBeGreaterThan(0);
});
