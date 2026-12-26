// Клавиатура iPhone в Safari — модель для сценариев. Настоящей клавиатуры в тестовых движках нет, поэтому повторяем то,
// чем Safari отличается от Chrome на Android (WebKit 265578, 243452):
//  — клавиатура не сжимает страницу: innerHeight и dvh прежние, меньше становится только видимая часть (visualViewport);
//  — новая высота видна после выезда клавиатуры, события об этом нет: resize приходит раньше неё;
//  — касание поля сдвигает видимую часть так, чтобы поле встало в её середину, если фокус не с preventScroll;
//    window.scrollTo возвращает её на место;
//  — палец сдвигает видимую часть там, где прокручивать нечего, а страница узнаёт об этом (offsetTop, событие scroll) на
//    пару кадров позже: всё, что скрипт двигает вслед за пальцем, дрожит.
import type { Page } from "@playwright/test";

export const KB = 336; // клавиатура с полосой над ней
const RISE = 280; // столько она выезжает

declare global {
  interface Window {
    iphone: {
      kb: () => number;
      pan: () => number;
      /** Клавиатура другой высоты (эмодзи, поворот экрана): события об этом нет. */
      size: (n: number) => void;
      /** Худший случай: shove — страница сдвигается к полю и при preventScroll; stuck — столько сдвига остаётся после
       *  клавиатуры, пока страница сама не вернёт экран на место (iOS 26.0, WebKit 297779). */
      worst: (shove: boolean, stuck: number) => void;
      /** Панель Safari развернулась (n > 0) или свернулась (0): видимая высота меньше на n, клавиатуры нет. */
      panel: (n: number) => void;
      /** Палец едет вверх на dy (вниз — отрицательное) и ещё hold кадров стоит. Что видно на экране в каждом кадре: место
       *  поля ввода, шапки и первого сообщения. */
      drag: (from: string, dy: number, hold?: number) => Promise<{ comp: number; bar: number; row: number }[]>;
    };
  }
}

export const iphone = (page: Page) => page.addInitScript(([KB, RISE]) => {
  const vv = window.visualViewport!;
  let kb = 0, pan = 0, known = 0, panel = 0, still = false, timer = 0, tall = KB, shove = false, stuck = 0;
  const tell = (type: string) => vv.dispatchEvent(new Event(type));
  Object.defineProperty(vv, "height", { get: () => window.innerHeight - kb - panel });
  const settle = () => { known = pan; tell("scroll"); };
  Object.defineProperty(vv, "offsetTop", { get: () => known });
  const real = Object.getOwnPropertyDescriptor(window, "scrollY")!.get!;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => real.call(window) + known });

  const isField = (e: EventTarget | null) => e instanceof HTMLElement && e.matches("textarea,input:not([type=checkbox],[type=radio],[type=file])");
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (o?: FocusOptions) { still = !!o?.preventScroll; try { focus.call(this, o); } finally { still = false; } };
  document.addEventListener("focusin", (e) => {
    if (!isField(e.target)) return;
    clearTimeout(timer);
    tell("resize"); // событие есть, высота ещё прежняя
    if (!still || shove) {
      const r = (e.target as HTMLElement).getBoundingClientRect();
      const need = r.bottom + 50 < window.innerHeight - KB ? 0 : Math.max(0, Math.min(KB, (r.top + r.bottom - window.innerHeight + KB) / 2));
      if (need) setTimeout(() => { pan = need; settle(); }, 60);
    }
    timer = window.setTimeout(() => { kb = tall; }, RISE); // выехала молча
  }, true);
  document.addEventListener("focusout", (e) => {
    if (isField(e.target) && !isField(e.relatedTarget)) { clearTimeout(timer); tell("resize"); timer = window.setTimeout(() => { kb = 0; pan = stuck; known = stuck; }, RISE); }
  }, true);
  const to = window.scrollTo;
  window.scrollTo = ((...a: [number, number]) => { if (pan) { pan = 0; setTimeout(settle, 16); } to.apply(window, a); }) as typeof window.scrollTo;

  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const place = (sel: string, side: "top" | "bottom") => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect()[side] - pan) : NaN; };
  /** Блок под пальцем, который может прокрутиться дальше; last — дошёл до края и дальше палец не пускает (contain). */
  const taker = (e: Element, dy: number): Element | "stop" | null => {
    for (let x: Element | null = e; x && x !== document.body; x = x.parentElement) {
      const s = getComputedStyle(x);
      if (s.touchAction === "none" || s.touchAction === "pan-x") return "stop";
      if (!/auto|scroll/.test(s.overflowY) || x.scrollHeight <= x.clientHeight) continue; // без лишней высоты contain в Safari не работает
      const max = x.scrollHeight - x.clientHeight;
      if (dy > 0 ? x.scrollTop < max - 0.5 : x.scrollTop > 0.5) return x;
      if (/contain|none/.test(s.overscrollBehaviorY)) return "stop";
    }
    return null;
  };
  window.iphone = {
    kb: () => kb,
    pan: () => pan,
    size: (n) => { tall = n; if (kb) kb = n; pan = Math.min(pan, kb); known = pan; },
    worst: (s, n) => { shove = s; stuck = n; },
    panel: (n) => { panel = n; tell("resize"); },
    drag: async (from, dy, hold = 0) => {
      const el = document.querySelector(from)!, r = el.getBoundingClientRect(), x = r.left + r.width / 2, seen = [];
      let y = r.top + r.height / 2;
      const touch = (type: string) => {
        const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y }), on = type === "touchend" ? [] : [t];
        const ev = new TouchEvent(type, { touches: on, targetTouches: on, changedTouches: [t], bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        return !ev.defaultPrevented;
      };
      touch("touchstart");
      const late: [number, number][] = [], N = 24;
      for (let i = 0; i < N + 4 + hold; i++) {
        const step = i < N ? dy / N : 0;
        y -= step;
        if (step && touch("touchmove")) {
          const box = taker(el, step);
          if (box instanceof Element) box.scrollTop += step;
          else if (!box) {
            const next = Math.max(0, Math.min(kb, pan + step));
            if (next !== pan) { pan = next; late.push([i + 2, next]); } else to.call(window, 0, real.call(window) + step);
          }
        }
        await frame();
        if (late[0]?.[0] <= i) { known = late.shift()![1]; tell("scroll"); }
        seen.push({ comp: place(".p-comp", "bottom"), bar: place(".p-bar", "top"), row: place(".p-talk .u", "top") });
      }
      touch("touchend");
      return seen;
    },
  };
}, [KB, RISE] as const);

/** Где нижний край элемента относительно верха клавиатуры: 0 — стоит на ней, больше — накрыт ею. */
export const overKeys = (page: Page, sel: string) => page.evaluate((s) => {
  const vv = window.visualViewport!;
  return Math.round(document.querySelector(s)!.getBoundingClientRect().bottom - vv.offsetTop - vv.height);
}, sel);
