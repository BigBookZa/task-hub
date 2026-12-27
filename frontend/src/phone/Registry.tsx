// Реестры на телефоне (макеты mockups/phone: registry, registry-select, board): список с вкладками, поиском и отбором, выбор
// нескольких записей, доска колонками вбок. Отбор, действия и колонки — те же, что на компьютере (pages/Registry,
// components/reg). Запись — в Record, у «Оплат» список и карточка свои — в Payments, поля и импорт — в RegistrySetup.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError, type FilterCond, type RecordList, type RecordRow, type RegField, type Registry, type Value } from "../api";
import { Icon } from "../components/Icon";
import { FIRST, STEP, useBoard } from "../components/reg/Board";
import { useData, useUi } from "../components/ui";
import { useRegActs } from "../pages/Registry";
import { show } from "../reg";
import { plural } from "../util";
import Payments, { Service } from "./Payments";
import { PhoneRecord } from "./Record";
import { draft, FindSheet, LinkSheet, RecBody, RecSheet, recVals } from "./records";
import { Bar, Blank, Choice, Lost, PickSheet, Sheet, Tabs, TextSheet, useBack, Wait } from "./ui";

/** Реестр по адресу: список, доска или запись. */
export default function PhoneRegistry({ board = false }: { board?: boolean }) {
  const id = Number(useParams().id);
  const [sp] = useSearchParams();
  const [reg, , err] = useData(() => api.registry(id), [id]);
  const [counts] = useData(api.counts);
  if (err instanceof ApiError && err.status === 404) return <Lost icon="list" back="/more" up="К разделам" title="Реестра нет" text="Его удалили. Вернуть можно из журнала." />;
  if (reg?.id !== id || !counts) return <><Bar back="/more" /><main><Wait /></main></>;
  const rec = board ? 0 : Number(sp.get("rec")), today = counts.today;
  if (rec) return reg.pay ? <Service key={rec} reg={reg} id={rec} today={today} /> : <PhoneRecord key={rec} reg={reg} id={rec} today={today} />;
  if (reg.pay && reg.opts.avatars) return <Payments key={id} reg={reg} today={today} />;
  return <Records key={id} reg={reg} today={today} board={board} />;
}

// ---------- как смотрят список ----------

/** Вкладка, поиск, отбор, группы, сколько строк показано; у доски — сколько карточек и куда пролистали. */
interface Look { view: number; q: string; conds: FilterCond[]; group: number | null; limit: number; more: Record<string, number>; x: number }
const kept = new Map<string, Look>(); // по записи истории: «Назад» из записи возвращает тот же отбор
const PAGE = 50, NEXT = 100;

function useLook(): [Look, (p: Partial<Look>) => void] {
  const loc = useLocation();
  const [look, set] = useState<Look>(() => kept.get(loc.key) || loc.state?.look || { view: 0, q: "", conds: loc.state?.filters || [], group: null, limit: PAGE, more: {}, x: 0 });
  useEffect(() => { kept.set(loc.key, look); }, [loc.key, look]);
  return [look, (p) => set((x) => ({ ...x, ...p }))];
}

/** Поля, по которым есть смысл отбирать касанием; остальное находит поиск. */
const byTouch = (reg: Registry) => reg.fields.filter((f) => ["status", "ref", "tasklink", "flag", "date", "reminder"].includes(f.kind) && !f.opts.sys && !f.opts.auto);
const isLink = (f: RegField) => f.kind === "ref" || f.kind === "tasklink";
const isDate = (f: RegField) => f.kind === "date" || f.kind === "reminder";
const DAYS: { v: string; label: string }[] = [{ v: "", label: "любая" }, { v: "overdue", label: "просрочена" }, { v: "within:7", label: "в ближайшие 7 дней" }, { v: "within:30", label: "в ближайшие 30 дней" }, { v: "empty", label: "не задана" }];
const dayKey = (c?: FilterCond) => (!c ? "" : c.op === "within" ? `within:${c.value}` : c.op);

/** «прогрев, готов», «П-06», «просрочена» */
function condValue(f: RegField, c: FilterCond, titles: Record<string, string>): string {
  if (c.op === "true") return "да";
  if (c.op === "false") return "нет";
  if (c.op === "empty") return isDate(f) ? "не задана" : "без значения";
  if (isDate(f)) return DAYS.find((d) => d.v === dayKey(c))?.label || `в ближайшие ${c.value} дн.`;
  const one = (v: unknown) => show(f, v as Value, titles) || String(v);
  return (Array.isArray(c.value) ? c.value.map(one).join(", ") : one(c.value)) || c.op;
}

/** Строки по значению поля: у списка — в порядке его значений, без значения — в конце. */
function grouped(rows: RecordRow[], f: RegField | undefined, titles: Record<string, string>, today: string): { name: string; rows: RecordRow[] }[] {
  if (!f) return [{ name: "", rows }];
  const by = new Map<string, RecordRow[]>((f.kind === "status" ? f.opts.values || [] : []).map((o) => [o.v, []]));
  for (const r of rows) {
    const k = show(f, r.data[String(f.id)], titles, today);
    by.set(k, [...(by.get(k) || []), r]);
  }
  const none = by.get("") || [];
  by.delete("");
  return [...by].map(([name, xs]) => ({ name, rows: xs })).concat({ name: "Без значения", rows: none }).filter((g) => g.rows.length);
}

// ---------- список, выбор, доска ----------

type Open = "add" | "more" | "filter" | "save" | "cols" | "drop" | { bulk: RegField } | null;
const recs = (n: number) => `${n} ${plural(n, "запись", "записи", "записей")}`;

function Records({ reg, today, board }: { reg: Registry; today: string; board: boolean }) {
  const ui = useUi();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const acts = useRegActs()(reg);
  const [look, set] = useLook();
  const [q, setQ] = useState(look.q.trim());
  const [open, setOpen] = useState<Open>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  useEffect(() => { const t = window.setTimeout(() => setQ(look.q.trim()), 200); return () => window.clearTimeout(t); }, [look.q]);
  const view = reg.views.find((v) => v.id === look.view); // вкладку могли убрать
  const conds = look.conds.filter((c) => reg.fields.some((f) => f.id === c.field_id));
  const [list] = useData(() => api.records(reg.id, { view: view?.id, q, filters: conds }), [reg.id, view?.id, q, JSON.stringify(conds)]);
  const names = useRef<Record<string, string>>({}); // названия связей: отбор остаётся подписан, даже когда под него ничего не подошло
  if (list) Object.assign(names.current, list.titles);
  const pick = !board && reg.count > 0 && sp.get("pick") === "1";
  const leave = useBack(`/r/${reg.id}`);
  useEffect(() => { if (!pick) setSel(new Set()); }, [pick]);

  const shut = () => setOpen(null);
  const field = (id: number | null | undefined) => reg.fields.find((f) => f.id === id);
  const reset = () => set({ view: 0, q: "", conds: [], limit: PAGE });
  const narrowed = conds.length > 0 || !!q;
  const cond = conds.map((c) => `${field(c.field_id)!.name}: ${condValue(field(c.field_id)!, c, names.current)}`).join("; ");
  const group = field(look.group);
  const groups = useMemo(() => (list ? grouped(list.rows, group, list.titles, today) : []), [list, group, today]);
  const add = open === "add" && <NewRecord reg={reg} conds={[...(view?.filters || []), ...conds]} titles={names.current} onClose={shut} />;

  if (pick) {
    const bulk = reg.fields.filter((f) => f.kind === "status" || f.kind === "tasklink").slice(0, 2);
    const all = !!list && list.rows.length > 0 && list.rows.every((r) => sel.has(r.id));
    const flip = (id: number) => { const n = new Set(sel); if (!n.delete(id)) n.add(id); setSel(n); };
    const done = async (p: Promise<boolean>) => { shut(); if (await p) leave(); };
    const f = open && typeof open === "object" ? open.bulk : null;
    const change = (v: string) => void done(acts.bulk(f!, [...sel], v));
    const what = f ? { title: `${f.name} у ${sel.size} ${plural(sel.size, "записи", "записей", "записей")}`, sub: "одним действием, «Отменить» вернёт всем" } : null;
    return (
      <>
        <Bar close={leave} title={`Выбрано ${sel.size}`} sub={<small>{reg.name}, {narrowed ? "найдено" : view ? view.name.toLocaleLowerCase("ru") : "всего"} {list?.count ?? reg.count}</small>}>
          <button className="btn sm" disabled={!list} onClick={() => setSel(new Set(all ? [] : list!.rows.map((r) => r.id)))}>{all ? "Снять" : "Все"}</button>
        </Bar>
        <main><Rows reg={reg} list={list} groups={groups} limit={look.limit} today={today} onMore={() => set({ limit: look.limit + NEXT })}
          row={(r, body) => <button key={r.id} className={"p-li p-sel" + (sel.has(r.id) ? " on" : "")} role="checkbox" aria-checked={sel.has(r.id)} aria-label={r.title} data-id={r.id} onClick={() => flip(r.id)}><i className="bx"><Icon n="check" /></i>{body}</button>} /></main>
        <div className="p-foot">
          {bulk.map((x, i) => <button key={x.id} className={"btn grow" + (i ? "" : " pri")} aria-haspopup="dialog" disabled={!sel.size} onClick={() => setOpen({ bulk: x })}>{x.name}</button>)}
          <button className={"btn danger" + (bulk.length ? " h" : " grow")} aria-label="Удалить выбранные" disabled={!sel.size} onClick={() => setOpen("drop")}><Icon n="trash" />{!bulk.length && "Удалить"}</button>
        </div>
        {f?.kind === "status" && <PickSheet<string | null> {...what!} value={null} onPick={(v) => change(v || "")} onClose={shut}
          items={[...(f.opts.values || []).map((o) => ({ v: o.v, label: o.v })), ...(f.required ? [] : [{ v: "", label: "Без значения" }])]} />}
        {f?.kind === "tasklink" && <LinkSheet f={f} {...what!} onPick={change} onClose={shut} />}
        {open === "drop" && <Sheet title={`Удалить ${recs(sel.size)}?`} onClose={shut}><div className="p-pad"><p className="p-ask">Удалённое возвращают «Отменить» и журнал.</p>
          <div className="p-btns eq p-go"><button className="btn" onClick={shut}>Не удалять</button><button className="btn danger" onClick={() => void done(acts.remove([...sel]))}>Удалить</button></div></div></Sheet>}
      </>
    );
  }

  const cols = reg.fields.filter((f) => f.kind === "status"), col = field(reg.board_field);
  const sub = !reg.count ? undefined : board && col ? (cols.length > 1
    ? <button className="p-dayb" aria-haspopup="dialog" onClick={() => setOpen("cols")}><span>колонки: {col.name}</span><Icon n="chev" /></button> : <small>колонки по полю «{col.name}»</small>)
    : <small>{narrowed && list ? `найдено ${list.count} из ${reg.count}` : recs(reg.count)}</small>;
  const em = reg.opts.empty || {};
  const bySel = [...new Set(reg.fields.filter((f) => ["text", "url", "ref", "tasklink"].includes(f.kind) && f.in_table).map((f, i) => (i ? f.name.toLocaleLowerCase("ru") : f.name)))].slice(0, 3).join(", ");
  return (
    <>
      <Bar back="/more" title={reg.name} sub={sub}>
        {board ? <Link className="p-ib" replace to={`/r/${reg.id}`} state={{ look }} aria-label="Показать списком"><Icon n="rows" /></Link>
          : reg.count > 0 && col && <Link className="p-ib" replace to={`/r/${reg.id}/board`} state={{ look }} aria-label="Показать доской"><Icon n="board" /></Link>}
        {!board && <button className="p-ib" onClick={() => setOpen("more")} aria-label="Действия с реестром" aria-haspopup="dialog"><Icon n="dots" /></button>}
        <button className="btn sm" onClick={() => setOpen("add")} aria-haspopup="dialog"><Icon n="plus" />Запись</button>
      </Bar>
      <main>
        {!reg.count ? (
          <Blank icon={["users", "globe", "card"].includes(reg.icon) ? reg.icon : "list"} title={em.title || "Записей пока нет"} text={em.text || "Добавьте запись, загрузите список или пришлите его Гермесу: «заведи записи из файла»."}>
            <button className="btn pri" aria-haspopup="dialog" onClick={() => setOpen("add")}>{em.add ? <><Icon n="plus" />{em.add.replace(/^\+ /, "")}</> : "Добавить запись"}</button><Link className="btn" to={`/r/${reg.id}/import`}>{em.import || "Импорт CSV"}</Link>
          </Blank>
        ) : (
          <>
            {reg.hermes && !reg.hermes.undone && <div className="p-note p-flt her" role="status"><i className="av">Г</i><span>{reg.hermes.summary}</span><button className="btn ghost sm" onClick={() => void ui.undo(reg.hermes!.group_id)}>Откатить</button></div>}
            {!board && <>
              {reg.views.length > 0 && <Tabs label="Вкладки реестра" value={String(view?.id || 0)} onPick={(v) => set({ view: Number(v), limit: PAGE })} items={[{ v: "0", label: "Все", n: reg.count }, ...reg.views.map((v) => ({ v: String(v.id), label: v.name, n: reg.view_counts[String(v.id)] || "0" }))]} />}
              <div className="p-srow">
                <label className="p-srch"><Icon n="search" /><input type="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={bySel || "Найти"} aria-label="Поиск по записям" value={look.q}
                  onChange={(e) => set({ q: e.target.value, limit: PAGE })} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                  {look.q && <button type="button" className="p-ib" aria-label="Очистить поиск" onPointerDown={(e) => e.preventDefault()} onClick={() => set({ q: "", limit: PAGE })}><Icon n="x" /></button>}</label>
                {(byTouch(reg).length > 0 || conds.length > 0) && <button className={"p-ib" + (conds.length || group ? " on" : "")} onClick={() => setOpen("filter")} aria-label={conds.length ? `Фильтр, условий: ${conds.length}` : "Фильтр"} aria-haspopup="dialog"><Icon n="filter" /></button>}
              </div>
            </>}
            {(cond || (board && (q || view))) && <div className="p-note p-flt"><span>{[board && view && `вкладка «${view.name}»`, board && q && `поиск «${q}»`, cond].filter(Boolean).join("; ")}</span><button className="btn ghost sm" onClick={() => (board ? reset() : set({ conds: [], limit: PAGE }))}>Сбросить</button></div>}
            {board ? (!col ? (
              <Blank icon="board" title="Доске нужно поле-список" text="Колонки строятся по полю «список-статус». Добавьте такое поле — и записи разложатся по колонкам."><Link className="btn pri" to={`/r/${reg.id}/fields`}>Поля реестра</Link></Blank>
            ) : list ? <Board reg={reg} list={list} today={today} look={look} set={set} /> : <Wait />)
              : list && !list.count ? <Blank icon="search" title="Ничего не нашлось" text="Под эти условия не подходит ни одна запись."><button className="btn" onClick={reset}>Показать все</button></Blank>
              : <Rows reg={reg} list={list} groups={groups} limit={look.limit} today={today} onMore={() => set({ limit: look.limit + NEXT })}
                row={(r, body) => <Link key={r.id} className="p-li" to={`/r/${reg.id}?rec=${r.id}`} data-id={r.id}>{body}</Link>} />}
            {reg.opts.note && <p className="p-lead p-all">{reg.opts.note}</p>}
          </>
        )}
      </main>

      {add}
      {open === "cols" && <PickSheet title="Колонки по полю" value={reg.board_field} onClose={shut} items={cols.map((f) => ({ v: f.id as number | null, label: f.name, note: (f.opts.values || []).map((o) => o.v).join(", ") }))}
        onPick={(v) => { void api.patchRegistry(reg.id, { opts: { board: { field_id: v } } }).catch(ui.fail); }} />}
      {open === "more" && <More reg={reg} view={view?.name} onView={() => { shut(); void acts.dropView(view!).then((ok) => { if (ok) set({ view: 0 }); }); }} onPick={() => { shut(); nav({ search: "?pick=1" }); }} onClose={shut} />}
      {open === "filter" && <Filter reg={reg} conds={conds} group={look.group} count={list?.count} set={(p) => set({ ...p, limit: PAGE })} onSave={() => setOpen("save")} onClose={shut} />}
      {open === "save" && <TextSheet title="Сохранить вкладкой" sub={cond} rows={1} button="Сохранить" placeholder="Например: на прогреве" onClose={shut}
        value={[view?.name, ...conds.map((c) => condValue(field(c.field_id)!, c, names.current))].filter(Boolean).join(", ").replace(/^./, (x) => x.toLocaleUpperCase("ru")).slice(0, 60)}
        onSave={async (name) => { const v = await acts.addView(name, [...(view?.filters || []), ...conds]); if (v) { set({ view: v.id, conds: [], limit: PAGE }); ui.toast(`Сохранил вкладку «${v.name}»`, { undoLast: true }); } return !!v; }} />}
    </>
  );
}

/** Строки списка по группам: сначала часть, остальное — по «Показать ещё». */
function Rows({ reg, list, groups, limit, today, row, onMore }: {
  reg: Registry; list?: RecordList; groups: { name: string; rows: RecordRow[] }[]; limit: number; today: string; row: (r: RecordRow, body: ReactNode) => ReactNode; onMore: () => void;
}) {
  if (!list) return <Wait />;
  let left = limit;
  const rest = list.rows.length - limit;
  return (
    <>
      {groups.map((g) => {
        const xs = g.rows.slice(0, Math.max(0, left));
        left -= xs.length;
        return xs.length > 0 && <section key={g.name}>{g.name && <h2 className="p-gh">{g.name}<span className="r2">{g.rows.length}</span></h2>}{xs.map((r) => row(r, <RecBody reg={reg} r={r} titles={list.titles} today={today} />))}</section>;
      })}
      {rest > 0 && <button className="p-more" onClick={onMore}>Показать ещё {Math.min(rest, NEXT)}</button>}
    </>
  );
}

/** «Новая запись»: что известно из отбора и вкладки, уже подставлено. */
function NewRecord({ reg, conds, titles, onClose }: { reg: Registry; conds: FilterCond[]; titles: Record<string, string>; onClose: () => void }) {
  const preset = Object.fromEntries(conds.flatMap((c) => {
    const f = reg.fields.find((x) => x.id === c.field_id);
    if (f?.kind === "flag") return c.op === "true" ? [[f.id, true]] : [];
    return f && (f.kind === "status" || isLink(f)) && c.op === "eq" && !Array.isArray(c.value) ? [[f.id, draft(f, c.value as Value, titles)]] : [];
  }));
  return <RecSheet reg={reg} fields={reg.fields.filter((f) => !f.opts.auto && !f.opts.sys)} title="Новая запись" preset={preset} onClose={onClose}
    extra={!reg.pay && <Link className="btn ghost wide" to={`/r/${reg.id}/import`}>Загрузить из CSV</Link>} />;
}

/** Действия с реестром. */
function More({ reg, view, onView, onPick, onClose }: { reg: Registry; view?: string; onView: () => void; onPick: () => void; onClose: () => void }) {
  const bulk = reg.fields.filter((f) => f.kind === "status" || f.kind === "tasklink").slice(0, 2).map((f) => f.name.toLocaleLowerCase("ru"));
  const body = (icon: string, label: string, note: string) => <><Icon n={icon} /><span className="p-x"><b>{label}</b><small>{note}</small></span><Icon n="right" /></>;
  return (
    <Sheet title={reg.name} sub={recs(reg.count)} onClose={onClose}>
      {reg.count > 0 && <button className="p-li ic" onClick={onPick}>{body("rows", "Выбрать несколько", bulk.length ? `${bulk.join(", ")}, удаление — сразу всем` : "удалить сразу несколько")}</button>}
      {!reg.pay && <Link className="p-li ic" to={`/r/${reg.id}/import`}>{body("copy", "Импорт CSV", "файл или вставленный список")}</Link>}
      <Link className="p-li ic" to={`/r/${reg.id}/fields`}>{body("settings", "Поля реестра", "порядок, типы, удаление")}</Link>
      {(reg.articles || []).map((a) => <Link key={a.id} className="p-li ic" to={`/kb/${a.id}`}>{body("kb", a.title, "статья справочника")}</Link>)}
      {view && <button className="p-li ic" onClick={onView}><Icon n="x" /><span className="p-x"><b>Убрать вкладку «{view}»</b><small>записи останутся</small></span></button>}
    </Sheet>
  );
}

/** Отбор касанием. Меняется сразу: под шторкой уже новый список, на кнопке — сколько нашлось. */
function Filter({ reg, conds, group, count, set, onSave, onClose }: {
  reg: Registry; conds: FilterCond[]; group: number | null; count?: number; set: (p: { conds?: FilterCond[]; group?: number | null }) => void; onSave: () => void; onClose: () => void;
}) {
  const [all] = useData(() => api.records(reg.id, {}), [reg.id]);
  const [link, setLink] = useState<RegField | null>(null);
  const of = (f: RegField) => conds.find((c) => c.field_id === f.id);
  const put = (f: RegField, c: Omit<FilterCond, "field_id"> | null) => set({ conds: [...conds.filter((x) => x.field_id !== f.id), ...(c ? [{ field_id: f.id, ...c }] : [])] });
  const fields = byTouch(reg), wide = fields.filter((f) => f.kind === "status"), half = fields.filter((f) => f.kind !== "status");
  const vals = (c?: FilterCond): string[] => (c?.op !== "eq" ? [] : Array.isArray(c.value) ? c.value.map(String) : [String(c.value)]);
  const flip = (f: RegField, v: string) => { const xs = vals(of(f)), n = xs.includes(v) ? xs.filter((x) => x !== v) : [...xs, v]; put(f, n.length ? { op: "eq", value: n.length > 1 ? n : n[0] } : null); };
  // значения связей — те, что встречаются в записях, со счётом
  const used = (f: RegField) => {
    const m = new Map<string, { label: string; n: number }>();
    for (const r of all?.rows || []) {
      const v = r.data[String(f.id)];
      if (v == null || v === "") continue;
      const k = JSON.stringify(v), x = m.get(k);
      if (x) x.n++; else m.set(k, { label: show(f, v, all!.titles), n: 1 });
    }
    return [...m].map(([v, x]) => ({ v, label: x.label, note: recs(x.n) })).sort((a, b) => a.label.localeCompare(b.label, "ru", { numeric: true }));
  };
  const linkKey = (c?: FilterCond) => (!c ? "" : c.op === "eq" ? JSON.stringify(c.value) : c.op);
  const box = (f: RegField) => {
    const c = of(f);
    if (f.kind === "flag") return <Choice key={f.id} label={f.name} value={c?.op || ""} onPick={(v) => put(f, v ? { op: v } : null)} items={[{ v: "", label: "любой" }, { v: "true", label: "да" }, { v: "false", label: "нет" }]} />;
    if (isDate(f)) return <Choice key={f.id} label={f.name} value={dayKey(c)} items={DAYS} onPick={(v) => put(f, !v ? null : v.startsWith("within:") ? { op: "within", value: Number(v.slice(7)) } : { op: v })} />;
    const text = c ? condValue(f, c, all?.titles || {}) : "любой";
    return <div key={f.id} className="field"><span aria-hidden="true">{f.name}</span><button type="button" className="inp p-slc" aria-haspopup="dialog" aria-label={`${f.name}: ${text}`} onClick={() => setLink(f)}><span>{text}</span><Icon n="chev" /></button></div>;
  };
  const pairs: RegField[][] = [];
  half.forEach((f, i) => (i % 2 ? pairs[pairs.length - 1].push(f) : pairs.push([f])));
  const groupable = reg.fields.filter((f) => (f.kind === "status" || isLink(f) || f.kind === "flag") && !f.opts.sys);
  return (
    <Sheet title="Фильтр" onClose={onClose}>
      <div className="p-pad">
        {wide.map((f) => {
          const on = vals(of(f)), none = of(f)?.op === "empty";
          return (
            <div key={f.id} className="field"><span id={`flt-${f.id}`}>{f.name}</span>
              <div className="p-chips" role="group" aria-labelledby={`flt-${f.id}`}>
                {(f.opts.values || []).map((o) => <button key={o.v} type="button" className={"chip" + (on.includes(o.v) ? " sel" : " plain")} aria-pressed={on.includes(o.v)} onClick={() => flip(f, o.v)}>{o.v}</button>)}
                {!f.required && <button type="button" className={"chip" + (none ? " sel" : " plain")} aria-pressed={none} onClick={() => put(f, none ? null : { op: "empty" })}>без значения</button>}
              </div></div>
          );
        })}
        {pairs.map((p) => (p.length === 2 ? <div key={p[0].id} className="p-f2">{p.map(box)}</div> : box(p[0])))}
        {groupable.length > 0 && <Choice<number | null> label="Группировать" value={group} onPick={(v) => set({ group: v })} items={[{ v: null, label: "нет" }, ...groupable.map((f) => ({ v: f.id as number | null, label: f.name }))]} />}
        <button className="btn pri wide p-go" onClick={onClose}>{count ? `Показать ${count}` : count === 0 ? "Ничего не нашлось" : "Показать"}</button>
        <div className="p-btns eq p-gap2"><button className="btn" disabled={!conds.length && group === null} onClick={() => { set({ conds: [], group: null }); onClose(); }}>Сбросить</button><button className="btn" disabled={!conds.length} onClick={onSave}>Сохранить вкладкой</button></div>
      </div>
      {link && <FindSheet title={link.name} value={linkKey(of(link))} items={all ? used(link) : null} none="Ни у одной записи не заполнено." onClose={() => setLink(null)}
        top={[{ v: "", label: "любой" }, ...(link.required ? [] : [{ v: "empty", label: "без значения" }])]} onPick={(v) => put(link, !v ? null : v === "empty" ? { op: "empty" } : { op: "eq", value: JSON.parse(v) })} />}
    </Sheet>
  );
}

/** Доска: колонки листаются вбок, карточку переносят кнопкой — перетаскивание спорило бы с прокруткой. */
function Board({ reg, list, today, look, set }: { reg: Registry; list: RecordList; today: string; look: Look; set: (p: Partial<Look>) => void }) {
  const { f, cols, at, move } = useBoard(reg, list);
  const [card, setCard] = useState<RecordRow | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (box.current) box.current.scrollLeft = look.x; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div ref={box} className="p-brd" role="group" aria-label="Доска, листается вбок" onScroll={(e) => { look.x = e.currentTarget.scrollLeft; }}>
        {cols.map((c) => {
          const n = look.more[c.v] || FIRST, name = c.v || "без значения";
          return (
            <section key={c.v} aria-label={`${name}, ${c.rows.length}`} data-col={c.v || "—"}><h2>{name}<span>{c.rows.length}</span></h2>
              {c.rows.slice(0, n).map((r) => {
                const note = recVals(reg, r, list.titles, today, [f.id]).join(" · ");
                return <div key={r.id} className="p-card" data-id={r.id}><Link to={`/r/${reg.id}?rec=${r.id}`}><b>{r.title}</b>{note && <small>{note}</small>}</Link><button className="p-ib" aria-label={`Перенести ${r.title} в другую колонку`} aria-haspopup="dialog" onClick={() => setCard(r)}><Icon n="carry" /></button></div>;
              })}
              {c.rows.length > n && <button className="p-more" onClick={() => set({ more: { ...look.more, [c.v]: n + STEP } })}>Ещё {c.rows.length - n}</button>}
              {!c.rows.length && <p className="p-none">Пусто</p>}
            </section>
          );
        })}
      </div>
      <p className="p-lead">Листайте вбок. Стрелка на карточке переносит её в другую колонку.</p>
      {card && <PickSheet title="Перенести в колонку" sub={card.title} value={at(card)} items={cols.map((c) => ({ v: c.v, label: c.v || "без значения" }))} onPick={(v) => void move(card, v)} onClose={() => setCard(null)} />}
    </>
  );
}
