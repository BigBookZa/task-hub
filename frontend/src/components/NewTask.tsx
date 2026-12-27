// Окно «Новая задача»: название, когда, часть дня, тип. Тип подставляет подсказку, чек-лист и оценку.
// 1.8.4: дата, время, часть дня и оценка понимаются прямо из названия и показываются метками; вставленный список
// становится строками — по задаче на строку, все создаются одним действием.
import { useRef, useState, type ClipboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, type Part } from "../api";
import { firstDay, text as repeatText, type Rule } from "../repeat";
import { parseDay, PART_RU, plural, relDay } from "../util";
import { cut, MAX_LIST, offKeys, partOf, readTitle, splitLines, type MarkKind, type Parsed, type Parts } from "../when";
import { Icon } from "./Icon";
import { DateSeg, Dialog, useData, useUi } from "./ui";

type Field = HTMLInputElement | HTMLTextAreaElement;
export interface Line { id: number; text: string; off: string[]; on: boolean }
const KINDS: MarkKind[] = ["rep", "day", "time", "part", "est"];

/** Метки понятого из названия. Крестик возвращает слова в название. */
export function Marks({ p, onDrop }: { p: Parsed; onDrop: (k: MarkKind) => void }) {
  return (
    <>
      {KINDS.map((k) => p.marks.find((m) => m.kind === k)).map((m) => m && (
        <span key={m.kind} className="chip" data-mark={m.kind}>{m.label}
          <button type="button" onClick={() => onDrop(m.kind)} aria-label={`Оставить «${m.words}» в названии`} title={`Оставить «${m.words}» в названии`}><Icon n="x" size={11} /></button>
        </span>
      ))}
    </>
  );
}

/** Готовые повторы для дня d; остальное («раз в 3 недели», «от дня, когда сделали») — в карточке задачи. */
export const repeatPicks = (d: string): Rule[] => [
  { every: "day" }, { every: "week", days: [1, 2, 3, 4, 5] }, { every: "week", days: [parseDay(d).getUTCDay() || 7] },
  { every: "month", dom: Number(d.slice(8)) }, { every: "year" },
];

/** Новая задача без вида: что понято из названия, когда, часть дня, тип, список строк, сохранение. Вид — у окна на
 * компьютере и у шторки на телефоне свой. */
export function useNewTask(today: string, day: string | null | undefined, onClose: () => void, type?: number) {
  const ui = useUi();
  const nav = useNavigate();
  const [types] = useData(api.types);
  const [settings] = useData(api.settings);
  const parts = settings?.parts as Parts | undefined;
  const [line, setLine] = useState<Line>({ id: 0, text: "", off: [], on: true });
  const [lines, setLines] = useState<Line[] | null>(null);
  const [d, setD] = useState<string | null>(day === undefined ? today : day);
  const [part, setPart] = useState<Part | null>(null);
  const [typeId, setTypeId] = useState<number | "">(type ?? "");
  const [rep, setRep] = useState<number>(-1); // номер в repeatPicks; -1 — не повторять
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const read = (l: Line) => readTitle(l.text, today, l.off);
  const p = read(line);
  const drop = (l: Line, k: MarkKind): Line => ({ ...l, off: [...l.off, ...offKeys(read(l), k)] });
  const edit = (id: number, f: (l: Line) => Line) => setLines((xs) => xs && xs.map((x) => (x.id === id ? f(x) : x)));

  // выбор кнопкой — последнее слово: сказанное в названии про то же самое убирается
  const strip = (k: MarkKind) => {
    const ms = p.marks.filter((m) => m.kind === k);
    if (ms.length) setLine((l) => ({ ...l, text: cut(l.text, ms) }));
  };
  const pickDay = (x: string | null) => { if (!lines) strip("day"); setD(x); };
  const pickPart = (x: Part | null) => { if (!lines) strip("part"); setPart(x); };
  const pickRep = (k: number) => { if (!lines) strip("rep"); setRep(k); };
  /** Понятый из названия повтор сам выбирает первый день: «каждый понедельник» — ближайший понедельник. */
  const dayOf = (x: Parsed) => x.day ?? (x.rep ? firstDay(x.rep, d ?? today) : d);
  const shownDay = lines ? d : dayOf(p);
  const picks = repeatPicks(shownDay ?? today);
  const shownRep: Rule | null = (!lines && p.rep) || picks[rep] || null;
  const repText = (r: Rule) => repeatText(r, shownDay ?? today);
  const shownPart = lines ? part : p.part ?? part ?? (p.time ? partOf(p.time, parts) : null);

  const body = (x: Parsed, common: { day: string | null; part: Part | null }) => ({
    title: x.title, day: dayOf(x) ?? common.day, repeat: x.rep ?? picks[rep] ?? null, time: x.time ?? null, estimate_min: x.est ?? null,
    part: common.part, type_id: typeId || null,
  });
  const save = async (go: boolean) => {
    if ((!p.title && !typeId) || busy) return;
    setBusy(true);
    try {
      const t = await api.createTask(body(p, { day: d, part: shownPart }));
      ui.toast(t.day ? `Задача на ${relDay(t.day, today)}${t.time ? `, ${t.time}` : ""}${t.repeat ? ` · ${t.repeat.text}` : ""}` : "Задача в беклоге", { undoLast: true });
      onClose();
      if (go) nav(`/task/${t.id}`);
    } catch (e) {
      ui.fail(e);
      setBusy(false);
    }
  };
  const ready = (lines || []).filter((l) => l.on).map(read).filter((x) => x.title);
  const saveAll = async () => {
    if (!ready.length || busy) return;
    setBusy(true);
    try {
      await api.createTasks(ready.map((x) => body(x, { day: d, part: x.part ?? (x.time ? partOf(x.time, parts) : part) })));
      ui.toast(`Добавлено: ${ready.length} ${plural(ready.length, "задача", "задачи", "задач")}`, { undoLast: true });
      onClose();
    } catch (e) {
      ui.fail(e);
      setBusy(false);
    }
  };

  /** Вставка нескольких строк: каждая — своей задачей. Вставка одной строки идёт как обычно. */
  const paste = (e: ClipboardEvent<Field>, at?: number) => {
    const text = e.clipboardData.getData("text/plain");
    if (splitLines(text).length < 2) return;
    e.preventDefault();
    const el = e.currentTarget;
    const all = splitLines(el.value.slice(0, el.selectionStart ?? 0) + text + el.value.slice(el.selectionEnd ?? 0));
    const made = all.map((t): Line => ({ id: ++seq.current, text: t, off: [], on: true }));
    const next = lines ? lines.flatMap((l) => (l.id === at ? made : [l])) : made;
    if (next.length > MAX_LIST) ui.toast(`За раз — не больше ${MAX_LIST} задач: взяты первые ${MAX_LIST} строк из ${next.length}`, { err: true });
    setLines(next.slice(0, MAX_LIST));
  };
  const single = () => {
    setLine({ id: 0, text: (lines || []).filter((l) => l.on).map((l) => l.text).join(" "), off: [], on: true });
    setLines(null);
  };
  return { types, parts, line, setLine, lines, d, typeId, setTypeId, busy, read, p, drop, edit, pickDay, pickPart, shownDay, shownPart, save, ready, saveAll, paste, single, picks, rep, shownRep, pickRep, repText, dayOf };
}

export function NewTask({ today, day, onClose, open = true }: { today: string; day?: string | null; onClose: () => void; open?: boolean }) {
  const { types, line, setLine, lines, typeId, setTypeId, busy, read, p, drop, edit, pickDay, pickPart, shownDay, shownPart, save, ready, saveAll, paste, single, picks, rep, pickRep, repText } =
    useNewTask(today, day, onClose);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Dialog title={lines ? "Новые задачи" : "Новая задача"} onClose={onClose} width={lines ? 760 : undefined}
      foot={lines ? <>
        <button key="one" className="btn ghost sp" onClick={single} title="Склеить отмеченные строки в одно название">Одной задачей</button>
        <button key="all" className="btn pri" autoFocus disabled={busy || !ready.length} onClick={saveAll}>Добавить {ready.length} {plural(ready.length, "задачу", "задачи", "задач")}</button>
      </> : <>
        <button className="btn" disabled={busy} onClick={() => save(open)}>{open ? "Создать и открыть" : "Создать"}</button>
        <button className="btn pri" disabled={busy || (!p.title && !typeId)} onClick={() => save(false)}>Добавить</button>
      </>}>
      {lines ? (
        <div className="field">
          <span>Каждая строка — задача. Лишние снимите</span>
          <ul className="ntl" aria-label="Список задач">
            {lines.map((l, i) => (
              <li key={l.id} className={l.on ? "" : "off"}>
                <button className={"cb" + (l.on ? " on" : "")} role="checkbox" aria-checked={l.on} aria-label={`Добавить: ${l.text}`} onClick={() => edit(l.id, (x) => ({ ...x, on: !x.on }))} />
                <input className="inp" value={l.text} aria-label={`Задача ${i + 1}`} disabled={!l.on}
                  onChange={(e) => edit(l.id, (x) => ({ ...x, text: e.target.value }))} onPaste={(e) => paste(e, l.id)} />
                <div className="marks">{l.on && <Marks p={read(l)} onDrop={(k) => edit(l.id, (x) => drop(x, k))} />}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="nt-title">Название</label>
          <input id="nt-title" ref={input} className="inp" autoFocus value={line.text} placeholder={typeId ? "по умолчанию — из типа" : "Что сделать"} autoComplete="off"
            onChange={(e) => setLine((l) => ({ ...l, text: e.target.value }))} onPaste={paste} onKeyDown={(e) => e.key === "Enter" && save(false)} />
          <div className="marks" aria-live="polite">
            {p.marks.length ? <Marks p={p} onDrop={(k) => { setLine((l) => drop(l, k)); input.current?.focus(); }} />
              : <small>Можно сразу «завтра в 15:30, 20 мин» или вставить список строк</small>}
          </div>
        </div>
      )}
      <div className="field">
        <span>{lines ? "Когда — для строк без своей даты" : "Когда"}</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <DateSeg today={today} value={shownDay} onPick={pickDay} />
          <button className={"btn sm" + (shownDay === null ? " pri" : "")} onClick={() => pickDay(null)}>Без даты</button>
        </div>
      </div>
      <div className="field">
        <span>{lines ? "Часть дня — для строк без своего времени" : "Часть дня"}</span>
        <div className="seg" style={{ alignSelf: "flex-start" }}>
          {(["morning", "day", "evening"] as Part[]).map((x) => (
            <button key={x} className={shownPart === x ? "on" : ""} aria-pressed={shownPart === x} onClick={() => pickPart(shownPart === x ? null : x)}>{PART_RU[x]}</button>
          ))}
        </div>
      </div>
      <div className="nt2">
        <div className="field">
          <label htmlFor="nt-type">Тип задачи</label>
          <select id="nt-type" className="inp" value={typeId} onChange={(e) => setTypeId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">без типа</option>
            {(types || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div className="field" data-new="repeat">
          <label htmlFor="nt-rep">{lines ? "Повтор — для строк без своего" : "Повтор"}</label>
          <select id="nt-rep" className="inp" value={!lines && p.rep ? "own" : rep} onChange={(e) => pickRep(Number(e.target.value))}>
            <option value={-1}>не повторять</option>
            {!lines && p.rep && <option value="own">{repText(p.rep)}</option>}
            {picks.map((r, k) => <option key={k} value={k}>{repText(r)}</option>)}
          </select>
        </div>
      </div>
    </Dialog>
  );
}
