// Доска: колонки по полю-списку, карточку можно перетащить в другую колонку — поменяется значение поля.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type RecordList, type RecordRow, type Registry } from "../../api";
import { DOT, show } from "../../reg";
import { useUi } from "../ui";

export const FIRST = 5; // как в макете: несколько карточек и «ещё N»
export const STEP = 30;

/** Доска без вида: колонки по полю-списку, что на карточке кроме названия, перенос карточки. */
export function useBoard(reg: Registry, list: RecordList) {
  const ui = useUi();
  const f = reg.fields.find((x) => x.id === reg.board_field)!;
  const key = String(f.id);
  const cols = [...(f.opts.values || []).map((o) => ({ v: o.v, c: o.c })), { v: "", c: "gray" as const }];
  const groups = new Map<string, typeof list.rows>(cols.map((c) => [c.v, []]));
  for (const r of list.rows) {
    const v = (r.data[key] as string) || "";
    (groups.get(v) || groups.get("")!).push(r);
  }
  // на карточке — первые два поля после названия, кроме самого поля колонок: ссылки, цепочка, дата
  const extra = reg.fields.filter((x) => x.id !== f.id && x.in_table && x !== reg.fields[0] && ["tasklink", "ref", "date", "text", "status"].includes(x.kind)).slice(0, 2);
  const at = (r: RecordRow) => (r.data[key] as string) || "";
  const move = async (r: RecordRow, v: string) => {
    if (at(r) === v) return;
    try {
      await api.patchRecord(r.id, { [f.id]: v });
      ui.toast(`«${r.title}» → ${v || "без значения"}`, { undoLast: true });
    } catch (e) { ui.fail(e); }
  };
  return { f, cols: cols.filter((c) => c.v || groups.get("")!.length).map((c) => ({ ...c, rows: groups.get(c.v)! })), extra, at, move };
}

export function Board({ reg, list, today }: { reg: Registry; list: RecordList; today: string }) {
  const nav = useNavigate();
  const [more, setMore] = useState<Record<string, number>>({});
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const { cols: visible, extra, move } = useBoard(reg, list);
  const drop = (v: string) => {
    const r = drag == null ? undefined : list.rows.find((x) => x.id === drag);
    setDrag(null); setOver(null);
    if (r) void move(r, v);
  };
  return (
    <div className="bw">
      <div className="bcols" style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(150px, 1fr))` }}>
        {visible.map((c) => {
          const xs = c.rows;
          const n = more[c.v] || FIRST;
          return (
            <div key={c.v || "—"} className={"bcol" + (over === c.v && drag != null ? " over" : "")} data-col={c.v || "—"}
              onDragOver={(e) => { e.preventDefault(); setOver(c.v); }} onDragLeave={() => setOver((o) => (o === c.v ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(c.v); }}>
              <div className="col-h"><i className="dot" style={{ background: DOT[c.c] }} />{c.v || "без значения"}<span>{xs.length}</span></div>
              {xs.slice(0, n).map((r) => (
                <div key={r.id} className={"kc" + (drag === r.id ? " drag" : "")} draggable data-id={r.id}
                  onDragStart={(e) => { setDrag(r.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(r.id)); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                  onClick={() => nav(`/r/${reg.id}?rec=${r.id}`)}
                  role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && nav(`/r/${reg.id}?rec=${r.id}`)}>
                  <b>{r.title}</b>
                  {extra.length > 0 && (
                    <div className="m">{extra.map((x, i) => {
                      const t = show(x, r.data[String(x.id)], list.titles, today);
                      return t ? (i === 0 ? <span key={x.id} className="chip">{t}</span> : <span key={x.id}>{t}</span>) : null;
                    })}</div>
                  )}
                </div>
              ))}
              {xs.length > n && <button className="more" onClick={() => setMore({ ...more, [c.v]: n + STEP })}>ещё {xs.length - n}</button>}
              {!xs.length && <div className="emp">пусто</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
