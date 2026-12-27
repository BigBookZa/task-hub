// «Разобрать переносы»: по каждой задаче — готово, на дату, в беклог, в архив или удалить.
import { Link } from "react-router-dom";
import { api, type TaskBrief } from "../api";
import { noteOf, RepeatMark } from "../components/Repeat";
import { Shell } from "../components/Shell";
import { useMoved } from "../components/ChainMove";
import { DateSeg, Empty, useCheck, useData, useUi } from "../components/ui";
import { ordinal, PART_RU, plural, statusClass, wdShort } from "../util";

export default function Carry() {
  const ui = useUi();
  const [plan] = useData(() => api.day());
  const list = plan?.carry || [];
  const all = async (to: "today" | "backlog") => {
    try {
      const r = await api.resolveAll(to);
      ui.toast(`${r.moved} ${plural(r.moved, "задача", "задачи", "задач")} ${to === "today" ? "на сегодня" : "в беклоге"}`, { undoLast: true });
    } catch (e) { ui.fail(e); }
  };
  return (
    <Shell hermes={{ today: plan?.today }}>
      <div className="scr-carry fill">
        <div className="top">
          <h1>Разобрать переносы</h1>
          {list.length > 0 && <span className="sub">{list.length} {plural(list.length, "задача", "задачи", "задач")}</span>}
          <span className="sp" />
          {list.length > 0 && <><button className="btn" onClick={() => all("today")}>Все на сегодня</button><button className="btn" onClick={() => all("backlog")}>Все в беклог</button></>}
        </div>
        <p className="lead">Сюда в 00:00 попадают задачи, которые были в плане дня и не закрылись. Сделали, но не отметили — нажмите «Готово». Остальные перенесите на дату, верните в беклог, уберите в архив или удалите.</p>
        {plan && list.length === 0 ? (
          <div className="scroll" style={{ display: "flex" }}>
            <Empty icon="carry" title="Переносов нет" text="Всё, что было в плане, закрыто вовремя. Незакрытые задачи появятся здесь в 00:00.">
              <Link className="btn" to="/">К плану дня</Link>
            </Empty>
          </div>
        ) : (
          <div className="scroll"><div className="cards">{list.map((t) => <Card key={t.id} t={t} today={plan!.today} />)}</div></div>
        )}
      </div>
    </Shell>
  );
}

function Card({ t, today }: { t: TaskBrief; today: string }) {
  const ui = useUi();
  const check = useCheck();
  const moved = useMoved();
  const go = async (f: () => Promise<unknown>, msg: string) => {
    try { await f(); ui.toast(msg, { undoLast: true }); } catch (e) { ui.fail(e); }
  };
  return (
    <div className="cr" data-task={t.id}>
      <div className="h"><button className={statusClass(t)} onClick={() => check(t)} aria-label="Отметить готовой" title="Готово" /><b><Link to={`/task/${t.id}`}>{t.title}</Link><RepeatMark t={t} /></b>
        <div className="r">
          {t.carry_count > 1 && <span className="chip amb">переносится {ordinal(t.carry_count)} раз</span>}
          <button className="btn sm teal" onClick={() => check(t)}>Готово</button>
        </div>
      </div>
      <div className="m">
        {t.carried_from && <span className="chip">был в плане: {wdShort(t.carried_from).toLowerCase()}{t.part ? " · " + PART_RU[t.part] : ""}</span>}
        <span className="chip">{t.chain ? `${t.chain.name} · шаг ${t.chain.pos}` : "без цепочки"}</span>
        {noteOf(t, today) && <span className="chip amb">{noteOf(t, today)}</span>}
        {t.tag && <span className="chip">{t.tag}</span>}
        {t.type && <span className="chip">тип: {t.type.name}</span>}
      </div>
      <div className="a">
        <span className="muted" style={{ fontSize: 12.5 }}>Перенести на</span>
        <DateSeg today={today} onPick={async (d) => { try { moved(await api.plan(t.id, d), `«${t.title}» запланирована`); } catch (e) { ui.fail(e); } }} />
        <span className="vsep" />
        <button className={"btn sm" + (t.carry_count >= 3 ? " pri" : "")} onClick={() => go(() => api.backlog(t.id), `«${t.title}» в беклоге`)}>В беклог</button>
        <button className="btn sm" onClick={() => go(() => api.archive(t.id), `«${t.title}» в архиве`)}>В архив</button>
        <button className="btn sm ghost danger" onClick={() => go(() => api.deleteTask(t.id), `Удалено: «${t.title}»`)}>Удалить</button>
      </div>
    </div>
  );
}
