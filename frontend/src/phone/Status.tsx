// Полосы над экраном телефона: «Нет связи» и «Гермес за работой». Гермес свободен или не подключён — полосы нет.
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { net, notify, type HermesJob } from "../api";
import { useHermes, useJob, useNow, WHO } from "../components/HermesBar";
import { Icon } from "../components/Icon";
import { hm } from "../util";
import { retryNet, Sheet, useNetDown } from "./ui";

export function NetStrip() {
  const down = useNetDown();
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !down) notify(); // связь вернулась — экраны показывают свежее
    was.current = down;
    if (!down) return;
    const t = window.setInterval(retryNet, 15000);
    window.addEventListener("online", retryNet);
    return () => { window.clearInterval(t); window.removeEventListener("online", retryNet); };
  }, [down]);
  if (!down) return null;
  const at = net.at();
  return (
    <div className="p-hs off" role="status">
      <b>Нет связи</b><span className="w">{at ? `данные на ${hm(new Date(at).toISOString())}` : ""}</span>
      <button className="btn sm" onClick={() => void retryNet()}>Повторить</button>
    </div>
  );
}

const PAGE: [RegExp, string][] = [[/^\/task\/(\d+)$/, "task:"], [/^\/goals\/(\d+)$/, "goal:"], [/^\/kb\/(\d+)$/, "article:"], [/^\/r\/(\d+)$/, "registry:"]];
const PART: Record<string, string> = { "/goals": "goals", "/kb": "kb", "/registries/new": "registries", "/chains": "pipeline" };
/** Дело из чата: на компьютере чат сбоку от страницы, на телефоне — свой экран. */
function linkOf(j: HermesJob): string | null {
  if (!j.link || j.source !== "chat") return j.link;
  for (const [re, kind] of PAGE) { const m = re.exec(j.link); if (m) return `/hermes/${kind}${m[1]}`; }
  return PART[j.link] ? `/hermes/${PART[j.link]}` : "/hermes";
}
const chipOf = (n: number) => `ещё ${n}`;

function Job({ j, now, onGo }: { j: HermesJob; now: number; onGo: () => void }) {
  const { busy, live, meta, stop, undo, dismiss } = useJob(j, now);
  const link = linkOf(j);
  return (
    <div className={"p-li ic k-" + j.state} data-job={j.id}>
      <i className="av">Г</i>
      <span className="p-x"><b>{WHO[j.state][1]}: {j.what}</b><small>{meta}{j.state === "wait" && !link && j.source === "telegram" ? " · ответьте в Telegram" : live && !j.can_stop && j.stop_note && j.state !== "wait" ? ` · ${j.stop_note}` : ""}</small></span>
      {j.state === "done" && j.groups.length > 0 ? <button className="btn sm" onClick={undo}>Откатить</button>
        : j.state === "error" ? <button className="btn sm" onClick={dismiss}>Закрыть</button>
        : live && j.can_stop && j.state !== "wait" ? <button className="btn sm" disabled={busy} onClick={stop}>Стоп</button>
        : link ? <Link className={"btn sm" + (j.state === "wait" ? " acc" : "")} to={link} onClick={onGo}>Открыть</Link> : null}
    </div>
  );
}

export function HermesStrip() {
  const st = useHermes();
  const [open, setOpen] = useState(false);
  const skew = useRef(0);
  if (st) skew.current = Date.parse(st.now) - Date.now();
  const down = useNetDown();
  const here = useLocation().pathname;
  // ход этого же чата виден в нём самом; без связи полоса показывала бы старое
  const jobs = down ? [] : (st?.jobs || []).filter((x) => x.source !== "chat" || linkOf(x) !== here);
  const now = useNow(open && jobs.length > 0, skew.current);
  useEffect(() => { if (!jobs.length) setOpen(false); }, [jobs.length]);
  const j = jobs[0];
  if (!j) return null;
  const n = jobs.length;
  return (
    <>
      <button className={"p-hs k-" + j.state} onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="hermes-strip">
        <i className="av">Г</i><b>{WHO[j.state][1]}:</b><span className="w">{j.what}</span>
        {n > 1 && <span className={"chip" + (j.state === "wait" ? " amb" : "")}>{chipOf(n - 1)}</span>}<Icon n="chev" />
      </button>
      {open && (
        <Sheet title="Гермес сейчас" sub={n === 1 ? "одно дело" : `${n} ${n < 5 ? "дела" : "дел"}`} onClose={() => setOpen(false)}>
          {jobs.map((x) => <Job key={x.id} j={x} now={now} onGo={() => setOpen(false)} />)}
        </Sheet>
      )}
    </>
  );
}
