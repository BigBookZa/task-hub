// Переходы по меню не очищают экран. Каждая страница рисует оболочку заново, и раньше при медленных ответах (сервер
// через интернет) на каждом щелчке пустело всё: список реестров слева, страница, подпись чата Гермеса. Здесь ответы
// API задержаны на 1,5 с: до ответа должны быть видны прошлые данные. Положительный контроль — страница, где ещё не
// были: её данных до ответа нет, значит задержка действует и проверка способна поймать пустой экран.
import { expect, test } from "@playwright/test";

const DELAY = 1500;
const NOW = 400; // «сразу»: заметно меньше задержки ответа

test("переходы по меню показывают прошлые данные, пока идёт ответ", async ({ page, request: r }) => {
  await r.post("/api/dev/reset", { data: { demo: false } });
  await r.post("/api/dev/today", { data: { day: "2026-12-24" } });
  const t = await r.post("/api/tasks", { data: { title: "Сегодняшняя задача", day: "2026-12-24", part: "morning" } });
  expect(t.status()).toBe(200);
  await r.post("/api/tasks", { data: { title: "Задача на субботу", day: "2026-12-26", part: "morning" } });
  expect((await r.post("/api/registries", { data: { name: "Оплаты", fields: [{ name: "Сервис", kind: "text" }] } })).status()).toBe(200);

  await page.route("**/api/**", async (route) => {
    if (route.request().method() === "GET") await new Promise((ok) => setTimeout(ok, DELAY));
    await route.continue();
  });

  const reg = page.locator("nav, .nav, aside").getByRole("link", { name: "Оплаты" }).first();
  const label = page.getByTestId("chat-scope");
  await page.goto("/");
  await expect(page.getByText("Сегодняшняя задача").first()).toBeVisible({ timeout: 15_000 });
  await expect(reg).toBeVisible({ timeout: 15_000 });
  await expect(label).not.toHaveText(/^…/, { timeout: 15_000 });

  // новая страница: её данных ещё нет (контроль задержки), а меню и подпись чата — прежние
  await page.getByRole("link", { name: "Запланированные" }).first().click();
  await expect(page).toHaveURL(/\/planned/);
  await expect(reg).toBeVisible({ timeout: NOW });
  await expect(label).not.toHaveText(/^…/, { timeout: NOW });
  await page.waitForTimeout(NOW);
  await expect(page.getByText("Задача на субботу")).toHaveCount(0); // контроль: без ответа данных страницы нет
  await expect(page.getByText("Задача на субботу").first()).toBeVisible({ timeout: 15_000 });

  // уже открытая страница: прошлые данные сразу
  await page.getByRole("link", { name: "Мой день" }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Сегодняшняя задача").first()).toBeVisible({ timeout: NOW });
  await expect(reg).toBeVisible({ timeout: NOW });
  await expect(label).not.toHaveText(/^…/, { timeout: NOW });

  // и обратно — «Запланированные» тоже сразу с прошлыми данными
  await page.getByRole("link", { name: "Запланированные" }).first().click();
  await expect(page.getByText("Задача на субботу").first()).toBeVisible({ timeout: NOW });
  await expect(reg).toBeVisible({ timeout: NOW });
});
