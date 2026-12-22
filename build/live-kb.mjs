// Живая проба справочника на рабочем Task Hub с настоящим Hermes: node build/live-kb.mjs [base]
// Создаёт статью «Проба статьи Гермеса (удалить)», просит Гермеса предложить правку (карточку отклоняет), спрашивает
// факт, который есть только в этой статье (Гермес должен найти её поиском), в конце удаляет статью.
// Ваши статьи и ваши карточки «Подтвердить» до и после пробы сравниваются.
import { closeSync, openSync, readSync, statSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8780";
const TITLE = "Проба статьи Гермеса (удалить)";
const CODE = String(1000 + Math.floor(Math.random() * 9000)); // новый на каждый запуск: Гермес помнит прошлые пробы и не должен отвечать по памяти
const BODY = `Проверочная статья для живой пробы, её удалит скрипт.

### Порядок
1. Возьмите номер в сервисе SMS-активаций.
2. Если код не пришёл за 3 минуты — отмените номер.
3. Код проверки склада для пробы — ${CODE}.
`;
const j = async (path, init) => {
  const r = await fetch(BASE + path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(body)}`);
  return body;
};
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
// ответ — из ленты чата (поток отдаёт его не всегда по кускам), инструменты Task Hub — из журнала сервиса
const LOG = "E:/TaskHub/logs/taskhub.log";
const logSize = () => { try { return statSync(LOG).size; } catch { return 0; } };
async function say(text) {
  const before = await j("/api/chat");
  const n = before.items?.length || 0;
  const from = logSize();
  await j("/api/chat", { method: "POST", body: JSON.stringify({ text }) });
  const r = await listen(n);
  const after = await j("/api/chat");
  const msg = after.items.slice(n).filter((x) => x.kind === "msg" && x.role === "hermes").at(-1);
  const buf = Buffer.alloc(Math.max(0, logSize() - from));
  if (buf.length) { const fd = openSync(LOG, "r"); readSync(fd, buf, 0, buf.length, from); closeSync(fd); }
  const mcp = [...buf.toString("utf8").matchAll(/MCP-инструмент (\w+)/g)].map((m) => m[1]);
  return { reply: msg?.text || r.reply, tools: [...(msg?.tools || r.tools), ...mcp.map((x) => "mcp:" + x)] };
}

// ваши статьи и карточки до пробы
const snap = async () => {
  const list = await j("/api/kb");
  const arts = {};
  for (const a of [...list.guide, ...list.quick]) {
    if (a.title === TITLE) continue;
    const full = await j(`/api/kb/articles/${a.id}`);
    arts[a.id] = JSON.stringify({ t: full.title, v: full.version, b: full.body, s: full.section, k: full.kind, c: full.comments.length });
  }
  const props = {};
  for (const p of await j("/api/proposals?state=pending")) props[p.id] = `${p.state}|${p.title}`;
  return { arts, props };
};
const mine = await snap();
const titles = Object.values(mine.arts).map((x) => JSON.parse(x).t);
const settings = await j("/api/settings");
const mode = settings.hermes_kb || "propose";
console.log(`ваших статей: ${titles.length}, карточек «Подтвердить»: ${Object.keys(mine.props).length}, правки справочника: ${mode === "allow" ? "Гермес меняет сам" : "только предлагать"}`);
const startedAt = new Date().toISOString();
const a = await j("/api/kb/articles", { method: "POST", body: JSON.stringify({ title: TITLE, kind: "guide", section: "Проба", body: BODY }) });
console.log(`статья #${a.id} «${a.title}», версия ${a.version}`);
try {
  // 1. правка статьи: только карточка с «было / стало» и причиной, текст не меняется до «Принять»
  let t0 = Date.now();
  const r1 = await say(`В справочнике Task Hub есть статья #${a.id} «${TITLE}». Предложи правку только этой статьи: в шаге 2 «3 минуты» замени на «5 минут» — сервис SMS стал отвечать медленнее. Другие статьи не трогай. Ответь одним коротким предложением.`);
  console.log(`1) ${((Date.now() - t0) / 1000).toFixed(0)} с · действия: ${r1.tools.join(" · ")}`);
  console.log("   ответ:", r1.reply.trim().slice(0, 300));
  const after1 = await j(`/api/kb/articles/${a.id}`);
  if (mode === "allow") {
    check(after1.version === 2 && after1.body.includes("5 минут"), `режим «меняет сам»: версия ${after1.version} от Гермеса`);
    const entry = (await j("/api/journal")).find((x) => x.actor === "hermes" && x.at >= startedAt && x.summary.includes(TITLE));
    check(!!entry, `в журнале Гермеса: ${entry ? entry.summary : "нет записи"}`);
  } else {
    const cards = after1.proposals.filter((p) => p.state === "pending");
    check(cards.length > 0, `карточек правки на статье: ${cards.length}`);
    for (const p of cards) {
      const kb = p.changes.filter((c) => c.tool === "update_article");
      const pieces = kb.flatMap((c) => c.diff || []);
      console.log(`   #${p.id} «${p.title}»: ${pieces.map((d) => `«${d.del}» → «${d.ins}»`).join("; ")} · почему: ${kb.map((c) => c.why).find(Boolean) || "—"}`);
      check(pieces.some((d) => d.del.includes("3") && d.ins.includes("5")), "в карточке «было 3 минуты / стало 5 минут»");
      check(kb.some((c) => (c.why || "").trim().length > 0), "у правки есть причина");
    }
    check(after1.body === BODY && after1.version === 1, "без «Принять» текст статьи и версия не изменились");
    check(r1.tools.some((x) => /^mcp:(propose_article_edit|propose_changes)$/.test(x)), "правка пришла через MCP (propose_article_edit в журнале сервиса)");
    const counts = await j("/api/counts");
    check(counts.kb_pending >= cards.length, `счётчик «правки» в меню: ${counts.kb_pending}`);
    for (const p of cards) await j(`/api/proposals/${p.id}/reject`, { method: "POST", body: "{}" });
  }

  // 2. вопрос по статье: факт есть только в ней, Гермес находит её поиском справочника
  t0 = Date.now();
  const r2 = await say("Какой код проверки склада указан в нашем справочнике Task Hub? Найди в справочнике и ответь одним предложением.");
  console.log(`2) ${((Date.now() - t0) / 1000).toFixed(0)} с · действия: ${r2.tools.join(" · ")}`);
  console.log("   ответ:", r2.reply.trim().slice(0, 300));
  check(r2.tools.some((x) => /^mcp:(search_articles|get_article)$/.test(x)), "Гермес искал в справочнике (search_articles / get_article в журнале сервиса)");
  check(r2.reply.includes(CODE), `в ответе код ${CODE} из статьи`);
} finally {
  await j(`/api/kb/articles/${a.id}`, { method: "DELETE" }).then(() => console.log("тестовая статья удалена")).catch((e) => console.log("не удалить:", e.message));
  const gone = await fetch(`${BASE}/api/kb/articles/${a.id}`);
  check(gone.status === 404, "тестовой статьи больше нет");
  const after = await snap();
  const changed = Object.keys(mine.arts).filter((id) => mine.arts[id] !== after.arts[id]);
  check(!changed.length, `ваши статьи не изменились${changed.length ? ": изменены #" + changed.join(", #") : ` (${titles.length})`}`);
  const lost = Object.keys(mine.props).filter((id) => mine.props[id] !== after.props[id]);
  check(!lost.length, `ваши карточки «Подтвердить» на месте${lost.length ? ": изменены #" + lost.join(", #") : ` (${Object.keys(mine.props).length})`}`);
  const touched = (await j("/api/journal")).filter((x) => x.at >= startedAt && x.actor === "hermes" && titles.some((n) => x.summary.includes(`«${n}»`)));
  check(!touched.length, `Гермес не трогал ваши статьи${touched.length ? ": " + touched.map((x) => x.summary).join(" | ") : ""}`);
  console.log(fail ? `LIVE KB FAIL (${pass} ok, ${fail} fail)` : `LIVE KB OK (${pass})`);
  process.exitCode = fail ? 1 : 0;
}
