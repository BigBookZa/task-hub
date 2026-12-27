// «Мой день» на телефоне (макет mockups/phone/day.html): неделя, цель, «Сейчас», перенос, задачи по частям дня.
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type DayPlan, type Part, type TaskBrief } from "../api";
import { askHermes, ProposalCard } from "../components/Chat";
import { Icon } from "../components/Icon";
import { byItems, PartHours, useFit } from "../components/Hours";
import { noteOf } from "../components/Repeat";
import { weekStart } from "../components/Month";
import { useData, useUi } from "../components/ui";
import { sigChip } from "../pages/Goals";
import { addDays, dur, hh, PART_TITLE, plural, shortDay } from "../util";
import { EstSheet, fullDay, stepOf, TaskRow, TaskSheet, useTaskActs, WeekStrip } from "./tasks";
import { Bar, Blank, DaySheet, markOf, usePhoneUi, Wait } from "./ui";

const ASK = "Собери мне день: посмотри план, переносы, беклог и цепочки и предложи план на сегодня одним списком на подтверждение";

export default function PhoneDay() {
  const ui = useUi();
  const { add } = usePhoneUi();
  const [search, setSearch] = useSearchParams();
  const asked = search.get("d") || undefined;
  const [plan] = useData(() => api.day(asked), [asked]);
  const today = plan?.today || "";
  const day = asked || today;
  const ws = day ? weekStart(day) : "";
  const [cal] = useData(() => (ws ? api.calendar(ws, addDays(ws, 6)) : Promise.resolve(undefined)), [ws]);
  const [month, setMonth] = useState(false);
  const [act, setAct] = useState<TaskBrief | null>(null);
  const [est, setEst] = useState<TaskBrief | null>(null);
  const [showDone, setShowDone] = useState(false);
  const acts = useTaskActs(today);

  const now = plan?.items.find((t) => t.id === plan.now_id && t.state !== "done") || null;
  const done = useMemo(() => (plan?.items || []).filter((t) => t.state === "done"), [plan]);
  const groups = useMemo(() => {
    const out: { part: Part | null; items: TaskBrief[] }[] = [];
    for (const t of (plan?.items || []).filter((x) => x.state !== "done" && x.id !== now?.id)) {
      const last = out[out.length - 1];
      if (last && last.part === t.part) last.items.push(t);
      else out.push({ part: t.part, items: [t] });
    }
    return out;
  }, [plan, now?.id]);

  if (!plan) return <><Bar title="Мой день" /><main><Wait /></main></>;

  const goDay = (d: string) => setSearch(d === today ? {} : { d });
  const isToday = day === today, past = day < today;
  const carry = plan.carry, late = carry[0]?.carried_from;
  const shown = plan.day === day; // пока грузится другой день, прошлый список бледный и не нажимается
  const g = plan.goal;
  const dots = (iso: string) => {
    const m = markOf(cal, iso);
    if (!m) return [];
    const out: string[] = Array.from({ length: Math.min(m.open, 3) }, (_, k) => (k < m.blocked ? "cr" : ""));
    if (m.done && !m.open) out.push("dn");
    if (m.pay) out.push("py");
    return out.slice(0, 4);
  };
  const segs = now?.checklist?.total ? Math.round((now.checklist.done / now.checklist.total) * 20) : 0;
  const open = plan.items.length - done.length;

  return (
    <>
      <Bar title="Мой день" sub={<button className="p-dayb" onClick={() => setMonth(true)} aria-haspopup="dialog" data-testid="day-pick">{fullDay(day)}<Icon n="chev" /></button>}>
        {isToday ? <button className="btn sm pri" onClick={() => askHermes(undefined, ASK).catch(ui.fail)}>Собрать день</button>
          : <button className="btn sm" onClick={() => goDay(today)}>Сегодня</button>}
      </Bar>
      <main>
        <WeekStrip label="Дни недели" days={Array.from({ length: 7 }, (_, i) => addDays(ws, i))} today={today} sel={day} dots={dots} onPick={goDay} />
        {!shown ? <Wait /> : (
          <>
            {past && <p className="p-lead">Прошедший день — только просмотр.</p>}
            {g && (
              <Link className="p-goalb" to={`/goals/${g.id}`} data-testid="goal-strip">
                <Icon n="goals" /><b>{g.name}</b>
                <span className="m">{g.next_milestone ? `веха ${shortDay(g.next_milestone.day)}` : g.value_text}</span>
                <span className={g.signal.level === "ok" || g.signal.level === "none" ? "chip" : sigChip(g.signal)}>{g.signal.level === "ok" ? "по плану" : g.signal.short || g.signal.text}</span>
                <Icon n="right" />
              </Link>
            )}
            {(plan.goal_proposals || []).length > 0 && <div className="p-props">{plan.goal_proposals!.map((p) => <ProposalCard key={p.id} p={p} />)}</div>}
            {now && (
              <section className="p-now" aria-label="Сейчас" data-testid="now">
                <small>Сейчас{now.chain ? ` · ${stepOf(now)}` : now.part ? ` · ${PART_TITLE[now.part].toLowerCase()}` : ""}{now.mins ? ` · ${dur(now.mins)}` : ""}{noteOf(now, today) && ` · ${noteOf(now, today)}`}</small>
                <h2><Link to={`/task/${now.id}`}>{now.title}</Link></h2>
                {now.checklist && now.checklist.total > 0
                  ? <div className="p-segs"><span aria-hidden="true">{Array.from({ length: 20 }, (_, i) => <i key={i} className={i < segs ? "on" : ""} />)}</span><em className="num">{now.checklist.done} из {now.checklist.total}</em></div>
                  : <div className="p-gap" />}
                <div className="p-btns eq"><button className="btn teal" onClick={() => acts.check(now)}>Готово</button><Link className="btn" to={`/task/${now.id}`}>Открыть</Link></div>
              </section>
            )}
            {isToday && carry.length > 0 && (
              <section className="p-late" aria-label="Перенос" data-testid="carry">
                <span className="muted">{carry.length > 1 ? `Не закрыто: ${carry.length} ·` : late && late < addDays(today, -1) ? `Не закрыта с ${shortDay(late)}:` : "Со вчера не закрыта:"}</span>{" "}
                <Link to={`/task/${carry[0].id}`}>{carry[0].title}</Link>
                <div className="p-btns eq">
                  <button className="btn" onClick={() => acts.plan(carry[0], today)}>Сегодня</button>
                  <button className="btn" onClick={() => acts.plan(carry[0], addDays(today, 1))}>Завтра</button>
                  <button className="btn" onClick={() => acts.backlog(carry[0])}>В беклог</button>
                </div>
                {carry.length > 1 && <Link className="p-more" to="/carry">Все переносы</Link>}
              </section>
            )}
            <Fit plan={plan} />
            {groups.map((x, i) => (
              <div key={i}>
                <div className="p-gh">{x.part ? `${PART_TITLE[x.part]} · ${hh(plan.parts[x.part][0])}–${hh(plan.parts[x.part][1])}` : "Без части дня"}<PartHours short plan={plan} part={x.part} /></div>
                {x.items.map((t) => <TaskRow key={t.id} t={t} today={today} nowId={plan.now_id} readOnly={past} onCheck={() => acts.check(t)} onMore={past ? undefined : () => setAct(t)}
                  onEst={past || t.mins || byItems(t) ? undefined : () => setEst(t)} />)}
              </div>
            ))}
            {!past && open === 0 && done.length > 0 && <p className="p-lead p-all">Всё сделано: {done.length} {plural(done.length, "задача", "задачи", "задач")}.</p>}
            {done.length > 0 && (past ? done.map((t) => <TaskRow key={t.id} t={t} today={today} readOnly />) : (
              <>
                <button className="p-gh" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>Готово · {done.length}<Icon n="chev" /></button>
                {showDone && done.map((t) => <TaskRow key={t.id} t={t} today={today} onCheck={() => acts.check(t)} onMore={() => setAct(t)} />)}
              </>
            ))}
            {plan.items.length === 0 && !(isToday && carry.length) && (
              isToday ? (
                <Blank icon="day" title="На сегодня задач нет" text="Добавьте задачу или нажмите «Собрать день» — Гермес предложит план из беклога и цепочек.">
                  <button className="btn pri" onClick={() => add()}>Добавить задачу</button><Link className="btn" to="/templates">Запустить шаблон</Link>
                </Blank>
              ) : past ? <Blank icon="planned" title="В этот день задач не было" /> : (
                <Blank icon="planned" title="На этот день задач нет" text="Добавьте задачу — она появится здесь и в календаре.">
                  <button className="btn pri" onClick={() => add(day)}>Добавить на этот день</button><Link className="btn" to="/backlog">Из беклога</Link>
                </Blank>
              )
            )}
          </>
        )}
      </main>
      {month && <DaySheet label="Выбор дня" today={today} sel={day} onPick={goDay} onClose={() => setMonth(false)} />}
      {act && <TaskSheet t={act} today={today} onEst={act.state === "done" || byItems(act) ? undefined : () => { setAct(null); setEst(act); }} onClose={() => setAct(null)} />}
      {est && <EstSheet t={est} onClose={() => setEst(null)} />}
    </>
  );
}

/** Что не помещается: одна задача, которую можно сдвинуть. */
function Fit({ plan }: { plan: DayPlan }) {
  const f = useFit(plan);
  return f && (
    <section className="p-fit fit" aria-label="Не помещается" data-testid="fit">{f.text}
      {f.acts.length > 0 && <div className="p-btns eq">{f.acts.map((a) => <button key={a.label} className="btn" disabled={f.busy} onClick={a.go}>{a.label}</button>)}</div>}
    </section>
  );
}
