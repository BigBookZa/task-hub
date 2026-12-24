// Снимки макета 1.8.2 «Оплаты с балансами» на 1366 и 1920: виды «Все» и «Балансы», три карточки, пустое состояние,
// тёмная тема. Замер: прокрутка страницы и областей (кроме списка строк), обрезанные кнопки и плитки.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const require = createRequire(path.join(root, 'e2e', 'package.json'));
const { chromium } = require('playwright');
const out = path.join(root, 'build', 'compare', 'bal');
fs.mkdirSync(out, { recursive: true });

const shots = [
  ['all-bal', 'view=all&card=bal', 'data', 'light'],
  ['all-pay', 'view=all&card=pay', 'data', 'light'],
  ['all-form', 'view=all&card=form', 'data', 'light'],
  ['bal-bal', 'view=bal&card=bal', 'data', 'light'],
  ['empty', 'view=all', 'empty', 'light'],
  ['all-bal', 'view=all&card=bal', 'data', 'dark'],
  ['bal-bal', 'view=bal&card=bal', 'data', 'dark'],
];
const sizes = [[1366, 768], [1920, 1080]];
const browser = await chromium.launch();
let bad = 0;
for (const [name, q, st, th] of shots) {
  for (const [w, h] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const pg = await ctx.newPage();
    await pg.goto(pathToFileURL(path.join(root, 'mockups', 'payments-bal.html')).href + `?${q}&state=${st}&theme=${th}&herm=on`);
    await pg.waitForTimeout(300);
    const m = await pg.evaluate(() => {
      const res = [];
      const d = document.documentElement;
      if (d.scrollHeight > d.clientHeight + 4 || d.scrollWidth > d.clientWidth + 4) res.push('document');
      for (const el of document.querySelectorAll('.main, .main *, .aside, .aside *')) {
        if (el.classList.contains('list-w') || el.classList.contains('side') || el.classList.contains('scroll')) continue;
        const s = getComputedStyle(el);
        if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (el.scrollHeight > el.clientHeight + 4 || el.scrollWidth > el.clientWidth + 4)) res.push(el.className || el.tagName);
      }
      const side = document.querySelector('.aside [data-c][style*="flex"] .side');
      if (side && side.scrollHeight > side.clientHeight + 4) res.push('карточка прокручивается');
      const clip = [...document.querySelectorAll('.btn, .tile b, .vtabs a, .chip')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim());
      return { res, clip };
    });
    const file = `${name}-${st}-${th}-${w}.png`;
    await pg.screenshot({ path: path.join(out, file) });
    const flag = m.res.length || m.clip.length;
    if (flag) bad++;
    console.log(file, flag ? 'SCROLL/CLIP ' + JSON.stringify(m) : 'ok');
    await ctx.close();
  }
}
await browser.close();
console.log(bad ? 'SHOTS HAVE ISSUES ' + bad : 'BAL SHOTS OK');
