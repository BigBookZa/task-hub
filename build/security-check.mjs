// G3: живой Task Hub (uvicorn на пробном порту) в режиме «вход обязателен» — защитный слой и вход снаружи, как их
// видит браузер или чужая программа. Печатает SECURITY OK только если прошли все проверки.
// node build/security-check.mjs
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const PORT = 8796;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "taskhub-sec-"));
const ENV = { ...process.env, PYTHONIOENCODING: "utf-8", TASKHUB_DB: join(dir, "t.sqlite3"), TASKHUB_SCHEDULER: "0",
  TASKHUB_AUTH: "required", TASKHUB_MCP_TOKEN: "sec-mcp", TASKHUB_STATIC: join(ROOT, "frontend", "dist") };
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) failed++; };

/** Запрос с любыми заголовками (fetch не даёт задать Host). */
function raw(method, path, { headers = {}, body = null } = {}) {
  return new Promise((res, rej) => {
    const data = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
    const h = { host: `127.0.0.1:${PORT}`, ...(data ? { "content-type": "application/json", "content-length": data.length } : {}), ...headers };
    const r = request({ host: "127.0.0.1", port: PORT, method, path, headers: h, setHost: false }, (resp) => {
      const chunks = [];
      resp.on("data", (c) => chunks.push(c));
      resp.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = JSON.parse(text); } catch {}
        res({ status: resp.statusCode, headers: resp.headers, text, json });
      });
    });
    r.on("error", rej);
    if (data) r.write(data);
    r.end();
  });
}

function totp(secret, step) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += alpha.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const step = () => Math.floor(Date.now() / 30000);
const cookies = (r) => (r.headers["set-cookie"] || []).map((c) => c.split(";")[0]).join("; ");

const srv = spawn(PY, ["-m", "uvicorn", "taskhub.app:create_app", "--factory", "--port", String(PORT), "--log-level", "warning"],
  { cwd: join(ROOT, "backend"), env: ENV, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
srv.stdout.on("data", (d) => (log += d));
srv.stderr.on("data", (d) => (log += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    try { up = (await raw("GET", "/api/health")).status === 200; } catch {}
    if (!up) await sleep(200);
  }
  if (!up) throw new Error("сервер не поднялся:\n" + log);

  // имя сервера
  ok((await raw("GET", "/api/health", { headers: { host: "evil.example" } })).status === 400, "чужое имя сервера — 400");
  ok((await raw("GET", "/", { headers: { host: "127.0.0.1.evil.example:8796" } })).status === 400, "имя-обманка — 400");
  ok((await raw("GET", "/api/health")).status === 200, "положительный контроль: своё имя — 200");

  // без входа
  const day = await raw("GET", "/api/day");
  ok(day.status === 401 && day.json?.login === true, "без входа /api/day — 401 {login: true}");
  ok((await raw("GET", "/files/x.png")).status === 401, "без входа /files — 401");
  ok((await raw("GET", "/")).status === 200, "оболочка страницы открывается (на ней форма входа)");

  // заголовки
  const h = (await raw("GET", "/")).headers;
  ok(/frame-ancestors 'none'/.test(h["content-security-policy"] || "") && /script-src 'self'/.test(h["content-security-policy"]), "CSP: script-src 'self', frame-ancestors 'none'");
  ok(h["x-content-type-options"] === "nosniff" && h["x-frame-options"] === "DENY" && h["referrer-policy"] === "same-origin", "nosniff, DENY, Referrer-Policy");
  ok((await raw("GET", "/api/openapi.json")).status === 401, "без входа описание API закрыто — 401");

  // настройка входа по одноразовой ссылке (командная строка, как у пользователя)
  const link = spawnSync(PY, ["-m", "taskhub.auth", "link", "--base", BASE], { cwd: join(ROOT, "backend"), env: ENV, encoding: "utf8" });
  const token = (link.stdout.match(/\/setup#(\S+)/) || [])[1];
  ok(link.status === 0 && !!token, "python -m taskhub.auth link даёт ссылку /setup#…");
  const st = await raw("POST", "/api/auth/setup/start", { body: { token }, headers: { origin: BASE } });
  ok(st.status === 200 && st.json.qr.startsWith("data:image/svg+xml"), "страница настройки: QR и ключ");
  const secret = st.json.secret;
  const fin = await raw("POST", "/api/auth/setup/finish", { body: { token, password: "очень длинный пароль", code: totp(secret, step()) }, headers: { origin: BASE } });
  ok(fin.status === 200, "пароль и код приняты");
  const sc = (fin.headers["set-cookie"] || []).join("\n");
  ok(/th_s=[^;]+;[^\n]*HttpOnly/i.test(sc) && /th_s=[^\n]*SameSite=strict/i.test(sc) && /th_s=[^\n]*Max-Age=2592000/.test(sc), "cookie сессии: HttpOnly, SameSite=Strict, 30 дней");
  const me = cookies(fin);
  ok((await raw("GET", "/api/day", { headers: { cookie: me } })).status === 200, "после настройки — вошли");
  ok((await raw("POST", "/api/auth/setup/start", { body: { token }, headers: { origin: BASE } })).status === 404, "ссылка одноразовая");
  ok((await raw("GET", "/api/docs", { headers: { cookie: me } })).status === 404 &&
     (await raw("GET", "/api/openapi.json", { headers: { cookie: me } })).status === 404, "и после входа /api/docs и openapi — 404 (выключены)");

  // чужие страницы
  const post = (hd) => raw("POST", "/api/tasks", { body: { title: "csrf-проба" }, headers: { cookie: me, ...hd } });
  ok((await post({ origin: "https://evil.example" })).status === 403, "POST с чужого Origin — 403");
  ok((await post({ "sec-fetch-site": "cross-site" })).status === 403, "POST с Sec-Fetch-Site cross-site — 403");
  ok((await post({ origin: BASE, "sec-fetch-site": "same-origin" })).status === 200, "положительный контроль: свой Origin — 200");

  // новое устройство: без кода нельзя, с кодом можно; доверенное — по паролю
  const noCode = await raw("POST", "/api/auth/login", { body: { password: "очень длинный пароль" }, headers: { origin: BASE } });
  ok(noCode.status === 401, "новое устройство без кода — 401");
  await sleep(50);
  const withCode = await raw("POST", "/api/auth/login", { body: { password: "очень длинный пароль", code: totp(secret, step() + 1) }, headers: { origin: BASE } });
  ok(withCode.status === 200, "новое устройство с кодом — вошли");
  const dev = cookies(withCode).split("; ").find((c) => c.startsWith("th_d="));
  ok((await raw("POST", "/api/auth/login", { body: { password: "очень длинный пароль" }, headers: { origin: BASE, cookie: dev } })).status === 200, "доверенное устройство — по паролю");

  // размеры тел
  const big = Buffer.from('{"title":"' + "x".repeat(2 * 1024 * 1024 + 10) + '"}');
  ok((await raw("POST", "/api/tasks", { body: big, headers: { cookie: me, origin: BASE } })).status === 413, "JSON больше 2 МБ — 413");
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(11 * 1024 * 1024)]);
  ok((await raw("POST", "/api/kb/files", { body: png, headers: { cookie: me, origin: BASE, "content-type": "application/octet-stream" } })).status === 413, "скриншот больше 10 МБ — 413");

  // блокировка: 5 неудач — 429 даже с верными данными
  const codes = [];
  for (let k = 0; k < 5; k++) codes.push((await raw("POST", "/api/auth/login", { body: { password: "неверный " + k, code: "000000" }, headers: { origin: BASE } })).status);
  ok(codes.slice(0, 4).every((c) => c === 401) && codes[4] === 429, `5 неудач — блокировка (${codes.join(",")})`);
  const after = await raw("POST", "/api/auth/login", { body: { password: "очень длинный пароль", code: totp(secret, step() + 2) }, headers: { origin: BASE } });
  ok(after.status === 429, "после блокировки и верный пароль с кодом — 429");
} catch (e) {
  console.log("FAIL " + (e?.stack || e));
  failed++;
} finally {
  srv.kill();
  await sleep(300);
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}
if (failed) {
  console.log(`проверок не прошло: ${failed}`);
  process.exit(1);
}
console.log("SECURITY OK");
