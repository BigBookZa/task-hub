// «Слежение» (1.9.9): адрес с проверкой сразу, поломка — задача и красное число в меню, восстановление закрывает задачу,
// сертификат, диск, программы, пауза, «Не следить», удаление, пустой раздел — на компьютере и телефоне. Сайт — пробный, на этой
// машине; поломки по времени ставит /api/dev/watch.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { fit } from "./fit";
import { measure } from "./measure";
import { get, li, more, sheet, tap, toast } from "./touch";

type W = { id: number; kind: string; name: string; state: string; tasks?: { id: number }[] };
const errs: string[] = [];
test.use({ actionTimeout: 10_000 });
test.afterEach(() => expect(errs, errs.join("\n")).toEqual([]));

async function site() {
  const s = { code: 200, body: "<h1>Каталог</h1>", hits: 0 };
  const srv = createServer((_q, r) => { s.hits++; r.writeHead(s.code, { "content-type": "text/html; charset=utf-8" }); r.end(s.body); });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", () => ok()));
  const port = (srv.address() as AddressInfo).port;
  return { s, port, url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((ok) => { srv.closeAllConnections(); srv.close(() => ok()); }) };
}
async function start(page: Page, r: APIRequestContext) {
  errs.length = 0;
  page.on("pageerror", (e) => errs.push(e.message));
  await r.post("/api/dev/reset", { data: { demo: false } });
}
const put = async (r: APIRequestContext, id: number, body: Record<string, unknown>) => { const x = await r.post(`/api/dev/watch/${id}`, { data: body }); expect(x.status(), await x.text()).toBe(200); };
const list = async (r: APIRequestContext) => ((await get(r, "/api/watch")) as { items: W[] }).items;
const look = async (page: Page, name: string) => { if (process.env.TH_SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.TH_SHOTS}/${name}.png` }); } };

/** Наполненный раздел, как на макете: один не отвечает, у другого кончается сертификат. */
async function fill(r: APIRequestContext) {
  const s = await site();
  const add = async (kind: string, name: string, path = "") => {
    const x = await r.post("/api/watch", { data: { kind, name, target: kind === "site" ? `${s.url}/${path}` : `127.0.0.1:${s.port}` } });
    expect(x.status(), await x.text()).toBe(200);
    return ((await x.json()) as W).id;
  };
  const shop = await add("site", "Сайт магазина", "shop"), promo = await add("site", "Лендинг", "promo"), hub = await add("site", "Task Hub", "hub");
  const vpn = await add("port", "VPN");
  await put(r, shop, { ok: false, error: "ошибка 502", times: 3, ago: 12 });
  await put(r, promo, { ok: true, cert_days: 6 });
  await put(r, hub, { ok: true, cert_days: 86 });
  const own = await list(r), disk = own.find((x) => x.kind === "disk")!.id, units = own.find((x) => x.kind === "units")!.id;
  await put(r, disk, { ok: true, value: { pct: 77, free: 9.8 * 2 ** 30, total: 45 * 2 ** 30 } });
  await r.patch(`/api/watch/${units}`, { data: { units: [{ u: "panel.service", n: "Панель контента" }, { u: "hive.service", n: "Hive" }, { u: "tgbot.service", n: "Бот Telegram" }] } });
  return { s, shop, promo, hub, vpn, disk, units };
}
const row = (page: Page, name: string) => page.locator(".wr").filter({ has: page.getByText(name, { exact: true }) });
const card = (page: Page) => page.locator("aside.aside");

test("компьютер: пусто → новый адрес с проверкой → ошибки формы → удаление", async ({ page, request }) => {
  await start(page, request);
  const s = await site();
  try {
    await page.goto("/");
    await page.getByRole("link", { name: "Слежение" }).click();
    await expect(page.getByText("Адресов пока нет")).toBeVisible();
    await expect(page).toHaveTitle("Слежение — Task Hub");
    await look(page, "w-empty");
    await page.getByRole("button", { name: "+ Адрес" }).first().click();
    await expect(page.getByLabel("Название")).toBeFocused();
    await page.getByLabel("Название").fill("Сайт магазина");
    await page.getByLabel("Адрес сайта").fill("https://10.0.0.5/");
    await page.getByRole("button", { name: "Сохранить и проверить" }).click();
    await expect(page.getByRole("alert")).toContainText("внутреннюю сеть");
    await expect(page.getByLabel("Название")).toHaveValue("Сайт магазина");
    await page.getByLabel("Адрес сайта").fill(s.url);
    await page.getByLabel("На странице должно быть слово").fill("каталог");
    await page.getByLabel("Адрес сайта").press("Enter");
    await expect(toast(page, "Сохранено. «Сайт магазина»: работает")).toBeVisible();
    expect(s.s.hits).toBe(1);
    await expect(row(page, "Сайт магазина")).toContainText("работает");
    await expect(card(page)).toContainText("начали следить");
    // слово пропало со страницы — первая неудача ещё не тревога
    s.s.body = "База данных недоступна";
    await page.getByRole("button", { name: "Проверить сейчас" }).click();
    await expect(row(page, "Сайт магазина")).toContainText("проверяем ещё раз");
    await expect(card(page)).toContainText("на странице нет слова «каталог»");
    expect(((await get(request, "/api/tasks")) as unknown[]).length).toBe(0);
    // «Порт сервера»
    await page.getByRole("button", { name: "+ Адрес" }).first().click();
    await page.getByRole("button", { name: "Порт сервера" }).click();
    await page.getByLabel("Название").fill("VPN");
    await page.getByLabel("Адрес и порт").fill(`127.0.0.1:${s.port}`);
    await look(page, "w-new-port");
    await page.getByRole("button", { name: "Сохранить и проверить" }).click();
    await expect(row(page, "VPN")).toContainText("работает");
    await card(page).getByRole("button", { name: "Удалить" }).click();
    const dlg = page.getByRole("dialog", { name: "Удалить адрес?" });
    await dlg.getByRole("button", { name: "Оставить" }).click();
    await expect(row(page, "VPN")).toHaveCount(1);
    await card(page).getByRole("button", { name: "Удалить" }).click();
    await dlg.getByRole("button", { name: "Удалить" }).click();
    await expect(row(page, "VPN")).toHaveCount(0);
    await expect(card(page)).toContainText("Сайт магазина");
  } finally { await s.close(); }
});

test("компьютер: поломка — задача, число в меню, история; заработало — задача закрылась сама", async ({ page, request }) => {
  await start(page, request);
  const f = await fill(request);
  try {
    await page.goto("/watch");
    const nav = page.getByRole("link", { name: /^Слежение/ });
    await expect(nav.locator(".num.red")).toHaveText("1");
    await expect(page.locator(".wr").first()).toContainText("Сайт магазина");
    await expect(row(page, "Сайт магазина")).toContainText("не отвечает 12 мин");
    await expect(row(page, "Лендинг")).toContainText("сертификат, 6 дней");
    await expect(row(page, "Место на диске")).toContainText("77 %");
    await expect(row(page, "Место на диске")).toContainText("свободно 9,8 из 45 ГБ");
    await expect(row(page, "Программы на сервере")).toContainText("Панель контента, Hive, Бот Telegram");
    await expect(card(page)).toContainText("Последняя проверка: ошибка 502");
    await look(page, "w-list");
    for (const [w, h] of [[1366, 768], [1920, 1080], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      const over = await page.evaluate(() => [...document.querySelectorAll(".app,.main,.wlist,.wside")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.className));
      expect(over, `${w}×${h}`).toEqual([]);
      const cut = await page.evaluate(() => [...document.querySelectorAll(".wr .chip,.wr .at,.wr .n b")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      expect(cut, `${w}×${h}`).toEqual([]);
    }
    await card(page).getByRole("link", { name: "Открыть" }).click();
    await expect(page.getByRole("heading", { name: "Не отвечает: Сайт магазина" })).toBeVisible();
    await page.goBack();
    // сайт поднялся: проверка из карточки закрывает задачу
    await card(page).getByRole("button", { name: "Проверить сейчас" }).click();
    await expect(toast(page, "«Сайт магазина»: работает")).toBeVisible();
    await expect(nav.locator(".num")).toHaveCount(0);
    await expect(card(page)).toContainText("не отвечал 12 мин: ошибка 502");
    const t = ((await get(request, "/api/tasks?q=" + encodeURIComponent("Не отвечает"))) as { state: string }[])[0];
    expect(t.state).toBe("done");
    // открытая страница сама узнаёт о новой поломке
    await put(request, f.vpn, { ok: false, error: "соединение не устанавливается", times: 3 });
    await expect(row(page, "VPN")).toContainText("не отвечает", { timeout: 8000 });
  } finally { await f.s.close(); }
});

test("компьютер: диск, программы, пауза и «Не следить»", async ({ page, request }) => {
  await start(page, request);
  const f = await fill(request);
  try {
    await page.goto(`/watch/${f.units}`);
    await card(page).getByRole("button", { name: "Изменить" }).click();
    await expect(page.getByRole("checkbox", { name: /Веб-сервер nginx/ })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Hive/ })).toBeChecked();
    await page.getByRole("checkbox", { name: /Веб-сервер nginx/ }).check();
    await look(page, "w-units-edit");
    await page.getByRole("button", { name: "Сохранить и проверить" }).click();
    await expect(card(page).getByRole("button", { name: "Изменить" })).toBeVisible(); // форма закрылась: проверка после сохранения уже прошла
    await expect(card(page)).toContainText("Веб-сервер nginx");
    await put(request, f.units, { ok: false, error: "не запущено: Hive", times: 3, value: { on: 3, total: 4, down: ["hive.service"] } });
    await expect(row(page, "Программы на сервере")).toContainText("не запущено: Hive", { timeout: 8000 });
    await expect(card(page).locator(".wunit", { hasText: "Hive" })).toContainText("не запущена");
    await look(page, "w-units-bad");
    await row(page, "Место на диске").click();
    await card(page).getByRole("button", { name: "Изменить" }).click();
    await page.getByLabel("Предупредить, когда занято, %").fill("20");
    await page.getByRole("button", { name: "Сохранить и проверить" }).click();
    await expect(page.getByRole("alert")).toContainText("от 50 до 99");
    await page.getByRole("button", { name: "Отмена" }).click();
    await row(page, "VPN").click();
    await page.getByRole("button", { name: "Пауза на час" }).click();
    await expect(row(page, "VPN")).toContainText(/пауза до \d\d:\d\d/);
    await page.getByRole("button", { name: "Снять паузу" }).click();
    await expect(row(page, "VPN")).toContainText("работает");
    await card(page).getByRole("button", { name: "Не следить" }).click();
    await expect(row(page, "VPN")).toContainText("не следим");
    await card(page).getByRole("button", { name: "Следить снова" }).click();
    await expect(row(page, "VPN")).toContainText("работает");
  } finally { await f.s.close(); }
});

test("компьютер: на 1366 и 1920 без прокрутки, с данными и с открытой формой", async ({ page, request }) => {
  await start(page, request);
  const f = await fill(request);
  try {
    for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(size);
      for (const [name, id] of [["адрес", f.shop], ["диск", f.disk], ["программы", f.units]] as const) {
        await page.goto(`/watch/${id}`);
        await expect(card(page).getByRole("button", { name: "Изменить" })).toBeVisible();
        expect(await measure(page), `${name} ${size.width}`).toEqual([]);
        await card(page).getByRole("button", { name: "Изменить" }).click();
        await expect(page.getByRole("button", { name: "Сохранить и проверить" })).toBeVisible();
        await look(page, `w-${size.width}-${id}`);
        expect(await measure(page), `${name}: правка ${size.width}`).toEqual([]);
      }
    }
  } finally { await f.s.close(); }
});

test.describe("телефон", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  for (const theme of ["light", "dark"]) {
    test(`список, карточка, шторки, действия (${theme})`, async ({ page, request }) => {
      await start(page, request);
      await page.addInitScript((t) => localStorage.setItem("th-theme", t), theme);
      const f = await fill(request);
      const check = async (name: string) => {
        await page.evaluate(() => (document.activeElement as HTMLElement)?.blur?.());
        for (const width of [360, 390, 430]) { await page.setViewportSize({ width, height: 844 }); expect(await fit(page, `${name} ${width}`)).toEqual([]); }
        await page.setViewportSize({ width: 390, height: 844 });
        await look(page, `wp-${name}-${theme}`);
      };
      try {
        await page.goto("/more");
        await expect(li(page, "Слежение")).toContainText("1 не в порядке");
        await li(page, "Слежение").tap();
        await expect(li(page, "Сайт магазина")).toContainText("не отвечает 12 мин");
        await expect(li(page, "Лендинг")).toContainText("сертификат кончится через 6 дней");
        await expect(li(page, "Программы на сервере")).toContainText("3 из 3");
        await check("list");
        await li(page, "Сайт магазина").tap();
        await expect(page.locator(".p-hist", { hasText: "не отвечает: ошибка 502" })).toBeVisible();
        await check("card");
        await tap(page, "Проверить сейчас");
        await expect(toast(page, "«Сайт магазина»: работает")).toBeVisible();
        await more(page, "Адрес и сообщения");
        await sheet(page).getByRole("button", { name: "Слово на странице и сертификат" }).tap();
        await check("edit");
        await sheet(page).getByLabel("На странице должно быть слово").fill("каталог");
        await sheet(page).getByRole("button", { name: "Сохранить и проверить" }).tap();
        await expect(page.locator(".p-sheet")).toHaveCount(0);
        await tap(page, "Пауза на час");
        await expect(page.locator(".chip")).toContainText("пауза до");
        await tap(page, "Назад");
        await tap(page, "Адрес");
        await check("new");
        await sheet(page).getByLabel("Название").fill("Второй порт");
        await sheet(page).getByRole("button", { name: "Порт сервера" }).tap();
        await sheet(page).getByLabel("Адрес и порт").fill("нет порта");
        await sheet(page).getByRole("button", { name: "Сохранить и проверить" }).tap();
        await expect(sheet(page).getByRole("alert")).toContainText("одна строка без пробелов");
        await sheet(page).getByLabel("Адрес и порт").fill("127.0.0.1:1");
        await sheet(page).getByRole("button", { name: "Сохранить и проверить" }).tap();
        await expect(toast(page, "«Второй порт»: соединение не устанавливается")).toBeVisible({ timeout: 15000 });
        await li(page, "Второй порт").tap();
        await more(page, "Удалить");
        await sheet(page).getByRole("button", { name: "Удалить" }).tap();
        await expect(li(page, "Второй порт")).toHaveCount(0);
        await li(page, "Программы на сервере").tap();
        await check("units");
        await more(page, "Программы и сообщения");
        await sheet(page).getByRole("checkbox", { name: /nginx/ }).tap();
        await check("units-edit");
        await sheet(page).getByRole("button", { name: "Сохранить и проверить" }).tap();
        await expect(li(page, "nginx")).toContainText("работает");
        await page.goto(`/watch/${f.disk}`);
        await expect(page.locator(".p-dl")).toContainText("9,8 из 45 ГБ");
        await check("disk");
      } finally { await f.s.close(); }
    });
  }
  test("пустой раздел и удалённый адрес", async ({ page, request }) => {
    await start(page, request);
    await page.goto("/watch");
    await expect(page.getByText("Адресов пока нет")).toBeVisible();
    expect(await fit(page, "пусто")).toEqual([]);
    await look(page, "wp-empty");
    await page.goto("/watch/9999");
    await expect(page.getByText("Адреса нет")).toBeVisible();
    expect(await fit(page, "нет адреса")).toEqual([]);
  });
});
