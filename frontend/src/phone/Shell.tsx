// Раздел, у которого своего экрана для телефона пока нет: узкая шапка «‹ Раздел» с кнопкой чата, под ней — экран
// компьютера в одну колонку (стили .p-old в phone.css). Список и запись рядом не помещаются, поэтому видно одно из двух:
// root — список раздела, deep — выбранная запись, card — карточка записи реестра. «Назад» возвращает к списку.
import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import type { ShellProps } from "../components/Shell";
import { Bar } from "./ui";

const NAME: Record<string, string> = { goals: "Цели", chains: "Цепочки", templates: "Шаблоны", types: "Типы задач", kb: "Справочник" };

/** Что написано у стрелки, куда она ведёт, если открыли по ссылке, и что показывать: список или запись. */
function place(path: string): { up: string; name: string; view: string } {
  const [, a, id, sub] = path.split("/");
  if (NAME[a]) {
    if (!id) return { up: "/more", name: "Ещё", view: "root" };
    // у новой цели и её правки кнопки «Сохранить» — в шапке, её оставляем
    return { up: sub ? `/${a}/${id}` : `/${a}`, name: NAME[a], view: a === "goals" && (id === "new" || sub === "edit") ? "" : "deep" };
  }
  if (a === "r" && sub) return { up: `/r/${id}`, name: "Реестр", view: "" };
  if (a === "settings" && id) return { up: "/settings", name: "Настройки", view: "" };
  return { up: "/more", name: "Ещё", view: "" };
}

export function PhoneShell({ children, hermes, side, name }: ShellProps) {
  const loc = useLocation(), path = loc.pathname;
  const scope = hermes?.scope || (hermes?.taskId ? `task:${hermes.taskId}` : "day");
  const at = place(path);
  const card = !!side && path.startsWith("/r/"); // выбрали запись: вместо таблицы — её карточка
  // вкладки не помещаются и прокручиваются вбок: выбранную — показать
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = box.current?.querySelector(".tabs .on"), bar = on?.closest(".tabs");
    if (on && bar) bar.scrollLeft += Math.max(0, on.getBoundingClientRect().right + 16 - bar.getBoundingClientRect().right);
  }, [loc.key]);
  return (
    <>
      <Bar back={card ? path : at.up} sub={<small>{(at.up !== "/more" || card) && name ? name : at.name}</small>}>
        <Link className="p-ib" to={scope === "day" ? "/hermes" : `/hermes/${scope}`} aria-label="Чат с Гермесом"><i className="av">Г</i></Link>
      </Bar>
      <div className={"p-old " + (card ? "card" : at.view)} ref={box}>
        <main className="main">{children}</main>
        {side && <div className="p-side">{side}</div>}
      </div>
    </>
  );
}
