// Экраны телефона на ширине 360, 390 и 430, с демо-данными и пустые, в обеих темах (замер — fit.ts): нет прокрутки вбок,
// касание от 44px, текст от 12px, ничего не обрезано, контраст. Разделы без своего телефонного вида — только прокрутка
// вбок и мелкий текст. Положительный контроль: нарочно испорченный экран замер обязан поймать.
// Отдельный гейт: node build/run.mjs phone-fit (части идут одновременно).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { fit } from "./fit";

type Screen = [string, () => Promise<unknown>];
const SHOTS = "test-results/shots-phone";
test.setTimeout(150_000);
test.use({ actionTimeout: 10_000 });

async function run(page: Page, list: Screen[], own: boolean, state: string) {
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push("ошибка скрипта: " + e.message));
  for (const [name, open] of list) {
    await open();
    await page.waitForTimeout(150);
    bad.push(...(await fit(page, name, { own })));
    await page.screenshot({ path: `${SHOTS}/${state}-${name.replace(/[^а-яёa-z0-9]+/gi, "-")}.png` });
  }
  expect(bad, bad.join("\n")).toEqual([]);
}

const at = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
function kit(page: Page) {
  const go = async (path: string) => {
    await page.goto(path);
    // открытая запись реестра занимает весь экран, список под ней спрятан
    await page.locator(/[?&](rec|new)=/.test(path) ? ".p-app .rcard" : ".p-app main").first().waitFor();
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
  ], true, "demo");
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
  ], true, "demo");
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
  ], true, "demo");
});

test("свои экраны: пусто", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  await request.post("/api/dev/hermes/reset");
  const t = await (await request.post("/api/tasks", { data: { title: "Голая задача без ничего с длинным названием, которое переносится на две строки", day: null } })).json();
  await request.post(`/api/tasks/${t.id}/archive`);
  const { steps } = kit(page);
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
  ], true, "empty");
});

for (const state of ["demo", "empty"] as const) {
  test(`остальные разделы не прокручиваются вбок: ${state}`, async ({ page, request }) => {
    await request.post("/api/dev/reset", { data: { demo: state === "demo" } });
    const { go } = kit(page);
    const paths = ["/goals", "/goals/new", "/chains", "/templates", "/types", "/journal", "/kb", "/kb?tab=quick", "/kb?tab=comments", "/kb/new", "/registries/new", "/settings", "/settings/telegram"];
    if (state === "empty") for (const key of ["accounts", "payments"]) await request.post("/api/registries/template", { data: { key } });
    const get = async (p: string) => (await request.get(p)).json();
    for (const g of (await get("/api/goals")).goals) paths.push(`/goals/${g.id}`, `/goals/${g.id}/edit`);
    const kb = await get("/api/kb");
    const art = [...kb.guide, ...kb.quick].find((x: { title: string }) => x.title.includes("SIM"));
    if (art) paths.push(`/kb/${art.id}`, `/kb/${art.id}/edit`, `/kb/${art.id}/compare`);
    for (const r of (await get("/api/registries")).items) {
      paths.push(`/r/${r.id}`, `/r/${r.id}/fields`, `/r/${r.id}?new=1`);
      const rec = (await get(`/api/registries/${r.id}/records`)).rows[0];
      if (rec) paths.push(`/r/${r.id}/board`, `/r/${r.id}?rec=${rec.id}`);
    }
    const one = async (kind: string) => (await get(`/api/${kind}`));
    const chains = await one("chains"), chain = (chains.items || chains)[0];
    if (chain) paths.push(`/chains/${chain.id}`);
    await run(page, paths.map((p): Screen => [p, () => go(p)]), false, state);
  });
}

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
