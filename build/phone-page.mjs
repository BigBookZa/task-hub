// Страница «Task Hub на телефоне: макет рядом с готовым экраном» — build/compare/phone/index.html (в git не входит).
// Сначала снимки: node build/shot-phone.mjs shots light|dark, node build/shot-app.mjs light|dark new, node build/shot-app.mjs light|dark old.
// Вход снимает проверка auth (build/shots-auth). Потом: node build/phone-page.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'build', 'tmp', 'app'), mock = path.join(root, 'build', 'tmp', 'phone');
const out = path.join(root, 'build', 'compare', 'phone');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// [снимок приложения, макет, подпись]
const GROUPS = [
  ['Мой день', [
    ['day', 'day', 'Мой день'], ['day-low', '', 'Ниже: остальные задачи и готовые'], ['day-month', 'day-sheet-month', 'Другой день'],
    ['day-task', 'day-sheet-move', 'Действия с задачей: три точки'], ['day-tomorrow', '', 'Завтра'], ['day-past', '', 'Прошедший день']]],
  ['Новая задача', [
    ['new', 'new', 'Дата, время и оценка прямо в названии'], ['new-list', 'new-list', 'Вставленный список задач'], ['new-empty', '', 'Пустая форма']]],
  ['Задача', [
    ['task', 'task', 'Карточка задачи'], ['task-low', '', 'Ниже: чек-лист, комментарии'], ['task-when', 'task-sheet-when', 'Перенести: день и время'],
    ['task-item', 'task-sheet-item', 'Действия с пунктом'], ['task-more', 'task-sheet-more', 'Ещё действия'], ['task-link', 'task-sheet-link', 'Связать с задачей'],
    ['task-ren', '', 'Название и тип']]],
  ['Календарь, переносы, беклог', [
    ['planned', 'planned', 'Календарь'], ['planned-mini', '', 'Месяц свёрнут до недели'], ['planned-move', 'planned-sheet-move', 'Перенести задачу на другой день'],
    ['carry', 'carry', 'Переносы'], ['backlog', 'backlog', 'Беклог'], ['backlog-plan', '', 'Запланировать'], ['ideas', 'backlog-tab-i', 'Идеи'], ['archive', '', 'Архив']]],
  ['Гермес', [
    ['chat', 'chat', 'Общий чат'], ['chat-task', 'chat-task', 'Чат задачи: предложение ждёт вас'], ['chat-past', 'chat-sheet-past', 'Прошлые разговоры'],
    ['chat-empty', '', 'Что сделал Гермес: каждое действие можно откатить'], ['strip', 'status', 'Полоса «Гермес за работой»'], ['task-foot', '', 'Счётчик у задачи: Гермес ждёт ответа']]],
  ['Меню, вход, связь', [
    ['more', 'more', 'Ещё'], ['more-low', '', 'Ещё, ниже'], ['offline', 'day-state-offline', 'Нет связи'], ['login', 'login', 'Вход']]],
];
const LATER = [['goals', 'Цели'], ['goal', 'Цель'], ['chains', 'Цепочки'], ['chain', 'Цепочка'], ['templates', 'Шаблоны'], ['types', 'Типы задач'], ['reg-acc', 'Реестр'],
  ['reg-acc-board', 'Реестр: доска'], ['reg-pay', 'Оплаты'], ['kb', 'Справочник'], ['article', 'Статья'], ['journal', 'Журнал'], ['settings', 'Настройки'], ['telegram', 'Telegram']];

const lost = [];
const take = (from, name, th, to) => {
  const f = path.join(from, `${name}-${th}.png`);
  if (!fs.existsSync(f)) { lost.push(`${path.basename(from)}/${name}-${th}`); return ''; }
  fs.copyFileSync(f, path.join(out, `${to}-${th}.png`));
  return to;
};
const pic = (to, alt, tag) => `<div>${tag ? `<small>${tag}</small>` : ''}<a class="pic" href="${to}-light.png" data-n="${to}" target="_blank"><img src="${to}-light.png" data-n="${to}" alt="${alt}" loading="lazy"></a></div>`;
for (const th of ['light', 'dark']) { const f = path.join(root, 'build', 'shots-auth', `login-phone-${th}.png`); if (fs.existsSync(f)) fs.copyFileSync(f, path.join(app, `login-${th}.png`)); }
const both = (from, name, to) => ['light', 'dark'].map((th) => take(from, name, th, to)).every(Boolean);

let pairs = 0, single = 0;
const body = GROUPS.map(([title, xs]) => `<section><h2>${title}</h2><div class="g">${xs.map(([a, m, cap]) => {
  both(app, a, 'app-' + a);
  if (m) { pairs++; both(mock, m, 'mock-' + a); } else single++;
  return `<figure class="${m ? 'two' : ''}"><figcaption>${cap}</figcaption><div>${m ? pic('mock-' + a, cap + ', макет', 'макет') : ''}${pic('app-' + a, cap, m ? 'готовый экран' : 'готовый экран, макета не было')}</div></figure>`;
}).join('')}</div></section>`).join('');
const later = LATER.map(([a, cap]) => { both(app, a, 'old-' + a); return `<figure><figcaption>${cap}</figcaption><div>${pic('old-' + a, cap, '')}</div></figure>`; }).join('');

fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Task Hub на телефоне: макет и готовый экран</title>
<style>
:root{--bg:#F6F7F9;--s:#fff;--ink:#14171C;--m:#5C6371;--l:#E5E8EC;color-scheme:light}
[data-t=dark]{--bg:#0E1013;--s:#16191E;--ink:#ECEEF2;--m:#A0A8B6;--l:#2A2F38;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Onest,system-ui,sans-serif}
header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:16px;padding:14px 28px;background:var(--s);border-bottom:1px solid var(--l)}
h1{margin:0;font-size:20px}header p{margin:0;color:var(--m);flex:1}
button{min-height:36px;padding:0 14px;border:1px solid var(--l);border-radius:9px;background:var(--s);color:var(--ink);font:inherit;cursor:pointer}
section{padding:22px 28px 6px}h2{margin:0 0 12px;font-size:17px}section>p{margin:-6px 0 14px;color:var(--m);max-width:70ch}
.g{display:flex;flex-wrap:wrap;gap:26px 34px}
figure{margin:0;width:262px}figure.two{width:536px}
figure>div{display:flex;gap:12px}
small{display:block;margin-bottom:5px;color:var(--m);font-size:13px}
.pic{position:relative;display:block;width:262px;height:537px;overflow:hidden;border:1px solid var(--l);border-radius:14px;background:var(--s)}
.pic img{display:block;width:100%}
figcaption{margin-bottom:4px;font-weight:600}
</style></head><body>
<header><h1>Task Hub на телефоне</h1><p>Слева макет, справа готовый экран с примерами данных. Щелчок открывает снимок целиком.</p><button id="t">Тёмная тема</button></header>
${body}
<section><h2>Остальные разделы: вторая часть</h2><p>Своего вида для телефона у них ещё нет: это экраны компьютера в одну колонку. Пользоваться можно, по макетам сделаю во второй части.</p><div class="g">${later}</div></section>
<script>
const b=document.getElementById('t');let d=false;
b.onclick=()=>{d=!d;document.documentElement.dataset.t=d?'dark':'';b.textContent=d?'Светлая тема':'Тёмная тема';
for(const e of document.querySelectorAll('[data-n]')){const u=e.dataset.n+(d?'-dark.png':'-light.png');if(e.tagName==='IMG')e.src=u;else e.href=u}};
</script></body></html>
`);
console.log(`пар с макетом: ${pairs}, без макета: ${single}, разделов второй части: ${LATER.length} → ${out}`);
if (lost.length) { console.log('НЕТ СНИМКОВ: ' + lost.join(', ')); process.exit(1); }
