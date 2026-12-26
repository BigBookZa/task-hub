// «Запланированные» (1.8.1, макет АБ-1): слева тихий месяц с подсвеченной неделей и «Впереди», справа неделя
// выбранного дня списком по дням. Задачу можно перетащить на другой день — в списке и на день в календаре, с
// «Отменить». Прошлые дни — только просмотр. Клавиши: ← → неделя, T сегодня, C задача на выбранный день.
import { useEffect, useMemo, useState, type DragEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError, type CalPay, type Calendar, type TaskBrief } from "../api";
import { Icon } from "../components/Icon";
import { gridDays, monthOf, MONTHS_NOM, MonthGrid, MonthHead, shiftMonth, weekStart, type DayMark } from "../components/Month";
import { NewTask } from "../components/NewTask";
import { Shell } from "../components/Shell";
import { useData, useUi } from "../components/ui";
import { addDays, chainLabel, diffDays, hm, longDay, parseDay, plural, shortDay, statusClass, wdShort } from "../util";

const WD_FULL = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
const MON_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const dayNum = (iso: string) => Number(iso.slice(8));
const monIdx = (iso: string) => Number(iso.slice(5, 7)) - 1;
const tasksWord = (n: number) => `${n} ${plural(n, "задача", "задачи", "задач")}`;

/** Подписи недели: «эта неделя», «следующая неделя», «через 3 нед.», «прошлая неделя», «2 нед. назад». */
export function weekLabel(ws: string, today: string) {
  const n = Math.round(diffDays(ws, weekStart(today)) / 7);
  return n === 0 ? "эта неделя" : n === 1 ? "следующая неделя" : n > 1 ? `через ${n} нед.` : n === -1 ? "прошлая неделя" : `${-n} нед. назад`;
}

/** Задачи и платежи за месяц сетки и выбранную неделю: одним запросом, если влезает в 62 дня, иначе двумя. */
export async function load(gridA: string, gridB: string, wkA: string, wkB: string): Promise<Calendar> {
  const a = gridA < wkA ? gridA : wkA, b = gridB > wkB ? gridB : wkB;
  if (diffDays(b, a) <= 62) return api.calendar(a, b);
  const [m, w] = await Promise.all([api.calendar(gridA, gridB), api.calendar(wkA, wkB)]);
  return { ...m, days: { ...m.days, ...w.days } };
}

export default function Planned() {
  const ui = useUi();
  const nav = useNavigate();
  const [search, setSearch] = useSearchParams();
  const [counts] = useData(api.counts);
  const today = counts?.today || "";
  const sel = search.get("d") || today;
  const [first, setFirst] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const view = first || (sel ? monthOf(sel) : "");

  const grid = view ? gridDays(view) : [];
  const ws = sel ? weekStart(sel) : "";
  const week = ws ? Array.from({ length: 7 }, (_, i) => addDays(ws, i)) : [];
  const [cal] = useData(() => (view && ws ? load(grid[0], grid[grid.length - 1], ws, addDays(ws, 6)) : Promise.resolve(undefined)),
    [view, ws]);

  const pick = (iso: string, keepMonth = false) => {
    setSearch(iso === today ? {} : { d: iso }, { replace: true });
    if (!keepMonth) setFirst(null);
  };
  const shiftWeek = (n: number) => pick(addDays(sel, 7 * n));

  const marks = useMemo(() => {
    const m: Record<string, DayMark> = {};
    for (const [iso, v] of Object.entries(cal?.days || {})) {
      const open = v.items.filter((t) => t.state !== "done");
      m[iso] = { open: open.length, blocked: open.filter((t) => t.waiting.some((w) => w.hard)).length,
        done: v.items.length - open.length, pay: v.pay.length > 0 };
    }
    return m;
  }, [cal]);

  const move = async (id: number, to: string) => {
    const t = Object.values(cal?.days || {}).flatMap((d) => d.items).find((x) => x.id === id);
    if (!t || t.day === to) return;
    try {
      await api.plan(id, to);
      ui.toast(`«${t.title}» — на ${wdShort(to).toLowerCase()}`, { undoLast: true });
    } catch (e) {
      ui.fail(e);
    }
  };

  const complete = async (t: TaskBrief) => {
    try {
      if (t.state === "done") {
        await api.reopen(t.id);
        ui.toast(`«${t.title}» снова в работе`, { undoLast: true });
      } else {
        await api.complete(t.id);
        ui.toast(`Готово: «${t.title}»`, { undoLast: true });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) ui.toast(`Сначала нужно закрыть: ${e.message.replace(/^Ждёт: /, "")}`, { err: true });
      else ui.fail(e);
    }
  };

  // клавиши: ← → неделя, T сегодня, C задача на выбранный день
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (adding || !today || el.closest("input,textarea,select,[contenteditable],.dlg") || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.key === "ArrowLeft") { e.preventDefault(); shiftWeek(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); shiftWeek(1); }
      else if (key === "t" || key === "е") { e.preventDefault(); pick(today); }
      else if (key === "c" || key === "с") { e.preventDefault(); setAdding(sel < today ? today : sel); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (!today || !cal) return <Shell><div className="top"><h1>Запланированные</h1></div></Shell>;

  const a = cal.ahead;
  const weekEmpty = week.every((d) => !cal.days[d]);
  const dropOn = (iso: string) => ({
    onDragOver: (e: DragEvent) => { if (iso >= today) { e.preventDefault(); if (over !== iso) setOver(iso); } },
    onDragLeave: (e: DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null); },
    onDrop: (e: DragEvent) => {
      setOver(null);
      const id = Number(e.dataTransfer.getData("text/task-id"));
      if (iso >= today && id) { e.preventDefault(); move(id, iso); }
    },
  });

  return (
    <Shell>
      <div className="scr-planned fill">
        <div className="top">
          <h1>Запланированные</h1><span className="sp" />
          <button className="btn" onClick={() => setAdding(sel < today ? today : sel)}>+ Задача</button>
        </div>
        <div className="pa">
          <section className="pside" aria-label="Календарь">
            <div>
              <MonthHead first={view} onShift={(n) => setFirst(shiftMonth(view, n))} onToday={() => pick(today)} />
              <MonthGrid first={view} today={today} sel={sel} band marks={(iso) => marks[iso]}
                onPick={(iso) => pick(iso, iso.slice(0, 7) === view.slice(0, 7))} onDrop={(iso, id) => move(id, iso)} />
            </div>
            <div className="sum" data-testid="ahead">
              <h3>Впереди</h3>
              <button className="sl" onClick={() => pick(addDays(today, 1))}><i />Завтра, {wdShort(addDays(today, 1)).toLowerCase().replace(/,.*/, "")} {dayNum(addDays(today, 1))}<span>{a.tomorrow ? tasksWord(a.tomorrow) : "свободно"}</span></button>
              <button className="sl" onClick={() => pick(addDays(today, 1))}><i />До конца недели<span>{a.week ? tasksWord(a.week) : "нет задач"}</span></button>
              <button className="sl" onClick={() => pick(a.month_end)}><i />До конца {MON_GEN[monIdx(today)]}<span>{a.month ? tasksWord(a.month) : "нет задач"}</span></button>
              {a.pay && (
                <button className="sl" onClick={() => pick(a.pay!.date)} title={`Платёж ${longDay(a.pay.date)}`}>
                  <i className="py" /><span className="slt">{a.pay.title}, {shortDay(a.pay.date)}</span><span>{a.pay.amount || "платёж"}</span>
                </button>
              )}
            </div>
          </section>

          <section className="wv" aria-label="Неделя">
            <div className="wvh">
              <b>{dayNum(week[0])} {MON_GEN[monIdx(week[0])]} — {dayNum(week[6])} {MON_GEN[monIdx(week[6])]}</b>
              <span>{weekLabel(ws, today)}</span>
              <button className="rb" onClick={() => shiftWeek(-1)} aria-label="Прошлая неделя" title="Прошлая неделя (←)"><Icon n="left" /></button>
              <button className="rb" onClick={() => shiftWeek(1)} aria-label="Следующая неделя" title="Следующая неделя (→)"><Icon n="right" /></button>
            </div>
            <div className="scroll">
              <div className="wl">
                {weekEmpty && a.total === 0 && (
                  <p className="pnote">Впереди задач нет. Нажмите «+ на этот день» у нужного дня или <kbd>C</kbd> — задача встанет на выбранный день.</p>
                )}
                {week.map((iso) => {
                  const d = cal.days[iso];
                  const items = d?.items || [];
                  const pays = d?.pay || [];
                  const past = iso < today;
                  const done = items.filter((t) => t.state === "done").length;
                  const ct = !items.length ? "свободно" : past ? `выполнено ${done} из ${items.length}` : tasksWord(items.length);
                  const cl = ["dd"];
                  if (!items.length && !pays.length) cl.push("free");
                  if (iso === today) cl.push("today");
                  if (iso === sel) cl.push("sel");
                  if (past) cl.push("past");
                  if (over === iso) cl.push("drop");
                  const wd = WD_FULL[parseDay(iso).getUTCDay()];
                  const otherMonth = iso.slice(0, 7) !== sel.slice(0, 7);
                  return (
                    <div key={iso} className={cl.join(" ")} data-day={iso} {...dropOn(iso)}>
                      <div className="ddh">
                        <button className="dpick" onClick={() => pick(iso, iso.slice(0, 7) === view.slice(0, 7))} aria-label={longDay(iso)}>
                          <span className="n">{dayNum(iso)}</span>
                          <span className="wdn">{wd}{otherMonth ? ` · ${MONTHS_NOM[monIdx(iso)].toLowerCase()}` : ""}</span>
                        </button>
                        <span className="ct">· {ct}</span>
                        {!past && <button className="btn sm ghost add" onClick={() => setAdding(iso)}>+ на этот день</button>}
                      </div>
                      {pays.map((p) => <PayRow key={`${p.record_id}-${p.paid}`} p={p} today={today} />)}
                      {items.map((t) => <TaskRow key={t.id} t={t} past={past} onCheck={() => complete(t)} onOpen={() => nav(`/task/${t.id}`)} />)}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
        <div className="keys"><span>Перетащите задачу на другой день — в списке или в календаре</span><span><kbd>←</kbd> <kbd>→</kbd> неделя</span><span><kbd>T</kbd> сегодня</span><span><kbd>C</kbd> задача</span></div>
      </div>
      {adding && <NewTask today={today} day={adding} onClose={() => setAdding(null)} open={false} />}
    </Shell>
  );
}

function PayRow({ p, today }: { p: CalPay; today: string }) {
  const note = p.paid ? "оплачено" : p.late ? "просрочен" : p.task_set ? "«Оплатить» уже в плане"
    : p.task_day ? `«Оплатить» встанет ${p.task_day === today ? "сегодня" : shortDay(p.task_day)}` : "";
  return (
    <Link className={"payr" + (p.paid ? " paid" : p.late ? " late" : "")} to={`/r/${p.registry_id}?rec=${p.record_id}`} title="Открыть запись платежа">
      <span className="r">₽</span>
      <span className="pt">Платёж: {p.title}{p.amount ? <> — <b>{p.amount}</b></> : null}</span>
      {note && <small>{note}</small>}
    </Link>
  );
}

function TaskRow({ t, past, onCheck, onOpen }: { t: TaskBrief; past: boolean; onCheck: () => void; onOpen: () => void }) {
  const canMove = !past && t.state !== "done";
  const label = chainLabel(t);
  const right = t.time || (t.state === "done" && t.done_at ? hm(t.done_at) : "");
  return (
    <div role="link" tabIndex={0} className={"tr" + (t.state === "done" ? " x" : "") + (canMove ? " mv" : "")} data-task={t.id}
      draggable={canMove}
      onDragStart={(e) => { e.dataTransfer.setData("text/task-id", String(t.id)); e.dataTransfer.effectAllowed = "move"; }}
      onClick={(e) => !(e.target as HTMLElement).closest("button") && onOpen()}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}>
      <span className="tm">{right}</span>
      {past ? <i className={statusClass(t)} aria-hidden="true" />
        : <button className={statusClass(t)} onClick={onCheck} aria-label={t.state === "done" ? "Вернуть в работу" : "Отметить готовой"} title={t.state === "done" ? "Вернуть в работу" : "Готово"} />}
      <span className="t">{t.title}</span>
      {label ? <span className="chip">{label}</span> : <span />}
    </div>
  );
}
