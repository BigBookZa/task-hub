// Повтор и «Жду ответа» (1.9.8, макет mockups/repeat.html): окошко на компьютере и шторка на телефоне — одна и та же
// форма, вид под палец — в phone.css. Здесь же отметки у строки задачи.
import { useState } from "react";
import { api, type TaskBrief } from "../api";
import { after, each, EVERY, firstDay, missedText, text, unit, WD_RU, type Every, type Rule } from "../repeat";
import { addDays, longDay, parseDay, plural, diffDays } from "../util";
import { Icon } from "./Icon";
import { DayInput, useUi } from "./ui";

const EVERY_RU: Record<Every, string> = { day: "День", week: "Неделя", month: "Месяц", year: "Год" };
const wd = (iso: string) => parseDay(iso).getUTCDay() || 7;

/** «ждали ответа: Иван», «пропущено 2 раза» — у строки задачи. */
export const noteOf = (t: TaskBrief, today: string) => (t.state === "done" ? "" : [
  t.wait ? `${t.day && t.day <= today ? "ждали" : "жду"} ответа${t.wait.who ? `: ${t.wait.who}` : ""}` : "", t.missed ? missedText(t.missed) : "",
].filter(Boolean).join(" · "));
export const RepeatMark = ({ t }: { t: TaskBrief }) => (t.repeat
  ? <span className="rpm" title={`Повторяется: ${t.repeat.text}`} aria-label={`Повторяется: ${t.repeat.text}`}><Icon n="repeat" size={13} /></span> : null);
/** «ждём 3 дня» */
export const waitedText = (since: string, today: string) => { const n = diffDays(today, since); return n > 0 ? `ждём ${n} ${plural(n, "день", "дня", "дней")}` : "ждём с сегодня"; };

/** Действие с сообщением и «Отменить». true — получилось. */
function useAct() {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<string>) => {
    if (busy) return false;
    setBusy(true);
    try { ui.toast(await f(), { undoLast: true }); return true; } catch (e) { ui.fail(e); return false; } finally { setBusy(false); }
  };
  return { busy, run };
}

export function RepeatForm({ t, today, phone, onClose }: { t: TaskBrief; today: string; phone?: boolean; onClose: () => void }) {
  const was = t.repeat;
  const { busy, run } = useAct();
  const [every, setEvery] = useState<Every | null>(was?.every ?? null);
  const [num, setNum] = useState(String(was?.n ?? 1));
  const [days, setDays] = useState<number[]>(was?.days ?? [wd(t.day || today)]);
  const [base, setBase] = useState<"plan" | "done">(was?.base ?? "plan");
  const n = /^\d{1,2}$/.test(num.trim()) && Number(num) > 0 ? Number(num) : 0;
  const rule: Rule | null = every && { every, n: n || 1, base, ...(every === "week" && base === "plan" ? { days } : {}), ...(was?.dom && every === was.every ? { dom: was.dom } : {}) };
  const start = t.day || (rule ? firstDay(rule, today) : today);
  const same = rule ? !!was && text(rule, start) === was.text : !was;
  const flip = (d: number) => setDays((x) => (x.includes(d) ? (x.length > 1 ? x.filter((y) => y !== d) : x) : [...x, d]));
  const save = async () => {
    if (await run(async () => { const r = await api.repeat(t.id, rule); return r.repeat ? `Повтор: ${r.repeat.text}` : "Больше не повторяется"; })) onClose();
  };
  const skip = async () => { if (await run(async () => `Пропущено. Следующий раз — ${longDay((await api.skip(t.id)).day!)}`)) onClose(); };
  const seg = (on: boolean, label: string, f: () => void) => <button key={label} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={f}>{label}</button>;
  const btn = phone ? "btn wide" : "btn sm";
  return (
    <div className="rep" data-testid="repeat-form">
      <div className="seg" role="group" aria-label="Повторять">
        {seg(!every, phone ? "Нет" : "Не повторять", () => setEvery(null))}
        {EVERY.map((x) => seg(every === x, EVERY_RU[x], () => setEvery(x)))}
      </div>
      {every && (
        <>
          <label className="every"><span>{each(every, n || 1).replace(/^к/, "К")}</span>
            <input className={"inp num" + (n ? "" : " bad")} inputMode="numeric" value={num} aria-label="Раз в сколько" aria-invalid={!n || undefined} onChange={(e) => setNum(e.target.value)} onFocus={(e) => e.target.select()} />
            <span>{unit(every, n || 1)}</span></label>
          {every === "week" && base === "plan" && (
            <div className="wds" role="group" aria-label="Дни недели">{WD_RU.map((x, i) => <button key={x} type="button" className={days.includes(i + 1) ? "on" : ""} aria-pressed={days.includes(i + 1)} onClick={() => flip(i + 1)}>{x}</button>)}</div>
          )}
          <div className="field"><span>Следующий раз считать</span>
            <div className="seg" role="group" aria-label="Следующий раз считать">
              {seg(base === "plan", "по календарю", () => setBase("plan"))}{seg(base === "done", phone ? "когда сделали" : "от дня, когда сделали", () => setBase("done"))}
            </div></div>
          <p className="nx" aria-live="polite">{!n ? "Раз в сколько — число от 1 до 99." : base === "done" ? <>Сделаете сегодня — следующий раз <b>{longDay(after(rule!, start, today))}</b></>
            : <>{t.day ? "" : <>Первый раз — <b>{longDay(start)}</b>. </>}После этого раза — <b>{longDay(after(rule!, start, today))}</b></>}</p>
        </>
      )}
      <div className={phone ? "fo p-go" : "fo"}>
        <button type="button" className={btn + " pri"} disabled={busy || same || (!!every && !n)} onClick={save}>Сохранить</button>
        {was && <button type="button" className={btn} disabled={busy} onClick={skip}>Пропустить этот раз</button>}
      </div>
    </div>
  );
}

export function WaitForm({ t, today, phone, onDate, date, onPicked, onClose }: {
  t: TaskBrief; today: string; phone?: boolean; /** телефон: дату выбирают в своей шторке */ onDate?: () => void; date?: string | null; onPicked?: () => void; onClose: () => void;
}) {
  const { busy, run } = useAct();
  const [who, setWho] = useState(t.wait?.who || "");
  const [d, setD] = useState(addDays(today, 3));
  const [own, setOwn] = useState(false);
  const day = date || d;
  const opts: [number, string][] = [[1, "Завтра"], [3, phone ? "3 дня" : "Через 3 дня"], [7, phone ? "Неделя" : "Через неделю"]];
  const other = !opts.some(([k]) => addDays(today, k) === day);
  const save = async () => {
    if (await run(async () => { const r = await api.wait(t.id, day, who); return `Жду ответа, вернётся ${longDay(r.day!)}`; })) onClose();
  };
  return (
    <div className="rep" data-testid="wait-form">
      <label className="field"><span>От кого ждёте</span>
        <input className="inp" value={who} maxLength={120} placeholder="Например: Иван, поддержка kie" autoFocus={!phone} autoComplete="off" enterKeyHint="done"
          onChange={(e) => setWho(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} /></label>
      <div className="field"><span>Если не ответят, вернуть в план</span>
        <div className="seg" role="group" aria-label="Вернуть в план">
          {opts.map(([k, l]) => { const x = addDays(today, k); return <button key={k} type="button" className={day === x && !own ? "on" : ""} aria-pressed={day === x && !own} onClick={() => { setOwn(false); setD(x); onPicked?.(); }}>{l}</button>; })}
          {own && !phone ? <DayInput today={today} autoFocus label="Дата" onPick={(x) => { setD(x); setOwn(false); }} onCancel={() => setOwn(false)} />
            : <button type="button" className={other ? "on" : ""} aria-pressed={other} onClick={() => (onDate ? onDate() : setOwn(true))}>{other ? longDay(day).replace(/ (\p{L}{3})\p{L}+$/u, " $1") : phone ? "Дата" : "Дата…"}</button>}
        </div></div>
      <p className="nx" aria-live="polite">До <b>{longDay(day)}</b> задачи не будет ни в плане, ни в «Переносах».</p>
      <div className={phone ? "fo p-go" : "fo"}><button type="button" className={(phone ? "btn wide" : "btn sm") + " pri"} disabled={busy} onClick={save}>{t.wait ? "Ждать ещё" : "Жду ответа"}</button></div>
    </div>
  );
}

/** «Ответ получен» — задача в плане на сегодня. */
export function useAnswered() {
  const ui = useUi();
  return async (t: TaskBrief) => {
    try { await api.answered(t.id); ui.toast(`Ответ получен: «${t.title}» — в плане на сегодня`, { undoLast: true }); return true; } catch (e) { ui.fail(e); return false; }
  };
}
