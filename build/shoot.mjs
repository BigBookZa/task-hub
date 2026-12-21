// Снимки макетов: node build/shoot.mjs [страница ...]  (нужен сервер mockups на 127.0.0.1:8765)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const L = 'C:/Users/Петров/.claude/skills/impeccable/scripts/impeccable';
const ALL = ['goals', 'day', 'task', 'carry', 'backlog', 'chains', 'templates', 'types', 'accounts', 'board', 'fields', 'proxies', 'payments', 'kb', 'journal', 'settings', 'telegram'];
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const out = path.join(root, '.impeccable', 'review', 'mockups');
fs.mkdirSync(out, { recursive: true });
for (const p of pages) {
  for (const th of ['light', 'dark']) for (const st of ['data', 'empty']) {
    const tmp = path.join(out, '_tmp');
    fs.rmSync(tmp, { recursive: true, force: true });
    const url = `http://127.0.0.1:8765/${p}.html?theme=${th}&state=${st}`;
    execFileSync('sh', [L, 'shot', url, '--viewport', '1440x900', '--out', tmp], { stdio: 'pipe' });
    const png = fs.readdirSync(tmp).find((f) => f.endsWith('.png'));
    fs.copyFileSync(path.join(tmp, png), path.join(out, `${p}-${th}-${st}.png`));
    console.log('shot', p, th, st);
  }
}
fs.rmSync(path.join(out, '_tmp'), { recursive: true, force: true });
