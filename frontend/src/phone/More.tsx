// «Ещё» (макет mockups/phone/more.html): всё, чего нет в нижнем меню.
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Icon } from "../components/Icon";
import { useData } from "../components/ui";
import { plural } from "../util";
import { Bar } from "./ui";

/** Цвет строки состояния телефона — как у шапки. */
export const paintTop = () => document.querySelector('meta[name="theme-color"]')?.setAttribute("content", document.documentElement.dataset.theme === "dark" ? "#15181D" : "#FFFFFF");

export default function PhoneMore() {
  const [c] = useData(api.counts);
  const [bal] = useData(api.balances);
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  const flip = () => {
    const t = dark ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    localStorage.setItem("th-theme", t);
    paintTop();
    setDark(!dark);
  };
  const low = (bal?.items || []).filter((x) => x.low).length;
  const it = (to: string, icon: string, label: string, right?: ReactNode) => (
    <Link className="p-li ic" to={to}><Icon n={icon} /><span className="p-x"><b>{label}</b></span>{right ? (typeof right === "object" ? right : <span className="r">{right}</span>) : null}</Link>
  );
  return (
    <>
      <Bar title="Ещё" />
      <main>
        {it("/goals", "goals", "Цели", c?.goals)}
        {it("/carry", "carry", "Переносы", c?.carry)}
        {it("/backlog", "backlog", "Беклог и идеи", c ? c.backlog + c.ideas : 0)}
        <h2 className="p-gh">Конвейер</h2>
        {it("/chains", "chains", "Цепочки", c?.chains)}
        {it("/templates", "templates", "Шаблоны", c ? c.templates + c.types : 0)}
        <h2 className="p-gh">Реестры</h2>
        {(c?.registries || []).map((r) => <div key={r.id}>{it(`/r/${r.id}`, r.icon, r.name, low && r.id === bal?.registry_id ? <span className="chip red">{low} ниже порога</span> : r.count)}</div>)}
        <Link className="p-li ic" to="/registries/new"><Icon n="plus" /><span className="p-x"><b className="muted">Новый реестр</b></span></Link>
        {it("/watch", "pulse", "Слежение", c?.watch_bad ? <span className="chip red">{c.watch_bad} не в порядке</span> : undefined)}
        <h2 className="p-gh">Знания</h2>
        {it("/kb", "kb", "Справочник", c?.kb_pending ? <span className="chip acc">{c.kb_pending} {plural(c.kb_pending, "правка", "правки", "правок")}</span> : c?.kb)}
        {it("/journal", "journal", "Журнал Гермеса")}
        <h2 className="p-gh">Task Hub</h2>
        {it("/settings", "settings", "Настройки")}
        <button className="p-li ic" onClick={flip}><Icon n={dark ? "sun" : "moon"} /><span className="p-x"><b>{dark ? "Светлая тема" : "Тёмная тема"}</b></span></button>
      </main>
    </>
  );
}
