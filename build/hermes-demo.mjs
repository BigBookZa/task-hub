// Подать в Task Hub события Гермеса, как это делает плагин, — для снимков и ручной проверки строки состояния.
// node build/hermes-demo.mjs <scenario> [base] [token]
//   scenario: think | write | work | wait | error | done | idle | off | two | many
export const SCENARIOS = ["think", "write", "work", "wait", "error", "done", "idle", "off", "two", "many"];

// Вызов инструмента Task Hub по MCP, как это делает Гермес
export async function mcp(base, token, name, args) {
  let id = 0;
  const rpc = (method, params) => fetch(base + "/mcp", {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "demo", version: "1" } });
  const r = await (await rpc("tools/call", { name, arguments: args })).json();
  if (r.result?.isError || r.error) throw new Error("mcp " + name + ": " + JSON.stringify(r));
  return r.result;
}

export async function demo(scenario, base = "http://127.0.0.1:8790", token = "devtoken") {
  const post = (path, body) => fetch(base + path, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body || {}),
  }).then(async (r) => { const d = await r.json(); if (!r.ok || d.ok === false) throw new Error(path + " " + JSON.stringify(d)); return d; });
  const ev = (...events) => post("/api/hermes/events", { events });
  await post("/api/dev/hermes/reset");
  if (scenario === "off") return;

  const day = await (await fetch(base + "/api/day")).json();
  const task = day.items.find((t) => t.title === "Подготовить 20 аккаунтов") || day.items[0];
  const reg = day.items.find((t) => t.title.startsWith("Зарегистрировать")) || day.items[1] || task;
  const full = await (await fetch(`${base}/api/tasks/${task.id}`)).json();
  const item = full.items.find((i) => !i.done) || full.items[0];
  const T = `«${task.title}»`;

  const chat = (job, extra = {}) => ({ type: "start", job, source: "chat", task_id: task.id, run_id: "run_" + job, ...extra });
  const J = {
    think: [{ type: "start", job: "tg1", source: "telegram", title: "прокси готовы" }],
    write: [chat("c1"), { type: "state", job: "c1", state: "write" }],
    work: [chat("c2"), { type: "state", job: "c2", state: "work", tool: "mcp__taskhub__check_item", args: { item_id: item?.id } }],
    wait: [chat("c3"), { type: "state", job: "c3", state: "wait", what: `Предложил чек-лист на 8 аккаунтов в ${T} — нужно «Подтвердить»` }],
    error: [{ type: "start", job: "tg2", source: "telegram", title: "перенеси прогрев" },
      { type: "end", job: "tg2", ok: false, error: "Перенести «Отправить партию на прогрев» на завтра: задача уже закрыта" }],
    proxy: [{ type: "start", job: "tg3", source: "telegram", title: "привяжи прокси" },
      { type: "state", job: "tg3", state: "work", tool: "mcp__taskhub__update_task", args: { task_id: reg.id } }],
    digest: [{ type: "start", job: "cr1", source: "schedule", title: "Утренний дайджест", cron_id: "job_digest" },
      { type: "state", job: "cr1", state: "write" }],
  };
  await ev({ type: "hello" });
  if (scenario === "idle") return;
  if (scenario === "done") {
    await ev(...J.work);
    await mcp(base, token, "add_checklist_item", { task_id: task.id, text: "Проверить отпечатки" }); // настоящее действие — будет что откатить
    await ev({ type: "end", job: "c2", ok: true });
    return;
  }
  if (scenario === "two") { await ev(...J.wait); await ev(...J.work); return; }
  if (scenario === "many") { await ev(...J.wait); await ev(...J.proxy); await ev(...J.digest); return; }
  await ev(...J[scenario]);
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("hermes-demo.mjs")) {
  const [scenario, base, token] = process.argv.slice(2);
  if (!SCENARIOS.includes(scenario)) { console.error("сценарий: " + SCENARIOS.join(" | ")); process.exit(2); }
  await demo(scenario, base, token);
  console.log("ok", scenario);
}
