// Проверки макетов Task Hub. Запуск: node build/check-mockups.mjs <structure|coverage|shots|clean>
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dir = path.join(root, 'mockups');
const PAGES = ['goals', 'day', 'task', 'carry', 'backlog', 'chains', 'templates', 'types', 'accounts', 'board', 'fields', 'proxies', 'payments', 'kb', 'journal', 'settings', 'telegram'];
const mode = process.argv[2];
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };
const read = (p) => fs.readFileSync(p, 'utf8');

function structure() {
  let n = 0;
  const idx = path.join(dir, 'index.html');
  if (!fs.existsSync(idx)) fail('нет mockups/index.html');
  for (const p of ['assets/app.css', 'assets/app.js']) if (!fs.existsSync(path.join(dir, p))) fail('нет ' + p);
  const idxHtml = fs.existsSync(idx) ? read(idx) : '';
  for (const p of PAGES) {
    const f = path.join(dir, p + '.html');
    if (!fs.existsSync(f)) { fail('нет страницы ' + p); continue; }
    const h = read(f);
    if (!h.includes('assets/app.css')) fail(p + ': не подключён app.css');
    if (!h.includes('assets/app.js')) fail(p + ': не подключён app.js');
    if (!new RegExp('data-page="' + p + '"').test(h)) fail(p + ': нет data-page');
    if (!/data-show="data"/.test(h)) fail(p + ': нет блока с данными data-show="data"');
    if (!/data-show="empty"/.test(h)) fail(p + ': нет пустого состояния data-show="empty"');
    if (!idxHtml.includes('href="' + p + '.html')) fail('index.html не ссылается на ' + p);
    // все локальные ссылки ведут на существующие файлы
    for (const m of h.matchAll(/href="([^"#?:]+\.html)/g)) {
      if (!fs.existsSync(path.join(dir, m[1]))) fail(p + ': битая ссылка ' + m[1]);
    }
    n++;
  }
  // навигация строится в app.js и должна знать все страницы
  if (fs.existsSync(path.join(dir, 'assets/app.js'))) {
    const js = read(path.join(dir, 'assets/app.js'));
    for (const p of PAGES.filter((x) => !['task', 'telegram', 'types', 'board'].includes(x))) if (!js.includes("'" + p + "'")) fail('app.js: навигация без ' + p);
  }
  if (!process.exitCode) console.log('STRUCTURE OK pages=' + n);
}

// Ключевые требования PRODUCT.md, которые обязаны быть видны на экране
const NEED = {
  goals: ['Цели', 'Веха', 'Правила', 'успеваем', 'отстаём', 'Пересчитать вехи', '12.12.2027', 'главная'],
  day: ['Сейчас', 'Со вчера', 'Подтвердить', 'Откатить', 'Собрать день', 'Утро', 'Вечер', 'ждёт', 'Машина'],
  task: ['Блокирует', 'Зависит от', 'Чек-лист', 'Справочник', 'Комментарии', 'История', 'Откатить', 'Подтвердить', 'Партия', 'Тип', 'Что сделано', 'Гермесу', 'у Гермеса', 'Подсказка'],
  carry: ['Перенести', 'В беклог', 'Разбить', 'В архив', 'Удалить'],
  backlog: ['Беклог', 'Идеи', 'В задачу', 'Запланировать', 'Архив'],
  chains: ['Цепочки', 'шаг', 'Запустить шаблон', 'без шаблона', 'Веха'],
  templates: ['Шаблоны', 'блокирует', 'Запустить на дату', 'Шаги', 'Типы задач', 'Описать Гермесу'],
  types: ['Типы задач', 'Подсказка', 'Чек-лист по умолчанию', 'Оценка', 'Используется'],
  accounts: ['Аккаунты', 'Статус', 'Партия', 'Прокси', 'паролей', 'Таблица', 'Доска', 'Поля', 'Поле'],
  board: ['Доска', 'Таблица', 'подготовка', 'постинг'],
  fields: ['Поля', 'Тип поля', 'Дата с напоминанием', 'Ссылка на запись', 'Обязательное', 'пароль'],
  proxies: ['Прокси', 'Провайдер', 'Проверен', 'Статус'],
  payments: ['Оплачено', 'Напомнить за', 'Следующий платёж', 'Период', 'Повтор', 'Поля'],
  kb: ['Инструкции', 'Экспресс-справка', 'Комментарии', 'История версий', 'Гермес предлагает правку'],
  journal: ['Журнал', 'Откатить', 'Гермес', 'Telegram'],
  settings: ['Настойчивость', 'Часовой пояс', 'Утренний дайджест', 'Вечерний дайджест', 'Тихие часы', 'Напоминания об оплате', 'Перенос', 'Лимит', 'Тон'],
  telegram: ['Доброе утро', 'Разобрать переносы', 'Оплачено', 'можно регистрировать', 'Первый пост'],
};
function coverage() {
  let n = 0;
  for (const [p, words] of Object.entries(NEED)) {
    const f = path.join(dir, p + '.html');
    if (!fs.existsSync(f)) { fail('нет ' + p); continue; }
    const h = read(f).toLowerCase();
    for (const w of words) { if (!h.includes(w.toLowerCase())) fail(p + ': нет «' + w + '»'); else n++; }
  }
  if (!process.exitCode) console.log('COVERAGE OK terms=' + n);
}

function shots() {
  const rev = path.join(root, '.impeccable', 'review', 'mockups');
  let n = 0;
  for (const p of PAGES) {
    const html = path.join(dir, p + '.html');
    const mt = fs.existsSync(html) ? fs.statSync(html).mtimeMs : Infinity;
    for (const v of ['light-data', 'light-empty', 'dark-data', 'dark-empty']) {
      const f = path.join(rev, p + '-' + v + '.png');
      if (!fs.existsSync(f)) { fail('нет снимка ' + p + '-' + v); continue; }
      const st = fs.statSync(f);
      if (st.size < 15000) fail('подозрительно маленький снимок ' + p + '-' + v);
      if (st.mtimeMs < mt) fail('снимок старее страницы ' + p + '-' + v);
      n++;
    }
  }
  if (!process.exitCode) console.log('SHOTS OK count=' + n);
}

function clean() {
  const bad = [/lorem/i, /TODO/, /placeholder text/i, /\p{Extended_Pictographic}/u];
  let n = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.html'))) {
    const h = read(path.join(dir, f));
    for (const r of bad) if (r.test(h)) fail(f + ': найдено ' + r);
    n++;
  }
  // положительный контроль: проверка эмодзи действительно ловит эмодзи
  if (!/\p{Extended_Pictographic}/u.test('файл \u{1F4CE}')) fail('контроль эмодзи не сработал');
  if (!process.exitCode) console.log('CLEAN OK files=' + n);
}

({ structure, coverage, shots, clean }[mode] || (() => fail('режим?')))();
