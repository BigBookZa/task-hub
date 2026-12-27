// «Мой день»: полоса «Сейчас», вкладки по частям дня, переносы со вчера, список задач. Клавиши X S C J K Enter.
// Другой день (1.8.1): ?d=ГГГГ-ММ-ДД, переключатель ‹ дата › с календарём, «Сегодня», клавиши ← → T. Цель, «Сейчас» и
// переносы — только на сегодня; прошедший день — только просмотр.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, type DayPlan, type Part, type TaskBrief } from "../api";
import { askHermes, ProposalCard } from "../components/Chat";
import { Icon } from "../components/Icon";
import { sigChip } from "./Goals";
import { Shell } from "../components/Shell";
import { NewTask } from "../components/NewTask";
import { useMoved } from "../components/ChainMove";
import { byItems, EstPop, PartHours, useFit } from "../components/Hours";
import { noteOf, RepeatMark } from "../components/Repeat";
import { Empty, useCheck, useData, useUi } from "../components/ui";
import { gridDays, monthOf, MonthGrid, MonthHead, shiftMonth, type DayMark } from "../components/Month";
import { addDays, chainLabel, diffDays, dur, hh, hm, longDay, PART_TITLE, plural, shortDay, statusClass, wdShort } from "../util";

const WD_FULL = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
const MON_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
/** «вторник, 29 декабря» */
const fullDay = (iso: string) => `${WD_FULL[new Date(iso + "T00:00:00Z").getUTCDay()]}, ${Number(iso.slice(8))} ${MON_GEN[Number(iso.slice(5, 7)) - 1]}`;

type Tab = "all" | Part | "waiting" | "done";
const TABS: [Tab, string][] = [["all", "Все"], ["morning", "Утро"], ["day", "День"], ["evening", "Вечер"], ["waiting", "Ждут"], ["done", "Готово"]];

const isWaiting = (t: TaskBrief) => t.state !== "done" && t.waiting.some((w) => w.hard);

export default function Day() {
  const ui = useUi();
  const nav = useNavigate();
  const [search, setSearch] = useSearchParams();
  const shown = search.get("d") || undefined;
  const [plan] = useData(() => api.day(shown), [shown]);
  const [calOpen, setCalOpen] = useState(false);
  const goDay = (d: string) => { setSel(null); setCalOpen(false); setEst(null); setSearch(plan && d === plan.today ? {} : { d }); };
  const [tab, setTab] = useState<Tab>("all");
  const [sel, setSel] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [est, setEst] = useState<{ id: number; at: HTMLElement } | null>(null); // «Сколько займёт?» у строки

  const items = useMemo(() => {
    const xs = plan?.items || [];
    if (tab === "all") return xs;
    if (tab === "waiting") return xs.filter(isWaiting);
    if (tab === "done") return xs.filter((t) => t.state === "done");
    return xs.filter((t) => t.part === tab);
  }, [plan, tab]);

  const groups = useMemo(() => {
    const out: { part: Part | null; items: TaskBrief[] }[] = [];
    for (const t of items) {
      const last = out[out.length - 1];
      if (last && last.part === t.part) last.items.push(t);
      else out.push({ part: t.part, items: [t] });
    }
    return out;
  }, [items]);

  const now = plan?.items.find((t) => t.id === plan.now_id) || null;

  const complete = useCheck();
  const moved = useMoved();

  const move = async (t: TaskBrief, to: "today" | "tomorrow" | "backlog") => {
    try {
      if (to === "backlog") { await api.backlog(t.id); ui.toast(`«${t.title}» в беклоге`, { undoLast: true }); return; }
      const r = await api.plan(t.id, to === "today" ? plan!.today : addDays(t.state === "carry" ? plan!.today : plan!.day, 1));
      const later = addDays(plan!.day, 1);
      moved(r, `«${t.title}» — ${to === "today" ? "на сегодня" : t.state === "carry" || later === addDays(plan!.today, 1) ? "на завтра" : "на " + wdShort(later).toLowerCase()}`);
    } catch (e) {
      ui.fail(e);
    }
  };

  // клавиши
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (adding || !plan || el.closest("input,textarea,select,[contenteditable],.dlg,.epop") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && calOpen) { setCalOpen(false); return; }
      const past = plan.day < plan.today;
      if (e.key === "ArrowLeft") { e.preventDefault(); goDay(addDays(plan.day, -1)); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); goDay(addDays(plan.day, 1)); return; }
      if (e.key === "t" || e.key === "T" || e.key === "е" || e.key === "Е") { e.preventDefault(); goDay(plan.today); return; }
      const flat = items;
      const i = flat.findIndex((t) => t.id === sel);
      const key = e.key.toLowerCase();
      if (key === "j" || key === "о" || e.key === "ArrowDown") { e.preventDefault(); setSel(flat[Math.min(i + 1, flat.length - 1)]?.id ?? null); }
      else if (key === "k" || key === "л" || e.key === "ArrowUp") { e.preventDefault(); setSel(flat[Math.max(i - 1, 0)]?.id ?? null); }
      else if ((key === "x" || key === "ч") && i >= 0 && !past) { e.preventDefault(); complete(flat[i]); }
      else if ((key === "s" || key === "ы") && i >= 0 && !past && flat[i].state !== "done") { e.preventDefault(); move(flat[i], "tomorrow"); }
      else if ((key === "c" || key === "с") && !past) { e.preventDefault(); setAdding(true); }
      else if (e.key === "Enter" && i >= 0) { e.preventDefault(); nav(`/task/${flat[i].id}`); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (!plan) return <Shell><div className="top"><h1>Мой день</h1></div></Shell>;

  const carry = plan.carry, late = carry[0]?.carried_from; // первым — самый давний перенос
  const empty = plan.items.length === 0;
  const isToday = plan.day === plan.today;
  const past = plan.day < plan.today;
  const ahead = diffDays(plan.day, plan.today);
  const rated = est && plan.items.find((t) => t.id === est.id);
  const doneSegs = now?.checklist ? Math.round((now.checklist.done / Math.max(now.checklist.total, 1)) * 20) : 0;

  return (
    <Shell hermes={{ today: plan.today }}>
      <div className="scr-day fill">
        <div className="top">
          <h1>Мой день</h1>
          <DaySwitch day={plan.day} today={plan.today} open={calOpen} setOpen={setCalOpen} onGo={goDay} />
          {!isToday && <button className="btn sm" onClick={() => goDay(plan.today)} title="Вернуться на сегодня (T)">Сегодня</button>}
          <span className="sp" />
          {!past && <button className="btn" onClick={() => setAdding(true)}>+ Задача</button>}
          {isToday && <button className="btn pri" onClick={() => askHermes(undefined, "Собери мне день: посмотри план, переносы, беклог и цепочки и предложи план на сегодня одним списком на подтверждение").catch(ui.fail)} title="Гермес предложит план дня — применится после «Подтвердить»">Собрать день</button>}
        </div>
        {!isToday && (
          <div className={"other" + (past ? " past" : "")} data-testid="other-day">
            {past ? <>Прошедший день: {fullDay(plan.day)} — только просмотр.</>
              : <>План на {fullDay(plan.day)} — {ahead === 1 ? "завтра" : `через ${ahead} ${plural(ahead, "день", "дня", "дней")}`}. Цель дня, «Сейчас» и переносы — только на сегодня.</>}
            <Link className="btn sm" to={`/planned?d=${plan.day}`}>Календарь</Link>
          </div>
        )}

        {plan.goal && (
          <Link className="goalbar" to={`/goals/${plan.goal.id}`} data-testid="goal-strip">
            <Icon n="goals" size={15} /><b>{plan.goal.name}</b>
            <span className="gp"><i style={{ width: `${Math.round(plan.goal.progress * 100)}%`, background: plan.goal.color === "red" ? "var(--red)" : plan.goal.color === "amber" ? "var(--amb)" : "var(--teal)" }} /></span>
            <span className="gm">{plan.goal.next_milestone ? `веха «${plan.goal.next_milestone.name}» · ${shortDay(plan.goal.next_milestone.day)}` : `${plan.goal.value_text} ${plan.goal.of_text}`}</span>
            <span className={plan.goal.signal.level === "ok" || plan.goal.signal.level === "none" ? "chip" : sigChip(plan.goal.signal)}>{plan.goal.signal.level === "ok" ? "по плану" : plan.goal.signal.text}</span>
            <span className="go">к цели →</span>
          </Link>
        )}
        {(plan.goal_proposals || []).length > 0 && <div className="dprop">{plan.goal_proposals!.map((p) => <ProposalCard key={p.id} p={p} />)}</div>}

        {empty && !carry.length ? (
          <div className="scroll" style={{ display: "flex" }}>
            {isToday ? (
              <Empty icon="day" title="На сегодня задач нет"
                text="Добавьте задачу, запустите шаблон цепочки на сегодня или нажмите «Собрать день» — Гермес предложит план из беклога и цепочек.">
                <button className="btn pri" onClick={() => setAdding(true)}>+ Задача</button>
                <Link className="btn" to="/templates">Запустить шаблон</Link>
              </Empty>
            ) : past ? (
              <Empty icon="planned" title={`${Number(plan.day.slice(8))} ${MON_GEN[Number(plan.day.slice(5, 7)) - 1]} задач не было`}
                text="Прошедшие дни — только просмотр." />
            ) : (
              <Empty icon="planned" title={`На ${Number(plan.day.slice(8))} ${MON_GEN[Number(plan.day.slice(5, 7)) - 1]} задач нет`}
                text="Добавьте задачу на этот день — она появится здесь и в «Запланированных».">
                <button className="btn pri" onClick={() => setAdding(true)}>+ Задача на этот день</button>
                <Link className="btn" to="/backlog">Из беклога</Link>
              </Empty>
            )}
          </div>
        ) : (
          <div className="fill">
            {now && (
              <div className="now" data-testid="now">
                <div>
                  <small>Сейчас{now.chain ? ` · ${now.chain.name}, шаг ${now.chain.pos} из ${now.chain.total}` : now.part ? ` · ${PART_TITLE[now.part].toLowerCase()}` : ""}</small>
                  <b>{now.title}</b>
                </div>
                <div className="acts">
                  <button className="btn teal" onClick={() => complete(now)}>Готово</button>
                  <Link className="btn" to={`/task/${now.id}`}>Открыть</Link>
                </div>
                {now.checklist && now.checklist.total > 0 && (
                  <div className="segs" title={`${now.checklist.done} из ${now.checklist.total}`}>
                    {Array.from({ length: 20 }, (_, i) => <i key={i} className={i < doneSegs ? "f" : ""} />)}
                  </div>
                )}
              </div>
            )}
            <div className="tabs" style={{ marginTop: now ? 14 : 0 }} role="tablist">
              {TABS.map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {l}<span className="num">{plan.counts[k]}</span>
                </button>
              ))}
            </div>
            {carry.length > 0 && (
              <div className="carry">
                {carry.length > 1 ? `Не закрыто: ${carry.length} ·` : late && late < addDays(plan.today, -1) ? `Не закрыта с ${shortDay(late)}:` : "Со вчера не закрыта:"} <b>{carry[0].title}</b>
                <div className="a">
                  <button className="btn sm" onClick={() => move(carry[0], "today")}>Сегодня</button>
                  <button className="btn sm" onClick={() => move(carry[0], "tomorrow")}>Завтра</button>
                  <button className="btn sm" onClick={() => move(carry[0], "backlog")}>В беклог</button>
                  <Link className="btn sm ghost" to="/carry">Все переносы</Link>
                </div>
              </div>
            )}
            <Fit plan={plan} />
            <div className="scroll">
              {items.length === 0 ? (
                <Empty sm icon="day" title={tab === "done" ? "Пока ничего не готово" : tab === "waiting" ? "Никто ничего не ждёт" : "Пусто"} />
              ) : (
                <div className="list" role="list">
                  {groups.map((g, gi) => (
                    <div key={gi}>
                      <div className="gh">{g.part ? `${PART_TITLE[g.part]} · ${hh(plan.parts[g.part][0])}–${hh(plan.parts[g.part][1])}` : "Без части дня"}<span className="ln" /><PartHours plan={plan} part={g.part} /></div>
                      {g.items.map((t) => <Row key={t.id} t={t} sel={t.id === sel} nowId={plan.now_id} today={plan.today} readOnly={past} onCheck={() => complete(t)}
                        onEst={past || t.state === "done" || byItems(t) ? undefined : (at) => setEst(est?.id === t.id ? null : { id: t.id, at })} />)}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="keys">
              {!past && <><span><kbd>X</kbd> готово</span><span><kbd>S</kbd> {isToday ? "на завтра" : "на день позже"}</span></>}
              <span><kbd>←</kbd> <kbd>→</kbd> день</span>{!isToday && <span><kbd>T</kbd> сегодня</span>}
              {!past && <span><kbd>C</kbd> задача</span>}<span><kbd>J</kbd> <kbd>K</kbd> вверх-вниз</span>
            </div>
          </div>
        )}
      </div>
      {est && rated && <EstPop key={est.id} t={rated} at={est.at} onClose={() => setEst(null)} />}
      {adding && <NewTask today={plan.today} day={plan.day} onClose={() => setAdding(false)} open={false} />}
    </Shell>
  );
}

/** Что не помещается: одна задача, которую можно сдвинуть. */
function Fit({ plan }: { plan: DayPlan }) {
  const f = useFit(plan);
  return f && (
    <div className="fit" data-new="hours" data-testid="fit"><span title={f.task?.title}>{f.text}</span>
      {f.acts.length > 0 && <div className="a">{f.acts.map((a) => <button key={a.label} className="btn sm" disabled={f.busy} onClick={a.go}>{a.label}</button>)}</div>}
    </div>
  );
}

function Row({ t, sel, nowId, today, readOnly, onCheck, onEst }: {
  t: TaskBrief; sel: boolean; nowId: number | null; today: string; readOnly?: boolean; onCheck: () => void; /** спросить, сколько займёт */ onEst?: (at: HTMLElement) => void;
}) {
  const nav = useNavigate();
  const right = t.checklist && t.id === nowId && t.state !== "done"
    ? `${t.checklist.done}/${t.checklist.total}`
    : t.state === "done" && t.done_at ? hm(t.done_at)
    : t.time || (t.until_day ? `до ${shortDay(t.until_day)}` : "");
  const label = chainLabel(t), note = noteOf(t, today);
  return (
    <div role="listitem" className={"row hr" + (t.state === "done" ? " x" : "") + (sel ? " sel" : "")} data-task={t.id}
      onClick={(e) => !(e.target as HTMLElement).closest("button") && nav(`/task/${t.id}`)}>
      {readOnly ? <i className={statusClass(t, nowId)} aria-hidden="true" />
        : <button className={statusClass(t, nowId)} onClick={onCheck} aria-label={t.state === "done" ? "Вернуть в работу" : "Отметить готовой"} title={t.state === "done" ? "Вернуть в работу" : "Готово (X)"} />}
      <span className="t">{t.title}{t.goal && <span className="gmark" title={`Ведёт к вехе «${t.goal.milestone}» цели «${t.goal.goal}»`} aria-label={`Ведёт к цели «${t.goal.goal}»`}><Icon n="goals" size={13} /></span>}<RepeatMark t={t} />{isWaiting(t) && <span className="w">ждёт</span>}{note && <span className="am">{note}</span>}</span>
      {label ? <span className="chip">{label}</span> : <span />}
      {onEst ? <button className={"es num" + (t.mins ? "" : " no")} data-new="hours" aria-haspopup="dialog" onClick={(e) => onEst(e.currentTarget)}
          aria-label={t.mins ? `Займёт ${dur(t.mins)}, изменить` : `Оценить время: ${t.title}`} title={t.mins ? "Изменить оценку" : "Сколько займёт?"}>{dur(t.mins) || "оценить"}</button>
        : <span className="es num" data-new="hours" title={byItems(t) ? "Время по пунктам чек-листа" : undefined}>{dur(t.mins)}</span>}
      <span className="tm num">{right}</span>
    </div>
  );
}

/** ‹ дата › — по дате открывается месяц с точками задач; щелчок по дню — этот день. */
function DaySwitch({ day, today, open, setOpen, onGo }: {
  day: string; today: string; open: boolean; setOpen: (v: boolean) => void; onGo: (d: string) => void;
}) {
  const [first, setFirst] = useState(monthOf(day));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) setFirst(monthOf(day)); }, [open, day]);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, [open, setOpen]);
  const grid = gridDays(first);
  const [cal] = useData(() => (open ? api.calendar(grid[0], grid[grid.length - 1]) : Promise.resolve(undefined)), [open, first]);
  const marks = (iso: string): DayMark | undefined => {
    const v = cal?.days[iso];
    if (!v) return undefined;
    const openN = v.items.filter((t) => t.state !== "done");
    return { open: openN.length, blocked: openN.filter((t) => t.waiting.some((w) => w.hard)).length, done: v.items.length - openN.length, pay: v.pay.length > 0 };
  };
  return (
    <div className="dsw" role="group" aria-label="Выбор дня" ref={box}>
      <button className="rb" onClick={() => onGo(addDays(day, -1))} aria-label="Предыдущий день" title="Предыдущий день (←)"><Icon n="left" /></button>
      <button className="dt" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog" title="Открыть календарь" data-testid="day-pick">
        <Icon n="planned" />{longDay(day)}
      </button>
      <button className="rb" onClick={() => onGo(addDays(day, 1))} aria-label="Следующий день" title="Следующий день (→)"><Icon n="right" /></button>
      {open && (
        <div className="dpop" role="dialog" aria-label="Календарь">
          <MonthHead first={first} onShift={(n) => setFirst(shiftMonth(first, n))} onToday={() => onGo(today)} />
          <MonthGrid small first={first} today={today} sel={day} marks={marks} onPick={onGo} />
        </div>
      )}
    </div>
  );
}
