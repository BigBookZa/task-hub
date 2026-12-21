// Снимки макета строки состояния Гермеса (вариант A) и страница просмотра:
// node build/shoot-hstatus.mjs  (нужен сервер mockups на 127.0.0.1:8765)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const L = 'C:/Users/Петров/.claude/skills/impeccable/scripts/impeccable';
const out = path.join(root, '.impeccable', 'review', 'hstatus');
fs.mkdirSync(out, { recursive: true });
const STATES = {
  think: ['думает', 'Синее кольцо крутится, «…» мигает. Откуда пришло и сколько идёт.'],
  write: ['пишет ответ', 'Формулирует ответ в чате задачи. Можно остановить.'],
  work: ['выполняет', 'Бирюзовое кольцо. Что делает и в какой задаче, без названий инструментов.'],
  two: ['два дела', 'Два дела рядом, каждое — своя половина со своей кнопкой; щелчок по половине открывает дело.'],
  many: ['три дела, свёрнуто', 'Два самых важных рядом, третье — «ещё 1 ▾». Важность: ошибка → ждёт вас → выполняет → пишет ответ → думает.'],
  manyopen: ['три дела, развёрнуто', 'Поверх экрана, экран не сдвигается. Каждое дело — своя строка. Сворачивается кнопкой и само, когда дел два или меньше.'],
  wait: ['ждёт вас', 'Жёлтая полоса. В фоне вкладка называется «● Ждёт вас — Task Hub».'],
  error: ['ошибка', 'Красная полоса, остаётся, пока не закроете ✕. Вкладка — «● Ошибка — Task Hub».'],
  done: ['готово', 'Около 15 секунд после конца дела, с «Откатить», потом строка становится тихой.'],
  idle: ['свободен', 'Тихая строка: последнее действие и ссылка в журнал. Полоса не прячется, экран не прыгает.'],
  off: ['не подключён', 'Гермес не отвечает: серый аватар с красной точкой, Task Hub работает как обычно.'],
};
const plan = [];
for (const s of Object.keys(STATES)) plan.push({ page: 'day', s, th: 'light' });
for (const s of ['work', 'wait', 'error', 'manyopen']) plan.push({ page: 'day', s, th: 'dark' });
for (const s of ['many', 'manyopen']) plan.push({ page: 'day', s, th: 'light', vp: '1366x768' });
plan.push({ page: 'task', s: 'write', th: 'light' }, { page: 'accounts', s: 'wait', th: 'light' },
  { page: 'chains', s: 'think', th: 'light' }, { page: 'settings', s: 'off', th: 'light' });
const PAGES = { day: 'Мой день', task: 'Задача', accounts: 'Реестр «Аккаунты»', chains: 'Цепочки', settings: 'Настройки' };
const t0 = Date.now();
const shots = [];
for (const x of plan) {
  const tmp = path.join(out, '_tmp');
  fs.rmSync(tmp, { recursive: true, force: true });
  const url = `http://127.0.0.1:8765/${x.page}.html?hs=${x.s}&theme=${x.th}&state=data&herm=on`;
  execFileSync('sh', [L, 'shot', url, '--viewport', x.vp || '1440x900', '--out', tmp], { stdio: 'pipe' });
  const png = fs.readdirSync(tmp).find((f) => f.endsWith('.png'));
  const name = `${x.page}-${x.s}-${x.th}${x.vp ? '-' + x.vp : ''}.png`;
  fs.copyFileSync(path.join(tmp, png), path.join(out, name));
  shots.push({ ...x, name, url });
  console.log('shot', name);
}
fs.rmSync(path.join(out, '_tmp'), { recursive: true, force: true });

const fig = (x, cap) => `<figure><a href="${x.url}" target="_blank"><img src="${x.name}?t=${Date.now()}" loading="lazy"></a><figcaption>${cap}</figcaption></figure>`;
let h = `<!doctype html><meta charset="utf-8"><title>Строка состояния Гермеса — макет</title>
<style>body{font:15px/1.5 system-ui;margin:28px;background:#f5f6f8;color:#14171c}h1{font-size:21px;margin:0 0 4px}
.lead{color:#4a515e;margin:0 0 24px;max-width:70ch}section{margin:0 0 36px}h2{font-size:17px;margin:0 0 12px}
.g{display:grid;grid-template-columns:repeat(2,1fr);gap:18px}figure{margin:0}a img{width:100%;border:1px solid #d6dbe2;border-radius:8px;display:block}
figcaption{font-size:13px;color:#4a515e;margin-top:6px}figcaption b{color:#14171c}</style>
<h1>Строка состояния Гермеса — макет (полоса сверху)</h1>
<p class="lead">Полоса 38 px над всем окном, на каждом экране. В шапке панели Гермеса справа теперь только «в сети» или «не подключён». Щелчок по картинке открывает живой экран: кольцо крутится, «ещё 1» разворачивает полосу.</p>
<section><h2>Все состояния — «Мой день»</h2><div class="g">`;
for (const x of shots.filter((s) => s.page === 'day' && s.th === 'light' && !s.vp)) h += fig(x, `<b>${STATES[x.s][0]}.</b> ${STATES[x.s][1]}`);
h += '</div></section><section><h2>Несколько дел на 1366 × 768</h2><div class="g">';
for (const x of shots.filter((s) => s.vp)) h += fig(x, `<b>${STATES[x.s][0]}</b> · 1366 × 768`);
h += '</div></section><section><h2>Тёмная тема</h2><div class="g">';
for (const x of shots.filter((s) => s.th === 'dark')) h += fig(x, `<b>${STATES[x.s][0]}</b> · тёмная тема`);
h += '</div></section><section><h2>Везде: другие экраны</h2><div class="g">';
for (const x of shots.filter((s) => s.page !== 'day')) h += fig(x, `<b>${PAGES[x.page]}</b> · ${STATES[x.s][0]}`);
h += '</div></section>';
fs.writeFileSync(path.join(out, 'index.html'), h);
console.log('INDEX', path.join(out, 'index.html'), 'за', Math.round((Date.now() - t0) / 1000), 'с');
