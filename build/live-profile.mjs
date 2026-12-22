// G13 этапа 6: живая проверка профиля taskhub. Вся работа — в installer/live_profile.py (клиент Hermes из Task Hub;
// тот же файл ставится на рабочую машину); здесь только запуск интерпретатором из backend/.venv и проверка итогового слова.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const r = spawnSync(PY, [join(ROOT, "installer", "live_profile.py")], { cwd: ROOT, encoding: "utf8",
  env: { ...process.env, PYTHONIOENCODING: "utf-8" }, timeout: 600_000 });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
if (r.status !== 0 || !/^LIVE PROFILE OK$/m.test(r.stdout || "")) {
  console.log("LIVE PROFILE FAIL");
  process.exit(1);
}
