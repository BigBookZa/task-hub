import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { api } from "./api";
import { UiProvider } from "./components/ui";
import Backlog from "./pages/Backlog";
import Carry from "./pages/Carry";
import Chains from "./pages/Chains";
import Day from "./pages/Day";
import GoalForm from "./pages/GoalForm";
import Goals from "./pages/Goals";
import Journal from "./pages/Journal";
import Kb from "./pages/Kb";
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
import { getTitleMark, onTitleMark, setTz } from "./util";
import "./styles/base.css";
import "./styles/screens.css";
import "./styles/registries.css";
import "./styles/goals.css";
import "./styles/kb.css";

const TITLES: [RegExp, string][] = [[/^\/goals\/new/, "Новая цель"], [/^\/goals/, "Цели"], [/^\/task/, "Задача"], [/^\/carry/, "Переносы"], [/^\/backlog/, "Беклог и идеи"], [/^\/chains/, "Цепочки"],
  [/^\/(templates|types)/, "Шаблоны"], [/^\/journal/, "Журнал Гермеса"], [/^\/kb\/new/, "Новая статья"], [/^\/kb\/\d+\/edit/, "Правка статьи"], [/^\/kb\/\d+\/compare/, "Сравнение версий"], [/^\/kb/, "Справочник"], [/^\/registries/, "Новый реестр"], [/^\/r\//, "Реестр"], [/^\/settings\/telegram/, "Гермес в Telegram"], [/^\/settings/, "Настройки"]];
const title = () => {
  const t = TITLES.find(([r]) => r.test(location.pathname))?.[1] || "Мой день";
  const mark = getTitleMark();
  const next = mark ? `${mark} — Task Hub` : `${t} — Task Hub`;
  if (document.title !== next) document.title = next;
};
onTitleMark(title);

api.settings().then((s) => setTz(s.tz)).catch(() => undefined).finally(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter>
        <UiProvider>
          <HermesProvider>
          <HermesBar />
          <Routes>
            <Route path="/" element={<Day />} />
            <Route path="/task/:id" element={<Task />} />
            <Route path="/goals" element={<Goals />} />
            <Route path="/goals/new" element={<GoalForm />} />
            <Route path="/goals/:id" element={<Goals />} />
            <Route path="/goals/:id/edit" element={<GoalForm />} />
            <Route path="/goals/:id/m/:mid" element={<Goals />} />
            <Route path="/carry" element={<Carry />} />
            <Route path="/backlog" element={<Backlog />} />
            <Route path="/chains" element={<Chains />} />
            <Route path="/chains/:id" element={<Chains />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/templates/:id" element={<Templates />} />
            <Route path="/types" element={<Types />} />
            <Route path="/types/:id" element={<Types />} />
            <Route path="/journal" element={<Journal />} />
            <Route path="/kb" element={<Kb />} />
            <Route path="/kb/new" element={<KbEdit />} />
            <Route path="/kb/:id" element={<Kb />} />
            <Route path="/kb/:id/edit" element={<KbEdit />} />
            <Route path="/kb/:id/compare" element={<KbCompare />} />
            <Route path="/registries/new" element={<RegistryNew />} />
            <Route path="/r/:id" element={<RegistryPage mode="table" />} />
            <Route path="/r/:id/board" element={<RegistryPage mode="board" />} />
            <Route path="/r/:id/fields" element={<RegistryPage mode="fields" />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/telegram" element={<Telegram />} />
            <Route path="*" element={<Day />} />
          </Routes>
          </HermesProvider>
        </UiProvider>
      </BrowserRouter>
    </StrictMode>,
  );
  title();
  new MutationObserver(title).observe(document.getElementById("root")!, { childList: true, subtree: true });
});
