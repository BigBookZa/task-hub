// «Цели»: страница цели (шкала накопления, столбики темпа и уровня, лесенка «результата по вехам», значение вручную,
// вехи), справа — список целей, откуда значение, правила и строка дайджеста; по щелчку на вехе справа открывается её
// правка. Панель Гермеса — чат этой цели; когда она открыта, колонка справа уходит под цель.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Goal, type GoalSignal, type GoalSources, type GoalSource, type Milestone, type MsLink } from "../api";
import { askHermes, ProposalCard } from "../components/Chat";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { Dialog, Empty, useData, useUi } from "../components/ui";
import { addDays, diffDays, shortDay } from "../util";

const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
export const ruDate = (iso: string | null | undefined, year = true) =>
  iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}${year ? "." + iso.slice(0, 4) : ""}` : "";
export const num = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(v);

export function sigChip(s: GoalSignal) {
  return s.level === "red" ? "chip red" : s.level === "behind" ? "chip amb" : s.level === "done" ? "chip teal" : "chip";
}

/** Действия с целью и вехой: одни и те же на компьютере и на телефоне, с сообщением и «Отменить». true — получилось. */
export function useGoalActs() {
  const ui = useUi();
  const run = (f: Promise<unknown>, msg: string, undoLast = true) => f.then(() => { ui.toast(msg, { undoLast }); return true; }, (e) => { ui.fail(e); return false; });
  return {
    replan: (g: Goal) => run(api.goalReplan(g.id), "Гермес пересчитывает вехи — карточка «Подтвердить» появится на этой странице", false),
    main: (g: Goal) => run(api.goalMain(g.id), `«${g.name}» — главная цель`),
    close: (g: Goal, reached: boolean) => run(api.goalClose(g.id, reached), reached ? `«${g.name}» — достигнута, в архиве` : `«${g.name}» закрыта`),
    reopen: (g: { id: number; name: string }) => run(api.goalReopen(g.id), `«${g.name}» снова в работе`),
    remove: (g: { id: number; name: string }) => run(api.deleteGoal(g.id), `Цель «${g.name}» удалена`),
    rules: (g: Goal, rules: string) => run(api.patchGoal(g.id, { rules }), "Правила сохранены"),
    tick: (m: Milestone) => run(api.patchMilestone(m.id, { done: !m.manual_done }), m.manual_done ? `Веха «${m.name}»: отметка снята` : `Веха «${m.name}» пройдена`),
  };
}

export default function Goals() {
  const { id, mid } = useParams();
  const nav = useNavigate();
  const [list] = useData(api.goals);
  const gid = id ? Number(id) : list?.main_id ?? list?.goals[0]?.id;
  const [goal, reloadGoal] = useData(() => (gid ? api.goal(gid) : Promise.resolve(undefined)), [gid]);

  if (!list) return <Shell hermes={{ scope: "goals", loading: true }}><div className="top"><h1>Цели</h1></div></Shell>;
  if (!list.goals.length && !list.archive.length) return <GoalsEmpty />;

  const g = goal && goal.id === gid ? goal : undefined;
  const editing = mid !== undefined;
  return (
    <Shell aside={editing ? "none" : "normal"} hermes={{ scope: gid ? `goal:${gid}` : "goals" }}>
      <div className="top"><h1>Цели</h1><span className="sub">Гермес планирует день с оглядкой на главную</span><span className="sp" />
        <Link className="btn pri" to="/goals/new">+ Цель</Link></div>
      <div className="gw">
        {!list.goals.length && !g ? (
          <div className="gcols2"><div><Empty icon="goals" title="Действующих целей нет"
            text="Достигнутые и закрытые цели — в архиве справа. Новую цель можно завести кнопкой «+ Цель»." /></div>
            <aside className="rules"><GoalList list={list} current={undefined} /></aside></div>
        ) : (
          <div className={"gcols2" + (editing ? " edit" : "")}>
            <div style={{ minWidth: 0 }}>
              <nav className="gl" aria-label="Цели">{list.goals.map((x) => (
                <Link key={x.id} className={x.id === gid ? "on" : ""} to={`/goals/${x.id}`}>{x.name}{x.is_main && <small>· главная</small>}
                  <span className={sigChip(x.signal)}>{x.signal.short}</span></Link>))}</nav>
              {g && <GoalMain g={g} today={list.today} selMs={editing ? Number(mid) || -1 : null}
                onMs={(m) => nav(`/goals/${g.id}/m/${m}`)} />}</div>
            <aside className="rules">
              {g && editing
                ? <MilestoneEditor key={mid} g={g} mid={mid === "new" ? null : Number(mid)} today={list.today}
                    onClose={() => nav(`/goals/${g.id}`)} onSaved={reloadGoal} />
                : <><GoalList list={list} current={gid} />{g && <GoalSide g={g} />}</>}
            </aside>
          </div>
        )}
      </div>
    </Shell>
  );
}

function GoalsEmpty() {
  const ui = useUi();
  return (
    <Shell hermes={{ scope: "goals" }}>
      <div className="top"><h1>Цели</h1></div>
      <div className="scroll" style={{ display: "flex" }}>
        <Empty icon="goals" title="Целей пока нет"
          text="Цель — измеримый итог: накопить к сроку, держать темп (30 постов в месяц) или держать уровень (подушка не ниже 200 тысяч). Гермес разложит её на вехи по вашим правилам и будет ставить выше задачи, которые ведут к ближайшей вехе.">
          <Link className="btn pri" to="/goals/new">+ Цель</Link>
          <button className="btn" onClick={() => askHermes("goals", "Хочу завести цель. Спроси, что за цель, к какому сроку и как считать, и принеси её на «Подтвердить».").catch(ui.fail)}>Описать Гермесу</button>
        </Empty>
      </div>
    </Shell>
  );
}

// ---------------- левая часть: цель ----------------

function GoalMain({ g, today, selMs, onMs }: { g: Goal; today: string; selMs: number | null; onMs: (m: number | "new") => void }) {
  const [props] = useData(() => api.proposals({ state: "pending" }), [g.id]);
  const mine = (props || []).filter((p) => p.goal_id === g.id);
  const sig = g.signal;
  const ms = g.milestones || [];
  return (
    <>
      <div className="gh2">
        <div>
          {g.is_main && <span className="chip acc">главная</span>}
          <h2 style={{ marginTop: g.is_main ? 6 : 0 }}>{g.name}</h2>
          <div className="sub2">{g.sub}</div>
        </div>
        <div className="val"><span>{g.label}</span><br /><b className="num">{g.value_text}</b> <span className="num">{g.of_text}</span></div>
      </div>
      <div className="sig" data-testid="goal-signal">
        <span className={sigChip(sig)}>{sig.text}</span>
        <span>{sigLine(g, today)}</span>
      </div>
      {g.kind === "accum" && <Timeline g={g} today={today} onMs={onMs} />}
      {g.kind === "result" && <Ladder g={g} />}
      {g.kind !== "accum" && g.kind !== "result" && g.bars && <Bars g={g} />}
      {g.source.type === "manual" && g.kind !== "result" && <ValueEntry g={g} />}
      {mine.length > 0 && <div className="gprop">{mine.map((p) => <ProposalCard key={p.id} p={p} />)}</div>}
      <div className="vh"><b>Вехи</b><span className="muted">{ms.length ? `${ms.length}${g.milestones_done ? ` · выполнено ${g.milestones_done}` : ""}${ms.some((m) => m.origin === "hermes") ? " · есть предложенные Гермесом" : ""}`
        : g.kind === "accum" ? "пока нет" : g.kind === "result" ? "пока нет — по ним считается прогресс" : "у темпа и уровня вехи необязательны"}</span>
        <span className="r"><button className="btn sm" onClick={() => onMs("new")}>+ Веха</button></span></div>
      <section className="panel" style={{ marginTop: 10 }}>
        {ms.length === 0 ? (
          <div className="vempty">Вех пока нет. Гермес разложит цель от срока назад по правилам расчёта и принесёт карточку «Подтвердить», или добавьте веху сами.</div>
        ) : ms.map((m, i) => <MsRow key={m.id} m={m} sel={selMs === m.id} onClick={() => onMs(m.id)} check={g.kind === "result"}
          next={g.kind === "result" && g.next_milestone?.id === m.id} last={g.kind === "result" && i === ms.length - 1} />)}
      </section>
    </>
  );
}

export function sigLine(g: Goal, today: string) {
  const parts: string[] = [];
  const fromMs = !!g.milestone_signal && g.signal.text === g.milestone_signal.text;
  if (g.kind === "rate") parts.push(`по плану к ${shortDay(today)} — ${g.plan_text}`);
  if (fromMs) parts.push(`по значению: ${g.own_signal.text}`);
  else if (g.milestone_signal) parts.push(`по вехам: ${g.milestone_signal.text}`);
  if (g.gap_text) parts.push(g.gap_text);
  if (g.need_text && g.signal.level !== "done") parts.push(g.need_text);
  return parts.join(" · ");
}

function MsRow({ m, sel, onClick, check, next, last }: { m: Milestone; sel: boolean; onClick: () => void; check?: boolean; next?: boolean; last?: boolean }) {
  const acts = useGoalActs();
  const tick = (e: { stopPropagation: () => void }) => { e.stopPropagation(); void acts.tick(m); };
  return (
    <div className={"veh" + (check ? " chk" : "") + (sel ? " sel" : "") + (m.done ? " done" : "")} onClick={onClick} data-ms={m.id}
      role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onClick()}>
      {check && <button type="button" className="cbx" role="checkbox" aria-checked={m.done} disabled={m.done && !m.manual_done}
        aria-label={m.done ? `Снять отметку с вехи «${m.name}»` : `Отметить веху «${m.name}» пройденной`} onClick={tick}
        title={m.done && !m.manual_done ? "Выполнена по мере или цепочкам" : undefined} />}
      <time className="num">{ruDate(m.day)}<small>{m.done ? (check ? "пройдена" : "выполнена") : last && check ? "последняя веха" : m.when}</small></time>
      <div style={{ minWidth: 0 }}>
        <h3>{m.name}</h3>
        {(m.note || m.measure) && <p>{m.measure ? m.measure.text : ""}{m.measure && m.note ? ". " : ""}{m.note}</p>}
        {m.links.length > 0 && (
          <div className="ch">
            {m.links.map((l) => (
              <Link key={l.type + l.id + (l.label || "")} className={l.planned ? "miss" : ""} onClick={(e) => e.stopPropagation()}
                to={l.type === "chain" ? `/chains/${l.id}` : l.type === "task" ? `/task/${l.id}` : `/templates/${l.id}`}>
                {l.name}{l.planned ? " · не запущена" : l.current ? ` · ${l.current}` : ""}
                {!l.planned && <span className="pg"><i style={{ width: `${Math.round((l.done / Math.max(l.total, 1)) * 100)}%` }} /></span>}
              </Link>
            ))}
          </div>
        )}
      </div>
      {check ? (next && !m.done ? <span className={m.signal.level === "red" ? "chip red" : "chip"}>{m.signal.level === "red" ? m.signal.short : "следующая"}</span>
        : m.done ? <span /> : <span className={sigChip(m.signal)}>{m.signal.short}</span>)
        : <span className={sigChip(m.signal)}>{m.signal.short}</span>}
    </div>
  );
}

/** Лесенка «результата по вехам»: ступенька на веху, пройденные — зелёные, следующая — с обводкой. */
function Ladder({ g }: { g: Goal }) {
  const ms = g.milestones || [];
  if (!ms.length) return null;
  const doneN = ms.filter((m) => m.done).length;
  const lastDone = ms.reduce((k, m, i) => (m.done ? i : k), -1);
  return (
    <div className="ladder" data-testid="ladder">
      <div className="rungs" style={{ gridTemplateColumns: `repeat(${ms.length}, minmax(0, 1fr))` }}>
        <span className="done-line" style={{ width: `${(Math.max(lastDone, 0) / ms.length) * 100}%` }} />
        {ms.map((m, i) => {
          const next = g.next_milestone?.id === m.id;
          const late = !m.done && m.signal.level === "red";
          return (
            <div key={m.id} className={"rung" + (m.done ? " done" : late ? " late" : next ? " next" : "") + (i === ms.length - 1 ? " end" : "")}>
              <i /><b title={m.name}>{m.name}</b>
              <span>{m.done ? "пройдена" : late ? `просрочена · ${ruDate(m.day, false)}` : `к ${ruDate(m.day)}`}</span>
            </div>
          );
        })}
      </div>
      <div className="lcap">Пройдено {doneN} из {ms.length}. Прогресс — доля пройденных вех. Отстаём, когда дата следующей вехи прошла, а она не отмечена.</div>
    </div>
  );
}

function Timeline({ g, today, onMs }: { g: Goal; today: string; onMs: (m: number) => void }) {
  const s = g.timeline!.start, e = g.timeline!.end;
  const total = Math.max(1, diffDays(e, s));
  const pos = (d: string) => Math.min(100, Math.max(0, (diffDays(d, s) / total) * 100));
  const months = useMemo(() => {
    const out: { l: string; p: number }[] = [];
    let d = s.slice(0, 8) + "01";
    if (d < s) d = nextMonth(d);
    const step = total > 500 ? 3 : total > 250 ? 2 : 1;
    let k = 0;
    while (d <= e) {
      if (k % step === 0) out.push({ l: MONTHS[Number(d.slice(5, 7)) - 1] + (d.slice(5, 7) === "01" && total > 300 ? " " + d.slice(2, 4) : ""), p: pos(d) });
      d = nextMonth(d);
      k++;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, e]);
  const ms = g.milestones || [];
  const behind = g.signal.level === "behind" || g.signal.level === "red";
  return (
    <div className="gtl" data-testid="timeline">
      <div className="track">
        <div className="rail" />
        <div className="plan" style={{ width: `${g.plan_progress * 100}%` }} />
        <div className={"fact" + (behind ? "" : " ok")} style={{ width: `${g.progress * 100}%` }} />
        <span className="today" style={{ left: `${pos(today)}%` }} />
        {ms.map((m, i) => {
          const cls = m.done ? "done" : m.signal.level === "red" ? "m-over" : m.signal.level === "behind" ? "m-lag" : "";
          const p = pos(m.day);
          return (
            <div key={m.id} className={`ms ${cls}${i % 2 ? " dn" : ""}${p < 8 ? " first" : ""}`} style={{ left: `${p}%` }}>
              <i /><div className="lb"><b>{m.name}</b><span>{ruDate(m.day, false)}{m.signal.days && m.signal.days > 0 && !m.done ? ` · −${m.signal.days} дн` : ""}</span></div>
              <button aria-label={`Веха «${m.name}»`} onClick={() => onMs(m.id)} />
            </div>
          );
        })}
        <div className={"ms end" + (ms.length % 2 ? " dn" : "")} style={{ left: "100%" }}><i /><div className="lb"><b>{num(g.target)}{g.unit ? " " + g.unit : ""}</b><span>{ruDate(e)}</span></div></div>
      </div>
      <div className="months">{months.map((m, i) => <span key={i} style={{ left: `${m.p}%` }}>{m.l}</span>)}</div>
      <div className="legend"><span><i style={{ background: "var(--line-2)" }} />по плану к сегодня: {g.plan_text}</span>
        <span><i style={{ background: behind ? "var(--amb)" : "var(--teal)" }} />по факту: {g.value_text}</span></div>
    </div>
  );
}

const nextMonth = (iso: string) => {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

/** Столбики периодов без подробностей: предпросмотр цели и карточка на телефоне. */
export function MiniBars({ g, H = 88, fmt = num }: { g: Goal; H?: number; fmt?: (v: number) => string }) {
  const bars = g.bars!;
  const max = Math.max(g.target * 1.2, ...bars.map((b) => b.value || 0)) || 1;
  const behind = g.signal.level === "behind" || g.signal.level === "red";
  return (
    <>
      <div className="bars sm" style={{ height: H + 18 }}><div className="goal" style={{ bottom: (g.target / max) * H }}><span>{fmt(g.target)}</span></div>
        {bars.map((b) => <div key={b.start} className={"bar" + (b.current ? " cur" + (behind ? "" : " ok") : b.met ? "" : " miss")}><i style={{ height: ((b.value || 0) / max) * H }} /><b>{b.value === null ? "—" : fmt(b.value)}</b></div>)}</div>
      <div className="blab sm">{bars.map((b) => <span key={b.start} className={b.current ? "cur" : ""}>{b.label}</span>)}</div>
    </>
  );
}

function Bars({ g }: { g: Goal }) {
  const bars = g.bars!;
  const max = Math.max(g.target * 1.2, ...bars.map((b) => b.value || 0)) || 1;
  const H = 150;
  const rate = g.kind === "rate";
  const per = g.period === "day" ? "По дням" : g.period === "week" ? "По неделям" : "По месяцам";
  const cur = bars[bars.length - 1];
  const curOk = rate ? (g.direction === "le" ? (cur.value || 0) <= g.plan : (cur.value || 0) >= g.plan) : cur.met;
  return (
    <div className={rate ? "chart" : "chart lvl"} data-testid="bars">
      <div className="hd"><b>{rate ? per : "По дням"}</b>
        <span>{rate ? `выполнено ${g.done_k} из ${g.done_m}${g.since ? ` с ${ruDate(g.since, false)}` : ""}${g.streak ? ` · серия: ${g.streak} подряд` : ""}`
          : `значение на конец дня${g.below_days ? ` · ${g.signal.text}` : ""}`}</span></div>
      <div className="bars" style={{ height: H + 20 }}>
        <div className="goal" style={{ bottom: (g.target / max) * H }}><span>{num(g.target)}</span></div>
        {bars.map((b) => (
          <div key={b.start} className={"bar" + (b.current ? " cur" + (curOk ? " ok" : "") : b.met ? "" : " miss") + (b.value === null ? " none" : "")}>
            <i style={{ height: ((b.value || 0) / max) * H }} /><b>{b.value === null ? "—" : num(b.value)}</b>
          </div>
        ))}
      </div>
      <div className="blab">{bars.map((b) => <span key={b.start} className={b.current ? "cur" : ""}>{b.label}</span>)}</div>
      {rate && (
        <div className="month">
          <div className="pbar"><span className={"f" + (curOk ? " ok" : "")} style={{ width: `${g.progress * 100}%` }} /><span className="pl" style={{ left: `${g.plan_progress * 100}%` }} /></div>
          <span className={sigChip(g.signal)}>{g.signal.short}</span>
          <div className="pcap"><span>{g.period_title}: по факту {g.value_text}</span><span>по плану к сегодня {g.plan_text}</span><span>цель {num(g.target)}</span></div>
        </div>
      )}
      <div className="legend">
        <span><i style={{ background: "var(--teal)" }} />{rate ? "период выполнен" : "держим"}</span>
        <span><i style={{ background: "var(--line-2)" }} />{rate ? `не выполнен${g.since ? " или до " + ruDate(g.since, false) : ""}` : "ниже порога"}</span>
        {rate && <span><i style={{ background: "var(--amb)" }} />текущий период</span>}
        <span><i className="dash" />{rate ? "цель" : "порог"}</span>
      </div>
    </div>
  );
}

/** Новое значение цели: записать или прибавить. saved — после удачной записи. */
export function useGoalValue(g: Goal, saved?: () => void) {
  const ui = useUi();
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const label = g.kind === "rate" ? (g.period_title ? g.period_title[0].toUpperCase() + g.period_title.slice(1) : "За период") : "Сейчас";
  const save = (add: boolean) => {
    if (!v.trim()) return;
    setBusy(true);
    api.goalValue(g.id, { value: v.replace(/\s/g, "").replace(",", "."), add })
      .then(() => { setV(""); ui.toast(add ? `Прибавил ${v}` : `Записал: ${v}`, { undoLast: true }); saved?.(); })
      .catch(ui.fail).finally(() => setBusy(false));
  };
  return { v, setV, busy, label, save };
}

function ValueEntry({ g }: { g: Goal }) {
  const { v, setV, busy, label, save } = useGoalValue(g);
  return (
    <div className="addv">
      <span>{label}:</span>
      <input className="inp num" inputMode="decimal" value={v} placeholder={g.value !== null ? num(g.value) : "0"} aria-label="Новое значение"
        onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save(false)} />
      <button className="btn" disabled={busy || !v.trim()} onClick={() => save(false)}>Записать</button>
      {g.kind === "accum" && <button className="btn" disabled={busy || !v.trim()} onClick={() => save(true)}>Прибавить</button>}
      <span className="muted">или скажите Гермесу: «{g.say}»</span>
    </div>
  );
}

// ---------------- правая колонка ----------------

function GoalList({ list, current }: { list: { goals: Goal[]; archive: { id: number; name: string; state: string; target_text: string }[] }; current?: number }) {
  const acts = useGoalActs();
  const [arch, setArch] = useState(false);
  return (
    <div className="goals2" data-testid="goal-list">
      {list.goals.map((x) => (
        <Link key={x.id} className={"gi" + (x.id === current ? " on" : "")} to={`/goals/${x.id}`}>
          <div>{x.name}<small>{x.kind === "result" ? `${x.milestones_done} из ${x.milestones_count} вех${x.deadline ? " · " + ruDate(x.deadline) : ""}` : x.kind === "accum" ? ruDate(x.deadline) : x.kind === "rate" ? `${num(x.target)} в ${x.period === "day" ? "день" : x.period === "week" ? "неделю" : "месяц"}` : `порог ${num(x.target)}`}{x.is_main ? " · главная" : ""}</small></div>
          <span className={"r " + sigChip(x.signal)}>{x.signal.short}</span>
        </Link>
      ))}
      {list.archive.length > 0 && (
        <button className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => setArch((a) => !a)} aria-expanded={arch}>
          Архив · {list.archive.length}<Icon n="chev" size={12} /></button>
      )}
      {arch && list.archive.map((a) => (
        <div key={a.id} className="gi arch"><div>{a.name}<small>{a.state === "reached" ? "достигнута" : "не достигнута"} · {a.target_text}</small></div>
          <span className="r" style={{ display: "flex", gap: 4 }}>
            <button className="btn sm ghost" onClick={() => void acts.reopen(a)}>Вернуть</button>
            <DeleteGoal id={a.id} name={a.name} /></span></div>
      ))}
    </div>
  );
}

// Удалить цель: с подтверждением; «Отменить» и журнал возвращают цель с вехами и значениями
function DeleteGoal({ id, name, after }: { id: number; name: string; after?: () => void }) {
  const acts = useGoalActs();
  const [ask, setAsk] = useState(false);
  return (
    <>
      <button className="btn sm ghost danger" onClick={() => setAsk(true)}>Удалить</button>
      {ask && (
        <Dialog title={`Удалить цель «${name}»?`} onClose={() => setAsk(false)}
          foot={<><button className="btn" onClick={() => setAsk(false)}>Не удалять</button>
            <button className="btn pri" onClick={async () => { if (await acts.remove({ id, name })) { setAsk(false); after?.(); } }}>Удалить</button></>}>
          <p>Удалятся вехи и все записанные значения, несогласованные карточки Гермеса по цели будут отклонены. Если цель просто
            больше не нужна, но её историю стоит сохранить, — «Закрыть: не достигнута», она уйдёт в архив. «Отменить» или журнал вернут цель с вехами и значениями.</p>
        </Dialog>
      )}
    </>
  );
}

function GoalSide({ g }: { g: Goal }) {
  const acts = useGoalActs();
  const nav = useNavigate();
  const [rules, setRules] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lines = (g.rules || "").split("\n").map((s) => s.trim()).filter(Boolean);
  const replan = () => {
    setBusy(true);
    void acts.replan(g).then(() => setBusy(false));
  };
  const close = async (reached: boolean) => { if (await acts.close(g, reached)) nav("/goals"); };
  return (
    <>
      {g.kind !== "result" && (
        <section className="panel"><div className="ph"><b>Откуда значение</b><span className="r"><Link className="btn sm" to={`/goals/${g.id}/edit`}>Изменить</Link></span></div>
          <div className="pb why">{g.source_text}</div></section>
      )}
      <section className="panel"><div className="ph"><b>Правила расчёта</b>
        {rules === null && <span className="r"><button className="btn sm" onClick={() => setRules(g.rules || "")}>{lines.length ? "Изменить" : "+ Правило"}</button></span>}</div>
        <div className="pb" style={{ paddingTop: rules === null && lines.length ? 2 : 12, paddingBottom: rules === null && lines.length ? 2 : 12 }}>
          {rules !== null ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <textarea className="inp" rows={4} value={rules} aria-label="Правила расчёта, по строке" autoFocus
                placeholder={"Раскачка от первого поста до дохода: не меньше 6 месяцев\nЗапас к каждой вехе: не меньше месяца"}
                onChange={(e) => setRules(e.target.value)} />
              <div className="pacts"><button className="btn pri sm" onClick={async () => { if (await acts.rules(g, rules)) setRules(null); }}>Сохранить</button>
                <button className="btn sm" onClick={() => setRules(null)}>Отмена</button></div>
            </div>
          ) : lines.length ? (
            <ol className="rl">{lines.map((l, i) => <li key={i}><span>{i + 1}</span>{l}</li>)}</ol>
          ) : <p className="why">Правил нет. По ним Гермес раскладывает цель на вехи: «раскачка 6 месяцев», «партия 20 аккаунтов в неделю».</p>}
        </div>
        <div className="pb pacts" style={{ borderTop: "1px solid var(--line)" }}>
          <button className="btn" disabled={busy} onClick={replan}>Пересчитать вехи</button>
          {!g.is_main && <button className="btn" onClick={() => void acts.main(g)}>Сделать главной</button>}
        </div>
      </section>
      {(g.milestones || []).some((m) => m.why) && (
        <section className="panel" data-testid="goal-why"><div className="ph"><b>Откуда даты</b></div>
          <div className="pb why">{(g.milestones || []).filter((m) => m.why).map((m) => (
            <p key={m.id}><b>{m.name}</b> — {m.why} → {ruDate(m.day, false)}</p>
          ))}</div></section>
      )}
      <section className="panel"><div className="ph"><b>В дайджесте</b></div><div className="pb"><p className="why" data-testid="goal-digest">{g.digest}</p></div></section>
      <div className="pacts">
        <button className="btn sm" onClick={() => close(true)}>Достигнута</button>
        <button className="btn sm ghost" onClick={() => close(false)}>Закрыть: не достигнута</button>
        <DeleteGoal id={g.id} name={g.name} after={() => nav("/goals")} />
      </div>
    </>
  );
}

// ---------------- правка вехи ----------------

type MeasureMode = "none" | "reg" | "manual";
export type MsLinkDraft = { type: MsLink["type"]; id: number; name: string; done: number; total: number; planned?: boolean; label?: string };

/** Поля вехи и сохранение — общие для колонки на компьютере и экрана на телефоне. closed — веху сохранили или удалили. */
export function useMilestone(g: Goal, mid: number | null, today: string, closed: () => void) {
  const ui = useUi();
  const [src] = useData(api.goalSources);
  const m = mid ? (g.milestones || []).find((x) => x.id === mid) : undefined;
  const [name, setName] = useState(m?.name || "");
  const [day, setDay] = useState(m?.day || addDays(today, 30));
  const [note, setNote] = useState(m?.note || "");
  const [mode, setMode] = useState<MeasureMode>(m?.measure ? (m.measure.source.type === "manual" ? "manual" : "reg") : "none");
  const [target, setTarget] = useState(m?.measure ? String(m.measure.target) : "");
  const [dir, setDir] = useState<"ge" | "le">(m?.measure?.direction || "ge");
  const [regId, setRegId] = useState<number | undefined>(m?.measure?.source.registry_id);
  const [viewId, setViewId] = useState<number | null | undefined>(m?.measure?.source.view_id);
  const [cur, setCur] = useState("");
  const [links, setLinks] = useState<MsLinkDraft[]>(m?.links || []);
  const [done, setDone] = useState(!!m?.manual_done);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode === "reg" && !regId && src?.registries.length) setRegId(src.registries[0].id);
  }, [mode, regId, src]);

  const reg = src?.registries.find((r) => r.id === regId);
  const addLink = (type: MsLink["type"], id: number, name: string) => {
    if (!links.some((l) => l.type === type && l.id === id)) setLinks([...links, { type, id, name, done: 0, total: 1, planned: type === "template" }]);
  };
  const pickReg = (rid: number) => { setRegId(rid); setViewId(null); };
  const save = async () => {
    const measure = mode === "none" ? null : {
      target: target.replace(/\s/g, "").replace(",", "."), direction: dir,
      source: mode === "manual" ? { type: "manual" } : { type: "reg", registry_id: regId, view_id: viewId || null } as GoalSource,
    };
    const body = { name, day, note, measure, links: links.map((l) => ({ type: l.type, id: l.id, ...(l.label ? { label: l.label } : {}) })), done };
    setBusy(true);
    try {
      let res: Goal;
      if (mid) res = await api.patchMilestone(mid, body);
      else res = await api.createMilestone(g.id, { ...body, done: undefined });
      const saved = mid ? (res.milestones || []).find((x) => x.id === mid) : (res.milestones || []).find((x) => x.name === name.trim() && x.day === day);
      if (mode === "manual" && cur.trim() && saved) await api.goalValue(g.id, { value: cur.replace(/\s/g, "").replace(",", "."), milestone_id: saved.id });
      ui.toast(mid ? `Веха «${name}» сохранена` : `Веха «${name}» добавлена`, { undoLast: true });
      closed();
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };
  const remove = () => {
    if (!mid) return;
    api.deleteMilestone(mid).then(() => { ui.toast(`Веха «${m?.name}» удалена`, { undoLast: true }); closed(); }).catch(ui.fail);
  };
  const ready = !busy && !!name.trim() && !!day && (mode === "none" || !!target.trim());
  return { src, reg, m, name, setName, day, setDay, note, setNote, mode, setMode, target, setTarget, dir, setDir, regId, pickReg, viewId, setViewId, cur, setCur,
    links, setLinks, addLink, done, setDone, ready, save, remove };
}

function MilestoneEditor({ g, mid, today, onClose, onSaved }: { g: Goal; mid: number | null; today: string; onClose: () => void; onSaved: () => void }) {
  const { src, reg, m, name, setName, day, setDay, note, setNote, mode, setMode, target, setTarget, dir, setDir, regId, pickReg, viewId, setViewId, cur, setCur,
    links, setLinks, addLink, done, setDone, ready, save, remove } = useMilestone(g, mid, today, () => { onSaved(); onClose(); });
  const pickLink = (v: string) => {
    const [t, i] = v.split(":"), id = Number(i);
    if (!v || !src) return;
    addLink(t as MsLink["type"], id, (t === "task" ? src.tasks.find((x) => x.id === id)?.title : (t === "chain" ? src.chains : src.templates).find((x) => x.id === id)?.name) || "");
  };
  const optVal = (l: { type: string; id: number; label?: string }) => `${l.type}:${l.id}${l.label ? ":" + l.label : ""}`;
  return (
    <section className="panel ved" aria-label={mid ? `Веха «${m?.name || ""}»` : "Новая веха"} data-testid="ms-editor">
      <div className="ph"><b>{mid ? "Веха" : "Новая веха"}</b><span className="muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>цели «{g.name}»</span>
        <button className="btn sm ghost x" aria-label="Закрыть правку вехи" onClick={onClose}><Icon n="x" size={14} /></button></div>
      <div className="pb">
        <div className="field"><label htmlFor="ms-name">Название</label><input id="ms-name" className="inp" value={name} placeholder="Например, «Накоплено 300 тыс.»" onChange={(e) => setName(e.target.value)} autoFocus={!mid} /></div>
        <div className="frow c2">
          <div className="field"><label htmlFor="ms-day">Дата</label><input id="ms-day" className="inp num" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></div>
          <p className="help">{m?.why ? <>Откуда дата: {m.why}</> : m?.origin === "hermes" ? "Предложил Гермес" : "Даты вех Гермес считает по правилам цели — «Пересчитать вехи»."}</p>
        </div>
        <div className="field"><label htmlFor="ms-note">Описание <span className="muted">(необязательно)</span></label><input id="ms-note" className="inp" value={note} placeholder="5 партий по 20, выживает 80%" onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      <div className="pb">
        <h3>Мера</h3>
        <span className="seg" role="radiogroup" aria-label="Мера">
          {([["none", "без меры"], ["reg", "по реестру"], ["manual", "вручную"]] as [MeasureMode, string][]).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? "on" : ""}
              disabled={k === "reg" && !src?.registries.length} onClick={() => setMode(k)}>{l}</button>
          ))}
        </span>
        {mode === "none" && <p className="help">Без меры веха выполнена, когда готовы все привязанные цепочки и задачи, или когда вы отметите её сами.</p>}
        {mode === "reg" && reg && (
          <div className="frow c2">
            <div className="field"><label htmlFor="ms-reg">Реестр</label>
              <select id="ms-reg" className="inp" value={regId} onChange={(e) => pickReg(Number(e.target.value))}>
                {src!.registries.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
            <div className="field"><label htmlFor="ms-view">Вкладка</label>
              <select id="ms-view" className="inp" value={viewId ?? ""} onChange={(e) => setViewId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Все записи</option>{reg.views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
          </div>
        )}
        {mode !== "none" && (
          <div className="frow cfit">
            <div className="field"><label htmlFor="ms-target">{mode === "reg" ? "Цель, записей" : "Цель"}</label><input id="ms-target" className="inp num" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
            <div className="field"><span>Направление</span><span className="seg">
              <button type="button" className={dir === "ge" ? "on" : ""} onClick={() => setDir("ge")}>не меньше</button>
              <button type="button" className={dir === "le" ? "on" : ""} onClick={() => setDir("le")}>не больше</button></span></div>
          </div>
        )}
        {mode === "manual" && (
          <div className="field"><label htmlFor="ms-cur">Сейчас</label><input id="ms-cur" className="inp num" inputMode="decimal" value={cur}
            placeholder={m?.measure?.value !== null && m?.measure?.value !== undefined ? num(m.measure.value) : "0"} onChange={(e) => setCur(e.target.value)} /></div>
        )}
        {m?.measure && mode !== "none" && <div className="now2"><span>{m.measure.text}</span><span className={sigChip(m.signal)}>{m.signal.text}</span></div>}
      </div>
      <div className="pb">
        <h3>Цепочки и задачи</h3>
        {links.length > 0 && (
          <div className="links2">
            {links.map((l) => (
              <div key={optVal(l)} className={"lk" + (l.planned ? " miss" : "")}>
                <span className="t">{l.name}<small>{l.type === "chain" ? "цепочка" : l.type === "task" ? "задача" : "не запущена · шаблон"}</small></span>
                {l.planned ? <span /> : <span className="pg"><i style={{ width: `${Math.round((l.done / Math.max(l.total, 1)) * 100)}%` }} /></span>}
                <span className="n">{l.planned ? "план" : `${l.done}/${l.total}`}</span>
                <button aria-label={`Отвязать ${l.name}`} onClick={() => setLinks(links.filter((x) => optVal(x) !== optVal(l)))}><Icon n="x" size={14} /></button>
              </div>
            ))}
          </div>
        )}
        <select className="inp" value="" aria-label="Привязать цепочку, задачу или шаблон" onChange={(e) => pickLink(e.target.value)}>
          <option value="">Привязать цепочку, задачу или шаблон</option>
          {src && <LinkOptions src={src} />}
        </select>
      </div>
      <div className="pb">
        {mid && (
          <label className="rowtg"><span>Выполнена<small>Отметить вручную, даже если мера не набрана</small></span>
            <button type="button" className={"tog" + (done ? " on" : "")} role="switch" aria-checked={done} aria-label="Выполнена" onClick={() => setDone(!done)} /></label>
        )}
        <div className="foot2">
          <button className="btn pri" disabled={!ready} onClick={save}>{mid ? "Сохранить" : "Добавить веху"}</button>
          <button className="btn" onClick={onClose}>Отмена</button>
          <span className="sp" />
          {mid && <button className="btn ghost" onClick={remove}>Удалить веху</button>}
        </div>
        <p className="help">Любую правку вехи можно откатить в журнале.</p>
      </div>
    </section>
  );
}

function LinkOptions({ src }: { src: GoalSources }) {
  return (
    <>
      {src.chains.length > 0 && <optgroup label="Цепочки">{src.chains.map((c) => <option key={c.id} value={`chain:${c.id}`}>{c.name}</option>)}</optgroup>}
      {src.templates.length > 0 && <optgroup label="Шаблон — ещё не запущенная цепочка">{src.templates.map((t) => <option key={t.id} value={`template:${t.id}`}>{t.name}</option>)}</optgroup>}
      {src.tasks.length > 0 && <optgroup label="Задачи">{src.tasks.map((t) => <option key={t.id} value={`task:${t.id}`}>{t.title}</option>)}</optgroup>}
    </>
  );
}
