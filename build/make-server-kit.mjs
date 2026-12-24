// Комплект Task Hub для Linux-сервера: node build/make-server-kit.mjs [--verify] → dist/taskhub-server-<VERSION>.tar.gz.
// Сборка интерфейса (кроме --verify), затем build/make_server_kit.py интерпретатором backend/.venv; итоговое слово KIT OK.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const args = process.argv.slice(2);
function run(cmd, a, word) {
  const r = spawnSync(cmd, a, { cwd: ROOT, encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" }, timeout: 900_000 });
  process.stdout.write(r.stdout || "");
  process.stderr.write(r.stderr || "");
  return r.status === 0 && new RegExp(`^${word}`, "m").test(r.stdout || "");
}
if (!args.includes("--verify") && !run(process.execPath, [join(ROOT, "build", "run.mjs"), "frontend-build"], "FRONTEND BUILD OK")) {
  console.log("KIT FAIL");
  process.exit(1);
}
if (!run(PY, [join(ROOT, "build", "make_server_kit.py"), ...args], "KIT OK")) {
  console.log("KIT FAIL");
  process.exit(1);
}
