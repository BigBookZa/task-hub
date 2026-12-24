// Развернуть или обновить рабочий Task Hub на этом ПК: node build/deploy-local.mjs [папка=E:/TaskHub]
//
// <папка>/app       — код бэкенда, собранный фронтенд (app/static) и своё окружение Python (app/.venv)
// <папка>/data      — рабочая база (стартует пустой), скриншоты справочника (data/files) и копии перед каждым обновлением (data/backups)
// <папка>/logs      — журнал сервиса
// <папка>/.env      — порт, токен MCP и пути; создаётся один раз, токен случайный, в git не попадает
// <папка>/run.py    — запуск uvicorn с настройками из .env; start.vbs — запуск без окна (он же в «Автозагрузке»)
// <папка>/hermes-plugin/taskhub-status — плагин строки состояния для Hermes
//
// Повторный запуск: остановить сервис → копия базы → новый код → зависимости → запуск → проверка /api/health.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEST = resolve(process.argv[2] || "E:/TaskHub");
const APP = join(DEST, "app");
const t0 = Date.now();
const step = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)} с] ${s}`);
const fail = (s) => { console.error("DEPLOY FAIL: " + s); process.exit(1); };

// ---------- .env ----------
mkdirSync(join(DEST, "data", "backups"), { recursive: true });
mkdirSync(join(DEST, "logs"), { recursive: true });
const envFile = join(DEST, ".env");
if (!existsSync(envFile)) {
  writeFileSync(envFile, [
    "# Рабочий Task Hub на этом ПК. Токен MCP — тот же, что у Hermes в его .env (TASKHUB_MCP_TOKEN).",
    "TASKHUB_PORT=8780",
    "TASKHUB_HOST=127.0.0.1",
    `TASKHUB_MCP_TOKEN=${randomBytes(24).toString("hex")}`,
    `TASKHUB_DB=${join(DEST, "data", "taskhub.sqlite3").replace(/\\/g, "/")}`,
    `TASKHUB_STATIC=${join(APP, "static").replace(/\\/g, "/")}`,
    "TASKHUB_TZ=Asia/Yekaterinburg",
    "# Остановка дел Гермеса: адрес и ключ API-сервера Hermes (пока API-сервер Hermes выключен)",
    "TASKHUB_HERMES_URL=",
    "TASKHUB_HERMES_KEY=",
    "",
  ].join("\n"));
  step("создан .env с новым токеном MCP");
}
// служебный токен команд (проверка профиля и т. п.), когда включён вход по паролю; токен скриптов /api/ext/records
// здесь не добавляется — скрипты этого ПК по-прежнему ходят с токеном MCP
if (!/^TASKHUB_ADMIN_TOKEN=/m.test(readFileSync(envFile, "utf8"))) {
  const t = readFileSync(envFile, "utf8").replace(/\s*$/, "\n");
  writeFileSync(envFile, t + "# служебный токен команд установки, когда включён вход по паролю\n" +
    `TASKHUB_ADMIN_TOKEN=${randomBytes(24).toString("hex")}\n`);
  step("в .env добавлен служебный токен TASKHUB_ADMIN_TOKEN");
}
// ключ шифрования ключей сервисов (балансы, 1.8.0): 32 байта base64url; смена — ключи сервисов вводить заново
if (!/^TASKHUB_SECRET_KEY=/m.test(readFileSync(envFile, "utf8"))) {
  const t = readFileSync(envFile, "utf8").replace(/\s*$/, "\n");
  writeFileSync(envFile, t + "# ключ шифрования ключей сервисов (карточка записи «Оплат», блок «Баланс»)\n" +
    `TASKHUB_SECRET_KEY=${randomBytes(32).toString("base64url")}\n`);
  step("в .env добавлен ключ шифрования ключей сервисов TASKHUB_SECRET_KEY");
}
const env = Object.fromEntries(readFileSync(envFile, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const base = `http://${env.TASKHUB_HOST}:${env.TASKHUB_PORT}`;

// ---------- права папки: только администраторы, SYSTEM и этот пользователь ----------
// Папка на диске E: наследует от диска «Прошедшие проверку: изменение» — другой пользователь Windows прочитал бы
// .env с токенами. Наследование снимается у корня (вложенное наследует от него); хозяин папки — этот пользователь,
// права администратора не нужны.
const WHOAMI = join(process.env.SystemRoot || "C:/Windows", "System32", "whoami.exe"); // не whoami из Git Bash
const sid = (spawnSync(WHOAMI, ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" }).stdout.match(/S-1-[0-9-]+/) || [])[0];
if (!sid) fail("не узнать SID пользователя");
const acl = spawnSync("icacls", [DEST, "/inheritance:r", "/grant:r", "*S-1-5-32-544:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F",
  `*${sid}:(OI)(CI)F`, "/C", "/Q"], { encoding: "utf8" });
if (acl.status !== 0) fail("права папки: " + (acl.stdout + acl.stderr).slice(-500));
step("права папки: администраторы, SYSTEM и текущий пользователь, без наследования от диска");

// ---------- сколько данных было (G8 сверяет после обновления) ----------
const PYS = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const COUNT = "import json,sqlite3,sys;c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True);" +
  "h={r[0] for r in c.execute(\"select name from sqlite_master where type='table'\")};" +
  "print(json.dumps({t:(c.execute('select count(*) from '+t).fetchone()[0] if t in h else 0) for t in ('task','goal','kb_article','record')}))";
if (existsSync(env.TASKHUB_DB)) {
  const c = spawnSync(PYS, ["-c", COUNT, env.TASKHUB_DB.replace(/\\/g, "/")], { encoding: "utf8" });
  if (c.status !== 0) fail("подсчёт данных: " + c.stderr);
  writeFileSync(join(DEST, "logs", "deploy-counts.json"), JSON.stringify({ at: new Date().toISOString(), counts: JSON.parse(c.stdout) }));
  step("данные до обновления: " + c.stdout.trim());
}

// ---------- остановить, если работает (только свой python из этой папки) ----------
const pidFile = join(DEST, "taskhub.pid");
if (existsSync(pidFile)) {
  const pid = readFileSync(pidFile, "utf8").trim();
  // путь процесса — общий интерпретатор uv, поэтому сверяется командная строка: в ней run.py этой папки
  const path = /^\d+$/.test(pid) ? spawnSync("powershell", ["-NoProfile", "-Command",
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`],
    { encoding: "utf8" }).stdout.trim().toLowerCase() : "";
  if (path && path.includes(join(DEST, "run.py").toLowerCase())) {
    spawnSync("taskkill", ["/F", "/T", "/PID", pid], { stdio: "ignore" });
    step(`остановлен прежний процесс ${pid}`);
  } else {
    step(`процесс ${pid} из taskhub.pid — не Task Hub этой папки (${path || "его нет"}), не трогаю`);
  }
  rmSync(pidFile, { force: true });
}

// ---------- копия базы ----------
const db = env.TASKHUB_DB;
if (existsSync(db)) {
  const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  copyFileSync(db, join(DEST, "data", "backups", `taskhub-${stamp}.sqlite3`));
  step("копия базы перед обновлением");
  // скриншоты справочника лежат рядом с базой, в data/files; копия — вместе с базой
  const files = join(dirname(db), "files");
  mkdirSync(files, { recursive: true });
  cpSync(files, join(DEST, "data", "backups", `files-${stamp}`), { recursive: true });
  step("копия скриншотов справочника (data/files)");
}

// ---------- фронтенд ----------
step("сборка фронтенда");
const b = spawnSync("npm", ["run", "build"], { cwd: join(ROOT, "frontend"), shell: true, encoding: "utf8" });
if (b.status !== 0) fail("сборка фронтенда:\n" + (b.stdout + b.stderr).slice(-2000));

// ---------- код ----------
rmSync(join(APP, "taskhub"), { recursive: true, force: true });
rmSync(join(APP, "static"), { recursive: true, force: true });
mkdirSync(APP, { recursive: true });
cpSync(join(ROOT, "backend", "taskhub"), join(APP, "taskhub"), { recursive: true, filter: (s) => !s.includes("__pycache__") });
for (const f of ["pyproject.toml", "uv.lock"]) copyFileSync(join(ROOT, "backend", f), join(APP, f));
copyFileSync(join(ROOT, "VERSION"), join(APP, "VERSION")); // версия в /api/meta (иначе «разработка»)
cpSync(join(ROOT, "frontend", "dist"), join(APP, "static"), { recursive: true });
rmSync(join(DEST, "hermes-plugin"), { recursive: true, force: true });
cpSync(join(ROOT, "hermes-plugin"), join(DEST, "hermes-plugin"), { recursive: true, filter: (s) => !s.includes("__pycache__") });
step("код скопирован");

// ---------- зависимости ----------
const uv = spawnSync("uv", ["sync", "--frozen", "--no-dev", "--project", APP], { encoding: "utf8", shell: true });
if (uv.status !== 0) fail("uv sync:\n" + (uv.stdout + uv.stderr).slice(-2000));
step("окружение Python готово");

// ---------- запуск ----------
writeFileSync(join(DEST, "run.py"), `"""Запуск рабочего Task Hub: настройки из .env рядом, журнал в logs/taskhub.log, pid в taskhub.pid."""
import logging, os, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
for line in (HERE / ".env").read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.lstrip().startswith("#"):
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())
os.environ.setdefault("PYTHONIOENCODING", "utf-8")
sys.path.insert(0, str(HERE / "app"))
(HERE / "taskhub.pid").write_text(str(os.getpid()))
log = HERE / "logs" / "taskhub.log"
logging.basicConfig(filename=log, level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s", encoding="utf-8")
import uvicorn  # noqa: E402

uvicorn.run("taskhub.app:create_app", factory=True, host=os.environ.get("TASKHUB_HOST", "127.0.0.1"),
            port=int(os.environ.get("TASKHUB_PORT", "8780")), log_config=None, access_log=False)
`);
const pyw = join(APP, ".venv", "Scripts", "pythonw.exe");
writeFileSync(join(DEST, "start.vbs"),
  `' Запуск Task Hub без окна (лежит и в «Автозагрузке» Windows)\r\nCreateObject("WScript.Shell").Run """${pyw}"" ""${join(DEST, "run.py")}""", 0, False\r\n`, "utf16le");
// UTF-16 с BOM — так wscript понимает кириллицу в путях
writeFileSync(join(DEST, "start.vbs"), Buffer.concat([Buffer.from([0xff, 0xfe]), readFileSync(join(DEST, "start.vbs"))]));
const startup = join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
copyFileSync(join(DEST, "start.vbs"), join(startup, "TaskHub.vbs"));
step("автозапуск: " + join(startup, "TaskHub.vbs"));

execFileSync("wscript", [join(DEST, "start.vbs")]);
let ok = false;
for (let i = 0; i < 120 && !ok; i++) {
  await new Promise((r) => setTimeout(r, 500));
  ok = await fetch(base + "/api/health").then((r) => r.ok).catch(() => false);
}
if (!ok) fail("сервис не ответил на " + base + "/api/health — смотрите " + join(DEST, "logs", "taskhub.log"));
const meta = await (await fetch(base + "/api/meta")).json();
step(`работает: ${base} · инструментов MCP ${meta.mcp.tools} · токен ${meta.mcp.token_set ? "задан" : "НЕ задан"} · pid ${readFileSync(pidFile, "utf8").trim()}`);
console.log("DEPLOY OK");
