// Записи реестров на телефоне: строка списка, значение поля, поле ввода, шторка «Новая запись» и «Изменить», связи.
// Значения разбирает сервер — так же, как на компьютере (components/reg/FieldInput).
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, type RecordCard, type RecordRow, type RegField, type Registry, type Value } from "../api";
import { Icon } from "../components/Icon";
import { draftOf, options, valueOf, type Draft } from "../components/reg/FieldInput";
import { useData, useUi } from "../components/ui";
import { CHIP, colorOf, dayRu, isRem, show } from "../reg";
import { diffDays, hm, localDay, shortDay } from "../util";
import { Choice, DateField, Grow, Sheet, Toggle } from "./ui";

/** Главный список-статус реестра: значок в строке, кнопка «Сменить статус». */
export const statusOf = (reg: Registry) => reg.fields.find((f) => f.kind === "status" && f.in_table && !f.opts.sys);

/** «10:12», «вчера», «19.12» */
export const seen = (ts: string, today: string) => {
  const d = localDay(ts), n = diffDays(d, today);
  return n === 0 ? hm(ts) : n === -1 ? "вчера" : shortDay(d);
};

/** Чем запись отличается от соседних: связи (партия, прокси), за ними остальное — до двух значений. hide — поля, которые и так видны рядом. */
export function recVals(reg: Registry, r: RecordRow, titles: Record<string, string>, today: string, hide: (number | undefined)[]) {
  const linked = (f: RegField) => f.kind === "tasklink" || f.kind === "ref";
  const fs = reg.fields.filter((f, i) => i > 0 && f.in_table && !hide.includes(f.id) && !f.opts.auto && !f.opts.sys && f.kind !== "flag");
  return [...fs.filter(linked), ...fs.filter((f) => !linked(f))].map((f) => show(f, r.data[String(f.id)], titles, today)).filter(Boolean).slice(0, 2);
}

/** Вторая строка записи: до двух значений и когда её меняли. */
export const recNote = (reg: Registry, r: RecordRow, titles: Record<string, string>, today: string, skip?: number) =>
  [...recVals(reg, r, titles, today, [statusOf(reg)?.id, skip]), seen(r.updated_at, today)].join(" · ");

/** Что внутри строки записи: название, вторая строка и статус цветом. */
export function RecBody({ reg, r, titles, today, skip }: { reg: Registry; r: RecordRow; titles: Record<string, string>; today: string; skip?: number }) {
  const st = statusOf(reg), v = st && r.data[String(st.id)];
  return <><span className="p-x"><b>{r.title}</b><small className="num">{recNote(reg, r, titles, today, skip)}</small></span>{v ? <span className={CHIP[colorOf(st, v)!]}>{String(v)}</span> : null}</>;
}

/** Значение поля в карточке: список — цветом, ссылки — ссылками, у цепочки — сколько шагов готово. */
export function Val({ f, c, today }: { f: RegField; c: RecordCard; today: string }) {
  const v = c.data[String(f.id)], text = show(f, v, c.titles, today);
  if (!text) return <span className="muted">—</span>;
  if (f.kind === "status") return <span className={CHIP[colorOf(f, v)!]}>{text}</span>;
  if (f.kind === "ref") return <span className="p-refv"><Link to={`/r/${f.opts.registry_id}?rec=${v}`}>{text}</Link><RefState reg={f.opts.registry_id!} id={Number(v)} /></span>;
  if (f.kind === "url" && /^https?:\/\//i.test(String(v))) return <a href={String(v)} target="_blank" rel="noreferrer noopener">{text}</a>;
  if (f.kind === "tasklink") {
    const o = v as { task?: number; chain?: number }, ch = c.chains.find((x) => x.id === o.chain);
    return <Link to={o.task ? `/task/${o.task}` : `/chains/${o.chain}`}>{text}{ch ? `, ${ch.done} из ${ch.total}` : ""}</Link>;
  }
  return <>{text}</>;
}

/** Статус записи, на которую ссылается поле: «не отвечает» у прокси видно прямо в аккаунте. */
function RefState({ reg, id }: { reg: number; id: number }) {
  const [r] = useData(() => api.registry(reg), [reg]);
  const [c] = useData(() => api.record(id), [id]);
  const st = r && statusOf(r), v = st && c?.data[String(st.id)];
  return v ? <span className={CHIP[colorOf(st, v)!]}>{String(v)}</span> : null;
}

/** Задачи и цепочки, которые связаны с записью. */
export function RecTasks({ c, today }: { c: RecordCard; today: string }) {
  const n = c.tasks.length + c.chains.length;
  if (!n) return null;
  return (
    <section className="p-sec full"><div className="p-sh"><h2>Задачи</h2><span className="c">{n}</span></div>
      {c.tasks.map((t) => <Link key={t.id} className="p-li" to={`/task/${t.id}`}><span className="p-x"><b className={t.state === "done" ? "muted" : ""}>{t.title}</b><small>{t.state === "done" ? "сделана" : t.day ? (t.day === today ? "сегодня" : dayRu(t.day, today)) : "без даты"}</small></span><Icon n="right" /></Link>)}
      {c.chains.map((h) => <Link key={"c" + h.id} className="p-li" to={`/chains/${h.id}`}><span className="p-x"><b>{h.name}</b><small>цепочка, {h.done} из {h.total}</small></span><Icon n="right" /></Link>)}
    </section>
  );
}

/** Записи других реестров, которые ссылаются на эту. */
export function RecBack({ reg, c }: { reg: Registry; c: RecordCard }) {
  return <>{reg.incoming.map((b) => ({ b, xs: c.back[String(b.field_id)] || [] })).filter((y) => y.xs.length).map(({ b, xs }) => (
    <section key={b.field_id} className="p-sec"><div className="p-sh"><h2>{b.registry}</h2><span className="c">{xs.length}</span></div><div className="p-chips">{xs.map((y) => <Link key={y.id} className="chip" to={`/r/${b.registry_id}?rec=${y.id}`}>{y.title}</Link>)}</div></section>
  ))}</>;
}

// ---------- поля ввода ----------

/** Дата в черновике — как у выбора даты телефона, 2026-12-24: сервер понимает и её. */
export const draft = (f: RegField, v: Value | undefined, titles: Record<string, string>): Draft =>
  f.kind === "date" ? String(v ?? "") : f.kind === "reminder" ? (v !== undefined && isRem(v) && v.date) || "" : draftOf(f, v, titles);

export interface Pick { v: string; label: string; note?: string }

/** Выбор из списка, который бывает длинным: больше семи строк — с поиском. top — строки, которые видны без поиска. */
export function FindSheet({ title, sub, top = [], items, none, value, onPick, onClose }: {
  title: string; sub?: string; top?: Pick[]; items: Pick[] | null; none: string; value?: string; onPick: (v: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const long = (items?.length || 0) > 7, t = q.trim().toLocaleLowerCase("ru");
  const found = (items || []).filter((x) => x.label.toLocaleLowerCase("ru").includes(t));
  const row = (x: Pick) => (
    <button key={x.v} type="button" className={"p-li" + (x.v === value ? " on" : "")} aria-pressed={x.v === value} onClick={() => { onClose(); onPick(x.v); }}><span className="p-x"><b>{x.label}</b>{x.note && <small>{x.note}</small>}</span>{x.v === value && <Icon n="check" />}</button>
  );
  return (
    <Sheet title={title} sub={sub} onClose={onClose}>
      {long && <label className="p-srch"><Icon n="search" /><input type="search" enterKeyHint="search" autoComplete="off" placeholder="Найти…" aria-label="Найти" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>}
      <div className={long ? "p-find" : undefined}>
        {!t && top.map(row)}
        {found.slice(0, 50).map(row)}
        {items && !found.length && <p className="p-lead p-all">{t ? "Ничего не найдено." : none}</p>}
        {found.length > 50 && <p className="p-lead p-all">Показаны первые 50 из {found.length}, остальные — через поиск.</p>}
      </div>
    </Sheet>
  );
}

/** Выбор записи другого реестра или цепочки по названию. */
export function LinkSheet({ f, title = f.name, sub, value, onPick, onClose }: { f: RegField; title?: string; sub?: string; value?: string; onPick: (v: string) => void; onClose: () => void }) {
  const [list, setList] = useState<string[] | null>(null);
  useEffect(() => { void options(f).then(setList); }, [f]);
  return <FindSheet title={title} sub={sub} value={value} onPick={onPick} onClose={onClose} top={f.required ? [] : [{ v: "", label: "Без значения" }]}
    items={list && [...new Set(list)].map((x) => ({ v: x, label: x }))} none={f.kind === "ref" ? "В том реестре пока нет записей." : "Действующих цепочек нет."} />;
}

/** Поле записи любого типа. */
export function PhoneField({ f, value, onChange }: { f: RegField; value: Draft; onChange: (d: Draft) => void }) {
  const [pick, setPick] = useState(false);
  const label = f.name + (f.kind === "money" ? ", ₽" : "") + (f.required ? " *" : ""), id = `rf-${f.id}`, v = String(value);
  if (f.kind === "flag") return <Toggle label={f.name} on={!!value} onFlip={() => onChange(!value)} />;
  if (f.kind === "status") return <Choice<string | null> label={label} value={v || null} empty="не выбрано" onPick={(x) => onChange(x || "")} items={[...(f.required ? [] : [{ v: "", label: "Без значения" }]), ...(f.opts.values || []).map((o) => ({ v: o.v, label: o.v }))]} />;
  if (f.kind === "date" || f.kind === "reminder") return <div className="field"><label htmlFor={id}>{label}</label><DateField id={id} label={f.name} short value={v || null} onPick={(d) => onChange(d || "")} /></div>;
  if (f.kind === "ref" || f.kind === "tasklink") return (
    <div className="field"><span aria-hidden="true">{label}</span>
      <button type="button" className="inp p-slc" aria-haspopup="dialog" aria-label={`${label}: ${v || "не выбрано"}`} onClick={() => setPick(true)}><span className={v ? "" : "muted"}>{v || "не выбрано"}</span><Icon n="chev" /></button>
      {pick && <LinkSheet f={f} value={v} onPick={onChange} onClose={() => setPick(false)} />}
    </div>
  );
  if (f.kind === "text") return <label className="field">{label}<Grow className="inp" rows={1} value={v} autoComplete="off" {...(f.unique ? { autoCapitalize: "none", spellCheck: false } : {})} onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))} /></label>;
  return <label className="field">{label}<input className={"inp" + (f.kind === "url" ? "" : " num")} value={v} autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode={f.kind === "url" ? "url" : "decimal"} placeholder={f.kind === "url" ? "https://" : undefined} onChange={(e) => onChange(e.target.value)} /></label>;
}

// короткие поля встают по два в ряд
const HALF = new Set(["status", "ref", "tasklink", "number", "money", "date", "reminder"]);

/** «Новая запись» и правка: только переданные поля. preset — что уже известно: отбор списка, колонка доски. */
export function RecSheet({ reg, card, fields, title, sub, preset = {}, extra, onClose, onDone }: {
  reg: Registry; card?: RecordCard; fields: RegField[]; title: string; sub?: string; preset?: Record<number, Draft>; extra?: ReactNode;
  onClose: () => void; onDone?: (c: RecordCard) => void;
}) {
  const ui = useUi();
  const was = (f: RegField) => draft(f, card?.data[String(f.id)], card?.titles || {});
  // обязательный список у новой записи — первое значение: его же поставил бы сервер
  const first = (f: RegField) => preset[f.id] ?? (f.kind === "status" && f.required ? f.opts.values?.[0]?.v ?? "" : was(f));
  const [d, setD] = useState<Record<number, Draft>>(() => Object.fromEntries(fields.map((f) => [f.id, card ? was(f) : first(f)])));
  const [busy, setBusy] = useState(false);
  const rows: RegField[][] = [];
  for (const f of fields) {
    const last = rows[rows.length - 1];
    if (HALF.has(f.kind) && last?.length === 1 && HALF.has(last[0].kind)) last.push(f); else rows.push([f]);
  }
  const name = fields.includes(reg.fields[0]) ? d[reg.fields[0].id] : true; // без названия запись не сохранить
  const save = async () => {
    const values = Object.fromEntries(fields.filter((f) => d[f.id] !== was(f)).map((f) => [f.id, valueOf(f, d[f.id])]));
    if (card && !Object.keys(values).length) { onClose(); return; }
    setBusy(true);
    try {
      const c = card ? await api.patchRecord(card.id, values) : await api.createRecord(reg.id, values);
      ui.toast(card ? "Сохранено" : `Добавлено: «${c.title}»`, { undoLast: true });
      onClose();
      onDone?.(c);
    } catch (e) { ui.fail(e); setBusy(false); }
  };
  const one = (f: RegField) => <PhoneField key={f.id} f={f} value={d[f.id]} onChange={(v) => setD((x) => ({ ...x, [f.id]: v }))} />;
  return (
    <Sheet title={title} sub={sub} onClose={onClose}>
      <div className="p-pad">
        {rows.map((r) => (r.length === 2 ? <div key={r[0].id} className="p-f2">{r.map(one)}</div> : one(r[0])))}
        <button className="btn pri wide p-go" disabled={busy || !String(name).trim()} onClick={() => void save()}>{card ? "Сохранить" : "Добавить"}</button>
        {extra}
      </div>
    </Sheet>
  );
}
