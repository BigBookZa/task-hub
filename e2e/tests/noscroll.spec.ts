// Ни один экран не прокручивается целиком и ничего не обрезается по ширине: 1366×768 и 1920×1080,
// с демо-данными и на пустой базе. Положительный контроль: в окне 1000×500 замер обязан найти переполнение.
import { expect, test, type Page } from "@playwright/test";
import { measure } from "./measure";

const SIZES = [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }];
const PAGES = ["/", "/planned", "/carry", "/backlog", "/chains", "/templates", "/types", "/watch", "/journal", "/settings", "/settings/telegram", "TASK",
  "/registries/new", "REG:Аккаунты", "REG:Аккаунты/board", "REG:Аккаунты/fields", "REG:Прокси", "REG:Прокси/board", "REG:Оплаты",
  "/goals", "/goals/new", "GOAL:0", "GOAL:1", "GOAL:2", "GOAL:3", "GOAL:3/edit", "GOAL:0/edit", "GOAL:1/edit", "GOAL:0/m/FIRST", "GOAL:0/m/new",
  "/kb", "/kb?tab=quick", "/kb?tab=comments", "/kb/new", "/kb/new?kind=quick", "KB:SIM", "KB:SIM/edit", "KB:SIM/compare", "KB:Прогрев/edit"];
// реестры без записей: заготовки и свой реестр с одним полем
const EMPTY_REG = ["/registries/new", "REG:Аккаунты", "REG:Аккаунты/board", "REG:Аккаунты/fields", "REG:Прокси", "REG:Оплаты", "REG:SIM-карты", "REG:SIM-карты/board"];

async function regPath(page: Page, p: string): Promise<string | null> {
  const [name, sub] = p.slice(4).split("/");
  const regs = await (await page.request.get("/api/registries")).json();
  const r = regs.items.find((x: { name: string }) => x.name === name);
  return r ? `/r/${r.id}${sub ? "/" + sub : ""}` : null;
}

// цель по номеру в списке; FIRST — первая веха цели
async function goalPath(page: Page, p: string): Promise<string | null> {
  const [n, ...rest] = p.slice(5).split("/");
  const list = await (await page.request.get("/api/goals")).json();
  const g = list.goals[Number(n)];
  if (!g) return null;
  let sub = rest.join("/");
  if (sub.endsWith("FIRST")) {
    const full = await (await page.request.get(`/api/goals/${g.id}`)).json();
    if (!full.milestones?.length) return null;
    sub = sub.replace("FIRST", String(full.milestones[0].id));
  }
  return `/goals/${g.id}${sub ? "/" + sub : ""}`;
}

// статья по началу названия; SIM — статья с карточкой Гермеса и тремя версиями
async function kbPath(page: Page, p: string): Promise<string | null> {
  const [name, sub] = p.slice(3).split("/");
  const list = await (await page.request.get("/api/kb")).json();
  const a = [...list.guide, ...list.quick].find((x: { title: string }) => x.title.includes(name));
  return a ? `/kb/${a.id}${sub ? "/" + sub : ""}` : null;
}

async function open(page: Page, path: string) {
  if (path.startsWith("KB:")) {
    const p = await kbPath(page, path);
    if (!p) return null;
    path = p;
  }
  if (path.startsWith("GOAL:")) {
    const p = await goalPath(page, path);
    if (!p) return null;
    path = p;
  }
  if (path.startsWith("REG:")) {
    const p = await regPath(page, path);
    if (!p) return null;
    path = p;
  }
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
    // все экраны на двух размерах: демо идёт 54–60 с и упиралось в общий предел 60 с (24.12.2026)
    test.setTimeout(180_000);
    await request.post("/api/dev/reset", { data: { demo: state === "demo" } });
    const bad: string[] = [];
    for (const size of SIZES) {
      await page.setViewportSize(size);
      for (const p of PAGES) {
        for (const herm of ["on", "off"]) {
          if (herm === "off" && !["/", "TASK"].includes(p)) continue;
          await page.addInitScript((h) => localStorage.setItem("th-herm", h), herm);
          const path = await open(page, p);
          if (!path) continue;
          const m = await measure(page);
          if (m.length) bad.push(`${size.width}×${size.height} ${state} ${path} herm=${herm}: ${m.join("; ")}`);
          await page.screenshot({ path: `test-results/shots/${state}-${size.width}-${path.replace(/\W+/g, "_") || "day"}-${herm}.png` });
        }
      }
    }
    expect(bad, bad.join("\n")).toEqual([]);
  });
}

test("без прокрутки: реестры без записей", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: false } });
  for (const key of ["accounts", "proxies", "payments"]) await request.post("/api/registries/template", { data: { key } });
  await request.post("/api/registries", { data: { name: "SIM-карты", fields: [{ name: "Номер", kind: "text" }] } });
  const bad: string[] = [];
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const p of EMPTY_REG) {
      const path = await open(page, p);
      expect(path, p).toBeTruthy();
      const m = await measure(page);
      if (m.length) bad.push(`${size.width}×${size.height} пустые ${path}: ${m.join("; ")}`);
      await page.screenshot({ path: `test-results/shots/regempty-${size.width}-${path!.replace(/\W+/g, "_")}.png` });
    }
  }
  expect(bad, bad.join("\n")).toEqual([]);
});

test("положительный контроль: 1000×500 ловит переполнение", async ({ page, request }) => {
  await request.post("/api/dev/reset", { data: { demo: true } });
  await page.addInitScript(() => localStorage.setItem("th-herm", "on"));
  await page.setViewportSize({ width: 1000, height: 500 });
  await open(page, "/");
  const m = await measure(page);
  expect(m.length, "в узком окне замер должен найти переполнение").toBeGreaterThan(0);
});
