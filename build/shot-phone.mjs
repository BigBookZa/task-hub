// Телефонные макеты mockups/phone: замеры и снимки.
// node build/shot-phone.mjs check        — ширины 360, 390, 430: нет прокрутки вбок, касание от 44px, текст от 12px, контраст в обеих темах, живые ссылки
// node build/shot-phone.mjs shots [тема] — листы снимков 390×800 в build/tmp/phone/
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'e2e', 'package.json'))('playwright');
const dir = path.join(root, 'mockups', 'phone');
const win = {};
new Function('window', fs.readFileSync(path.join(dir, 'screens.js'), 'utf8'))(win);
const screens = win.SCREENS.flatMap(([, xs]) => xs);
const url = (s, th) => { const u = new URL(pathToFileURL(path.join(dir, s.split('?')[0])).href + (s.includes('?') ? '?' + s.split('?')[1] : '')); u.searchParams.set('theme', th); return u.href; };
const id = (s) => s.replace(/\.html/, '').replace(/[?=&]+/g, '-');
const [cmd = 'check', arg = 'light'] = process.argv.slice(2);
const br = await chromium.launch();

/** Что не так на открытом экране. Касание меряем по-настоящему: чем отвечают точки в 21px от середины. */
const probe = () => {
  const bad = [];
  const W = document.documentElement.clientWidth;
  const sheet = document.querySelector('.sheet.open');
  if (document.documentElement.scrollWidth > W + 1) bad.push(`прокрутка вбок: ${document.documentElement.scrollWidth} > ${W}`);
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]} «${(e.getAttribute('aria-label') || e.textContent || e.placeholder || '').trim().slice(0, 28)}»`;
  const seen = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
  const scope = sheet || document.body;
  for (const e of scope.querySelectorAll('button,a,input,textarea,select')) {
    if (!seen(e) || e.closest('.scrim,.toast') || (!sheet && e.closest('.sheet'))) continue;
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect();
    const own = (x, y) => { const h = document.elementFromPoint(x, y); return h && (e === h || e.contains(h) || h.contains(e) && h.tagName === 'LABEL'); };
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const inline = e.tagName === 'A' && getComputedStyle(e).display === 'inline';
    if (inline) { if (r.height < 18) bad.push(`ссылка мелкая: ${name(e)}`); continue; }
    if (!own(cx, cy)) { bad.push(`закрыто другим: ${name(e)}`); continue; }
    if (!own(cx, cy - 21) || !own(cx, cy + 21)) bad.push(`касание меньше 44 по высоте (${Math.round(r.height)}): ${name(e)}`);
    if (!own(cx - 20, cy) || !own(cx + 20, cy)) bad.push(`касание узкое (${Math.round(r.width)}): ${name(e)}`);
  }
  const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const p = walk.currentNode.parentElement;
    if (!walk.currentNode.textContent.trim() || !seen(p) || p.closest('script,style') || (!sheet && p.closest('.sheet'))) continue;
    const fs = parseFloat(getComputedStyle(p).fontSize);
    if (fs < 12) bad.push(`текст ${fs}px: ${name(p)}`);
    // обрезанный текст там, где многоточие не задумано
    if (p.scrollWidth > p.clientWidth + 1 && p.clientWidth > 0 && getComputedStyle(p).overflowX !== 'visible' && getComputedStyle(p).textOverflow !== 'ellipsis' && !p.matches('textarea,.lt,.sugg')) bad.push(`обрезано: ${name(p)}`);
    if (p.closest('.btn,.chip,.seg button') && p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).display !== 'inline') bad.push(`не влезло в кнопку: ${name(p)}`);
  }
  return [...new Set(bad)];
};

/** Бледный текст: контраст с фоном ниже 4,5 (крупный — ниже 3). */
const pale = () => {
  const px = (c) => { const m = c.match(/[0-9.]+/g).map(Number); return m.length < 4 ? [...m, 1] : m; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const back = (e) => {
    const st = [];
    for (let x = e; x; x = x.parentElement) { const b = px(getComputedStyle(x).backgroundColor); if (b[3] > 0) st.push(b); if (b[3] >= 1) break; }
    return st.reverse().reduce((c, b) => c.map((v, i) => v * (1 - b[3]) + b[i] * b[3]), [255, 255, 255]);
  };
  const sheet = document.querySelector('.sheet.open');
  const walk = document.createTreeWalker(sheet || document.body, NodeFilter.SHOW_TEXT);
  const bad = [];
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement, t = walk.currentNode.textContent.trim(), s = getComputedStyle(e);
    if (!t || e.closest('script,style,.scrim,.toast') || (!sheet && e.closest('.sheet')) || !e.getBoundingClientRect().width || s.visibility === 'hidden') continue;
    const a = lum(px(s.color)), b = lum(back(e)), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), fs = parseFloat(s.fontSize);
    if (k < (fs >= 24 || (fs >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5)) bad.push(`бледный текст ${k.toFixed(2)}: «${t.slice(0, 24)}»`);
  }
  return [...new Set(bad)];
};

if (cmd === 'check') {
  let n = 0, errs = 0;
  const links = new Set();
  const one = async (w) => {
    const pg = await br.newPage({ viewport: { width: w, height: 800 }, hasTouch: true });
    const js = [];
    pg.on('pageerror', (e) => js.push(e.message));
    for (const [s] of screens) {
      await pg.goto(url(s, 'light'));
      await pg.evaluate(() => document.fonts.ready);
      const bad = [...await pg.evaluate(probe), ...js.splice(0).map((m) => 'ошибка скрипта: ' + m)];
      n++;
      if (w === 390) for (const h of await pg.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')))) links.add(h.split('?')[0]);
      if (bad.length) { errs += bad.length; console.log(`${w} ${s}\n  ` + bad.join('\n  ')); }
    }
    await pg.close();
  };
  const tint = async (th) => {
    const pg = await br.newPage({ viewport: { width: 390, height: 800 } });
    for (const [s] of screens) { await pg.goto(url(s, th)); const bad = await pg.evaluate(pale); if (bad.length) { errs += bad.length; console.log(`${th} ${s}`, bad.join(' · ')); } }
    await pg.close();
  };
  await Promise.all([...[360, 390, 430].map(one), ...['light', 'dark'].map(tint)]);
  for (const h of links) if (!fs.existsSync(path.join(dir, h))) { errs++; console.log('битая ссылка', h); }
  // положительный контроль: замер обязан поймать слишком широкий блок, мелкую кнопку и мелкий текст
  const pg = await br.newPage({ viewport: { width: 390, height: 800 } });
  await pg.goto(url('day.html', 'light'));
  await pg.evaluate(() => { document.querySelector('main').insertAdjacentHTML('afterbegin', '<div style="width:900px;height:4px"></div><button style="height:20px;font-size:10px">мелкая</button><p style="color:#ccc">бледная строка</p>'); document.body.style.overflowX = 'visible'; });
  const c = [...await pg.evaluate(probe), ...await pg.evaluate(pale)].join('|');
  const ok = /прокрутка вбок/.test(c) && /касание меньше/.test(c) && /текст 10px/.test(c) && /бледный текст .*бледная строка/.test(c);
  console.log(ok ? 'контроль: замер ловит нарочные ошибки' : 'КОНТРОЛЬ НЕ СРАБОТАЛ: ' + c);
  await br.close();
  console.log(errs || !ok ? `НАЙДЕНО: ${errs}` : `PHONE OK: ${screens.length} экранов × 3 ширины = ${n}, ссылок ${links.size}`);
  process.exit(errs || !ok ? 1 : 0);
}

const out = path.join(root, 'build', 'tmp', 'phone');
fs.mkdirSync(out, { recursive: true });
const shot = async (pg, s) => { await pg.goto(url(s, arg)); await pg.evaluate(() => document.fonts.ready); await pg.screenshot({ path: path.join(out, `${id(s)}-${arg}.png`) }); };
const queue = [...screens, ['task.html?sheet=more', 'Ещё действия']];
await Promise.all([1, 2, 3, 4].map(async () => { const pg = await br.newPage({ viewport: { width: 390, height: 800 } }); while (queue.length) await shot(pg, queue.shift()[0]); }));
// листы по 5 экранов, чтобы просмотреть глазами
const sheet = await br.newPage({ viewport: { width: 5 * 402 + 12, height: 836 } });
for (let i = 0; i < screens.length; i += 5) {
  const part = screens.slice(i, i + 5);
  await sheet.setContent(`<body style="margin:0;background:#888;font:600 15px sans-serif;display:flex;gap:12px;padding:0 12px">${part.map(([s, t]) => `<div><div style="height:30px;line-height:30px;color:#fff">${t} · ${s}</div><img src="data:image/png;base64,${fs.readFileSync(path.join(out, `${id(s)}-${arg}.png`)).toString('base64')}"></div>`).join('')}</body>`);
  await sheet.screenshot({ path: path.join(out, `list-${arg}-${String(i / 5 + 1).padStart(2, '0')}.png`) });
}
await br.close();
console.log('листов:', Math.ceil(screens.length / 5), '· снимков:', screens.length, '→', out);
