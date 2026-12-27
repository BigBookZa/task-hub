// 1.8.4: дата, время, часть дня и оценка прямо в названии. Сначала разбор текста таблицей (что понимается и что обязано
// остаться словами), потом окно «Новая задача», вставленный список с одним «Отменить» и правка времени и оценки в карточке.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { offKeys, partOf, readEst, readTime, readTitle, splitLines } from "../../frontend/src/when";
import { measure } from "./measure";

const TODAY = "2026-12-25"; // пятница
/** «название | день | время | часть дня | оценка»; пусто — не распознано */
const show = (text: string, off: string[] = []) => {
  const p = readTitle(text, TODAY, off);
  return [p.title, p.day?.slice(5) || "", p.time || "", p.part || "", p.est || ""].join(" | ");
};

const KNOWN: [string, string][] = [
  // из описания, показанного пользователю
  ["Созвон с провайдером завтра в 15:30, 20 мин", "Созвон с провайдером | 12-26 | 15:30 |  | 20"],
  ["Созвон в пт", "Созвон | 01-01 |  |  | "],
  ["Созвон через 3 дня", "Созвон | 12-28 |  |  | "],
  ["Созвон 28.12", "Созвон | 12-28 |  |  | "],
  ["Созвон в 15:30", "Созвон |  | 15:30 |  | "],
  ["Созвон 1,5 часа", "Созвон |  |  |  | 90"],
  ["Созвон утром", "Созвон |  |  | morning | "],
  // день
  ["Сегодня оплатить хостинг", "Оплатить хостинг | 12-25 |  |  | "],
  ["завтра оплатить хостинг", "оплатить хостинг | 12-26 |  |  | "],
  ["Послезавтра: созвон", "Созвон | 12-27 |  |  | "],
  ["Созвон во вторник", "Созвон | 12-29 |  |  | "],
  ["Созвон в эту среду", "Созвон | 12-30 |  |  | "],
  ["Созвон в следующий понедельник", "Созвон | 12-28 |  |  | "],
  ["Созвон в следующее воскресенье в 11", "Созвон | 01-03 | 11:00 |  | "],
  ["Созвон в пт, 01.01, с банком", "Созвон, с банком | 01-01 |  |  | "],
  ["Созвон сб, 26.12", "Созвон | 12-26 |  |  | "],
  ["Пн: созвон", "Созвон | 12-28 |  |  | "],
  ["Созвон пн 15:30", "Созвон | 12-28 | 15:30 |  | "],
  ["Продлить домен 28 декабря", "Продлить домен | 12-28 |  |  | "],
  ["Продлить домен 5 янв. в 12:00", "Продлить домен | 01-05 | 12:00 |  | "],
  ["Продлить домен 01.02.2027 г.", "Продлить домен | 02-01 |  |  | "],
  ["Продлить домен 5 января 2027 года", "Продлить домен | 01-05 |  |  | "],
  ["Снять показания 28 числа", "Снять показания | 12-28 |  |  | "],
  ["Снять показания 20 числа", "Снять показания | 01-20 |  |  | "],
  ["Проверить через неделю", "Проверить | 01-01 |  |  | "],
  ["Проверить через 2 недели", "Проверить | 01-08 |  |  | "],
  ["Проверить через месяц", "Проверить | 01-25 |  |  | "],
  // время
  ["Созвон в 9 утра", "Созвон |  | 09:00 |  | "],
  ["Созвон в 3 часа дня", "Созвон |  | 15:00 |  | "],
  ["Созвон в 8 вечера", "Созвон |  | 20:00 |  | "],
  ["Созвон завтра в 3", "Созвон | 12-26 | 15:00 |  | "],
  ["Созвон в 15 с Иваном", "Созвон с Иваном |  | 15:00 |  | "],
  ["Созвон в 15 часов", "Созвон |  | 15:00 |  | "],
  ["Созвон в 15.30", "Созвон |  | 15:30 |  | "],
  ["Созвон в 15-30", "Созвон |  | 15:30 |  | "],
  ["Созвон вечером в 8", "Созвон |  | 20:00 | evening | "],
  ["Подъём утром в 6", "Подъём |  | 06:00 | morning | "],
  ["Подъём в 6:00", "Подъём |  | 06:00 |  | "],
  ["Созвон завтра 15:00-16:30", "Созвон | 12-26 | 15:00 |  | 90"],
  ["Созвон с 10:00 до 11:00 с банком", "Созвон с банком |  | 10:00 |  | 60"],
  ["Созвон в 15 - 20 мин", "Созвон |  | 15:00 |  | 20"],
  // часть дня и оценка
  ["Разобрать почту завтра с утра", "Разобрать почту | 12-26 |  | morning | "],
  ["Позвонить им вечером", "Позвонить им |  |  | evening | "],
  ["Созвон на 20 минут", "Созвон |  |  |  | 20"],
  ["Созвон на час", "Созвон |  |  |  | 60"],
  ["Созвон полчаса", "Созвон |  |  |  | 30"],
  ["Отчёт полтора часа", "Отчёт |  |  |  | 90"],
  ["Отчёт 1 ч 30 мин", "Отчёт |  |  |  | 90"],
  ["Отчёт 2ч", "Отчёт |  |  |  | 120"],
  ["Отчёт ~40мин.", "Отчёт |  |  |  | 40"],
  // знаки вокруг вырезанного
  ["Созвон (завтра в 15:30) с банком", "Созвон с банком | 12-26 | 15:30 |  | "],
  ["Созвон (завтра, обсудить план)", "Созвон (обсудить план) | 12-26 |  |  | "],
  ["Созвон, завтра, обсудить план", "Созвон, обсудить план | 12-26 |  |  | "],
  ["Созвон завтра, обсудить план", "Созвон, обсудить план | 12-26 |  |  | "],
  ["Созвон — завтра — важно", "Созвон — важно | 12-26 |  |  | "],
  ["Созвон завтра!", "Созвон! | 12-26 |  |  | "],
  ["завтра в 15:30", " | 12-26 | 15:30 |  | "],
  ["Созвон завтра, 26.12", "Созвон | 12-26 |  |  | "],
  ["СОЗВОН В ПТ В 15:30", "СОЗВОН | 01-01 | 15:30 |  | "],
  ["Сделать обмен с 1С завтра", "Сделать обмен с 1С | 12-26 |  |  | "],
  ["Созвон в 11 с 1С", "Созвон с 1С |  | 11:00 |  | "],
  ["Вечером 31.12 поздравить", "Поздравить | 12-31 |  | evening | "],
  ["Монитор 27\" завтра", "Монитор 27\" | 12-26 |  |  | "],
  ["20 мин: растяжка", "растяжка |  |  |  | 20"],
  ["Созвон по 1С 15:30", "Созвон по 1С |  | 15:30 |  | "],
  ["Созвон в 15ч", "Созвон |  | 15:00 |  | "],
  ["Созвон в час дня", "Созвон |  | 13:00 |  | "],
  ["Открыть https://site.ru/page завтра", "Открыть https://site.ru/page | 12-26 |  |  | "],
  ["Созвон,завтра,15:30", "Созвон | 12-26 | 15:30 |  | "],
  ["Созвон в 7 с утра", "Созвон |  | 07:00 | morning | "],
  ["Пост в 12", "Пост |  | 12:00 |  | "],
  ["Стрижка в субботу в 5", "Стрижка | 12-26 | 17:00 |  | "],
  ["📞 Созвон завтра", "📞 Созвон | 12-26 |  |  | "],
  ["Созвон завтра до 15:00", "Созвон до 15:00 | 12-26 |  |  | "],
];

// сомнительное: слова остаются в названии, ничего не выставляется
const PLAIN = [
  "Отчёт за 24.12", "Отчёт за вчера", "Отчёт 24.12", "Отчёт за завтра", "Расставить товар в 3 магазинах", "Сдать отчёт до 28.12",
  "Перенести созвон на пятницу", "Перенести созвон на 28.12", "Записаться к врачу на 15:30", "Подготовить документы на завтра", "Сдать до завтра",
  "Перезвонить через 20 мин", "Проверять каждые 20 мин", "Лендинг открывается за 5 мин", "Ответить за 2 часа до созвона", "Проверять раз в 2 часа",
  "Созвоны с 24.12 по 30.12", "Отпуск 28.12–30.12", "Отпуск 28-30.12", "Встреча 28 и 29 декабря", "Созвоны в пн и ср", "Созвоны в пн, ср, пт",
  "Созвоны в 15:00 и 17:00", "Созвоны в 15:00 и в 17:00", "Созвон завтра или послезавтра", "Созвон сегодня или 28.12", "Поздравить с днём рождения", "Поздравить с 8 марта",
  "Билеты одним днём", "Обновить Python 3.11", "Обновить до версии 1.8.4", "Счёт на 1.12 руб", "Купить 5.10 кг", "Сервер 203.0.113.10", "Уложиться в 24 часа",
  "Созвон в 12:00 МСК", "Созвон в 15 по Москве", "Лампа 10 Вт", "Позвонить в СБ", "Чёрная пятница", "Сделать через день",
  "Перенести на 20 минут раньше", "Ходить 30 мин в день", "Урок 20–30 мин", "Ускорить в 3 раза", "В 3 с половиной раза дешевле", "Квартира 45 м", "Дело № 28.12",
  "Выгрузить остатки в 1С", "Проверить обмен в 1С:УТ", "Посмотреть фильм «Завтра»", "Созвон по проекту «Завтра в 15:30»", "Тренировка 3х20 мин",
  "15 минут растяжки", "Ответить в течение 2 часов", "Прийти не позже 15:00", "Поменять часы работы 10:00–20:00",
  "Проверить прокси 203.0.113.7:8080", "Смена в ночь с пт на сб", "Прогреть аккаунт 3 дня", "Созвон в 3-4", "Созвон в 3 или 4", "Урок в 5 классе",
  "Сб и вс отдыхать", "Ср. чек посчитать", "Счёт от 28.12", "Задача NIKASDEV-1899 до пятницы", "Билеты на 5 января", "Созвон через час",
  "Открыть https://site.ru/28.12/page", "Проверить отчёт_28.12.xlsx", "Отправить файл 28.12.pdf", "Созвон завтра/послезавтра", "Заявка #15:30",
  "В понедельник в 10 созвон, в среду отчёт", "Подождать 5 минут", "Регистрация, пауза 10 минут", "constructor toString", "Отчёт 32.12", "Отчёт 30.02.2027", "Созвон в 25:00", "Созвон 01.12.2026", "", "   ",
];

test("разбор названия: что понимается", () => {
  for (const [text, want] of KNOWN) expect.soft(show(text), text).toBe(want);
});

test("разбор названия: сомнительное остаётся словами", () => {
  for (const text of PLAIN) expect.soft(show(text), text).toBe(`${text.trim()} |  |  |  | `);
});

test("разбор названия: крестик возвращает слова, часть дня по границам из настроек, поля и списки", () => {
  const text = "Созвон завтра в 15:30, 20 мин";
  const p = readTitle(text, TODAY);
  expect(p.marks.map((m) => m.label)).toEqual(["сб, 26.12", "15:30", "≈ 20 мин"]);
  expect(show(text, offKeys(p, "day"))).toBe("Созвон завтра |  | 15:30 |  | 20");
  expect(show(text, offKeys(p, "time"))).toBe("Созвон в 15:30 | 12-26 |  |  | 20");
  expect(show(text, offKeys(p, "est"))).toBe("Созвон, 20 мин | 12-26 | 15:30 |  | ");
  const slot = readTitle("Созвон 15:00–16:00", TODAY);
  expect(slot.marks.map((m) => m.label)).toEqual(["15:00–16:00 · ≈ 1 ч"]);
  expect(show("Созвон 15:00–16:00", offKeys(slot, "time"))).toBe("Созвон 15:00–16:00 |  |  |  | ");
  expect(readTitle("Созвон 15:00–16:00, 20 мин", TODAY).est).toBe(20);

  const parts = { morning: ["08:00", "12:00"], day: ["12:00", "18:00"], evening: ["18:00", "23:00"] } as const;
  const late = { morning: ["06:00", "13:00"], day: ["13:00", "17:00"], evening: ["17:00", "23:00"] } as const;
  expect(["07:00", "11:59", "12:00", "17:59", "18:00", "23:30"].map((t) => partOf(t, parts as never))).toEqual(["morning", "morning", "day", "day", "evening", "evening"]);
  expect(["12:30", "17:00"].map((t) => partOf(t, late as never))).toEqual(["morning", "evening"]);

  expect(["15:30", "15.30", "1530", "930", "9", "3", "03", "", "25", "15:7", "утром"].map(readTime))
    .toEqual(["15:30", "15:30", "15:30", "09:30", "09:00", "15:00", "03:00", null, undefined, undefined, undefined]);
  expect(["20", "20 мин", "20м", "1,5 ч", "1 ч 30 мин", "1:30", "час", "полчаса", "", "0", "много", "20 мин завтра"].map(readEst))
    .toEqual([20, 20, 20, 90, 90, 90, 60, 30, null, undefined, undefined, undefined]);
  expect(splitLines("План:\r\n- Созвон\n• Домен\n\n  1. Почта\n2) Счёт\n- [ ] Акт\n☐ Письмо\nОтчёт\tзавтра\n-5 градусов\n"))
    .toEqual(["План:", "Созвон", "Домен", "Почта", "Счёт", "Акт", "Письмо", "Отчёт завтра", "-5 градусов"]);
});

// ---------- в браузере ----------

const reset = async (r: APIRequestContext) => {
  await r.post("/api/dev/reset", { data: { demo: false } });
  await r.post("/api/dev/today", { data: { day: TODAY } });
};
type T = { id: number; title: string; day: string | null; time: string | null; part: string | null; estimate_min: number | null; state: string };
const all = async (r: APIRequestContext) => (await (await r.get("/api/tasks")).json()) as T[];
const pasteInto = (page: Page, sel: string, text: string) => page.locator(sel).evaluate((el, t) => {
  const data = new DataTransfer();
  data.setData("text/plain", t);
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, text);
const shot = async (page: Page, name: string) => { if (process.env.TH_SHOTS) await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` }); };

test("окно: метки, крестик, выбор кнопкой важнее слов, задача встаёт на день и время", async ({ page, request }) => {
  await reset(request);
  await page.goto("/");
  await page.getByRole("button", { name: "+ Задача" }).first().click();
  const dlg = page.locator(".dlg");
  const title = dlg.getByLabel("Название");
  const marks = dlg.locator(".marks .chip");
  const on = (i: number) => dlg.locator(".seg").nth(i).locator("button.on");
  await expect(dlg).toContainText("Можно сразу «завтра в 15:30, 20 мин»");
  await expect(on(0)).toHaveText("Сегодня");
  await page.evaluate(() => document.fonts.ready); // до загрузки шрифта окно на 3 точки выше
  const before = (await dlg.boundingBox())!;
  await shot(page, "new-empty");

  await title.fill("Созвон с провайдером завтра в 15:30, 20 мин");
  await expect(marks).toHaveText(["сб, 26.12", "15:30", "≈ 20 мин"]);
  await expect(on(0)).toHaveText("Завтра");
  await expect(on(1)).toHaveText("день");
  const after = (await dlg.boundingBox())!;
  expect([after.x, after.y, after.width, after.height]).toEqual([before.x, before.y, before.width, before.height]); // окно не прыгает
  await shot(page, "new-marks");

  // крестик: слова остаются в названии, день — снова тот, с которого открыли окно
  await marks.first().getByRole("button").click();
  await expect(marks).toHaveText(["15:30", "≈ 20 мин"]);
  await expect(on(0)).toHaveText("Сегодня");
  await expect(title).toBeFocused();

  // кнопка важнее слов: «завтра» из названия уходит, день — выбранный
  await title.fill("Созвон с провайдером послезавтра в 15:30, 20 мин");
  await expect(on(0)).toHaveText("Вс, 27.12");
  await dlg.getByRole("button", { name: "Завтра", exact: true }).click();
  await expect(title).toHaveValue("Созвон с провайдером в 15:30, 20 мин");
  await expect(on(0)).toHaveText("Завтра");
  await title.press("Enter");
  await expect(dlg).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Задача на завтра, 15:30");
  expect(await all(request)).toMatchObject([{ title: "Созвон с провайдером", day: "2026-12-26", time: "15:30", part: "day", estimate_min: 20, state: "planned" }]);
});

test("список: вставка строк, снятая строка не добавляется, «Отменить» убирает все разом", async ({ page, request }) => {
  await reset(request);
  await page.goto("/backlog");
  await page.getByRole("button", { name: "+ Задача" }).first().click();
  const dlg = page.locator(".dlg");
  const rows = dlg.locator(".ntl li");
  await pasteInto(page, "#nt-title", "- Созвон с провайдером завтра в 15:30, 20 мин\n- Продлить домен 28.12\n- Лишняя строка\n- Разобрать почту\n- Отчёт за 24.12\n- Сверить остатки в 3 магазинах\n- Позвонить в банк в пн утром\n- Собрать отчёт 1,5 часа");
  await expect(rows).toHaveCount(8);
  await expect(dlg.getByRole("heading")).toHaveText("Новые задачи");
  await expect(rows.nth(0).locator(".chip")).toHaveText(["сб, 26.12", "15:30", "≈ 20 мин"]);
  await expect(rows.nth(4).locator(".chip")).toHaveCount(0);
  await expect(rows.nth(6).locator(".chip")).toHaveText(["пн, 28.12", "утро"]);
  await expect(dlg.getByRole("button", { name: "Добавить 8 задач" })).toBeFocused();
  await shot(page, "new-list");
  await rows.nth(2).getByRole("checkbox").click();
  await expect(rows.nth(2).getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  await rows.nth(3).getByRole("textbox").fill("Разобрать почту сегодня вечером");
  await rows.nth(1).locator(".chip button").click(); // «28.12» — слова, а не дата
  await dlg.getByRole("button", { name: "Добавить 7 задач" }).click();
  await expect(dlg).toHaveCount(0);
  const toast = page.locator(".toast", { hasText: "Добавлено: 7 задач" });
  await expect(toast).toBeVisible();
  const got = Object.fromEntries((await all(request)).map((t) => [t.title, [t.day, t.time, t.part, t.estimate_min]]));
  expect(got).toEqual({
    "Созвон с провайдером": ["2026-12-26", "15:30", "day", 20],
    "Продлить домен 28.12": [null, null, null, null],
    "Разобрать почту": ["2026-12-25", null, "evening", null],
    "Отчёт за 24.12": [null, null, null, null],
    "Сверить остатки в 3 магазинах": [null, null, null, null],
    "Позвонить в банк": ["2026-12-28", null, "morning", null],
    "Собрать отчёт": [null, null, null, 90],
  });
  await toast.getByRole("button", { name: "Отменить" }).click();
  await expect(page.locator(".toast", { hasText: "Откатил" })).toBeVisible();
  expect(await all(request)).toEqual([]);
});

test("список: одна строка вставляется как обычно, «Одной задачей» склеивает, длинный список не растягивает окно", async ({ page, request }) => {
  await reset(request);
  await page.goto("/");
  await page.getByRole("button", { name: "+ Задача" }).first().click();
  const dlg = page.locator(".dlg");
  await pasteInto(page, "#nt-title", "Созвон\n");
  await expect(dlg.locator(".ntl")).toHaveCount(0);
  await pasteInto(page, "#nt-title", "Договор с типографией\nзавтра в 12:00");
  await expect(dlg.locator(".ntl li")).toHaveCount(2);
  await dlg.getByRole("button", { name: "Одной задачей" }).click();
  await expect(dlg.getByLabel("Название")).toHaveValue("Договор с типографией завтра в 12:00");
  await expect(dlg.locator(".marks .chip")).toHaveText(["сб, 26.12", "12:00"]);

  await dlg.getByLabel("Название").fill("");
  await pasteInto(page, "#nt-title", Array.from({ length: 130 }, (_, i) => `Очень длинное название задачи из вставленного списка, которое не помещается в одну строку, номер ${i + 1} завтра в 15:30, 1 ч 30 мин`).join("\n"));
  await expect(dlg.locator(".ntl li")).toHaveCount(100);
  await expect(page.locator(".toast.err")).toContainText("взяты первые 100 строк из 130");
  for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    const m = await dlg.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth, list: (el.querySelector(".ntl") as HTMLElement).scrollWidth - (el.querySelector(".ntl") as HTMLElement).clientWidth }));
    expect(m.sh, `окно по высоте на ${size.width}`).toBeLessThanOrEqual(m.ch + 1); // листается список, а не окно
    expect(m.sw).toBeLessThanOrEqual(m.cw + 1);
    expect(m.list).toBeLessThanOrEqual(1);
    await expect(dlg.getByRole("button", { name: "Добавить 100 задач" })).toBeInViewport();
    expect(await measure(page)).toEqual([]);
    await shot(page, `new-list-long-${size.width}`);
  }
  // контроль: в низком окне замер обязан найти прокрутку
  await page.setViewportSize({ width: 1000, height: 380 });
  expect(await dlg.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(1);
});

test("карточка: время и оценка меняются в окошке «Перенести», часть дня идёт за временем", async ({ page, request }) => {
  await reset(request);
  const t = (await (await request.post("/api/tasks", { data: { title: "Созвон с банком", day: TODAY, time: "10:00", part: "morning" } })).json()) as T;
  const now = async () => (await (await request.get(`/api/tasks/${t.id}`)).json()) as T;
  await page.goto(`/task/${t.id}`);
  const chips = page.locator(".scr-task .meta .chip");
  await expect(chips.nth(1)).toHaveText("сегодня · утро · 10:00");
  await expect(chips.nth(2)).toHaveText("без оценки");

  await chips.nth(2).click(); // щелчок по оценке открывает окошко сразу на ней
  const est = page.getByLabel("Оценка", { exact: true });
  const time = page.getByLabel("Время", { exact: true });
  await expect(est).toBeFocused();
  await shot(page, "card-pop");
  const day = page.locator(".pop .seg").first();
  expect((await day.boundingBox())!.height).toBeLessThan(45); // дни — в одну строку
  await est.fill("1,5 ч");
  await est.press("Enter");
  await expect(chips.nth(2)).toHaveText("≈ 1 ч 30 мин");
  await expect(est).toHaveValue("1 ч 30 мин");
  expect((await now()).estimate_min).toBe(90);

  await time.fill("скоро");
  await time.press("Enter");
  await expect(time).toHaveAttribute("aria-invalid", "true");
  await time.fill("1630");
  await page.locator(".scr-task h1 input").click(); // щелчок мимо: набранное сохраняется
  await expect(time).toHaveCount(0);
  await expect(chips.nth(1)).toHaveText("сегодня · день · 16:30");
  expect(await now()).toMatchObject({ time: "16:30", part: "day", estimate_min: 90 });

  await page.locator(".scr-task").getByRole("button", { name: "Перенести", exact: true }).click();
  await time.fill("20:00");
  await time.press("Escape"); // Escape — не менять
  await expect(time).toHaveCount(0);
  await page.waitForTimeout(300);
  expect((await now()).time).toBe("16:30");

  await page.locator(".scr-task").getByRole("button", { name: "Перенести", exact: true }).click();
  await time.fill("20:00");
  await page.locator(".pop .seg").first().getByRole("button", { name: "Завтра" }).click(); // набрал время и сразу день
  await expect(chips.nth(1)).toHaveText("завтра · вечер · 20:00");
  expect(await now()).toMatchObject({ day: "2026-12-26", time: "20:00", part: "evening" });

  await page.locator(".scr-task").getByRole("button", { name: "Перенести", exact: true }).click();
  await time.fill("");
  await time.press("Enter");
  await expect(chips.nth(1)).toHaveText("завтра · вечер");
  await expect(page.locator(".toast").last()).toContainText("Время убрано");
  expect((await now()).time).toBeNull();
});
