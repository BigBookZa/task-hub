// Телефон или компьютер: узкое окно либо низкое сенсорное (телефон на боку). Класс is-phone на <html> — для стилей (в том
// числе формы входа), usePhone() — для выбора экранов. Меняется сразу, если окно сузили или телефон повернули.
import { useSyncExternalStore } from "react";

const mq = window.matchMedia("(max-width:760px), (max-height:500px) and (pointer:coarse)");
const root = document.documentElement;
const subs = new Set<() => void>();
const mark = () => root.classList.toggle("is-phone", mq.matches);
mark();
mq.addEventListener("change", () => { mark(); subs.forEach((f) => f()); });

export const isPhone = () => mq.matches;
export const usePhone = () => useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f); }, isPhone);

/** Клавиатура телефона: --kb — сколько она закрывает снизу, класс p-typing — она открыта (меню внизу уступает место).
 * Android сжимает саму страницу, iPhone — только видимую часть, поэтому смотрим на видимую высоту. */
export function trackKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return () => undefined;
  let full = 0, width = 0;
  const set = () => {
    const h = vv.height * vv.scale, w = Math.round(vv.width * vv.scale);
    if (w !== width) { width = w; full = 0; } // повернули экран — меряем заново
    full = Math.max(full, h);
    const open = vv.scale < 1.01 && full - h > 120; // щипок — не клавиатура
    root.style.setProperty("--kb", `${open ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0}px`);
    root.classList.toggle("p-typing", open);
  };
  set();
  vv.addEventListener("resize", set);
  vv.addEventListener("scroll", set);
  return () => {
    vv.removeEventListener("resize", set);
    vv.removeEventListener("scroll", set);
    root.style.removeProperty("--kb");
    root.classList.remove("p-typing");
  };
}
