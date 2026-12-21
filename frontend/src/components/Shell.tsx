// Оболочка: навигация слева, рабочая область, панель Гермеса справа (сворачивается: кнопка, клавиша H).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { api, type Group } from "../api";
import { hm, localDay, relDay } from "../util";
import { Icon } from "./Icon";
import { Empty, useData, useUi } from "./ui";

function Nav() {
  const [c] = useData(api.counts);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || "light");
  const flip = () => {
    const t = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    localStorage.setItem("th-theme", t);
    setTheme(t);
  };
  const it = (to: string, icon: string, label: string, n?: number, also?: string[]) => (
    <NavLink to={to} className={({ isActive }) => "it" + (isActive || also?.some((p) => location.pathname.startsWith(p)) ? " on" : "")}>
      <Icon n={icon} />{label}{n ? <span className="num">{n}</span> : null}
    </NavLink>
  );
  return (
    <nav className="nav" aria-label="Разделы">
      <Link className="brand" to="/"><i />Task Hub</Link>
      {it("/", "day", "Мой день", c?.day_open, ["/task/"])}
      {it("/carry", "carry", "Переносы", c?.carry)}
      {it("/backlog", "backlog", "Беклог и идеи", c ? c.backlog + c.ideas : 0)}
      <div className="nh">Конвейер</div>
      {it("/chains", "chains", "Цепочки", c?.chains)}
      {it("/templates", "templates", "Шаблоны", c ? c.templates + c.types : 0, ["/types"])}
      <div className="nh">Знания</div>
      {it("/journal", "journal", "Журнал Гермеса")}
      <div className="foot">
        {it("/settings", "settings", "Настройки")}
        <button className="btn ghost sm" onClick={flip}><Icon n={theme === "dark" ? "sun" : "moon"} />{theme === "dark" ? "Светлая тема" : "Тёмная тема"}</button>
      </div>
    </nav>
  );
}

/** Действия Гермеса по контексту — из журнала, у каждого «Откатить». */
function Hermes({ label, taskId, today, onFold }: { label: string; taskId?: number; today?: string; onFold: () => void }) {
  const ui = useUi();
  const [acts] = useData(() => api.journal({ actor: "hermes", task_id: taskId, days: 2 }), [taskId]);
  const [meta] = useData(api.meta);
  const connected = !!meta?.mcp.last_call;
  const shown = (acts || []).slice(0, 12);
  const byDay = new Map<string, Group[]>();
  for (const g of shown) {
    const d = localDay(g.at);
    byDay.set(d, [...(byDay.get(d) || []), g]);
  }
  return (
    <aside className="aside" aria-label="Гермес">
      <div className="ah">
        <i className="av">Г</i>
        <div><b>Гермес</b><span>{connected ? label : "не подключён"}</span></div>
        <Link className="r btn sm ghost" to="/journal">Журнал</Link>
        <button className="btn sm ghost hcol" onClick={onFold} title="Свернуть панель (H)" aria-label="Свернуть панель Гермеса"><Icon n="fold" /></button>
      </div>
      {shown.length ? (
        <div className="st">
          {[...byDay.entries()].map(([d, gs]) => (
            <div key={d} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="st-day">{today ? relDay(d, today).replace(/^./, (x) => x.toUpperCase()) : d}</span>
              <div className="acts2">
                {gs.map((g) => (
                  <div key={g.group_id}>
                    <i className="ok" />
                    <span className="tx"><span className={g.undone_by ? "gone" : ""}>{g.summary}</span><small>{hm(g.at)} · {g.source === "telegram" ? "Telegram" : g.source === "schedule" ? "по расписанию" : "MCP"}</small></span>
                    {g.undone_by ? <span className="muted" style={{ fontSize: 12.5 }}>откачено</span>
                      : <button className="undo" onClick={() => ui.undo(g.group_id)}>Откатить</button>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="st" style={{ justifyContent: "center" }}>
          {connected
            ? <Empty sm avatar title={taskId ? "Гермес эту задачу не трогал" : "Гермес на связи"} text="Здесь появятся его действия — с кнопкой «Откатить»." />
            : <Empty sm avatar title="Гермес ещё не подключён" text="Он подключится по MCP после установки на VPS. Его действия появятся здесь — с кнопкой «Откатить» у каждого." />}
        </div>
      )}
      <div className="comp" aria-disabled="true">
        <div className="ph2">Написать Гермесу…</div>
        <div className="rw"><span className="chip">@ задача</span><span className="chip">/ команда</span><span className="send" title="Чат заработает, когда Гермес будет подключён"><Icon n="up" size={14} /></span></div>
      </div>
    </aside>
  );
}

export function Shell({ children, aside = "normal", hermes }: {
  children: ReactNode; aside?: "normal" | "wide" | "none"; hermes?: { label: string; taskId?: number; today?: string };
}) {
  const [off, setOff] = useState(() => localStorage.getItem("th-herm") === "off");
  const toggle = useCallback(() => setOff((v) => {
    localStorage.setItem("th-herm", v ? "on" : "off");
    return !v;
  }), []);
  useEffect(() => {
    if (aside === "none") return;
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input,textarea,select,[contenteditable]") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "h" || e.key === "H" || e.key === "р" || e.key === "Р") { e.preventDefault(); toggle(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [aside, toggle]);
  const cls = aside === "none" ? "app no-aside" : off ? "app herm-off" : aside === "wide" ? "app wide-aside" : "app";
  return (
    <div className={cls}>
      <Nav />
      <main className="main">{children}</main>
      {aside !== "none" && (off ? (
        <aside className="aside"><button className="hstrip" onClick={toggle} title="Развернуть Гермеса (H)" aria-label="Развернуть панель Гермеса"><i className="av sm">Г</i><Icon n="unfold" /></button></aside>
      ) : (
        <Hermes label={hermes?.label || "в сети"} taskId={hermes?.taskId} today={hermes?.today} onFold={toggle} />
      ))}
    </div>
  );
}
