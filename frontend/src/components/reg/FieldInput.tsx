// Поле ввода значения записи любого типа: в ячейке таблицы, в карточке и в новой записи.
// Значение держим строкой (флажок — да/нет), сервер сам разбирает «1 290 ₽», «24.12.2026», название записи или цепочки.
import { useEffect, useState } from "react";
import { api, type RegField, type Value } from "../../api";
import { editText } from "../../reg";

export type Draft = string | boolean;

export const draftOf = (f: RegField, v: Value | undefined, titles: Record<string, string>): Draft =>
  f.kind === "flag" ? !!v : editText(f, v, titles);

/** Черновик → значение для API: пустая строка очищает поле. */
export const valueOf = (f: RegField, d: Draft): unknown => {
  if (f.kind === "flag") return !!d;
  if (f.kind === "reminder") return { date: String(d).trim() || null };
  return typeof d === "string" ? d.trim() : d;
};

// подсказки для ссылок: названия записей реестра и имена цепочек (по одной загрузке на экран)
const cache = new Map<string, Promise<string[]>>();
export function options(f: RegField): Promise<string[]> {
  const key = f.kind === "ref" ? `r${f.opts.registry_id}` : f.kind === "tasklink" ? "chains" : "";
  if (!key) return Promise.resolve([]);
  if (!cache.has(key)) {
    const p = f.kind === "ref"
      ? api.records(f.opts.registry_id!, {}).then((l) => l.rows.slice(0, 3000).map((r) => r.title))
      : api.chains().then((cs) => cs.map((c) => c.name));
    cache.set(key, p.catch(() => []));
    window.setTimeout(() => cache.delete(key), 30_000);
  }
  return cache.get(key)!;
}

export function FieldInput({ f, value, onChange, onEnter, onEscape, onBlur, autoFocus, id, compact }: {
  f: RegField; value: Draft; onChange: (d: Draft) => void; onEnter?: () => void; onEscape?: () => void; onBlur?: () => void;
  autoFocus?: boolean; id?: string; compact?: boolean;
}) {
  const [opts, setOpts] = useState<string[]>([]);
  useEffect(() => { if (f.kind === "ref" || f.kind === "tasklink") void options(f).then(setOpts); }, [f]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onEnter?.(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onEscape?.(); }
  };
  const cls = "inp" + (compact ? " cell-inp" : "") + (["number", "money", "date", "reminder"].includes(f.kind) ? " num" : "");
  if (f.kind === "flag") {
    return (
      <button id={id} type="button" className={"tog" + (value ? " on" : "")} role="switch" aria-checked={!!value} aria-label={f.name}
        autoFocus={autoFocus} onKeyDown={keys} onBlur={onBlur} onClick={() => onChange(!value)} />
    );
  }
  if (f.kind === "status") {
    return (
      <select id={id} className={cls} value={String(value)} autoFocus={autoFocus} aria-label={f.name} onKeyDown={keys} onBlur={onBlur}
        onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {(f.opts.values || []).map((o) => <option key={o.v} value={o.v}>{o.v}</option>)}
      </select>
    );
  }
  const list = opts.length ? `dl-${f.id}` : undefined;
  const ph = f.kind === "date" || f.kind === "reminder" ? "дд.мм.гггг" : f.kind === "money" ? "0 ₽" : f.kind === "ref" ? "название записи"
    : f.kind === "tasklink" ? "имя цепочки" : f.kind === "url" ? "https://" : "";
  return (
    <>
      <input id={id} className={cls} value={String(value)} placeholder={ph} autoFocus={autoFocus} aria-label={f.name} list={list}
        inputMode={["number", "money"].includes(f.kind) ? "decimal" : undefined}
        onChange={(e) => onChange(e.target.value)} onKeyDown={keys} onBlur={onBlur} />
      {list && <datalist id={list}>{opts.map((o) => <option key={o} value={o} />)}</datalist>}
    </>
  );
}
