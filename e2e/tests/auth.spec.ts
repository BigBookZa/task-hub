// Вход в браузере (решение пользователя 23.12.2026): одноразовая ссылка настройки → пароль дважды, QR и код →
// «Мой день»; «Настройки → Вход»: это устройство, смена пароля; новое устройство — пароль и код; «Выйти на остальных»
// выкидывает второе устройство и забывает его; «Выйти» — на знакомом устройстве хватает пароля. Второе устройство —
// телефон (1.9.0): форма входа помещается, кнопки под палец, после входа — экран телефона; с 1.9.4 на нём же раздел
// «Вход»: устройства, смена пароля в шторке, «Выйти».
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { fit } from "./fit";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const SHOTS = join(ROOT, "build", "shots-auth"); // снимки для просмотра глазами (в git не идут: build/_* и shots)

function totp(secret: string, step: number): string {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/\s+/g, "").toUpperCase()) bits += alpha.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const step = () => Math.floor(Date.now() / 30000);

/** Код, который ещё не принимали: каждый следующий — на шаг позже (повтор кода Task Hub не примет). */
let used = 0;
async function nextCode(secret: string): Promise<string> {
  while (step() + 1 <= used) await new Promise((r) => setTimeout(r, 1000));
  used = Math.max(used + 1, step());
  return totp(secret, used);
}

function setupLink(base: string): string {
  const r = spawnSync(PY, ["-m", "taskhub.auth", "link", "--base", base], {
    cwd: join(ROOT, "backend"), encoding: "utf8",
    env: { ...process.env, PYTHONIOENCODING: "utf-8", TASKHUB_DB: process.env.TH_AUTH_DB!, TASKHUB_AUTH: "required" },
  });
  const url = r.stdout.split("\n")[0].trim();
  expect(url, r.stdout + r.stderr).toMatch(/\/setup#\S+$/);
  return url;
}

async function login(page: Page, password: string, code?: string) {
  await page.getByLabel("Пароль").fill(password);
  if (code !== undefined) await page.getByLabel("Код из приложения").fill(code);
  await page.getByRole("button", { name: "Войти" }).click();
}

test("вход: настройка по ссылке, второе устройство, смена пароля, выход", async ({ page, browser, baseURL }) => {
  // без входа — форма входа, данных нет
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Вход" })).toBeVisible();
  await expect(page.getByLabel("Код из приложения")).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "login.png") });
  // знак Task Hub виден на карточке в обеих темах (до 1.9.2 в тёмной сливался с ней)
  for (const theme of ["dark", "light"]) {
    const k = await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
      const lum = (sel: string) => { const [r, g, b] = getComputedStyle(document.querySelector(sel)!).backgroundColor.match(/[\d.]+/g)!.map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05; };
      const [a, b] = [lum(".auth-brand i"), lum(".auth-card")];
      return Math.max(a, b) / Math.min(a, b);
    }, theme);
    expect(k, `знак на карточке входа, ${theme}`).toBeGreaterThan(3);
    await page.screenshot({ path: join(SHOTS, `login-${theme}.png`) });
  }

  // одноразовая ссылка: пароль дважды, QR, ключ, код
  await page.goto(setupLink(baseURL!));
  await expect(page.getByRole("heading", { name: "Настройка входа" })).toBeVisible();
  await expect(page).toHaveURL(/\/setup$/); // ключ из адреса убран
  await expect(page.getByAltText("QR-код для приложения кодов")).toBeVisible();
  const secret = (await page.getByTestId("totp-secret").textContent())!.replace(/\s+/g, "");
  await page.screenshot({ path: join(SHOTS, "setup.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await fit(page, "настройка входа")).toEqual([]);
  await page.screenshot({ path: join(SHOTS, "setup-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel("Пароль", { exact: true }).fill("короткий");
  await expect(page.getByText(/Ещё \d+ зн\./)).toBeVisible();
  await page.getByLabel("Пароль", { exact: true }).fill("пароль для проверки 1");
  await page.getByLabel("Ещё раз").fill("пароль для проверки 1");
  used = step();
  await page.getByLabel("Код из приложения").fill(totp(secret, used));
  await page.getByRole("button", { name: "Сохранить и войти" }).click();
  await expect(page.getByRole("heading", { name: "Мой день" })).toBeVisible();

  // «Настройки → Вход»: это устройство; смена пароля (текущий + новый + код)
  await page.goto("/settings#login");
  await expect(page.getByText("Вход по паролю")).toBeVisible();
  await expect(page.getByText("это устройство")).toBeVisible();
  await page.getByRole("heading", { name: "Вход", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, "settings-login.png") });
  await page.getByRole("button", { name: "Сменить пароль" }).click();
  await page.getByLabel("Текущий пароль").fill("пароль для проверки 1");
  await page.getByLabel("Новый, от 10 знаков").fill("новый пароль проверки 2");
  await page.getByLabel("Код из приложения").fill(await nextCode(secret));
  await page.getByRole("button", { name: "Сменить", exact: true }).click();
  await expect(page.locator(".toast").filter({ hasText: "Пароль сменён" })).toBeVisible();

  // второе устройство — телефон: старый пароль не подходит, новый — с кодом
  const other = await browser.newContext({ baseURL, locale: "ru-RU", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p2 = await other.newPage();
  await p2.goto("/");
  await expect(p2.getByText("Новое устройство")).toBeVisible();
  expect(await fit(p2, "вход")).toEqual([]);
  await login(p2, "пароль для проверки 1", "000000");
  await expect(p2.getByRole("alert")).toContainText("Неверный пароль или код");
  for (const theme of ["dark", "light"]) {
    await p2.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await p2.screenshot({ path: join(SHOTS, `login-phone-${theme}.png`) });
  }
  await login(p2, "новый пароль проверки 2", await nextCode(secret));
  await expect(p2.getByRole("heading", { name: "Мой день" })).toBeVisible();
  await expect(p2.getByRole("navigation", { name: "Главное меню" })).toBeVisible();

  // «Вход» на телефоне (1.9.4): оба устройства, «Забыть» переспрашивает, пароль меняется в шторке
  await p2.goto("/settings/login");
  const pw = p2.locator(".p-sheet"), press = (name: string | RegExp) => p2.getByRole("button", { name }).tap();
  await expect(p2.locator("main .p-li").filter({ hasText: "это устройство" })).toHaveCount(1);
  await expect(p2.getByRole("button", { name: /^Забыть: / })).toHaveCount(1);
  expect(await fit(p2, "вход: устройства")).toEqual([]);
  await p2.screenshot({ path: join(SHOTS, "settings-login-phone.png") });
  await press(/^Забыть: /);
  await expect(pw).toContainText("Там снова понадобятся пароль и код");
  await press("Отмена");
  await expect(pw).toHaveCount(0);
  await press("Сменить");
  await pw.getByLabel("Текущий пароль").fill("не тот пароль");
  await pw.getByLabel("Новый, от 10 знаков").fill("пароль с телефона 3");
  await pw.getByLabel("Код из приложения").fill("000000");
  await press("Сменить пароль");
  await expect(p2.locator(".toast").filter({ hasText: "Неверный текущий пароль или код" })).toBeVisible();
  await expect(pw.getByLabel("Новый, от 10 знаков")).toHaveValue("пароль с телефона 3"); // набранное на месте
  await pw.getByLabel("Текущий пароль").fill("новый пароль проверки 2");
  await pw.getByLabel("Код из приложения").fill(await nextCode(secret));
  await press("Сменить пароль");
  await expect(p2.locator(".toast").filter({ hasText: "Пароль сменён" })).toBeVisible();
  await expect(pw).toHaveCount(0);

  // на компьютере — войти заново, устройство знакомо: без кода
  await page.reload();
  await expect(page.getByRole("heading", { name: "Вход" })).toBeVisible();
  await login(page, "пароль с телефона 3");
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();

  // «Выйти» на телефоне переспрашивает; черновик статьи из памяти телефона стирается; снова войти — по паролю
  await p2.evaluate(() => localStorage.setItem("th-draft:kb:new", "{}"));
  await p2.reload();
  await p2.getByRole("button", { name: "Выйти", exact: true }).tap();
  await expect(pw).toContainText("Несохранённые статьи в памяти телефона сотрутся");
  await pw.getByRole("button", { name: "Выйти", exact: true }).tap();
  await expect(p2.getByRole("heading", { name: "Вход" })).toBeVisible();
  expect(await p2.evaluate(() => localStorage.getItem("th-draft:kb:new"))).toBeNull();
  await login(p2, "пароль с телефона 3");
  await expect(p2.getByRole("heading", { name: "Настройки" })).toBeVisible();

  // «Выйти на остальных» с первого — второе выкинуто и забыто: снова нужен код
  await page.reload();
  await expect(page.getByRole("button", { name: "Выйти на остальных" })).toBeVisible();
  await page.getByRole("button", { name: "Выйти на остальных" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Остальные устройства вышли" })).toBeVisible();
  await p2.reload();
  await expect(p2.getByRole("heading", { name: "Вход" })).toBeVisible();
  await expect(p2.getByLabel("Код из приложения")).toBeVisible();
  await other.close();

  // «Выйти» на первом: устройство знакомо — хватает пароля
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Вход" })).toBeVisible();
  await expect(page.getByText("Это устройство уже знакомо")).toBeVisible();
  await expect(page.getByLabel("Код из приложения")).toHaveCount(0);
  await login(page, "пароль с телефона 3");
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
});
