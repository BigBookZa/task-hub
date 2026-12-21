// Снимки макетов этапа 4 («+ Цель», правка вехи, цель «держать темп») и страница сравнения:
// node shoot-goals4.mjs [ширина,ширина…]. Итог — build/compare/goals4/index.html.
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const OUT = join(ROOT, "build", "compare", "goals4");
mkdirSync(OUT, { recursive: true });
const widths = (process.argv[2] || "1440,1366").split(",").map(Number);
const H = { 1440: 900, 1366: 768, 1920: 1080 };

// [файл, доп. параметры, подпись]
const PLAN = [
  ["goal-new.html", "", "«+ Цель»: держать темп, по реестру «Посты»"],
  ["goal-new.html", "&kind=accum&src=manual", "«+ Цель»: накопить к сроку, вручную"],
  ["goal-new.html", "&kind=accum&src=ratio", "«+ Цель»: доля двух счётчиков"],
  ["goal-milestone.html", "", "Правка вехи на странице цели"],
  ["goal-rate.html", "", "Страница цели «держать темп»: столбики 6 периодов"],
];
const browser = await chromium.launch();
const made = [];
for (const w of widths) {
  for (const theme of ["light", "dark"]) {
    for (const state of ["data", "empty"]) {
      for (const [file, extra, caption] of PLAN) {
        if (state === "empty" && extra) continue;
        const ctx = await browser.newContext({ viewport: { width: w, height: H[w] || 900 }, locale: "ru-RU" });
        const page = await ctx.newPage();
        await page.goto(pathToFileURL(join(ROOT, "mockups", file)).href + `?theme=${theme}&state=${state}${extra}`);
        await page.waitForTimeout(350);
        const scroll = await page.evaluate(() => {
          const bad = [];
          const r = document.scrollingElement;
          if (r.scrollHeight > innerHeight + 4) bad.push(`страница ${r.scrollHeight}>${innerHeight}`);
          if (r.scrollWidth > innerWidth + 4) bad.push(`страница по ширине ${r.scrollWidth}>${innerWidth}`);
          document.querySelectorAll(".gform,.gw,.ved,.calc").forEach((el) => {
            if (el.offsetParent && el.scrollWidth > el.clientWidth + 4) bad.push(`${el.className} по ширине ${el.scrollWidth}>${el.clientWidth}`);
          });
          return bad;
        });
        const name = `${file.replace(".html", "")}${extra.replace(/[&=]/g, "-")}-${theme}-${state}-${w}.png`;
        await page.screenshot({ path: join(OUT, name) });
        await ctx.close();
        made.push({ name, caption, theme, state, w, scroll });
        console.log("shot", name, scroll.length ? "ПРОКРУТКА: " + scroll.join("; ") : "");
      }
    }
  }
}
await browser.close();
const ru = (x) => `${x.w} · ${x.theme === "dark" ? "тёмная" : "светлая"} · ${x.state === "empty" ? "пусто (нет целей и реестров)" : "с данными"}`;
writeFileSync(join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>Этап 4 «Цели» · макеты</title>
<style>body{font:15px system-ui;margin:24px;background:#f5f6f8;color:#1b1d22}h1{font-size:20px}h2{font-size:16px;margin:28px 0 8px}
.g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}figure{margin:0}figcaption{font-size:13px;color:#555;margin-bottom:6px}
img{width:100%;border:1px solid #d6d9de;border-radius:8px;display:block}</style>
<h1>Этап 4 «Цели»: форма «+ Цель», правка вехи, цель «держать темп»</h1>
<p>Живые макеты: <a href="../../../mockups/goal-new.html">goal-new.html</a> (вид и источник переключаются щелчком),
<a href="../../../mockups/goal-milestone.html">goal-milestone.html</a>, <a href="../../../mockups/goal-rate.html">goal-rate.html</a>.
Внизу меню макета — «С данными / Пусто», переключатель темы.</p>
${PLAN.map(([, extra, caption]) => `<h2>${caption}</h2><div class="g">${made.filter((x) => x.caption === caption).map((x) =>
  `<figure><figcaption>${ru(x)}</figcaption><a href="${x.name}"><img src="${x.name}" loading="lazy"></a></figure>`).join("")}</div>`).join("\n")}`);
console.log("GOALS4 OK", made.length);
