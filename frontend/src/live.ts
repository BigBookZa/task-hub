// Экран обновляется сам. Сервер вместе с состоянием Гермеса присылает номер изменений базы, день и версию (один поток на
// страницу, HermesProvider). Номер новый — экраны перечитывают данные; наступил другой день — «Мой день» переходит на
// него; Task Hub обновили — страница открывается заново. Начатое не сбивается: пока человек печатает, тянет задачу или
// открыто окно, перечитка ждёт. Свои правки страница узнаёт по номеру в ответе и второй раз не перечитывает.
import { useEffect } from "react";
import { notify, ownRev, type HermesStatus } from "./api";

const GAP = 1500; // Гермес делает по нескольку дел в секунду — перечитывать не чаще
const TYPING = 60_000; // курсор остался в поле, но давно не печатают — экран обновляется

let ver = "", day = "", shown = 0, want = 0, last = 0, timer = 0;
let newDay = false, newVer = false;
let holds = 0, typedAt = 0, pressed = false, dragging = false;
const typed = new Set<HTMLElement>();

const SEARCH = "[type=search],.search input,.p-srch input,.comp textarea,.p-app.chat textarea"; // поиск и чат перечитка не трогает
const textOf = (e: HTMLElement) => ("value" in e ? String((e as HTMLInputElement).value) : e.textContent || "").trim();

/** Человек занят: перечитка или новая версия сбила бы начатое. */
function busy() {
  if (holds > 0 || pressed || dragging || document.querySelector(".veil,.p-sheet,.fpop")) return true;
  const e = document.activeElement;
  return !!e?.matches("input,textarea,select,[contenteditable]") && !e.matches(SEARCH) && Date.now() - typedAt < TYPING;
}
/** Открыть страницу заново можно, только если на ней нет ничего набранного. */
export function canReload() {
  for (const e of typed) if (!e.isConnected) typed.delete(e);
  return !busy() && !/\/(new|edit|import|fields|m)(\/|$)/.test(location.pathname) && ![...typed].some(textOf)
    && ![...document.querySelectorAll<HTMLElement>(".comp textarea,.p-app.chat textarea")].some(textOf);
}

function check() {
  window.clearTimeout(timer);
  if (newVer && canReload()) { window.location.reload(); return; }
  if (!newDay && ownRev() >= want) shown = want;
  const stale = newDay || shown !== want;
  if (stale && !document.hidden && !busy() && Date.now() - last >= GAP) {
    last = Date.now();
    shown = want;
    newDay = false;
    notify(true);
  } else if (!stale && !newVer) return;
  if (!document.hidden) timer = window.setTimeout(check, 1000); // вкладка не на виду — до возвращения к ней
}

/** Состояние с сервера: из потока или опроса. */
export function fromServer(s: HermesStatus) {
  if (!ver) { ver = s.version; day = s.today; shown = want = s.rev; return; }
  if (s.version !== ver) newVer = true;
  if (s.today !== day) { day = s.today; newDay = true; }
  want = s.rev;
  if (newVer || newDay || want !== shown) check();
}

/** Пока on — экран не перечитывается: на нём несохранённая правка. */
export function useHold(on: boolean) {
  useEffect(() => {
    if (!on) return;
    holds++;
    return () => { holds--; };
  }, [on]);
}

document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
document.addEventListener("input", (e) => {
  const t = e.target as HTMLElement;
  typedAt = Date.now();
  if (t.matches?.("textarea,[contenteditable],input:not([type=checkbox]):not([type=radio])")) typed.add(t);
}, true);
document.addEventListener("focusin", () => { typedAt = Date.now(); });
document.addEventListener("pointerdown", () => { pressed = true; dragging = false; }, true);
for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, () => { pressed = false; }, true);
document.addEventListener("dragstart", () => { dragging = true; }, true);
document.addEventListener("dragend", () => { dragging = false; }, true);
