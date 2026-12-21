// Живая проба Sessions API Hermes: создать сессию, один ход с потоком, история, удалить. Ключ — из E:/TaskHub/.env.
//   node build/hermes-probe.mjs "<сообщение>" [out.json]
import { readFileSync, writeFileSync } from "node:fs";

const env = readFileSync("E:/TaskHub/.env", "utf8");
const key = env.match(/^TASKHUB_HERMES_KEY=(.*)$/m)[1].trim();
const base = env.match(/^TASKHUB_HERMES_URL=(.*)$/m)[1].trim();
const H = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
const msg = process.argv[2] || "Ответь одним словом: привет";
const sid = "taskhub-probe-" + Date.now().toString(16);
const log = { events: [], messages: null, session: null };

let r = await fetch(`${base}/api/sessions`, { method: "POST", headers: H, body: JSON.stringify({ id: sid, title: "Проба Task Hub" }) });
log.session = await r.json();
console.log("create", r.status);
r = await fetch(`${base}/api/sessions/${sid}/chat/stream`, { method: "POST", headers: H,
  body: JSON.stringify({ message: msg, system_message: "Это проба связи из Task Hub. Отвечай по-русски." }) });
console.log("stream", r.status);
const dec = new TextDecoder();
let buf = "";
for await (const chunk of r.body) {
  buf += dec.decode(chunk, { stream: true });
  let i;
  while ((i = buf.indexOf("\n\n")) >= 0) {
    const frame = buf.slice(0, i);
    buf = buf.slice(i + 2);
    const ev = (frame.match(/^event: (.*)$/m) || [])[1];
    const data = (frame.match(/^data: (.*)$/m) || [])[1];
    if (!ev) continue;
    let d = null;
    try { d = JSON.parse(data); } catch { d = data; }
    log.events.push({ ev, d });
    const short = JSON.stringify(d).slice(0, 160);
    if (ev !== "assistant.delta") console.log(ev, short);
  }
}
r = await fetch(`${base}/api/sessions/${sid}/messages`, { headers: H });
log.messages = await r.json();
console.log("messages", r.status, JSON.stringify(log.messages).slice(0, 1200));
r = await fetch(`${base}/api/sessions/${sid}`, { method: "DELETE", headers: H });
console.log("delete", r.status);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(log, null, 1));
