// Чат с Гермесом в панели справа. Область (scope) — какой это чат: общий чат дня, раздел («Цели», «Справочник»,
// «Реестры», «Конвейер») или объект (задача, цель, статья, реестр). В области — разговоры: текущий и прошлые (только
// для чтения), «Новый разговор» начинает чистый. Ход идёт на сервере Task Hub, здесь — его копия потоком
// (/api/chat/stream): можно уйти со страницы и вернуться. В ленте — сообщения, действия Гермеса с «Откатить»,
// предложения с «Подтвердить», его первые сообщения (уведомления).
import { ArticleEditCard } from "./kb";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, connectStep, notify, onChange, type ChatItem, type ChatScope, type ChatState, type ChatThreadInfo, type Group, type Proposal, type RunEvent, type TaskBrief } from "../api";
import { isPhone } from "../phone/usePhone";
import { hm, localDay, shortDay } from "../util";
import { Icon } from "./Icon";
import { Empty, useData, useUi } from "./ui";

/** Область чата: число — задача, строка — как есть, ничего — общий чат дня. */
export const scopeOf = (s: string | number | undefined | null) => (typeof s === "number" ? `task:${s}` : s || "day");

/** Отправить Гермесу сообщение из любого места (кнопки «Разбить на шаги», «Собрать день»). Панель откроется сама. */
export async function askHermes(scope: string | number | undefined, text: string) {
  const sc = scopeOf(scope);
  await api.chatSend(sc, text);
  window.dispatchEvent(new CustomEvent("th-chat", { detail: { scope: sc } }));
}

/** Подсказки пустого разговора — по области. */
export function suggestions(scope: string): string[] {
  const k = scope.split(":")[0];
  if (scope === "day") return ["Что у меня сегодня?", "Собери день", "Что отстаёт по целям?"];
  if (scope === "goals") return ["Что отстаёт по целям?", "Хочу завести цель"];
  if (k === "goal") return ["Как успеть к сроку?", "Разложи цель на вехи"];
  if (scope === "kb") return ["Что есть в справочнике?"];
  if (k === "article") return ["Что в статье устарело?", "Сократи статью"];
  if (scope === "registries") return ["Какие реестры есть?"];
  if (k === "registry") return ["Что в этом реестре?", "Что скоро оплачивать?"];
  if (scope === "pipeline") return ["Какие цепочки идут?", "Что застряло в цепочках?"];
  return ["Разбей эту задачу на шаги чек-листа", "С чего начать эту задачу?"];
}

export function placeholderOf(scope: string) {
  const k = scope.split(":")[0];
  return k === "task" ? "Написать Гермесу про эту задачу…" : k === "goal" ? "Написать про эту цель…"
    : k === "article" ? "Попросить Гермеса про эту статью…" : k === "registry" ? "Написать про этот реестр…" : "Написать Гермесу…";
}

interface Live {
  run?: string; // какой это ход: его просьба и ответ уже сохранены в переписке с той же меткой
  text: string;
  reply: string;
  tools: { id: string | null; text: string; state: "run" | "ok" | "fail" }[];
  approval: { text: string; command?: string } | null;
  approved: string | null;
  done: { ok: boolean; error?: string; stopped?: boolean } | null;
}

const COMMANDS: { cmd: string; label: string; text: string; task?: boolean }[] = [
  { cmd: "/ разбить", label: "разбить на шаги", text: "Разбей эту задачу на шаги чек-листа", task: true },
  { cmd: "/ перенести", label: "перенести", text: "Перенеси эту задачу на ", task: true },
  { cmd: "/ план", label: "что у меня сегодня", text: "Что у меня сегодня?" },
  { cmd: "/ собрать", label: "собрать день", text: "Собери мне день: посмотри беклог, переносы и цепочки и предложи план одним списком на подтверждение" },
  { cmd: "/ переносы", label: "разобрать переносы", text: "Разбери со мной переносы: что из них сегодня, что завтра, что в беклог" },
];

/** Немного разметки, которую пишет модель: абзацы, строки, **жирный**, `код`, пункты «- ». */
function Rich({ text }: { text: string }) {
  const inline = (s: string, k: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((p, i) =>
      p.startsWith("**") ? <b key={k + i}>{p.slice(2, -2)}</b> : p.startsWith("`") ? <code key={k + i}>{p.slice(1, -1)}</code> : <Fragment key={k + i}>{p}</Fragment>);
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, bi) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l)))
          return <ul key={bi} className="md-ul">{lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""), `${bi}-${li}-`)}</li>)}</ul>;
        return <p key={bi}>{lines.map((l, li) => <Fragment key={li}>{li > 0 && <br />}{inline(l.replace(/^#+\s*/, ""), `${bi}-${li}-`)}</Fragment>)}</p>;
      })}
    </>
  );
}

const actNote = (g: Group) => (g.source === "telegram" ? "Telegram" : g.source === "schedule" ? "по расписанию" : g.tool === "propose_changes" ? "подтверждено вами" : "");

/** mid — время стоит отдельной строкой над действиями (телефон); tg — в ней уже сказано, что это из Telegram. */
function Acts({ groups, ro, mid, tg }: { groups: Group[]; ro?: boolean; mid?: boolean; tg?: boolean }) {
  const ui = useUi();
  const note = (g: Group) => (tg && g.source === "telegram" ? "" : actNote(g));
  return (
    <div className="acts2">
      {groups.map((g) => (
        <div key={g.group_id}>
          <i className="ok" />
          <span className="tx"><span className={g.undone_by ? "gone" : ""}>{g.summary}</span>
            {mid ? note(g) && <small>{note(g)}</small> : <small>{hm(g.at)}{note(g) && ` · ${note(g)}`}</small>}</span>
          {g.undone_by ? <span className="muted" style={{ fontSize: 12.5 }}>откачено</span>
            : ro ? <Link className="undo" to="/journal">в журнале</Link>
            : <button className="undo" onClick={() => ui.undo(g.group_id)}>Откатить</button>}
        </div>
      ))}
    </div>
  );
}

export function ProposalCard({ p }: { p: Proposal }) {
  if (p.article_id && p.changes.every((c) => c.tool === "update_article")) return <ArticleEditCard p={p} />;
  return <PlainProposal p={p} />;
}

function PlainProposal({ p }: { p: Proposal }) {
  const ui = useUi();
  const [edit, setEdit] = useState(false);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [texts, setTexts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const pending = p.state === "pending";
  const run = (f: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    f().then(() => { if (done) ui.toast(done); setEdit(false); }).catch(ui.fail).finally(() => setBusy(false));
  };
  const accept = () => run(() => api.accept(p.id, [...skip], Object.fromEntries(
    Object.entries(texts).filter(([i, v]) => v.trim() && v !== p.changes[Number(i)].label))),
    `Подтверждено: ${p.title}`);
  const left = p.changes.length - skip.size;
  return (
    <div className={"conf" + (pending ? "" : " decided")} data-proposal={p.id}>
      <div className="h">{p.title}
        <span>{pending ? (isPhone() ? "ждёт вас" : "нужно подтверждение") : p.state === "accepted" ? `подтверждено ${p.decided_at ? hm(p.decided_at) : ""}` : "не надо"}</span></div>
      <ol>
        {p.changes.map((c, i) => (
          <li key={i} className={skip.has(i) ? "off" : ""}>
            {pending && edit
              ? <button className={"cb" + (skip.has(i) ? "" : " on")} role="checkbox" aria-checked={!skip.has(i)} aria-label={c.label}
                  onClick={() => setSkip((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
              : <i className={"cb" + (p.state === "accepted" ? " on" : "")} />}
            {pending && edit && c.editable
              ? <input className="inp" value={texts[i] ?? c.label} aria-label={`Пункт ${i + 1}`} disabled={skip.has(i)}
                  onChange={(e) => setTexts((t) => ({ ...t, [i]: e.target.value }))} />
              : <span className="lb">{c.label}</span>}
            {c.estimate_min ? <em>{c.estimate_min} мин</em> : null}
          </li>
        ))}
      </ol>
      {p.changes.map((c, i) => c.inside ? <div key={i} className="pwhy pin" data-testid="proposal-inside"><b>{texts[i] ?? c.label}</b><p>{c.inside}</p></div> : null)}
      {p.changes.some((c) => c.why) && (
        <div className="pwhy" data-testid="proposal-why"><b>Откуда даты</b>
          {p.changes.map((c, i) => c.why ? <p key={i}><span>{c.label}</span> — {c.why}</p> : null)}</div>
      )}
      {p.error && pending && <div className="perr">Не применилось: {p.error}</div>}
      {pending && (
        <div className="a">
          <button className="btn acc" disabled={busy || left === 0} onClick={accept}>{edit && skip.size ? `Подтвердить ${left}` : "Подтвердить"}</button>
          {edit ? <button className="btn" disabled={busy} onClick={() => { setEdit(false); setSkip(new Set()); setTexts({}); }}>Отмена</button>
            : <button className="btn" disabled={busy} onClick={() => setEdit(true)}>Изменить</button>}
          <button className="btn" disabled={busy} onClick={() => run(() => api.reject(p.id), "Предложение отклонено")}>Не надо</button>
        </div>
      )}
    </div>
  );
}

function Notice({ it, mid }: { it: Extract<ChatItem, { kind: "notice" }>; mid?: boolean }) {
  const tg = it.sent_at ? `в Telegram ${hm(it.sent_at)}` : it.error ? `в Telegram не ушло: ${it.error}`
    : it.due_at && new Date(it.due_at).getTime() > Date.now() + 60000 ? `в Telegram после тихих часов, в ${hm(it.due_at)}` : "отправляется в Telegram";
  return <div className="say first"><small>{mid ? "" : `${hm(it.at)} · `}написал первым · {tg}</small><Rich text={it.text} /></div>;
}

/** mid — сегодняшний день: время пишется отдельной строкой по центру, если после прошлой прошло 10 минут (телефон).
 * Без mid время стоит в каждом сообщении (панель на компьютере). */
export function Timeline({ items, ro, mid }: { items: ChatItem[]; ro?: boolean; mid?: string }) {
  // подряд идущие действия — одним блоком, как в макете
  const out: ReactNode[] = [];
  let acts: Group[] = [];
  let shown = 0, tg = false;
  const flush = (k: string) => { if (acts.length) { out.push(<Acts key={"a" + k} groups={acts} ro={ro} mid={!!mid} tg={tg} />); acts = []; } };
  const stamp = (k: number, at: string | null, telegram = false) => {
    const ms = mid && at ? Date.parse(at) : 0;
    if (!mid || !at || (shown && ms - shown < 600000)) return;
    flush("t" + k);
    shown = ms;
    tg = telegram;
    out.push(<time key={"t" + k} className="st-day" dateTime={at}>{localDay(at) === mid ? "" : `${shortDay(localDay(at))}, `}{hm(at)}{telegram ? ", Telegram" : ""}</time>);
  };
  items.forEach((it, i) => {
    if (it.kind === "act") { stamp(i, it.at, it.group.source === "telegram"); acts.push(it.group); return; }
    flush(String(i));
    stamp(i, it.at);
    if (it.kind === "msg" && it.role === "me") out.push(<div key={i} className="u">{!mid && <small>{it.at ? hm(it.at) : ""}</small>}{it.text}</div>);
    else if (it.kind === "msg") {
      out.push(
        <div key={i} className="say">
          {it.tools && it.tools.length > 0 && <div className="tl">{it.tools.map((t, k) => <span key={k}><i className="ok" />{t}</span>)}</div>}
          {it.text && <>{!mid && <small>{it.at ? hm(it.at) : ""}</small>}<Rich text={it.text} /></>}
        </div>);
    } else if (it.kind === "proposal") out.push(<ProposalCard key={i} p={it.proposal} />);
    else if (it.kind === "notice") out.push(<Notice key={i} it={it} mid={!!mid} />);
  });
  flush("end");
  return <>{out}</>;
}

/** Одинаковые действия хода — одной строкой со счётчиком: «Выполняет код ×12». Идёт, пока идёт хоть одно. */
function groupTools(tools: Live["tools"]) {
  const out: { text: string; state: Live["tools"][number]["state"]; n: number }[] = [];
  for (const t of tools) {
    const g = out.find((x) => x.text === t.text);
    if (!g) { out.push({ text: t.text, state: t.state, n: 1 }); continue; }
    g.n += 1;
    if (t.state === "run" || (t.state === "fail" && g.state !== "run")) g.state = t.state;
  }
  return out;
}

export function LiveRun({ live, scope }: { live: Live; scope: string }) {
  const ui = useUi();
  const [sent, setSent] = useState(false);
  const typing = !live.done;
  return (
    <>
      <div className="u"><small>сейчас</small>{live.text}</div>
      {live.tools.length > 0 && (
        <div className="tl live">{groupTools(live.tools).map((t, k) => (
          <span key={k} data-state={t.state}>{t.state === "run" ? <i className="spin" /> : t.state === "ok" ? <i className="ok" /> : <i className="no" />}{t.text}{t.n > 1 && <em className="tn">×{t.n}</em>}</span>
        ))}</div>
      )}
      {live.approval && !live.approved && !live.done && (
        <div className="conf ask">
          <div className="h">Гермес просит разрешения <span>ждёт вас</span></div>
          <div className="askb">{live.approval.text}{live.approval.command && <code>{live.approval.command}</code>}</div>
          <div className="a">
            <button className="btn acc" disabled={sent} onClick={() => { setSent(true); api.chatApproval(scope, "once").catch((e) => { setSent(false); ui.fail(e); }); }}>Разрешить один раз</button>
            <button className="btn" disabled={sent} onClick={() => { setSent(true); api.chatApproval(scope, "deny").catch((e) => { setSent(false); ui.fail(e); }); }}>Запретить</button>
          </div>
        </div>
      )}
      {(live.reply || typing) && (
        <div className="say"><small>Гермес{typing ? " пишет…" : ""}</small>
          {live.reply ? <Rich text={live.reply} /> : null}{typing && <span className="typing" aria-hidden="true" />}</div>
      )}
      {live.done && !live.done.ok && (
        <div className={"say note" + (live.done.stopped ? "" : " err")}>{live.done.stopped ? "Остановлено." : live.done.error || "Ход прервался."}</div>
      )}
    </>
  );
}

function TaskPicker({ onPick, onClose }: { onPick: (t: TaskBrief) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<TaskBrief[]>([]);
  useEffect(() => {
    let off = false;
    const h = window.setTimeout(() => {
      (q.trim() ? api.tasks({ q }) : api.day().then((d) => d.items)).then((r) => { if (!off) setList(r.slice(0, 8)); }).catch(() => {});
    }, 120);
    return () => { off = true; window.clearTimeout(h); };
  }, [q]);
  return (
    <div className="cmenu" role="dialog" aria-label="Задача для Гермеса">
      <input className="inp" autoFocus value={q} placeholder="Найти задачу…" aria-label="Найти задачу" onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onClose(); if (e.key === "Enter" && list[0]) onPick(list[0]); }} />
      <div className="cml">
        {list.length ? list.map((t) => <button key={t.id} className="ci" onClick={() => onPick(t)}>{t.title}</button>)
          : <span className="muted">Ничего не нашлось</span>}
      </div>
    </div>
  );
}

/** «Прошлые разговоры»: список с датой и первым сообщением; щелчок открывает разговор только для чтения. */
function PastList({ scope, current, onPick, onClose }: { scope: string; current: number | null; onPick: (t: ChatThreadInfo) => void; onClose: () => void }) {
  const [list, setList] = useState<ChatThreadInfo[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { api.chatThreads(scope).then((r) => setList(r.threads)).catch(() => setList([])); }, [scope]);
  useEffect(() => {
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest("[data-past-btn]")) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  return (
    <div className="pop" role="menu" aria-label="Прошлые разговоры" ref={ref} data-testid="past-list">
      <div className="pg">{scope === "day" ? "Общий чат: каждое утро новый" : "Новый — по кнопке или после 7 дней тишины"}</div>
      <div className="pl">
        {list === null ? <div className="pe">Загружаю…</div> : list.length === 0 ? <div className="pe">Прошлых разговоров ещё нет.</div>
          : list.map((t) => (
            <button key={t.id} role="menuitem" className={t.id === current || (current === null && t.current) ? "cur" : ""} onClick={() => onPick(t)}>
              <b>{t.label}</b><span>{t.title ? `«${t.title}»` : "без сообщений"}</span>{t.msgs ? <em>{t.msgs} сообщ.</em> : <em />}
            </button>
          ))}
      </div>
      <div className="pf">Гермес видит только текущий разговор. Старый найдёт, если попросить: «что мы вчера решили про П-08».</div>
    </div>
  );
}

/** Чат не настроен: как подключить — зависит от того, установка это или ПК разработки (meta.dev). */
export function NotConfigured() {
  const [meta] = useData(api.meta);
  return <Empty sm avatar title="Чат с Гермесом не настроен"
    text={`Task Hub не знает адрес API-сервера Гермеса. ${connectStep(meta?.dev, " и перезапустите Task Hub")}.`} />;
}

// Последний ответ чата по области: при переходе по меню панель сразу показывает прошлый разговор, а не пустую.
const lastChat = new Map<string, ChatState>();
/** Прошлое состояние чата области — без «идёт ход»: идёт ли он сейчас, скажет свежий ответ. */
export function chatPeek(scope: string, view: number | null = null): ChatState | null {
  const c = lastChat.get(`${scope}|${view ?? ""}`);
  return c ? { ...c, busy: false, pending: null } : null;
}

/** Разговор области: лента, ход потоком, «Отправить», «Остановить», «Новый разговор», прошлые. Вид у панели на
 * компьютере и у экрана на телефоне свой, разговор — один. */
export function useChat(scope: string, onInfo?: (s: ChatScope | null) => void) {
  const ui = useUi();
  const [st, setSt] = useState<ChatState | null>(() => chatPeek(scope));
  const [live, setLive] = useState<Live | null>(null);
  const [text, setText] = useState("");
  const [view, setView] = useState<number | null>(null); // прошлый разговор, открытый для чтения
  const [past, setPast] = useState(false);
  const [fresh, setFresh] = useState(false); // только что нажали «Новый разговор»
  const es = useRef<EventSource | null>(null);

  const load = useCallback(() => api.chat(scope, view ?? undefined).then((r) => { lastChat.set(`${scope}|${view ?? ""}`, r); setSt(r); onInfo?.(r.scope); }).catch(() => {}), [scope, view, onInfo]);

  const attach = useCallback(() => {
    es.current?.close();
    const src = new EventSource(api.chatStreamUrl(scope));
    es.current = src;
    let cur: Live = { text: "", reply: "", tools: [], approval: null, approved: null, done: null };
    const put = () => setLive({ ...cur, tools: [...cur.tools] });
    src.addEventListener("idle", () => { src.close(); setLive(null); load(); });
    src.addEventListener("user", (e) => { const d = JSON.parse((e as MessageEvent).data); cur.text = d.text; cur.run = d.run; put(); });
    src.onmessage = (e) => {
      const ev = JSON.parse(e.data) as RunEvent;
      if (ev.t === "delta") cur.reply += ev.text;
      else if (ev.t === "tool") cur.tools.push({ id: ev.id, text: ev.text, state: "run" });
      else if (ev.t === "tool_done") {
        const t = cur.tools.find((x) => x.id === ev.id && x.state === "run") || [...cur.tools].reverse().find((x) => x.state === "run");
        if (t) t.state = ev.ok ? "ok" : "fail";
        notify(); // Гермес что-то поменял — экраны перечитают данные
      } else if (ev.t === "approval") cur = { ...cur, approval: { text: ev.text, command: ev.command }, approved: null };
      else if (ev.t === "approved") cur.approved = ev.choice;
      else if (ev.t === "done") {
        cur.done = { ok: ev.ok, error: ev.error, stopped: ev.stopped };
        cur.tools.forEach((t) => { if (t.state === "run") t.state = "ok"; });
        src.close();
        es.current = null;
        put();
        load().then(() => setLive((l) => (l && l.done && l.done.ok ? null : l)));
        notify();
        return;
      }
      put();
    };
    src.onerror = () => { src.close(); es.current = null; load(); };
  }, [scope, load]);

  useEffect(() => {
    setLive(null);
    setSt(chatPeek(scope, view));
    setFresh(false);
    setPast(false);
    load().then(() => {});
    return () => { es.current?.close(); es.current = null; };
  }, [scope, view, load]);
  useEffect(() => { setView(null); }, [scope]);
  // ход уже идёт (начат на другой странице или вкладке) — подключиться
  useEffect(() => { if (st?.busy && !es.current && view === null) attach(); }, [st?.busy, attach, view]);
  useEffect(() => onChange(() => { if (!es.current) load(); }), [load]);
  useEffect(() => {
    const h = (e: Event) => { if (((e as CustomEvent).detail?.scope ?? "day") === scope) { setView(null); attach(); } };
    window.addEventListener("th-chat", h);
    return () => window.removeEventListener("th-chat", h);
  }, [scope, attach]);
  // ход на экране идёт потоком — из переписки его же сообщения второй раз не показывать
  const items = (st?.items || []).filter((x) => !(live && x.kind === "msg" && x.run && (live.run ? x.run === live.run : st?.busy)));
  const sig = `${items.length}-${live?.reply.length}-${live?.tools.length}-${!!live?.approval}-${!!live?.done}-${view}`;

  const ro = !!st?.read_only;
  const busy = !!(live && !live.done) || !!st?.busy;
  /** true — ушло. */
  const send = (t = text): boolean => {
    const msg = t.trim();
    if (!msg || busy || ro) return false;
    setText("");
    setFresh(false);
    setLive({ text: msg, reply: "", tools: [], approval: null, approved: null, done: null });
    api.chatSend(scope, msg).then(attach).catch((e) => { setLive(null); setText(msg); ui.fail(e); });
    return true;
  };
  const stop = () => api.chatStop(scope).catch(ui.fail);
  const fresher = () => {
    setPast(false);
    api.chatNew(scope).then(() => { setView(null); setFresh(true); setLive(null); return load(); }).catch(ui.fail);
  };
  return { st, items, live, text, setText, view, setView, past, setPast, fresh, sig, ro, busy, send, stop, fresher };
}

export function Chat({ scope, connected, onInfo }: { scope: string; connected: boolean; onInfo?: (s: ChatScope | null) => void }) {
  const chat = useChat(scope, onInfo);
  const { st, items, live, text, setText, view, setView, past, setPast, fresh, sig, ro, busy, stop, fresher } = chat;
  const [menu, setMenu] = useState<"cmd" | "task" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLTextAreaElement>(null);
  const kind = scope.split(":")[0];
  const isTask = kind === "task";
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [sig]);
  const send = (t?: string) => { if (chat.send(t)) setMenu(null); };
  const cmds = useMemo(() => COMMANDS.filter((c) => (isTask ? true : !c.task)), [isTask]);
  const chips = isTask ? cmds.filter((c) => c.task) : [];
  const useCmd = (c: (typeof COMMANDS)[number]) => {
    setMenu(null);
    if (c.text.endsWith(" ")) { setText(c.text); window.setTimeout(() => inp.current?.focus(), 0); } else send(c.text);
  };
  const prefill = (t: string) => { setText(t); window.setTimeout(() => inp.current?.focus(), 0); };

  const empty = !items.length && !live;
  const hasThread = !!st?.thread && !ro;
  return (
    <>
      <div className="cbar">
        <button className={"btn sm ghost" + (past ? " open" : "")} data-past-btn aria-haspopup="menu" aria-expanded={past}
          disabled={!st || (!st.past && !st.thread)} onClick={() => setPast((v) => !v)}>
          <Icon n="clock" size={14} />Прошлые разговоры<Icon n="chev" size={12} /></button>
        <button className="btn sm ghost" onClick={fresher} disabled={!hasThread || busy}
          title={hasThread ? "Текущий разговор уйдёт в «Прошлые», новый начнётся с чистого листа" : "Разговор и так новый"}>
          <Icon n="plus" size={14} />Новый разговор</button>
        {past && st && <PastList scope={scope} current={view ?? st.thread?.id ?? null} onClose={() => setPast(false)}
          onPick={(t) => { setPast(false); setView(t.current ? null : t.id); }} />}
      </div>
      <div className={"st" + (ro ? " old" : "")} ref={box} aria-live="polite" data-testid="chat-stream">
        {ro && st?.thread && (
          <div className="ro" data-testid="chat-readonly"><Icon n="lock" size={14} />{st.thread.label} · только чтение
            <button className="lnk" onClick={() => setView(null)}>К текущему →</button></div>
        )}
        {st && !st.configured ? (
          <div style={{ margin: "auto" }}>
            <NotConfigured />
            {items.length > 0 && <Timeline items={items} ro={ro} />}
          </div>
        ) : empty && !ro ? (
          fresh || st?.past || !(isTask || scope === "day") ? (
            <div className="fresh-empty" data-testid="chat-fresh"><b>{fresh || st?.past ? "Новый разговор" : `Гермес: ${st?.scope.label.toLowerCase() || ""}`}</b>
              {fresh || st?.past ? "Прошлые темы сюда не переходят. Задачи, цели и справочник Гермес берёт из Task Hub, а разговор начинается с чистого листа."
                : "Здесь разговор только про этот раздел — в других чатах его нет."}
              <div className="sugg">{suggestions(scope).map((t) => <button key={t} className="chip" onClick={() => send(t)}>{t}</button>)}</div></div>
          ) : (
            <div style={{ margin: "auto" }}>
              {isTask
                ? <Empty sm avatar title="Спросите про задачу" text="Гермес видит задачу, цепочку и подсказку.">
                    <button className="chip" onClick={() => send("Разбей эту задачу на шаги чек-листа")}>Разбей на шаги</button>
                    <button className="chip" onClick={() => send("С чего начать эту задачу?")}>С чего начать?</button>
                  </Empty>
                : <Empty sm avatar title={connected ? "Гермес на связи" : "Гермес не отвечает"}
                    text={connected ? "Утром он пришлёт план в Telegram. Здесь появятся его действия по задачам — с кнопками «Откатить» и «Подтвердить»."
                      : "Его шлюз не запущен. Когда он вернётся, здесь появятся его ответы и действия."} />}
            </div>
          )
        ) : (
          <>
            <Timeline items={items} ro={ro} />
            {live && !ro && <LiveRun live={live} scope={scope} />}
          </>
        )}
        {st?.error && <div className="say note err">Не удалось прочитать переписку: {st.error}</div>}
      </div>
      {ro ? (
        <div className="comp roc" data-testid="chat-roc"><p>Это прошлый разговор: сюда не пишут. Чтобы продолжить тему, напишите в текущем, например «вернёмся к вчерашнему плану» — Гермес найдёт этот разговор.</p>
          <button className="btn sm" onClick={() => setView(null)}>К текущему разговору</button></div>
      ) : (
        <div className="comp">
          {menu === "cmd" && (
            <div className="cmenu" role="menu" aria-label="Команды">
              {cmds.map((c) => <button key={c.cmd} className="ci" role="menuitem" onClick={() => useCmd(c)}><b>{c.cmd}</b> {c.label}</button>)}
            </div>
          )}
          {menu === "task" && <TaskPicker onClose={() => setMenu(null)} onPick={(t) => { setMenu(null); setText((x) => `${x}${x && !x.endsWith(" ") ? " " : ""}«${t.title}» (задача №${t.id}) `); inp.current?.focus(); }} />}
          <textarea ref={inp} className="ph2" rows={Math.min(5, Math.max(1, text.split("\n").length))} value={text} disabled={st ? !st.configured : false}
            placeholder={placeholderOf(scope)} aria-label="Сообщение Гермесу"
            onChange={(e) => { const v = e.target.value; setText(v); if (v === "/") setMenu("cmd"); else if (v.endsWith("@")) setMenu("task"); else if (menu === "cmd" && !v.startsWith("/")) setMenu(null); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (menu === "cmd" && text.startsWith("/")) { const c = cmds.find((x) => x.cmd.replace(" ", "").startsWith(text.replace(" ", ""))); if (c) useCmd(c); } else send(); }
              if (e.key === "Escape") setMenu(null);
            }} />
          <div className="rw">
            {isTask ? chips.map((c) => <button key={c.cmd} className="chip" onClick={() => useCmd(c)} disabled={busy}>{c.cmd}</button>)
              : kind === "article" ? <>
                  <button className="chip" onClick={() => prefill("Добавь шаг: ")}>добавь шаг</button>
                  <button className="chip" onClick={() => send("Сократи статью: убери повторы, смысл оставь")} disabled={busy}>сократи</button>
                </>
              : <>
                  <button className="chip" onClick={() => setMenu(menu === "task" ? null : "task")}>@ задача</button>
                  <button className="chip" onClick={() => setMenu(menu === "cmd" ? null : "cmd")}>/ команда</button>
                </>}
            {busy
              ? <button className="send stop" onClick={stop} title="Остановить" aria-label="Остановить ответ Гермеса"><i /></button>
              : <button className="send" onClick={() => send()} disabled={!text.trim()} title="Отправить (Enter)" aria-label="Отправить"><Icon n="up" size={14} /></button>}
          </div>
        </div>
      )}
    </>
  );
}
