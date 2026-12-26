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

/** iPhone: клавиатура накрывает страницу, а не сжимает её. */
export const IPHONE = /iP(hone|ad|od)/.test(navigator.userAgent);
/** Поле, над которым выезжает клавиатура: у даты и времени на iPhone — свой выбор, без неё. */
const isField = (e: Element | null) => !!e?.matches("textarea,input:not([type=checkbox],[type=radio],[type=file],[type=button],[type=date],[type=time],[type=range],[type=color])");
const LAST = "th-kbh"; // «ширина:высота» — сколько экрана было видно с клавиатурой в прошлый раз

/** Клавиатура телефона: класс p-typing — открыта (меню внизу уступает место), --vvh и --vvt — высота видимой части и её
 * сдвиг, --kb — сколько страницы закрыто снизу. Android сжимает саму страницу, iPhone — только видимую часть, а новую высоту
 * отдаёт после выезда клавиатуры и часто без события (WebKit 265578). Поэтому, пока поле в работе, перемеряем сами, а до
 * первого ответа берём прошлую высоту — поле поднимается вместе с клавиатурой. Под пальцем ничего не двигаем: о сдвиге
 * страница узнаёт позже, чем его видно, и экран дрожал бы. */
export function trackKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return () => undefined;
  let full = 0, width = 0, was = "", saved = "", finger = -1e9, since = -1e9, gone = 0, quick = 0, on = false;
  const set = () => {
    const now = performance.now(), w = Math.round(vv.width * vv.scale);
    if (w !== width) { width = w; full = 0; } // повернули экран — меряем заново
    full = Math.max(full, vv.height * vv.scale, window.innerHeight); // innerHeight на iPhone клавиатура не меняет
    if (now - finger < 600) return;
    const field = isField(document.activeElement);
    // касание «Сохранить» сначала уводит фокус из поля и только потом нажимает: сдвинь шторку сразу — нажатие уйдёт мимо
    if (field || !was) gone = 0; else gone ||= now;
    if (gone && now - gone < 120) return;
    const typing = field && vv.scale < 1.01; // щипок — не клавиатура
    let seen = Math.round(vv.height);
    if (typing && now - since < 900) {
      const [lw, lh] = (localStorage.getItem(LAST) || "").split(":").map(Number);
      if (lw === w && lh < seen) seen = lh;
    } else if (typing && full - seen > 150 && saved !== `${w}:${seen}`) localStorage.setItem(LAST, saved = `${w}:${seen}`);
    const open = typing && full - seen > 60; // без поля в работе это свернулась или развернулась панель Safari
    const top = Math.max(0, Math.round(vv.offsetTop)), kb = Math.max(0, Math.round(window.innerHeight - seen - top));
    const put = open ? `${seen}|${top}|${kb}` : "";
    if (put === was) return;
    was = put;
    for (const [k, v] of [["--vvh", seen], ["--vvt", top], ["--kb", kb]] as const) {
      if (open) root.style.setProperty(k, `${v}px`); else root.style.removeProperty(k);
    }
    root.classList.toggle("p-typing", open);
  };
  const tick = () => {
    if (!on) return;
    set();
    if (performance.now() < quick) requestAnimationFrame(tick);
    else if (isField(document.activeElement)) window.setTimeout(tick, 250);
    else {
      on = false;
      // iOS 26.0 и после клавиатуры оставляла экран сдвинутым (WebKit 297779), а в чате прокручивать нечего — вернуть на место
      if (vv.offsetTop > 0 && vv.scale < 1.01 && document.querySelector(".p-app.chat")) window.scrollTo(0, 0);
    }
  };
  const watch = () => { set(); quick = performance.now() + 1200; if (!on) { on = true; requestAnimationFrame(tick); } };
  const focus = (e: FocusEvent) => { if (isField(e.target as Element) && !isField(e.relatedTarget as Element | null)) since = performance.now(); watch(); };
  const hold = () => { finger = performance.now(); };
  const free = (e: TouchEvent) => { if (!e.touches.length) { finger = -1e9; if (was || isField(document.activeElement)) watch(); } };
  const quiet = { passive: true } as const;
  set();
  vv.addEventListener("resize", watch);
  vv.addEventListener("scroll", set);
  document.addEventListener("focusin", focus);
  document.addEventListener("focusout", watch);
  document.addEventListener("touchstart", hold, quiet);
  document.addEventListener("touchmove", hold, quiet);
  document.addEventListener("touchend", free, quiet);
  document.addEventListener("touchcancel", free, quiet);
  return () => {
    on = false;
    vv.removeEventListener("resize", watch);
    vv.removeEventListener("scroll", set);
    document.removeEventListener("focusin", focus);
    document.removeEventListener("focusout", watch);
    document.removeEventListener("touchstart", hold);
    document.removeEventListener("touchmove", hold);
    document.removeEventListener("touchend", free);
    document.removeEventListener("touchcancel", free);
    for (const k of ["--vvh", "--vvt", "--kb"]) root.style.removeProperty(k);
    root.classList.remove("p-typing");
  };
}
