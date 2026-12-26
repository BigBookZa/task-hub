// Реестр: таблица (или список оплат) с карточкой справа, доска по полю-списку, поля.
// Вкладки — сохранённые фильтры со счётчиками, «+ Фильтр», быстрые фильтры по спискам, поиск, групповые действия.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, type FilterCond, type RecordList, type RegField, type Registry as Reg, type RegView, type Reminder } from "../api";
import { BalanceRows, BalCell, bmoney, CheckBtn } from "../components/Balances";
import { Board } from "../components/reg/Board";
import { Fields } from "../components/reg/Fields";
import { ImportDialog } from "../components/reg/ImportDialog";
import { RecordCardPanel } from "../components/reg/RecordCard";
import { columns, RegTable } from "../components/reg/RegTable";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { ArticleChips } from "../components/kb";
import { Dialog, Empty, useData, useOutside, useUi } from "../components/ui";
import { DOT, initials, isRem, leftWords, money, REPEAT_RU, dayRu } from "../reg";
import { plural, shortDay } from "../util";

type Mode = "table" | "board" | "fields";
type PayView = "all" | "bal";

const OPS: Record<string, [string, string][]> = {
  text: [["contains", "содержит"], ["eq", "равно"], ["empty", "пусто"], ["filled", "заполнено"]],
  number: [["eq", "равно"], ["gt", "больше"], ["lt", "меньше"], ["empty", "пусто"], ["filled", "заполнено"]],
  date: [["within", "в ближайшие N дней"], ["overdue", "просрочено"], ["empty", "пусто"], ["filled", "заполнено"]],
  status: [["eq", "равно"], ["ne", "не равно"], ["empty", "пусто"], ["filled", "заполнено"]],
  flag: [["true", "да"], ["false", "нет"]],
  link: [["empty", "пусто"], ["filled", "заполнено"]],
};
const opsOf = (f: RegField) => OPS[{ money: "number", url: "text", reminder: "date", ref: "link", tasklink: "link" }[f.kind as string] || f.kind];
const NO_VALUE = new Set(["empty", "filled", "true", "false", "overdue"]);

function condText(reg: Reg, c: FilterCond) {
  const f = reg.fields.find((x) => x.id === c.field_id);
  if (!f) return "?";
  const op = opsOf(f).find(([k]) => k === c.op)?.[1] || c.op;
  if (NO_VALUE.has(c.op)) return `${f.name}: ${op}`;
  if (c.op === "within") return `${f.name}: ≤ ${c.value} дн.`;
  return `${f.name} ${c.op === "eq" ? "=" : c.op === "ne" ? "≠" : op} ${c.value}`;
}

/** Действия с реестром и отмеченными записями: значение всем сразу, удаление, вкладки, удаление реестра. */
export function useRegActs() {
  const ui = useUi();
  const recs = (n: number) => `${n} ${plural(n, "запись", "записи", "записей")}`;
  const run = async <T,>(f: () => Promise<T>, said?: (x: T) => string): Promise<T | null> => {
    try { const x = await f(); if (said) ui.toast(said(x), { undoLast: true }); return x; } catch (e) { ui.fail(e); return null; }
  };
  return (reg: Reg) => ({
    bulk: async (f: RegField, ids: number[], value: string) =>
      !!(await run(() => api.bulkRecords(reg.id, ids, { [f.id]: value }), (r) => `Изменено ${recs(r.updated)}: ${f.name.toLowerCase()} — ${value || "пусто"}`)),
    remove: async (ids: number[]) => !!(await run(() => api.deleteRecords(ids), () => `Удалено ${recs(ids.length)}`)),
    addView: (name: string, filters: FilterCond[]) => run(() => api.createView(reg.id, name, filters)),
    dropView: async (v: RegView) => !!(await run(() => api.deleteView(v.id), () => `Вкладка «${v.name}» убрана`)),
    dropReg: async () => !!(await run(() => api.deleteRegistry(reg.id), () => `Реестр «${reg.name}» удалён`)),
    /** Что уйдёт вместе с реестром. */
    goes: `Удалятся ${recs(reg.count)}, поля и вкладки${reg.incoming.length ? ` и поле-ссылка в «${reg.incoming.map((b) => b.registry).join("», «")}»` : ""}. «Отменить» или журнал вернут всё.`,
  });
}

/** «+ Фильтр»: поле, условие, значение — применить сейчас или сохранить вкладкой. */
function FilterPop({ reg, onApply, onClose }: { reg: Reg; onApply: (c: FilterCond, save?: string) => void; onClose: () => void }) {
  const ref = useOutside(true, onClose);
  const [fid, setFid] = useState(reg.fields[0]?.id);
  const f = reg.fields.find((x) => x.id === fid)!;
  const [op, setOp] = useState(opsOf(f)[0][0]);
  const [val, setVal] = useState("");
  const [name, setName] = useState("");
  useEffect(() => { setOp(opsOf(f)[0][0]); setVal(f.kind === "status" ? f.opts.values?.[0]?.v || "" : ""); }, [f]);
  const cond = (): FilterCond => ({ field_id: fid, op, value: NO_VALUE.has(op) ? undefined : op === "within" ? +val || 0 : val });
  const ok = NO_VALUE.has(op) || val !== "";
  return (
    <div className="pop fpop" ref={ref} role="dialog" aria-label="Фильтр">
      <div className="fg3">
        <select className="inp" aria-label="Поле" value={fid} onChange={(e) => setFid(+e.target.value)}>
          {reg.fields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select className="inp" aria-label="Условие" value={op} onChange={(e) => setOp(e.target.value)}>
          {opsOf(f).map(([k, ru]) => <option key={k} value={k}>{ru}</option>)}</select>
        {!NO_VALUE.has(op) && (f.kind === "status" ? (
          <select className="inp" aria-label="Значение" value={val} onChange={(e) => setVal(e.target.value)}>
            {(f.opts.values || []).map((o) => <option key={o.v}>{o.v}</option>)}</select>
        ) : <input className="inp" aria-label="Значение" value={val} placeholder={op === "within" ? "дней" : "значение"} autoFocus
          inputMode={op === "within" || ["number", "money"].includes(f.kind) ? "decimal" : undefined}
          onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ok && onApply(cond())} />)}
      </div>
      <div className="row-btns">
        <button className="btn sm pri" disabled={!ok} onClick={() => onApply(cond())}>Применить</button>
        <input className="inp sm" placeholder="Название вкладки" aria-label="Название вкладки" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn sm" disabled={!ok || !name.trim()} onClick={() => onApply(cond(), name.trim())}>Сохранить вкладкой</button>
      </div>
    </div>
  );
}

const rub = (n: number) => <>{(money(n) || "0").replace(/\u00a0₽$/, "")} <span>₽</span></>;

/** Плитки: у оплат — в месяц, следующий платёж, за 7 дней и «Ниже порога»; у реестра с плитками — по значениям списка. */
function Tiles({ reg, today, onPick, onFilter, onLow }: {
  reg: Reg; today: string; onPick: (id: number) => void; onFilter: (c: FilterCond) => void; onLow: () => void;
}) {
  const s = reg.summary;
  if (!s) return null;
  if (s.kind === "pay") {
    const w = s.week;
    const low = s.low && s.low.followed > 0 ? s.low : null;
    return (
      <div className={"rtiles " + (low ? "t4" : "t3")}>
        <div className="tile"><small>В месяц на всё</small><b className="num">{rub(s.month)}</b><em>подписки и платежи</em></div>
        {s.next ? (
          <button className={"tile" + (s.next.days <= 3 ? " due" : "")} onClick={() => onPick(s.next!.record_id)}>
            <small>Следующий платёж</small><b className="num">{rub(s.next.amount)}</b>
            <em>{s.next.title} · {shortDay(s.next.date)}{s.next.days <= 7 ? `, ${leftWords(s.next.date, today)}` : ""}</em></button>
        ) : <div className="tile"><small>Следующий платёж</small><b className="num">—</b><em>дат нет</em></div>}
        <div className="tile"><small>Оплатить за 7 дней</small><b className="num">{rub(w.amount)}</b>
          <em>{w.count ? `${w.count} ${plural(w.count, "платёж", "платежа", "платежей")}` : "платежей нет"}</em></div>
        {low && (
          <button className={"tile" + (low.count ? " low" : "")} onClick={onLow} aria-label={`Ниже порога: ${low.count}`}>
            <small>Ниже порога</small><b className="num">{low.count} <span>{plural(low.count, "сервис", "сервиса", "сервисов")}</span></b>
            <em>{low.first ? `${low.first.title} · ${bmoney(low.first.balance, low.first.unit === "₽" ? "" : low.first.unit)} из ${bmoney(low.first.threshold, low.first.unit)}`
              : `все ${low.followed} в норме`}</em></button>
        )}
      </div>
    );
  }
  const total = s.total || 1;
  return (
    <div className="rtiles" style={{ gridTemplateColumns: `repeat(${s.tiles.length + (s.free ? 1 : 0)},minmax(0,1fr))` }}>
      {s.tiles.map((t, i) => (
        <button key={t.label} className="tile" onClick={() => onFilter({ field_id: s.field_id, op: "eq", value: t.label })}>
          <small><i className="dot" style={{ background: DOT[t.color] }} />{t.label}</small>
          <b className="num">{t.count}{i === 0 && <span> из {s.total}</span>}</b>
          {i === 0 && <div className="bar">{s.tiles.map((x) => <i key={x.label} style={{ width: `${(x.count / total) * 100}%`, background: DOT[x.color] }} />)}</div>}
        </button>
      ))}
      {s.free && <div className="tile"><small>{s.free.label}</small><b className="num">{s.free.count}</b></div>}
    </div>
  );
}

const addDaysIso = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Вкладки «Все» и «Балансы» над плитками «Оплат». */
function PayTabs({ reg, list, view, setView }: { reg: Reg; list: RecordList | undefined | null; view: PayView; setView: (v: PayView) => void }) {
  const nb = Object.keys(list?.balances || {}).length;
  if (!nb && view === "all") return null;
  return (
    <div className="paytabs" role="tablist" aria-label="Вид оплат">
      <button role="tab" aria-selected={view === "all"} className={view === "all" ? "on" : ""} onClick={() => setView("all")}>Все <span>{reg.count}</span></button>
      <button role="tab" aria-selected={view === "bal"} className={view === "bal" ? "on" : ""} onClick={() => setView("bal")}>Балансы <span>{nb}</span></button>
    </div>
  );
}

/** Оплаты: сервис с подписью, сумма и период, следующий платёж, баланс, «Оплачено» или «Проверить». */
function PayList({ reg, list, sel, onSel, today, view }: { reg: Reg; list: RecordList; sel: number | null; onSel: (id: number) => void; today: string; view: PayView }) {
  const ui = useUi();
  const title = reg.fields[0];
  const subF = reg.fields.find((f) => f.opts.sub);
  const mf = reg.fields.find((f) => f.id === reg.pay!.money);
  const rf = reg.fields.find((f) => f.id === reg.pay!.reminder)!;
  const paid = async (id: number) => {
    try {
      const c = await api.paid(id);
      const nd = (c.data[String(rf.id)] as Reminder | undefined)?.date;
      ui.toast(`Оплачено: «${c.title}»${nd ? `, следующий ${dayRu(nd, today)}` : ""}`, { undoLast: true });
    } catch (e) { ui.fail(e); }
  };
  const bals = list.balances || {};
  if (view === "bal") {
    // ниже порога и с ошибкой — сверху, дальше в порядке реестра
    const items = list.rows.filter((r) => bals[String(r.id)]).map((r) => ({ ...bals[String(r.id)], title: r.title }))
      .sort((a, b) => Number(b.low || b.state === "ошибка проверки") - Number(a.low || a.state === "ошибка проверки"));
    if (!items.length) return <div className="scroll fill"><Empty sm icon="card" title="Балансов пока нет" text="Откройте сервис и нажмите «Следить за балансом» — Task Hub будет проверять баланс раз в час." /></div>;
    return <BalanceRows items={items} sel={sel} onSel={onSel} today={today} initials={initials} />;
  }
  return (<>
    <div className="svc hd"><span /><span>{title.name}</span><span className="r">Сумма · период</span><span>{rf.name}</span><span>Баланс</span><span /></div>
    <div className="list-w">
      {list.rows.map((r) => {
        const rem = r.data[String(rf.id)];
        const rv = isRem(rem) ? rem : null;
        const due = rv?.date && (rv.date <= addDaysIso(today, rv.remind));
        const b = bals[String(r.id)];
        const amount = mf ? money(r.data[String(mf.id)]) : "";
        const balOnly = !!b && !rv?.date && !amount;  // сервис только с балансом: ни суммы, ни даты
        return (
          <div key={r.id} className={"svc" + (sel === r.id ? " sel" : "")} onClick={() => onSel(r.id)} data-id={r.id}>
            {reg.opts.avatars ? <span className="lg">{initials(r.title)}</span> : <span />}
            <span className="n"><b>{r.title}</b>{subF && r.data[String(subF.id)] ? <small>{String(r.data[String(subF.id)])}</small> : null}</span>
            {balOnly ? <span className="r dash">—</span>
              : <span className="r num">{amount}<small>{rv ? (rv.repeat === "none" ? "разово" : REPEAT_RU[rv.repeat]) : ""}</small></span>}
            <span className={"num" + (due ? " due-t" : "")}>{rv?.date ? `${dayRu(rv.date, today)}${rv.date <= addDaysIso(today, 14) ? ` · ${leftWords(rv.date, today)}` : ""}`
              : balOnly ? <span className="dash">—</span> : <span className="muted">дата не задана</span>}</span>
            <BalCell x={b} />
            <span className="r">{balOnly ? <CheckBtn x={b} />
              : <button className={"btn sm" + (due ? " teal" : "")} onClick={(e) => { e.stopPropagation(); void paid(r.id); }}>Оплачено</button>}</span>
          </div>
        );
      })}
    </div>
  </>);
}

export default function RegistryPage({ mode }: { mode: Mode }) {
  const { id: idp } = useParams();
  const id = Number(idp);
  const nav = useNavigate();
  const ui = useUi();
  const [search, setSearch] = useSearchParams();
  const recParam = search.get("rec"), newParam = search.get("new");
  const actsOf = useRegActs();
  const [reg, , regErr] = useData(() => api.registry(id), [id]);
  const [counts] = useData(api.counts);
  const today = counts?.today || new Date().toISOString().slice(0, 10);
  const [view, setView] = useState(0);
  const [q, setQ] = useState("");
  const [qq, setQq] = useState("");
  const [sort, setSort] = useState<number | null>(null);
  const [desc, setDesc] = useState(false);
  const [quick, setQuick] = useState<Record<number, string>>({});
  const [extra, setExtra] = useState<FilterCond[]>([]);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [sel, setSelState] = useState<number | "new" | null>(recParam ? Number(recParam) : null);
  const [cardOpen, setCardOpen] = useState<boolean | null>(null);
  const [pop, setPop] = useState(false);
  const [imp, setImp] = useState(false);
  const [bulk, setBulk] = useState<RegField | null>(null);
  const [delReg, setDelReg] = useState(false);
  const [payView, setPayView] = useState<PayView>("all");
  useEffect(() => { const t = window.setTimeout(() => setQq(q), 200); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => { setView(0); setQuick({}); setExtra([]); setChecked(new Set()); setSort(null); setQ(""); setCardOpen(null); setPayView("all"); }, [id]);
  useEffect(() => {
    if (newParam) { setSelState("new"); setCardOpen(true); return; }
    if (recParam) { setSelState(Number(recParam)); setCardOpen(true); } else setSelState((s) => (s === "new" ? s : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recParam, newParam, id]);
  const filters = useMemo(() => [...extra, ...Object.entries(quick).filter(([, v]) => v).map(([k, v]) => ({ field_id: +k, op: "eq", value: v }))], [extra, quick]);
  const [list] = useData(() => (mode === "fields" ? Promise.resolve(null) : api.records(id, { view: view || undefined, q: qq, sort: sort ?? undefined, desc, filters })),
    [id, mode, view, qq, sort, desc, JSON.stringify(filters)]);
  const setSel = (r: number | "new" | null) => {
    setSelState(r);
    if (typeof r === "number") { setCardOpen(true); setSearch({ rec: String(r) }, { replace: true }); } else setSearch({}, { replace: true });
  };

  if (regErr) return <Shell aside="none"><Empty icon="list" title="Реестр не найден" text="Его могли удалить — откат в журнале вернёт."><Link className="btn" to="/registries/new">Реестры</Link></Empty></Shell>;
  if (!reg || reg.id !== id) return <Shell fold hermes={{ scope: `registry:${id}`, loading: true }}><div className="fill" /></Shell>;

  const statusFields = reg.fields.filter((f) => f.kind === "status" && f.in_table).slice(0, 3);
  const narrow = columns(reg).length <= 7 || !!reg.pay;
  const showCard = mode === "table" && (cardOpen ?? narrow);
  const addNew = () => { setCardOpen(true); setSelState("new"); };
  const acts = actsOf(reg);
  const emptyReg = reg.count === 0;
  const one = reg.fields[0];
  const head = (
    <div className="top">
      {mode === "fields" ? (<>
        <div className="crumbs"><Link to={`/r/${reg.id}`}>{reg.name}</Link>›</div><h1>Поля</h1>
        <span className="sub">{reg.fields.length} {plural(reg.fields.length, "поле", "поля", "полей")} · {reg.count} {plural(reg.count, "запись", "записи", "записей")}</span>
        <span className="sp" />
        <button className="btn ghost danger" onClick={() => setDelReg(true)}>Удалить реестр</button>
        <Link className="btn" to={`/r/${reg.id}`}>К таблице</Link>
      </>) : (<>
        <h1>{reg.name}</h1>
        {!emptyReg && <span className="sub">{reg.count} {plural(reg.count, "запись", "записи", "записей")}
          {mode === "board" && reg.board_field ? ` · колонки по полю «${reg.fields.find((f) => f.id === reg.board_field)!.name}»` : ""}
          {mode === "table" && reg.pay ? (reg.summary?.kind === "pay" && reg.summary.low?.followed ? ` · ${reg.summary.low.followed} с балансом`
            : ` · «${reg.fields.find((f) => f.id === reg.pay!.reminder)!.name}» — поле «дата с напоминанием»`) : ""}</span>}
        <span className="sp" />
        {!emptyReg && reg.board_field && !reg.pay && (
          <span className="seg" role="tablist" aria-label="Вид">
            <button role="tab" aria-selected={mode === "table"} className={mode === "table" ? "on" : ""} onClick={() => nav(`/r/${reg.id}`)}>Таблица</button>
            <button role="tab" aria-selected={mode === "board"} className={mode === "board" ? "on" : ""} onClick={() => nav(`/r/${reg.id}/board`)}>Доска</button>
          </span>
        )}
        <Link className="btn" to={`/r/${reg.id}/fields`}>Поля</Link>
        {!reg.pay && <button className="btn" onClick={() => setImp(true)}>{reg.opts.empty?.import || (one?.unique ? "Импорт" : "Импорт CSV")}</button>}
        <button className="btn pri" onClick={() => {
          if (mode !== "table") { nav(`/r/${reg.id}?new=1`); return; }
          addNew();
        }}>+ Запись</button>
      </>)}
    </div>
  );

  let body: React.ReactNode;
  if (mode === "fields") body = <Fields reg={reg} />;
  else if (emptyReg) {
    const em = reg.opts.empty || {};
    body = (
      <div className="scroll fill"><Empty icon={reg.icon === "users" ? "users" : reg.icon === "card" ? "card" : reg.icon === "globe" ? "globe" : "list"}
        title={em.title || `В реестре «${reg.name}» пока нет записей`}
        text={em.text || `Поля уже есть: ${reg.fields.slice(0, 6).map((f) => f.name.toLowerCase()).join(", ")}. Добавьте запись, загрузите список или скажите Гермесу «заведи записи из файла».`}>
        {!reg.pay && <button className="btn pri" onClick={() => setImp(true)}>{em.import || "Импорт CSV"}</button>}
        <button className={"btn" + (reg.pay ? " pri" : "")} onClick={addNew}>{em.add || `+ ${one?.name || "Запись"}`}</button>
      </Empty></div>
    );
  } else {
    const tabs = (
      <div className="tabs vtabs" role="tablist">
        <button role="tab" aria-selected={view === 0} className={view === 0 ? "on" : ""} onClick={() => setView(0)}>Все<span>{reg.count}</span></button>
        {reg.views.map((v) => (
          <span key={v.id} className={"vt" + (view === v.id ? " on" : "")}>
            <button role="tab" aria-selected={view === v.id} className={view === v.id ? "on" : ""} onClick={() => setView(v.id)}>
              {v.name}<span>{reg.view_counts[String(v.id)] ?? 0}</span></button>
            {view === v.id && <button className="vx" title={`Убрать вкладку «${v.name}» (записи останутся)`} aria-label={`Убрать вкладку «${v.name}»`}
              onClick={async () => { if (await acts.dropView(v)) setView(0); }}><Icon n="x" size={12} /></button>}
          </span>
        ))}
        <span className="fpw">
          <button className="addf" onClick={() => setPop(!pop)} aria-expanded={pop}>+ Фильтр</button>
          {pop && <FilterPop reg={reg} onClose={() => setPop(false)} onApply={async (c, save) => {
            setPop(false);
            if (save) {
              const v = await acts.addView(save, [...extra, c]);
              if (v) { setExtra([]); setView(v.id); }
            } else setExtra([...extra, c]);
          }} />}
        </span>
        <span className="vkb"><ArticleChips items={reg.articles || []} target="registry" targetId={reg.id} compact /></span>
      </div>
    );
    const tools = (
      <div className="toolbar">
        {statusFields.map((f) => (
          <label key={f.id} className="filter">{f.name}:
            <select value={quick[f.id] || ""} onChange={(e) => setQuick({ ...quick, [f.id]: e.target.value })}>
              <option value="">все</option>
              {(f.opts.values || []).map((o) => <option key={o.v} value={o.v}>{o.v}</option>)}
            </select></label>
        ))}
        {mode === "board" && (
          <label className="filter">Колонки по:
            <select value={reg.board_field || ""} onChange={(e) => api.patchRegistry(reg.id, { opts: { board: { field_id: +e.target.value } } }).catch(ui.fail)}>
              {reg.fields.filter((f) => f.kind === "status").map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select></label>
        )}
        <label className="search sm"><Icon n="search" /><input value={q} placeholder="Поиск по всем полям" aria-label="Поиск по записям" onChange={(e) => setQ(e.target.value)} /></label>
        {extra.map((c, i) => <button key={i} className="chip acc" onClick={() => setExtra(extra.filter((_, j) => j !== i))} title="Убрать условие">{condText(reg, c)} ×</button>)}
        <span className="sp" />
        {list && (filters.length > 0 || qq || view > 0) && <span className="muted sm">найдено {list.count}</span>}
        {checked.size > 0 && mode === "table" && (<>
          <span className="muted sm">выбрано {checked.size}</span>
          {reg.fields.filter((f) => f.kind === "status" || f.kind === "tasklink").slice(0, 2).map((f) => (
            <button key={f.id} className="btn sm" onClick={() => setBulk(f)}>{f.kind === "status" ? `Сменить «${f.name.toLowerCase()}»` : `В ${f.name.toLowerCase()}`}</button>
          ))}
          <button className="btn sm danger" onClick={async () => { if (await acts.remove([...checked])) setChecked(new Set()); }}>Удалить</button>
          <button className="btn sm ghost" onClick={() => setChecked(new Set())}>Снять выбор</button>
        </>)}
      </div>
    );
    const hermes = reg.hermes && !reg.hermes.undone && (
      <div className="herm" role="status"><i className="av sm">Г</i><span>{reg.hermes.summary}</span>
        <span className="a"><button className="btn sm" onClick={() => ui.undo(reg.hermes!.group_id)}>Откатить</button></span></div>
    );
    let content: React.ReactNode = <div className="fill" />;
    if (list) {
      if (list.count === 0) {
        content = <div className="scroll fill"><Empty sm icon="search" title="Ничего не нашлось" text="Под эти условия не подходит ни одна запись.">
          <button className="btn" onClick={() => { setExtra([]); setQuick({}); setQ(""); setView(0); }}>Сбросить фильтры</button></Empty></div>;
      } else if (mode === "board") {
        content = reg.board_field ? <Board reg={reg} list={list} today={today} /> : null;
      } else if (reg.pay && reg.opts.avatars) {
        content = <PayList reg={reg} list={list} sel={typeof sel === "number" ? sel : null} onSel={setSel} today={today} view={payView} />;
      } else {
        content = <RegTable reg={reg} list={list} sel={typeof sel === "number" ? sel : null} onSel={setSel} checked={checked} setChecked={setChecked}
          sort={sort} desc={desc} today={today} onAddField={() => nav(`/r/${reg.id}/fields`)}
          onSort={(f) => { if (sort === f) { if (desc) { setSort(null); setDesc(false); } else setDesc(true); } else { setSort(f); setDesc(false); } }} />;
      }
    }
    body = (
      <div className="fill">
        {mode === "board" && !reg.board_field ? (
          <div className="scroll fill"><Empty icon="board" title="Доске нужно поле-список" text="Колонки строятся по полю типа «список-статус». Добавьте такое поле — например, «Статус» со значениями «подготовка, готов, прогрев, постинг» — и записи разложатся по колонкам.">
            <Link className="btn pri" to={`/r/${reg.id}/fields`}>Добавить поле-список</Link><Link className="btn" to={`/r/${reg.id}`}>Таблица</Link></Empty></div>
        ) : (<>
          {hermes}
          {mode === "table" && reg.pay && reg.opts.avatars && <PayTabs reg={reg} list={list} view={payView} setView={setPayView} />}
          {mode === "table" && <Tiles reg={reg} today={today} onPick={(r) => setSel(r)} onLow={() => setPayView("bal")}
            onFilter={(c) => setExtra([...extra.filter((x) => x.field_id !== c.field_id), c])} />}
          {!(reg.pay && reg.opts.avatars) && tabs}
          {!(reg.pay && reg.opts.avatars) && tools}
          {content}
        </>)}
        {reg.opts.note && <div className="note-safe"><Icon n="lock" />{reg.opts.note}</div>}
        {mode === "board" && reg.board_field && !reg.opts.note && <div className="note-safe">Перетащите карточку в другую колонку — поменяется «{reg.fields.find((f) => f.id === reg.board_field)!.name}».</div>}
      </div>
    );
  }

  const side = showCard ? (
    <RecordCardPanel reg={reg} recId={sel} today={today} onClose={() => { setCardOpen(false); setSel(null); }} onSel={(r) => setSel(r)} />
  ) : undefined;
  return (
    <Shell side={side} fold hermes={{ scope: `registry:${reg.id}` }}>
      {head}
      {body}
      {imp && <ImportDialog reg={reg} onClose={() => setImp(false)} startPaste={!!reg.opts.empty?.paste} />}
      {bulk && <BulkDialog reg={reg} f={bulk} ids={[...checked]} onClose={(ok) => { setBulk(null); if (ok) setChecked(new Set()); }} />}
      {delReg && (
        <Dialog title={`Удалить реестр «${reg.name}»?`} onClose={() => setDelReg(false)}
          foot={<><button className="btn" onClick={() => setDelReg(false)}>Не удалять</button>
            <button className="btn pri" onClick={async () => { if (await acts.dropReg()) nav("/registries/new"); }}>Удалить</button></>}>
          <p>{acts.goes}</p>
        </Dialog>
      )}
    </Shell>
  );
}

function BulkDialog({ reg, f, ids, onClose }: { reg: Reg; f: RegField; ids: number[]; onClose: (ok: boolean) => void }) {
  const acts = useRegActs()(reg);
  const [v, setV] = useState(f.kind === "status" ? f.opts.values?.[0]?.v || "" : "");
  const [chains] = useData(() => (f.kind === "tasklink" ? api.chains() : Promise.resolve([])), [f.id]);
  const go = async () => { if (await acts.bulk(f, ids, v)) onClose(true); };
  return (
    <Dialog title={`${f.name} у ${ids.length} ${plural(ids.length, "записи", "записей", "записей")}`} onClose={() => onClose(false)}
      foot={<><button className="btn" onClick={() => onClose(false)}>Отмена</button><button className="btn pri" onClick={go}>Изменить</button></>}>
      <div className="field"><label htmlFor="bulk-v">Новое значение</label>
        <select id="bulk-v" className="inp" value={v} onChange={(e) => setV(e.target.value)}>
          <option value="">— пусто</option>
          {f.kind === "status" ? (f.opts.values || []).map((o) => <option key={o.v}>{o.v}</option>)
            : (chains || []).map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select></div>
      <p className="muted sm">Одним действием — «Отменить» вернёт прежние значения всем {ids.length}.</p>
    </Dialog>
  );
}
