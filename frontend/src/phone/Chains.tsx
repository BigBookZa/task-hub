// «Цепочки» на телефоне (макеты mockups/phone: chains, chain): список по шаблонам, шаги цепочки сверху вниз, привязанные к
// ней записи реестров. Действия, тексты и сборка — те же, что на компьютере (pages/Chains).
import { useMemo, useState, type CSSProperties } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError, type ChainInfo, type FilterCond, type Step } from "../api";
import { canShift, PRESETS, ShiftNotes, ShiftPreview, total, useShift, useTplFrom } from "../components/ChainMove";
import { Icon } from "../components/Icon";
import { useData, useUi } from "../components/ui";
import { byTemplate, chainSums, chainTitle, startedOn, stepLate, useArchive, useFreeTasks, useNewChain } from "../pages/Chains";
import { diffDays, dur, PART_RU, plural, range, relDay, shortDay, when } from "../util";
import { RecBody } from "./records";
import { Bar, Blank, DaySheet, Lost, Toggle, Sheet, Tabs, TextSheet, Wait } from "./ui";

// ---------- список ----------

const Row = ({ c }: { c: ChainInfo }) => (
  <Link className="p-li" to={`/chains/${c.id}`} data-chain={c.id}>
    <span className="p-x"><b>{c.name}</b><small>{startedOn(c)}{c.params?.N ? ` · N = ${c.params.N}` : ""}</small>
      {!c.archived && <span className="p-pb"><i style={{ width: `${c.total ? (c.done / c.total) * 100 : 0}%` }} /></span>}</span>
    <span className="r">{c.done}/{c.total}</span>
  </Link>
);

export default function PhoneChains() {
  const [search, setSearch] = useSearchParams();
  const [active] = useData(() => api.chains(false));
  const [arch] = useData(() => api.chains(true));
  const [making, setMaking] = useState(false);
  const bar = <Bar back="/more" title="Цепочки"><button className="btn sm" aria-haspopup="dialog" onClick={() => setMaking(true)}><Icon n="plus" />Цепочка</button></Bar>;
  const sheet = making && <NewChain onClose={() => setMaking(false)} />;
  if (!active || !arch) return <>{bar}<main><Wait /></main></>;
  if (!active.length && !arch.length) return (
    <>
      {bar}
      <main>
        <Blank icon="chains" title="Цепочек пока нет" text="Цепочка — связанные задачи: следующая не начнётся, пока не готова предыдущая.">
          <Link className="btn pri" to="/templates">Запустить шаблон</Link><button className="btn" aria-haspopup="dialog" onClick={() => setMaking(true)}>Собрать из задач</button>
        </Blank>
      </main>
      {sheet}
    </>
  );
  const tpls = [...new Map(active.flatMap((c) => (c.template ? [[c.template.id, c.template.name] as const] : [])))];
  const of = (v: string) => (v === "arch" ? arch : v === "own" ? active.filter((c) => !c.template) : v === "all" ? active : active.filter((c) => String(c.template?.id) === v));
  const items = [{ v: "all", label: "Все" }, ...tpls.map(([id, label]) => ({ v: String(id), label })), { v: "own", label: "Без шаблона" }, { v: "arch", label: "Архив" }]
    .map((t) => ({ ...t, n: of(t.v).length })).filter((t) => t.n > 0 || t.v === "all");
  const tab = items.find((t) => t.v === search.get("tab"))?.v || "all";
  const shown = of(tab);
  return (
    <>
      {bar}
      <main className="p-tabbed">
        <Tabs label="Какие цепочки" items={items} value={tab} onPick={(v) => setSearch(v === "all" ? {} : { tab: v }, { replace: true })} />
        {tab === "arch" ? shown.map((c) => <Row key={c.id} c={c} />) : byTemplate(shown).map(([g, cs]) => (
          <section key={g} aria-label={g}><h2 className="p-gh">{g}</h2>{cs.map((c) => <Row key={c.id} c={c} />)}</section>
        ))}
        {!shown.length && <Blank icon="chains" title="Действующих цепочек нет" text="Прошлые лежат в архиве." />}
        {tab !== "arch" && <Link className="p-more" to="/templates">Запустить шаблон</Link>}
      </main>
      {sheet}
    </>
  );
}

function NewChain({ onClose }: { onClose: () => void }) {
  const n = useNewChain(onClose);
  const k = n.picked.length;
  return (
    <Sheet title="Новая цепочка" onClose={onClose}>
      <div className="p-pad">
        <label className="field">Название<input className="inp" value={n.name} placeholder="Переезд Гермеса на новый VPS" autoComplete="off" enterKeyHint="done" onChange={(e) => n.setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
        <span className="p-cap">Задачи — отмечайте по порядку</span>
      </div>
      <Find value={n.q} onChange={n.setQ} label="Найти задачу" />
      <div className="p-find"><ul className="p-cl flat" aria-label="Задачи">
        {n.open?.slice(0, 40).map((t) => {
          const at = n.picked.indexOf(t.id) + 1;
          return (
            <li key={t.id} className="p-it">
              <button className={"p-cb" + (at ? " on" : "")} role="checkbox" aria-checked={!!at} aria-label={t.title} onClick={() => n.toggle(t.id)}><i><Icon n="check" /></i></button>
              <button className="p-x" tabIndex={-1} aria-hidden="true" onClick={() => n.toggle(t.id)}>{t.title}</button>
              {at > 0 && <span className="p-no" aria-label={`шаг ${at}`}>{at}</span>}
            </li>
          );
        })}
      </ul>
        {n.open?.length === 0 && <p className="p-lead">{n.q.trim() ? "Ничего не найдено." : "Нет свободных задач: все уже в цепочках или закрыты."}</p>}</div>
      <div className="p-pad p-stick"><button className="btn pri wide p-go" disabled={!n.ready} onClick={n.save}>{k ? `Собрать из ${k} ${plural(k, "задачи", "задач", "задач")}` : "Собрать"}</button></div>
    </Sheet>
  );
}

/** Поле поиска в шторке. */
function Find({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="p-srch"><Icon n="search" /><input type="search" enterKeyHint="search" autoComplete="off" placeholder={`${label}…`} aria-label={label} value={value}
      onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
  );
}

// ---------- цепочка ----------

export function PhoneChain() {
  const id = Number(useParams().id);
  const [c, , err] = useData(() => api.chain(id), [id]);
  const [counts] = useData(api.counts);
  if (err instanceof ApiError && err.status === 404) return <Lost icon="chains" back="/chains" up="К цепочкам" title="Цепочки нет" text="Её запуск или сборку откатили. Вернуть можно из журнала." />;
  if (!c || c.id !== id || !counts) return <><Bar back="/chains" /><main><Wait /></main></>;
  return <Card key={id} c={c} today={counts.today} />;
}

/** «сегодня, утро», «22–26.12», «27.12, вечер» */
function dayOf(s: Step, today: string) {
  if (!s.day) return "";
  if (s.until_day && s.until_day !== s.day) return range(s.day, s.until_day);
  const day = Math.abs(diffDays(s.day, today)) < 2 ? relDay(s.day, today) : shortDay(s.day);
  const at = s.time || (s.part && PART_RU[s.part]);
  return at ? `${day}, ${at}` : day;
}

function StepRow({ s, today }: { s: Step; today: string }) {
  const done = s.status === "done", cur = s.status === "current", cl = s.checklist;
  const pct = cur && cl?.total ? Math.round((cl.done / cl.total) * 100) : 0;
  const day = dayOf(s, today) || (s.state === "carry" ? "" : "без даты");
  const [note, tone] = done ? ["", ""] : s.status === "waiting" ? [`ждёт шаг ${s.pos - 1}`, "red"] : s.state === "carry" ? ["в переносах", "ambt"]
    : cur ? [cl ? `${cl.done} из ${cl.total}` : "", ""] : stepLate(s, today) ? ["просрочен", "red"] : ["", ""];
  return (
    <li className={done ? "d" : cur ? "c" : "nm"} data-step={s.id}>
      <span className="k" style={cur ? { "--p": `${pct}%` } as CSSProperties : undefined}>{done ? <Icon n="check" /> : cur ? null : s.pos}</span>
      <Link className="t" to={`/task/${s.id}`}>{s.title}</Link>
      <small className="num">{done ? `готово${s.done_at ? ` ${when(s.done_at, today)}` : ""}` : <>{day}{day && note && " · "}{note && <em className={tone}>{note}</em>}</>}</small>
      {cur && cl && cl.total > 0 && <span className="p-pb"><i style={{ width: `${pct}%` }} /></span>}
    </li>
  );
}

/** «Сдвинуть цепочку»: с первого незакрытого шага. Дата — своей шторкой поверх. */
function ShiftSheet({ c, today, onClose }: { c: ChainInfo; today: string; onClose: () => void }) {
  const s = useShift(c, today, onClose);
  const [cal, setCal] = useState(false);
  const other = !PRESETS.some(([n]) => n === s.days);
  return (
    <>
      <Sheet title="Сдвинуть цепочку" sub={s.first && `начиная с шага ${s.first.pos}`} onClose={onClose}>
        <div className="p-pad">
          <div className="seg" role="group" aria-label="На сколько">
            {PRESETS.map(([n, l]) => <button key={n} className={s.days === n ? "on" : ""} aria-pressed={s.days === n} onClick={() => s.setDays(n)}>{l}</button>)}
            {!s.running && <button className={other ? "on" : ""} aria-pressed={other} onClick={() => setCal(true)}>{other ? shortDay(s.date) : "Дата"}</button>}
          </div>
          {s.plan && <><ShiftPreview plan={s.plan} /><ShiftNotes plan={s.plan} /></>}
        </div>
        <div className="p-pad p-stick"><button className="btn pri wide p-go" disabled={!s.ready} onClick={() => void s.save()}>{s.button}</button></div>
      </Sheet>
      {cal && <DaySheet label="На какой день" today={today} sel={s.date} min={today} onPick={s.setDate} onClose={() => setCal(false)} />}
    </>
  );
}

function TplSheet({ c, onClose }: { c: ChainInfo; onClose: () => void }) {
  const f = useTplFrom(c, onClose);
  return (
    <Sheet title="Шаблон из цепочки" sub={`${c.name}, ${c.total} ${plural(c.total, "шаг", "шага", "шагов")}`} onClose={onClose}>
      <div className="p-pad">
        <label className="field">Название<input className="inp" value={f.name} autoComplete="off" enterKeyHint="done" onChange={(e) => f.setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
        {f.d && <>
          <div className="field"><span>Дни шагов</span>
            <div className="seg" role="group" aria-label="Дни шагов">
              <button className={f.kind === "fact" ? "on" : ""} aria-pressed={f.kind === "fact"} onClick={() => f.setDays("fact")}>{`${f.d.done ? "Как вышло" : "Как выходит"}, ${total(f.d.fact_days)}`}</button>
              <button className={f.kind === "plan" ? "on" : ""} aria-pressed={f.kind === "plan"} onClick={() => f.setDays("plan")}>{`По плану, ${total(f.d.plan_days)}`}</button>
            </div></div>
          <ol className="shp" aria-label="Шаги шаблона">
            {f.steps.map((s) => <li key={s.pos}><em className="num">{s.pos}</em><span className="t">{s.name}</span><span className="d num">{s.when} день · {s.brings}</span></li>)}
          </ol>
          {f.d.n && <Toggle label={`Число ${f.d.n.value} спрашивать при запуске`} on={f.useN} onFlip={() => f.setN(!f.useN)} />}
          {f.notes.map((x) => <p key={x} className="shn">{x}</p>)}
        </>}
      </div>
      <div className="p-pad p-stick"><button className="btn pri wide p-go" disabled={!f.ready} onClick={() => void f.save()}>Создать шаблон</button></div>
    </Sheet>
  );
}

type Which = "more" | "name" | "add" | "shift" | "tpl" | null;

function Card({ c, today }: { c: ChainInfo; today: string }) {
  const ui = useUi();
  const archive = useArchive();
  const [open, setOpen] = useState<Which>(null);
  const steps = c.steps || [], sum = chainSums(steps);
  const cur = steps.find((s) => s.status === "current");
  const next = cur || steps.find((s) => s.state !== "done");
  const box = c.archived ? "Вернуть из архива" : "В архив";
  const shut = () => setOpen(null);
  const rename = async (name: string) => {
    if (name === c.name) return true;
    try { await api.renameChain(c.id, name); ui.toast("Переименовал", { undoLast: true }); return true; } catch (e) { ui.fail(e); return false; }
  };
  const li = (icon: string, label: string, f: () => void) => <button className="p-li ic" onClick={f}><Icon n={icon} /><span className="p-x"><b>{label}</b></span></button>;
  const row = (label: string, v: string) => <div><dt>{label}</dt><dd className="num">{v}</dd></div>;
  return (
    <>
      <Bar back="/chains" sub={<small>{c.archived ? "Цепочка в архиве" : "Цепочка"}{c.template ? ` · шаблон «${c.template.name}»` : ""}</small>}>
        <button className="p-ib" onClick={() => setOpen("more")} aria-label="Ещё действия" aria-haspopup="dialog"><Icon n="dots" /></button>
      </Bar>
      <main>
        <div className="p-hd"><h1>{chainTitle(c)}</h1>
          <div className="p-chips">
            {(c.milestones || []).map((m) => <Link key={m.id} className="chip" to={`/goals/${m.goal_id}/m/${m.id}`}>веха «{m.name}» · {shortDay(m.day)}</Link>)}
            <span className="chip">{startedOn(c)}</span>
            {c.params?.N ? <span className="chip">N = {String(c.params.N)}</span> : null}
          </div></div>
        <section className="p-sec" aria-label="Шаги">
          {steps.length ? <ol className="p-vl p-steps">{steps.map((s) => <StepRow key={s.id} s={s} today={today} />)}</ol>
            : <p className="p-none">В цепочке нет задач: их удалили. Вернуть можно из журнала.</p>}
        </section>
        {steps.length > 0 && (
          <section className="p-sec"><div className="p-sh"><h2>Итоги</h2></div>
            <dl className="p-dl wd">
              {row("Шагов готово", `${c.done} из ${c.total}`)}
              {sum.total > 0 && row("Пункты чек-листов", `${sum.done} из ${sum.total}`)}
              {sum.left > 0 && row("Осталось по оценке", dur(sum.left))}
              {row("Переносов", String(c.carry_total))}
            </dl></section>
        )}
        {(c.records || []).map((r) => <Linked key={r.registry_id} r={r} chain={c.id} today={today} />)}
      </main>
      <div className="p-foot">
        {next && !c.archived ? <Link className="btn pri grow" to={`/task/${next.id}`} aria-label={cur ? "Открыть текущий шаг" : "Открыть следующий шаг"}>{cur ? "Текущий шаг" : "Следующий шаг"}</Link>
          : <button className="btn grow" onClick={() => void archive(c)}>{box}</button>}
        {canShift(c) && <button className="btn" aria-haspopup="dialog" onClick={() => setOpen("shift")}>Сдвинуть</button>}
        <Link className="btn h" to="/hermes/pipeline" aria-label="Гермес: чат про цепочки и шаблоны"><i className="av">Г</i></Link>
      </div>
      {open === "more" && (
        <Sheet title={chainTitle(c)} onClose={shut}>
          {canShift(c) && li("planned", "Сдвинуть", () => setOpen("shift"))}
          {steps.length > 0 && li("templates", "Сделать шаблон", () => setOpen("tpl"))}
          {li("plus", "Добавить задачу в цепочку", () => setOpen("add"))}
          {li("pencil", "Переименовать", () => setOpen("name"))}
          {li("box", box, () => { shut(); void archive(c); })}
        </Sheet>
      )}
      {open === "name" && <TextSheet title="Название цепочки" value={c.name} rows={1} placeholder="Например: П-08" empty={false} onSave={rename} onClose={shut} />}
      {open === "shift" && <ShiftSheet c={c} today={today} onClose={shut} />}
      {open === "tpl" && <TplSheet c={c} onClose={shut} />}
      {open === "add" && <AddTask c={c} today={today} onClose={shut} />}
    </>
  );
}

/** Записи реестра, у которых в поле «задача или цепочка» стоит эта цепочка. */
function Linked({ r, chain, today }: { r: NonNullable<ChainInfo["records"]>[number]; chain: number; today: string }) {
  const filters = useMemo<FilterCond[]>(() => [{ field_id: r.field_id, op: "eq", value: { chain } }], [r.field_id, chain]);
  const [reg] = useData(() => api.registry(r.registry_id), [r.registry_id]);
  const [list] = useData(() => api.records(r.registry_id, { filters }), [r.registry_id, chain]);
  if (!reg || !list?.rows.length) return null;
  return (
    <section className="p-sec full" aria-label={r.registry}>
      <div className="p-sh"><h2>{r.registry}</h2><span className="c">{list.rows.length}</span><Link className="btn ghost sm r" to={`/r/${r.registry_id}`} state={{ filters }}>Все</Link></div>
      {list.rows.slice(0, 5).map((x) => <Link key={x.id} className="p-li" to={`/r/${r.registry_id}?rec=${x.id}`}><RecBody reg={reg} r={x} titles={list.titles} today={today} skip={r.field_id} /></Link>)}
    </section>
  );
}

function AddTask({ c, today, onClose }: { c: ChainInfo; today: string; onClose: () => void }) {
  const ui = useUi();
  const [q, setQ] = useState("");
  const list = useFreeTasks(q);
  const add = async (id: number, title: string) => {
    try { await api.addToChain(c.id, id); onClose(); ui.toast(`«${title}» — последний шаг цепочки`, { undoLast: true }); } catch (e) { ui.fail(e); }
  };
  return (
    <Sheet title="Добавить задачу" sub="встанет последним шагом" onClose={onClose}>
      <Find value={q} onChange={setQ} label="Найти задачу" />
      <div className="p-find">
        {list?.slice(0, 40).map((t) => <button key={t.id} className="p-li" onClick={() => void add(t.id, t.title)}><span className="p-x"><b className="w4">{t.title}</b></span><span className="r">{t.day ? relDay(t.day, today) : t.state === "carry" ? "переносы" : "беклог"}</span></button>)}
        {list?.length === 0 && <p className="p-lead">{q.trim() ? "Ничего не найдено." : "Нет свободных задач: все уже в цепочках или закрыты."}</p>}
      </div>
    </Sheet>
  );
}
