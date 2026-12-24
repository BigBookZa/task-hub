// G8: рабочий Task Hub на этом ПК (E:\TaskHub, 8780) обновлён и закрыт снаружи.
// Сверяет: ответ, чужое имя сервера — 400, заголовки безопасности, чужая страница не пишет, данных не меньше, чем было
// до обновления (logs/deploy-counts.json пишет build/deploy-local.mjs), права папки и .env без «Пользователей»,
// «Прошедших проверку» и «Все». Ничего не меняет. Печатает LOCAL OK.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";

const DEST = process.argv[2] || "E:/TaskHub";
const env = Object.fromEntries(readFileSync(join(DEST, ".env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const PORT = Number(env.TASKHUB_PORT || 8780);
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) failed++; };

function raw(method, path, headers = {}, body = null) {
  return new Promise((res) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = request({ host: "127.0.0.1", port: PORT, method, path, setHost: false,
      headers: { host: `127.0.0.1:${PORT}`, ...(data ? { "content-type": "application/json", "content-length": data.length } : {}), ...headers } },
    (resp) => { const ch = []; resp.on("data", (c) => ch.push(c)); resp.on("end", () => res({ status: resp.statusCode, headers: resp.headers, text: Buffer.concat(ch).toString() })); });
    r.on("error", (e) => res({ status: 0, headers: {}, text: String(e) }));
    if (data) r.write(data);
    r.end();
  });
}

const health = await raw("GET", "/api/health");
ok(health.status === 200, `Task Hub отвечает на 127.0.0.1:${PORT}`);
// версия работающего Task Hub — та же, что в VERSION исходников (без этого гейт проходил и на старой версии)
const want = readFileSync(join(process.cwd(), "VERSION"), "utf8").trim();
const meta = JSON.parse((await raw("GET", "/api/meta")).text || "{}");
ok(meta.version === want, `версия ${meta.version}, ждали ${want}`);
ok((await raw("GET", "/api/health", { host: "evil.example" })).status === 400, "чужое имя сервера — 400 (DNS rebinding)");
ok((await raw("GET", "/", { host: "localhost:" + PORT })).status === 200, "положительный контроль: localhost — 200");
const h = (await raw("GET", "/")).headers;
ok(/frame-ancestors 'none'/.test(h["content-security-policy"] || "") && h["x-content-type-options"] === "nosniff", "CSP с frame-ancestors 'none' и nosniff");
// чужая страница: запрос с неверным телом — защита отвечает раньше обработчика, данные не меняются
ok((await raw("POST", "/api/tasks", { origin: "https://evil.example" }, { title: "" })).status === 403, "POST с чужой страницы — 403");
ok((await raw("POST", "/api/tasks", { origin: `http://127.0.0.1:${PORT}` }, { title: "" })).status === 400, "положительный контроль: своя страница доходит до проверки полей (400 за пустое название)");
const st = JSON.parse((await raw("GET", "/api/auth/status")).text || "{}");
ok(st.required === false && st.configured === false, "вход по паролю на этом ПК не включён (как и было), Task Hub только на 127.0.0.1");

// данные
const PY = join(process.cwd(), "backend", ".venv", "Scripts", "python.exe");
const COUNT = "import json,sqlite3,sys;c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True);" +
  "h={r[0] for r in c.execute(\"select name from sqlite_master where type='table'\")};" +
  "print(json.dumps({t:(c.execute('select count(*) from '+t).fetchone()[0] if t in h else 0) for t in ('task','goal','kb_article','record')}))";
const now = JSON.parse(spawnSync(PY, ["-c", COUNT, env.TASKHUB_DB], { encoding: "utf8" }).stdout || "{}");
const beforeFile = join(DEST, "logs", "deploy-counts.json");
if (!existsSync(beforeFile)) ok(false, "нет logs/deploy-counts.json — обновление ещё не делалось");
else {
  const before = JSON.parse(readFileSync(beforeFile, "utf8"));
  const lost = Object.keys(before.counts).filter((k) => (now[k] ?? -1) < before.counts[k]);
  ok(lost.length === 0, `данные на месте: до обновления ${JSON.stringify(before.counts)}, сейчас ${JSON.stringify(now)}`);
}

// права: SID «Пользователи» S-1-5-32-545, «Прошедшие проверку» S-1-5-11, «Все» S-1-1-0
const ps = (p) => spawnSync("powershell", ["-NoProfile", "-Command",
  `(Get-Acl -LiteralPath '${p}').Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }`],
{ encoding: "utf8" }).stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
for (const p of [DEST, join(DEST, ".env"), join(DEST, "data")]) {
  const sids = ps(p);
  const open = sids.filter((s) => ["S-1-5-32-545", "S-1-5-11", "S-1-1-0"].includes(s));
  ok(sids.length > 0 && open.length === 0 && sids.includes("S-1-5-18"), `права ${p}: ${sids.length} записей, без Users/Authenticated Users/Everyone`);
}

if (failed) { console.log(`не прошло: ${failed}`); process.exit(1); }
console.log("LOCAL OK");
