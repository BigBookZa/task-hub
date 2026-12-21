// Живая проба чата задачи на рабочем Task Hub с настоящим Hermes: node build/live-chat.mjs [base]
// Создаёт задачу «Проба чата Гермеса (удалить)», шлёт три сообщения, пишет строку состояния, в конце удаляет задачу.
const BASE = process.argv[2] || "http://127.0.0.1:8780";
const j = async (path, init) => {
  const r = await fetch(BASE + path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(body)}`);
  return body;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// строка состояния: каждое новое состояние дела
const seen = [];
let watching = true;
(async () => {
  let last = "";
  while (watching) {
    try {
      const s = await j("/api/hermes/status");
      const line = s.jobs.map((x) => `${x.source}/${x.state} «${x.what || ""}»${x.can_stop ? " [Остановить]" : ""}`).join(" | ");
      if (line && line !== last) { seen.push(`${new Date().toISOString().slice(11, 19)} ${line}`); last = line; }
    } catch {}
    await sleep(200);
  }
})();

async function turn(taskId, text, { stopAfterDelta = false } = {}) {
  await j("/api/chat", { method: "POST", body: JSON.stringify({ task_id: taskId, text }) });
  const res = await fetch(`${BASE}/api/chat/stream?task_id=${taskId}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", reply = "", stopped = false;
  const tools = [], events = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = frame.split("\n").find((l) => l.startsWith("data:"));
      if (!data || frame.startsWith("event:")) continue;
      const ev = JSON.parse(data.slice(5));
      events.push(ev.t);
      if (ev.t === "delta") {
        reply += ev.text;
        if (stopAfterDelta && !stopped && reply.length > 40) {
          stopped = true;
          await j("/api/chat/stop", { method: "POST", body: JSON.stringify({ task_id: taskId }) });
        }
      }
      if (ev.t === "tool") tools.push(ev.text);
      if (ev.t === "approval") console.log("  ! просит разрешения:", ev.text);
      if (ev.t === "done") {
        reader.cancel();
        return { reply, tools, done: ev, kinds: [...new Set(events)] };
      }
    }
  }
  return { reply, tools, done: null, kinds: [...new Set(events)] };
}

const t = await j("/api/tasks", { method: "POST", body: JSON.stringify({ title: "Проба чата Гермеса (удалить)" }) });
console.log("задача", t.id);
try {
  const t0 = Date.now();
  const a = await turn(t.id, "Добавь в чек-лист этой задачи один пункт «Проверить ответ потоком» и ответь одним коротким предложением.");
  console.log(`1) ${((Date.now() - t0) / 1000).toFixed(0)} с, события ${a.kinds.join(",")}`);
  console.log("   действия:", a.tools.join(" · "));
  console.log("   ответ:", a.reply.trim().slice(0, 300));
  console.log("   итог:", JSON.stringify(a.done));
  const after1 = await j(`/api/tasks/${t.id}`);
  console.log("   чек-лист:", after1.items.map((x) => x.text).join(" · "));

  const t1 = Date.now();
  const b = await turn(t.id, "Разбей эту задачу на 3 шага чек-листа — предложи их мне на подтверждение.");
  console.log(`2) ${((Date.now() - t1) / 1000).toFixed(0)} с, события ${b.kinds.join(",")}`);
  console.log("   действия:", b.tools.join(" · "));
  console.log("   ответ:", b.reply.trim().slice(0, 300));
  const props = await j(`/api/proposals?state=pending&task_id=${t.id}`);
  for (const p of props) console.log(`   предложение #${p.id} «${p.title}»: ${p.changes.map((c) => c.label).join(" · ")}`);
  if (props[0]) {
    const acc = await j(`/api/proposals/${props[0].id}/accept`, { method: "POST", body: JSON.stringify({}) });
    const after2 = await j(`/api/tasks/${t.id}`);
    console.log("   «Подтвердить» →", JSON.stringify(acc).slice(0, 160), "| чек-лист:", after2.items.map((x) => x.text).join(" · "));
  }

  const t2 = Date.now();
  const c = await turn(t.id, "Напиши подробный рассказ на 20 абзацев о том, как готовить прокси к работе. Ничего в Task Hub не меняй.", { stopAfterDelta: true });
  console.log(`3) ${((Date.now() - t2) / 1000).toFixed(0)} с, «Остановить» после ${c.reply.length} знаков, итог: ${JSON.stringify(c.done)}`);
  await sleep(3000);
} finally {
  watching = false;
  console.log("строка состояния:");
  for (const s of seen) console.log("  " + s);
  await j(`/api/tasks/${t.id}`, { method: "DELETE" }).then(() => console.log("тестовая задача удалена")).catch((e) => console.log("не удалить:", e.message));
}
