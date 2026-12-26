// Тихий месяц (1.8.1): числа кружками, под ними точки — открытые задачи, выполненные, платёж. Сегодня — бирюзовое
// кольцо, выбранный день — тёмный круг, неделя выбранного дня — полоса. Используют «Запланированные» и календарь по
// дате в «Моём дне». На день можно бросить задачу (onDrop) — кроме прошедших дней.
import { useState, type DragEvent, type ReactNode } from "react";
import { addDays, isoDay, parseDay } from "../util";
import { Icon } from "./Icon";

export const MONTHS_NOM = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WK = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];

/** Первое число месяца дня iso. */
export const monthOf = (iso: string) => iso.slice(0, 8) + "01";
/** Первое число соседнего месяца. */
export const shiftMonth = (first: string, n: number) => {
  const d = parseDay(first);
  return isoDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
};
/** Понедельник недели дня iso. */
export const weekStart = (iso: string) => addDays(iso, -((parseDay(iso).getUTCDay() + 6) % 7));
/** Дни сетки месяца: с понедельника до воскресенья, целыми неделями. */
export function gridDays(first: string): string[] {
  const start = weekStart(first);
  const d = parseDay(first);
  const last = isoDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
  const end = addDays(weekStart(last), 6);
  const out: string[] = [];
  for (let x = start; x <= end; x = addDays(x, 1)) out.push(x);
  return out;
}

export interface DayMark { open: number; blocked: number; done: number; pay: boolean }

export function MonthGrid({ first, today, sel, band, marks, onPick, onDrop, small, min }: {
  first: string; today: string; sel: string | null; band?: boolean;
  marks?: (iso: string) => DayMark | undefined;
  onPick: (iso: string) => void;
  /** задачу бросили на день; прошедшие дни бросок не принимают */
  onDrop?: (iso: string, taskId: number) => void;
  small?: boolean;
  /** дни раньше этого не выбираются: перенести задачу в прошлое нельзя */
  min?: string;
}) {
  const days = gridDays(first);
  const selWeek = sel ? weekStart(sel) : null;
  const [over, setOver] = useState<string | null>(null);
  const month = first.slice(0, 7);
  const accept = (iso: string) => !!onDrop && iso >= today;
  const drop = (iso: string) => (e: DragEvent) => {
    setOver(null);
    const id = Number(e.dataTransfer.getData("text/task-id"));
    if (!accept(iso) || !id) return;
    e.preventDefault();
    onDrop!(iso, id);
  };
  return (
    <div className={"mon" + (small ? " sm" : "")}>
      <div className="mwk" aria-hidden="true">{WK.map((w) => <span key={w}>{w}</span>)}</div>
      <div className="mgrid" role="grid" aria-label={`${MONTHS_NOM[Number(first.slice(5, 7)) - 1]} ${first.slice(0, 4)}`}>
        {days.map((iso, i) => {
          const out = iso.slice(0, 7) !== month;
          const m = marks?.(iso);
          const inBand = band && selWeek && weekStart(iso) === selWeek;
          const cl = ["c"];
          if (inBand) { cl.push("band"); if (i % 7 === 0) cl.push("bs"); if (i % 7 === 6) cl.push("be"); }
          if (out) cl.push("out");
          if (iso < today) cl.push("past");
          if (iso === today) cl.push("today");
          if (iso === sel) cl.push("sel");
          if (over === iso) cl.push("drop");
          const dots: string[] = [];
          if (m && !out) {
            for (let k = 0; k < Math.min(m.open, 3); k++) dots.push(k < m.blocked ? "cr" : "");
            if (m.done && !m.open) dots.push("dn");
            if (m.pay) dots.push("py");
          }
          const d = Number(iso.slice(8));
          const label = `${d} ${MONTHS_NOM[Number(iso.slice(5, 7)) - 1].toLowerCase()}` +
            (m ? (m.open ? `, задач: ${m.open}` : "") + (m.done ? `, выполнено: ${m.done}` : "") + (m.pay ? ", платёж" : "") : "");
          return (
            <button key={iso} type="button" className={cl.join(" ")} data-day={iso} aria-label={label} aria-pressed={iso === sel} disabled={!!min && iso < min}
              onClick={() => onPick(iso)}
              onDragOver={(e) => { if (accept(iso)) { e.preventDefault(); if (over !== iso) setOver(iso); } }}
              onDragLeave={() => over === iso && setOver(null)}
              onDrop={drop(iso)}>
              <span className="n">{d}</span>
              <span className="dots">{dots.map((c, k) => <i key={k} className={c} />)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Шапка месяца: «Декабрь 2026», ‹ «Сегодня» ›. */
export function MonthHead({ first, onShift, onToday, children }: { first: string; onShift: (n: number) => void; onToday?: () => void; children?: ReactNode }) {
  return (
    <div className="mh">
      <b>{MONTHS_NOM[Number(first.slice(5, 7)) - 1]}</b><span>{first.slice(0, 4)}</span>
      <div className="mnav">
        <button type="button" className="rb" onClick={() => onShift(-1)} aria-label="Предыдущий месяц" title="Предыдущий месяц"><Icon n="left" /></button>
        {onToday && <button type="button" className="btn sm ghost" onClick={onToday}>Сегодня</button>}
        <button type="button" className="rb" onClick={() => onShift(1)} aria-label="Следующий месяц" title="Следующий месяц"><Icon n="right" /></button>
        {children}
      </div>
    </div>
  );
}
