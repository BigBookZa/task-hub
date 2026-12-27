// «Переносы» на телефоне (макет mockups/phone/carry.html): по каждой задаче — кружок «готово», сегодня, завтра, в беклог;
// остальное за точками.
import { useState } from "react";
import { Link } from "react-router-dom";
import { api, type TaskBrief } from "../api";
import { askHermes } from "../components/Chat";
import { Icon } from "../components/Icon";
import { noteOf, RepeatMark } from "../components/Repeat";
import { useData, useUi } from "../components/ui";
import { addDays, ordinal, PART_RU, plural, wdShort } from "../util";
import { Check, stepOf, useTaskActs } from "./tasks";
import { Bar, Blank, DaySheet, Sheet, Wait } from "./ui";

export default function PhoneCarry() {
  const ui = useUi();
  const [plan] = useData(() => api.day());
  const [act, setAct] = useState<TaskBrief | null>(null);
  const [date, setDate] = useState<TaskBrief | null>(null);
  const today = plan?.today || "";
  const acts = useTaskActs(today);
  const list = plan?.carry || [];
  const all = async (to: "today" | "backlog") => {
    try {
      const r = await api.resolveAll(to);
      ui.toast(`${r.moved} ${plural(r.moved, "задача", "задачи", "задач")} ${to === "today" ? "на сегодня" : "в беклоге"}`, { undoLast: true });
    } catch (e) { ui.fail(e); }
  };
  const run = (f: () => Promise<unknown>) => { setAct(null); void f(); };
  return (
    <>
      <Bar back="/more" title="Переносы" sub={list.length > 0 && <small>{list.length} {plural(list.length, "задача не закрылась", "задачи не закрылись", "задач не закрылись")} в свой день</small>} />
      <main>
        {!plan ? <Wait /> : list.length === 0 ? (
          <Blank icon="carry" title="Переносов нет" text="Всё, что было в плане, закрыто вовремя. Незакрытые задачи появятся здесь в 00:00."><Link className="btn" to="/">К плану дня</Link></Blank>
        ) : (
          <>
            {list.length > 1 && <div className="p-pad p-btns eq"><button className="btn" onClick={() => all("today")}>Все на сегодня</button><button className="btn" onClick={() => all("backlog")}>Все в беклог</button></div>}
            {list.map((t) => {
              const often = t.carry_count >= 3; // третий перенос подряд — честнее вернуть в беклог
              const was = t.carried_from ? `был в плане: ${wdShort(t.carried_from).toLowerCase()}${t.part ? `, ${PART_RU[t.part]}` : ""}` : "";
              return (
                <section key={t.id} className="p-cr" data-task={t.id} aria-label={t.title}>
                  <div className="h">
                    <Check t={t} onCheck={() => void acts.check(t)} />
                    <Link to={`/task/${t.id}`}>{t.title}<RepeatMark t={t} /><small>{[noteOf(t, today), was, stepOf(t)].filter(Boolean).join(" · ")}</small></Link>
                    <button className="p-ib" onClick={() => setAct(t)} aria-label={`Ещё действия: ${t.title}`}><Icon n="dots" /></button>
                  </div>
                  {t.carry_count > 1 && <p className={often ? "ambt" : "muted"}>Переносится {ordinal(t.carry_count)} раз{often ? ". Если не срочно — верните в беклог." : ""}</p>}
                  <div className="p-btns eq">
                    <button className="btn" onClick={() => acts.plan(t, today)}>Сегодня</button>
                    <button className="btn" onClick={() => acts.plan(t, addDays(today, 1))}>Завтра</button>
                    <button className={"btn" + (often ? " pri" : "")} onClick={() => acts.backlog(t)}>В беклог</button>
                  </div>
                </section>
              );
            })}
          </>
        )}
      </main>
      {act && (
        <Sheet title={act.title} onClose={() => setAct(null)}>
          <button className="p-li ic" onClick={() => run(() => acts.check(act))}><Icon n="check" /><span className="p-x"><b>Готово</b></span></button>
          <button className="p-li ic" onClick={() => { setDate(act); setAct(null); }}><Icon n="planned" /><span className="p-x"><b>Другая дата</b></span></button>
          <button className="p-li ic" onClick={() => run(() => askHermes(act.id, "Разбей эту задачу на шаги чек-листа").catch(ui.fail))}><Icon n="list" /><span className="p-x"><b>Разбить на шаги с Гермесом</b></span></button>
          <button className="p-li ic" onClick={() => run(() => acts.archive(act))}><Icon n="archive" /><span className="p-x"><b>В архив</b></span></button>
          <button className="p-li ic danger" onClick={() => run(() => acts.remove(act))}><Icon n="trash" /><span className="p-x"><b>Удалить</b></span></button>
        </Sheet>
      )}
      {date && <DaySheet label="Перенести на день" today={today} sel={null} min={today} onPick={(d) => void acts.plan(date, d)} onClose={() => setDate(null)} />}
    </>
  );
}
