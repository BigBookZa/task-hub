// Проверки этапа 1 для GATES.md. Каждый режим печатает итоговое слово только при полном успехе.
// node build/run.mjs <backend-tests|mcp-smoke|frontend-build|e2e-all|e2e|no-scroll|hbar|registries|goals|chat|plugin-doctor|design|deployed-goals|kb|deployed-kb|deployed-chat>
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = join(ROOT, "backend", ".venv", "Scripts", "python.exe");
const mode = process.argv[2];

function fail(msg) {
  console.error("FAIL: " + msg);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8", ...(opts.env || {}) },
    cwd: opts.cwd || ROOT, shell: !!opts.shell, maxBuffer: 64 * 1024 * 1024, timeout: opts.timeout || 900000 });
  const out = (r.stdout || "") + (r.stderr || "");
  return { code: r.status, out };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer(port, env) {
  const dir = mkdtempSync(join(tmpdir(), "taskhub-"));
  const child = spawn(PY, ["-m", "uvicorn", "taskhub.app:create_app", "--factory", "--port", String(port), "--log-level", "warning"], {
    cwd: join(ROOT, "backend"),
    env: { ...process.env, PYTHONIOENCODING: "utf-8", TASKHUB_DB: join(dir, "t.sqlite3"), TASKHUB_SCHEDULER: "0", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return { child, dir, log: () => log };
    } catch {}
    await sleep(200);
  }
  child.kill();
  fail("сервер не поднялся:\n" + log);
}

function stop(srv) {
  try { srv.child.kill(); } catch {}
  try { rmSync(srv.dir, { recursive: true, force: true }); } catch {}
}

/** То же, что run(), но не ждёт: для частей, которые идут одновременно. */
function runAsync(cmd, args, opts = {}) {
  return new Promise((done) => {
    const c = spawn(cmd, args, { cwd: opts.cwd || ROOT, shell: !!opts.shell, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONIOENCODING: "utf-8", ...(opts.env || {}) } });
    let out = "";
    c.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    c.stderr.setEncoding("utf8").on("data", (d) => (out += d));
    // дерево целиком: у npx и pytest свои дочерние процессы, иначе сервер сценария остался бы жить
    const timer = setTimeout(() => { out += "\nпрервано по времени"; spawnSync("taskkill", ["/F", "/T", "/PID", String(c.pid)]); }, opts.timeout || 900000);
    c.on("error", (e) => { out += String(e); });
    c.on("close", (code) => { clearTimeout(timer); done({ code, out }); });
  });
}

/** Тесты бэкенда — четырьмя частями одновременно (файлы делятся по размеру, у каждой части своя временная папка).
 *  Пройденных должно быть ровно столько, сколько собрал pytest: пропавший файл или тест — ошибка, а не «всё хорошо». */
async function backendTests() {
  const cwd = join(ROOT, "backend");
  const parts = Array.from({ length: 4 }, () => ({ size: 0, files: [] }));
  const files = readdirSync(join(cwd, "tests")).filter((n) => /^test_.*\.py$/.test(n))
    .map((n) => ({ n, size: statSync(join(cwd, "tests", n)).size })).sort((a, b) => b.size - a.size);
  for (const f of files) {
    const p = parts.reduce((a, b) => (b.size < a.size ? b : a));
    p.files.push("tests/" + f.n);
    p.size += f.size;
  }
  const t0 = Date.now();
  const res = await Promise.all(parts.map((p, i) => runAsync(PY, ["-m", "pytest", "-q", `--basetemp=.pytest_tmp-p${i}`, ...p.files], { cwd })));
  const col = run(PY, ["-m", "pytest", "--collect-only", "-q", "--basetemp=.pytest_tmp-c"], { cwd });
  const want = Number((col.out.match(/(\d+) tests? collected/) || [])[1] || 0);
  let got = 0, bad = 0;
  res.forEach((r, i) => {
    const m = r.out.match(/(\d+) passed/);
    got += m ? Number(m[1]) : 0;
    const wrong = r.code !== 0 || !m || /\d+ (failed|error)/.test(r.out);
    bad += wrong;
    process.stdout.write(wrong ? `часть ${i + 1}:\n${r.out.split("\n").slice(-60).join("\n")}\n` : `часть ${i + 1}: ${m[1]} passed, файлов ${parts[i].files.length}\n`);
  });
  if (bad) fail("pytest");
  if (!want || got !== want) fail(`прошло ${got}, а собрано ${want}`);
  console.log(`за ${Math.round((Date.now() - t0) / 1000)} с`);
  console.log(`BACKEND TESTS OK (${got} passed)`);
}

/** Балансы сервисов (в «Оплатах» с 1.8.2) и платежи «за N дней»: свой набор тестов, не меньше 36. */
async function balancesTests() {
  const r = run(PY, ["-m", "pytest", "-q", "tests/test_balances.py"], { cwd: join(ROOT, "backend") });
  process.stdout.write(r.out.split("\n").slice(-6).join("\n") + "\n");
  const m = r.out.match(/(\d+) passed/);
  if (r.code !== 0 || !m || /\d+ (failed|error)/.test(r.out)) fail("pytest balances");
  if (Number(m[1]) < 36) fail(`мало тестов балансов: ${m[1]}`);
  console.log(`BALANCES TESTS OK (${m[1]} passed)`);
}

/** «Запланированные» (1.8.1): календарь, платежи по дням, «Впереди», прошлые дни; не меньше 10 тестов. */
async function plannedTests() {
  const r = run(PY, ["-m", "pytest", "-q", "tests/test_planned.py"], { cwd: join(ROOT, "backend") });
  process.stdout.write(r.out.split("\n").slice(-6).join("\n") + "\n");
  const m = r.out.match(/(\d+) passed/);
  if (r.code !== 0 || !m || /\d+ (failed|error)/.test(r.out)) fail("pytest planned");
  if (Number(m[1]) < 10) fail(`мало тестов календаря: ${m[1]}`);
  console.log(`PLANNED TESTS OK (${m[1]} passed)`);
}

/** Набор тестов одной темы: все пройдены и их не меньше min (пропавшие тесты — ошибка). */
async function suite(word, files, min) {
  const r = await Promise.all(files.map((f, i) => runAsync(PY, ["-m", "pytest", "-q", `--basetemp=.pytest_tmp-s${i}`, `tests/${f}`], { cwd: join(ROOT, "backend") })));
  let got = 0;
  const bad = r.filter((x, i) => {
    const m = x.out.match(/(\d+) passed/);
    got += m ? Number(m[1]) : 0;
    const wrong = x.code !== 0 || !m || /\d+ (failed|error|skipped)/.test(x.out);
    console.log(`${wrong ? "FAIL" : "ok  "} ${files[i]}: ${m ? m[1] : 0} passed`);
    if (wrong) process.stdout.write(x.out.split("\n").slice(-40).join("\n") + "\n");
    return wrong;
  });
  if (bad.length) fail(word.toLowerCase());
  if (got < min) fail(`мало тестов: ${got}, ждали не меньше ${min}`);
  console.log(`${word} (${got} passed)`);
}

async function mcpSmoke() {
  const token = randomBytes(16).toString("hex");
  const port = 8791;
  const srv = await startServer(port, { TASKHUB_MCP_TOKEN: token });
  const url = `http://127.0.0.1:${port}/mcp`;
  const hdr = { Accept: "application/json, text/event-stream", "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18" };
  let id = 0;
  const rpc = (method, params, auth) => fetch(url, { method: "POST", headers: { ...hdr, ...(auth ? { Authorization: auth } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: params || {} }) });
  try {
    const none = await rpc("tools/list");
    const wrong = await rpc("tools/list", {}, "Bearer nope");
    if (none.status !== 401 || wrong.status !== 401) fail(`без токена ответ ${none.status}/${wrong.status}, ждали 401`);
    const auth = `Bearer ${token}`;
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } }, auth);
    if (init.status !== 200) fail("initialize " + init.status);
    const list = await (await rpc("tools/list", {}, auth)).json();
    const names = list.result.tools.map((t) => t.name);
    if (names.length < 20) fail("инструментов " + names.length);
    const regTools = ["list_registries", "find_records", "get_record", "create_record", "update_record", "mark_paid"];
    const missing = regTools.filter((n) => !names.includes(n));
    if (missing.length) fail("нет инструментов реестров: " + missing.join(", "));
    const goalTools = ["list_goals", "get_goal", "set_goal_value", "set_milestone_done"];
    const noGoal = goalTools.filter((n) => !names.includes(n));
    if (noGoal.length) fail("нет инструментов целей: " + noGoal.join(", "));
    const kbTools = ["search_articles", "get_article", "propose_article_edit", "comment_article"];
    const noKb = kbTools.filter((n) => !names.includes(n));
    if (noKb.length) fail("нет инструментов справочника: " + noKb.join(", "));
    const art = await (await fetch(`http://127.0.0.1:${port}/api/kb/articles`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Проверка справочника", kind: "guide", section: "Проба", body: "Если код не пришёл за 3 минуты — запросить новый." }) })).json();
    const found = await (await rpc("tools/call", { name: "search_articles", arguments: { q: "КОД не пришёл" } }, auth)).json();
    if (found.result.isError || !found.result.content[0].text.includes("Проверка справочника")) fail("search_articles: " + JSON.stringify(found.result).slice(0, 400));
    const prop = await (await rpc("tools/call", { name: "propose_article_edit", arguments: { article_id: art.id, why: "проверка",
      edits: [{ find: "3 минуты", replace: "5 минут" }] } }, auth)).json();
    if (prop.result.isError) fail("propose_article_edit: " + JSON.stringify(prop.result).slice(0, 400));
    const after = await (await fetch(`http://127.0.0.1:${port}/api/kb/articles/${art.id}`)).json();
    if (!after.body.includes("3 минуты") || !after.proposals?.length) fail("правка Гермеса не стала карточкой: " + JSON.stringify(after).slice(0, 400));
    const today = (await (await fetch(`http://127.0.0.1:${port}/api/counts`)).json()).today;
    const made = await (await rpc("tools/call", { name: "create_task", arguments: { title: "Проверка MCP", day: today, part: "morning" } }, auth)).json();
    if (made.result.isError) fail("create_task: " + JSON.stringify(made.result));
    const task = JSON.parse(made.result.content[0].text);
    const j = await (await fetch(`http://127.0.0.1:${port}/api/journal`)).json();
    if (j[0].actor !== "hermes" || j[0].source !== "mcp") fail("в журнале не Гермес: " + JSON.stringify(j[0]));
    const day = await (await fetch(`http://127.0.0.1:${port}/api/day`)).json();
    if (!day.items.some((t) => t.id === task.id)) fail("задачи нет в «Моём дне»");
    console.log(`tools=${names.length} (реестры: ${regTools.length}, цели: ${goalTools.length}, справочник: ${kbTools.length}; правка Гермеса — карточка, текст не тронут) 401 без токена, 200 с токеном, журнал: ${j[0].actor}/${j[0].source} «${j[0].summary}»`);
    console.log("MCP OK");
  } finally {
    stop(srv);
  }
}

function frontendBuild() {
  const r = run("npm", ["run", "build"], { cwd: join(ROOT, "frontend"), shell: true });
  process.stdout.write(r.out.split("\n").slice(-8).join("\n") + "\n");
  if (r.code !== 0 || /error TS\d+/.test(r.out)) fail("сборка фронтенда");
  if (!existsSync(join(ROOT, "frontend", "dist", "index.html"))) fail("нет dist/index.html");
  console.log("FRONTEND BUILD OK");
}

function playwright(project, word, config, env) {
  if (!existsSync(join(ROOT, "frontend", "dist", "index.html"))) frontendBuild();
  const args = ["playwright", "test", ...(config ? ["--config", config] : []), "--project", project, "--reporter=line"];
  const r = run("npx", args, { cwd: join(ROOT, "e2e"), shell: true, env });
  process.stdout.write(r.out.split("\n").filter((l) => !l.startsWith("[WebServer]")).slice(-25).join("\n") + "\n");
  const m = r.out.match(/(\d+) passed/);
  if (r.code !== 0 || !m || /\d+ (failed|flaky)/.test(r.out)) fail(project);
  console.log(`${word} (${m[1]} passed)`);
}

/** Все сценарии в браузере. Интерфейс собирается один раз, дальше по три проекта одновременно: у каждого свой порт,
 *  своя база и своя папка результатов. «nav» мерит мгновенность перехода (0,4 с) и идёт один, без соседей. */
async function e2eAll() {
  if (!process.env.TH_STATIC) frontendBuild();
  const dir = mkdtempSync(join(tmpdir(), "taskhub-auth-"));
  const jobs = [
    { p: "no-scroll" }, { p: "chat", config: "playwright.chat.config.ts" }, { p: "registries" }, { p: "goals" },
    { p: "auth", config: "playwright.auth.config.ts", env: { TH_AUTH_DB: join(dir, "auth.sqlite3") } },
    { p: "kb" }, { p: "balances" }, { p: "planned" }, { p: "e2e" }, { p: "hbar" }, { p: "when" }, { p: "repeat" }, { p: "watch" }, { p: "hours" }, { p: "chainmove" }, { p: "live" }, { p: "phone" }, { p: "phone-more" },
    { p: "phone-regs" },
    { p: "phone-chat", config: "playwright.chat.config.ts" }, { p: "phone-keys", config: "playwright.chat.config.ts" },
    { p: "phone-safari", config: "playwright.chat.config.ts" }, { p: "nav" }];
  // новый проект в playwright.config.ts, которого нет в списке, — ошибка: иначе он молча не проверялся бы
  const known = ["playwright.config.ts", "playwright.chat.config.ts", "playwright.auth.config.ts"].flatMap((f) =>
    [...readFileSync(join(ROOT, "e2e", f), "utf8").matchAll(/\{ name: "([\w-]+)"/g)].map((m) => m[1]));
  // phone-fit — свой гейт: node build/run.mjs phone-fit
  const lost = known.filter((n) => n !== "phone-fit" && !jobs.some((j) => j.p === n));
  if (!known.length || lost.length) fail("проекты не попали в общий прогон: " + (lost.join(", ") || "список пуст"));
  const t0 = Date.now();
  let total = 0;
  const bad = [];
  const one = async (j, i) => {
    const t = Date.now();
    const args = ["playwright", "test", ...(j.config ? ["--config", j.config] : []), "--project", j.p, "--reporter=line"];
    const r = await runAsync("npx", args, { cwd: join(ROOT, "e2e"), shell: true, env: { TH_E2E_PORT: String(8800 + i), ...(j.env || {}) } });
    const m = r.out.match(/(\d+) passed/);
    const wrong = r.code !== 0 || !m || /\d+ (failed|flaky)/.test(r.out);
    if (wrong) bad.push(j.p);
    total += m ? Number(m[1]) : 0;
    const tail = r.out.split("\n").filter((l) => !l.startsWith("[WebServer]")).slice(-60).join("\n");
    process.stdout.write(`${wrong ? "FAIL" : "ok  "} ${j.p}: ${m ? m[1] : 0} passed, ${Math.round((Date.now() - t) / 1000)} с\n${wrong ? tail + "\n" : ""}`);
  };
  try {
    const queue = jobs.map((j, i) => [j, i]).filter(([j]) => j.p !== "nav");
    await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) await one(...queue.shift()); }));
    await one(jobs.find((j) => j.p === "nav"), jobs.length - 1);
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  }
  if (bad.length) fail("сценарии: " + bad.join(", "));
  console.log(`за ${Math.round((Date.now() - t0) / 1000)} с`);
  console.log(`E2E ALL OK (${total} passed, проектов ${jobs.length})`);
}

/** Экраны телефона: замер на трёх ширинах и в двух темах. Пять частей разом, у каждой свой Task Hub. */
async function phoneFit() {
  if (!process.env.TH_STATIC) frontendBuild();
  const base = ["playwright", "test", "--project", "phone-fit", "--fully-parallel"];
  const list = await runAsync("npx", [...base, "--list"], { cwd: join(ROOT, "e2e"), shell: true, env: { TH_E2E_PORT: "8870" } });
  const want = Number(list.out.match(/Total: (\d+) tests?/)?.[1] || 0);
  if (want < 10) fail("список проверок phone-fit не прочитан или стал короче: " + want);
  const t0 = Date.now();
  let got = 0;
  const bad = [];
  await Promise.all([1, 2, 3, 4, 5].map(async (n) => {
    const r = await runAsync("npx", [...base, "--reporter=line", `--shard=${n}/5`], { cwd: join(ROOT, "e2e"), shell: true, env: { TH_E2E_PORT: String(8870 + n) } });
    const m = r.out.match(/(\d+) passed/);
    got += m ? Number(m[1]) : 0;
    if (r.code !== 0 || /\d+ (failed|flaky|skipped)/.test(r.out)) bad.push(r.out.split("\n").filter((l) => !l.startsWith("[WebServer]")).slice(-60).join("\n"));
  }));
  if (bad.length || got !== want) fail(`прошло ${got} из ${want}\n${bad.join("\n")}`);
  console.log(`за ${Math.round((Date.now() - t0) / 1000)} с`);
  console.log(`PHONE FIT OK (${got} passed)`);
}

const KEYS = "playwright.chat.config.ts";
/** Клавиатура iPhone и палец: модель Safari в Chromium и те же сценарии без касаний в движке WebKit. Четыре части разом. */
async function phoneKeys() {
  if (!process.env.TH_STATIC) frontendBuild();
  const t0 = Date.now(), least = { "phone-keys": 10, "phone-safari": 8 }, got = { "phone-keys": 0, "phone-safari": 0 };
  await Promise.all([["phone-keys", 1], ["phone-keys", 2], ["phone-safari", 1], ["phone-safari", 2]].map(async ([p, n], i) => {
    const args = ["playwright", "test", "--config", KEYS, "--project", p, "--fully-parallel", `--shard=${n}/2`, "--reporter=line"];
    const r = await runAsync("npx", args, { cwd: join(ROOT, "e2e"), shell: true, env: { TH_E2E_PORT: String(8880 + i) } });
    if (r.code !== 0 || /\d+ (failed|flaky|skipped)/.test(r.out)) fail(`${p}, часть ${n}:\n${r.out.split("\n").filter((l) => !l.startsWith("[WebServer]")).slice(-60).join("\n")}`);
    got[p] += Number(r.out.match(/(\d+) passed/)?.[1] || 0);
  }));
  for (const [p, n] of Object.entries(least)) if (got[p] < n) fail(`${p}: прошло ${got[p]}, нужно от ${n}`);
  console.log(`за ${Math.round((Date.now() - t0) / 1000)} с: ${Object.entries(got).map((x) => x.join(" — ")).join(", ")}`);
  console.log("PHONE KEYS OK");
}

/** Положительный контроль: сборка 1.9.0 с ошибками, на которые пожаловался пользователь, обязана упасть именно на них. */
async function phoneKeysOld() {
  const dist = join(ROOT, "frontend", "dist-190");
  if (!existsSync(join(dist, "index.html"))) fail("нет сборки 1.9.0: frontend/dist-190");
  const must = [["общий чат", "низ поля — верх клавиатуры"], ["палец при открытой", "палец от .p-talk .u на -160: поле ввода"], ["Гермес пишет", "строка под пальцем"]];
  await Promise.all(must.map(async ([name, words], i) => {
    const r = await runAsync("npx", ["playwright", "test", "--config", KEYS, "--project", "phone-keys", "-g", `"${name}"`, "--reporter=line"], { cwd: join(ROOT, "e2e"), shell: true,
      env: { TH_E2E_PORT: String(8890 + i), TH_STATIC: dist } });
    if (r.code === 0 || !/1 failed/.test(r.out) || !r.out.includes("Error: " + words)) fail(`«${name}» на 1.9.0 не упал на «${words}»:\n${r.out.slice(-3000)}`);
    console.log(`«${name}»: 1.9.0 падает — ${words}`);
  }));
  console.log("OLD BUILD FAILS OK");
}

function design() {
  const imp = "C:/Users/Петров/.claude/skills/impeccable/scripts/impeccable";
  const r = run("sh", [imp, "detect", "--json", "frontend/src"], { cwd: ROOT });
  let found;
  try {
    found = JSON.parse(r.out.slice(r.out.indexOf("[")));
  } catch {
    fail("детектор не вернул JSON:\n" + r.out.slice(0, 2000));
  }
  // положительный контроль: детектор видит нарушение в заведомо плохом файле
  const ctl = run("sh", [imp, "detect", "--json", "build/design-control"], { cwd: ROOT });
  if (!/"\w/.test(ctl.out) || ctl.out.trim() === "[]") fail("положительный контроль не сработал:\n" + ctl.out.slice(0, 500));
  if (found.length) {
    for (const f of found.slice(0, 40)) console.log(JSON.stringify(f));
    fail(`замечаний детектора: ${found.length}`);
  }
  console.log("DESIGN OK");
}

function pluginDoctor() {
  // проверка плагина самим Hermes: манифест, импорт, регистрация хуков; ничего не устанавливает
  const dir = join(ROOT, "hermes-plugin", "taskhub-status");
  const r = run("hermes", ["plugins", "doctor", "--ci", dir], { cwd: ROOT, shell: true });
  process.stdout.write(r.out.split("\n").slice(-6).join("\n") + "\n");
  if (r.code !== 0 || !/OK: runtime discovery/.test(r.out) || !/8 hook\(s\)/.test(r.out)) fail("plugin doctor");
  console.log("PLUGIN OK");
}

async function deployedGoals() {
  // рабочий Task Hub на E:/TaskHub: цели в API, страница /goals отдаётся, MCP-инструменты целей видны по токену из .env
  const base = "http://127.0.0.1:8780";
  const g = await fetch(base + "/api/goals");
  if (g.status !== 200) fail("/api/goals " + g.status);
  const body = await g.json();
  if (!Array.isArray(body.goals) || !Array.isArray(body.archive)) fail("/api/goals без goals/archive");
  const page = await fetch(base + "/goals");
  const html = await page.text();
  if (page.status !== 200 || !html.includes('id="root"')) fail("/goals не отдаёт приложение");
  const env = readFileSync("E:/TaskHub/.env", "utf8");
  const token = (env.match(/^TASKHUB_MCP_TOKEN=(.+)$/m) || [])[1]?.trim();
  if (!token) fail("нет TASKHUB_MCP_TOKEN в E:/TaskHub/.env");
  const r = await fetch(base + "/mcp", { method: "POST", headers: { Accept: "application/json, text/event-stream",
    "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
  const names = (await r.json()).result.tools.map((t) => t.name);
  for (const n of ["list_goals", "get_goal", "set_goal_value"]) if (!names.includes(n)) fail("на 8780 нет " + n);
  console.log(`8780: целей ${body.goals.length}, в архиве ${body.archive.length}, инструментов MCP ${names.length}`);
  console.log("DEPLOYED GOALS OK");
}

async function deployedKb() {
  // рабочий Task Hub на E:/TaskHub: справочник в API и на странице, файл скриншота отдаётся, MCP-инструменты справочника,
  // перед обновлением в копию попала папка data/files
  const base = "http://127.0.0.1:8780";
  const k = await fetch(base + "/api/kb");
  if (k.status !== 200) fail("/api/kb " + k.status);
  const list = await k.json();
  if (!Array.isArray(list.guide) || !Array.isArray(list.quick)) fail("/api/kb без guide/quick");
  for (const p of ["/kb", "/kb/new"]) {
    const page = await fetch(base + p);
    if (page.status !== 200 || !(await page.text()).includes('id="root"')) fail(p + " не отдаёт приложение");
  }
  // файл: загрузить пробную картинку, прочитать по адресу, удалить с диска
  const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c63f8cf000000030101" + "00ffff0000000049454e44ae426082", "hex");
  const up = await fetch(base + "/api/kb/files", { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent("проба-развёртывания.png") }, body: png });
  if (up.status !== 200) fail("/api/kb/files " + up.status + " " + (await up.text()));
  const { path } = await up.json();
  const got = await fetch(base + "/" + path);
  const bytes = Buffer.from(await got.arrayBuffer());
  const filePath = join("E:/TaskHub/data", path);
  // unlinkSync, а не rmSync: в Node 24 на Windows rmSync молча не удаляет файл с кириллицей в имени
  try { unlinkSync(filePath); } catch (e) { fail(`не удалить пробный файл ${filePath}: ${e.code}`); }
  if (got.status !== 200 || !bytes.equals(png)) fail(`/${path} ${got.status}, байт ${bytes.length}`);
  if (existsSync(filePath)) fail("пробный файл не удалился: " + filePath);
  const env = readFileSync("E:/TaskHub/.env", "utf8");
  const token = (env.match(/^TASKHUB_MCP_TOKEN=(.+)$/m) || [])[1]?.trim();
  if (!token) fail("нет TASKHUB_MCP_TOKEN в E:/TaskHub/.env");
  const r = await fetch(base + "/mcp", { method: "POST", headers: { Accept: "application/json, text/event-stream",
    "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
  const names = (await r.json()).result.tools.map((t) => t.name);
  for (const n of ["search_articles", "get_article", "propose_article_edit", "comment_article"]) if (!names.includes(n)) fail("на 8780 нет " + n);
  const bk = readdirSync("E:/TaskHub/data/backups").filter((n) => n.startsWith("files-")).sort();
  if (!bk.length) fail("в E:/TaskHub/data/backups нет копии папки files");
  console.log(`8780: статей ${list.guide.length + list.quick.length}, файл /${path.split("/")[0]}/… отдан и убран, инструментов MCP ${names.length}, копия файлов ${bk.at(-1)}`);
  console.log("DEPLOYED KB OK");
}

async function deployedChat() {
  // рабочий Task Hub на E:/TaskHub после этапа 6: чаты по областям, прошлые разговоры, предпросмотр цели «по вехам»
  // без записи в базу, MCP-инструмент set_milestone_done, таблица chat_thread пересобрана без UNIQUE(task_id)
  const base = "http://127.0.0.1:8780";
  const j = async (p, init) => {
    const r = await fetch(base + p, init);
    if (r.status !== 200) fail(`${p} ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  const counts = async () => {
    const g = await j("/api/goals");
    let th = 0;
    for (const s of ["day", "goals", "kb", "registries", "pipeline"]) th += (await j(`/api/chat/threads?scope=${s}`)).threads.length;
    return { goals: g.goals.length + g.archive.length, th };
  };
  const before = await counts();
  const scopes = {};
  for (const s of ["day", "goals", "kb", "registries", "pipeline"]) {
    const c = await j(`/api/chat?scope=${s}`);
    if (c.scope?.scope !== s || !c.scope.label) fail(`/api/chat?scope=${s}: нет подписи области`);
    if (!Array.isArray(c.items) || typeof c.read_only !== "boolean") fail(`/api/chat?scope=${s}: нет items/read_only`);
    scopes[s] = c.scope.label;
  }
  const bad = await fetch(base + "/api/chat?scope=" + encodeURIComponent("нет:1"));
  if (bad.status !== 400) fail("неверная область чата даёт " + bad.status + ", а не 400");
  const d = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
  const pv = await j("/api/goals/preview", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Проба развёртывания", kind: "result", milestones: [{ name: "Первая веха", day: d }] }) });
  if (!/из 1 вех/.test(pv.of_text || "") || !/Первая веха/.test(pv.digest || "")) fail("предпросмотр цели «по вехам»: " + JSON.stringify(pv).slice(0, 300));
  for (const p of ["/goals", "/kb", "/"]) {
    const page = await fetch(base + p);
    if (page.status !== 200 || !(await page.text()).includes('id="root"')) fail(p + " не отдаёт приложение");
  }
  const env = readFileSync("E:/TaskHub/.env", "utf8");
  const token = (env.match(/^TASKHUB_MCP_TOKEN=(.+)$/m) || [])[1]?.trim();
  if (!token) fail("нет TASKHUB_MCP_TOKEN в E:/TaskHub/.env");
  const r = await fetch(base + "/mcp", { method: "POST", headers: { Accept: "application/json, text/event-stream",
    "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
  const names = (await r.json()).result.tools.map((t) => t.name);
  if (!names.includes("set_milestone_done")) fail("на 8780 нет set_milestone_done");
  const sq = run(PY, ["-c", "import sqlite3,sys;c=sqlite3.connect('file:E:/TaskHub/data/taskhub.sqlite3?mode=ro',uri=True);"
    + "s=c.execute(\"select sql from sqlite_master where name='chat_thread'\").fetchone()[0];"
    + "cols=[r[1] for r in c.execute('pragma table_info(chat_thread)')];"
    + "print('SQL', 'UNIQUE (task_id)' in s, 'scope' in cols, 'spans' in cols, c.execute('select count(*) from chat_thread where scope is null').fetchone()[0])"], { cwd: ROOT });
  if (!/SQL False True True 0/.test(sq.out)) fail("chat_thread на 8780: " + sq.out.trim());
  const after = await counts();
  if (JSON.stringify(after) !== JSON.stringify(before)) fail(`проверка изменила данные: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  console.log(`8780: области ${Object.values(scopes).join(", ")}; целей ${before.goals}, разговоров в разделах ${before.th} — до и после одинаково; инструментов MCP ${names.length}`);
  console.log("DEPLOYED CHAT OK");
}

/** Ограничения Гермеса на стороне Task Hub — через настоящий MCP (backend/tests/test_guards.py). */
function guards() {
  const r = run(PY, ["-m", "pytest", "-q", "tests/test_guards.py"], { cwd: join(ROOT, "backend") });
  process.stdout.write(r.out.split("\n").slice(-6).join("\n") + "\n");
  const m = r.out.match(/(\d+) passed/);
  if (r.code !== 0 || !m || /\d+ (failed|error)/.test(r.out) || Number(m[1]) < 5) fail("test_guards");
  console.log(`GUARDS OK (${m[1]} passed)`);
}

/** Вход в браузере: своя временная база, чтобы спецификация взяла ссылку настройки из той же базы. */
function authE2e() {
  frontendBuild();
  const dir = mkdtempSync(join(tmpdir(), "taskhub-auth-"));
  try {
    playwright("auth", "AUTH E2E OK", "playwright.auth.config.ts", { TH_AUTH_DB: join(dir, "auth.sqlite3") });
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

const modes = {
  "backend-tests": backendTests,
  "mcp-smoke": mcpSmoke,
  "frontend-build": frontendBuild,
  e2e: () => playwright("e2e", "E2E OK"),
  balances: balancesTests,
  "balances-e2e": () => { frontendBuild(); playwright("balances", "BALANCES E2E OK"); },
  "planned-tests": () => plannedTests(),
  "bulk-tests": () => suite("BULK TESTS OK", ["test_bulk_tasks.py"], 12),
  "backup-tests": () => suite("BACKUP TESTS OK", ["test_backup.py"], 14),
  "telegram-tests": () => suite("TELEGRAM TESTS OK", ["test_notify_digest.py", "test_reminders.py"], 24),
  "planned-e2e": () => { frontendBuild(); playwright("planned", "PLANNED E2E OK"); },
  "e2e-all": e2eAll,
  "phone-fit": phoneFit,
  "phone-keys": phoneKeys,
  "phone-keys-old": phoneKeysOld,
  "no-scroll": () => playwright("no-scroll", "NO-SCROLL OK"),
  "nav-e2e": () => { frontendBuild(); playwright("nav", "NAV E2E OK"); },
  "when-e2e": () => { frontendBuild(); playwright("when", "WHEN E2E OK"); },
  hbar: () => playwright("hbar", "HBAR OK"),
  registries: () => playwright("registries", "REGISTRIES OK"),
  goals: () => playwright("goals", "GOALS OK"),
  "deployed-goals": deployedGoals,
  kb: () => playwright("kb", "KB OK"),
  "deployed-kb": deployedKb,
  "deployed-chat": deployedChat,
  chat: () => playwright("chat", "CHAT OK", "playwright.chat.config.ts"),
  auth: authE2e,
  guards: guards,
  "plugin-doctor": pluginDoctor,
  design,
};
if (!modes[mode]) fail("режим: " + Object.keys(modes).join(" | "));
await modes[mode]();
