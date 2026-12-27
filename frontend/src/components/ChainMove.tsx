// Цепочка целиком (1.9.11, макеты mockups/chain-move.html и mockups/phone/chain-move.html): сдвиг шагов, «Сдвинуть и остальные»
// после переноса одного, шаблон из цепочки. Считает служба (backend/taskhub/chains.py), здесь слова, поля и вид компьютера.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type ChainInfo, type ShiftPlan, type Step, type TaskFull } from "../api";
import { addDays, diffDays, plural, range, shortDay } from "../util";
import { DayInput, Dialog, useData, useUi } from "./ui";

const daysText = (n: number) => `${Math.abs(n)} ${plural(Math.abs(n), "день", "дня", "дней")}${n < 0 ? " раньше" : ""}`;
const stepsText = (n: number) => `${n} ${plural(n, "шаг", "шага", "шагов")}`;
/** «Веха «100 аккаунтов» — 05.01. Последний шаг окажется на день позже.» */
export const lateText = (m: { name: string; day: string; over: number }) => `Веха «${m.name}» — ${shortDay(m.day)}. Последний шаг окажется на ${m.over === 1 ? "день" : daysText(m.over)} позже.`;

/** Можно ли сдвинуть: есть незакрытые шаги с датой. */
export const canShift = (c: ChainInfo) => !c.archived && (c.steps || []).some((s) => s.state !== "done" && s.state !== "archived" && s.day);

/** Сообщение о переносе задачи. Она шаг цепочки — рядом «Сдвинуть и остальные 3»; решает пользователь, «Отменить» потом
 *  возвращает всё сразу. */
export function useMoved() {
  const ui = useUi();
  return (r: TaskFull, text: string) => {
    const x = r.rest;
    ui.toast(text, { undoLast: true, extra: x ? {
      label: x.count === 1 ? "Сдвинуть и следующий шаг" : `Сдвинуть и остальные ${x.count}`,
      run: async (group) => {
        try {
          const p = await api.shiftChain(x.chain_id, { after: r.id, days: x.days, join: group });
          ui.toast(`Цепочка «${x.chain}» сдвинута на ${daysText(x.days)}.${p.late.length ? " " + lateText(p.late[0]) : ""}`, { undoLast: true });
        } catch (e) { ui.fail(e); }
      },
    } : undefined });
  };
}

/** Сдвиг без вида: с какого шага, на сколько, что получится. */
export function useShift(c: ChainInfo, today: string, onClose: () => void) {
  const ui = useUi();
  const open = (c.steps || []).filter((s) => s.state !== "done" && s.state !== "archived" && s.day);
  const [from, setFrom] = useState(open[0]?.id);
  const [picked, setDays] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const first = open.find((s) => s.id === from) || open[0];
  // просроченную цепочку на день не сдвинуть: начинаем с того, что поставит её на сегодня
  const cur = c.steps?.find((s) => s.state !== "done" && s.state !== "archived");
  const going = (s?: Step) => !!s && s === cur && !!s.until_day && s.day! < today && s.until_day >= today; // уже идёт: дата начала не меняется
  const least = (s: Step) => diffDays(today, going(s) ? s.until_day! : s.day!);
  const days = picked ?? Math.max(1, ...open.slice(open.indexOf(first)).map(least));
  const [p] = useData(() => (first ? api.shiftPlan(c.id, first.id, days) : Promise.resolve(undefined)), [c.id, first?.id, days]);
  const plan: ShiftPlan | undefined = p && p.days === days && p.from === first?.id ? p : undefined;
  const running = going(first);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.shiftChain(c.id, { from: first.id, days });
      ui.toast(`Сдвинул ${stepsText(r.count)} на ${daysText(days)}`, { undoLast: true });
      onClose();
    } catch (e) { ui.fail(e); setBusy(false); }
  };
  return {
    open, first, setFrom, days, setDays, plan: plan || p, running, date: first ? addDays(first.day!, days) : "",
    setDate: (d: string) => setDays(diffDays(d, first.day!)),
    ready: !!plan && !plan.error && days !== 0 && !busy, save, button: plan ? `Сдвинуть ${stepsText(plan.count)}` : "Сдвинуть",
  };
}
export const PRESETS: [number, string][] = [[1, "+1 день"], [2, "+2 дня"], [7, "+неделя"]];

/** Что стоит на месте и что куда переедет. all — и сделанные шаги, и те, что раньше выбранного. */
export function ShiftPreview({ plan, all }: { plan: ShiftPlan; all?: boolean }) {
  return (
    <ol className="shp mv" aria-label="Что получится">
      {plan.steps.filter((s) => all || s.moves).map((s) => (
        <li key={s.id} className={s.moves ? "" : "q"} data-step={s.id}>
          <em className="num">{s.pos}</em><span className="t">{s.title}</span>
          <span className="d num"><span>{s.day ? range(s.day, s.until_day) : "без даты"}</span>{" "}
            {s.moves ? <><i>→</i> <b>{range(s.new_day!, s.new_until)}</b></> : s.state === "done" && <em>готово</em>}</span>
        </li>
      ))}
    </ol>
  );
}
export const ShiftNotes = ({ plan }: { plan: ShiftPlan }) => (plan.error ? <div className="shw red" role="alert">{plan.error}.</div>
  : <>{plan.late.map((m) => <div key={m.id} className="shw" role="status">{lateText(m)}</div>)}</>);

export function ShiftDialog({ c, today, onClose }: { c: ChainInfo; today: string; onClose: () => void }) {
  const s = useShift(c, today, onClose);
  return (
    <Dialog title={`Сдвинуть цепочку «${c.name}»`} width={580} onClose={onClose}
      foot={<><button className="btn" onClick={onClose}>Отмена</button><button className="btn pri" disabled={!s.ready} onClick={() => void s.save()}>{s.button}</button></>}>
      <div className="shr"><label htmlFor="sh-from">Начиная с</label>
        <select id="sh-from" className="inp" value={s.first?.id} onChange={(e) => { s.setFrom(Number(e.target.value)); s.setDays(null); }}>
          {s.open.map((x) => <option key={x.id} value={x.id}>шаг {x.pos}. {x.title}</option>)}</select></div>
      <div className="shr"><span>На сколько</span>
        <div className="seg" role="group" aria-label="На сколько">{PRESETS.map(([n, l]) => <button key={n} className={s.days === n ? "on" : ""} aria-pressed={s.days === n} onClick={() => s.setDays(n)}>{l}</button>)}</div>
        {!s.running && <><span className="muted">или на дату</span><span className="shd"><DayInput today={today} value={s.date} label="На дату" onPick={s.setDate} /></span></>}</div>
      {s.plan && <><ShiftPreview plan={s.plan} all /><ShiftNotes plan={s.plan} /></>}
    </Dialog>
  );
}

// ---------- шаблон из цепочки ----------

/** Шаблон из цепочки без вида: название, дни, названия шагов, число {N}. */
export function useTplFrom(c: ChainInfo, onClose: () => void) {
  const ui = useUi();
  const nav = useNavigate();
  const [d] = useData(() => api.chainDraft(c.id), [c.id], { fresh: true });
  const [name, setName] = useState(c.template ? `${c.template.name}, как ${c.name}` : c.name);
  const [days, setDays] = useState<"fact" | "plan" | null>(null);
  const [own, setOwn] = useState<Record<number, string>>({});
  const [n, setN] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const useN = n ?? !!d?.n?.sure, kind = days ?? d?.prefer ?? "plan";
  const steps = (d?.steps || []).map((s, i) => ({
    ...s, name: own[i] ?? (useN ? s.title_n : s.title), when: ordinals(s[kind]),
    brings: [s.items ? `${s.items} ${plural(s.items, "пункт", "пункта", "пунктов")}` : "", s.hint ? "подсказка" : "", s.article ? "статья" : ""].filter(Boolean).join(", ") || "только название",
  }));
  const fresh = steps.filter((s) => s.new_type && s.type).map((s) => s.pos), subs = steps.some((s) => s.subitems);
  const notes = [
    fresh.length ? `${fresh.length === 1 ? `У шага ${fresh[0]}` : `У шагов ${fresh.join(", ")}`} чек-лист или подсказка не такие, как у типа задачи: заведётся отдельный тип, прежний не изменится.` : "",
    subs ? "Подпункты в шаблон не идут, только сами пункты." : "",
  ].filter(Boolean);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const t = await api.chainTemplate(c.id, { name: name.trim(), days: kind, titles: steps.map((s) => s.name.trim() || s.title), n: useN });
      onClose();
      ui.toast(`Шаблон «${t.name}» создан`, { undoLast: true });
      nav(`/templates/${t.id}`);
    } catch (e) { ui.fail(e); setBusy(false); }
  };
  return { d, name, setName, kind, setDays, steps, rename: (i: number, v: string) => setOwn((x) => ({ ...x, [i]: v })), useN, setN, notes, ready: !!d && !!name.trim() && !busy, save };
}
const ordinals = (x: { day_offset: number; duration_days: number }) => (x.duration_days > 1 ? `${x.day_offset + 1}–${x.day_offset + x.duration_days}-й` : `${x.day_offset + 1}-й`);
export const total = (n: number) => `${n} ${plural(n, "день", "дня", "дней")}`;

export function TplDialog({ c, onClose }: { c: ChainInfo; onClose: () => void }) {
  const f = useTplFrom(c, onClose);
  return (
    <Dialog title={`Шаблон из цепочки «${c.name}»`} width={700} onClose={onClose}
      foot={<><button className="btn" onClick={onClose}>Отмена</button><button className="btn pri" disabled={!f.ready} onClick={() => void f.save()}>Создать шаблон</button></>}>
      <div className="shr"><label htmlFor="tf-name">Название</label><input id="tf-name" className="inp" autoFocus value={f.name} onChange={(e) => f.setName(e.target.value)} /></div>
      {f.d && <>
        <div className="shr"><span>Дни шагов</span>
          <div className="seg" role="group" aria-label="Дни шагов">
            <button className={f.kind === "fact" ? "on" : ""} aria-pressed={f.kind === "fact"} onClick={() => f.setDays("fact")}>Как вышло</button>
            <button className={f.kind === "plan" ? "on" : ""} aria-pressed={f.kind === "plan"} onClick={() => f.setDays("plan")}>Как планировали</button></div>
          <span className="muted">{f.d.done ? "вышло" : "выходит"} {total(f.d.fact_days)}, планировали {total(f.d.plan_days)}</span></div>
        <div className="tfs" role="table" aria-label="Шаги шаблона">
          <div className="hd" role="row"><span role="columnheader" aria-label="Номер" /><span role="columnheader">Шаг</span><span role="columnheader">День</span><span role="columnheader">Возьмём с собой</span></div>
          {f.steps.map((s, i) => (
            <div key={s.pos} role="row"><em role="cell" className="num">{s.pos}</em><span role="cell"><input className="inp" value={s.name} aria-label={`Шаг ${s.pos}`} onChange={(e) => f.rename(i, e.target.value)} /></span>
              <span role="cell" className="num">{s.when}</span><em role="cell">{s.brings}</em></div>
          ))}
        </div>
        {f.d.n && <label className="shk"><input type="checkbox" checked={f.useN} onChange={(e) => f.setN(e.target.checked)} />Число {f.d.n.value} спрашивать при запуске (в названиях {f.useN ? "стоит" : "встанет"} {"{N}"})</label>}
        {f.notes.map((x) => <p key={x} className="shn">{x}</p>)}
      </>}
    </Dialog>
  );
}
