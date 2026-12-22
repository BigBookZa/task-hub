// Чат с Гермесом в панели справа: общий (на всех экранах) и свой у каждой задачи. Ход идёт на сервере Task Hub,
// здесь — его копия потоком (/api/chat/stream): можно уйти со страницы и вернуться. В ленте — сообщения, действия
// Гермеса с «Откатить», предложения с «Подтвердить», его первые сообщения (уведомления).
import { ArticleEditCard } from "./kb";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, notify, onChange, type ChatItem, type ChatState, type Group, type Proposal, type RunEvent, type TaskBrief } from "../api";
import { hm } from "../util";
import { Icon } from "./Icon";
import { Empty, useUi } from "./ui";

/** Отправить Гермесу сообщение из любого места (кнопки «Разбить на шаги», «Собрать день»). Панель откроется сама. */
export async function askHermes(taskId: number | undefined, text: string) {
  await api.chatSend(taskId, text);
  window.dispatchEvent(new CustomEvent("th-chat", { detail: { taskId: taskId ?? null } }));
}

interface Live {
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

function Acts({ groups }: { groups: Group[] }) {
  const ui = useUi();
  return (
    <div className="acts2">
      {groups.map((g) => (
        <div key={g.group_id}>
          <i className="ok" />
          <span className="tx"><span className={g.undone_by ? "gone" : ""}>{g.summary}</span>
            <small>{hm(g.at)}{g.source === "telegram" ? " · Telegram" : g.source === "schedule" ? " · по расписанию" : g.tool === "propose_changes" ? " · подтверждено вами" : ""}</small></span>
          {g.undone_by ? <span className="muted" style={{ fontSize: 12.5 }}>откачено</span>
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
        <span>{pending ? "нужно подтверждение" : p.state === "accepted" ? `подтверждено ${p.decided_at ? hm(p.decided_at) : ""}` : "не надо"}</span></div>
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

function Notice({ it }: { it: Extract<ChatItem, { kind: "notice" }> }) {
  const tg = it.sent_at ? `в Telegram ${hm(it.sent_at)}` : it.error ? `в Telegram не ушло: ${it.error}`
    : it.due_at && new Date(it.due_at).getTime() > Date.now() + 60000 ? `в Telegram после тихих часов, в ${hm(it.due_at)}` : "отправляется в Telegram";
  return <div className="say first"><small>{hm(it.at)} · написал первым · {tg}</small><Rich text={it.text} /></div>;
}

function Timeline({ items }: { items: ChatItem[] }) {
  // подряд идущие действия — одним блоком, как в макете
  const out: ReactNode[] = [];
  let acts: Group[] = [];
  const flush = (k: string) => { if (acts.length) { out.push(<Acts key={"a" + k} groups={acts} />); acts = []; } };
  items.forEach((it, i) => {
    if (it.kind === "act") { acts.push(it.group); return; }
    flush(String(i));
    if (it.kind === "msg" && it.role === "me") out.push(<div key={i} className="u"><small>{it.at ? hm(it.at) : ""}</small>{it.text}</div>);
    else if (it.kind === "msg") {
      out.push(
        <div key={i} className="say">
          {it.tools && it.tools.length > 0 && <div className="tl">{it.tools.map((t, k) => <span key={k}><i className="ok" />{t}</span>)}</div>}
          {it.text && <><small>{it.at ? hm(it.at) : ""}</small><Rich text={it.text} /></>}
        </div>);
    } else if (it.kind === "proposal") out.push(<ProposalCard key={i} p={it.proposal} />);
    else if (it.kind === "notice") out.push(<Notice key={i} it={it} />);
  });
  flush("end");
  return <>{out}</>;
}

function LiveRun({ live, taskId }: { live: Live; taskId?: number }) {
  const ui = useUi();
  const [sent, setSent] = useState(false);
  const typing = !live.done;
  return (
    <>
      <div className="u"><small>сейчас</small>{live.text}</div>
      {live.tools.length > 0 && (
        <div className="tl live">{live.tools.map((t, k) => (
          <span key={k} className={t.state}>{t.state === "run" ? <i className="spin" /> : t.state === "ok" ? <i className="ok" /> : <i className="no" />}{t.text}</span>
        ))}</div>
      )}
      {live.approval && !live.approved && !live.done && (
        <div className="conf ask">
          <div className="h">Гермес просит разрешения <span>ждёт вас</span></div>
          <div className="askb">{live.approval.text}{live.approval.command && <code>{live.approval.command}</code>}</div>
          <div className="a">
            <button className="btn acc" disabled={sent} onClick={() => { setSent(true); api.chatApproval(taskId, "once").catch((e) => { setSent(false); ui.fail(e); }); }}>Разрешить один раз</button>
            <button className="btn" disabled={sent} onClick={() => { setSent(true); api.chatApproval(taskId, "deny").catch((e) => { setSent(false); ui.fail(e); }); }}>Запретить</button>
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

export function Chat({ taskId, taskTitle, connected }: { taskId?: number; taskTitle?: string; connected: boolean }) {
  const ui = useUi();
  const [st, setSt] = useState<ChatState | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [text, setText] = useState("");
  const [menu, setMenu] = useState<"cmd" | "task" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLTextAreaElement>(null);
  const es = useRef<EventSource | null>(null);

  const load = useCallback(() => api.chat(taskId).then(setSt).catch(() => {}), [taskId]);

  const attach = useCallback(() => {
    es.current?.close();
    const src = new EventSource(api.chatStreamUrl(taskId));
    es.current = src;
    let cur: Live = { text: "", reply: "", tools: [], approval: null, approved: null, done: null };
    const put = () => setLive({ ...cur, tools: [...cur.tools] });
    src.addEventListener("idle", () => { src.close(); setLive(null); load(); });
    src.addEventListener("user", (e) => { cur.text = JSON.parse((e as MessageEvent).data).text; put(); });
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
  }, [taskId, load]);

  useEffect(() => {
    setLive(null);
    setSt(null);
    load().then(() => {});
    return () => { es.current?.close(); es.current = null; };
  }, [taskId, load]);
  // ход уже идёт (начат на другой странице или вкладке) — подключиться
  useEffect(() => { if (st?.busy && !es.current) attach(); }, [st?.busy, attach]);
  useEffect(() => onChange(() => { if (!es.current) load(); }), [load]);
  useEffect(() => {
    const h = (e: Event) => { if (((e as CustomEvent).detail?.taskId ?? null) === (taskId ?? null)) attach(); };
    window.addEventListener("th-chat", h);
    return () => window.removeEventListener("th-chat", h);
  }, [taskId, attach]);
  const sig = `${st?.items.length}-${live?.reply.length}-${live?.tools.length}-${!!live?.approval}-${!!live?.done}`;
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [sig]);

  const busy = !!(live && !live.done) || !!st?.busy;
  const send = (t = text) => {
    const msg = t.trim();
    if (!msg || busy) return;
    setText("");
    setMenu(null);
    setLive({ text: msg, reply: "", tools: [], approval: null, approved: null, done: null });
    api.chatSend(taskId, msg).then(attach).catch((e) => { setLive(null); setText(msg); ui.fail(e); });
  };
  const stop = () => api.chatStop(taskId).catch(ui.fail);
  const cmds = useMemo(() => COMMANDS.filter((c) => (taskId ? true : !c.task)), [taskId]);
  const chips = taskId ? cmds.filter((c) => c.task) : [];
  const useCmd = (c: (typeof COMMANDS)[number]) => {
    setMenu(null);
    if (c.text.endsWith(" ")) { setText(c.text); window.setTimeout(() => inp.current?.focus(), 0); } else send(c.text);
  };

  const items = st?.items || [];
  const empty = !items.length && !live;
  return (
    <>
      <div className="st" ref={box} aria-live="polite">
        {st && !st.configured ? (
          <div style={{ margin: "auto" }}>
            <Empty sm avatar title="Чат с Гермесом не настроен"
              text="Task Hub не знает адрес API-сервера Гермеса. Запустите build/hermes-connect.mjs и перезапустите Task Hub." />
            {items.length > 0 && <Timeline items={items} />}
          </div>
        ) : empty ? (
          <div style={{ margin: "auto" }}>
            {taskId
              ? <Empty sm avatar title="Спросите про задачу" text="Гермес видит задачу, цепочку и подсказку.">
                  <button className="chip" onClick={() => send("Разбей эту задачу на шаги чек-листа")}>Разбей на шаги</button>
                  <button className="chip" onClick={() => send("С чего начать эту задачу?")}>С чего начать?</button>
                </Empty>
              : <Empty sm avatar title={connected ? "Гермес на связи" : "Гермес не отвечает"}
                  text={connected ? "Утром он пришлёт план в Telegram. Здесь появятся его действия по задачам — с кнопками «Откатить» и «Подтвердить»."
                    : "Его шлюз не запущен. Когда он вернётся, здесь появятся его ответы и действия."} />}
          </div>
        ) : (
          <>
            <Timeline items={items} />
            {live && <LiveRun live={live} taskId={taskId} />}
          </>
        )}
        {st?.error && <div className="say note err">Не удалось прочитать переписку: {st.error}</div>}
      </div>
      <div className="comp">
        {menu === "cmd" && (
          <div className="cmenu" role="menu" aria-label="Команды">
            {cmds.map((c) => <button key={c.cmd} className="ci" role="menuitem" onClick={() => useCmd(c)}><b>{c.cmd}</b> {c.label}</button>)}
          </div>
        )}
        {menu === "task" && <TaskPicker onClose={() => setMenu(null)} onPick={(t) => { setMenu(null); setText((x) => `${x}${x && !x.endsWith(" ") ? " " : ""}«${t.title}» (задача №${t.id}) `); inp.current?.focus(); }} />}
        <textarea ref={inp} className="ph2" rows={Math.min(5, Math.max(1, text.split("\n").length))} value={text} disabled={st ? !st.configured : false}
          placeholder={taskTitle ? "Написать Гермесу про эту задачу…" : "Написать Гермесу…"} aria-label="Сообщение Гермесу"
          onChange={(e) => { const v = e.target.value; setText(v); if (v === "/") setMenu("cmd"); else if (v.endsWith("@")) setMenu("task"); else if (menu === "cmd" && !v.startsWith("/")) setMenu(null); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (menu === "cmd" && text.startsWith("/")) { const c = cmds.find((x) => x.cmd.replace(" ", "").startsWith(text.replace(" ", ""))); if (c) useCmd(c); } else send(); }
            if (e.key === "Escape") setMenu(null);
          }} />
        <div className="rw">
          {taskId ? chips.map((c) => <button key={c.cmd} className="chip" onClick={() => useCmd(c)} disabled={busy}>{c.cmd}</button>)
            : <>
                <button className="chip" onClick={() => setMenu(menu === "task" ? null : "task")}>@ задача</button>
                <button className="chip" onClick={() => setMenu(menu === "cmd" ? null : "cmd")}>/ команда</button>
              </>}
          {busy
            ? <button className="send stop" onClick={stop} title="Остановить" aria-label="Остановить ответ Гермеса"><i /></button>
            : <button className="send" onClick={() => send()} disabled={!text.trim()} title="Отправить (Enter)" aria-label="Отправить"><Icon n="up" size={14} /></button>}
        </div>
      </div>
    </>
  );
}

export function ChatHeaderLink({ taskId }: { taskId?: number }) {
  return taskId ? null : <Link className="r btn sm ghost" to="/journal">Журнал</Link>;
}
