// G8 (1.8.6): вторая копия базы на этом ПК. Рабочие данные не меняет, печатает PC BACKUP OK только если всё сошлось:
//   1) забирающий сценарий — на поддельном сервере: целый файл принят и отмечен, битый и обрыв связи — нет, старше 14 — убраны;
//   2) задание Windows включено, прошло; папка и копия закрыты от других пользователей;
//   3) последняя копия — та же, что на сервере (sha256), и сервер об этом знает;
//   4) проба восстановления: import_data.py в пустую папку, Task Hub поднимается на этих данных и просит вход.
// node build/pc-backup-check.mjs [--local]   (--local — только п. 1, до установки на сервер)
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HERE = "E:/TaskHub-backup";
const WORK = join(ROOT, "build", "tmp", "pc-backup");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const PS = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) failed++; return !!cond; };
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const nights = (d) => (existsSync(d) ? readdirSync(d).filter((n) => /^night-\d{8}-\d{6}\.zip$/.test(n)).sort() : []);
const ps = (cmd) => spawnSync(PS, ["-NoProfile", "-NonInteractive", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${cmd}`],
  { encoding: "utf8", timeout: 60000 });
const wipe = () => { rmSync(WORK, { recursive: true, force: true }); return !existsSync(WORK); };

// 1. поддельный сервер: ssh.cmd называет копию из latest.txt, scp.cmd отдаёт payload.bin
function fake(title, { payload, latest, ssh }) {
  wipe();
  mkdirSync(WORK, { recursive: true });
  const f = (n) => join(WORK, n);
  copyFileSync(join(ROOT, "deploy/pc/backup-pull.ps1"), f("backup-pull.ps1"));
  writeFileSync(f("latest.txt"), latest + "\r\n");
  writeFileSync(f("payload.bin"), payload);
  writeFileSync(f("ssh.cmd"), ssh || '@echo ** WARNING: noise from ssh 1>&2\r\n@echo %* >> "%~dp0called.txt"\r\n@echo %* | "%SystemRoot%\\System32\\findstr.exe" backup-latest >nul && type "%~dp0latest.txt"\r\n@exit /b 0\r\n');
  writeFileSync(f("scp.cmd"), '@for %%a in (%*) do @set "last=%%~a"\r\n@copy /y /b "%~dp0payload.bin" "%last%" >nul\r\n');
  for (let i = 1; i <= 16; i++) writeFileSync(f(`night-202611${String(i).padStart(2, "0")}-030000.zip`), "old");
  const r = spawnSync(PS, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", f("backup-pull.ps1"), "-Pauses", "0",
    "-Ssh", f("ssh.cmd"), "-Scp", f("scp.cmd")], { encoding: "utf8", timeout: 60000 });
  const log = existsSync(f("pull.log")) ? readFileSync(f("pull.log"), "utf8").trim().split(/\r?\n/).at(-1).replace(/^\uFEFF/, "") : "";
  const called = existsSync(f("called.txt")) ? readFileSync(f("called.txt"), "utf8") : "";
  return { title, code: r.status, log, have: nights(WORK), left: readdirSync(WORK).filter((n) => n.endsWith(".part")), marked: /backup-pulled/.test(called) };
}
const NEW = "night-20261226-030000.zip";
const body = randomBytes(5000);
const good = createHash("sha256").update(body).digest("hex");
let t = fake("целый файл", { payload: body, latest: `${NEW} ${good}` });
ok(t.code === 0 && t.have.at(-1) === NEW && t.have.length === 14 && t.have[0] === "night-20261104-030000.zip" && t.marked && !t.left.length,
  `целый файл принят и отмечен на сервере, осталось ${t.have.length} последних копий — ${t.log}`);
t = fake("битый файл", { payload: body.subarray(0, 4000), latest: `${NEW} ${good}` });
ok(t.code === 1 && !t.have.includes(NEW) && t.have.length === 16 && !t.marked && !t.left.length && /sha256 не совпал/.test(t.log),
  `битый файл не принят, прежние копии целы — ${t.log}`);
t = fake("нет связи", { payload: body, latest: "", ssh: "@echo ssh: connect to host: Connection timed out 1>&2\r\n@exit /b 255\r\n" });
ok(t.code === 1 && t.have.length === 16 && !t.marked && /код 255.*timed out/.test(t.log), `обрыв связи — отказ с причиной — ${t.log}`);
ok(wipe(), "папка пробы убрана");

if (!process.argv.includes("--local")) {
  // 2. задание и права
  const q = ps(`$ErrorActionPreference='Stop'; $n='TaskHub-backup'; $i=Get-ScheduledTaskInfo $n; $t=Get-ScheduledTask $n;
    $sid={param($p) ((Get-Acl -LiteralPath $p).Access | % { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Sort-Object -Unique) -join ','};
    $z=Get-ChildItem '${HERE}' -Filter 'night-*.zip' | Sort-Object Name | Select-Object -Last 1;
    [pscustomobject]@{state="$($t.State)"; rc=$i.LastTaskResult; last=$i.LastRunTime.ToString('s'); next="$(if ($i.NextRunTime) { $i.NextRunTime.ToString('s') })";
      me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; dir=(& $sid '${HERE}'); zip=$(if ($z) { & $sid $z.FullName })} | ConvertTo-Json -Compress`);
  let s = {};
  try { s = JSON.parse(q.stdout); } catch { console.log("     " + (q.stderr || q.stdout).trim().slice(0, 300)); }
  ok(s.state === "Ready" && s.rc === 0 && !!s.next, `задание TaskHub-backup: ${s.state}, последний запуск ${s.last} — код ${s.rc}, следующий ${s.next}`);
  const only = [s.me, "S-1-5-18", "S-1-5-32-544"].sort().join(",");
  const same = (v) => (v || "").split(",").sort().join(",") === only;
  ok(same(s.dir) && same(s.zip), "папку и копию читают только этот пользователь, система и администраторы");

  // 3. та же копия, что на сервере
  const remote = spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "-o", "StrictHostKeyChecking=yes", "-o",
    "UserKnownHostsFile=E:/SP/.th_known_hosts", "-i", join(homedir(), ".ssh", "spwebpanel_deploy"), "root@203.0.113.10",
    'cd /var/lib/taskhub/backups && m="$(cat pc.txt)" && echo "$m" && sha256sum "$m" | cut -d" " -f1'], { encoding: "utf8", timeout: 60000 });
  const [mark, theirs] = (remote.stdout || "").trim().split("\n");
  const last = nights(HERE).at(-1);
  ok(last && mark === last, `последняя копия здесь — ${last}, сервер отметил ${mark || "ничего"}`);
  ok(last && sha(join(HERE, last)) === theirs, `sha256 тот же, что на сервере (${(theirs || "").slice(0, 12)}…)`);

  // 4. проба восстановления
  if (last) {
    wipe();
    mkdirSync(WORK, { recursive: true });
    const imp = spawnSync(PY, ["-I", "-X", "utf8", join(ROOT, "deploy/server/import_data.py"), join(HERE, last), WORK], { encoding: "utf8" });
    ok(/^IMPORT OK/m.test(imp.stdout), `данные вернулись: ${(imp.stdout + imp.stderr).trim().split(/\r?\n/)[0]}`);
    const token = randomBytes(24).toString("hex"), port = 8794;
    // окружение без адресов Гермеса и планировщика: проба никому ничего не пишет
    const env = { SystemRoot: process.env.SystemRoot, TEMP: WORK, TMP: WORK, PYTHONIOENCODING: "utf-8", TASKHUB_DB: join(WORK, "taskhub.sqlite3"),
      TASKHUB_SCHEDULER: "0", TASKHUB_AUTH: "required", TASKHUB_ADMIN_TOKEN: token };
    const app = spawn(PY, ["-m", "uvicorn", "taskhub.app:create_app", "--factory", "--port", String(port), "--log-level", "warning"],
      { cwd: join(ROOT, "backend"), env, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    app.stdout.on("data", (d) => (log += d));
    app.stderr.on("data", (d) => (log += d));
    const ask = async (path, auth) => { try { return await fetch(`http://127.0.0.1:${port}${path}`, { headers: auth ? { Authorization: `Bearer ${token}` } : {} }); } catch { return null; } };
    try {
      for (let i = 0; i < 100 && !(await ask("/api/health")); i++) await new Promise((r) => setTimeout(r, 200));
      const day = await ask("/api/day", true), closed = await ask("/api/day"), who = await ask("/api/auth/status");
      ok(day?.status === 200 && closed?.status === 401, `Task Hub работает на данных из копии: «Мой день» — ${day?.status}, без входа — ${closed?.status}`);
      ok((await who?.json())?.configured === true, "вход из копии на месте: пароль задан");
    } finally {
      const gone = new Promise((r) => app.once("exit", r));
      app.kill();
      await gone;
    }
    if (failed) console.log(log.slice(-800));
    let clean = false;
    for (let i = 0; i < 20 && !clean; i++) { try { clean = wipe(); } catch { await new Promise((r) => setTimeout(r, 200)); } }
    ok(clean, "данные пробы удалены");
  }
}
if (failed) {
  console.log(`не прошло: ${failed}`);
  process.exit(1);
}
console.log(process.argv.includes("--local") ? "PC BACKUP LOCAL OK" : "PC BACKUP OK");
