// Строка состояния Гермеса: полоса 38 px над всем окном на каждом экране (docs/architecture.md).
// Одно дело — строка; два — половины рядом; три и больше — два важных и «ещё N ▾», полоса разворачивается вниз.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, notify, type HermesJob, type HermesStatus } from "../api";
import { fromServer } from "../live";
import { hm, setTitleMark } from "../util";
import { Icon } from "./Icon";
import { useUi } from "./ui";

const Ctx = createContext<HermesStatus | null>(null);
/** Сводка дел Гермеса; null — ещё не загрузилась. */
export const useHermes = () => useContext(Ctx);

/** Подписка на /api/hermes/stream; если поток недоступен — опрос раз в 5 с. */
export function HermesProvider({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<HermesStatus | null>(null);
  // дело Гермеса закончилось — экраны перечитывают данные, чтобы показать, что он поменял
  const ended = (st?.jobs || []).filter((j) => j.state === "done" || j.state === "error").map((j) => j.id).join(",");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (ended) notify();
  }, [ended]);
  useEffect(() => {
    let alive = true;
    let es: EventSource | null = null;
    let poll: number | undefined;
    const got = (s: HermesStatus) => { if (alive) { setSt(s); fromServer(s); } };
    let heard = 0; // сколько раз отозвался поток: ответ на запрос, начатый до этого, уже старый
    const load = () => { const was = heard; return api.hermesStatus().then((s) => { if (heard === was) got(s); }).catch(() => undefined); };
    const startPoll = () => { if (!poll) poll = window.setInterval(load, 5000); };
    load();
    if (typeof EventSource !== "undefined") {
      es = new EventSource("/api/hermes/stream");
      es.onmessage = (e) => { try { const s = JSON.parse(e.data) as HermesStatus; heard++; got(s); } catch { /* пропустить битое */ } };
      es.onerror = () => startPoll();
      es.onopen = () => { if (poll) { window.clearInterval(poll); poll = undefined; } };
    } else startPoll();
    return () => { alive = false; es?.close(); if (poll) window.clearInterval(poll); };
  }, []);
  return <Ctx.Provider value={st}>{children}</Ctx.Provider>;
}

export const WHO: Record<HermesJob["state"], [string, string]> = {
  think: ["Гермес думает", "Думает"], write: ["Гермес пишет ответ", "Пишет ответ"], work: ["Гермес выполняет", "Выполняет"],
  wait: ["Гермес ждёт вас", "Ждёт вас"], error: ["Гермес не смог", "Не смог"], done: ["Готово", "Готово"],
};
const SRC: Record<HermesJob["source"], string> = { chat: "чат", telegram: "Telegram", schedule: "по расписанию", api: "API", cli: "терминал" };
const DONE_SEC = 15;

function elapsed(fromIso: string, nowMs: number) {
  const s = Math.max(0, Math.round((nowMs - Date.parse(fromIso)) / 1000));
  if (s < 60 * 60) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин`;
}
function ago(iso: string, nowMs: number) {
  const m = Math.round((nowMs - Date.parse(iso)) / 60000);
  if (m < 1) return "только что";
  if (m < 60) return `${m} мин назад`;
  return hm(iso);
}

function Pulse() {
  return <span className="hsp" aria-hidden="true"><i className="av">Г</i></span>;
}

export function useNow(active: boolean, skew: number) {
  const [now, setNow] = useState(() => Date.now() + skew);
  useEffect(() => {
    setNow(Date.now() + skew);
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now() + skew), 1000);
    return () => window.clearInterval(t);
  }, [active, skew]);
  return now;
}

/** Дело Гермеса: откуда оно и сколько идёт, «Остановить», «Откатить», закрыть ошибку. */
export function useJob(j: HermesJob, now: number) {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const live = j.state !== "done" && j.state !== "error";
  const src = j.source === "chat" ? (j.chat_label || (j.task_id ? "чат задачи" : "общий чат")) : SRC[j.source];
  const meta = j.state === "done" ? `${src} · только что` : j.state === "error" ? `${src} · ${hm(j.state_at)}`
    : `${src} · ${elapsed(j.state === "wait" ? j.state_at : j.started_at, now)}`;
  const left = Math.max(0, DONE_SEC - Math.round((now - Date.parse(j.state_at)) / 1000));
  const stop = async () => {
    setBusy(true);
    try { await api.hermesStop(j.id); ui.toast("Остановил"); } catch (e) { ui.fail(e); } finally { setBusy(false); }
  };
  const undo = async () => {
    for (const g of [...j.groups].reverse()) if (!(await ui.undo(g))) return;
    void api.hermesDismiss(j.id).catch(() => undefined);
  };
  const dismiss = () => void api.hermesDismiss(j.id).catch(ui.fail);
  return { busy, live, meta, left, stop, undo, dismiss };
}

function Row({ j, now }: { j: HermesJob; now: number }) {
  const { busy, live, meta, left, stop, undo, dismiss } = useJob(j, now);
  const dots = j.state === "think" || j.state === "write";
  return (
    <div className={"hsb k-" + j.state} data-job={j.id}>
      <span className="hs-who"><Pulse /><b className={dots ? "hs-dots" : undefined}>{WHO[j.state][0]}</b></span>
      <span className="hs-what" title={j.what}>{j.what}</span>
      <span className="hs-meta">{meta}</span>
      <span className="hs-acts">
        {j.state === "done" && <span className="hs-tick">скроется через {left} с</span>}
        {j.state === "wait" ? (j.link ? <Link className="btn sm acc" to={j.link}>Посмотреть</Link>
          : j.source === "telegram" ? <span className="hs-meta">ответьте в Telegram</span> : null)
          : j.link && <Link className="btn sm ghost" to={j.link}>Открыть</Link>}
        {live && j.can_stop && <button className="btn sm ghost" disabled={busy} onClick={stop}>Остановить</button>}
        {live && !j.can_stop && j.stop_note && j.state !== "wait" && <span className="hs-meta">{j.stop_note}</span>}
        {j.state === "done" && j.groups.length > 0 && <button className="btn sm ghost" onClick={undo}>Откатить</button>}
        {j.state === "error" && <button className="btn sm ghost x" title="Закрыть" aria-label="Закрыть ошибку"
          onClick={dismiss}><Icon n="x" size={14} /></button>}
      </span>
    </div>
  );
}

function Half({ j }: { j: HermesJob }) {
  const nav = useNavigate();
  const go = () => { if (j.link) nav(j.link); };
  return (
    <div className={"hs-seg k-" + j.state + (j.link ? " go" : "")} data-job={j.id} title={j.what}
      role={j.link ? "link" : undefined} tabIndex={j.link ? 0 : undefined} onClick={go}
      onKeyDown={(e) => { if (e.key === "Enter") go(); }}>
      <Pulse />
      <b className={j.state === "think" || j.state === "write" ? "hs-dots" : undefined}>{WHO[j.state][1]}</b>
      <span className="sw">{j.what}</span>
      {j.state === "wait" && j.link && <Link className="btn sm acc" to={j.link} onClick={(e) => e.stopPropagation()}>Посмотреть</Link>}
    </div>
  );
}

export function HermesBar() {
  const st = useHermes();
  const [open, setOpen] = useState(false);
  const skewRef = useRef(0);
  if (st) skewRef.current = Date.parse(st.now) - Date.now();
  const jobs = useMemo(() => st?.jobs || [], [st]);
  const now = useNow(jobs.length > 0, skewRef.current);
  const close = useCallback(() => setOpen(false), []);

  // сворачивается сама, когда дел осталось два или меньше
  useEffect(() => { if (jobs.length <= 2) setOpen(false); }, [jobs.length]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, close]);

  // метка во вкладке: ждёт вас / ошибка
  const top = jobs[0]?.state;
  useEffect(() => {
    const mark = top === "error" ? "● Ошибка" : jobs.some((j) => j.state === "wait") ? "● Ждёт вас" : "";
    setTitleMark(mark);
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) icon.href = mark ? (top === "error" ? "/favicon-error.svg" : "/favicon-wait.svg") : "/favicon.svg";
  }, [top, jobs]);

  if (!st) return <div className="hsb k-idle" role="status" aria-live="polite" />;

  if (!jobs.length) {
    if (!st.connected) {
      return (
        <div className="hsb k-off" role="status" aria-live="polite">
          <span className="hs-who"><Pulse /><b>Гермес не подключён</b></span>
          <span className="hs-what">{st.seen_at ? `Не отвечает с ${hm(st.seen_at)}. ` : ""}Задачи, чек-листы и кнопки работают как обычно</span>
          <span className="hs-acts"><Link className="btn sm ghost" to="/settings">Настройки</Link></span>
        </div>
      );
    }
    return (
      <div className="hsb k-idle" role="status" aria-live="polite">
        <span className="hs-who"><Pulse /><b>Гермес свободен</b></span>
        <span className="hs-what">{st.last ? `Последнее: ${st.last.summary} · ${ago(st.last.at, now)}` : "Ещё ничего не делал"}</span>
        <span className="hs-acts"><Link className="btn sm ghost" to="/journal">Журнал</Link></span>
      </div>
    );
  }

  if (jobs.length === 1) return <div role="status" aria-live="polite"><Row j={jobs[0]} now={now} /></div>;

  const more = jobs.length - 2;
  const waiting = jobs.filter((j) => j.state === "wait").length;
  return (
    <div className="hs-wrap" role="status" aria-live="polite">
      <div className={"hsb multi" + (open ? " open" : "")}>
        {jobs.slice(0, 2).map((j) => <Half key={j.id} j={j} />)}
        <span className="hs-sum"><Pulse /><b>Гермес: {jobs.length} {jobs.length < 5 ? "дела" : "дел"}</b>
          {waiting > 0 && <span className="hs-meta">{waiting === 1 ? "одно ждёт вас" : `${waiting} ждут вас`}</span>}</span>
        {more > 0 && (
          <button className="hs-exp" aria-expanded={open} aria-controls="hs-all" onClick={() => setOpen((v) => !v)}>
            <span>{open ? "свернуть" : `ещё ${more}`}</span><Icon n="chev" size={12} />
          </button>
        )}
      </div>
      {open && <div className="hsx" id="hs-all" role="region" aria-label="Все дела Гермеса">{jobs.map((j) => <Row key={j.id} j={j} now={now} />)}</div>}
    </div>
  );
}
