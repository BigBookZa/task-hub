// Файл переноса данных с этого ПК на рабочую машину: база Task Hub и скриншоты справочника из E:/TaskHub.
// База открывается только на чтение (sqlite backup), E:/TaskHub не меняется. Логика — в installer/taskhub_ctl.py export,
// тот же код стоит на рабочей машине.
//   node build/export-data.mjs [--check] [папка Task Hub = E:/TaskHub]
// Файл: dist/taskhub-data-<дата>.zip. В нём ваши задачи — никому не отдавать.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const check = process.argv.includes("--check");
const src = process.argv.slice(2).find((a) => !a.startsWith("--")) || "E:/TaskHub";
const d = new Date();
const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
mkdirSync(join(ROOT, "dist"), { recursive: true });
const out = join(ROOT, "dist", `taskhub-data-${day}.zip`);
const args = [join(ROOT, "installer", "taskhub_ctl.py"), "export", "--src", src, "--out", out];
if (check) args.push("--check");
const r = spawnSync(PY, args, { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
if (r.status !== 0 || (check && !/^EXPORT OK$/m.test(r.stdout || ""))) {
  console.log("EXPORT FAIL");
  process.exit(1);
}
