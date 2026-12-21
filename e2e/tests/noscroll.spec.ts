// Ни один экран не прокручивается целиком и ничего не обрезается по ширине: 1366×768 и 1920×1080,
// с демо-данными и на пустой базе. Положительный контроль: в окне 1000×500 замер обязан найти переполнение.
import { expect, test, type Page } from "@playwright/test";
import { measure } from "./measure";

const SIZES = [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }];
const PAGES = ["/", "/carry", "/backlog", "/chains", "/templates", "/types", "/journal", "/settings", "/settings/telegram", "TASK"];

async function open(page: Page, path: string) {
  if (path === "TASK") {
    const day = await (await page.request.get("/api/day")).json();
    const all = await (await page.request.get("/api/tasks")).json();
    const id = day.now_id || all[0]?.id;
    path = id ? `/task/${id}` : "/task/999999";
  }
  await page.goto(path);
  // не networkidle: поток строки состояния Гермеса держит соединение открытым
  await page.locator(".main").first().waitFor();
  await page.locator(".hsb").first().waitFor();
  await page.waitForTimeout(300);
  return path;
}

for (const state of ["demo", "empty"] as const) {
  test(`без прокрутки: ${state}`, async ({ page, request }) => {
    await request.post("/api/dev/reset", { data: { demo: state === "demo" } });
    const bad: string[] = [];
    for (const size of SIZES) {
      await page.setViewportSize(size);
      for (const p of PAGES) {
        for (const herm of ["on", "off"]) {
          if (herm === "off" && !["/", "TASK"].includes(p)) continue;
          await page.addInitScript((h) => localStorage.setItem("th-herm", h), herm);
          const path = await open(page, p);
          const m = await measure(page);
          if (m.length) bad.push(`${size.width}×${size.height} ${state} ${path} herm=${herm}: ${m.join("; ")}`);
          await page.screenshot({ path: `test-results/shots/${state}-${size.width}-${path.replace(/\W+/g, "_") || "day"}-${herm}.png` });
        }
      }
    }
    expect(bad, bad.join("\n")).toEqual([]);
  });
}

test("положительный контроль: 1000×500 ловит переполнение", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await page.addInitScript(() => localStorage.setItem("th-herm", "on"));
  await page.setViewportSize({ width: 1000, height: 500 });
  await open(page, "/");
  const m = await measure(page);
  expect(m.length, "в узком окне замер должен найти переполнение").toBeGreaterThan(0);
});
