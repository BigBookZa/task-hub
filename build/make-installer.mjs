// Сборка установочника Task Hub: node build/make-installer.mjs → dist/TaskHub-Setup-<VERSION>.exe.
// Вся работа — в build/make_installer.py (Python справляется с кириллицей в именах файлов стадии); здесь запуск
// интерпретатором из backend/.venv и проверка итогового слова.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const r = spawnSync(PY, [join(ROOT, "build", "make_installer.py"), ...process.argv.slice(2)], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, PYTHONIOENCODING: "utf-8" }, timeout: 1_200_000 });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
if (r.status !== 0 || !/^INSTALLER OK$/m.test(r.stdout || "")) {
  console.log("INSTALLER FAIL");
  process.exit(1);
}
