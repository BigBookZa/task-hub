// Картинки значка Task Hub для экрана телефона из frontend/public/favicon.svg: node build/make-icons.mjs
// icon-192, icon-512 — как есть; icon-mask — Android сам обрезает края (рисунок в безопасной середине);
// icon-180 — iPhone: без прозрачных углов, скругляет сам.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'e2e', 'package.json'))('playwright');
const pub = path.join(root, 'frontend', 'public');
const svg = fs.readFileSync(path.join(pub, 'favicon.svg'), 'utf8');
const full = svg.replace('rx="7"', 'rx="0"'); // фон до самых краёв
if (full === svg) throw new Error('в favicon.svg нет скругления rx="7"');
const br = await chromium.launch();
for (const [name, size, src] of [['icon-192', 192, svg], ['icon-512', 512, svg], ['icon-mask', 512, full], ['icon-180', 180, full]]) {
  const pg = await br.newPage({ viewport: { width: size, height: size } });
  await pg.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${src}`);
  await pg.screenshot({ path: path.join(pub, `${name}.png`), omitBackground: true });
  await pg.close();
  console.log(name, fs.statSync(path.join(pub, `${name}.png`)).size, 'байт');
}
await br.close();
