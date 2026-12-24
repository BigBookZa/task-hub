// Подключает Task Hub к Hermes этого ПК: API-сервер Hermes (чат, «Остановить», задания по расписанию) и webhook
// без модели (уведомления в Telegram). Повторный запуск ничего не ломает: ключи создаются только если их нет.
// Секреты не печатаются. Перед правкой — копии .env в %LOCALAPPDATA%/hermes/backups и E:/TaskHub/data/backups.
//   node build/hermes-connect.mjs [E:/TaskHub]
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const HOME = join(process.env.LOCALAPPDATA, "hermes");
const TH = process.argv[2] || "E:/TaskHub";
const HENV = join(HOME, ".env");
const TENV = join(TH, ".env");
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);

function readEnv(path) {
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=(.*)$/);
    if (m) map.set(m[1], m[2].trim());
  }
  return { text, map };
}

function setEnv(path, values) {
  const { text } = readEnv(path);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text ? text.split(/\r?\n/) : [];
  const left = new Map(Object.entries(values));
  const out = lines.map((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m && left.has(m[1])) {
      const v = left.get(m[1]);
      left.delete(m[1]);
      return `${m[1]}=${v}`;
    }
    return line;
  });
  while (out.length && out[out.length - 1] === "") out.pop();
  if (left.size) out.push("# Task Hub", ...[...left].map(([k, v]) => `${k}=${v}`));
  writeFileSync(path, out.join(eol) + eol, "utf8");
}

function hermes(args) {
  const r = spawnSync("hermes", args, { encoding: "utf8", shell: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

const secret = () => randomBytes(24).toString("hex");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };

if (!existsSync(TENV)) fail(`нет ${TENV} — сначала node build/deploy-local.mjs`);
mkdirSync(join(HOME, "backups"), { recursive: true });
mkdirSync(join(TH, "data", "backups"), { recursive: true });
copyFileSync(HENV, join(HOME, "backups", `env.before-taskhub-api-${stamp}`));
copyFileSync(TENV, join(TH, "data", "backups", `env.before-hermes-api-${stamp}`));
console.log("копии .env сделаны");

const h = readEnv(HENV).map;
const apiKey = h.get("API_SERVER_KEY") || secret();
setEnv(HENV, {
  API_SERVER_KEY: apiKey, API_SERVER_HOST: "127.0.0.1", API_SERVER_PORT: "8642",
  WEBHOOK_ENABLED: "true", WEBHOOK_PORT: "8644", WEBHOOK_SECRET: h.get("WEBHOOK_SECRET") || secret(),
});
setEnv(TENV, { TASKHUB_HERMES_URL: "http://127.0.0.1:8642", TASKHUB_HERMES_KEY: apiKey });
console.log("ключи записаны: Hermes .env (API_SERVER_*, WEBHOOK_*), Task Hub .env (TASKHUB_HERMES_URL, _KEY)");

copyFileSync(join(HOME, "config.yaml"), join(HOME, "backups", `config.yaml.before-taskhub-api-${stamp}`));
for (const [k, v] of [["platforms.webhook.enabled", "true"], ["platforms.webhook.extra.host", "127.0.0.1"],
  ["platforms.webhook.extra.port", "8644"]]) {
  const r = hermes(["config", "set", k, v]);
  if (r.code !== 0) fail(`hermes config set ${k}:\n${r.out}`);
}
console.log("config.yaml: webhook включён на 127.0.0.1:8644 (копия config.yaml сделана)");

// --secret не передаём: в командной строке его видят другие программы. Гермес сам заводит секрет маршрута (или
// оставляет прежний) и хранит его в webhook_subscriptions.json — оттуда он переносится в .env Task Hub.
const sub = hermes(["webhook", "subscribe", "taskhub", "--deliver", "telegram", "--deliver-only", "--signature", "generic",
  "--prompt", '"{text}"', "--description", '"Task Hub: уведомления в Telegram без модели"']);
if (sub.code !== 0) fail("hermes webhook subscribe:\n" + sub.out);
const hookSecret = JSON.parse(readFileSync(join(HOME, "webhook_subscriptions.json"), "utf8"))?.taskhub?.secret;
if (!hookSecret) fail("в webhook_subscriptions.json нет секрета маршрута taskhub");
setEnv(TENV, { TASKHUB_HERMES_WEBHOOK_URL: "http://127.0.0.1:8644/webhooks/taskhub", TASKHUB_HERMES_WEBHOOK_SECRET: hookSecret });
console.log("маршрут webhook taskhub: готов, секрет перенесён в .env Task Hub");
console.log("HERMES CONNECT OK — перезапустите шлюз: hermes gateway restart");
