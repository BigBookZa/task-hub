// Задача в списках телефона: строка, шторка действий (три точки) и сами действия с «Отменить».
import { useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type TaskBrief } from "../api";
import { useMoved } from "../components/ChainMove";
import { EstForm } from "../components/Hours";
import { Icon } from "../components/Icon";
import { weekStart } from "../components/Month";
import { noteOf, RepeatForm, RepeatMark, useAnswered, WaitForm } from "../components/Repeat";
import { nextText, useUi } from "../components/ui";
import { addDays, diffDays, dur, hm, longDay, range, relDay, shortDay, statusClass, wdFull, wdShort } from "../util";
import { DaySheet, Sheet } from "./ui";

const WD = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const MON_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
export const dayNum = (iso: string) => Number(iso.slice(8));
export const monGen = (iso: string) => MON_GEN[Number(iso.slice(5, 7)) - 1];
/** «понедельник, 21 декабря» */
export const fullDay = (iso: string) => `${wdFull(iso)}, ${dayNum(iso)} ${monGen(iso)}`;

export const isWaiting = (t: TaskBrief) => t.state !== "done" && t.waiting.some((w) => w.hard);
/** «П-07, шаг 3 из 5», метка или тип. */
export const stepOf = (t: TaskBrief) => (t.chain ? `${t.chain.name}, шаг ${t.chain.pos} из ${t.chain.total}` : t.tag || t.type?.name || "");

/** Действия с задачей: те же, что на компьютере, — с сообщением и «Отменить». true — получилось. */
export function useTaskActs(today: string) {
  const ui = useUi();
  const moved = useMoved();
  const run = async (f: () => Promise<string | void>, msg = ""): Promise<boolean> => {
    try {
      const said = await f();
      ui.toast(said || msg, { undoLast: true });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) ui.toast(`Сначала нужно закрыть: ${e.message.replace(/^Ждёт: /, "")}`, { err: true });
      else ui.fail(e);
      return false;
    }
  };
  return {
    run,
    check: (t: TaskBrief) => (t.state === "done"
      ? run(async () => { await api.reopen(t.id); }, `«${t.title}» снова в работе`)
      : run(async () => {
          const r = await api.complete(t.id);
          return `Готово: «${t.title}»${r.freed?.length ? ` · больше не ждёт: «${r.freed[0].title}»` : ""}${nextText(r)}`;
        })),
    plan: async (t: TaskBrief, d: string) => {
      try { moved(await api.plan(t.id, d), `«${t.title}» — на ${relDay(d, today)}`); return true; } catch (e) { ui.fail(e); return false; }
    },
    backlog: (t: TaskBrief) => run(async () => { await api.backlog(t.id); }, `«${t.title}» в беклоге`),
    skip: (t: TaskBrief) => run(async () => `Пропущено. Следующий раз — ${longDay((await api.skip(t.id)).day!)}`),
    archive: (t: TaskBrief) => run(async () => { await api.archive(t.id); }, `«${t.title}» в архиве`),
    remove: (t: TaskBrief) => run(async () => { await api.deleteTask(t.id); }, `Удалено: «${t.title}»`),
  };
}

/** Кружок задачи: касание — готово или вернуть в работу. */
export function Check({ t, nowId, readOnly, onCheck }: { t: TaskBrief; nowId?: number | null; readOnly?: boolean; onCheck?: () => void }) {
  const cls = "p-st " + statusClass(t, nowId).slice(3);
  if (readOnly) return <span className={cls} aria-hidden="true"><i><Icon n="check" /></i></span>;
  const done = t.state === "done";
  return <button className={cls} onClick={onCheck} aria-label={`${done ? "Вернуть в работу" : "Отметить готовой"}: ${t.title}`}><i><Icon n="check" /></i></button>;
}

export function TaskRow({ t, today, nowId, readOnly, part, onCheck, onMore, onEst }: {
  t: TaskBrief; today: string; nowId?: number | null; readOnly?: boolean; /** подпись вместо времени, когда времени нет («утро») */ part?: string;
  onCheck?: () => void; onMore?: () => void; /** «Мой день»: оценки нет — спросить, сколько займёт */ onEst?: () => void;
}) {
  const done = t.state === "done";
  const right = done ? (t.done_at ? hm(t.done_at) : "") : t.time || part || "";
  const sub = [stepOf(t), t.until_day && !done ? `до ${shortDay(t.until_day)}` : ""].filter(Boolean).join(" · ");
  const mins = dur(t.mins);
  const wait = isWaiting(t), note = noteOf(t, today);
  return (
    <div className={"p-row" + (done ? " dn" : "")} data-task={t.id}>
      <Check t={t} nowId={nowId} readOnly={readOnly} onCheck={onCheck} />
      <Link className="p-x" to={`/task/${t.id}`}>
        <b>{t.title}{t.goal && <span className="p-flag" title={`Ведёт к цели «${t.goal.goal}»`}><Icon n="goals" size={14} /></span>}<RepeatMark t={t} /></b>
        {(mins || wait || note || sub) && <small>{mins}{mins && (wait || note || sub) ? " · " : ""}{wait && <em className="red">ждёт</em>}{wait && (note || sub) ? " · " : ""}{note && <em className="ambt">{note}</em>}{note && sub ? " · " : ""}{sub}</small>}
      </Link>
      {onEst && <button className="p-es" onClick={onEst} aria-label={`Оценить время: ${t.title}`}>оценить</button>}
      {right && <time>{right}</time>}
      {onMore && <button className="p-ib" onClick={onMore} aria-label={`Перенести и другие действия: ${t.title}`}><Icon n="dots" /></button>}
    </div>
  );
}

/** Дни недели в ряд: выбор дня или перенос. */
export function WeekStrip({ days, today, sel, min, dots, onPick, label }: {
  days: string[]; today: string; sel: string | null; min?: string; label: string;
  dots?: (iso: string) => string[]; onPick: (iso: string) => void;
}) {
  return (
    <div className="p-wk" role="group" aria-label={label}>
      {days.map((iso, i) => (
        <button key={iso} className={[iso === today ? "today" : "", iso === sel ? "sel" : "", iso < today ? "past" : ""].filter(Boolean).join(" ")}
          disabled={!!min && iso < min} aria-pressed={iso === sel} aria-label={longDay(iso)} data-day={iso} onClick={() => onPick(iso)}>
          <small>{WD[i]}</small><span className="p-n">{dayNum(iso)}</span>
          {dots && <span className="p-dots">{dots(iso).map((c, k) => <i key={k} className={c} />)}</span>}
        </button>
      ))}
    </div>
  );
}

export const RepeatSheet = ({ t, today, onClose }: { t: TaskBrief; today: string; onClose: () => void }) => (
  <Sheet title="Повтор" sub={t.title} onClose={onClose}><div className="p-pad"><RepeatForm phone t={t} today={today} onClose={onClose} /></div></Sheet>
);
/** «Жду ответа»: от кого и до какого дня. Дата — своей шторкой поверх. */
export function WaitSheet({ t, today, onClose }: { t: TaskBrief; today: string; onClose: () => void }) {
  const [cal, setCal] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  return (
    <>
      <Sheet title="Жду ответа" sub={t.title} onClose={onClose}><div className="p-pad"><WaitForm phone t={t} today={today} date={date} onPicked={() => setDate(null)} onDate={() => setCal(true)} onClose={onClose} /></div></Sheet>
      {cal && <DaySheet label="Вернуть в план" today={today} sel={date} min={addDays(today, 1)} onPick={setDate} onClose={() => setCal(false)} />}
    </>
  );
}

/** «Сколько займёт?» */
export const EstSheet = ({ t, onClose }: { t: TaskBrief; onClose: () => void }) => (
  <Sheet title="Сколько займёт?" sub={t.title} onClose={onClose}><div className="p-pad"><EstForm phone t={t} onClose={onClose} /></div></Sheet>
);

/** Три точки у задачи: готово, открыть, перенести, беклог, архив, удалить. week — перенос по дням недели («Календарь»). */
export function TaskSheet({ t, today, week, onEst, onClose }: { t: TaskBrief; today: string; week?: boolean; onEst?: () => void; onClose: () => void }) {
  const acts = useTaskActs(today);
  const answered = useAnswered();
  const [date, setDate] = useState(false);
  const [wait, setWait] = useState(false);
  const go = (f: () => Promise<unknown>) => { onClose(); void f(); };
  const plan = (d: string) => go(() => acts.plan(t, d));
  if (wait) return <WaitSheet t={t} today={today} onClose={onClose} />;
  const more = t.state !== "done" && (
    <>
      {onEst && <button className="p-li ic" onClick={onEst}><Icon n="day" /><span className="p-x"><b>Сколько займёт</b></span>{t.mins ? <span className="r">{dur(t.mins)}</span> : null}</button>}
      {t.wait && <button className="p-li ic" onClick={() => go(() => answered(t))}><Icon n="check" /><span className="p-x"><b>Ответ получен</b></span></button>}
      <button className="p-li ic" onClick={() => setWait(true)}><Icon n="clock" /><span className="p-x"><b>{t.wait ? "Ждать ещё" : "Жду ответа"}</b></span></button>
      {t.repeat && <button className="p-li ic" onClick={() => go(() => acts.skip(t))}><Icon n="repeat" /><span className="p-x"><b>Пропустить этот раз</b></span></button>}
    </>
  );
  if (date) return <DaySheet label="Перенести на день" today={today} sel={t.day} min={today} onPick={(d) => void acts.plan(t, d)} onClose={onClose} />;

  const when = t.day ? (t.until_day ? range(t.day, t.until_day) : week ? fullDay(t.day) : relDay(t.day, today)) + (t.time ? `, ${t.time}` : "") : "без даты";
  if (week && t.day && t.state !== "done") {
    const ws = weekStart(t.day);
    return (
      <Sheet title={t.title} sub={when} onClose={onClose}>
        <div className="p-pad"><span className="p-cap">Перенести на</span></div>
        <WeekStrip label="Перенести на день недели" days={Array.from({ length: 7 }, (_, i) => addDays(ws, i))} today={today} sel={t.day} min={today}
          onPick={(d) => (d === t.day ? onClose() : plan(d))} />
        <button className="p-li ic" onClick={() => setDate(true)}><Icon n="planned" /><span className="p-x"><b>Другая дата</b></span></button>
        {more}
        <button className="p-li ic" onClick={() => go(() => acts.backlog(t))}><Icon n="backlog" /><span className="p-x"><b>В беклог</b></span></button>
      </Sheet>
    );
  }
  // задача на сегодня — предложить завтра и послезавтра, на другой день — сегодня и завтра
  const quick = t.day === today ? [1, 2] : [0, 1].filter((n) => !t.day || diffDays(t.day, today) !== n);
  const name = (n: number) => { const d = addDays(today, n); return n === 0 ? "Сегодня" : n === 1 ? "Завтра" : wdShort(d); };
  return (
    <Sheet title={t.title} sub={[stepOf(t), when].filter(Boolean).join(" · ")} onClose={onClose}>
      <div className="p-pad">
        <div className="p-btns eq">
          <button className="btn teal" onClick={() => go(() => acts.check(t))}>{t.state === "done" ? "Вернуть" : "Готово"}</button>
          <Link className="btn" to={`/task/${t.id}`} onClick={onClose}>Открыть</Link>
        </div>
        {t.state !== "done" && (
          <>
            <span className="p-cap">Перенести на</span>
            <div className="p-btns eq">
              {quick.map((n) => <button key={n} className="btn" onClick={() => plan(addDays(today, n))}>{name(n)}</button>)}
              <button className="btn" onClick={() => setDate(true)}><Icon n="planned" />Дата</button>
            </div>
          </>
        )}
      </div>
      <div className="p-gap" />
      {more}
      {t.state !== "done" && <button className="p-li ic" onClick={() => go(() => acts.backlog(t))}><Icon n="backlog" /><span className="p-x"><b>В беклог</b></span></button>}
      <button className="p-li ic" onClick={() => go(() => acts.archive(t))}><Icon n="archive" /><span className="p-x"><b>В архив</b></span></button>
      <button className="p-li ic danger" onClick={() => go(() => acts.remove(t))}><Icon n="trash" /><span className="p-x"><b>Удалить</b></span></button>
    </Sheet>
  );
}
