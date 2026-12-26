// Снимки Task Hub на телефоне рядом с принятыми макетами (mockups/phone → build/tmp/phone, их делает shot-phone.mjs shots).
// node build/shot-app.mjs [light|dark] [часть имени,ещё одна]   — листы «макет | приложение» в build/tmp/app/
// Поднимает свой Task Hub (8798) с демо-данными и поддельный Hermes (8799); оба гасит по номеру процесса. Запустить
// несколько сразу — у каждого свой SHOT_PORT.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'e2e', 'package.json'))('playwright');
const py = path.join(root, 'backend', '.venv', 'Scripts', 'python.exe');
const [theme = 'light', only = ''] = process.argv.slice(2);
const PORT = Number(process.env.SHOT_PORT || 8798);
const HUB = `http://127.0.0.1:${PORT}`, FAKE = `http://127.0.0.1:${PORT + 1}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taskhub-shot-'));
const out = path.join(root, 'build', 'tmp', 'app');
fs.mkdirSync(out, { recursive: true });

// пробный сервис с балансом: ключ в демо-данных — выдуманный, наружу ничего не уходит
const probe = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ balance: 312 })); });
await new Promise((ok) => probe.listen(0, '127.0.0.1', ok));

const env = { ...process.env, PYTHONIOENCODING: 'utf-8', TASKHUB_SECRET_KEY: Buffer.from('shot-only-not-a-real-key-32-byte').toString('base64url'), TASKHUB_BALANCE_ALLOW_LOCAL: '1' };
const run = (args, extra) => spawn(py, ['-m', 'uvicorn', ...args, '--log-level', 'warning'], { cwd: path.join(root, 'backend'), env: { ...env, ...extra }, stdio: ['ignore', 'ignore', 'inherit'] });
const kids = [
  run(['fake_hermes:app', '--app-dir', 'tests', '--port', String(PORT + 1)], { FAKE_TASKHUB_URL: HUB, FAKE_TASKHUB_TOKEN: 'e2e' }),
  run(['taskhub.app:create_app', '--factory', '--port', String(PORT)], { TASKHUB_DB: path.join(dir, 't.sqlite3'), TASKHUB_DEV: '1', TASKHUB_SCHEDULER: '0', TASKHUB_MCP_TOKEN: 'e2e',
    TASKHUB_STATIC: path.join(root, 'frontend', 'dist'), TASKHUB_HERMES_URL: FAKE, TASKHUB_HERMES_KEY: 'fake-key', TASKHUB_HERMES_WEBHOOK_URL: FAKE + '/webhooks/taskhub', TASKHUB_HERMES_WEBHOOK_SECRET: 'fake-hook-secret' }),
];
const j = async (p, body, base = HUB, h = {}) => { const r = await fetch(base + p, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${p} ${r.status} ${await r.text()}`); return r.json(); };
const up = async (u) => { for (let i = 0; i < 100; i++) { try { if ((await fetch(u)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 150)); } throw new Error('не поднялся ' + u); };

let br;
try {
  await Promise.all([up(HUB + '/api/health'), up(FAKE + '/health')]);
  await j('/api/dev/reset', { demo: true });
  await j('/api/hermes/events', { events: [{ type: 'hello' }] }, HUB, { authorization: 'Bearer e2e' });
  const today = (await j('/api/counts')).today;
  const day = (n) => new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const all = await j('/api/tasks?q=');
  const byTitle = (re) => all.find((t) => re.test(t.title));
  const task = byTitle(/Подготовить 20 аккаунтов/) || all.find((t) => t.chain && t.state === 'planned') || all[0];
  const goals = (await j('/api/goals')).goals;
  const kb = await j('/api/kb');
  const regs = (await j('/api/registries')).items;
  const reg = (n) => regs.find((r) => r.name === n)?.id;
  const art = kb.guide.find((x) => /SIM/.test(x.title)) || kb.guide[0];
  const chains = await j('/api/chains').then((x) => x.items || x);
  const chain = chains.find((c) => c.done > 1 && c.template) || chains[0];
  const tpls = await j('/api/templates').then((x) => x.items || x);
  const tpl = tpls.find((t) => /акк|парт/i.test(t.name)) || tpls[0];
  const types = await j('/api/types').then((x) => x.items || x);
  const type = types.find((t) => /Регистрац/.test(t.name)) || types[0];
  const acc = '/r/' + reg('Аккаунты');
  const row = (await j(`/api/registries/${reg('Аккаунты')}/records`)).rows.find((r) => /127/.test(r.title)) || (await j(`/api/registries/${reg('Аккаунты')}/records`)).rows[0];
  const goal = (kind) => goals.find((g) => g.kind === kind)?.id;
  const pay = '/r/' + reg('Оплаты');
  // балансы: с ключом (ниже порога) и вписанный вручную
  const ai = await j('/api/balances', { name: 'AITUNNEL', provider: 'custom', url: `http://127.0.0.1:${probe.address().port}/bal`, path: 'balance', unit: '₽', key: 'sk-shot-0000wxyz', threshold: 500, days_threshold: 7, topup: 'https://example.com/topup' });
  await j('/api/balances', { name: 'KIE', provider: 'manual', unit: 'кредиты', balance: 4860, threshold: 1000 });
  const rows = (await j(`/api/registries/${reg('Оплаты')}/records`)).rows;
  const vps = rows.find((r) => /VPS/.test(r.title)).id;
  const gm = (await j('/api/goals/' + goal('accum'))).milestones;

  br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, locale: 'ru-RU', timezoneId: 'Asia/Yekaterinburg', serviceWorkers: 'block' });
  await ctx.addInitScript((t) => localStorage.setItem('th-theme', t), theme);
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  const go = async (p) => { await pg.goto(HUB + p); await pg.waitForLoadState('networkidle'); await pg.evaluate(() => document.fonts.ready); };
  const btn = (name) => pg.getByRole('button', { name }).first().click();
  const quiet = () => pg.waitForTimeout(320);

  const seen = (h) => new Date(Date.now() - h * 36e5).toISOString();
  const AUTH = { configured: true, required: true, devices: [{ id: 1, label: 'iPhone, Safari', created_at: seen(90), last_seen: seen(0), current: true }, { id: 2, label: 'Компьютер, Chrome', created_at: seen(900), last_seen: seen(3), current: false }] };

  // [имя, макет, шаги]
  const NEW = [
    ['day', 'day', () => go('/')],
    ['day-low', '', async () => { await go('/'); await btn(/Готово ·/); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['day-month', 'day-sheet-month', async () => { await go('/'); await pg.getByTestId('day-pick').click(); }],
    ['day-task', 'day-sheet-move', async () => { await go('/'); await btn(/Перенести и другие действия/); }],
    ['day-tomorrow', '', () => go('/?d=' + day(1))],
    ['day-past', '', () => go('/?d=' + day(-1))],
    ['new', 'new', async () => { await go('/'); await btn('Новая задача'); await pg.getByLabel('Название').fill('завтра в 15:30 позвонить провайдеру 20 мин'); }],
    ['new-empty', '', async () => { await go('/'); await btn('Новая задача'); }],
    ['new-list', 'new-list', async () => { await go('/'); await btn('Новая задача'); await pg.getByLabel('Название').evaluate((el) => { const d = new DataTransfer(); d.setData('text/plain', 'купить прокси 30 мин\nпозвонить провайдеру завтра в 15:30\nпроверить почты\nоплатить VPS 28.12'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); }],
    ['planned', 'planned', () => go('/planned')],
    ['planned-mini', '', async () => { await go('/planned'); await btn('Свернуть месяц до недели'); }],
    ['planned-move', 'planned-sheet-move', async () => { await go('/planned?d=' + day(1)); await btn(/Перенести и другие действия/); }],
    ['carry', 'carry', () => go('/carry')],
    ['backlog', 'backlog', () => go('/backlog')],
    ['ideas', 'backlog-tab-i', () => go('/backlog?tab=ideas')],
    ['archive', '', () => go('/backlog?tab=archive')],
    ['backlog-plan', '', async () => { await go('/backlog'); await btn(/Запланировать:/); }],
    ['task', 'task', () => go('/task/' + task.id)],
    ['task-low', '', async () => { await go('/task/' + task.id); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['task-when', 'task-sheet-when', async () => { await go('/task/' + task.id); await btn('Перенести'); }],
    ['task-item', 'task-sheet-item', async () => { await go('/task/' + task.id); await btn(/Действия с пунктом/); }],
    ['task-more', 'task-sheet-more', async () => { await go('/task/' + task.id); await btn('Ещё действия'); }],
    ['task-ren', '', async () => { await go('/task/' + task.id); await btn('Ещё действия'); await btn('Изменить название и тип'); }],
    ['task-link', 'task-sheet-link', async () => { await go('/task/' + task.id); await btn('Ещё действия'); await btn('Связать с задачей'); }],
    ['chat-empty', '', () => go('/hermes')],
    ['chat-task', 'chat-task', async () => { await go('/hermes/task:' + task.id); await btn('Разбей на шаги'); await pg.locator('.conf').first().waitFor({ timeout: 20000 }); await pg.getByRole('button', { name: 'Отправить' }).waitFor({ timeout: 20000 }); }],
    ['chat', 'chat', async () => { await go('/hermes'); await btn('Что у меня сегодня?'); await pg.getByRole('button', { name: 'Отправить' }).waitFor({ timeout: 20000 }); }],
    ['chat-past', 'chat-sheet-past', async () => { await go('/hermes'); await btn('Прошлые разговоры'); }],
    ['task-foot', '', () => go('/task/' + task.id)],
    ['more', 'more', () => go('/more')],
    ['more-low', '', async () => { await go('/more'); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['pay', 'payments', () => go(pay)],
    ['pay-low', '', async () => { await go(pay); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['pay-bal', 'payments-tab-bal', () => go(pay + '?tab=bal')],
    ['pay-log', '', () => go(pay + '?tab=log')],
    ['pay-add', 'payments-sheet-add', async () => { await go(pay); await btn('Запись'); }],
    ['pay-sub', 'payment-sub', () => go(`${pay}?rec=${vps}`)],
    ['pay-sub-low', '', async () => { await go(`${pay}?rec=${vps}`); await btn('История изменений'); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['pay-sub-sum', 'payment-sub-sheet-pay', async () => { await go(`${pay}?rec=${vps}`); await btn('Сумма, дата и напоминание'); }],
    ['pay-sub-more', '', async () => { await go(`${pay}?rec=${vps}`); await btn('Ещё действия'); }],
    ['pay-sub-name', '', async () => { await go(`${pay}?rec=${vps}`); await btn('Ещё действия'); await btn('Название и описание'); }],
    ['pay-ai', 'payment', () => go(`${pay}?rec=${ai.record_id}`)],
    ['pay-ai-key', 'payment-sheet-key', async () => { await go(`${pay}?rec=${ai.record_id}`); await btn('Ключ, порог и подключение'); }],
    ['goals', 'goals', () => go('/goals')],
    ['goal', 'goal', () => go('/goals/' + goal('accum'))],
    ['goal-low', '', async () => { await go('/goals/' + goal('accum')); await btn('Откуда значение'); await btn(/Правила расчёта/); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['goal-rate', '', () => go('/goals/' + goal('rate'))],
    ['goal-level', '', () => go('/goals/' + goal('level'))],
    ['goal-result', '', () => go('/goals/' + goal('result'))],
    ['goal-val', 'goal-sheet-val', async () => { await go('/goals/' + goal('accum')); await btn('Внести значение'); }],
    ['goal-more', '', async () => { await go('/goals/' + goal('rate')); await btn('Ещё действия'); }],
    ['goal-del', 'goal-sheet-del', async () => { await go('/goals/' + goal('accum')); await btn('Ещё действия'); await btn('Удалить цель'); }],
    ['goal-new', 'goal-new', async () => { await go('/goals/new'); await pg.getByLabel('Название').fill('Подушка 600 тыс.'); await pg.getByLabel('Сколько').fill('600 000'); await pg.getByLabel('Единица').fill('₽'); await pg.getByLabel('Срок цели').fill('2027-06-01'); await pg.waitForTimeout(500); }],
    ['goal-new-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['goal-new-res', '', async () => { await go('/goals/new'); await pg.getByRole('radio', { name: /Результат по вехам/ }).click(); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['goal-edit', '', async () => { await go(`/goals/${goal('level')}/edit`); await btn(/Откуда значение/); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['ms', 'milestone', () => go(`/goals/${goal('accum')}/m/${(gm.find((m) => m.measure) || gm[0]).id}`)],
    ['ms-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['ms-new', '', () => go(`/goals/${goal('accum')}/m/new`)],
    ['ms-link', '', async () => { await btn('Привязать'); }],
    ['kb', 'kb', () => go('/kb')],
    ['kb-low', '', async () => { await go('/kb'); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['kb-quick', 'kb-tab-quick', () => go('/kb?tab=quick')],
    ['kb-notes', 'kb-tab-comments', () => go('/kb?tab=comments')],
    ['kb-find', '', async () => { await go('/kb'); await pg.getByLabel('Найти в справочнике').fill('прокси'); await pg.getByTestId('kb-search').locator('.p-li').first().waitFor(); }],
    ['art', 'article', () => go('/kb/' + art.id)],
    ['art-low', '', async () => { await go('/kb/' + art.id); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['art-sug', 'article-sheet-edit', async () => { await go('/kb/' + art.id); await btn('Посмотреть'); }],
    ['art-more', '', async () => { await go('/kb/' + art.id); await btn('Ещё действия'); }],
    ['art-link', '', async () => { await btn('Привязать к задаче или шаблону'); }],
    ['art-del', '', async () => { await go('/kb/' + art.id); await btn('Ещё действия'); await btn('Удалить статью'); }],
    ['art-edit', 'article-edit', () => go(`/kb/${art.id}/edit`)],
    ['art-edit-low', '', async () => { await btn('Как оформить текст'); await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['art-edit-view', '', async () => { await go(`/kb/${art.id}/edit`); await btn('Просмотр'); }],
    ['art-edit-opt', 'article-edit-sheet-opt', async () => { await go(`/kb/${art.id}/edit`); await btn('Вид и раздел'); }],
    ['art-edit-sec', '', async () => { await btn(/^Раздел:/); }],
    ['art-edit-back', '', async () => { await go(`/kb/${art.id}/edit`); await pg.getByLabel('Название статьи').fill('Регистрация через SIM-карту'); await pg.reload(); await pg.waitForLoadState('networkidle'); }],
    ['art-edit-leave', '', async () => { await btn('Закрыть'); }],
    ['art-new', '', async () => { await pg.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('th-draft')).forEach((k) => localStorage.removeItem(k))); await go('/kb/new'); await pg.getByLabel('Название статьи').fill('Проверка прокси'); }],
    ['art-cmp', 'compare', () => go(`/kb/${art.id}/compare`)],
    ['art-cmp-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['art-cmp-pick', '', async () => { await go(`/kb/${art.id}/compare`); await btn(/^Было/); }],
    ['set', 'settings', () => go('/settings')],
    ['set-day', '', () => go('/settings/day')],
    ['set-day-time', '', async () => { await btn(/^Утро/); }],
    ['set-digests', 'settings-sec-tab-digests', () => go('/settings/digests')],
    ['set-reminders', '', () => go('/settings/reminders')],
    ['set-hermes', '', () => go('/settings/hermes')],
    ['set-login', 'settings-sec-tab-login', async () => { await pg.route('**/api/auth/devices', (r) => r.fulfill({ json: AUTH })); await go('/settings/login'); }],
    ['set-login-pw', '', async () => { await btn('Сменить'); }],
    ['set-backup', 'settings-sec-tab-backup', () => go('/settings/backup')],
    ['set-conn', '', () => go('/settings/conn')],
    ['set-tg', 'telegram', () => go('/settings/telegram')],
    ['jour', 'journal', () => go('/journal')],
    ['jour-find', '', async () => { await btn('Фильтр'); }],
    ['chains', 'chains', () => go('/chains')],
    ['chains-mk', 'chains-sheet-mk', async () => { await go('/chains'); await btn('Цепочка'); await pg.getByRole('dialog').getByRole('checkbox').nth(0).click(); await pg.getByRole('dialog').getByRole('checkbox').nth(2).click(); }],
    ['chains-arch', '', () => go('/chains?tab=arch')],
    ['chain', 'chain', () => go('/chains/' + chain.id)],
    ['chain-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['chain-more', '', async () => { await go('/chains/' + chain.id); await btn('Ещё действия'); }],
    ['chain-add', '', async () => { await btn('Добавить задачу в цепочку'); }],
    ['tpls', 'templates', () => go('/templates')],
    ['tpls-type', '', () => go('/types')],
    ['tpls-new', '', async () => { await go('/templates'); await btn('Шаблон'); }],
    ['tpls-ask', '', async () => { await go('/templates'); await btn('Описать Гермесу'); }],
    ['tpl-page', 'template', () => go('/templates/' + tpl.id)],
    ['tpl-page-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['tpl-step', 'template-sheet-step', async () => { await go('/templates/' + tpl.id); await pg.locator('.p-vl li').nth(3).locator('button.t').click(); }],
    ['tpl-step-low', '', async () => { await go('/templates/' + tpl.id); await pg.locator('.p-vl li').nth(3).locator('button.t').click(); await btn(/^Сколько дней/); }],
    ['tpl-run', 'template-sheet-run', async () => { await go('/templates/' + tpl.id); await btn('Запустить на дату'); }],
    ['tpl-more', '', async () => { await go('/templates/' + tpl.id); await btn('Ещё действия'); }],
    ['type', 'type', () => go('/types/' + type.id)],
    ['type-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['type-prop', '', async () => { await go('/types/' + type.id); await btn('Изменить название, оценку и часть дня'); }],
    ['type-item', '', async () => { await go('/types/' + type.id); await pg.locator('main .p-li, main .p-it').first().click(); }],
    ['reg', 'registry', () => go(acc)],
    ['reg-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['reg-dots', 'registry-sheet-more', async () => { await go(acc); await btn('Действия с реестром'); }],
    ['reg-flt', 'registry-sheet-fl', async () => { await go(acc); await btn('Фильтр'); await pg.getByRole('dialog').getByRole('button', { name: 'прогрев', exact: true }).click(); await quiet(); }],
    ['reg-flt-on', '', async () => { await pg.getByRole('dialog').getByRole('button', { name: /^Показать/ }).click(); }],
    ['reg-add', 'registry-sheet-add', async () => { await go(acc); await btn('Запись'); }],
    ['reg-sel', 'registry-select', async () => { await go(acc + '?pick=1'); for (const i of [0, 1, 3]) await pg.locator('.p-li.p-sel').nth(i).click(); }],
    ['reg-sel-st', '', async () => { await pg.locator('.p-foot .btn').first().click(); }],
    ['reg-brd', 'board', () => go(acc + '/board')],
    ['reg-brd-mv', '', async () => { await btn(/^Перенести/); }],
    ['reg-prx', '', () => go('/r/' + reg('Прокси'))],
    ['rec', 'record', () => go(`${acc}?rec=${row.id}`)],
    ['rec-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['rec-st', 'record-sheet-st', async () => { await go(`${acc}?rec=${row.id}`); await btn(/^Сменить/); }],
    ['rec-ed', '', async () => { await go(`${acc}?rec=${row.id}`); await btn('Изменить'); }],
    ['fld', 'fields', () => go(acc + '/fields')],
    ['fld-new', 'fields-sheet-new', async () => { await go(acc + '/fields'); await pg.getByRole('button', { name: 'Поле', exact: true }).click(); await pg.getByLabel('Название').fill('Продлить до'); await btn(/^Тип поля/); await btn(/^Дата с напоминанием/); }],
    ['fld-st', '', async () => { await go(acc + '/fields'); await pg.locator('.p-fld .p-x', { hasText: 'список-статус' }).first().click(); }],
    ['imp', 'import', async () => { await go(acc + '/import'); await btn('Файл'); await pg.locator('input[type=file]').setInputFiles({ name: 'accounts-december.csv', mimeType: 'text/csv', buffer: Buffer.from('login;proxy;status;color' + String.fromCharCode(10) + Array.from({ length: 20 }, (_, i) => `mp-ru-${141 + i};px-ru-1${i % 5};прогрев;`).join(String.fromCharCode(10))) }); await pg.getByText('Куда загрузить', { exact: true }).waitFor(); }],
    ['imp-paste', '', async () => { await go(acc + '/import'); await btn('Вставить список'); }],
    ['crt', 'registry-new', () => go('/registries/new')],
    ['crt-low', '', async () => { await pg.evaluate(() => window.scrollTo(0, 9999)); }],
    ['offline', 'day-state-offline', async () => { await go('/'); await ctx.setOffline(true); await pg.getByRole('button', { name: /Отметить готовой/ }).first().click(); await pg.getByText('Нет связи', { exact: true }).waitFor(); }, () => ctx.setOffline(false)],
    ['strip', 'status', async () => { await go('/'); await j('/api/hermes/events', { events: [{ type: 'start', job: 'tg1', source: 'telegram', title: 'собери мне день' }] }, HUB, { authorization: 'Bearer e2e' }).catch((e) => console.log(String(e))); await quiet(); }],
  ];

  const list = NEW.filter(([n]) => only.split(',').some((x) => n.startsWith(x)));
  const done = [];
  for (const [name, mock, steps, after] of list) {
    try {
      await steps();
      await quiet();
      await pg.screenshot({ path: path.join(out, `${name}-${theme}.png`) });
      const wide = await pg.evaluate(() => {
        const inner = (e) => { for (let x = e.parentElement; x && !x.matches('.p-app,body'); x = x.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(x).overflowX)) return true; return false; };
        return Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll('.p-app *,.p-sheet *')].filter((e) => e.getClientRects().length && !inner(e)).map((e) => Math.round(e.getBoundingClientRect().right)));
      });
      done.push([name, mock]);
      console.log(`${name}${wide > 391 ? ` · шире экрана: ${wide}` : ''}${errs.length ? ' · ' + [...new Set(errs.splice(0))].join(' | ') : ''}`);
    } catch (e) { console.log(`${name}: НЕ СНЯТ — ${String(e.message).split('\n')[0]}`); errs.splice(0); }
    await after?.();
  }

  // листы: по 4 колонки; у экрана с макетом — макет слева, приложение справа
  const cells = done.flatMap(([n, m]) => {
    const mf = m && path.join(root, 'build', 'tmp', 'phone', `${m}-${theme}.png`);
    return [...(mf && fs.existsSync(mf) ? [[`макет ${m}`, mf]] : []), [n, path.join(out, `${n}-${theme}.png`)]];
  });
  for (const f of fs.readdirSync(out).filter((f) => f.startsWith(`list-${theme}-${only}`))) fs.unlinkSync(path.join(out, f));
  const per = 4;
  const sheet = await br.newPage({ viewport: { width: per * 402 + 12, height: 836 } });
  let n = 0;
  for (let i = 0; i < cells.length; i += per) {
    const part4 = cells.slice(i, i + per);
    await sheet.setContent(`<body style="margin:0;background:#888;font:600 15px sans-serif;display:flex;align-items:flex-start;gap:12px;padding:0 12px 6px">${part4.map(([t, f]) => `<div><div style="height:30px;line-height:30px;color:#fff">${t}</div><img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}"></div>`).join('')}</body>`);
    await sheet.screenshot({ path: path.join(out, `list-${theme}-${only}${String(++n).padStart(2, '0')}.png`), fullPage: true });
  }
  console.log('листов:', n, '→', out);
} finally {
  await br?.close();
  for (const k of kids) k.kill();
  probe.close();
  await new Promise((r) => setTimeout(r, 400));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
