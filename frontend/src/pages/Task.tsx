// Карточка задачи: одна колонка — шапка и действия, цепочка, подсказка, чек-лист с подпунктами и «Что сделано»,
// комментарии и история с откатом.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type Item, type Part, type TaskFull } from "../api";
import { askHermes } from "../components/Chat";
import { ArticleChips } from "../components/kb";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { RepeatForm, useAnswered, WaitForm } from "../components/Repeat";
import { DateSeg, Dialog, Empty, nextText, useData, useOutside, useUi } from "../components/ui";
import { missedText } from "../repeat";
import { ACTOR_RU, dur, hm, localDay, PART_RU, range, relDay, shortDay, SOURCE_RU, when } from "../util";
import { partOf, readEst, readTime, type Parts } from "../when";
import { useMoved } from "../components/ChainMove";

export default function Task() {
  const id = Number(useParams().id);
  const [t, , err] = useData(() => api.task(id), [id]);
  const [counts] = useData(api.counts);
  const today = counts?.today;

  if (err instanceof ApiError && err.status === 404) {
    return (
      <Shell aside="wide" hermes={{}}>
        <div className="scroll" style={{ display: "flex" }}>
          <Empty icon="list" title="Задачи нет" text="Её удалили или откатили создание. Удаление можно вернуть из журнала.">
            <Link className="btn" to="/">К плану дня</Link><Link className="btn ghost" to="/journal?actor=me">Журнал</Link>
          </Empty>
        </div>
      </Shell>
    );
  }
  if (!t || !today) return <Shell aside="wide" hermes={{ taskId: id, loading: true }}><div className="top" /></Shell>;
  return (
    <Shell aside="wide" hermes={{ taskId: t.id, today, taskTitle: t.title }}>
      <Card t={t} today={today} />
    </Shell>
  );
}

function Crumbs({ t }: { t: TaskFull }) {
  const home = t.state === "backlog" ? ["/backlog", "Беклог"] : t.state === "carry" ? ["/carry", "Переносы"] : ["/", "Мой день"];
  return (
    <div className="crumbs">
      <Link to={home[0]}>{home[1]}</Link>
      {t.chain && <>›<Link to={`/chains/${t.chain.id}`}>{t.chain_steps.length ? t.chain.name : "Цепочка"}</Link>›<span>шаг {t.chain.pos} из {t.chain.total}</span></>}
    </div>
  );
}

function stateChip(t: TaskFull) {
  if (t.state === "done") return <span className="chip teal"><i className="ic done xs" />Готово</span>;
  if (t.state === "carry") return <span className="chip amb">В переносах</span>;
  if (t.state === "archived") return <span className="chip">В архиве</span>;
  if (t.state === "backlog") return <span className="chip">{t.kind === "idea" ? "Идея" : "В беклоге"}</span>;
  if (t.waiting.some((w) => w.hard)) return <span className="chip red"><i className="ic blk xs" />Ждёт</span>;
  if (t.wait) return null; // «Жду ответа» — своей меткой
  return <span className="chip teal"><i className="ic prog xs" />В работе</span>;
}

function Card({ t, today }: { t: TaskFull; today: string }) {
  const ui = useUi();
  const nav = useNavigate();
  const [title, setTitle] = useState(t.title);
  const [moving, setMoving] = useState<false | true | "est">(false); // "est" — открыто щелчком по оценке
  const [more, setMore] = useState(false);
  const [linking, setLinking] = useState(false);
  const [rep, setRep] = useState(false);
  const [wait, setWait] = useState(false);
  const repRef = useOutside(rep, () => setRep(false));
  const waitRef = useOutside(wait, () => setWait(false));
  const answered = useAnswered();
  const [types] = useData(api.types);
  const [settings] = useData(api.settings);
  const moveRef = useOutside(!!moving, () => setMoving(false));
  const moreRef = useOutside(more, () => setMore(false));
  useEffect(() => setTitle(t.title), [t.title]);

  const moved = useMoved();
  const act = async (f: () => Promise<unknown>, msg?: string) => {
    try {
      const said = await f();
      if (typeof said === "string") ui.toast(said, { undoLast: true });
      else if (msg) ui.toast(msg, { undoLast: true });
      return true;
    } catch (e) {
      ui.fail(e);
      return false;
    }
  };
  const saveTitle = () => title.trim() && title !== t.title && act(() => api.patchTask(t.id, { title }));
  const est = t.checklist?.left_min || t.estimate_min;
  const whenChip = t.day
    ? `${t.until_day ? range(t.day, t.until_day) : relDay(t.day, today)}${t.part ? " · " + PART_RU[t.part] : ""}${t.time ? " · " + t.time : ""}`
    : "без даты";
  const open = t.kind === "task" && t.state !== "done" && t.state !== "archived";
  const back = !!t.wait && !!t.day && t.day > today; // ответа ещё ждём, задача вернётся сама

  return (
    <div className="scr-task fill">
      <div className="top" style={{ minHeight: 52, paddingBottom: 0 }}><Crumbs t={t} /><span className="sp" /></div>
      <div className="scroll">
        <div className="card">
          <h1><input aria-label="Название задачи" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} /></h1>
          <div className="meta" ref={repRef}>
            {stateChip(t)}
            {t.wait && open && <span className={"chip " + (back ? "acc" : "amb")}>{back ? "Жду ответа" : "Ждали ответа"}{t.wait.who ? ` · ${t.wait.who}` : ""}</span>}
            {t.state === "done" ? <><span className="chip">{whenChip}</span><span className="chip">{est ? `≈ ${dur(est)}` : "без оценки"}</span></> : <>
              <button className="chip" onClick={() => setMoving(true)} title="Изменить день, часть дня или время">{back ? `вернётся ${whenChip}` : whenChip}</button>
              <button className="chip" onClick={() => setMoving("est")} title="Изменить оценку">{est ? `≈ ${dur(est)}` : "без оценки"}</button>
            </>}
            {t.type ? <Link className="chip" to={`/types/${t.type.id}`}>Тип: {t.type.name}</Link> : (
              <select className="chip" aria-label="Тип задачи" value="" onChange={(e) => e.target.value && act(() => api.patchTask(t.id, { type_id: Number(e.target.value) }), "Тип выбран: подставлены подсказка и чек-лист")}>
                <option value="">Тип: нет</option>
                {(types || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            )}
            {open ? <button className="chip" data-new="repeat" onClick={() => setRep((v) => !v)} aria-expanded={rep} title="Повтор задачи">{t.repeat && <Icon n="repeat" size={12} />}{t.repeat ? t.repeat.text : "не повторяется"}</button>
              : t.repeat && <span className="chip"><Icon n="repeat" size={12} />{t.repeat.text}</span>}
            {t.missed > 0 && t.state !== "done" && <span className="chip amb">{missedText(t.missed)}</span>}
            {t.carry_count > 0 && t.state !== "done" && <span className="chip amb">переносилась {t.carry_count} раз</span>}
            {rep && <div className="pop"><RepeatForm t={t} today={today} onClose={() => setRep(false)} /></div>}
          </div>
          <div className="acts">
            {t.state === "done"
              ? <button className="btn" onClick={() => act(() => api.reopen(t.id), "Задача снова в работе")}>Вернуть в работу</button>
              : <button className="btn teal" onClick={() => act(async () => {
                  try {
                    return `Готово: «${t.title}»${nextText(await api.complete(t.id))}`;
                  } catch (e) {
                    if (e instanceof ApiError && e.status === 409) throw new Error(`Сначала нужно закрыть: ${e.message.replace(/^Ждёт: /, "")}`);
                    throw e;
                  }
                })}>Готово</button>}
            {t.wait && open && <button className="btn" onClick={() => answered(t)}>Ответ получен</button>}
            {t.state !== "done" && (
              <div style={{ position: "relative" }} ref={moveRef}>
                <button className="btn" onClick={() => setMoving((v) => !v)} aria-expanded={!!moving}>{t.day ? "Перенести" : "Запланировать"}</button>
                {moving && (
                  <div className="pop when" style={{ top: 40, left: 0 }}>
                    <DateSeg today={today} value={t.day} onPick={async (d) => { setMoving(false); try { moved(await api.plan(t.id, d), "Перенесено"); } catch (e) { ui.fail(e); } }} />
                    <div className="seg" style={{ alignSelf: "flex-start" }}>
                      {(["morning", "day", "evening"] as Part[]).map((p) => (
                        <button key={p} className={t.part === p ? "on" : ""} onClick={() => act(() => api.patchTask(t.id, { part: p }))}>{PART_RU[p]}</button>
                      ))}
                    </div>
                    <div className="when2">
                      <PopField label="Время" value={t.time || ""} hint="15:30" bad="Время в виде 15:30" read={(s) => { const v = readTime(s); return v === null ? "" : v; }}
                        onSave={(v) => act(() => api.patchTask(t.id, v ? { time: v, part: partOf(v, settings?.parts as Parts | undefined) } : { time: null }), v ? `Время: ${v}` : "Время убрано")} />
                      {t.checklist?.left_min
                        ? <div className="field"><span>Оценка</span><small className="muted">≈ {dur(t.checklist.left_min)} — по чек-листу</small></div>
                        : <PopField label="Оценка" value={dur(t.estimate_min)} hint="20 мин" bad="Оценка в виде «20 мин» или «1,5 ч»" autoFocus={moving === "est"} read={(s) => { const v = readEst(s); return v ? dur(v) : v === null ? "" : undefined; }}
                            onSave={(v) => act(() => api.patchTask(t.id, { estimate_min: v ? readEst(v) : null }), v ? `Оценка: ${v}` : "Оценка убрана")} />}
                    </div>
                    {t.state !== "backlog" && <button className="btn sm" onClick={() => { setMoving(false); act(() => api.backlog(t.id), "Задача в беклоге"); }}>В беклог</button>}
                  </div>
                )}
              </div>
            )}
            {open && (
              <div style={{ position: "relative" }} ref={waitRef} data-new="wait">
                <button className="btn" onClick={() => setWait((v) => !v)} aria-expanded={wait} title="Уберёт задачу из плана до выбранного дня">{t.wait ? "Ждать ещё" : "Жду ответа"}</button>
                {wait && <div className="pop" style={{ top: 40, left: 0 }}><WaitForm t={t} today={today} onClose={() => setWait(false)} /></div>}
              </div>
            )}
            <button className="btn" onClick={() => askHermes(t.id, "Разбей эту задачу на шаги чек-листа").catch(ui.fail)} title="Гермес предложит пункты чек-листа — применятся после «Подтвердить»">Разбить на шаги</button>
            <div style={{ position: "relative" }} ref={moreRef}>
              <button className="btn ghost" onClick={() => setMore((v) => !v)} aria-expanded={more}>Ещё…</button>
              {more && (
                <div className="pop menu" style={{ top: 40, left: 0, padding: 4 }}>
                  <button onClick={() => { setMore(false); setLinking(true); }}>Связать с задачей</button>
                  {t.state !== "backlog" && t.state !== "done" && <button onClick={() => { setMore(false); act(() => api.backlog(t.id), "Задача в беклоге"); }}>В беклог</button>}
                  {t.state !== "archived" && <button onClick={() => { setMore(false); act(() => api.archive(t.id), "Задача в архиве"); }}>В архив</button>}
                  <button className="danger" onClick={async () => {
                    setMore(false);
                    try {
                      await api.deleteTask(t.id);
                      ui.toast(`Удалено: «${t.title}»`, { undoLast: true });
                      nav(-1);
                    } catch (e) { ui.fail(e); }
                  }}>Удалить</button>
                </div>
              )}
            </div>
          </div>

          <ChainBlock t={t} today={today} onLink={() => setLinking(true)} />
          <HintBlock t={t} />
          <section className="blk" data-testid="task-articles">
            <div className="blk-h"><b>Справочник</b></div>
            <ArticleChips items={t.articles || []} target="task" targetId={t.id} />
          </section>
          <Checklist t={t} />
          <Talk t={t} today={today} />
        </div>
      </div>
      {linking && <LinkDialog t={t} onClose={() => setLinking(false)} />}
    </div>
  );
}

/** Поле в окошке «Перенести»: принимается по Enter, при уходе из поля и при закрытии окошка щелчком мимо. Escape —
 * не менять. read приводит набранное к виду, в котором оно хранится («1530» → «15:30»), или не понимает (undefined). */
export function PopField({ label, value, hint, bad, read, onSave, autoFocus }: {
  label: string; value: string; hint: string; bad: string; autoFocus?: boolean;
  read: (s: string) => string | undefined; onSave: (v: string) => Promise<boolean>;
}) {
  const ui = useUi();
  const [text, setText] = useState(value);
  const [err, setErr] = useState(false);
  const saved = useRef(value);
  useEffect(() => { saved.current = value; setText(value); setErr(false); }, [value]);
  const commit = (closing = false) => {
    if (text.trim() === saved.current) { if (!closing) setErr(false); return; }
    const v = read(text);
    if (v === undefined) {
      if (closing) ui.toast(`${bad}. Не понял: «${text.trim()}»`, { err: true });
      else setErr(true);
      return;
    }
    const same = v === saved.current;
    saved.current = v;
    if (!closing) { setText(v); setErr(false); }
    if (!same) void onSave(v).then((ok) => { if (!ok) { saved.current = value; setText(value); } }); // не сохранилось — снова как на сервере
  };
  const last = useRef(commit);
  last.current = commit;
  useEffect(() => () => last.current(true), []);
  return (
    <label className="field">{label}
      <input className={"inp num" + (err ? " bad" : "")} value={text} placeholder={hint} autoFocus={autoFocus} autoComplete="off" aria-invalid={err || undefined}
        title={err ? bad : undefined} onChange={(e) => { setText(e.target.value); setErr(false); }} onBlur={() => commit()}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") last.current = () => undefined; }} />
    </label>
  );
}

// ---------- цепочка ----------

function ChainBlock({ t, today, onLink }: { t: TaskFull; today: string; onLink: () => void }) {
  const ui = useUi();
  const deps = (
    <div className="deps">
      {t.blocked_by.length > 0 && <span>Зависит от: {t.blocked_by.map((b, i) => <span key={b.id}>{i ? ", " : ""}<Link to={`/task/${b.id}`}>{b.title}{b.state === "done" ? " ✓" : ""}</Link>{!b.hard && " (мягко)"}</span>)}</span>}
      {t.blocks.length > 0 && <span>Блокирует: {t.blocks.map((b, i) => <span key={b.id}>{i ? ", " : ""}<Link to={`/task/${b.id}`}>{b.title}</Link></span>)}</span>}
    </div>
  );
  if (!t.chain) {
    return (
      <section className="blk">
        <div className="blk-h"><b>Цепочка</b></div>
        {t.blocked_by.length || t.blocks.length ? deps : (
          <div className="muted-note" style={{ paddingTop: 0 }}>Задача сама по себе: ни от чего не зависит и ничего не блокирует.{" "}
            <button className="link-btn" onClick={onLink}>Связать с задачей</button> ·{" "}
            <button className="link-btn" onClick={async () => {
              try { const c = await api.createChain(t.title, [t.id]); ui.toast(`Цепочка «${c.name}» создана`, { undoLast: true }); }
              catch (e) { ui.fail(e); }
            }}>Сделать цепочку</button>
          </div>
        )}
      </section>
    );
  }
  return (
    <section className="blk">
      <div className="blk-h"><b>Цепочка · {t.chain.name}</b><span className="r"><Link className="btn sm ghost" to={`/chains/${t.chain.id}`}>Открыть цепочку</Link></span></div>
      <div className="chainbar">
        {t.chain_steps.map((s) => {
          const me = s.id === t.id;
          const cls = s.status === "done" ? "d" : me ? "c" : s.status === "waiting" ? "b" : "";
          const sub = me ? "эта задача" : s.status === "done" ? "готово" : s.status === "waiting" ? "ждёт" : s.day ? (s.until_day ? range(s.day, s.until_day) : relDay(s.day, today)) : "без даты";
          return <Link key={s.id} className={cls} to={`/task/${s.id}`} title={s.title}><span>{s.label}</span><small>{sub}</small></Link>;
        })}
      </div>
      {deps}
    </section>
  );
}

// ---------- подсказка ----------

export function HintView({ text }: { text: string }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const stop = lines.filter((l) => /^(не делать|стоп)\s*:/i.test(l));
  const steps = lines.filter((l) => !stop.includes(l));
  return (
    <>
      {steps.length > 0 && <ol>{steps.map((l, i) => <li key={i}>{l.replace(/^\d+[.)]\s*/, "")}</li>)}</ol>}
      {stop.map((l, i) => { const [h, ...r] = l.split(":"); return <div key={i} className="stop"><b>{h}:</b>{r.join(":")}</div>; })}
    </>
  );
}

function HintBlock({ t }: { t: TaskFull }) {
  const ui = useUi();
  const [open, setOpen] = useState(() => localStorage.getItem("th-hint") !== "off");
  const [edit, setEdit] = useState<string | null>(null);
  const toggle = () => { localStorage.setItem("th-hint", open ? "off" : "on"); setOpen(!open); };
  const save = async () => {
    try { await api.patchTask(t.id, { hint: edit }); setEdit(null); ui.toast("Подсказка сохранена", { undoLast: true }); }
    catch (e) { ui.fail(e); }
  };
  const h = t.hint;
  return (
    <section className="blk">
      <div className="blk-h"><b>Подсказка</b>
        <span className="r">
          {h && edit === null && (h.source === "type" && t.type
            ? <Link className="btn sm ghost" to={`/types/${t.type.id}`}>Изменить</Link>
            : <button className="btn sm ghost" onClick={() => setEdit(t.own_hint || "")}>Изменить</button>)}
          {h && <button className="btn sm ghost" onClick={toggle}>{open ? "Свернуть" : "Развернуть"}</button>}
        </span>
      </div>
      {edit !== null ? (
        <div className="field">
          <textarea className="inp" rows={5} autoFocus value={edit} onChange={(e) => setEdit(e.target.value)}
            placeholder={"Каждый шаг с новой строки.\nНе делать: … — отдельной строкой"} />
          <div style={{ display: "flex", gap: 8 }}><button className="btn pri sm" onClick={save}>Сохранить</button><button className="btn sm" onClick={() => setEdit(null)}>Отмена</button></div>
        </div>
      ) : !h ? (
        <div className="muted-note" style={{ paddingTop: 0 }}>Подсказки нет. Выберите тип задачи — подставятся подсказка и чек-лист, или{" "}
          <button className="link-btn" onClick={() => setEdit("")}>напишите подсказку</button> только для этой задачи.</div>
      ) : open ? (
        <div className="hint-c">
          <HintView text={h.text} />
          <div className="ft">
            <span>{h.source === "type" ? `из типа «${h.type}» · версия ${h.version}${h.latest && h.latest !== h.version ? ` (сейчас ${h.latest})` : ""}` : "своя подсказка этой задачи"}</span>
            {(() => { const a = (t.articles || []).find((x) => x.via === "type") || (t.articles || []).find((x) => x.via === "step");
              return a ? <Link className="more-kb" to={`/kb/${a.id}`} data-testid="hint-more">Подробнее в Справочнике →</Link> : null; })()}
          </div>
        </div>
      ) : (
        <div className="muted-note" style={{ paddingTop: 0 }}>Свёрнута · {h.text.split("\n").filter(Boolean).length} строк</div>
      )}
    </section>
  );
}

// ---------- чек-лист ----------

export const parseEst = (s: string): [string, number | null] => {
  const m = s.match(/\s+(\d+)\s*(мин|м|ч|час(?:а|ов)?)\.?$/i);
  if (!m) return [s, null];
  const n = Number(m[1]);
  return [s.slice(0, m.index).trim(), /^ч|^час/i.test(m[2]) ? n * 60 : n];
};

function Checklist({ t }: { t: TaskFull }) {
  const ui = useUi();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const s = t.checklist;
  const pct = s && s.total ? Math.round((s.done / s.total) * 100) : 0;
  const add = async () => {
    const [tx, est] = parseEst(text.trim());
    if (!tx) return;
    const was = text;
    setText("");
    try { await api.addItem(t.id, { text: tx, estimate_min: est }); }
    catch (e) { setText(was); ui.fail(e); }
  };
  return (
    <section className="blk">
      <div className="blk-h"><b>Чек-лист</b></div>
      {s && (
        <div className="prog"><div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <span className="num">{s.done} из {s.total}{s.hermes ? ` · ${s.hermes} у Гермеса` : ""}{s.left_min ? ` · осталось ≈ ${dur(s.left_min)}` : ""}</span></div>
      )}
      <ul className="cl">{t.items.map((it) => <ItemRow key={it.id} t={t} it={it} />)}</ul>
      {adding ? (
        <div className="addrow">
          <input className="inp" autoFocus value={text} placeholder="Пункт… можно с оценкой: «Завести почты 20 мин»" aria-label="Новый пункт"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }} />
          <button className="btn sm" onClick={add}>Добавить</button><button className="btn sm ghost" onClick={() => setAdding(false)}>Готово</button>
        </div>
      ) : <button className="add" onClick={() => setAdding(true)}>+ Пункт</button>}
    </section>
  );
}

function ItemRow({ t, it }: { t: TaskFull; it: Item }) {
  const ui = useUi();
  const [edit, setEdit] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [give, setGive] = useState(false);
  const kids = it.children || [];
  const shown = all || kids.length <= 4 ? kids : kids.slice(0, 3);
  const call = (f: () => Promise<unknown>) => f().catch(ui.fail);
  const cbCls = it.done ? "cb on" : it.progress && it.progress[0] > 0 ? "cb part" : "cb";
  const saveText = () => { if (edit !== null && edit.trim() && edit !== it.text) call(() => api.patchItem(it.id, { text: edit.trim() })); setEdit(null); };

  return (
    <li>
      <div className={"it" + (it.done ? " d" : "")}>
        <button className={cbCls} role="checkbox" aria-checked={it.done} aria-label={it.text} onClick={() => call(() => api.checkItem(it.id, !it.done))} />
        {edit !== null
          ? <input className="inp tx" autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} onBlur={saveText}
              onKeyDown={(e) => { if (e.key === "Enter") saveText(); if (e.key === "Escape") setEdit(null); }} style={{ padding: "4px 8px" }} />
          : <span className="tx" onDoubleClick={() => setEdit(it.text)} title="Дважды щёлкните, чтобы изменить">{it.text}</span>}
        {it.progress && <span className="cnt num">{it.progress[0]} из {it.progress[1]}</span>}
        {it.assignee === "hermes"
          ? <button className="chip acc" onClick={() => call(() => api.patchItem(it.id, { assignee: "me" }))} title="Забрать себе"><i className="av xs">Г</i>у Гермеса</button>
          : !it.done && (give
            ? <span className="give" role="group" aria-label="Отдать пункт Гермесу">Отдать Гермесу?
                <button className="btn sm acc" onClick={() => { setGive(false); call(async () => { await api.toHermes(it.id); window.dispatchEvent(new CustomEvent("th-chat", { detail: { scope: `task:${t.id}` } })); ui.toast("Пункт у Гермеса — ответ в чате справа"); }); }}>Подтвердить</button>
                <button className="btn sm ghost" onClick={() => setGive(false)}>Отмена</button></span>
            : <button className="btn sm ghost hb" onClick={() => setGive(true)} title="Гермес возьмёт пункт после «Подтвердить»">Гермесу</button>)}
        <button className="btn sm ghost x" onClick={() => setNote(it.done_note || "")} title="Что сделано">Что сделано</button>
        <button className="btn sm ghost x" onClick={() => setSub("")} title="Подпункт">+ подпункт</button>
        {it.estimate_min ? <em className="num">{dur(it.estimate_min)}</em> : null}
        <button className="btn sm ghost x" aria-label="Удалить пункт" onClick={() => call(async () => { await api.deleteItem(it.id); ui.toast("Пункт удалён", { undoLast: true }); })}><Icon n="x" size={13} /></button>
      </div>
      {(kids.length > 0 || it.done_note || note !== null || sub !== null) && (
        <div className="subs">
          {(kids.length > 0 || sub !== null) && (
            <ul>
              {shown.map((k) => (
                <li key={k.id}>
                  <div className={"it" + (k.done ? " d" : "")}>
                    <button className={k.done ? "cb on" : "cb"} role="checkbox" aria-checked={k.done} aria-label={k.text} onClick={() => call(() => api.checkItem(k.id, !k.done))} />
                    <span className="tx">{k.text}</span>
                    <button className="btn sm ghost x" aria-label="Удалить подпункт" onClick={() => call(() => api.deleteItem(k.id))}><Icon n="x" size={12} /></button>
                  </div>
                </li>
              ))}
              {shown.length < kids.length && <li><button className="more" onClick={() => setAll(true)}>ещё {kids.length - shown.length} подпунктов</button></li>}
              {sub !== null && (
                <li><div className="addrow"><input className="inp" autoFocus value={sub} placeholder="Подпункт…" aria-label="Новый подпункт"
                  onChange={(e) => setSub(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setSub(null);
                    if (e.key === "Enter" && sub.trim()) {
                      // поле чистим сразу: следующий подпункт можно печатать, пока сохраняется этот
                      const text = sub.trim();
                      setSub("");
                      call(async () => { try { await api.addItem(t.id, { text, parent_id: it.id }); } catch (err) { setSub(text); throw err; } });
                    }
                  }} /><button className="btn sm ghost" onClick={() => setSub(null)}>Готово</button></div></li>
              )}
            </ul>
          )}
          {note !== null ? (
            <div className="field" style={{ marginTop: 8 }}>
              <textarea className="inp" rows={2} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Что сделано: коротко, как в почте — Гермес разнесёт по реестрам" aria-label="Что сделано" />
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn sm pri" onClick={() => call(async () => { await api.patchItem(it.id, { done_note: note }); setNote(null); })}>Сохранить</button>
                <button className="btn sm" onClick={() => setNote(null)}>Отмена</button>
              </div>
            </div>
          ) : it.done_note && (
            <div className="done-n" onDoubleClick={() => setNote(it.done_note)}><b>Что сделано</b><span>{it.done_note}</span></div>
          )}
        </div>
      )}
    </li>
  );
}

// ---------- комментарии и история ----------

function Talk({ t, today }: { t: TaskFull; today: string }) {
  const ui = useUi();
  const [tab, setTab] = useState<"c" | "h">("c");
  const [text, setText] = useState("");
  const [hist] = useData(() => (tab === "h" ? api.journal({ task_id: t.id }) : Promise.resolve([])), [tab, t.id]);
  const send = async () => {
    if (!text.trim()) return;
    const was = text;
    setText("");
    try { await api.addComment(t.id, was); } catch (e) { setText(was); ui.fail(e); }
  };
  const groups = useMemo(() => hist || [], [hist]);
  const [pickFor, setPickFor] = useState<number | null>(null);
  const put = async (aid: number, cid: number) => {
    try { await api.commentArticle(aid, { comment_id: cid }); ui.toast("Комментарий добавлен в статью", { undoLast: true }); } catch (e) { ui.fail(e); }
  };
  const toArticle = (cid: number) => {
    const arts = t.articles || [];
    if (arts.length === 1) void put(arts[0].id, cid); else setPickFor(cid);
  };
  return (
    <section className="blk">
      <div className="tabs flush" role="tablist" style={{ marginBottom: 4 }}>
        <button role="tab" aria-selected={tab === "c"} className={tab === "c" ? "on" : ""} onClick={() => setTab("c")}>Комментарии<span className="num">{t.comments.length || ""}</span></button>
        <button role="tab" aria-selected={tab === "h"} className={tab === "h" ? "on" : ""} onClick={() => setTab("h")}>История<span className="num">{t.history_count || ""}</span></button>
      </div>
      {tab === "c" ? (
        <>
          {t.comments.map((c) => (
            <div key={c.id} className="cm"><span className={"ava" + (c.author === "hermes" ? " h" : "")}>{c.author === "hermes" ? "Г" : "Я"}</span>
              <div className="b"><small>{when(c.at, today)}
                {(t.articles || []).length > 0 && <button className="link-btn tok" onClick={() => toArticle(c.id)}>В статью</button>}</small><div>{c.text}</div></div></div>
          ))}
          {pickFor !== null && (
            <Dialog title="В какую статью перенести комментарий?" onClose={() => setPickFor(null)}>
              <div className="picklist">{(t.articles || []).map((a) => <button key={a.id} onClick={() => { const cid = pickFor; setPickFor(null); void put(a.id, cid); }}>{a.title}<small>v{a.version}</small></button>)}</div>
            </Dialog>
          )}
          <input className="inp" style={{ marginTop: 10 }} placeholder="Комментарий…" aria-label="Комментарий" value={text}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
        </>
      ) : groups.length === 0 ? <div className="muted-note">Изменений пока нет.</div> : (
        groups.map((g) => (
          <div key={g.group_id} className={"hist" + (g.undone_by ? " gone" : "")}>
            <time className="num">{localDay(g.at) === today ? hm(g.at) : when(g.at, today)}</time>
            <span><span className="w1">{g.summary}</span><small>{ACTOR_RU[g.actor]} · {SOURCE_RU[g.source] || g.source}{g.undo_of ? " · откат" : ""}</small></span>
            {g.undone_by ? <span className="muted" style={{ fontSize: 12.5 }}>откачено</span>
              : g.undo_of ? <span /> : <button className="undo" onClick={() => ui.undo(g.group_id)}>Откатить</button>}
          </div>
        ))
      )}
    </section>
  );
}

// ---------- связать с задачей ----------

function LinkDialog({ t, onClose }: { t: TaskFull; onClose: () => void }) {
  const ui = useUi();
  const [q, setQ] = useState("");
  const [dir, setDir] = useState<"after" | "before">("after");
  const [hard, setHard] = useState(true);
  const [found] = useData(() => api.tasks({ q: q || undefined }), [q]);
  const list = (found || []).filter((x) => x.id !== t.id && x.state !== "archived").slice(0, 12);
  const pick = async (other: number) => {
    try {
      if (dir === "after") await api.link(other, t.id, hard);
      else await api.link(t.id, other, hard);
      ui.toast("Связано", { undoLast: true });
      onClose();
    } catch (e) { ui.fail(e); }
  };
  return (
    <Dialog title="Связать с задачей" onClose={onClose}>
      <div className="seg" style={{ alignSelf: "flex-start" }}>
        <button className={dir === "after" ? "on" : ""} onClick={() => setDir("after")}>Эта задача ждёт…</button>
        <button className={dir === "before" ? "on" : ""} onClick={() => setDir("before")}>Эта задача блокирует…</button>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5 }}>
        <button className={"tog" + (hard ? " on" : "")} role="switch" aria-checked={hard} onClick={() => setHard(!hard)} aria-label="Жёсткая связь" />
        {hard ? "Жёсткая связь: следующую нельзя закрыть раньше" : "Мягкая связь: можно начать раньше"}
      </label>
      <input className="inp" autoFocus placeholder="Найти задачу…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск задачи" />
      <div className="pick">
        {list.length === 0 ? <span className="muted" style={{ padding: 8 }}>Ничего не найдено</span> : list.map((x) => (
          <label key={x.id} onClick={() => pick(x.id)}><i className="ic" />{x.title}<span className="muted" style={{ marginLeft: "auto", fontSize: 12 }}>{x.day ? shortDay(x.day) : "беклог"}</span></label>
        ))}
      </div>
    </Dialog>
  );
}
