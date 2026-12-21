// Записать, что показывала строка состояния, пока работает команда: node build/watch-hbar.mjs <base> <сек> [out.json]
// Опрашивает /api/hermes/status каждые 200 мс и печатает каждое новое состояние дела.
const [base = "http://127.0.0.1:8780", secs = "120", out] = process.argv.slice(2);
const seen = [];
let last = "";
const end = Date.now() + Number(secs) * 1000;
while (Date.now() < end) {
  try {
    const st = await (await fetch(base + "/api/hermes/status")).json();
    const key = JSON.stringify(st.jobs.map((j) => [j.source, j.state, j.what]));
    if (key !== last) {
      last = key;
      const row = { t: new Date().toISOString().slice(11, 19), connected: st.connected, jobs: st.jobs.map((j) => `${j.source}/${j.state}: ${j.what}`) };
      seen.push(row);
      console.log(row.t, row.connected ? "" : "(не подключён)", row.jobs.join(" | ") || "— дел нет");
    }
  } catch (e) {
    console.log("нет ответа", e.message);
  }
  await new Promise((r) => setTimeout(r, 200));
}
if (out) (await import("node:fs")).writeFileSync(out, JSON.stringify(seen, null, 1));
