// «Журнал Гермеса»: все действия Гермеса и расписания (а по фильтру — и ваши) с «Откатить».
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type Group } from "../api";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { Empty, useData, useUi } from "../components/ui";
import { hm, localDay, longDay, plural, relDay, SOURCE_RU } from "../util";

const WHO: [string, string][] = [["hs", "Гермес и расписание"], ["hermes", "Гермес"], ["system", "расписание"], ["me", "я"], ["", "все"]];

export default function Journal() {
  const ui = useUi();
  const [sp, setSp] = useSearchParams();
  const who = sp.get("actor") ?? "hs";
  const [source, setSource] = useState("");
  const [days, setDays] = useState(7);
  const [q, setQ] = useState("");
  const [counts] = useData(api.counts);
  const [rows] = useData(async () => {
    if (who === "hs") {
      const [a, b] = await Promise.all([api.journal({ actor: "hermes", source, days }), api.journal({ actor: "system", source, days })]);
      return [...a, ...b].sort((x, y) => (x.at < y.at ? 1 : -1));
    }
    return api.journal({ actor: who || undefined, source, days });
  }, [who, source, days]);
  const today = counts?.today || "";
  const list = useMemo(() => (rows || []).filter((g) => !q || (g.summary + " " + (g.detail || "")).toLowerCase().includes(q.toLowerCase())), [rows, q]);
  const byDay = useMemo(() => {
    const m = new Map<string, Group[]>();
    for (const g of list) m.set(localDay(g.at), [...(m.get(localDay(g.at)) || []), g]);
    return [...m.entries()];
  }, [list]);
  const st = counts?.hermes_today;
  const nothing = rows && rows.length === 0 && who === "hs" && !source;

  return (
    <Shell aside="none">
      <div className="scr-journal fill">
        <div className="top"><h1>Журнал Гермеса</h1><span className="sub">всё, что Гермес сделал сам, и как это отменить</span><span className="sp" />
          <label className="search"><Icon n="search" /><input placeholder="Задача, слово" value={q} onChange={(e) => setQ(e.target.value)} /></label></div>
        {nothing ? (
          <div className="scroll" style={{ display: "flex" }}>
            <Empty icon="journal" title="Гермес ещё ничего не делал" text="Здесь появится каждое действие Гермеса — из чата, из Telegram и по расписанию — с кнопкой «Откатить». Удаление и массовые изменения он сначала показывает на подтверждение.">
              <Link className="btn" to="/settings#hermes">Что ему можно — в настройках</Link>
              <button className="btn ghost" onClick={() => setSp({ actor: "me" })}>Мои изменения</button>
            </Empty>
          </div>
        ) : (
          <div className="fill">
            {st && <div className="stat"><span className="chip">сегодня изменений: <b className="num" style={{ color: "var(--ink)", fontWeight: 600 }}>{st.today}</b></span>{st.undone_today > 0 && <span className="chip">{st.undone_today} откачено</span>}</div>}
            <div className="toolbar">
              <label className="filter">Кто:<select value={who} onChange={(e) => setSp(e.target.value === "hs" ? {} : { actor: e.target.value })}>{WHO.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="filter">Откуда:<select value={source} onChange={(e) => setSource(e.target.value)}><option value="">все</option><option value="telegram">Telegram</option><option value="mcp">MCP</option><option value="schedule">расписание</option><option value="web">веб</option></select></label>
              <label className="filter">Период:<select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={1}>сутки</option><option value={7}>7 дней</option><option value={30}>30 дней</option><option value={365}>год</option></select></label>
            </div>
            <div className="lw">
              {byDay.length === 0 && <Empty sm icon="journal" title="За этот период ничего нет" />}
              {byDay.map(([d, gs]) => (
                <div key={d}>
                  <div className="day">{today ? relDay(d, today).replace(/^./, (c) => c.toUpperCase()) + ", " + longDay(d).split(", ")[1] : d}<span className="ln" /></div>
                  {gs.map((g) => (
                    <div key={g.group_id} className={"ev" + (g.undone_by ? " undone" : "")}>
                      <time className="num">{hm(g.at)}</time>
                      <span><span className={"chip" + (g.source === "telegram" ? " acc" : "")}>{g.actor === "me" ? "вы · " : ""}{SOURCE_RU[g.source] || g.source}</span></span>
                      <span className="w1"><b>{g.summary}</b>{(g.detail || g.undo_of) && <small>{g.undo_of ? "откат действия" : ""}{g.undo_of && g.detail ? " · " : ""}{g.detail}{g.count > 1 ? ` · ${g.count} ${plural(g.count, "изменение", "изменения", "изменений")}` : ""}</small>}</span>
                      <span className="tool">{g.tool && <code>{g.tool}</code>}</span>
                      <span className="r">{g.undone_by ? <span className="muted">откачено</span>
                        : g.undo_of ? (g.task_ids[0] ? <Link to={`/task/${g.task_ids[0]}`}>Открыть</Link> : null)
                        : <button className="undo" onClick={() => ui.undo(g.group_id)}>Откатить</button>}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
