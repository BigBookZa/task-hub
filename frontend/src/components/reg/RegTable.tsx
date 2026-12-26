// Таблица записей реестра: рисуются только видимые строки (10 000 записей листаются без задержек),
// щелчок — карточка справа, двойной щелчок — правка в ячейке, флажки — групповые действия.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, type RecordList, type RecordRow, type RegField, type Registry } from "../../api";
import { usePhone } from "../../phone/usePhone";
import { CHIP, colorOf, COL_W, show } from "../../reg";
import { useUi } from "../ui";
import { draftOf, FieldInput, valueOf, type Draft } from "./FieldInput";

const ROW = 42;
const OVER = 12;

export interface Col { key: string; title: string; f?: RegField; back?: { field_id: number; registry_id: number; registry: string } }

export function columns(reg: Registry): Col[] {
  const cols: Col[] = reg.fields.filter((f) => f.in_table).map((f) => ({ key: String(f.id), title: f.name, f }));
  for (const b of reg.incoming) cols.push({ key: `b${b.field_id}`, title: b.registry, back: b });
  return cols;
}

const RIGHT = new Set(["number", "money", "date", "reminder"]);
const ADD_W = 76;
const SAMPLE = 400;
const MIN_W = 72;
const MAX_W = 240;

let ctx: CanvasRenderingContext2D | null = null;
function textW(s: string, font: string): number {
  if (!ctx) ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return s.length * 7.5;
  ctx.font = `${font} Onest, system-ui, sans-serif`;
  return ctx.measureText(s).width;
}

/** Ширина колонки: у своих полей мерки нет, поэтому — самое длинное значение колонки (первые 400 строк)
 *  и заголовок, в пределах 72–240 px. Ширина не зависит от прокрутки и от того, какие строки видны. */
function colWidths(cols: Col[], list: RecordList, today: string): number[] {
  const sample = list.rows.slice(0, SAMPLE);
  return cols.map((c, i) => {
    const head = textW(c.title, "500 12px") + 24 + 16;
    let body = 0;
    for (const r of sample) {
      let s = "";
      if (c.back) s = (r.back[String(c.back.field_id)] || []).slice(0, 2).map((x) => x.title).join("  ") || "свободен";
      else s = show(c.f!, r.data[String(c.f!.id)], list.titles, today);
      if (!s) continue;
      const chip = c.f?.kind === "status" ? 18 : 0;
      const w = textW(s, i === 0 ? "500 13.5px" : "400 13.5px") + chip;
      if (w > body) body = w;
    }
    const pad = i === 0 ? 28 : 24;
    const fallback = c.f ? COL_W[c.f.kind] : 96;
    const w = sample.length ? Math.max(head, body + pad + 4) : Math.max(head, fallback);
    return Math.round(Math.min(MAX_W, Math.max(MIN_W, w)));
  });
}

function Cell({ col, row, list, today }: { col: Col; row: RecordRow; list: RecordList; today: string }) {
  if (col.back) {
    const xs = row.back[String(col.back.field_id)] || [];
    if (!xs.length) return <span className="muted">свободен</span>;
    return (
      <span className="links">
        {xs.slice(0, 2).map((x) => <Link key={x.id} to={`/r/${col.back!.registry_id}?rec=${x.id}`} onClick={(e) => e.stopPropagation()}>{x.title}</Link>)}
        {xs.length > 2 && <span className="muted"> +{xs.length - 2}</span>}
      </span>
    );
  }
  const f = col.f!;
  const v = row.data[String(f.id)];
  const text = show(f, v, list.titles, today);
  if (!text) return <span className="muted">{f.kind === "ref" ? "" : ""}</span>;
  if (f.kind === "status") return <span className={CHIP[colorOf(f, v)!]}>{text}</span>;
  if (f.kind === "ref") return <Link to={`/r/${f.opts.registry_id}?rec=${v}`} onClick={(e) => e.stopPropagation()}>{text}</Link>;
  if (f.kind === "tasklink") {
    const o = v as { task?: number; chain?: number };
    return <Link to={o.task ? `/task/${o.task}` : `/chains/${o.chain}`} onClick={(e) => e.stopPropagation()}>{text}</Link>;
  }
  if (f.kind === "url") {
    if (!/^https?:\/\//i.test(String(v))) return text; // старое значение не http(s) — текстом, без ссылки
    return <a href={String(v)} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>{text.replace(/^https?:\/\//, "")}</a>;
  }
  return <>{text}</>;
}

/** Не помещается в окно — срезать самые широкие колонки до общего потолка (не уже 64 px, название — 96 px):
 *  короткие колонки (гео, дата, статус) остаются целыми, многоточием обрезается длинный текст. */
function fit(ws: number[], box: number): number[] {
  const target = box - 44 - ADD_W;
  if (!box || ws.reduce((s, w) => s + w, 0) <= target) return ws;
  const floor = (i: number) => (i === 0 ? 96 : 64);
  const capped = (cap: number) => ws.map((w, i) => Math.min(w, Math.max(cap, floor(i))));
  let lo = 0;
  let hi = Math.max(...ws);
  for (let n = 0; n < 24; n++) {
    const mid = (lo + hi) / 2;
    if (capped(mid).reduce((s, w) => s + w, 0) > target) hi = mid; else lo = mid;
  }
  return capped(Math.floor(lo));
}

export function RegTable({ reg, list, sel, onSel, checked, setChecked, sort, desc, onSort, today, onAddField }: {
  reg: Registry; list: RecordList; sel: number | null; onSel: (id: number) => void; checked: Set<number>;
  setChecked: (s: Set<number>) => void; sort: number | null; desc: boolean; onSort: (fid: number) => void; today: string;
  onAddField: () => void;
}) {
  const ui = useUi();
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);
  const [boxW, setBoxW] = useState(0);
  const [edit, setEdit] = useState<{ id: number; f: RegField; d: Draft } | null>(null);
  const cols = columns(reg);
  // Растягивается одна колонка — самая широкая текстовая (почта, хост), иначе название; остальные по замеру.
  const natural = useMemo(() => colWidths(cols, list, today), [reg, list, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const phone = usePhone(); // на телефоне колонки не сжимаем: таблица прокручивается вбок
  const widths = useMemo(() => (phone ? natural : fit(natural, boxW)), [natural, boxW, phone]);
  const stretch = cols.reduce((best, c, i) => (c.f && (c.f.kind === "text" || c.f.kind === "url") && widths[i] > widths[best] ? i : best), 0);
  const minWidth = 44 + ADD_W + widths.reduce((s, w) => s + w, 0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { setHeight(el.clientHeight); setBoxW(el.clientWidth); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // выбранная извне запись (ссылка ?rec=) — прокрутить к ней
  useEffect(() => {
    const el = box.current;
    if (!el || sel == null) return;
    const i = list.rows.findIndex((r) => r.id === sel);
    if (i < 0) return;
    const y = i * ROW;
    if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - ROW * 2) el.scrollTop = Math.max(0, y - ROW * 3);
  }, [sel, list]);

  const first = Math.max(0, Math.floor(top / ROW) - OVER);
  const last = Math.min(list.rows.length, Math.ceil((top + height) / ROW) + OVER);
  const rows = list.rows.slice(first, last);
  const all = list.rows.length > 0 && list.rows.every((r) => checked.has(r.id));

  const save = async () => {
    if (!edit) return;
    const e = edit;
    setEdit(null);
    const row = list.rows.find((r) => r.id === e.id);
    if (row && JSON.stringify(draftOf(e.f, row.data[String(e.f.id)], list.titles)) === JSON.stringify(e.d)) return;
    try {
      await api.patchRecord(e.id, { [e.f.id]: valueOf(e.f, e.d) });
    } catch (err) {
      ui.fail(err);
    }
  };

  return (
    <div className="tblw" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
      <table className="tbl rtbl" style={{ minWidth }}>
        <colgroup>
          <col style={{ width: 44 }} />
          {cols.map((c, i) => <col key={c.key} style={i === stretch ? undefined : { width: widths[i] }} />)}
          <col style={{ width: ADD_W }} />
        </colgroup>
        <thead>
          <tr>
            <th><button className={"cb" + (all ? " on" : checked.size ? " part" : "")} aria-label="Выбрать все"
              onClick={() => setChecked(all ? new Set() : new Set(list.rows.map((r) => r.id)))} /></th>
            {cols.map((c) => (
              <th key={c.key} className={(c.f && RIGHT.has(c.f.kind) ? "r " : "") + (c.f ? "srt" : "")}
                aria-sort={c.f && sort === c.f.id ? (desc ? "descending" : "ascending") : undefined}>
                {c.f ? <button onClick={() => onSort(c.f!.id)}>{c.title}{sort === c.f.id ? (desc ? " ↓" : " ↑") : ""}</button> : c.title}
              </th>
            ))}
            <th className="addc"><button className="link-btn" onClick={onAddField} title="Добавить поле">+ Поле</button></th>
          </tr>
        </thead>
        <tbody>
          {first > 0 && <tr aria-hidden="true" style={{ height: first * ROW }} />}
          {rows.map((r) => (
            <tr key={r.id} className={(r.id === sel ? "sel " : "") + (checked.has(r.id) ? "chk" : "")} onClick={() => onSel(r.id)}
              data-id={r.id}>
              <td onClick={(e) => e.stopPropagation()}>
                <button className={"cb" + (checked.has(r.id) ? " on" : "")} aria-label={`Выбрать ${r.title}`}
                  onClick={() => { const s = new Set(checked); if (s.has(r.id)) s.delete(r.id); else s.add(r.id); setChecked(s); }} />
              </td>
              {cols.map((c, i) => {
                const editing = edit && edit.id === r.id && c.f && edit.f.id === c.f.id;
                return (
                  <td key={c.key} className={(c.f && RIGHT.has(c.f.kind) ? "r mono" : "") + (i === 0 ? " t1" : "") + (editing ? " ed" : "")}
                    onDoubleClick={() => c.f && !c.f.opts.auto && setEdit({ id: r.id, f: c.f, d: draftOf(c.f, r.data[String(c.f.id)], list.titles) })}>
                    {editing ? (
                      <FieldInput f={edit.f} value={edit.d} compact autoFocus onChange={(d) => setEdit({ ...edit, d })}
                        onEnter={save} onEscape={() => setEdit(null)} onBlur={save} />
                    ) : <Cell col={c} row={r} list={list} today={today} />}
                  </td>
                );
              })}
              <td />
            </tr>
          ))}
          {last < list.rows.length && <tr aria-hidden="true" style={{ height: (list.rows.length - last) * ROW }} />}
        </tbody>
      </table>
    </div>
  );
}
