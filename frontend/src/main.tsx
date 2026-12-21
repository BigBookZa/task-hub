import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { api } from "./api";
import { UiProvider } from "./components/ui";
import Backlog from "./pages/Backlog";
import Carry from "./pages/Carry";
import Chains from "./pages/Chains";
import Day from "./pages/Day";
import Journal from "./pages/Journal";
import Settings from "./pages/Settings";
import Task from "./pages/Task";
import Templates from "./pages/Templates";
import Types from "./pages/Types";
import { setTz } from "./util";
import "./styles/base.css";
import "./styles/screens.css";

const TITLES: [RegExp, string][] = [[/^\/task/, "Задача"], [/^\/carry/, "Переносы"], [/^\/backlog/, "Беклог и идеи"], [/^\/chains/, "Цепочки"],
  [/^\/(templates|types)/, "Шаблоны"], [/^\/journal/, "Журнал Гермеса"], [/^\/settings/, "Настройки"]];
const title = () => {
  const t = TITLES.find(([r]) => r.test(location.pathname))?.[1] || "Мой день";
  document.title = `${t} — Task Hub`;
};

api.settings().then((s) => setTz(s.tz)).catch(() => undefined).finally(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter>
        <UiProvider>
          <Routes>
            <Route path="/" element={<Day />} />
            <Route path="/task/:id" element={<Task />} />
            <Route path="/carry" element={<Carry />} />
            <Route path="/backlog" element={<Backlog />} />
            <Route path="/chains" element={<Chains />} />
            <Route path="/chains/:id" element={<Chains />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/templates/:id" element={<Templates />} />
            <Route path="/types" element={<Types />} />
            <Route path="/types/:id" element={<Types />} />
            <Route path="/journal" element={<Journal />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Day />} />
          </Routes>
        </UiProvider>
      </BrowserRouter>
    </StrictMode>,
  );
  title();
  new MutationObserver(title).observe(document.getElementById("root")!, { childList: true, subtree: true });
});
