// Испытание установочника на этом ПК: node build/test-installer.mjs — один запрос прав администратора (UAC),
// установка в E:/TaskHub-installtest на порт 8791, обновление, проверка, удаление, уборка. Рабочий E:/TaskHub не трогается.
// node build/test-installer.mjs --verify — сверить сохранённый результат с текущей сборкой (sha256 .exe).
// Вся работа — в build/test_installer.py.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const SCRIPT = join(ROOT, "build", "test_installer.py");
const env = { ...process.env, PYTHONIOENCODING: "utf-8" };

if (!process.argv.includes("--verify")) {
  const log = join(ROOT, "build", "installer", "test-run.log");
  // окно администратора отдельное и не наследует переменные окружения: кодировку задаём в cmd, вывод — в файл
  const cmd = `/c set PYTHONIOENCODING=utf-8&& "${PY}" "${SCRIPT}" > "${log}" 2>&1`;
  const ps = `$p = Start-Process -FilePath cmd.exe -ArgumentList '${cmd}' -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode`;
  const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", ps], { encoding: "utf8", env });
  if (existsSync(log)) process.stdout.write(readFileSync(log, "utf8"));
  if (r.status !== 0) process.stdout.write((r.stdout || "") + (r.stderr || ""));
}
const v = spawnSync(PY, [SCRIPT, "--verify"], { encoding: "utf8", env });
process.stdout.write(v.stdout || "");
process.stderr.write(v.stderr || "");
if (v.status !== 0 || !/^INSTALL TEST OK$/m.test(v.stdout || "")) process.exit(1);
