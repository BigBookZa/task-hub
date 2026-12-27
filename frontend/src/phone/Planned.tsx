// «Запланированные» на телефоне (макет mockups/phone/planned.html): месяц (сворачивается до недели), неделя списком по
// дням, «Впереди». Выбранный день помнит адрес (?d=) — на него встаёт и новая задача по «+».
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type CalPay, type TaskBrief } from "../api";
import { Icon } from "../components/Icon";
import { gridDays, monthOf, MonthGrid, MonthHead, shiftMonth, weekStart } from "../components/Month";
import { useData } from "../components/ui";
import { load, weekLabel } from "../pages/Planned";
import { addDays, longDay, PART_RU, plural, shortDay, wdFull } from "../util";
import { dayNum, monGen, TaskRow, TaskSheet, useTaskActs } from "./tasks";
import { Bar, markOf, usePhoneUi, Wait } from "./ui";

const tasksWord = (n: number) => `${n} ${plural(n, "задача", "задачи", "задач")}`;

export default function PhonePlanned() {
  const { add } = usePhoneUi();
  const [search, setSearch] = useSearchParams();
  const [counts] = useData(api.counts);
  const today = counts?.today || "";
  const sel = search.get("d") || today;
  const [first, setFirst] = useState<string | null>(null);
  const [mini, setMini] = useState(() => localStorage.getItem("th-ph-mini") === "on");
  const [act, setAct] = useState<TaskBrief | null>(null);
  const [jump, setJump] = useState<string | null>(null);
  const acts = useTaskActs(today);
  const view = first || (sel ? monthOf(sel) : "");
  const grid = view ? gridDays(view) : [];
  const ws = sel ? weekStart(sel) : "";
  const [cal] = useData(() => (view && ws ? load(grid[0], grid[grid.length - 1], ws, addDays(ws, 6)) : Promise.resolve(undefined)), [view, ws]);

  // выбрали день — его список виден, даже если он ниже экрана
  useEffect(() => {
    if (!jump || !cal) return;
    document.getElementById("pd-" + jump)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    setJump(null);
  }, [jump, cal]);

  if (!today || !cal) return <><Bar title="Запланированные" /><main><Wait /></main></>;

  const pick = (iso: string, keep = false) => {
    setSearch(iso === today ? {} : { d: iso }, { replace: true });
    if (!keep) setFirst(null);
    setJump(iso);
  };
  const shiftWeek = (n: number) => { setSearch(addDays(sel, 7 * n) === today ? {} : { d: addDays(sel, 7 * n) }, { replace: true }); setFirst(null); };
  // свёрнутый месяц показывает одну неделю: листаем вместе с выбранным днём, иначе показывать было бы нечего
  const shift = (n: number) => {
    const m = shiftMonth(view, n);
    if (!mini) { setFirst(m); return; }
    const d = m === monthOf(today) ? today : m;
    setSearch(d === today ? {} : { d }, { replace: true });
    setFirst(null);
  };
  const flip = () => { localStorage.setItem("th-ph-mini", mini ? "off" : "on"); if (!mini) setFirst(null); setMini(!mini); };
  const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const a = cal.ahead;

  return (
    <>
      <Bar title="Запланированные" />
      <main>
        <div className={mini ? "p-cal one" : "p-cal"}>
          <MonthHead first={view} onShift={shift} onToday={() => pick(today)}>
            <button type="button" className="rb" onClick={flip} aria-expanded={!mini} aria-label={mini ? "Показать месяц" : "Свернуть месяц до недели"}><Icon n="chev" /></button>
          </MonthHead>
          <MonthGrid first={view} today={today} sel={sel} band marks={(iso) => markOf(cal, iso)} onPick={(iso) => pick(iso, iso.slice(0, 7) === view.slice(0, 7))} />
        </div>
        <div className="p-wh">
          <div><h2>{dayNum(week[0])}{week[0].slice(5, 7) === week[6].slice(5, 7) ? "" : " " + monGen(week[0])} — {dayNum(week[6])} {monGen(week[6])}</h2> <span>{weekLabel(ws, today)}</span></div>
          <button className="p-ib" onClick={() => shiftWeek(-1)} aria-label="Прошлая неделя"><Icon n="left" /></button>
          <button className="p-ib" onClick={() => shiftWeek(1)} aria-label="Следующая неделя"><Icon n="right" /></button>
        </div>
        {a.total === 0 && week.every((d) => !cal.days[d]) && <p className="p-lead">Впереди задач нет. Нажмите «Добавить» у нужного дня — задача встанет на него.</p>}
        {week.map((iso) => {
          const items = cal.days[iso]?.items || [], pays = cal.days[iso]?.pay || [];
          const past = iso < today, isToday = iso === today;
          const done = items.filter((t) => t.state === "done").length;
          const count = [items.length ? (past ? `выполнено ${done} из ${items.length}` : tasksWord(items.length)) : "", pays.length ? (pays.length === 1 ? "платёж" : `${pays.length} ${plural(pays.length, "платёж", "платежа", "платежей")}`) : ""].filter(Boolean).join(" и ");
          const other = iso.slice(0, 7) !== sel.slice(0, 7) ? ` · ${monGen(iso)}` : "";
          return (
            <section key={iso} id={"pd-" + iso} className={"p-dd" + (iso === sel ? " sel" : "")} aria-label={longDay(iso)} data-day-list={iso}>
              <div className="p-gh">
                <h3>{dayNum(iso)}, {wdFull(iso)}{other}</h3> {count || "свободно"}
                {isToday || (past && items.length > 0) ? <Link className="r" to={isToday ? "/" : `/?d=${iso}`}>{isToday ? "Мой день" : "Открыть"}</Link>
                  : !past && !items.length ? <button className="r" onClick={() => add(iso)} aria-label={`Добавить задачу на ${longDay(iso)}`}>Добавить</button> : null}
              </div>
              {pays.map((p) => <Pay key={`${p.record_id}-${p.paid}`} p={p} today={today} />)}
              {!past && !isToday && items.map((t) => <TaskRow key={t.id} t={t} today={today} part={t.part ? PART_RU[t.part] : ""} onCheck={() => acts.check(t)} onMore={() => setAct(t)} />)}
            </section>
          );
        })}
        {a.total > 0 && (
          <section aria-label="Впереди" data-testid="ahead">
            <div className="p-gh top"><h3>Впереди</h3></div>
            <button className="p-li" onClick={() => pick(addDays(today, 1))}><span className="p-x"><b>До конца недели</b></span><span className="r">{a.week ? tasksWord(a.week) : "нет задач"}</span></button>
            <button className="p-li" onClick={() => pick(a.month_end)}><span className="p-x"><b>До конца {monGen(today)}</b></span><span className="r">{a.month ? tasksWord(a.month) : "нет задач"}</span></button>
            {!!counts?.answers && <Link className="p-li" to="/backlog?tab=wait"><span className="p-x"><b>Жду ответа</b></span><span className="r">{tasksWord(counts.answers)}</span></Link>}
            {a.pay && <button className="p-li" onClick={() => pick(a.pay!.date)}><span className="p-x"><b>{a.pay.title}</b><small>платёж {longDay(a.pay.date)}</small></span><span className="r ambt">{a.pay.amount}</span></button>}
          </section>
        )}
      </main>
      {act && <TaskSheet week t={act} today={today} onClose={() => setAct(null)} />}
    </>
  );
}

function Pay({ p, today }: { p: CalPay; today: string }) {
  const note = p.paid ? "оплачено" : p.late ? "просрочен" : p.task_set ? "«Оплатить» уже в плане" : p.task_day ? `«Оплатить» встанет ${p.task_day === today ? "сегодня" : shortDay(p.task_day)}` : "";
  return (
    <Link className="p-li" to={`/r/${p.registry_id}?rec=${p.record_id}`}>
      <span className="p-x"><b>Платёж: {p.title}</b>{note && <small>{note}</small>}</span>{p.amount && <span className={"r " + (p.paid ? "" : p.late ? "red" : "ambt")}>{p.amount}</span>}
    </Link>
  );
}
