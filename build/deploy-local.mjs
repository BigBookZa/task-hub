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
const env = Object.fromEntries(readFileSync(envFile, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const base = `http://${env.TASKHUB_HOST}:${env.TASKHUB_PORT}`;

// ---------- остановить, если работает ----------
const pidFile = join(DEST, "taskhub.pid");
if (existsSync(pidFile)) {
  const pid = readFileSync(pidFile, "utf8").trim();
  spawnSync("taskkill", ["/F", "/T", "/PID", pid], { stdio: "ignore" });
  rmSync(pidFile, { force: true });
  step(`остановлен прежний процесс ${pid}`);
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
