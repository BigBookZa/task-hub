// «Часы в дне» (1.9.10, макеты mockups/hours.html и mockups/phone/hours.html): сколько дел в части дня и сколько на них
// времени, что не помещается, «Сколько займёт?». Считает служба (backend/taskhub/hours.py), здесь только слова и вид.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type DayPlan, type Part, type TaskBrief, type TaskFull } from "../api";
import { dur, plural, relDay } from "../util";
import { readEst } from "../when";
import { useMoved } from "./ChainMove";
import { useUi } from "./ui";

/** «0 ч» вместо пустоты, когда оценок ещё нет. */
const time = (n: number) => dur(n) || "0 ч";
/** Время сложилось из пунктов чек-листа: его правят в карточке, у самих пунктов. */
export const byItems = (t: TaskBrief) => !!t.checklist?.est_min;
/** Дней у многодневной задачи. */
const days = (t: TaskBrief) => (t.day && t.until_day ? Math.round((Date.parse(t.until_day) - Date.parse(t.day)) / 864e5) + 1 : 1);

/** «8 ч из 7 ч · 1 без оценки» в заголовке части дня. */
export function PartHours({ plan, part, short }: { plan: DayPlan; part: Part | null; /** телефон: «без оценки» видно у самих задач */ short?: boolean }) {
  const h = part ? plan.hours.parts[part] : { ...plan.hours.none, avail: 0 };
  if (!h.planned && !(h.unrated && part)) return null;
  const over = !!part && h.planned > h.avail;
  return (
    <span className={"hrs" + (over ? " over" : "")} data-new="hours" data-testid={`hours-${part || "none"}`}>
      <b>{time(h.planned)}</b>{part && ` из ${time(h.avail)}`}{!short && h.unrated > 0 && <span> · {h.unrated} без оценки</span>}
    </span>
  );
}

const AT: Record<Part, string> = { morning: "Утром", day: "Днём", evening: "Вечером" };

/** Что не помещается и куда можно сдвинуть одну задачу. Само ничего не переносится. */
export function useFit(plan: DayPlan) {
  const ui = useUi();
  const moved = useMoved();
  const [busy, setBusy] = useState(false);
  const h = plan.hours.hint;
  if (!h) return null;
  const t = h.task, to = h.to, isToday = plan.day === plan.today;
  const move = async (f: () => Promise<TaskFull>, where: string) => {
    if (busy) return;
    setBusy(true);
    try { moved(await f(), `«${t!.title}» — ${where}`); } catch (e) { ui.fail(e); } finally { setBusy(false); }
  };
  const next = relDay(h.next_day, plan.today);
  const acts: { label: string; go: () => void }[] = [];
  if (t && to) {
    const label = to === "evening" ? "На вечер" : `На день с ${plan.parts[to][0]}`;
    acts.push({ label, go: () => void move(() => api.patchTask(t.id, { part: to }), label.replace(/^На/, "на")) });
  }
  if (t) acts.push({ label: isToday ? "На завтра" : "На день позже", go: () => void move(() => api.plan(t.id, h.next_day), `на ${next}`) });
  const left = !h.cut ? null : h.left_avail ? `: до ${h.until} осталось ${dur(h.left_avail)}` : ": время на сегодня вышло";
  return {
    busy, acts, task: t,
    text: <>{h.part ? AT[h.part] : isToday ? "Сегодня" : "В этот день"} не поместится <b>{dur(h.over)}</b>{left}.{t && <> Можно сдвинуть: <b>{t.title}</b></>}</>,
  };
}

const PRESETS = [15, 30, 60, 120, 180, 240];

/** «Сколько займёт?»: готовые варианты и своё время. Одна форма для окошка и шторки. */
export function EstForm({ t, phone, onClose }: { t: TaskBrief; phone?: boolean; onClose: () => void }) {
  const ui = useUi();
  const [own, setOwn] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = days(t);
  const save = async (v: number | null) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.patchTask(t.id, { estimate_min: v });
      ui.toast(v ? `«${t.title}» — ${dur(v)}` : `«${t.title}» — без оценки`, { undoLast: true });
      onClose();
    } catch (e) { ui.fail(e); setBusy(false); }
  };
  const enter = () => { const v = readEst(own); if (v) void save(v); else setBad(true); };
  const btn = phone ? "btn" : "btn sm";
  return (
    <div className="estf" data-testid="est-form">
      {n > 1 && <p className="nx">Всего на {n} {plural(n, "день", "дня", "дней")}{t.estimate_min ? `, сейчас ${dur(t.estimate_min)}` : ""}: время разделится поровну.</p>}
      <div className="g3" role="group" aria-label="Готовые варианты">
        {PRESETS.map((m) => <button key={m} type="button" className={btn + (t.estimate_min === m ? " on" : "")} aria-pressed={t.estimate_min === m} disabled={busy} onClick={() => void save(m)}>{dur(m)}</button>)}
      </div>
      <label className="field"><span>Своё время</span>
        <input className={"inp" + (bad ? " bad" : "")} value={own} placeholder="1 ч 20 мин" autoComplete="off" enterKeyHint="done" autoFocus={!phone} aria-invalid={bad || undefined}
          onChange={(e) => { setOwn(e.target.value); setBad(false); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enter(); } }} /></label>
      {bad && <p className="nx red" role="alert">Напишите «40 мин», «1,5 ч» или «1 ч 20 мин».</p>}
      {(own.trim() || t.estimate_min) && (
        <div className={phone ? "fo p-go" : "fo"}>
          {own.trim() && <button type="button" className={(phone ? "btn wide" : btn) + " pri"} disabled={busy} onClick={enter}>Сохранить</button>}
          {!!t.estimate_min && !own.trim() && <button type="button" className={phone ? "btn wide" : btn} disabled={busy} onClick={() => void save(null)}>Убрать оценку</button>}
        </div>
      )}
    </div>
  );
}

/** Окошко у строки на компьютере: под кнопкой, а внизу экрана — над ней. */
export function EstPop({ t, at, onClose }: { t: TaskBrief; at: HTMLElement; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = box.current!;
    const put = () => {
      const r = at.getBoundingClientRect(), h = el.offsetHeight;
      setPos({ left: Math.max(8, r.right - el.offsetWidth), top: r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - 6 - h) : r.bottom + 6 });
    };
    put();
    const size = new ResizeObserver(put);
    size.observe(el);
    return () => size.disconnect();
  }, [at]);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !at.contains(e.target as Node)) close.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close.current(); at.focus(); } };
    const gone = (e: Event) => { if (!box.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", gone, true);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", out); document.removeEventListener("keydown", key, true);
      document.removeEventListener("scroll", gone, true); window.removeEventListener("resize", gone);
    };
  }, [at]);
  return (
    <div className="epop" role="dialog" aria-label={`Сколько займёт: ${t.title}`} ref={box} style={pos || { top: 0, left: 0, visibility: "hidden" }}>
      <b>Сколько займёт?</b>
      <EstForm t={t} onClose={onClose} />
    </div>
  );
}
