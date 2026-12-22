// Временная база для прогона Playwright. Конфиг читается и в каждом рабочем процессе, поэтому папки копятся:
// перед созданием новой убрать свои старые (старше 6 часов — чужой идущий прогон не задеть).
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function tmpDb(prefix: string, file: string): string {
  const root = tmpdir();
  const old = Date.now() - 6 * 3600_000;
  for (const n of readdirSync(root)) {
    if (!n.startsWith(prefix)) continue;
    const p = join(root, n);
    try { if (statSync(p).mtimeMs < old) rmSync(p, { recursive: true, force: true }); } catch { /* занята — в следующий раз */ }
  }
  return join(mkdtempSync(join(root, prefix)), file);
}
