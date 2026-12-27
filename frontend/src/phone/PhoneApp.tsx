// Task Hub на телефоне: нижнее меню под большим пальцем, шторки, полосы «Нет связи» и «Гермес за работой». Экраны свои у
// всех разделов: поля, проверки и запросы они берут со страниц компьютера, вид — отсюда.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, notify } from "../api";
import { Icon } from "../components/Icon";
import { useData } from "../components/ui";
import { canReload } from "../live";
import { setTitleMark } from "../util";
import PhoneBacklog from "./Backlog";
import PhoneCarry from "./Carry";
import PhoneChains, { PhoneChain } from "./Chains";
import PhoneChat from "./Chat";
import PhoneDay from "./Day";
import PhoneGoalForm from "./GoalForm";
import PhoneGoals, { PhoneGoal, PhoneMilestone } from "./Goals";
import PhoneJournal from "./Journal";
import PhoneKb, { PhoneArticle, PhoneCompare } from "./Kb";
import PhoneKbEdit from "./KbEdit";
import PhoneMore, { paintTop } from "./More";
import { PhoneNewTask } from "./NewTask";
import PhonePlanned from "./Planned";
import PhoneRegistry from "./Registry";
import { PhoneFields, PhoneImport, PhoneRegistryNew } from "./RegistrySetup";
import PhoneSettings, { PhoneSettingsSec } from "./Settings";
import { HermesStrip, NetStrip } from "./Status";
import PhoneTask from "./Task";
import PhoneTelegram from "./Telegram";
import PhoneTemplates, { PhoneTemplate, PhoneType } from "./Templates";
import PhoneWatch, { PhoneWatchCard } from "./Watch";
import { PhoneCtx, useScrollMemory } from "./ui";
import { trackKeyboard } from "./usePhone";

export function PhoneApp() {
  const loc = useLocation();
  const nav = useNavigate();
  const [counts] = useData(api.counts);
  const today = counts?.today;
  const [adding, setAdding] = useState<({ day: string | null } | { at: string | null }) & { type?: number } | null>(null);
  const here = useRef(loc);
  here.current = loc;

  useScrollMemory();
  useEffect(trackKeyboard, []);
  useEffect(() => { setTitleMark(""); paintTop(); }, []);

  // «Собрать день», «Разбить на шаги» и другие кнопки пишут Гермесу — показать его ответ
  useEffect(() => {
    const on = (e: Event) => {
      const scope = ((e as CustomEvent).detail?.scope ?? "day") as string;
      const to = scope === "day" ? "/hermes" : `/hermes/${scope}`;
      if (here.current.pathname !== to) nav(to);
    };
    window.addEventListener("th-chat", on);
    return () => window.removeEventListener("th-chat", on);
  }, [nav]);

  // телефон достали из кармана: данные перечитать, а если Task Hub обновился — открыть новую версию
  useEffect(() => {
    let version = "";
    void api.meta().then((m) => { version = m.version; }).catch(() => undefined);
    const on = () => {
      if (document.visibilityState !== "visible") return;
      notify();
      void api.meta().then((m) => {
        if (version && m.version !== version && canReload()) window.location.reload();
      }).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  /** Без аргумента — на день, открытый на экране: другой день в «Моём дне» и «Календаре», «без даты» в беклоге. */
  const add = useCallback((day?: string | null, type?: number) => {
    const { pathname, search } = here.current;
    const at = pathname === "/" || pathname === "/planned" ? new URLSearchParams(search).get("d") : null;
    setAdding(day !== undefined ? { day, type } : pathname === "/backlog" ? { day: null, type } : { at, type });
  }, []);
  // «сегодня» — при показе: на мобильной связи «+» нажимают раньше, чем оно придёт, и задача уходила без даты
  const newDay = !adding || !today ? null : "day" in adding ? adding.day : adding.at && adding.at > today ? adding.at : today;

  const own = /^\/((task|hermes|goals|kb|settings|chains|templates|types|registries|watch)\/|r\/\d+\/(fields|import))/.test(loc.pathname); // карточка, форма, чат объекта, раздел настроек — без меню внизу
  const chat = /^\/hermes(\/|$)/.test(loc.pathname); // прокручивается только лента, экран стоит
  return (
    <PhoneCtx.Provider value={{ add }}>
      <div className={"p-app" + (own ? " own" : "") + (chat ? " chat" : "")}>
        <NetStrip />
        <HermesStrip />
        <Routes>
          <Route path="/" element={<PhoneDay />} />
          <Route path="/planned" element={<PhonePlanned />} />
          <Route path="/carry" element={<PhoneCarry />} />
          <Route path="/backlog" element={<PhoneBacklog />} />
          <Route path="/task/:id" element={<PhoneTask />} />
          <Route path="/hermes" element={<PhoneChat />} />
          <Route path="/hermes/:scope" element={<PhoneChat />} />
          <Route path="/more" element={<PhoneMore />} />
          <Route path="/goals" element={<PhoneGoals />} />
          <Route path="/goals/new" element={<PhoneGoalForm />} />
          <Route path="/goals/:id" element={<PhoneGoal />} />
          <Route path="/goals/:id/edit" element={<PhoneGoalForm />} />
          <Route path="/goals/:id/m/:mid" element={<PhoneMilestone />} />
          <Route path="/chains" element={<PhoneChains />} />
          <Route path="/chains/:id" element={<PhoneChain />} />
          <Route path="/templates" element={<PhoneTemplates on="tpl" />} />
          <Route path="/templates/:id" element={<PhoneTemplate />} />
          <Route path="/types" element={<PhoneTemplates on="type" />} />
          <Route path="/types/:id" element={<PhoneType />} />
          <Route path="/registries/new" element={<PhoneRegistryNew />} />
          <Route path="/r/:id" element={<PhoneRegistry />} />
          <Route path="/r/:id/board" element={<PhoneRegistry board />} />
          <Route path="/r/:id/fields" element={<PhoneFields />} />
          <Route path="/r/:id/import" element={<PhoneImport />} />
          <Route path="/kb" element={<PhoneKb />} />
          <Route path="/kb/new" element={<PhoneKbEdit />} />
          <Route path="/kb/:id" element={<PhoneArticle />} />
          <Route path="/kb/:id/edit" element={<PhoneKbEdit />} />
          <Route path="/kb/:id/compare" element={<PhoneCompare />} />
          <Route path="/watch" element={<PhoneWatch />} />
          <Route path="/watch/:id" element={<PhoneWatchCard />} />
          <Route path="/journal" element={<PhoneJournal />} />
          <Route path="/settings" element={<PhoneSettings />} />
          <Route path="/settings/telegram" element={<PhoneTelegram />} />
          <Route path="/settings/:sec" element={<PhoneSettingsSec />} />
          <Route path="*" element={<PhoneDay />} />
        </Routes>
      </div>
      {!own && <TabBar path={loc.pathname} search={loc.search} waiting={counts?.proposals || 0} onAdd={() => add()} />}
      {adding && today && <PhoneNewTask today={today} day={newDay} type={adding.type} onClose={() => setAdding(null)} />}
    </PhoneCtx.Provider>
  );
}

function TabBar({ path, search, waiting, onAdd }: { path: string; search: string; waiting: number; onAdd: () => void }) {
  const on = path === "/" ? "/" : path === "/planned" ? "/planned" : path === "/hermes" ? "/hermes" : "/more";
  const it = (to: string, icon: ReactNode, label: string, aria?: string, extra?: ReactNode) => (
    <Link to={to} className={on === to ? "on" : ""} aria-current={on === to ? "page" : undefined} aria-label={aria}
      onClick={(e) => { if (path === to && !search) { e.preventDefault(); (document.querySelector(".p-talk") || window).scrollTo({ top: 0, behavior: "smooth" }); } }}>
      <span className="ph">{icon}</span>{label}{extra}
    </Link>
  );
  return (
    <nav className="p-tabbar" aria-label="Главное меню">
      {it("/", <Icon n="day" />, "Мой день")}
      {it("/planned", <Icon n="planned" />, "Календарь")}
      <button className="plus" onClick={onAdd} aria-label="Новая задача" aria-haspopup="dialog"><i><Icon n="plus" /></i></button>
      {it("/hermes", <i className="av">Г</i>, "Гермес", waiting ? `Гермес, ждут подтверждения: ${waiting}` : undefined, waiting ? <span className="n" aria-hidden="true">{waiting}</span> : null)}
      {it("/more", <Icon n="menu" />, "Ещё")}
    </nav>
  );
}
