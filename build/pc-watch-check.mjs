// Сторож сервера на ПК (1.9.9). Печатает PC WATCH OK, только если всё сошлось:
//   1) сценарий на пробных портах этой машины: сервер упал, служба молчит, порт сайта закрыт VPN, нет интернета, восстановление;
//   2) настоящий сервер сейчас отвечает; 3) задание Windows включено и прошло без ошибки.
// node build/pc-watch-check.mjs [--local]   (--local — только п. 1; уведомлений проверка не показывает)
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PS = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
let failed = 0;
const ok = (c, what) => { console.log(`${c ? "ok  " : "FAIL"} ${what}`); if (!c) failed++; };
const listen = async (code) => { const s = createServer((_q, r) => { r.writeHead(code); r.end("{}"); }); await new Promise((f) => s.listen(0, "127.0.0.1", f)); return { port: s.address().port, close: () => new Promise((f) => { s.closeAllConnections(); s.close(f); }) }; };

const web = await listen(200), sick = await listen(503), other = await listen(200), gone = await listen(200);
const dead = gone.port;
await gone.close();
const net = `127.0.0.1:${other.port}`, nonet = `127.0.0.1:${dead}`;

/** Прогоны подряд в своей папке; возвращает журнал и состояние. */
async function play(steps) {
  const dir = mkdtempSync(join(tmpdir(), "taskhub-watch-"));
  copyFileSync(join(ROOT, "deploy/pc/server-watch.ps1"), join(dir, "server-watch.ps1"));
  let code = 0;
  for (const [ports, site, internet] of steps) {
    const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command",
      `& '${join(dir, "server-watch.ps1")}' -Quiet -Wait 1200 -Server 127.0.0.1 -Ports ${ports.join(",")} -Site 'http://127.0.0.1:${site}/api/health' -Internet '${internet}'; exit $LASTEXITCODE`];
    code ||= await new Promise((f) => spawn(PS, args, { stdio: "ignore" }).on("exit", f));
  }
  const read = (n) => (existsSync(join(dir, n)) ? readFileSync(join(dir, n), "utf8").replace(/^\uFEFF/, "").trim() : "");
  const out = { code, log: read("watch.log").split(/\r?\n/).filter(Boolean).map((l) => l.slice(21)), st: JSON.parse(read("watch.json") || "{}") };
  rmSync(dir, { recursive: true, force: true });
  return out;
}
const good = [[web.port, other.port], web.port, net], down = [[dead, dead], dead, net], silent = [[sick.port, other.port], sick.port, net],
  vpn = [[dead, other.port], dead, net], away = [[dead, dead], dead, nonet];
const rep = (x, n) => Array(n).fill(x);
const [a, b, c, d, e] = await Promise.all([play([...rep(down, 4), good]), play([...rep(silent, 3), good]), play(rep(vpn, 4)), play(rep(away, 4)), play([...rep(down, 2), good, ...rep(down, 2)])]);
ok(a.code === 0 && a.log.length === 2 && /^Сервер не отвечает\. /.test(a.log[0]) && /^Сервер снова работает\. /.test(a.log[1]) && a.st.fails === 0, `сервер упал: одно уведомление после третьей неудачи и одно о возвращении — ${a.log.join(" | ")}`);
ok(b.log.length === 2 && /^Task Hub не отвечает\. /.test(b.log[0]), `служба молчит, сервер на месте — ${b.log[0]}`);
ok(c.log.length === 0 && c.st.fails === 0, "порт сайта закрыт VPN, остальные открыты — тревоги нет");
ok(d.log.length === 0 && !d.st.fails, "нет интернета на ПК — тревоги нет");
ok(e.log.length === 0 && e.st.fails === 2, "две неудачи, успех, две неудачи — тревоги ещё нет");
await Promise.all([web.close(), sick.close(), other.close()]);

if (!process.argv.includes("--local")) {
  const run = (cmd) => spawnSync(PS, ["-NoProfile", "-NonInteractive", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${cmd}`], { encoding: "utf8", timeout: 60000 }).stdout.trim();
  const t = JSON.parse(run("$n='TaskHub-watch'; $i=Get-ScheduledTaskInfo $n; $t=Get-ScheduledTask $n; [pscustomobject]@{state=\"$($t.State)\"; rc=$i.LastTaskResult; every=\"$($t.Triggers[0].Repetition.Interval)\"; next=\"$($i.NextRunTime)\"} | ConvertTo-Json -Compress") || "{}");
  ok(["Ready", "Running"].includes(t.state) && [0, 267009].includes(t.rc) && t.every === "PT5M" && !!t.next, `задание TaskHub-watch: ${t.state}, код ${t.rc}, каждые ${t.every}`);
  const log = readFileSync("E:/TaskHub-watch/watch.log", "utf8"), hello = log.slice(log.lastIndexOf("Слежу за сервером"));
  ok(hello.length > 20 && !hello.includes("не показалось"), "уведомление Windows при установке показалось без ошибки");
  const f = "E:/TaskHub-watch/watch.json", s = existsSync(f) ? JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, "")) : {};
  ok(s.fails === 0 && Date.now() - Date.parse(s.at) < 11 * 60000, `настоящий сервер отвечает, последняя проверка ${s.at || "не записана"}`);
}
console.log(failed ? `PC WATCH FAILED: ${failed}` : "PC WATCH OK");
process.exit(failed ? 1 : 0);
