// Снимки макетов этапа 5: node build/shoot-kb5.mjs  (нужен сервер mockups на 127.0.0.1:8765)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const L = 'C:/Users/Петров/.claude/skills/impeccable/scripts/impeccable';
const out = path.join(root, '.impeccable', 'review', 'kb5');
fs.mkdirSync(out, { recursive: true });
const pages = ['kb-edit', 'kb-compare'];
const views = [['1440x900', 'light'], ['1366x768', 'light'], ['1440x900', 'dark']];
for (const p of pages) for (const [vp, th] of views) for (const st of ['data', 'empty']) {
  const tmp = path.join(out, '_tmp');
  fs.rmSync(tmp, { recursive: true, force: true });
  const url = `http://127.0.0.1:8765/${p}.html?theme=${th}&state=${st}`;
  execFileSync('sh', [L, 'shot', url, '--viewport', vp, '--out', tmp], { stdio: 'pipe' });
  const png = fs.readdirSync(tmp).find((f) => f.endsWith('.png'));
  const name = `${p}-${vp.split('x')[0]}-${th}-${st}.png`;
  fs.copyFileSync(path.join(tmp, png), path.join(out, name));
  console.log('shot', name);
}
fs.rmSync(path.join(out, '_tmp'), { recursive: true, force: true });
