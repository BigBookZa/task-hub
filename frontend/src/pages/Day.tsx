// «Мой день»: полоса «Сейчас», вкладки по частям дня, переносы со вчера, список задач. Клавиши X S C J K Enter.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, type Part, type TaskBrief } from "../api";
import { askHermes, ProposalCard } from "../components/Chat";
import { Icon } from "../components/Icon";
import { sigChip } from "./Goals";
import { Shell } from "../components/Shell";
import { NewTask } from "../components/NewTask";
import { Empty, useData, useUi } from "../components/ui";
import { addDays, chainLabel, hh, hm, longDay, PART_TITLE, shortDay, statusClass } from "../util";

type Tab = "all" | Part | "waiting" | "done";
const TABS: [Tab, string][] = [["all", "Все"], ["morning", "Утро"], ["day", "День"], ["evening", "Вечер"], ["waiting", "Ждут"], ["done", "Готово"]];

const isWaiting = (t: TaskBrief) => t.state !== "done" && t.waiting.some((w) => w.hard);

export default function Day() {
  const ui = useUi();
  const nav = useNavigate();
  const [plan] = useData(() => api.day());
  const [tab, setTab] = useState<Tab>("all");
  const [sel, setSel] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const items = useMemo(() => {
    const xs = plan?.items || [];
    if (tab === "all") return xs;
    if (tab === "waiting") return xs.filter(isWaiting);
    if (tab === "done") return xs.filter((t) => t.state === "done");
    return xs.filter((t) => t.part === tab);
  }, [plan, tab]);

  const groups = useMemo(() => {
    const out: { part: Part | null; items: TaskBrief[] }[] = [];
    for (const t of items) {
      const last = out[out.length - 1];
      if (last && last.part === t.part) last.items.push(t);
      else out.push({ part: t.part, items: [t] });
    }
    return out;
  }, [items]);

  const now = plan?.items.find((t) => t.id === plan.now_id) || null;

  const complete = async (t: TaskBrief) => {
    try {
      if (t.state === "done") {
        await api.reopen(t.id);
        ui.toast(`«${t.title}» снова в работе`, { undoLast: true });
      } else {
        const r = await api.complete(t.id);
        const freed = r.freed?.length ? ` · больше не ждёт: «${r.freed[0].title}»` : "";
        ui.toast(`Готово: «${t.title}»${freed}`, { undoLast: true });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) ui.toast(`Сначала нужно закрыть: ${e.message.replace(/^Ждёт: /, "")}`, { err: true });
      else ui.fail(e);
    }
  };

  const move = async (t: TaskBrief, to: "today" | "tomorrow" | "backlog") => {
    try {
      if (to === "backlog") await api.backlog(t.id);
      else await api.plan(t.id, to === "today" ? plan!.today : addDays(plan!.today, 1));
      ui.toast(to === "backlog" ? `«${t.title}» в беклоге` : `«${t.title}» — ${to === "today" ? "на сегодня" : "на завтра"}`, { undoLast: true });
    } catch (e) {
      ui.fail(e);
    }
  };

  // клавиши
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (adding || el.closest("input,textarea,select,[contenteditable],.dlg") || e.ctrlKey || e.metaKey || e.altKey) return;
      const flat = items;
      const i = flat.findIndex((t) => t.id === sel);
      const key = e.key.toLowerCase();
      if (key === "j" || key === "о" || e.key === "ArrowDown") { e.preventDefault(); setSel(flat[Math.min(i + 1, flat.length - 1)]?.id ?? null); }
      else if (key === "k" || key === "л" || e.key === "ArrowUp") { e.preventDefault(); setSel(flat[Math.max(i - 1, 0)]?.id ?? null); }
      else if ((key === "x" || key === "ч") && i >= 0) { e.preventDefault(); complete(flat[i]); }
      else if ((key === "s" || key === "ы") && i >= 0) { e.preventDefault(); move(flat[i], "tomorrow"); }
      else if (key === "c" || key === "с") { e.preventDefault(); setAdding(true); }
      else if (e.key === "Enter" && i >= 0) { e.preventDefault(); nav(`/task/${flat[i].id}`); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (!plan) return <Shell><div className="top"><h1>Мой день</h1></div></Shell>;

  const carry = plan.carry;
  const empty = plan.items.length === 0;
  const doneSegs = now?.checklist ? Math.round((now.checklist.done / Math.max(now.checklist.total, 1)) * 20) : 0;

  return (
    <Shell hermes={{ today: plan.today }}>
      <div className="scr-day fill">
        <div className="top">
          <h1>Мой день</h1><span className="sub">{longDay(plan.day)}</span><span className="sp" />
          <button className="btn" onClick={() => setAdding(true)}>+ Задача</button>
          <button className="btn pri" onClick={() => askHermes(undefined, "Собери мне день: посмотри план, переносы, беклог и цепочки и предложи план на сегодня одним списком на подтверждение").catch(ui.fail)} title="Гермес предложит план дня — применится после «Подтвердить»">Собрать день</button>
        </div>

        {plan.goal && (
          <Link className="goalbar" to={`/goals/${plan.goal.id}`} data-testid="goal-strip">
            <Icon n="goals" size={15} /><b>{plan.goal.name}</b>
            <span className="gp"><i style={{ width: `${Math.round(plan.goal.progress * 100)}%`, background: plan.goal.color === "red" ? "var(--red)" : plan.goal.color === "amber" ? "var(--amb)" : "var(--teal)" }} /></span>
            <span className="gm">{plan.goal.next_milestone ? `веха «${plan.goal.next_milestone.name}» · ${shortDay(plan.goal.next_milestone.day)}` : `${plan.goal.value_text} ${plan.goal.of_text}`}</span>
            <span className={plan.goal.signal.level === "ok" || plan.goal.signal.level === "none" ? "chip" : sigChip(plan.goal.signal)}>{plan.goal.signal.level === "ok" ? "по плану" : plan.goal.signal.text}</span>
            <span className="go">к цели →</span>
          </Link>
        )}
        {(plan.goal_proposals || []).length > 0 && <div className="dprop">{plan.goal_proposals!.map((p) => <ProposalCard key={p.id} p={p} />)}</div>}

        {empty && !carry.length ? (
          <div className="scroll" style={{ display: "flex" }}>
            <Empty icon="day" title="На сегодня задач нет"
              text="Добавьте задачу, запустите шаблон цепочки на сегодня или нажмите «Собрать день» — Гермес предложит план из беклога и цепочек.">
              <button className="btn pri" onClick={() => setAdding(true)}>+ Задача</button>
              <Link className="btn" to="/templates">Запустить шаблон</Link>
            </Empty>
          </div>
        ) : (
          <div className="fill">
            {now && (
              <div className="now" data-testid="now">
                <div>
                  <small>Сейчас{now.chain ? ` · ${now.chain.name}, шаг ${now.chain.pos} из ${now.chain.total}` : now.part ? ` · ${PART_TITLE[now.part].toLowerCase()}` : ""}</small>
                  <b>{now.title}</b>
                </div>
                <div className="acts">
                  <button className="btn teal" onClick={() => complete(now)}>Готово</button>
                  <Link className="btn" to={`/task/${now.id}`}>Открыть</Link>
                </div>
                {now.checklist && now.checklist.total > 0 && (
                  <div className="segs" title={`${now.checklist.done} из ${now.checklist.total}`}>
                    {Array.from({ length: 20 }, (_, i) => <i key={i} className={i < doneSegs ? "f" : ""} />)}
                  </div>
                )}
              </div>
            )}
            <div className="tabs" style={{ marginTop: now ? 14 : 0 }} role="tablist">
              {TABS.map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {l}<span className="num">{plan.counts[k]}</span>
                </button>
              ))}
            </div>
            {carry.length > 0 && (
              <div className="carry">
                {carry.length === 1 ? "Со вчера не закрыта:" : `Не закрыто: ${carry.length} ·`} <b>{carry[0].title}</b>
                <div className="a">
                  <button className="btn sm" onClick={() => move(carry[0], "today")}>Сегодня</button>
                  <button className="btn sm" onClick={() => move(carry[0], "tomorrow")}>Завтра</button>
                  <button className="btn sm" onClick={() => move(carry[0], "backlog")}>В беклог</button>
                  <Link className="btn sm ghost" to="/carry">Все переносы</Link>
                </div>
              </div>
            )}
            <div className="scroll">
              {items.length === 0 ? (
                <Empty sm icon="day" title={tab === "done" ? "Пока ничего не готово" : tab === "waiting" ? "Никто ничего не ждёт" : "Пусто"} />
              ) : (
                <div className="list" role="list">
                  {groups.map((g, gi) => (
                    <div key={gi}>
                      <div className="gh">{g.part ? `${PART_TITLE[g.part]} · ${hh(plan.parts[g.part][0])}–${hh(plan.parts[g.part][1])}` : "Без части дня"}<span className="ln" /></div>
                      {g.items.map((t) => <Row key={t.id} t={t} sel={t.id === sel} nowId={plan.now_id} onCheck={() => complete(t)} />)}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="keys"><span><kbd>X</kbd> готово</span><span><kbd>S</kbd> на завтра</span><span><kbd>H</kbd> Гермес</span><span><kbd>C</kbd> задача</span><span><kbd>J</kbd> <kbd>K</kbd> вверх-вниз</span></div>
          </div>
        )}
      </div>
      {adding && <NewTask today={plan.today} onClose={() => setAdding(false)} open={false} />}
    </Shell>
  );
}

function Row({ t, sel, nowId, onCheck }: { t: TaskBrief; sel: boolean; nowId: number | null; onCheck: () => void }) {
  const nav = useNavigate();
  const right = t.checklist && t.id === nowId && t.state !== "done"
    ? `${t.checklist.done}/${t.checklist.total}`
    : t.state === "done" && t.done_at ? hm(t.done_at)
    : t.time || (t.until_day ? `до ${shortDay(t.until_day)}` : "");
  const label = chainLabel(t);
  return (
    <div role="listitem" className={"row" + (t.state === "done" ? " x" : "") + (sel ? " sel" : "")} data-task={t.id}
      onClick={(e) => !(e.target as HTMLElement).closest("button") && nav(`/task/${t.id}`)}>
      <button className={statusClass(t, nowId)} onClick={onCheck} aria-label={t.state === "done" ? "Вернуть в работу" : "Отметить готовой"} title={t.state === "done" ? "Вернуть в работу" : "Готово (X)"} />
      <span className="t">{t.title}{t.goal && <span className="gmark" title={`Ведёт к вехе «${t.goal.milestone}» цели «${t.goal.goal}»`} aria-label={`Ведёт к цели «${t.goal.goal}»`}><Icon n="goals" size={13} /></span>}{isWaiting(t) && <span className="w">ждёт</span>}</span>
      {label ? <span className="chip">{label}</span> : <span />}
      <span className="tm num">{right}</span>
    </div>
  );
}
