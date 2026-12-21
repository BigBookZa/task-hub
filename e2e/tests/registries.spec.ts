// Сценарий этапа 3 «Свои реестры»: пустой экран с заготовками → «Аккаунты» → импорт CSV с выбором колонок →
// правка в ячейке → карточка с историей → сохранённый фильтр вкладкой → доска: перетаскивание меняет статус →
// поля: новый список-статус, смена типа с откатом → откат импорта → свой реестр с нуля →
// «Оплаты»: «Оплачено» сдвигает дату и пишет историю → 10 000 записей открываются и листаются.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

type Field = { id: number; name: string; kind: string };
type Reg = { id: number; name: string; count: number; fields: Field[] };

async function reg(api: APIRequestContext, id: number): Promise<Reg> {
  return (await api.get(`/api/registries/${id}`)).json();
}
async function rows(api: APIRequestContext, id: number) {
  return (await (await api.get(`/api/registries/${id}/records`)).json()).rows as { id: number; title: string; data: Record<string, unknown> }[];
}
const fid = (r: Reg, name: string) => r.fields.find((f) => f.name === name)!.id;
const toastUndo = (page: Page, text: string | RegExp) =>
  page.locator(".toast").filter({ hasText: text }).getByRole("button", { name: "Отменить" });

test("реестры: заготовка → импорт → ячейка → карточка → вкладка → доска → поля → откат → свой реестр", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });

  // 1. Пустой экран: заготовки, свой реестр, «Описать Гермесу»
  await page.goto("/registries/new");
  await expect(page.locator("h1")).toHaveText("Реестры");
  await expect(page.getByRole("button", { name: "Завести «Прокси»" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Описать Гермесу" })).toBeVisible();
  await page.getByRole("button", { name: "Завести «Аккаунты»" }).click();
  await expect(page).toHaveURL(/\/r\/\d+$/);
  const accId = Number(page.url().match(/\/r\/(\d+)/)![1]);
  await expect(page.getByText("В реестре «Аккаунты» пока нет записей")).toBeVisible();

  // 2. Импорт CSV: заголовки частично свои — колонки «e-mail» и «state» сопоставляются вручную
  await page.locator(".fill").getByRole("button", { name: "Импорт CSV" }).click();
  const csv = ["Логин;e-mail;state", "acc-1001;a1@x.example;подготовка", "acc-1002;a2@x.example;подготовка",
    "acc-1003;a3@x.example;готов", "acc-1004;a4@x.example;готов", "acc-1005;a5@x.example;прогрев"].join("\n");
  await page.locator(".drop-file input[type=file]").setInputFiles({ name: "accs.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "utf-8") });
  const hdr = page.locator(".imp-h .tog");
  await expect(hdr).toHaveAttribute("aria-checked", /true|false/);
  if ((await hdr.getAttribute("aria-checked")) !== "true") await hdr.click();
  await expect(page.locator(".imp-tbl tbody tr")).toHaveCount(5);
  await page.getByLabel("Колонка «e-mail»").selectOption({ label: "→ Почта" });
  await page.getByLabel("Колонка «state»").selectOption({ label: "→ Статус" });
  await expect(page.getByText("Совпадение по «Логин» обновит запись")).toBeVisible();
  await page.getByRole("button", { name: "Загрузить 5 строк" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Импорт: 5 новых" })).toBeVisible();
  await expect(page.locator(".rtbl tbody tr[data-id]")).toHaveCount(5);
  const r1 = await reg(request, accId);
  const imported = await rows(request, accId);
  expect(imported.find((x) => x.title === "acc-1005")!.data[String(fid(r1, "Статус"))]).toBe("прогрев");
  expect(imported.find((x) => x.title === "acc-1001")!.data[String(fid(r1, "Почта"))]).toBe("a1@x.example");

  // 3. Правка в ячейке: двойной щелчок по почте, Enter
  const row1 = page.locator(".rtbl tbody tr[data-id]").filter({ hasText: "acc-1001" });
  const mailCol = (await page.locator(".rtbl thead th").allTextContents()).findIndex((t) => t.startsWith("Почта"));
  await row1.locator("td").nth(mailCol).dblclick();
  const cellInp = row1.locator("td.ed input");
  await cellInp.fill("new1@x.example");
  await cellInp.press("Enter");
  await expect(row1).toContainText("new1@x.example");

  // 4. Карточка: щелчок по строке — значения и история (импорт + правка)
  await row1.click();
  const card = page.getByRole("complementary", { name: "Карточка записи" });
  await expect(card.locator(".tt b")).toHaveText("acc-1001");
  await expect(card.locator(".kv")).toContainText("new1@x.example");
  await expect(card.locator(".tl2 li")).toHaveCount(2);
  await expect(card.locator(".tl2")).toContainText("Импорт");

  // 5. Сохранённый фильтр: «Статус = готов» вкладкой «Готовы»
  await page.getByRole("button", { name: "+ Фильтр" }).click();
  const pop = page.getByRole("dialog", { name: "Фильтр" });
  await pop.getByLabel("Поле").selectOption({ label: "Статус" });
  await pop.getByLabel("Значение").selectOption("готов");
  await pop.getByLabel("Название вкладки").fill("Готовы");
  await pop.getByRole("button", { name: "Сохранить вкладкой" }).click();
  await expect(page.getByRole("tab", { name: /^Готовы\s*2$/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".rtbl tbody tr[data-id]")).toHaveCount(2);
  await page.getByRole("tab", { name: /^Все/ }).click();
  await expect(page.locator(".rtbl tbody tr[data-id]")).toHaveCount(5);

  // 6. Доска: карточка acc-1001 из «подготовка» в «готов» — меняется статус
  await page.getByRole("tab", { name: "Доска" }).click();
  await expect(page).toHaveURL(/\/board$/);
  const kc = page.locator(".kc").filter({ hasText: "acc-1001" });
  await kc.dragTo(page.locator('.bcol[data-col="готов"]'));
  await expect(page.locator('.bcol[data-col="готов"] .kc')).toHaveCount(3);
  const moved = (await rows(request, accId)).find((x) => x.title === "acc-1001")!;
  expect(moved.data[String(fid(r1, "Статус"))]).toBe("готов");

  // 7. Поля: новый список-статус «Этап»; смена типа «Почта» → URL предупреждает и откатывается
  await page.getByRole("link", { name: "Поля" }).click();
  await expect(page).toHaveURL(/\/fields$/);
  const np = page.getByRole("region", { name: "Новое поле" });
  await np.getByLabel("Название").fill("Этап");
  await np.getByRole("radio", { name: /Список-статус/ }).click();
  await np.getByLabel("Новое значение списка").fill("проверка");
  await np.getByRole("button", { name: "Добавить", exact: true }).click();
  await np.getByRole("button", { name: "Добавить поле" }).click();
  await expect(page.locator(".fl tbody tr").filter({ hasText: "Этап" })).toContainText("проверка");
  await page.locator(".fl tbody tr").filter({ hasText: "Почта" }).click();
  const fp = page.getByRole("region", { name: "Поле" });
  await fp.getByRole("radio", { name: /Ссылка \(URL\)/ }).click();
  await expect(fp.locator(".warn")).toContainText("5 значений не превратятся");
  await fp.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.locator(".fl tbody tr").filter({ hasText: "Почта" })).toContainText("Ссылка (URL)");
  await toastUndo(page, "Тип изменён").click();
  await expect(page.locator(".fl tbody tr").filter({ hasText: "Почта" })).toContainText("Текст");
  const back = (await rows(request, accId)).find((x) => x.title === "acc-1001")!;
  expect(back.data[String(fid(r1, "Почта"))]).toBe("new1@x.example");

  // 8. Откат импорта: вставка списка из двух логинов, «Отменить» убирает обе записи
  await page.getByRole("link", { name: "К таблице" }).click();
  await page.locator(".top").getByRole("button", { name: "Импорт" }).click();
  await page.getByRole("tab", { name: "Вставить список" }).click();
  await page.getByLabel("Список для импорта").fill("acc-2001\nacc-2002");
  await page.getByRole("button", { name: "Загрузить 2 строки" }).click();
  await expect(page.locator(".rtbl tbody tr[data-id]")).toHaveCount(7);
  await toastUndo(page, "Импорт: 2 новых").click();
  await expect(page.locator(".rtbl tbody tr[data-id]")).toHaveCount(5);
  expect((await reg(request, accId)).count).toBe(5);

  // 9. Свой реестр с нуля: «SIM-карты», поле «Баланс» (деньги), запись через карточку
  await page.goto("/registries/new");
  await page.getByLabel("Название реестра").fill("SIM-карты");
  await page.getByLabel("Первое поле — название записи").fill("Номер");
  await page.getByRole("button", { name: "Создать реестр" }).click();
  await expect(page).toHaveURL(/\/r\/\d+\/fields$/);
  const simId = Number(page.url().match(/\/r\/(\d+)/)![1]);
  await np.getByLabel("Название").fill("Баланс");
  await np.getByRole("radio", { name: /Деньги/ }).click();
  await np.getByRole("button", { name: "Добавить поле" }).click();
  await expect(page.locator(".fl tbody tr")).toHaveCount(2);
  await page.getByRole("link", { name: "К таблице" }).click();
  await page.locator(".top").getByRole("button", { name: "+ Запись" }).click();
  await card.getByLabel("Номер").fill("+7 900 000-00-01");
  await card.getByLabel("Баланс").fill("250");
  await card.getByRole("button", { name: "Добавить" }).click();
  await expect(page.locator(".rtbl tbody tr[data-id]")).toHaveCount(1);
  await expect(page.locator(".rtbl tbody tr[data-id]")).toContainText("250");
  const sim = await reg(request, simId);
  expect(sim.count).toBe(1);
  await expect(page.locator(".nav")).toContainText("SIM-карты");
});

test("оплаты: «Оплачено» сдвигает дату на период и пишет историю оплат", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  const today = (await (await request.get("/api/counts")).json()).today as string;
  const p: Reg = await (await request.post("/api/registries/template", { data: { key: "payments" } })).json();
  const rem = p.fields.find((f) => f.kind === "reminder")!;
  const sum = p.fields.find((f) => f.kind === "money")!;
  await request.post(`/api/registries/${p.id}/records`, { data: { values: {
    [p.fields[0].id]: "VPS тест", [sum.id]: "1290", [rem.id]: { date: today, repeat: "month", remind: 3, task: true } } } });

  await page.goto(`/r/${p.id}`);
  const row = page.locator(".svc[data-id]").filter({ hasText: "VPS тест" });
  await expect(row).toContainText("1 290");
  await row.getByRole("button", { name: "Оплачено" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Оплачено: «VPS тест»" })).toBeVisible();

  const [y, m, d] = today.split("-").map(Number);
  const nx = new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
  const next = nx.toISOString().slice(0, 10);
  const rec = (await rows(request, p.id))[0];
  expect((rec.data[String(rem.id)] as { date: string }).date).toBe(next);

  await row.click();
  const card = page.getByRole("complementary", { name: "Карточка записи" });
  await expect(card.locator(".phist tr")).toHaveCount(1);
  await expect(card.locator(".phist")).toContainText("отмечено вручную");
  await expect(card.locator(".phist")).toContainText("1 290");
  await expect(card.locator(".tt span")).toContainText(`${next.slice(8, 10)}.${next.slice(5, 7)}`);
});

test("10 000 записей: реестр открывается и листается до конца", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  const r: Reg = await (await request.post("/api/registries", { data: { name: "Большой", fields: [
    { name: "Имя", kind: "text", unique: true }, { name: "Почта", kind: "text" }, { name: "Число", kind: "number" }] } })).json();
  const lines = Array.from({ length: 10000 }, (_, i) => `n-${String(i + 1).padStart(5, "0")};m${i + 1}@x.example;${i + 1}`);
  const res = await request.post(`/api/registries/${r.id}/import`, { data: {
    text: lines.join("\n"), header: false, mapping: { "0": r.fields[0].id, "1": r.fields[1].id, "2": r.fields[2].id } }, timeout: 120_000 });
  expect((await res.json()).created).toBe(10000);

  const t0 = Date.now();
  await page.goto(`/r/${r.id}`);
  await expect(page.locator(".rtbl tbody tr[data-id]").first()).toContainText("n-00001");
  const openMs = Date.now() - t0;
  expect(openMs, `открытие ${openMs} мс`).toBeLessThan(5000);
  // в DOM только видимые строки, а не 10 000
  expect(await page.locator(".rtbl tbody tr[data-id]").count()).toBeLessThan(120);
  await page.locator(".tblw").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(page.locator(".rtbl tbody tr[data-id]").filter({ hasText: "n-10000" })).toBeVisible();
  await page.locator(".tblw").evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  await expect(page.locator(".rtbl tbody tr[data-id]").filter({ hasText: /n-0(4|5)\d{3}/ }).first()).toBeVisible();
});
