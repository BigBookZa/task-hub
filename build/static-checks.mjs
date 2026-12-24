// G7: в исходниках нет того, что аудит безопасности 22.12.2026 нашёл (каждая проверка — с положительным контролем
// на слове, которое должно быть). Печатает STATIC OK только если всё сошлось.
// node build/static-checks.mjs
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) failed++; };

// 1. набор web у профиля taskhub
const ctl = read("installer/taskhub_ctl.py");
const toolsLine = (ctl.match(/^TOOLSETS = "(\[[^\]]*\])"/m) || [])[1] || "";
ok(toolsLine === "[taskhub, memory, session_search]", `taskhub_ctl: TOOLSETS = ${toolsLine || "не найден"}`);
ok(!/session_search, web/.test(ctl), "taskhub_ctl: нигде нет «session_search, web»");
ok(/platform_toolsets\.cron/.test(ctl), "taskhub_ctl: наборы для заданий по расписанию (cron) заданы");
const instr = read("hermes-profile/Инструкция.md");
ok(!/session_search, web/.test(instr) && /platform_toolsets\.api_server "\[taskhub, memory, session_search\]"/.test(instr),
  "Инструкция.md: наборы без web");
const live = read("installer/live_profile.py");
ok(/sorted\(\["taskhub", "memory", "session_search"\]\)/.test(live), "live_profile.py ждёт наборы без web");

// 2. права папки установки
const iss = read("installer/TaskHub.iss");
ok(!/users-modify/i.test(iss), "TaskHub.iss: нет users-modify");
ok(/Ctl\('secure'/.test(iss), "TaskHub.iss: после настройки вызывается «secure»");
ok(/"\/inheritance:r"/.test(ctl) && /"\/reset", "\/T"/.test(ctl), "taskhub_ctl secure: сброс прав и снятое наследование у корня");
ok(/logs" \/ "taskhub\.pid"/.test(read("installer/run.py")), "run.py: pid в logs (корень только для чтения)");
ok(/def our_process/.test(ctl) && /if our_process\(pid\)/.test(ctl), "stop убивает только свой python из папки установки");

// 3. секрет webhook не в командной строке
ok(!/"--secret"/.test(ctl), "taskhub_ctl: нет --secret в вызове hermes");
ok(/def route_secret/.test(ctl), "taskhub_ctl: секрет маршрута берётся из webhook_subscriptions.json");
const hc = read("build/hermes-connect.mjs");
ok(!/"--secret"/.test(hc) && /webhook_subscriptions\.json/.test(hc), "hermes-connect.mjs: нет --secret, секрет из хранилища Гермеса");

// 4. копии .env не копятся
ok(/prune\(APP \/ "data" \/ "backups", "env\.before-hermes-\*"\)/.test(ctl), "старые копии .env удаляются (остаются последние 3)");

// 5. зависимости установочника — с sha256, pyyaml в uv.lock
const mk = read("build/make_installer.py");
ok(/"--require-hashes"/.test(mk) && !/--no-hashes/.test(mk) && !/pyyaml>=/.test(mk), "make_installer: --require-hashes, без --no-hashes");
ok(/name = "pyyaml"\nversion = "6\.0\.\d+"/.test(read("backend/uv.lock")), "pyyaml закреплён в backend/uv.lock");

// 6. .gitignore
const gi = read(".gitignore");
ok(/^taskhub-data-\*\.zip$/m.test(gi) && /^env\.before-\*$/m.test(gi), ".gitignore: файлы переноса и копии .env");
const tracked = spawnSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n");
ok(tracked.length > 50 && !tracked.some((f) => /taskhub-data-.*\.zip$|(^|\/)\.env$|env\.before-/.test(f)), `в git нет файлов переноса и .env (файлов в git: ${tracked.length})`);

// 7. распаковка файла переноса — настоящей пробой
const py = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const z = spawnSync(py, [join(ROOT, "build", "zipslip_probe.py")], { cwd: ROOT, encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
ok(z.status === 0 && /ZIPSLIP OK/.test(z.stdout), "файл переноса с «../» не выходит за data/files" + (z.status ? ": " + (z.stdout + z.stderr).trim().slice(-300) : ""));

// 8. Markdown справочника и ссылки реестров
const md = read("frontend/src/components/md.tsx");
ok(/const FILE = /.test(md) && !/\(https\?:\)\?\\\/\\\//.test(md), "md.tsx: картинки только свои (files/…)");
ok(/rel="noopener noreferrer"/.test(md) && /safeHref/.test(md), "md.tsx: внешние ссылки только http(s) с noopener");

if (failed) {
  console.log(`не прошло: ${failed}`);
  process.exit(1);
}
console.log("STATIC OK");
