// Компьютерная версия не изменилась: снимки экранов 1440×900 прежней сборки сайта и новой совпадают точка в точку.
// node build/desktop-same.mjs [папка прежней сборки, по умолчанию frontend/dist-186] [часть адреса]
// Служба и база одни и те же (демо-данные, поддельный Hermes с перепиской), разные только файлы сайта: их подставляет сам
// браузер. Исключения: дни соседних месяцев в календаре — в 1.9.0 они нарочно темнее (замазываются перед сравнением);
// полоска цели «по плану» — до 1.9.2 общее правило .ok рисовало вместо неё кружок с галочкой, прежней сборке подставляется
// исправленное правило (саму полоску меряет goals.spec.ts); «Описать Гермесу» у шаблонов и типов — до 1.9.6 серая, в прежней
// сборке она включается (сам разговор — chat.spec.ts); «Готово» у карточек «Переносов» и слова о нём — с 1.9.7, перед
// сравнением убираются (само действие — live.spec.ts); повтор и «Жду ответа» — с 1.9.8: метка и кнопка в карточке, вкладка
// «Беклога» и поле в «Новой задаче» помечены data-new и убираются, «Тип задачи» — снова на всю ширину (repeat.spec.ts); «Слежение» в меню — с 1.9.9,
// тоже data-new (сам раздел — watch.spec.ts); часы в «Моём дне» — с 1.9.10: столбец времени, суммы в заголовках и полоса «не
// поместится» помечены data-new, строка снова из четырёх столбцов (hours.spec.ts). Страница входа здесь не снимается: её смотрит auth.spec.ts.
// Сглаживание углов дрожит само (та же сборка с собой: до 40 точек, на 1–6 из 255), поэтому считаются точки, где цвет
// отличается заметно (больше 8 из 255), и до 12 таких точек на экран — шум. SAME_SELF=1 — сравнить новую сборку с собой.
// Положительный контроль: сдвиг текста на долю точки и чуть другой цвет линии сравнение обязано поймать.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'e2e', 'package.json'))('playwright');
const py = path.join(root, 'backend', '.venv', 'Scripts', 'python.exe');
const old = path.resolve(root, process.argv[2] || 'frontend/dist-186');
const only = process.argv[3] || '';
const PORT = 8910, HUB = `http://127.0.0.1:${PORT}`, FAKE = `http://127.0.0.1:${PORT + 1}`;
const out = path.join(root, 'build', 'tmp', 'same');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
if (!fs.existsSync(path.join(old, 'index.html'))) { console.error('нет прежней сборки: ' + old); process.exit(1); }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taskhub-same-'));
const run = (args, extra) => spawn(py, ['-m', 'uvicorn', ...args, '--log-level', 'error'], { cwd: path.join(root, 'backend'), env: { ...process.env, PYTHONIOENCODING: 'utf-8', ...extra }, stdio: 'ignore' });
const kids = [
  run(['fake_hermes:app', '--app-dir', 'tests', '--port', String(PORT + 1)], { FAKE_TASKHUB_URL: HUB, FAKE_TASKHUB_TOKEN: 'e2e' }),
  run(['taskhub.app:create_app', '--factory', '--port', String(PORT)], { TASKHUB_DB: path.join(dir, 't.sqlite3'), TASKHUB_DEV: '1', TASKHUB_SCHEDULER: '0', TASKHUB_MCP_TOKEN: 'e2e', TASKHUB_STATIC: path.join(root, 'frontend', 'dist'),
    TASKHUB_HERMES_URL: FAKE, TASKHUB_HERMES_KEY: 'fake-key', TASKHUB_HERMES_WEBHOOK_URL: FAKE + '/webhooks/taskhub', TASKHUB_HERMES_WEBHOOK_SECRET: 'fake-hook-secret' }),
];
const j = async (p, body, h = {}) => { const r = await fetch(HUB + p, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${p} ${r.status} ${await r.text()}`); return r.json(); };
const up = async (u) => { for (let i = 0; i < 150; i++) { try { if ((await fetch(u)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 150)); } throw new Error('не поднялся ' + u); };

const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
/** Прежние стили с исправлением полоски цели: .ok — только у значка <i>. */
const mend = (css) => { const s = css.replace(/(^|\})\.ok(:after)?\{/g, '$1i.ok$2{'); if (s === css) throw new Error('в прежних стилях нет правила .ok'); return s; };
/** Файлы сайта — из папки сборки, всё остальное (данные) — от той же службы. */
const site = (dist) => async (route) => {
  const p = new URL(route.request().url()).pathname;
  if (/^\/(api|files)\//.test(p)) return route.continue();
  const f = path.join(dist, p);
  const file = p !== '/' && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(dist, 'index.html');
  const body = dist === old && path.extname(file) === '.css' ? mend(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file);
  return route.fulfill({ body, contentType: TYPE[path.extname(file)] || 'application/octet-stream' });
};

let br, code = 1;
try {
  await Promise.all([up(HUB + '/api/health'), up(FAKE + '/health')]);
  await j('/api/dev/reset', { demo: true });
  await j('/api/hermes/events', { events: [{ type: 'hello' }] }, { authorization: 'Bearer e2e' });
  const tasks = await j('/api/tasks?q=');
  const task = tasks.find((t) => t.title === 'Подготовить 20 аккаунтов');
  const goals = (await j('/api/goals')).goals, kb = await j('/api/kb'), regs = (await j('/api/registries')).items;
  const chains = await j('/api/chains').then((x) => x.items || x);
  const art = kb.guide.find((x) => /SIM/.test(x.title)), reg = (n) => regs.find((r) => r.name === n).id;
  const rec = (await j(`/api/registries/${reg('Аккаунты')}/records`)).rows[0];

  br = await chromium.launch();
  // переписка: одно сообщение и предложение с карточкой на подтверждение — один раз, для обеих сборок
  const pg0 = await br.newPage({ viewport: { width: 1440, height: 900 } });
  await pg0.goto(`${HUB}/task/${task.id}`);
  await pg0.getByRole('button', { name: 'Разбить на шаги' }).click();
  await pg0.locator('.conf').first().waitFor({ timeout: 20000 });
  await pg0.getByRole('button', { name: 'Отправить' }).waitFor({ timeout: 20000 });
  await pg0.close();
  await j('/api/dev/hermes/reset', {}); // дело закончено: полоса «Готово … скроется через N с» не должна тикать на снимках
  await j('/api/hermes/events', { events: [{ type: 'hello' }] }, { authorization: 'Bearer e2e' });

  const press = (name) => async (p) => { await p.getByRole('button', { name }).first().click(); };
  const pages = [
    ['/'], ['/?d=' + new Date(Date.now() + 5 * 3600e3 + 864e5).toISOString().slice(0, 10)], ['/', press(/^Новая задача|^\+ Задача/), 'новая задача'], ['/planned'], ['/carry'], ['/backlog'], ['/backlog?tab=ideas'], ['/chains'], ['/chains/' + chains[0].id], ['/templates'], ['/types'], ['/journal'],
    ['/settings'], ['/settings/telegram'], ['/task/' + task.id], ['/task/999999'], ['/goals'], ...goals.map((g) => ['/goals/' + g.id]), ['/goals/new'], [`/goals/${goals[0].id}/edit`], [`/goals/${goals[3].id}/edit`],
    ['/kb'], ['/kb?tab=quick'], ['/kb?tab=comments'], ['/kb/new'], ['/kb/' + art.id], [`/kb/${art.id}/edit`], [`/kb/${art.id}/compare`],
    ['/registries/new'], ['/r/' + reg('Аккаунты')], [`/r/${reg('Аккаунты')}?rec=${rec.id}`], [`/r/${reg('Аккаунты')}?new=1`], [`/r/${reg('Аккаунты')}/board`], [`/r/${reg('Аккаунты')}/fields`], ['/r/' + reg('Прокси')], ['/r/' + reg('Оплаты')],
  ].filter(([p, , n]) => `${p} ${n || ''}`.includes(only)).flatMap((x) => ['light', 'dark'].map((th) => [...x.slice(0, 3), ...Array(3 - Math.min(3, x.length)).fill(undefined), th]));

  const now = new Date();
  const context = async (was) => {
    const c = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU', timezoneId: 'Asia/Yekaterinburg', reducedMotion: 'reduce', serviceWorkers: 'block' });
    await c.route('**/*', site(was && !process.env.SAME_SELF ? old : path.join(root, 'frontend', 'dist')));
    await c.clock.setFixedTime(now); // «5 мин назад» на обоих снимках одинаковые
    return c;
  };
  /** Данные пришли: у страницы нет незаконченных запросов к службе уже 250 мс. */
  const watch = (p) => {
    const live = new Set();
    let last = Date.now();
    const api = (r) => /\/api\//.test(r.url()) && !/\/stream/.test(r.url());
    p.on('request', (r) => { if (api(r)) { live.add(r); last = Date.now(); } });
    for (const e of ['requestfinished', 'requestfailed']) p.on(e, (r) => { if (live.delete(r)) last = Date.now(); });
    p.quiet = async () => { for (let i = 0; i < 200 && (live.size || Date.now() - last < 250); i++) await new Promise((r) => setTimeout(r, 25)); };
    return p;
  };
  const shot = async (p, [url, act, , theme], hurt) => {
    await p.goto(HUB + '/favicon.svg');
    await p.evaluate((t) => { localStorage.clear(); localStorage.setItem('th-theme', t); }, theme);
    await p.goto(HUB + url);
    await p.locator('.main').first().waitFor();
    await p.locator('.hsb').first().waitFor();
    await p.locator('.nav .it .num').first().waitFor(); // счётчики меню пришли
    await p.evaluate(() => document.fonts.ready);
    await p.quiet();
    if (act) await act(p);
    await p.quiet();
    await p.evaluate((h) => {
      for (const e of document.querySelectorAll('.mon .c.out .n')) e.style.visibility = 'hidden';
      for (const e of document.querySelectorAll('button[disabled][title$="когда будет подключён"]')) e.disabled = false;
      for (const e of document.querySelectorAll('.scr-carry .cr .h .r .btn')) e.remove();
      for (const e of document.querySelectorAll('[data-new]')) e.remove();
      for (const e of document.querySelectorAll('.row.hr')) e.classList.remove('hr');
      for (const e of document.querySelectorAll('.nt2')) e.style.display = 'block';
      for (const e of document.querySelectorAll('.scr-carry .cr .h>.ic')) e.className = 'ic';
      for (const e of document.querySelectorAll('.scr-carry .lead')) e.textContent = 'Сюда в 00:00 попадают задачи.';
      // «2 мин назад» и время в строке состояния зависят от секунды снимка
      for (const e of document.querySelectorAll('.hsb .hs-what')) e.textContent = e.textContent.replace(/ · (только что|\d+ мин назад|\d\d:\d\d)$/, '');
      if (h === 'text') document.querySelector('h1').style.letterSpacing = '.4px';
      if (h === 'line') document.documentElement.style.setProperty('--line', '#D3D7DE');
      document.activeElement?.blur?.();
    }, hurt);
    // снимок готов, когда два подряд одинаковы
    let a = await p.screenshot({ caret: 'hide' });
    for (let i = 0; i < 8; i++) { await p.waitForTimeout(80); const b = await p.screenshot({ caret: 'hide' }); if (a.equals(b)) break; a = b; }
    return a;
  };
  /** Сколько точек различается и где; сравнивает сам браузер. */
  const differ = (p, a, b) => p.evaluate(async ([x, y]) => {
    const px = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
    const [m, n] = [await px(x), await px(y)];
    let k = 0, l = 1e9, t = 1e9, r = 0, d = 0, top = 0;
    for (let i = 0; i < m.data.length; i += 4) {
      const e = Math.max(Math.abs(m.data[i] - n.data[i]), Math.abs(m.data[i + 1] - n.data[i + 1]), Math.abs(m.data[i + 2] - n.data[i + 2]));
      if (e <= 8) continue;
      top = Math.max(top, e);
      k++;
      const X = (i / 4) % m.width, Y = Math.floor(i / 4 / m.width);
      l = Math.min(l, X); r = Math.max(r, X); t = Math.min(t, Y); d = Math.max(d, Y);
    }
    return { k, top, at: k ? `${l},${t} — ${r},${d}` : '' };
  }, [a.toString('base64'), b.toString('base64')]);

  const queue = [...pages], bad = [];
  let done = 0;
  const control = [0, 0];
  await Promise.all([0, 1, 2].map(async (n) => {
    const [co, cn] = [await context(true), await context(false)];
    const [po, pn, blank] = [watch(await co.newPage()), watch(await cn.newPage()), await br.newPage()];
    if (n < 2) control[n] = (await differ(blank, await shot(po, ['/', , , 'light']), await shot(pn, ['/', , , 'light'], ['text', 'line'][n]))).k;
    while (queue.length) {
      const x = queue.shift();
      let r;
      for (let t = 0; t < 3; t++) { // страница догружает данные, минута сменилась — снимаем ещё раз
        const [a, b] = await Promise.all([shot(po, x), shot(pn, x)]);
        r = await differ(blank, a, b);
        if (r.k <= 12) break;
        const f = path.join(out, `${x[0].replace(/\W+/g, '_')}${x[2] ? '_' + x[2] : ''}-${x[3]}`);
        fs.writeFileSync(f + '-old.png', a); fs.writeFileSync(f + '-new.png', b);
      }
      done++;
      if (r.k > 12) { bad.push(x); console.log(`отличается: ${x[0]} ${x[2] || ''} ${x[3]} — ${r.k} точек, до ${r.top} из 255, ${r.at}`); }
    }
    await co.close(); await cn.close(); await blank.close();
  }));
  const works = control.every((k) => k > 100);
  console.log(works ? `контроль: сравнение ловит сдвиг текста (${control[0]} точек) и другой цвет линий (${control[1]})` : `КОНТРОЛЬ НЕ СРАБОТАЛ: ${control}`);
  if (!bad.length && works && done === pages.length && done >= (only ? 1 : 70)) { console.log(`DESKTOP SAME OK: ${done} снимков`); code = 0; } else console.log(`НАЙДЕНО: ${bad.length} из ${done}`);
} catch (e) { console.error('FAIL: ' + e.stack); } finally {
  await br?.close();
  for (const k of kids) k.kill();
  await new Promise((r) => setTimeout(r, 400));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
process.exit(code);
