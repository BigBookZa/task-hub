// Снимки макетов «Запланированные» и «Мой день — другой день» на 1366 и 1920, замер прокрутки страницы.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const require = createRequire(path.join(root, 'e2e', 'package.json'));
const { chromium } = require('playwright');
const out = path.join(root, 'build', 'compare', 'planned');
fs.mkdirSync(out, { recursive: true });

const all = [
  ['planned', 'data', 'light'], ['planned', 'empty', 'light'], ['planned', 'data', 'dark'],
  ['day-nav', 'data', 'light'], ['day-nav', 'empty', 'light'],
  ['planned-a', 'data', 'light'], ['planned-b', 'data', 'light'], ['planned-c', 'data', 'light'],
  ['planned-ab1', 'data', 'light'], ['planned-ab2', 'data', 'light'], ['planned-ab1', 'data', 'dark'], ['planned-ab2', 'data', 'dark'],
  ['planned-a', 'data', 'dark'], ['planned-b', 'data', 'dark'], ['planned-c', 'data', 'dark'],
];
const only = process.argv[2];
const pages = only ? all.filter((x) => x[0].startsWith(only)) : all;
const sizes = [[1366, 768], [1920, 1080]];
const browser = await chromium.launch();
let bad = 0;
for (const [p, st, th] of pages) {
  for (const [w, h] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const pg = await ctx.newPage();
    const url = pathToFileURL(path.join(root, 'mockups', p + '.html')).href + `?state=${st}&theme=${th}&herm=on`;
    await pg.goto(url);
    await pg.waitForTimeout(300);
    const m = await pg.evaluate(() => {
      const res = [];
      const d = document.documentElement;
      if (d.scrollHeight > d.clientHeight + 4 || d.scrollWidth > d.clientWidth + 4) res.push('document');
      for (const el of document.querySelectorAll('.main, .main *')) {
        const s = getComputedStyle(el);
        if (el.classList.contains('scroll')) continue;
        if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (el.scrollHeight > el.clientHeight + 4 || el.scrollWidth > el.clientWidth + 4)) res.push(el.className || el.tagName);
      }
      // обрезанные надписи в ячейках календаря и кнопках
      const clip = [...document.querySelectorAll('.btn, .dh h2, .ch b, .wd span')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim());
      return { res, clip };
    });
    const name = `${p}-${st}-${th}-${w}.png`;
    await pg.screenshot({ path: path.join(out, name) });
    const flag = m.res.length || m.clip.length;
    if (flag) bad++;
    console.log(name, flag ? 'SCROLL/CLIP ' + JSON.stringify(m) : 'ok');
    await ctx.close();
  }
}
await browser.close();
console.log(bad ? 'SHOTS HAVE ISSUES ' + bad : 'PLANNED SHOTS OK');
