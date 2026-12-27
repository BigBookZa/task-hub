// G9: Task Hub на сервере 203.0.113.10 (версия — из VERSION) — проверка по ssh, ничего не меняет. Секреты читаются на сервере
// в переменные и не печатаются. Задач и статей не меньше, чем до обновления (/root/th-counts-before.txt пишет шаг
// выкладки). Ночная копия базы (с 1.8.6) — свежая, целая, закрыта от чужих. Печатает SERVER OK.
// node build/server-check.mjs — по одной: вторую одновременную пробу продления сертификата certbot не пускает
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WANT = readFileSync(join(ROOT, "VERSION"), "utf8").trim();
const KNOWN = "E:/SP/.th_known_hosts"; // ключи хоста, сверенные с ssh-keyscan 23.12.2026 (вне репозитория)
const SSH = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "-o", "StrictHostKeyChecking=yes",
  "-o", `UserKnownHostsFile=${KNOWN}`, "-i", join(homedir(), ".ssh", "spwebpanel_deploy"), "root@203.0.113.10", "bash -s"];

const remote = String.raw`
set -u
ENVF=/etc/taskhub/taskhub.env
val() { sed -n "s/^$1=//p" "$ENVF" | head -1; }
PORT=$(val TASKHUB_PORT); ADMIN=$(val TASKHUB_ADMIN_TOKEN); MCPT=$(val TASKHUB_MCP_TOKEN); DB=$(val TASKHUB_DB)
echo "active=$(systemctl is-active taskhub)"
echo "version=$(cat /opt/taskhub/VERSION)"
echo "meta=$(curl -s -m 10 -H "Authorization: Bearer $ADMIN" http://127.0.0.1:$PORT/api/meta | /usr/bin/python3 -c 'import json,sys; print(json.load(sys.stdin).get("version"))' 2>/dev/null)"
echo "listen=$(ss -Hltnp | grep ":$PORT " | awk '{print $4}' | head -1)"
echo "auth=$(curl -s -m 10 -o /dev/null -w '%{http_code}' https://task.example.com:4443/api/day)"
echo "secret_len=$(val TASKHUB_SECRET_KEY | tr -d '\n' | wc -c)"
echo "counts=$(/usr/bin/python3 -c 'import sqlite3,sys; c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); print(",".join(str(c.execute("select count(*) from "+t).fetchone()[0]) for t in ("task","kb_article","record")))' "$DB")"
echo "before=$(cat /root/th-counts-before.txt 2>/dev/null)"
echo "tables=$(/usr/bin/python3 -c 'import sqlite3,sys; c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); print(",".join(r[0] for r in c.execute("select name from sqlite_master where type=\"table\" and name in (\"service_source\",\"balance_reading\") order by name")))' "$DB")"
for u in https://api.aitunnel.ru/v1/aitunnel/balance https://api.kie.ai/api/v1/chat/credit https://elysiumai.net/v1/balance; do
  echo "net $(echo $u | cut -d/ -f3)=$(runuser -u taskhub -- curl -s -m 15 -o /dev/null -w '%{http_code}' "$u")"
done
echo "unit_ipdeny=$(grep -c '^IPAddressDeny' /etc/systemd/system/taskhub.service)"
echo "https=$(bash /opt/taskhub/server/https.sh --check 2>&1 | tail -1)"
SITE=https://task.example.com:4443
echo "page_cache=$(curl -s -m 10 -o /dev/null -w '%header{cache-control}' $SITE/)"
echo "manifest=$(curl -s -m 10 -o /dev/null -w '%{http_code} %{content_type}' $SITE/manifest.webmanifest)"
echo "icons=$(for i in 180 192 512 mask; do curl -s -m 10 -o /dev/null -w '%{http_code} %{content_type},' $SITE/icon-$i.png; done)"
H='-H Content-Type:application/json -H Accept:application/json,text/event-stream -H MCP-Protocol-Version:2025-06-18'
curl -s -m 15 $H -H "Authorization: Bearer $MCPT" http://127.0.0.1:$PORT/mcp -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"server-check","version":"1"}}}' -o /dev/null
R=$(curl -s -m 15 $H -H "Authorization: Bearer $MCPT" http://127.0.0.1:$PORT/mcp -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_registries","arguments":{}}}')
echo "mcp_ok=$(echo "$R" | grep -c '"result"')"
echo "mcp_pay=$(echo "$R" | grep -c 'Оплаты')"
echo "mcp_old=$(echo "$R" | grep -c 'Балансы')"
echo "systems=$(/usr/bin/python3 -c 'import sqlite3,sys,json; c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); print(",".join(sorted(str((json.loads(o or "{}") or {}).get("system")) for (o,) in c.execute("select opts from registry") if (json.loads(o or "{}") or {}).get("system"))))' "$DB")"
HU=$(val TASKHUB_HERMES_URL); HK=$(val TASKHUB_HERMES_KEY)
export PYTHONIOENCODING=utf-8
echo "jobs=$(curl -s -m 10 -H "Authorization: Bearer $HK" "$HU/api/jobs?include_disabled=true" | /usr/bin/python3 -c 'import json,sys; print(",".join(sorted(j["name"][11:]+":"+str(j.get("deliver")) for j in json.load(sys.stdin)["jobs"] if str(j.get("name","")).startswith("Task Hub · "))))' 2>/dev/null || echo "нет ответа")"
echo "digest=$(/usr/bin/python3 -c 'import sqlite3,sys; c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); r=c.execute("select key,sent_at is not null,coalesce(error,char(45)) from notice where kind like ? order by id desc limit 1",("digest%",)).fetchone(); print("|".join(map(str,r)) if r else "")' "$DB")"
echo "backup=$(curl -s -m 10 -H "Authorization: Bearer $ADMIN" http://127.0.0.1:$PORT/api/backup | /usr/bin/python3 -c 'import json,sys; b=json.load(sys.stdin); print((b["last"] or {}).get("at",""), b["kept"], b["late"], (b["error"] or {}).get("text","-"), (b["pc"] or {}).get("at","-"), sep="|")' 2>/dev/null)"
COPY=$(taskhub-ctl backup-latest 2>/dev/null | cut -d' ' -f1)
echo "copy_mode=$(stat -c '%U %a' /var/lib/taskhub/backups "/var/lib/taskhub/backups/$COPY" 2>/dev/null | tr '\n' ',')"
echo "copy_test=$(/usr/bin/python3 -I -c 'import datetime as d,hashlib,json,sqlite3,sys,zipfile; T=("task","kb_article","record"); z=zipfile.ZipFile(sys.argv[1]); m=json.loads(z.read("manifest.json")); at=d.datetime.fromisoformat(m["exported_at"]).astimezone(d.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"); c=sqlite3.connect("file:"+sys.argv[2]+"?mode=ro",uri=True); print(z.testzip() is None and hashlib.sha256(z.read("taskhub.sqlite3")).hexdigest()==m["sha256"], ",".join(str(m["counts"][t]) for t in T), m["version"], ",".join(str(c.execute("select count(*) from "+t+" where created_at<=?",(at,)).fetchone()[0]) for t in T), sep="|")' "/var/lib/taskhub/backups/$COPY" "$DB" 2>/dev/null)"
echo "watch=$(/usr/bin/python3 -c 'import sqlite3,sys,json,datetime as d; c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); now=d.datetime.now(d.timezone.utc).replace(tzinfo=None); print(json.dumps([[k,n,t or "",s,round((now-d.datetime.fromisoformat(a)).total_seconds()/60) if a else None,str(cu or "")[:10],len((json.loads(o or "{}") or {}).get("units") or [])] for k,n,t,s,a,cu,o in c.execute("select kind,name,target,state,checked_at,cert_until,opts from watch where enabled=1")],ensure_ascii=False))' "$DB")"
unset ADMIN MCPT HK
`;

const r = spawnSync("ssh", SSH, { input: remote, encoding: "utf8", timeout: 180000 });
if (r.status !== 0 && !r.stdout) {
  console.log("FAIL ssh: " + (r.stderr || r.error || "").toString().trim().slice(-400));
  process.exit(1);
}
const v = Object.fromEntries(r.stdout.split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) failed++; };

ok(v.active === "active", `служба taskhub: ${v.active}`);
ok(v.version === WANT && v.meta === WANT, `версия ${v.version} (API: ${v.meta}), ждали ${WANT}`);
ok(/^127\.0\.0\.1:\d+$/.test(v.listen || ""), `Task Hub слушает только ${v.listen}`);
ok(v.auth === "401", `без входа https://task.example.com:4443/api/day — ${v.auth}`);
ok(v.secret_len === "43", `ключ шифрования TASKHUB_SECRET_KEY задан (длина ${v.secret_len}, значение не печатается)`);
const now = (v.counts || "").split(",").map(Number), was = (v.before || "").split(",").map(Number);
ok(now.length === 3 && was.length === 3 && now.every((n, i) => n >= was[i]), `задач, статей, записей: ${v.counts} (до обновления ${v.before || "нет записи"})`);
ok(v.tables === "balance_reading,service_source", `таблицы балансов в базе: ${v.tables}`);
for (const h of ["api.aitunnel.ru", "api.kie.ai", "elysiumai.net"]) {
  const c = v[`net ${h}`];
  ok(/^[1-5]\d\d$/.test(c || ""), `связь от пользователя taskhub с ${h}: HTTP ${c} (без ключа — ответ сервиса, не ошибка сети)`);
}
ok(v.unit_ipdeny === "0", "у службы нет запрета исходящих адресов (IPAddressDeny)");
ok(/HTTPS OK/.test(v.https || ""), `https на 4443: ${v.https}`);
ok(v.page_cache === "no-cache", `телефон: страница после обновления не берётся из старого кэша (Cache-Control: ${v.page_cache || "нет"})`);
ok(v.manifest === "200 application/manifest+json", `телефон: описание для значка на экране — ${v.manifest}`);
ok(v.icons === "200 image/png,".repeat(4), `телефон: значки — ${v.icons}`);
ok(v.mcp_ok === "1", "Гермес по MCP: list_registries отвечает");
ok(v.systems === "payments", `«Оплаты» с отметкой, реестра «Балансы» нет (отметки реестров: ${v.systems || "нет"})`);
ok(v.mcp_pay === "1" && v.mcp_old === "0", "Гермес по MCP видит «Оплаты», реестра «Балансы» в списке нет");
ok(/^(Цели:local)?$/.test(v.jobs ?? "?"), `заданий дайджестов у Гермеса нет, «Цели» — без Telegram (задания Task Hub: ${v.jobs || "нет"})`);
const [dKey, dSent, dErr] = (v.digest || "").split("|");
ok(dSent === "1", dKey ? `последний дайджест ${dKey}: ${dSent === "1" ? "ушёл в Telegram" : "не ушёл — " + dErr}` : "дайджестов ещё не было");
const [bAt, bKept, bLate, bErr, bPc] = (v.backup || "").split("|");
ok(!!bAt && bLate === "False" && bErr === "-", `ночная копия: последняя ${bAt || "—"} (UTC), всего ${bKept}, ошибка ${bErr}; на ПК — от ${bPc}`);
// сравнивать с тем, что уже было, когда копию делали: добавленного позже в ней нет и быть не должно
const [cOk, cCounts, cVer, cDue] = (v.copy_test || "").split("|"), due = (cDue || "").split(",").map(Number);
ok(cOk === "True" && due.length === 3 && cCounts.split(",").every((n, i) => Number(n) >= due[i]), `копия целая: задач, статей, записей в ней ${cCounts}, из нынешних к её времени было ${cDue || "—"}, версия ${cVer}`);
ok(v.copy_mode === "taskhub 700,taskhub 600,", `папку и копию читает только служба: ${v.copy_mode}`);
// «Слежение» (1.9.9): всё, что пользователь выбрал в Q2, проверяется, и последняя проверка свежая
let watch = [];
try { watch = JSON.parse(v.watch || "[]"); } catch { /* ниже — FAIL */ }
const NEED = [["сайт Task Hub", (w) => w[0] === "site" && w[2].includes("task.example.com:4443") && !!w[5]], ["VPN 443", (w) => w[0] === "port" && w[2].endsWith(":443")],
  ["VPN 8443", (w) => w[0] === "port" && w[2].endsWith(":8443")], ["диск", (w) => w[0] === "disk"], ["четыре программы", (w) => w[0] === "units" && w[6] >= 4]];
for (const [what, is] of NEED) {
  const w = watch.find(is);
  ok(!!w && w[3] === "ok" && w[4] !== null && w[4] <= 7, `слежение: ${what} — ${w ? `${w[3]}, проверено ${w[4]} мин назад${w[5] ? ", сертификат до " + w[5] : ""}` : "нет"}`);
}
if (failed) {
  console.log(`не прошло: ${failed}`);
  process.exit(1);
}
console.log("SERVER OK");
