// Карточка задачи на телефоне (макет mockups/phone/task.html): одна колонка, главные действия — внизу, под большим
// пальцем, остальное в шторках. Действия и тексты — те же, что на компьютере.
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, type Item, type Part, type TaskFull } from "../api";
import { askHermes } from "../components/Chat";
import { Icon } from "../components/Icon";
import { useAnswered } from "../components/Repeat";
import { useData, useUi } from "../components/ui";
import { missedText } from "../repeat";
import { HintView, parseEst, PopField } from "../pages/Task";
import { ACTOR_RU, addDays, dur, hm, localDay, PART_RU, range, relDay, shortDay, SOURCE_RU, when } from "../util";
import { partOf, readEst, readTime, type Parts } from "../when";
import { isWaiting, RepeatSheet, useTaskActs, WaitSheet } from "./tasks";
import { Bar, Blank, DaySheet, Grow, PickSheet, Sheet, Tabs, TextSheet, useBack, Wait } from "./ui";

type Which = "when" | "date" | "more" | "ren" | "link" | "type" | "hint" | "rep" | "wait" | null;

export default function PhoneTask() {
  const id = Number(useParams().id);
  return <Page key={id} id={id} />;
}

function Page({ id }: { id: number }) {
  const [t, , err] = useData(() => api.task(id), [id]);
  const [counts] = useData(api.counts);
  if (err instanceof ApiError && err.status === 404) {
    return (
      <><Bar back="/" title="Задача" /><main><Blank icon="list" title="Задачи нет" text="Её удалили или откатили создание. Удаление можно вернуть из журнала."><Link className="btn" to="/">К плану дня</Link><Link className="btn ghost" to="/journal?actor=me">Журнал</Link></Blank></main></>
    );
  }
  if (!t || !counts) return <><Bar back="/" /><main><Wait /></main></>;
  return <Card t={t} today={counts.today} />;
}

function State({ t }: { t: TaskFull }) {
  if (t.state === "done") return <span className="chip teal">Готово</span>;
  if (t.state === "carry") return <span className="chip amb">В переносах</span>;
  if (t.state === "archived") return <span className="chip">В архиве</span>;
  if (t.state === "backlog") return <span className="chip">{t.kind === "idea" ? "Идея" : "В беклоге"}</span>;
  if (t.wait) return null; // «Жду ответа» — своей меткой
  return isWaiting(t) ? <span className="chip red">Ждёт</span> : <span className="chip teal">В работе</span>;
}

function Card({ t, today }: { t: TaskFull; today: string }) {
  const ui = useUi();
  const acts = useTaskActs(today);
  const [open, setOpen] = useState<Which>(null);
  const [estFirst, setEstFirst] = useState(false);
  const [pending] = useData(() => api.proposals({ state: "pending", task_id: t.id }), [t.id]);
  const home = t.state === "backlog" ? ["/backlog", t.kind === "idea" ? "Идеи" : "Беклог"] : t.state === "carry" ? ["/carry", "Переносы"] : ["/", "Мой день"];
  const back = useBack(home[0]);
  const shut = () => setOpen(null);
  const patch = (b: Record<string, unknown>, msg: string) => acts.run(async () => { await api.patchTask(t.id, b); }, msg);
  const est = t.checklist?.left_min || t.estimate_min;
  const whenText = t.day ? `${t.until_day ? range(t.day, t.until_day) : relDay(t.day, today)}${t.part && !t.time ? ", " + PART_RU[t.part] : ""}${t.time ? ", " + t.time : ""}` : "без даты";
  const done = t.state === "done", live = !done && t.state !== "archived";
  const waits = (pending || []).length;
  const answered = useAnswered();
  const task = live && t.kind === "task", away = !!t.wait && !!t.day && t.day > today;

  return (
    <>
      <Bar back={home[0]} sub={<small>{t.chain ? `${t.chain.name} · шаг ${t.chain.pos} из ${t.chain.total}` : home[1]}</small>}>
        <button className="p-ib" onClick={() => setOpen("more")} aria-label="Ещё действия" aria-haspopup="dialog"><Icon n="dots" /></button>
      </Bar>
      <main className="p-task">
        <div className="p-hd">
          <h1>{t.title}</h1>
          <div className="p-chips">
            <State t={t} />
            {t.wait && live && <span className={"chip " + (away ? "acc" : "amb")}>{away ? "Жду ответа" : "Ждали ответа"}{t.wait.who ? ` · ${t.wait.who}` : ""}</span>}
            {live ? (
              <>
                <button className="chip plain" onClick={() => { setEstFirst(false); setOpen("when"); }}>{away ? `вернётся ${whenText}` : whenText}</button>
                <button className="chip plain" onClick={() => { setEstFirst(true); setOpen("when"); }}>{est ? `≈ ${dur(est)}` : "без оценки"}</button>
              </>
            ) : <><span className="chip">{whenText}</span>{est ? <span className="chip">≈ {dur(est)}</span> : null}</>}
            {t.type ? <Link className="chip" to={`/types/${t.type.id}`}>{t.type.name}</Link> : live && <button className="chip plain" onClick={() => setOpen("type")}>Тип: нет</button>}
            {task ? <button className="chip plain" onClick={() => setOpen("rep")} aria-haspopup="dialog">{t.repeat && <Icon n="repeat" />}{t.repeat ? t.repeat.text : "не повторяется"}</button> : t.repeat && <span className="chip">{t.repeat.text}</span>}
            {t.missed > 0 && !done && <span className="chip amb">{missedText(t.missed)}</span>}
            {t.carry_count > 0 && !done && <span className="chip amb">переносилась {t.carry_count} раз</span>}
          </div>
        </div>
        <Chain t={t} today={today} />
        <Hint t={t} onEdit={() => setOpen("hint")} />
        {(t.articles || []).length > 0 && (
          <section className="p-sec full"><div className="p-sh"><h2>Справочник</h2></div>
            {t.articles!.map((a) => <Link key={a.id} className="p-li ic" to={`/kb/${a.id}`}><Icon n="kb" /><span className="p-x"><b>{a.title}</b></span><Icon n="right" /></Link>)}</section>
        )}
        <Checklist t={t} />
        <Talk t={t} today={today} />
      </main>
      <div className="p-foot">
        {done ? <button className="btn grow" onClick={() => acts.check(t)}>Вернуть в работу</button>
          : t.state === "archived" ? <button className="btn grow" onClick={() => acts.backlog(t)}>Вернуть в беклог</button> : (
          <>
            {t.kind === "idea" ? <button className="btn teal grow" onClick={() => patch({ kind: "task" }, "Идея стала задачей в беклоге")}>В задачу</button>
              : <button className="btn teal grow" onClick={() => acts.check(t)}>Готово</button>}
            {t.wait ? <button className="btn grow" onClick={() => void answered(t)}>Ответ получен</button>
              : <button className="btn grow" onClick={() => { setEstFirst(false); setOpen("when"); }}>{t.day ? "Перенести" : "Запланировать"}</button>}
          </>
        )}
        <Link className="btn h" to={`/hermes/task:${t.id}`} aria-label={waits ? `Гермес по этой задаче, ждёт подтверждения: ${waits}` : "Гермес по этой задаче"}><i className="av">Г</i>{waits > 0 && <span className="n">{waits}</span>}</Link>
      </div>

      {open === "when" && <When t={t} today={today} estFirst={estFirst} onDate={() => setOpen("date")} onClose={shut} patch={patch} />}
      {open === "date" && <DaySheet label="Перенести на день" today={today} sel={t.day} min={today} onPick={(d) => void acts.plan(t, d)} onClose={shut} />}
      {open === "type" && <TypeSheet t={t} onClose={shut} onPick={(id) => void patch({ type_id: id }, "Тип выбран: подставлены подсказка и чек-лист")} />}
      {open === "rep" && <RepeatSheet t={t} today={today} onClose={shut} />}
      {open === "wait" && <WaitSheet t={t} today={today} onClose={shut} />}
      {open === "ren" && <Rename t={t} onClose={shut} patch={patch} />}
      {open === "link" && <LinkSheet t={t} today={today} onClose={shut} />}
      {open === "hint" && <TextSheet title="Подсказка" sub="только для этой задачи" value={t.own_hint || ""} rows={5} placeholder={"Каждый шаг с новой строки.\nНе делать: … — отдельной строкой"} onClose={shut}
        onSave={(v) => patch({ hint: v }, "Подсказка сохранена")} />}
      {open === "more" && (
        <Sheet title={t.title} onClose={shut}>
          <button className="p-li ic" onClick={() => setOpen("ren")}><Icon n="pencil" /><span className="p-x"><b>Изменить название и тип</b></span></button>
          {task && <button className="p-li ic" onClick={() => setOpen("wait")}><Icon n="clock" /><span className="p-x"><b>{t.wait ? "Ждать ещё" : "Жду ответа"}</b></span></button>}
          {task && <button className="p-li ic" onClick={() => setOpen("rep")}><Icon n="repeat" /><span className="p-x"><b>{t.repeat ? "Изменить повтор" : "Повторять"}</b></span></button>}
          <button className="p-li ic" onClick={() => setOpen("link")}><Icon n="link" /><span className="p-x"><b>Связать с задачей</b></span></button>
          {live && <button className="p-li ic" onClick={() => { shut(); askHermes(t.id, "Разбей эту задачу на шаги чек-листа").catch(ui.fail); }}><Icon n="list" /><span className="p-x"><b>Разбить на шаги с Гермесом</b></span></button>}
          {!t.chain && <button className="p-li ic" onClick={() => { shut(); void acts.run(async () => `Цепочка «${(await api.createChain(t.title, [t.id])).name}» создана`); }}><Icon n="chains" /><span className="p-x"><b>Сделать цепочку</b></span></button>}
          {t.hint?.source !== "type" && <button className="p-li ic" onClick={() => setOpen("hint")}><Icon n="bulb" /><span className="p-x"><b>{t.hint ? "Изменить подсказку" : "Написать подсказку"}</b></span></button>}
          {t.state !== "archived" && <button className="p-li ic" onClick={() => { shut(); void acts.archive(t); }}><Icon n="archive" /><span className="p-x"><b>В архив</b></span></button>}
          <button className="p-li ic danger" onClick={() => { shut(); void acts.remove(t).then((ok) => { if (ok) back(); }); }}><Icon n="trash" /><span className="p-x"><b>Удалить</b></span></button>
        </Sheet>
      )}
    </>
  );
}

type Patch = (b: Record<string, unknown>, msg: string) => Promise<boolean>;

// ---------- когда ----------

function When({ t, today, estFirst, onDate, onClose, patch }: { t: TaskFull; today: string; estFirst: boolean; onDate: () => void; onClose: () => void; patch: Patch }) {
  const acts = useTaskActs(today);
  const [settings] = useData(api.settings);
  const parts = settings?.parts as Parts | undefined;
  const plan = (d: string) => { onClose(); if (d !== t.day || t.state === "carry") void acts.plan(t, d); };
  const btn = (d: string, label: string) => <button className={"btn" + (t.day === d ? " cur" : "")} aria-pressed={t.day === d} onClick={() => plan(d)}>{label}</button>;
  return (
    <Sheet title="Когда" onClose={onClose}>
      <div className="p-pad">
        <div className="p-btns eq">{btn(today, "Сегодня")}{btn(addDays(today, 1), "Завтра")}<button className="btn" onClick={onDate}><Icon n="planned" />Дата</button></div>
        <span className="p-cap">Часть дня</span>
        <div className="seg" role="group" aria-label="Часть дня">
          {(["morning", "day", "evening"] as Part[]).map((p) => <button key={p} className={t.part === p ? "on" : ""} aria-pressed={t.part === p} onClick={() => patch({ part: p }, `Часть дня: ${PART_RU[p]}`)}>{PART_RU[p][0].toUpperCase() + PART_RU[p].slice(1)}</button>)}
        </div>
        <div className="p-f2">
          <PopField label="Время" value={t.time || ""} hint="ЧЧ:ММ" bad="Время в виде 15:30" read={(s) => { const v = readTime(s); return v === null ? "" : v; }}
            onSave={(v) => patch(v ? { time: v, part: partOf(v, parts) } : { time: null }, v ? `Время: ${v}` : "Время убрано")} />
          {t.checklist?.left_min ? <div className="field"><span>Оценка</span><p className="p-calc">≈ {dur(t.checklist.left_min)}<small>по чек-листу</small></p></div>
            : <PopField label="Оценка" value={dur(t.estimate_min)} hint="20 мин" bad="Оценка в виде «20 мин» или «1,5 ч»" autoFocus={estFirst} read={(s) => { const v = readEst(s); return v ? dur(v) : v === null ? "" : undefined; }}
                onSave={(v) => patch({ estimate_min: v ? readEst(v) : null }, v ? `Оценка: ${v}` : "Оценка убрана")} />}
        </div>
        {t.state !== "backlog" && <button className="btn wide p-go" onClick={() => { onClose(); void acts.backlog(t); }}>В беклог, без даты</button>}
      </div>
    </Sheet>
  );
}

// ---------- цепочка и подсказка ----------

function Chain({ t, today }: { t: TaskFull; today: string }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => { const c = box.current?.querySelector<HTMLElement>(".c"); if (c && box.current) box.current.scrollLeft = c.offsetLeft - 60; }, [t.id]);
  // соседние шаги видны в ряду цепочки — словами только связи с задачами вне её
  const other = (x: { id: number }) => !t.chain || !t.chain_steps.some((s) => s.id === x.id);
  const before = t.blocked_by.filter(other), after = t.blocks.filter(other);
  const deps = (before.length > 0 || after.length > 0) && (
    <div className="p-deps">
      {before.map((b) => <p key={"a" + b.id}>Ждёт: <Link to={`/task/${b.id}`}>{b.title}</Link>{b.state === "done" ? " — готова" : b.hard ? "" : " (мягко)"}</p>)}
      {after.map((b) => <p key={"b" + b.id}>Её ждёт: <Link to={`/task/${b.id}`}>{b.title}</Link></p>)}
    </div>
  );
  if (!t.chain) return deps ? <section className="p-sec"><div className="p-sh"><h2>Связи</h2></div>{deps}</section> : null;
  return (
    <section className="p-sec">
      <div className="p-sh"><h2>Цепочка</h2><Link className="btn ghost sm r" to={`/chains/${t.chain.id}`}>Открыть</Link></div>
      <nav className="p-chain" aria-label="Шаги цепочки" ref={box}>
        {t.chain_steps.map((s) => {
          const me = s.id === t.id;
          const note = me ? "эта задача" : s.status === "done" ? "готово" : s.status === "waiting" ? "ждёт" : s.day ? (s.until_day ? range(s.day, s.until_day) : relDay(s.day, today)) : "без даты";
          return <Link key={s.id} replace className={s.status === "done" ? "d" : me ? "c" : s.status === "waiting" ? "b" : ""} aria-current={me ? "step" : undefined} to={`/task/${s.id}`}>{s.label}<small>{note}</small></Link>;
        })}
      </nav>
      {deps}
    </section>
  );
}

function Hint({ t, onEdit }: { t: TaskFull; onEdit: () => void }) {
  const [open, setOpen] = useState(() => localStorage.getItem("th-hint") !== "off");
  const h = t.hint;
  if (!h) return null;
  const flip = () => { localStorage.setItem("th-hint", open ? "off" : "on"); setOpen(!open); };
  const art = (t.articles || []).find((x) => x.via === "type") || (t.articles || []).find((x) => x.via === "step");
  return (
    <section className="p-sec">
      <div className="p-sh"><h2>Подсказка</h2><span className="r">{h.source === "own" && open && <button className="btn ghost sm" onClick={onEdit}>Изменить</button>}<button className="btn ghost sm" onClick={flip} aria-expanded={open}>{open ? "Свернуть" : "Развернуть"}</button></span></div>
      {open && <div className="p-note acc p-hint"><HintView text={h.text} />{art && <Link className="go" to={`/kb/${art.id}`}>Подробнее в Справочнике</Link>}</div>}
    </section>
  );
}

// ---------- чек-лист ----------

function Checklist({ t }: { t: TaskFull }) {
  const ui = useUi();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [item, setItem] = useState<{ it: Item; parent?: Item } | null>(null);
  const s = t.checklist;
  const call = (f: () => Promise<unknown>) => void f().catch(ui.fail);
  const add = async () => {
    const [tx, est] = parseEst(text.trim());
    if (!tx) return;
    const was = text;
    setText("");
    try { await api.addItem(t.id, { text: tx, estimate_min: est }); } catch (e) { setText(was); ui.fail(e); }
  };
  return (
    <section className="p-sec">
      <div className="p-sh"><h2>Чек-лист</h2>{s && <span className="c">{s.done} из {s.total}</span>}</div>
      {s && <div className="p-prog"><i><i style={{ width: `${s.total ? Math.round((s.done / s.total) * 100) : 0}%` }} /></i>{s.left_min ? <span className="num">осталось ≈ {dur(s.left_min)}</span> : null}</div>}
      <ul className="p-cl">
        {t.items.map((it) => {
          const kids = it.children || [];
          const part = !it.done && !!it.progress && it.progress[0] > 0;
          const note = [it.progress ? `${it.progress[0]} из ${it.progress[1]}` : "", it.estimate_min ? dur(it.estimate_min) : ""].filter(Boolean).join(" · ");
          return (
            <li key={it.id} data-item={it.id}>
              <div className={"p-it" + (it.done ? " d" : "")}>
                <button className={"p-cb" + (it.done ? " on" : part ? " part" : "")} role="checkbox" aria-checked={part ? "mixed" : it.done} aria-label={it.text} onClick={() => call(() => api.checkItem(it.id, !it.done))}><i><Icon n="check" /></i></button>
                <span className="p-x">{it.text}{note && <small>{note}</small>}{it.assignee === "hermes" && <em className="chip acc">у Гермеса</em>}</span>
                <button className="p-ib" onClick={() => setItem({ it })} aria-label={`Действия с пунктом: ${it.text}`} aria-haspopup="dialog"><Icon n="dots" /></button>
              </div>
              {kids.length > 0 && (
                <ul className="p-cl sub">
                  {kids.map((k) => (
                    <li key={k.id} className={"p-it" + (k.done ? " d" : "")}>
                      <button className={"p-cb" + (k.done ? " on" : "")} role="checkbox" aria-checked={k.done} aria-label={k.text} onClick={() => call(() => api.checkItem(k.id, !k.done))}><i><Icon n="check" /></i></button>
                      <button className="p-x" onClick={() => setItem({ it: k, parent: it })} aria-haspopup="dialog">{k.text}</button>
                    </li>
                  ))}
                </ul>
              )}
              {it.done_note && <div className="p-note did">{it.done_note}</div>}
            </li>
          );
        })}
      </ul>
      {adding ? (
        <div className="p-add">
          <input className="inp" autoFocus value={text} placeholder="Например: завести почты 20 мин" aria-label="Новый пункт" enterKeyHint="done" autoComplete="off" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
          <button className="btn" onClick={() => (text.trim() ? void add() : setAdding(false))}>{text.trim() ? "Добавить" : "Готово"}</button>
        </div>
      ) : <button className="p-more" onClick={() => setAdding(true)}>Добавить пункт</button>}
      {item && <ItemSheet t={t} it={item.it} parent={item.parent} onClose={() => setItem(null)} />}
    </section>
  );
}

function ItemSheet({ t, it, parent, onClose }: { t: TaskFull; it: Item; parent?: Item; onClose: () => void }) {
  const ui = useUi();
  const [mode, setMode] = useState<"" | "give" | "did" | "sub" | "text">("");
  const [est, setEst] = useState(dur(it.estimate_min));
  const [text, setText] = useState(it.text);
  const [bad, setBad] = useState(false);
  const run = async (f: () => Promise<unknown>, msg?: string, undo = true) => {
    try { await f(); if (msg) ui.toast(msg, { undoLast: undo }); return true; } catch (e) { ui.fail(e); return false; }
  };
  const go = (f: () => Promise<unknown>, msg?: string, undo = true) => { onClose(); void run(f, msg, undo); };
  if (mode === "did") return <TextSheet title="Что сделано" sub={it.text} value={it.done_note || ""} rows={4} placeholder="Например: 6 из 8 готовы, два — после смены прокси" onClose={onClose} onSave={(v) => run(() => api.patchItem(it.id, { done_note: v }), "Записал")} />;
  if (mode === "sub") return <TextSheet title="Новый подпункт" sub={it.text} value="" rows={1} placeholder="Например: профиль 0717" button="Добавить" onClose={onClose} onSave={(v) => run(() => api.addItem(t.id, { text: v, parent_id: it.id }))} />;
  if (mode === "text") {
    const save = async () => {
      const v = est.trim() ? readEst(est) : null;
      if (v === undefined) { setBad(true); return; }
      if (text.trim() && (await run(() => api.patchItem(it.id, { text: text.trim(), ...(parent ? {} : { estimate_min: v }) })))) onClose();
    };
    return (
      <Sheet title="Изменить пункт" onClose={onClose}>
        <div className="p-pad">
          <label className="field">Текст<Grow className="inp" rows={1} value={text} onChange={(e) => setText(e.target.value.replace(/\n/g, " "))} /></label>
          {!parent && <label className="field">Оценка<input className={"inp" + (bad ? " bad" : "")} value={est} placeholder="20 мин" autoComplete="off" aria-invalid={bad || undefined} onChange={(e) => { setEst(e.target.value); setBad(false); }} />{bad && <small className="red">Оценка в виде «20 мин» или «1,5 ч»</small>}</label>}
          <button className="btn pri wide p-go" disabled={!text.trim()} onClick={save}>Сохранить</button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title={it.text} sub={it.estimate_min ? dur(it.estimate_min) : parent ? `подпункт «${parent.text}»` : undefined} onClose={onClose}>
      {!parent && (it.assignee === "hermes"
        ? <button className="p-li ic" onClick={() => go(() => api.patchItem(it.id, { assignee: "me" }), "Пункт снова у вас")}><i className="av">Г</i><span className="p-x"><b>Забрать у Гермеса</b></span></button>
        : !it.done && (mode === "give"
          ? <div className="p-li ic"><i className="av">Г</i><span className="p-x"><b>Отдать Гермесу?</b><small>он начнёт сразу</small></span><button className="btn sm acc" onClick={() => go(() => api.toHermes(it.id), "Пункт у Гермеса — ответ в чате задачи", false)}>Подтвердить</button></div>
          : <button className="p-li ic" onClick={() => setMode("give")}><i className="av">Г</i><span className="p-x"><b>Отдать Гермесу</b></span></button>))}
      {!parent && <button className="p-li ic" onClick={() => setMode("did")}><Icon n="pencil" /><span className="p-x"><b>{it.done_note ? "Изменить, что сделано" : "Записать, что сделано"}</b></span></button>}
      {!parent && <button className="p-li ic" onClick={() => setMode("sub")}><Icon n="plus" /><span className="p-x"><b>Добавить подпункт</b></span></button>}
      <button className="p-li ic" onClick={() => setMode("text")}><Icon n="templates" /><span className="p-x"><b>{parent ? "Изменить текст" : "Изменить текст и оценку"}</b></span></button>
      <button className="p-li ic danger" onClick={() => go(() => api.deleteItem(it.id), parent ? "Подпункт удалён" : "Пункт удалён")}><Icon n="trash" /><span className="p-x"><b>{parent ? "Удалить подпункт" : "Удалить пункт"}</b></span></button>
    </Sheet>
  );
}

// ---------- название, тип, связь ----------

function TypeSheet({ t, onPick, onClose }: { t: TaskFull; onPick: (id: number | null) => void; onClose: () => void }) {
  const [types] = useData(api.types);
  return <PickSheet<number | null> title="Тип задачи" sub="подставит подсказку, чек-лист и оценку" value={t.type?.id ?? null} onClose={onClose} onPick={onPick}
    items={[{ v: null, label: "Без типа" }, ...(types || []).map((x) => ({ v: x.id, label: x.name, note: x.estimate_min ? dur(x.estimate_min) : undefined }))]} />;
}

function Rename({ t, patch, onClose }: { t: TaskFull; patch: Patch; onClose: () => void }) {
  const [title, setTitle] = useState(t.title);
  const [type, setType] = useState<{ id: number | null; name: string } | null>(t.type);
  const [pick, setPick] = useState(false);
  const [types] = useData(api.types);
  const save = async () => {
    const b: Record<string, unknown> = {};
    if (title.trim() !== t.title) b.title = title.trim();
    if ((type?.id ?? null) !== (t.type?.id ?? null)) b.type_id = type?.id ?? null;
    if (!Object.keys(b).length || (await patch(b, "Сохранено"))) onClose();
  };
  return (
    <>
      <Sheet title="Название и тип" onClose={onClose}>
        <div className="p-pad">
          <label className="field">Название<Grow className="inp" rows={1} value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))} /></label>
          <div className="field"><span>Тип задачи</span><button className="inp p-slc" onClick={() => setPick(true)} aria-haspopup="dialog"><span className={type ? "" : "muted"}>{type?.name || "без типа"}</span><Icon n="chev" /></button></div>
          <button className="btn pri wide p-go" disabled={!title.trim()} onClick={save}>Сохранить</button>
        </div>
      </Sheet>
      {pick && <TypeSheet t={{ ...t, type: type?.id ? { id: type.id, name: type.name } : null }} onClose={() => setPick(false)} onPick={(id) => setType(id ? { id, name: types?.find((x) => x.id === id)?.name || "" } : null)} />}
    </>
  );
}

function LinkSheet({ t, today, onClose }: { t: TaskFull; today: string; onClose: () => void }) {
  const ui = useUi();
  const [q, setQ] = useState("");
  const [after, setAfter] = useState(true);
  const [hard, setHard] = useState(true);
  const [found] = useData(() => api.tasks({ q: q.trim() || undefined }), [q]);
  const list = (found || []).filter((x) => x.id !== t.id && x.state !== "archived").slice(0, 12);
  const pick = async (id: number, title: string) => {
    try {
      await (after ? api.link(id, t.id, hard) : api.link(t.id, id, hard));
      onClose();
      ui.toast(after ? `Эта задача ждёт «${title}»` : `«${title}» ждёт эту задачу`, { undoLast: true });
    } catch (e) { ui.fail(e); }
  };
  return (
    <Sheet title="Связать с задачей" sub={t.title} onClose={onClose}>
      <div className="p-pad">
        <div className="seg" role="group" aria-label="Кто кого ждёт"><button className={after ? "on" : ""} aria-pressed={after} onClick={() => setAfter(true)}>Эта ждёт…</button><button className={after ? "" : "on"} aria-pressed={!after} onClick={() => setAfter(false)}>Эта блокирует…</button></div>
        <div className="p-kv"><span>Нельзя закрыть раньше<small>выключите, если можно начать не дожидаясь</small></span><button className={"tog" + (hard ? " on" : "")} role="switch" aria-checked={hard} aria-label="Нельзя закрыть раньше" onClick={() => setHard(!hard)} /></div>
      </div>
      <label className="p-srch"><Icon n="search" /><input type="search" placeholder="Найти задачу…" aria-label="Найти задачу" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {list.map((x) => <button key={x.id} className="p-li" onClick={() => void pick(x.id, x.title)}><span className="p-x"><b className="w4">{x.title}</b></span><span className="r">{x.day ? relDay(x.day, today) : x.state === "carry" ? "переносы" : "беклог"}</span></button>)}
      {found && !list.length && <p className="p-lead">Ничего не найдено.</p>}
    </Sheet>
  );
}

// ---------- комментарии и история ----------

function Talk({ t, today }: { t: TaskFull; today: string }) {
  const ui = useUi();
  const [tab, setTab] = useState<"c" | "h">("c");
  const [text, setText] = useState("");
  const [hist] = useData(() => (tab === "h" ? api.journal({ task_id: t.id }) : Promise.resolve(undefined)), [tab, t.id]);
  const at = (ts: string) => (localDay(ts) === today ? hm(ts) : relDay(localDay(ts), today) === "вчера" ? "вчера" : shortDay(localDay(ts)));
  const send = async () => {
    const was = text.trim();
    if (!was) return;
    setText("");
    try { await api.addComment(t.id, was); } catch (e) { setText(was); ui.fail(e); }
  };
  return (
    <section className="p-sec full">
      <Tabs label="Комментарии и история" value={tab} onPick={setTab} items={[{ v: "c", label: "Комментарии", n: t.comments.length }, { v: "h", label: "История", n: t.history_count }]} />
      <div className="p-pad">
        {tab === "c" ? (
          <>
            {t.comments.map((c) => <div key={c.id} className="p-hist"><time title={when(c.at, today)}>{at(c.at)}</time><span className="p-x">{c.text}{c.author === "hermes" && <small>Гермес</small>}</span></div>)}
            <div className="p-add"><Grow className="inp" rows={1} value={text} placeholder="Комментарий…" aria-label="Комментарий" onChange={(e) => setText(e.target.value)} />{text.trim() && <button className="p-send" onPointerDown={(e) => e.preventDefault()} onClick={send} aria-label="Отправить комментарий"><Icon n="up" /></button>}</div>
          </>
        ) : !hist ? <Wait /> : hist.length === 0 ? <p className="p-lead flat">Изменений пока нет.</p> : hist.map((g) => (
          <div key={g.group_id} className={"p-hist" + (g.undone_by ? " gone" : "")}><time title={when(g.at, today)}>{at(g.at)}</time>
            <span className="p-x"><span>{g.summary}</span><small>{ACTOR_RU[g.actor]} · {SOURCE_RU[g.source] || g.source}{g.undo_of ? " · откат" : g.undone_by ? " · откачено" : ""}</small></span>
            {!g.undone_by && !g.undo_of && <button className="btn ghost sm" onClick={() => void ui.undo(g.group_id)}>Откатить</button>}</div>
        ))}
      </div>
    </section>
  );
}
