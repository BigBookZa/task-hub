// Экраны телефона на ширине 360, 390 и 430, с демо-данными и пустые, в обеих темах (замер — fit.ts): нет прокрутки вбок,
// касание от 44px, текст от 12px, ничего не обрезано, контраст. Положительный контроль: нарочно испорченный экран замер
// обязан поймать.
// Отдельный гейт: node build/run.mjs phone-fit (части идут одновременно).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { fit } from "./fit";
import { get, wallet } from "./touch";

type Screen = [string, () => Promise<unknown>];
const SHOTS = "test-results/shots-phone";
test.setTimeout(150_000);
test.use({ actionTimeout: 10_000 });

async function run(page: Page, list: Screen[], state: string) {
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push("ошибка скрипта: " + e.message));
  for (const [name, open] of list) {
    await open();
    await page.waitForTimeout(150);
    bad.push(...(await fit(page, name)));
    await page.screenshot({ path: `${SHOTS}/${state}-${name.replace(/[^а-яёa-z0-9]+/gi, "-")}.png` });
  }
  expect(bad, bad.join("\n")).toEqual([]);
}

const at = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
function kit(page: Page) {
  const go = async (path: string) => {
    await page.goto(path);
    await page.locator(".p-app main").waitFor();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  };
  const tap = (name: string | RegExp) => page.getByRole("button", { name }).first().tap();
  const steps = (path: string, ...names: (string | RegExp)[]) => async () => { await go(path); for (const n of names) await tap(n); };
  return { go, tap, steps };
}
const paste = (page: Page) => page.getByLabel("Название").evaluate((el) => {
  const t = new DataTransfer();
  t.setData("text/plain", "купить прокси 30 мин\nпозвонить провайдеру завтра в 15:30\nпроверить почты\nоплатить VPS 28.12");
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: t, bubbles: true, cancelable: true }));
});
async function ids(r: APIRequestContext) {
  const today = (await (await r.get("/api/counts")).json()).today as string;
  const all = (await (await r.get("/api/tasks?q=")).json()) as { id: number; title: string }[];
  return { today, task: all.find((t) => t.title === "Подготовить 20 аккаунтов")!.id };
}

test("свои экраны: день, новая задача, меню — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const { today } = await ids(request);
  const { go, tap, steps } = kit(page);
  await run(page, [
    ["день", steps("/")],
    ["день: готовые", steps("/", /^Готово ·/)],
    ["день: месяц", async () => { await go("/"); await page.getByTestId("day-pick").tap(); }],
    ["день: действия", steps("/", /Перенести и другие действия/)],
    ["завтра", steps("/?d=" + at(today, 1))],
    ["вчера", steps("/?d=" + at(today, -1))],
    ["новая задача", async () => { await go("/"); await tap("Новая задача"); await page.getByLabel("Название").fill("завтра в 15:30 позвонить провайдеру и договориться о замене 20 мин"); }],
    ["новая задача: часть дня", steps("/", "Новая задача", "Часть дня")],
    ["новая задача: тип", steps("/", "Новая задача", "Тип задачи")],
    ["новые задачи списком", async () => { await go("/"); await tap("Новая задача"); await paste(page); }],
    ["ещё", steps("/more")],
  ], "demo");
});

test("свои экраны: календарь, переносы, беклог — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const { today } = await ids(request);
  const { go, tap, steps } = kit(page);
  await run(page, [
    ["календарь", steps("/planned")],
    ["календарь: следующая неделя", steps("/planned?d=" + at(today, 7))],
    ["календарь: перенести", steps("/planned?d=" + at(today, 1), /Перенести и другие действия/)],
    ["календарь: свёрнут", async () => { await go("/planned"); await tap("Свернуть месяц до недели"); await page.evaluate(() => localStorage.removeItem("th-ph-mini")); }],
    ["переносы", steps("/carry")],
    ["переносы: действия", steps("/carry", /^Ещё действия:/)],
    ["переносы: дата", steps("/carry", /^Ещё действия:/, "Другая дата")],
    ["беклог", steps("/backlog")],
    ["беклог: запланировать", steps("/backlog", /^Запланировать:/)],
    ["идеи", async () => { await go("/backlog?tab=ideas"); await page.getByLabel("Новая идея").fill("Сделать лендинг для конвейера"); }],
    ["архив", steps("/backlog?tab=archive")],
  ], "demo");
});

test("свои экраны: карточка задачи и Гермес — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await request.post("/api/dev/hermes/reset");
  const { task } = await ids(request);
  const { go, steps } = kit(page);
  const t = `/task/${task}`;
  const ev = (...events: object[]) => request.post("/api/hermes/events", { data: { events }, headers: { authorization: "Bearer e2e" } });
  await run(page, [
    ["задача", steps(t)],
    ["задача: когда", steps(t, "Перенести")],
    ["задача: дата", steps(t, "Перенести", "Дата")],
    ["задача: ещё", steps(t, "Ещё действия")],
    ["задача: название", steps(t, "Ещё действия", "Изменить название и тип")],
    ["задача: связь", steps(t, "Ещё действия", "Связать с задачей")],
    ["пункт", steps(t, /^Действия с пунктом/)],
    ["пункт: Гермесу", steps(t, /^Действия с пунктом/, "Отдать Гермесу")],
    ["пункт: сделано", steps(t, /^Действия с пунктом/, /что сделано$/)],
    ["пункт: текст", steps(t, /^Действия с пунктом/, "Изменить текст и оценку")],
    ["задача: новый пункт", steps(t, "Добавить пункт")],
    ["задача: история", async () => { await go(t); await page.getByRole("tab", { name: /История/ }).tap(); }],
    ["чат без Гермеса", steps("/hermes")],
    ["дела Гермеса", async () => {
      await go("/");
      await ev({ type: "hello" }, { type: "start", job: "tg1", source: "telegram", title: "собери мне день, перенеси хвосты и напомни про оплату прокси" },
        { type: "start", job: "cr1", source: "schedule", title: "Утренний дайджест", cron_id: "j1" }, { type: "state", job: "cr1", state: "wait", what: "Предложил план на завтра" });
      await page.getByTestId("hermes-strip").tap();
    }],
  ], "demo");
});

test("положительный контроль: замер ловит нарочные ошибки", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await kit(page).go("/");
  expect(await fit(page, "день")).toEqual([]);
  await page.evaluate(() => {
    document.querySelector("main")!.insertAdjacentHTML("afterbegin", '<div style="width:900px;height:4px"></div><button style="height:20px;font-size:10px">мелкая</button><p style="color:#ccc">бледная строка</p><p style="width:60px;overflow:hidden;white-space:nowrap">обрезанная длинная строка</p>');
  });
  const found = (await fit(page, "день")).join("\n");
  for (const re of [/за краем экрана/, /касание меньше 44/, /текст 10px/, /обрезано: .*обрезанная/, /light: бледный текст .*бледная/]) expect(found).toMatch(re);
});

test("свои экраны: оплаты и балансы — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const id = (await get(request, "/api/registries")).items.find((r: { name: string }) => r.name === "Оплаты").id;
  const p = `/r/${id}`, w = await wallet();
  try {
    const add = async (data: object) => (await (await request.post("/api/balances", { data })).json()).record_id as number;
    const ai = await add({ name: "AITUNNEL, модели для Гермеса и конвейера", provider: "custom", url: w.url, path: "wallet.rub", unit: "₽", key: "sk-fit-0000wxyz", threshold: 500, days_threshold: 7, topup: "https://example.com/topup" });
    const kie = await add({ name: "KIE", provider: "manual", unit: "кредиты", balance: 1234860, threshold: 1000 });
    const { rows } = await get(request, `/api/registries/${id}/records`);
    const vps = rows.find((r: { title: string }) => r.title.startsWith("VPS")).id;
    // у VPS и платёж, и баланс; ответ сервиса — ошибка
    const bad = await request.post(`/api/records/${vps}/balance`, { data: { provider: "custom", url: w.url, path: "wallet.none", unit: "₽", key: "sk-fit-0001wxyz", threshold: 100 } });
    expect(bad.status(), await bad.text()).toBe(200);
    const { tap, steps } = kit(page);
    const edit = "Сумма, дата и напоминание";
    await run(page, [
      ["оплаты", steps(p)],
      ["балансы", steps(p + "?tab=bal")],
      ["история оплат", steps(p + "?tab=log")],
      ["новая оплата", steps(p, "Запись")],
      ["новая оплата: период", steps(p, "Запись", /^Период/)],
      ["новая оплата: другой срок", steps(p, "Запись", "другой срок")],
      ["оплата и баланс", steps(`${p}?rec=${vps}`)],
      ["оплата: история изменений", steps(`${p}?rec=${vps}`, "История изменений")],
      ["оплата: ещё", steps(`${p}?rec=${vps}`, "Ещё действия")],
      ["оплата: сумма", steps(`${p}?rec=${vps}`, edit)],
      ["оплата: название", steps(`${p}?rec=${vps}`, "Ещё действия", "Название и описание")],
      ["баланс", steps(`${p}?rec=${ai}`)],
      ["баланс: ключ", steps(`${p}?rec=${ai}`, "Ключ, порог и подключение")],
      ["баланс: подключение", async () => { await steps(`${p}?rec=${ai}`, "Ключ, порог и подключение")(); await tap(/^Подключение/); }],
      ["баланс вручную", steps(`${p}?rec=${kie}`)],
      ["баланс вручную: вписать", steps(`${p}?rec=${kie}`, "Вписать баланс")],
      ["нет записи", steps(p + "?rec=999999")],
    ], "demo");
  } finally { await w.close(); }
});

/** Адреса целей демо-данных по виду. */
async function goalPaths(r: APIRequestContext) {
  await r.post("/api/dev/reset", { data: { demo: true } });
  const goals = (await get(r, "/api/goals")).goals as { id: number; kind: string }[];
  return (kind: string) => `/goals/${goals.find((x) => x.kind === kind)!.id}`;
}

test("свои экраны: цели — с данными", async ({ page, request }) => {
  const g = await goalPaths(request);
  const { steps } = kit(page);
  await run(page, [
    ["цели", steps("/goals")],
    ["цель: накопить", steps(g("accum"), "Откуда значение", /^Правила расчёта/, "Откуда даты", "Строка в утреннем дайджесте")],
    ["цель: темп", steps(g("rate"))],
    ["цель: уровень", steps(g("level"))],
    ["цель: результат", steps(g("result"))],
    ["цель: значение", steps(g("accum"), "Внести значение")],
    ["цель: ещё", steps(g("rate"), "Ещё действия")],
    ["цель: удалить", steps(g("accum"), "Ещё действия", "Удалить цель")],
    ["нет цели", steps("/goals/999999")],
  ], "demo");
});

test("свои экраны: веха и форма цели — с данными", async ({ page, request }) => {
  const g = await goalPaths(request);
  const ms = (await get(request, `/api${g("accum")}`)).milestones[0].id;
  const { steps } = kit(page);
  const kind = (re: RegExp, ...then: (string | RegExp)[]) => async () => { await steps("/goals/new")(); await page.getByRole("radio", { name: re }).tap(); for (const n of then) await kit(page).tap(n); };
  await run(page, [
    ["веха", steps(`${g("accum")}/m/${ms}`)],
    ["веха: привязать", steps(`${g("accum")}/m/${ms}`, "Привязать")],
    ["новая веха по реестру", async () => { await steps(`${g("accum")}/m/new`)(); await page.getByRole("group", { name: "Чем меряем" }).getByRole("button", { name: "По реестру" }).tap(); }],
    ["новая цель", steps("/goals/new", "Направление и начало", "Откуда значение")],
    ["новая цель: темп по реестру", async () => { await kind(/Держать темп/, /^Откуда значение/, /^Как считать/)(); await page.locator(".p-sheet .p-li").nth(1).tap(); await page.getByLabel("Название").fill("Посты"); await page.getByLabel("Сколько").fill("30"); await page.getByTestId("goal-preview").waitFor(); }],
    ["новая цель: доля в реестре", async () => { await kind(/Держать уровень/, /^Откуда значение/, /^Как считать/)(); await page.locator(".p-sheet .p-li").nth(2).tap(); }],
    ["новая цель: вехи", kind(/Результат по вехам/)],
    ["правка цели", steps(g("level") + "/edit", /^Откуда значение/)],
  ], "demo");
});

test("свои экраны: справочник — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const kb = await get(request, "/api/kb");
  const a = `/kb/${kb.guide.find((x: { title: string }) => x.title.includes("SIM")).id}`;
  const { go, steps } = kit(page);
  await run(page, [
    ["справочник", steps("/kb")],
    ["справочник: экспресс", steps("/kb?tab=quick")],
    ["справочник: комментарии", steps("/kb?tab=comments")],
    ["справочник: поиск", steps("/kb?q=" + encodeURIComponent("прокси"))],
    ["справочник: не нашлось", steps("/kb?q=" + encodeURIComponent("такого слова нет"))],
    ["статья", steps(a)],
    ["статья: комментарий", async () => { await go(a); await page.getByLabel("Комментарий к статье").fill("Вечером коды идут дольше, утром быстрее\nпроверено на П-06"); }],
    ["статья: правка Гермеса", steps(a, "Посмотреть")],
    ["статья: ещё", steps(a, "Ещё действия")],
    ["статья: привязать", steps(a, "Ещё действия", "Привязать к задаче или шаблону")],
    ["статья: удалить", steps(a, "Ещё действия", "Удалить статью")],
    ["экспресс-справка", steps(`/kb/${kb.quick[0].id}`)],
    ["нет статьи", steps("/kb/999999")],
    ["версии", steps(a + "/compare")],
    ["версии: было", steps(a + "/compare", /^Было/)],
    ["версии: целиком", steps(a + "/compare", "Показать статью целиком")],
  ], "demo");
});

test("свои экраны: правка статьи — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const kb = await get(request, "/api/kb");
  const e = `/kb/${kb.guide.find((x: { title: string }) => x.title.includes("SIM")).id}/edit`;
  const { go, steps } = kit(page);
  const text = page.getByLabel("Текст статьи");
  await run(page, [
    ["правка статьи", steps(e, "Как оформить текст")],
    ["правка статьи: просмотр", steps(e, "Просмотр")],
    ["правка статьи: вид и раздел", steps(e, "Вид и раздел")],
    ["правка статьи: раздел", steps(e, "Вид и раздел", /^Раздел:/)],
    ["правка статьи: привязать", steps(e, "Вид и раздел", "Привязать")],
    ["правка статьи: ссылка", steps(e, "Ссылка")],
    ["правка статьи: фото", async () => {
      await go(e);
      await page.locator('input[type="file"]').setInputFiles({ name: "снимок экрана с очень длинным названием от 26 декабря.png", mimeType: "image/png",
        buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
      await expect(page.getByTestId("kb-upload")).toContainText("в статье");
    }],
    ["правка статьи: вернулся черновик", async () => { await go(e); await text.fill("1. Открыть чекер\n2. Вставить список"); await page.reload(); await expect(page.locator(".p-note.amb")).toBeVisible(); }],
    ["правка статьи: закрыть", async () => { await page.getByRole("button", { name: "Закрыть" }).tap(); }],
    ["новая статья", async () => { await page.evaluate(() => localStorage.clear()); await go("/kb/new"); }],
    ["новая экспресс-справка", async () => { await go("/kb/new?kind=quick"); await page.getByLabel("Название статьи").fill("Что делать, если код из SMS не пришёл за пять минут"); }],
  ], "demo");
});

test("свои экраны: настройки, журнал, Telegram — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  // чего на пробной службе нет — Гермес на связи, вход по паролю, копии базы — ответом; bad — всё сломалось
  const h = (n: number) => new Date(Date.now() - n * 36e5).toISOString();
  let bad = false;
  const why = "Telegram не принял сообщение: bot was blocked by the user (chat not found)";
  await page.route("**/api/hermes/info", (r) => r.fulfill({ json: { configured: true, can_notify: true, ok: !bad, version: bad ? null : "1.0.9", pinned: "1.0.8", error: bad ? "нет ответа за 5 секунд, http://127.0.0.1:8642" : null, digests: {
    morning: { ok: !bad, at: h(9), error: bad ? why : null }, evening: { ok: true, at: h(20), error: null }, goals: { on: true, ok: !bad, at: h(9), error: bad ? "модель не ответила" : null, next: h(-15) } } } }));
  await page.route("**/api/auth/devices", (r) => r.fulfill({ json: { configured: true, required: true, devices: [["iPhone, Safari", 0], ["Компьютер, Chrome на Windows 10", 5], ["Планшет", 300]].map(([label, n], i) => ({ id: i + 1, label, created_at: h(900), last_seen: h(Number(n)), current: !i })) } }));
  await page.route("**/api/backup", (r) => r.fulfill({ json: { last: { at: h(bad ? 50 : 6), size: 61000 }, kept: 14, late: bad, error: bad ? { at: h(6), text: "мало места на диске, свободно 300 МБ" } : null, pc: { at: h(bad ? 220 : 8), days: bad ? 9 : 0, late: bad } } }));
  const { steps } = kit(page);
  const sec = (s: string, ...names: (string | RegExp)[]) => steps("/settings/" + s, ...names);
  await run(page, [
    ["настройки", steps("/settings")],
    ["настройки: день", sec("day")],
    ["настройки: часть дня", sec("day", /^Утро/)],
    ["настройки: начало позже конца", async () => { await page.getByLabel("Утро, до").fill("07:00"); await expect(page.getByRole("alert")).toBeVisible(); }],
    ["настройки: пояс", sec("day", /^Часовой пояс/)],
    ["настройки: дайджесты", sec("digests")],
    ["настройки: время дайджеста", sec("digests", /^Время утреннего/)],
    ["настройки: напоминания", sec("reminders")],
    ["настройки: оплата", sec("reminders", /^Оплата/)],
    ["настройки: гермес", sec("hermes")],
    ["настройки: настойчивость", sec("hermes", /^Настойчивость/)],
    ["настройки: вход", sec("login")],
    ["настройки: пароль", sec("login", "Сменить")],
    ["настройки: забыть", sec("login", /^Забыть: Компьютер/)],
    ["настройки: выйти на остальных", sec("login", "Выйти на остальных")],
    ["настройки: копии", sec("backup")],
    ["настройки: подключения", sec("conn")],
    ["telegram", steps("/settings/telegram")],
    ["журнал", steps("/journal")],
    ["журнал: фильтр", steps("/journal", "Фильтр")],
    ["журнал: по фильтру", steps("/journal?actor=&from=telegram&days=30&q=" + encodeURIComponent("отметил"))],
    ["журнал: мои", steps("/journal?actor=me")],
    ["журнал: не нашлось", steps("/journal?q=" + encodeURIComponent("такого слова нет"))],
  ], "demo");
  bad = true;
  await run(page, [
    ["настройки: сломалось", steps("/settings")],
    ["настройки: дайджест не пришёл", sec("digests")],
    ["настройки: копия не сделана", sec("backup")],
    ["настройки: гермес молчит", sec("conn")],
  ], "bad");
});

test("свои экраны: пусто", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  await request.post("/api/dev/hermes/reset");
  const t = await (await request.post("/api/tasks", { data: { title: "Голая задача без ничего с длинным названием, которое переносится на две строки", day: null } })).json();
  await request.post(`/api/tasks/${t.id}/archive`);
  const pay = (await (await request.post("/api/registries/template", { data: { key: "payments" } })).json()).id as number;
  const one = await (await request.post("/api/goals", { data: { name: "Закрытая цель с длинным названием, которое переносится", kind: "level", target: 80 } })).json();
  await request.post(`/api/goals/${one.id}/close`, { data: { reached: false } });
  const { go, steps } = kit(page);
  await run(page, [["справочник: пусто", () => go("/kb")]], "empty");
  const art = await (await request.post("/api/kb/articles", { data: { title: "Статья без текста с длинным названием, которое переносится на две строки" } })).json();
  await run(page, [
    ["день", steps("/")],
    ["другой день", steps("/?d=2030-01-05")],
    ["прошлый день", steps("/?d=2020-01-05")],
    ["новая задача", steps("/", "Новая задача")],
    ["календарь", steps("/planned")],
    ["переносы", steps("/carry")],
    ["беклог", steps("/backlog")],
    ["идеи", steps("/backlog?tab=ideas")],
    ["архив", steps("/backlog?tab=archive")],
    ["голая задача", steps(`/task/${t.id}`)],
    ["нет задачи", steps("/task/999999")],
    ["чат", steps("/hermes")],
    ["ещё", steps("/more")],
    ["оплаты", steps(`/r/${pay}`)],
    ["цели", steps("/goals", "Закрытые цели, 1")],
    ["закрытая цель", steps(`/goals/${one.id}`)],
    ["новая цель", steps("/goals/new", /^Откуда значение/)],
    ["справочник", steps("/kb")],
    ["статья без текста", steps(`/kb/${art.id}`)],
    ["статья: одна версия", steps(`/kb/${art.id}/compare`)],
    ["справочник: комментариев нет", steps("/kb?tab=comments")],
    ["справочник: экспресс-справки нет", steps("/kb?tab=quick")],
    ["слежение: адресов нет", steps("/watch")],
    ["слежение: новый адрес", steps("/watch", "Адрес")],
    ["слежение: нет такого", steps("/watch/999999")],
    ["настройки", steps("/settings")],
    ["настройки: вход не включён", steps("/settings/login")],
    ["настройки: гермеса нет", steps("/settings/conn")],
    ["telegram не подключён", steps("/settings/telegram")],
    ["журнал", steps("/journal")],
  ], "empty");
});

test("свои экраны: цепочки — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const all = (await get(request, "/api/chains")) as { id: number; name: string }[];
  const id = (name: string) => all.find((c) => c.name.startsWith(name))!.id;
  await request.post(`/api/chains/${id("П-05")}/archive`, { data: { archived: true } });
  const { tap, steps } = kit(page);
  const c = `/chains/${id("П-06")}`;
  await run(page, [
    ["цепочки", steps("/chains")],
    ["цепочки: архив", steps("/chains?tab=arch")],
    ["цепочки: новая", async () => { await steps("/chains", "Цепочка")(); for (const n of [0, 2, 4]) await page.locator(".p-sheet .p-cb").nth(n).tap(); await page.getByLabel("Название").fill("Переезд Гермеса на новый сервер"); }],
    ["цепочки: задача не нашлась", async () => { await page.getByLabel("Найти задачу").fill("такого слова нет"); await expect(page.getByText("Ничего не найдено.")).toBeVisible(); }],
    ["цепочка", steps(c)],
    ["цепочка: с начала", steps(`/chains/${id("П-07")}`)],
    ["цепочка: своя", steps(`/chains/${id("Переезд")}`)],
    ["цепочка: в архиве", steps(`/chains/${id("П-05")}`)],
    ["цепочка: ещё", steps(c, "Ещё действия")],
    ["цепочка: название", steps(c, "Ещё действия", "Переименовать")],
    ["цепочка: сдвиг", async () => { await steps(c, "Сдвинуть")(); await page.locator(".p-sheet .shp li").first().waitFor(); }],
    ["цепочка: сдвиг на дату", steps(`/chains/${id("П-07")}`, "Сдвинуть", "Дата")],
    ["цепочка: шаблон", async () => { await steps(c, "Ещё действия", "Сделать шаблон")(); await page.locator(".p-sheet .shp li").first().waitFor(); }],
    ["цепочка: задача", async () => { await steps(c, "Ещё действия")(); await tap("Добавить задачу в цепочку"); await page.locator(".p-sheet .p-li").nth(3).waitFor(); }],
    ["нет цепочки", steps("/chains/999999")],
  ], "demo");
});

test("свои экраны: шаблоны и типы — с данными", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  const by = async (path: string, name: string) => ((await get(request, path)) as { id: number; name: string }[]).find((x) => x.name === name)!.id;
  const tpl = `/templates/${await by("/api/templates", "Партия")}`, type = `/types/${await by("/api/types", "Регистрация аккаунтов")}`;
  const { tap, steps } = kit(page);
  const step = (n: number, ...then: (string | RegExp)[]) => async () => { await steps(tpl)(); await page.locator(".p-vl button.t").nth(n).tap(); for (const x of then) await tap(x); };
  await run(page, [
    ["шаблоны", steps("/templates")],
    ["типы", steps("/types")],
    ["новый шаблон", steps("/templates", "Шаблон")],
    ["новый тип", steps("/types", "Шаблон")],
    ["описать Гермесу", steps("/templates", "Описать Гермесу")],
    ["шаблон", steps(tpl)],
    ["шаблон: ещё", steps(tpl, "Ещё действия")],
    ["шаблон: название", steps(tpl, "Ещё действия", "Название и описание")],
    ["шаблон: удалить", steps(tpl, "Ещё действия", "Удалить шаблон")],
    ["шаг", step(2)],
    ["шаг: подробно", step(3, /^Сколько дней/)],
    ["шаг: тип", step(3, /^Тип задачи/)],
    ["шаг: статья", step(3, /^Сколько дней/, /^Статья справочника/)],
    ["новый шаг", steps(tpl, "Добавить")],
    ["запуск", async () => { await steps(tpl, "Запустить на дату")(); await page.getByLabel(/^Сколько/).fill("20"); await expect(page.locator(".p-sheet .p-note")).toBeVisible(); }],
    ["запуск: веха", steps(tpl, "Запустить на дату", /^Веха цели/)],
    ["тип", steps(type)],
    ["тип: название", steps(type, /^Изменить название/)],
    ["тип: оценка непонятна", async () => { await page.getByLabel(/^Оценка/).fill("долго"); await expect(page.getByText("В виде «20 мин»")).toBeVisible(); }],
    ["тип: подсказка", steps(type, "Изменить")],
    ["тип: пункт", async () => { await steps(type)(); await page.locator("main .p-li").first().tap(); }],
    ["тип: удалить", steps(type, /^Изменить название/, "Удалить тип")],
    ["нет шаблона", steps("/templates/999999")],
    ["нет типа", steps("/types/999999")],
  ], "demo");
});

/** Реестры демо-данных: адрес «Аккаунтов» и «Прокси», запись аккаунта. */
async function regPaths(r: APIRequestContext) {
  await r.post("/api/dev/reset", { data: { demo: true } });
  const items = (await get(r, "/api/registries")).items as { id: number; name: string }[];
  const id = (name: string) => items.find((x) => x.name === name)!.id;
  const rows = (await get(r, `/api/registries/${id("Аккаунты")}/records`)).rows as { id: number; title: string }[];
  return { acc: `/r/${id("Аккаунты")}`, prx: `/r/${id("Прокси")}`, rec: `/r/${id("Аккаунты")}?rec=${rows.find((x) => x.title === "acc-0707")!.id}` };
}

test("свои экраны: реестр, выбор, доска, запись — с данными", async ({ page, request }) => {
  const { acc, prx, rec } = await regPaths(request);
  const { go, tap, steps } = kit(page);
  const chip = (s: string) => page.locator(".p-sheet").getByRole("button", { name: s, exact: true }).tap();
  const some = async () => { await go(acc + "?pick=1"); for (const n of [0, 1, 3]) await page.getByRole("checkbox").nth(n).tap(); };
  await run(page, [
    ["реестр", steps(acc)],
    ["реестр: действия", steps(acc, "Действия с реестром")],
    ["реестр: фильтр", async () => { await steps(acc, "Фильтр")(); await chip("прогрев"); await chip("бан"); await expect(page.locator(".p-sheet .p-go")).toHaveText(/^Показать \d/); }],
    ["реестр: фильтр по связи", async () => { await tap(/^Прокси:/); await page.locator(".p-sheet .p-li").nth(5).waitFor(); }],
    ["реестр: отобрано", async () => { await steps(acc, "Фильтр")(); await chip("прогрев"); await chip("бан"); await tap(/^Группировать/); await page.locator(".p-sheet .p-li").nth(1).tap(); await tap(/^Показать \d/); await expect(page.locator(".p-gh").first()).toBeVisible(); }],
    ["реестр: сохранить вкладкой", async () => { await tap(/^Фильтр/); await tap("Сохранить вкладкой"); }],
    ["реестр: не нашлось", async () => { await go(acc); await page.getByLabel("Поиск по записям").fill("такого слова нет"); await expect(page.getByRole("heading", { name: "Ничего не нашлось" })).toBeVisible(); }],
    ["реестр: новая запись", steps(acc, "Запись")],
    ["реестр: новая запись, прокси", async () => { await steps(acc, "Запись", /^Прокси:/)(); await page.locator(".p-sheet .p-li").nth(5).waitFor(); }],
    ["реестр: выбор", some],
    ["реестр: выбор, статус", async () => { await some(); await tap("Статус"); }],
    ["реестр: выбор, партия", async () => { await some(); await tap("Партия"); await page.locator(".p-sheet .p-li").nth(2).waitFor(); }],
    ["реестр: выбор, удалить", async () => { await some(); await tap("Удалить выбранные"); }],
    ["доска", steps(acc + "/board")],
    ["доска: перенести", steps(acc + "/board", /^Перенести/)],
    ["доска: колонки", steps(acc + "/board", /^колонки/)],
    ["прокси", steps(prx)],
    ["запись", steps(rec)],
    ["запись: статус", steps(rec, "Сменить статус")],
    ["запись: изменить", steps(rec, "Изменить")],
    ["запись: удалить", steps(rec, "Удалить запись")],
    ["нет записи реестра", steps(acc + "?rec=999999")],
    ["нет реестра", steps("/r/999999")],
  ], "demo");
});

test("свои экраны: поля, импорт, новый реестр — с данными", async ({ page, request }) => {
  const { acc } = await regPaths(request);
  const { go, tap, steps } = kit(page);
  const field = (name: string, ...then: (string | RegExp)[]) => async () => { await go(acc + "/fields"); await tap(new RegExp(`^${name} `)); for (const x of then) await tap(x); };
  const kind = async (name: string, re: RegExp) => { await page.getByLabel("Название").last().fill(name); await tap(/^Тип поля/); await page.locator(".p-sheet").last().locator(".p-li").filter({ hasText: re }).tap(); };
  const csv = async (text: string) => { await steps(acc + "/import")(); await page.locator('input[type="file"]').setInputFiles({ name: "выгрузка аккаунтов за декабрь, последняя.csv", mimeType: "text/csv", buffer: Buffer.from(text) }); await expect(page.getByRole("button", { name: /^Загрузить \d/ })).toBeVisible(); };
  await run(page, [
    ["поля", steps(acc + "/fields")],
    ["поля: удалить реестр", steps(acc + "/fields", "Удалить реестр")],
    ["поле: список", field("Статус")],
    ["поле: цвет", field("Статус", /^прогрев, цвет/)],
    ["поле: другой тип", async () => { await field("Телефон", /^Тип поля/)(); await page.locator(".p-sheet").last().locator(".p-li").filter({ hasText: "Ссылка (URL)" }).tap(); await expect(page.locator(".p-sheet .p-note.red")).toBeVisible(); }],
    ["поле: удалить", field("Почта", /^Удалить$/)],
    ["новое поле: напоминание", async () => { await go(acc + "/fields"); await page.locator(".p-foot button").tap(); await kind("Продлить до", /напоминанием/); }],
    ["новое поле: похоже на секрет", async () => { await go(acc + "/fields"); await page.locator(".p-foot button").tap(); await page.getByLabel("Название").fill("Пароль от почты"); }],
    ["импорт", steps(acc + "/import")],
    ["импорт: файл", () => csv("login;email;proxy;color\nacc-9001;a@mail.example;mp-ru-120;red\nacc-9002;b@mail.example;mp-ru-121;red\n")],
    ["импорт: куда", async () => { await tap(/^Поле для «color»/); }],
    ["импорт: пропуски", async () => { await csv("login;status\nacc-9001;готов\nacc-9002;непонятно какой статус\n"); await page.locator(".p-foot .btn.pri").tap(); await expect(page.getByRole("heading", { name: "Пропущенные строки" })).toBeVisible(); }],
    ["импорт: список", async () => { await steps(acc + "/import", "Вставить список")(); await page.getByLabel("Список для импорта").fill("acc-9101\nacc-9102"); await expect(page.getByText("2 строки", { exact: true })).toBeVisible(); }],
    ["новый реестр", async () => { await steps("/registries/new")(); await page.getByLabel("Название").fill("SIM-карты"); await tap("Поле"); await kind("Оператор", /^Список/); }],
    ["новый реестр: два поля", async () => { await page.getByLabel("Новое значение").fill("МТС"); await tap("Добавить"); await page.locator(".p-sheet .p-go").tap(); await expect(page.locator("main .p-li")).toHaveCount(2); }],
    ["новый реестр: Гермесу", async () => { await tap("Описать Гермесу"); }],
  ], "demo");
});

test("свои экраны: цепочки, шаблоны, реестры — пусто", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  const { steps } = kit(page);
  await run(page, [
    ["цепочки", steps("/chains")],
    ["цепочки: новая", steps("/chains", "Цепочка")],
    ["шаблоны", steps("/templates")],
    ["типы", steps("/types")],
    ["новый реестр: заготовки", steps("/registries/new")],
  ], "empty");
  const post = async (path: string, data: object) => (await request.post(path, { data })).json();
  const acc = (await post("/api/registries/template", { key: "accounts" })).id, own = (await post("/api/registries", { name: "Реестр с очень длинным названием, которое не помещается в шапку", fields: [{ name: "Название", kind: "text", required: true }] })).id;
  await post(`/api/registries/${own}/records`, { values: { Название: "Запись с длинным названием, которое переносится на вторую строку списка" } });
  const type = (await post("/api/types", { name: "Тип без подсказки" })).id;
  const tpl = (await post("/api/templates", { name: "Шаблон с длинным названием в две строки, потому что так вышло", steps: [{ title: "Первый шаг", day_offset: 0 }] })).id;
  await run(page, [
    ["реестр", steps(`/r/${acc}`)],
    ["реестр: доска", steps(`/r/${acc}/board`)],
    ["реестр без статуса", steps(`/r/${own}`)],
    ["реестр без статуса: выбор", steps(`/r/${own}?pick=1`)],
    ["доске нужно поле", steps(`/r/${own}/board`)],
    ["поля: одно", steps(`/r/${own}/fields`)],
    ["тип без подсказки", steps(`/types/${type}`)],
    ["шаблон: один шаг", steps(`/templates/${tpl}`)],
    ["запуск без числа и вех", steps(`/templates/${tpl}`, "Запустить на дату")],
  ], "empty");
});
