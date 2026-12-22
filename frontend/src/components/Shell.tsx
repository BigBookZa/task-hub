// Оболочка: навигация слева, рабочая область, панель Гермеса справа (сворачивается: кнопка, клавиша H).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { api } from "../api";
import { Chat } from "./Chat";
import { useHermes } from "./HermesBar";
import { Icon } from "./Icon";
import { useData } from "./ui";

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
      {it("/goals", "goals", "Цели", c?.goals)}
      {it("/", "day", "Мой день", c?.day_open, ["/task/"])}
      {it("/carry", "carry", "Переносы", c?.carry)}
      {it("/backlog", "backlog", "Беклог и идеи", c ? c.backlog + c.ideas : 0)}
      <div className="nh">Конвейер</div>
      {it("/chains", "chains", "Цепочки", c?.chains)}
      {it("/templates", "templates", "Шаблоны", c ? c.templates + c.types : 0, ["/types"])}
      <div className="nh">Реестры</div>
      {(c?.registries || []).map((r) => (
        <NavLink key={r.id} to={`/r/${r.id}`} className={() => "it" + (location.pathname.match(/^\/r\/(\d+)/)?.[1] === String(r.id) ? " on" : "")}>
          <Icon n={r.icon} />{r.name}{r.count ? <span className="num">{r.count}</span> : null}
        </NavLink>
      ))}
      <NavLink to="/registries/new" className={({ isActive }) => "it add" + (isActive ? " on" : "")}><Icon n="plus" />Реестр</NavLink>
      <div className="nh">Знания</div>
      <NavLink to="/kb" className={({ isActive }) => "it" + (isActive || location.pathname.startsWith("/kb/") ? " on" : "")}>
        <Icon n="kb" />Справочник
        {c?.kb_pending ? <span className="navpend" title="Правки Гермеса ждут решения">{c.kb_pending} {c.kb_pending === 1 ? "правка" : c.kb_pending < 5 ? "правки" : "правок"}</span>
          : c?.kb ? <span className="num">{c.kb}</span> : null}
      </NavLink>
      {it("/journal", "journal", "Журнал Гермеса")}
      <div className="foot">
        {it("/settings", "settings", "Настройки")}
        <button className="btn ghost sm" onClick={flip}><Icon n={theme === "dark" ? "sun" : "moon"} />{theme === "dark" ? "Светлая тема" : "Тёмная тема"}</button>
      </div>
    </nav>
  );
}

/** Панель Гермеса: чат (общий или этой задачи) с его действиями, «Откатить» и «Подтвердить». В шапке — только связь:
 * что он делает прямо сейчас, видно в строке сверху. */
function Hermes({ taskId, taskTitle, loading, onFold }: { taskId?: number; taskTitle?: string; loading?: boolean; onFold: () => void }) {
  const connected = !!useHermes()?.connected;
  return (
    <aside className="aside" aria-label="Гермес">
      <div className="ah">
        <i className="av">Г</i>
        <div><b>Гермес</b><span>{taskId ? (connected ? "по этой задаче" : "по этой задаче · не подключён") : connected ? "в сети" : "не подключён"}</span></div>
        {!taskId && <Link className="r btn sm ghost" to="/journal">Журнал</Link>}
        <button className="btn sm ghost hcol" onClick={onFold} title="Свернуть панель (H)" aria-label="Свернуть панель Гермеса"><Icon n="fold" /></button>
      </div>
      {/* пока задача грузится, чата нет: иначе сообщение ушло бы в общий чат */}
      {loading ? <div className="st" /> : <Chat taskId={taskId} taskTitle={taskTitle} connected={connected} />}
    </aside>
  );
}

export function Shell({ children, aside = "normal", hermes, side }: {
  children: ReactNode; aside?: "normal" | "wide" | "none"; hermes?: { taskId?: number; today?: string; taskTitle?: string; loading?: boolean };
  /** Своя правая колонка вместо Гермеса — карточка записи на страницах реестров. */
  side?: ReactNode;
}) {
  const [off, setOff] = useState(() => localStorage.getItem("th-herm") === "off");
  const [c] = useData(api.counts);
  // сообщение Гермесу с кнопки на экране — панель разворачивается, чтобы был виден ответ
  useEffect(() => {
    const open = () => setOff((v) => { if (v) localStorage.setItem("th-herm", "on"); return false; });
    window.addEventListener("th-chat", open);
    return () => window.removeEventListener("th-chat", open);
  }, []);
  const toggle = useCallback(() => setOff((v) => {
    localStorage.setItem("th-herm", v ? "on" : "off");
    return !v;
  }), []);
  useEffect(() => {
    if (aside === "none" || side) return;
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input,textarea,select,[contenteditable]") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "h" || e.key === "H" || e.key === "р" || e.key === "Р") { e.preventDefault(); toggle(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [aside, toggle, side]);
  const cls = aside === "none" ? "app no-aside" : side ? "app" : off ? "app herm-off" : aside === "wide" ? "app wide-aside" : "app";
  return (
    <div className={cls}>
      <Nav />
      <main className="main">{children}</main>
      {aside !== "none" && side}
      {aside !== "none" && !side && (off ? (
        <aside className="aside"><button className="hstrip" onClick={toggle} title={c?.proposals ? `Ждут подтверждения: ${c.proposals}. Развернуть Гермеса (H)` : "Развернуть Гермеса (H)"} aria-label="Развернуть панель Гермеса"><i className="av sm">Г</i>{c?.proposals ? <b className="num" aria-label={`ждут подтверждения: ${c.proposals}`}>{c.proposals}</b> : null}<Icon n="unfold" /></button></aside>
      ) : (
        <Hermes taskId={hermes?.taskId} taskTitle={hermes?.taskTitle} loading={hermes?.loading} onFold={toggle} />
      ))}
    </div>
  );
}
