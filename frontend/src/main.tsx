import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import { api, LOGIN_EVENT, type AuthStatus } from "./api";
import { Login, Setup } from "./pages/Auth";
import { UiProvider } from "./components/ui";
import Backlog from "./pages/Backlog";
import Carry from "./pages/Carry";
import Chains from "./pages/Chains";
import Day from "./pages/Day";
import GoalForm from "./pages/GoalForm";
import Goals from "./pages/Goals";
import Journal from "./pages/Journal";
import Watch from "./pages/Watch";
import Kb from "./pages/Kb";
import Planned from "./pages/Planned";
import KbCompare from "./pages/KbCompare";
import KbEdit from "./pages/KbEdit";
import RegistryPage from "./pages/Registry";
import RegistryNew from "./pages/RegistryNew";
import Settings from "./pages/Settings";
import Telegram from "./pages/Telegram";
import Task from "./pages/Task";
import Templates from "./pages/Templates";
import Types from "./pages/Types";
import { HermesBar, HermesProvider } from "./components/HermesBar";
import { PhoneApp } from "./phone/PhoneApp";
import { usePhone } from "./phone/usePhone";
import { getTitleMark, onTitleMark, setTz } from "./util";
import "./styles/base.css";
import "./styles/screens.css";
import "./styles/registries.css";
import "./styles/goals.css";
import "./styles/kb.css";
import "./styles/auth.css";
import "./styles/planned.css";
import "./styles/watch.css";
import "./styles/phone.css";

const TITLES: [RegExp, string][] = [[/^\/goals\/new/, "Новая цель"], [/^\/goals/, "Цели"], [/^\/task/, "Задача"], [/^\/planned/, "Запланированные"], [/^\/carry/, "Переносы"], [/^\/backlog/, "Беклог и идеи"], [/^\/chains/, "Цепочки"],
  [/^\/(templates|types)/, "Шаблоны"], [/^\/journal/, "Журнал Гермеса"], [/^\/watch/, "Слежение"], [/^\/kb\/new/, "Новая статья"], [/^\/kb\/\d+\/edit/, "Правка статьи"], [/^\/kb\/\d+\/compare/, "Сравнение версий"], [/^\/kb/, "Справочник"], [/^\/registries/, "Новый реестр"], [/^\/r\//, "Реестр"], [/^\/settings\/telegram/, "Гермес в Telegram"], [/^\/settings/, "Настройки"], [/^\/more/, "Ещё"], [/^\/hermes/, "Гермес"]];
const title = () => {
  if (document.querySelector(".auth")) return; // форма входа держит свой заголовок
  const t = TITLES.find(([r]) => r.test(location.pathname))?.[1] || "Мой день";
  const mark = getTitleMark();
  const next = mark ? `${mark} — Task Hub` : `${t} — Task Hub`;
  if (document.title !== next) document.title = next;
};
onTitleMark(title);

const root = createRoot(document.getElementById("root")!);

/** Вход нужен, а сессии нет (или она кончилась посреди работы) — форма входа вместо приложения. */
function showLogin(st: AuthStatus | null) {
  document.title = "Вход — Task Hub";
  root.render(<StrictMode><Login trusted={!!st?.trusted_device} /></StrictMode>);
}
window.addEventListener(LOGIN_EVENT, () => api.authStatus().then((st) => st.required && !st.logged_in && showLogin(st)).catch(() => undefined));

async function boot() {
  if (location.pathname === "/setup") {
    document.title = "Настройка входа — Task Hub";
    root.render(<StrictMode><Setup /></StrictMode>);
    return;
  }
  const st = await api.authStatus().catch(() => null);
  if (st && st.required && !st.logged_in) return showLogin(st);
  await api.settings().then((s) => setTz(s.tz)).catch(() => undefined);
  renderApp();
}

/** Адрес чата телефона, открытый на компьютере: здесь чат сбоку от своей страницы. */
function FromChat() {
  const [kind, id] = (useParams().scope || "day").split(":");
  const page: Record<string, string> = { task: `/task/${id}`, goal: `/goals/${id}`, article: `/kb/${id}`, registry: `/r/${id}`, goals: "/goals", kb: "/kb", pipeline: "/chains" };
  return <Navigate to={page[kind] || "/"} replace />;
}

/** Раздел настроек телефона, открытый на компьютере: здесь все разделы на одной странице. */
const FromSec = () => <Navigate to={`/settings#${useParams().sec}`} replace />;
/** Импорт на телефоне — страница, здесь — окно поверх реестра. */
const FromImport = () => <Navigate to={`/r/${useParams().id}`} replace />;

function App() {
  if (usePhone()) return <PhoneApp />;
  return (
    <>
      <HermesBar />
      <Routes>
        <Route path="/" element={<Day />} />
        <Route path="/task/:id" element={<Task />} />
        <Route path="/planned" element={<Planned />} />
        <Route path="/carry" element={<Carry />} />
        <Route path="/backlog" element={<Backlog />} />
        <Route path="/goals" element={<Goals />} />
        <Route path="/goals/new" element={<GoalForm />} />
        <Route path="/goals/:id" element={<Goals />} />
        <Route path="/goals/:id/edit" element={<GoalForm />} />
        <Route path="/goals/:id/m/:mid" element={<Goals />} />
        <Route path="/chains" element={<Chains />} />
        <Route path="/chains/:id" element={<Chains />} />
        <Route path="/templates" element={<Templates />} />
        <Route path="/templates/:id" element={<Templates />} />
        <Route path="/types" element={<Types />} />
        <Route path="/types/:id" element={<Types />} />
        <Route path="/registries/new" element={<RegistryNew />} />
        <Route path="/r/:id" element={<RegistryPage mode="table" />} />
        <Route path="/r/:id/board" element={<RegistryPage mode="board" />} />
        <Route path="/r/:id/fields" element={<RegistryPage mode="fields" />} />
        <Route path="/r/:id/import" element={<FromImport />} />
        <Route path="/kb" element={<Kb />} />
        <Route path="/kb/new" element={<KbEdit />} />
        <Route path="/kb/:id" element={<Kb />} />
        <Route path="/kb/:id/edit" element={<KbEdit />} />
        <Route path="/kb/:id/compare" element={<KbCompare />} />
        <Route path="/journal" element={<Journal />} />
        <Route path="/watch" element={<Watch />} />
        <Route path="/watch/:id" element={<Watch />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/telegram" element={<Telegram />} />
        <Route path="/settings/:sec" element={<FromSec />} />
        <Route path="/more" element={<Navigate to="/" replace />} />
        <Route path="/hermes" element={<Navigate to="/" replace />} />
        <Route path="/hermes/:scope" element={<FromChat />} />
        <Route path="*" element={<Day />} />
      </Routes>
    </>
  );
}

function renderApp() {
  root.render(
    <StrictMode>
      <BrowserRouter>
        <UiProvider>
          <HermesProvider>
            <App />
          </HermesProvider>
        </UiProvider>
      </BrowserRouter>
    </StrictMode>,
  );
  title();
  new MutationObserver(title).observe(document.getElementById("root")!, { childList: true, subtree: true });
}

boot();
