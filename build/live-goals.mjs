// Живая проба целей на рабочем Task Hub с настоящим Hermes: node build/live-goals.mjs [base]
// Создаёт цель «Проба цели Гермеса (удалить)», проверяет задание «Task Hub · Цели», просит Гермеса записать значение
// (и откатывает его по журналу), просит пересчитать вехи (карточку отклоняет), в конце удаляет цель.
const BASE = process.argv[2] || "http://127.0.0.1:8780";
const NAME = "Проба цели Гермеса (удалить)";
const j = async (path, init) => {
  const r = await fetch(BASE + path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(body)}`);
  return body;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (ok, what) => { console.log(`   ${ok ? "OK  " : "FAIL"} ${what}`); ok ? pass++ : fail++; };

// общий чат (без задачи): читать поток до «done»
async function listen(since = 0) {
  const res = await fetch(`${BASE}/api/chat/stream?since=${since}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", reply = "";
  const tools = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 300_000) {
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
      if (ev.t === "delta") reply += ev.text;
      if (ev.t === "tool") tools.push(ev.text);
      if (ev.t === "approval") console.log("   ! просит разрешения:", ev.text);
      if (ev.t === "done") { reader.cancel(); return { reply, tools, done: ev }; }
    }
  }
  return { reply, tools, done: null };
}
async function say(text) {
  const before = await j("/api/chat");
  await j("/api/chat", { method: "POST", body: JSON.stringify({ text }) });
  return listen(before.items?.length || 0);
}

// ваши цели до пробы: после неё они должны остаться такими же, а Гермес не должен их трогать даже с откатом
const snap = async () => {
  const list = await j("/api/goals");
  const out = {};
  for (const x of [...list.goals, ...list.archive]) {
    if (x.name === NAME) continue;
    const full = await j(`/api/goals/${x.id}`);
    out[x.id] = JSON.stringify({ n: full.name, v: full.values, m: full.milestones?.map((m) => [m.id, m.name, m.day, m.done]), main: full.is_main, st: full.state });
  }
  return out;
};
const mine = await snap();
const names = Object.values(mine).map((x) => JSON.parse(x).n);
const startedAt = new Date().toISOString();
const g = await j("/api/goals", { method: "POST", body: JSON.stringify({
  name: NAME, kind: "rate", target: 30, unit: "постов", period: "month",
  rules: "Раскачка канала до 30 постов в месяц: 2 месяца\nОдин пост готовится 2 дня\nПервый платный пост — когда темп 30 в месяц",
}) });
console.log(`цель #${g.id} «${g.name}», главная: ${g.is_main}`);
try {
  // 1. задание дайджеста целей в Hermes
  await sleep(1500);
  const sync = await j("/api/digest/sync", { method: "POST", body: "{}" });
  const job = (sync.jobs || []).find((x) => x.name === "Task Hub · Цели");
  check(sync.ok && !!job, `задание «Task Hub · Цели» в Hermes: ${job ? JSON.stringify(job.schedule) + " · следующий запуск " + job.next_run_at : sync.error || "нет"}`);

  // 2. значение фразой
  let t0 = Date.now();
  const a = await say(`По цели #${g.id} «${NAME}» (только по ней, другие цели не трогай): за декабрь 12 постов. Запиши и ответь одним коротким предложением.`);
  console.log(`1) ${((Date.now() - t0) / 1000).toFixed(0)} с · действия: ${a.tools.join(" · ")}`);
  console.log("   ответ:", a.reply.trim().slice(0, 300));
  const g1 = await j(`/api/goals/${g.id}`);
  check(g1.value === 12, `значение цели после фразы: ${g1.value_text} (${g1.signal.text})`);
  const journal = await j("/api/journal");
  const entry = journal.find((x) => x.actor === "hermes" && x.tool === "set_goal_value" && x.summary.includes(NAME));
  check(!!entry, `в журнале Гермеса: ${entry ? entry.summary : "нет записи"}`);
  if (entry) {
    await j(`/api/journal/${entry.group_id}/undo`, { method: "POST", body: "{}" });
    const g2 = await j(`/api/goals/${g.id}`);
    check(g2.value === null || g2.value === 0, `после «Откатить»: ${g2.value_text}`);
  }

  // 3. «Пересчитать вехи» → карточка «Подтвердить» с датами и «Откуда даты»
  t0 = Date.now();
  const before = await j("/api/chat");
  await j(`/api/goals/${g.id}/replan`, { method: "POST", body: "{}" });
  const b = await listen(before.items?.length || 0);
  console.log(`2) ${((Date.now() - t0) / 1000).toFixed(0)} с · действия: ${b.tools.join(" · ")}`);
  console.log("   ответ:", b.reply.trim().slice(0, 400));
  const props = (await j("/api/proposals?state=pending")).filter((p) => p.goal_id === g.id);
  check(props.length > 0, `карточек «Подтвердить» по цели: ${props.length}`);
  for (const p of props) {
    console.log(`   #${p.id} «${p.title}»`);
    for (const c of p.changes) console.log(`     · ${c.label}${c.why ? " — откуда: " + c.why : ""}`);
    check(p.changes.some((c) => c.tool === "create_milestone" && /\d\d\.\d\d\.\d{4}/.test(c.label)), "в карточке есть вехи с датами");
    check(p.changes.filter((c) => c.tool === "create_milestone").every((c) => c.why), "у каждой вехи есть «Откуда дата»");
    await j(`/api/proposals/${p.id}/reject`, { method: "POST", body: "{}" });
  }
  const g3 = await j(`/api/goals/${g.id}`);
  check((g3.milestones || []).length === 0, "без «Подтвердить» вехи не созданы");
} finally {
  const after = await snap();
  const changed = Object.keys(mine).filter((id) => mine[id] !== after[id]);
  check(!changed.length, `ваши цели не изменились${changed.length ? ": изменены #" + changed.join(", #") : ` (${names.length})`}`);
  const touched = (await j("/api/journal")).filter((x) => x.at >= startedAt && x.actor === "hermes" && names.some((n) => x.summary.includes(`«${n}»`)));
  check(!touched.length, `Гермес не трогал ваши цели${touched.length ? ": " + touched.map((x) => x.summary).join(" | ") : ""}`);
  await j(`/api/goals/${g.id}`, { method: "DELETE" }).then(() => console.log("тестовая цель удалена")).catch((e) => console.log("не удалить:", e.message));
  await sleep(1500);
  const s2 = await j("/api/digest/sync", { method: "POST", body: "{}" }).catch(() => ({}));
  console.log("задание «Task Hub · Цели» после удаления:", (s2.jobs || []).some((x) => x.name === "Task Hub · Цели") ? "осталось" : "убрано");
  console.log(fail ? `LIVE GOALS FAIL (${pass} ok, ${fail} fail)` : `LIVE GOALS OK (${pass})`);
  process.exitCode = fail ? 1 : 0;
}
