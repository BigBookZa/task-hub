// Общее для экранов телефона (макеты mockups/phone): шапка, шторка снизу, выбор из списка и дня, вкладки, растущее
// поле, пустое состояние и «Нет связи», место в списке при «Назад».
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type PointerEvent as PE, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { api, net, notify, type Calendar } from "../api";
import { Icon } from "../components/Icon";
import { gridDays, monthOf, MonthGrid, MonthHead, shiftMonth, type DayMark } from "../components/Month";
import { useData } from "../components/ui";
import { addDays, wdFull, wdShort } from "../util";
import { IPHONE } from "./usePhone";

/** Что умеет оболочка: открыть «Новую задачу» — на день, без даты (null) или на день экрана (undefined); type — сразу этого типа. */
export const PhoneCtx = createContext<{ add: (day?: string | null, type?: number) => void }>({ add: () => undefined });
export const usePhoneUi = () => useContext(PhoneCtx);

// ---------- связь ----------

export const useNetDown = () => useSyncExternalStore(net.on, net.down);
/** Проверить связь; появилась — экраны перечитают данные. */
export const retryNet = () => api.health().then(() => notify(), () => undefined);

// ---------- шапка ----------

/** «Назад»: туда, откуда пришли; открыли по ссылке — к странице выше. */
export function useBack(to: string) {
  const nav = useNavigate();
  return () => void ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(to, { replace: true }));
}

export function Bar({ title, sub, back, close, lead, children }: {
  title?: ReactNode; sub?: ReactNode; back?: string; /** крестик вместо стрелки: на экране есть что потерять */ close?: () => void; lead?: ReactNode; children?: ReactNode;
}) {
  const go = useBack(back || "/");
  return (
    <header className={"p-bar" + (back || close ? " sub" : "")}>
      {close ? <button className="p-ib" onClick={close} aria-label="Закрыть"><Icon n="x" /></button>
        : back && <button className="p-ib" onClick={go} aria-label="Назад"><Icon n="left" /></button>}
      {lead}
      <div className="p-tt">{title && <h1>{title}</h1>}{sub}</div>
      {children}
    </header>
  );
}

// ---------- пусто ----------

export function Blank({ icon, title, text, children }: { icon: string; title: string; text?: string; children?: ReactNode }) {
  return <div className="p-empty"><Icon n={icon} /><h2>{title}</h2>{text && <p>{text}</p>}{children}</div>;
}

/** Открыли по старой ссылке, а объекта уже нет. back — страница выше, up — как она подписана на кнопке. */
export function Lost({ icon, back, up, title, text }: { icon: string; back: string; up: string; title: string; text: string }) {
  return <><Bar back={back} /><main><Blank icon={icon} title={title} text={text}><Link className="btn" to={back}>{up}</Link><Link className="btn ghost" to="/journal?actor=me">Журнал</Link></Blank></main></>;
}

/** Данных экрана ещё нет: идёт загрузка — пусто, связи нет — так и сказать. */
export function Wait() {
  const down = useNetDown();
  if (!down) return <div className="p-wait" aria-busy="true" />;
  return <Blank icon="globe" title="Нет связи" text="Этот экран ещё не открывался, показать нечего. Проверьте интернет."><button className="btn pri" onClick={retryNet}>Повторить</button></Blank>;
}

// ---------- шторка ----------

const stack: number[] = [];
let seq = 0;
export const sheetOpen = () => stack.length > 0;

interface Watcher { onclose: (() => void) | null; destroy: () => void }

/** Поле шторки, в котором печатают, — на вид: не под её шапкой и не под кнопкой. Поиск, над которым есть другие поля,
 *  встаёт к самому верху: под ним нужно место для найденного. */
function reveal(el: HTMLElement, f: HTMLElement) {
  const find = f.matches("[type=search]"), r = ((find && f.closest(".p-srch")) || f).getBoundingClientRect();
  const above = r.top - el.querySelector(".p-grab")!.getBoundingClientRect().bottom;
  const go = [...el.querySelectorAll(".p-go")].pop()?.getBoundingClientRect().top ?? Infinity;
  const under = r.bottom - Math.min(el.getBoundingClientRect().bottom, go) + 12;
  if (find ? above > 24 : above < 0) el.scrollTop += above - 4;
  else if (under > 0) el.scrollTop += Math.min(under, above - 4);
}
/** Список над полем вырос (добавили значение, печатают следующее) — поле снова на вид. */
export const follow = () => requestAnimationFrame(() => {
  const f = document.activeElement as HTMLElement | null, el = f?.closest<HTMLElement>(".p-sheet");
  if (f && el && f !== el) reveal(el, f);
});

/** Шторка снизу. Закрывается крестиком, касанием мимо, движением вниз и кнопкой «Назад» телефона (Escape). */
export function Sheet({ label, title, sub, onClose, children }: {
  label?: string; title?: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const [from] = useState(() => document.activeElement as HTMLElement | null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const id = ++seq;
    const el = box.current!;
    const { href } = window.location, y = window.scrollY;
    stack.push(id);
    document.documentElement.classList.add("p-lock");
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const CW = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    const watch = CW ? new CW() : null;
    if (watch) watch.onclose = () => close.current();
    const key = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === "Escape" && !watch) { e.stopPropagation(); close.current(); }
      if (e.key !== "Tab") return;
      const xs = [...el.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select")].filter((x) => x.offsetParent);
      const at = document.activeElement as HTMLElement;
      if (!xs.length) { e.preventDefault(); return; }
      if (!el.contains(at) || (e.shiftKey ? at === xs[0] || at === el : at === xs[xs.length - 1])) {
        e.preventDefault();
        (e.shiftKey ? xs[xs.length - 1] : xs[0]).focus();
      }
    };
    document.addEventListener("keydown", key, true);
    // клавиатура выезжает после касания, и шторка становится ниже, когда браузер поле уже показал; при переходе из поля
    // в поле размер прежний — ставим по фокусу
    const see = () => {
      const f = document.activeElement as HTMLElement | null;
      if (f && f !== el && el.contains(f) && document.documentElement.classList.contains("p-typing")) reveal(el, f);
    };
    const size = new ResizeObserver(see), next = () => requestAnimationFrame(see);
    size.observe(el);
    el.addEventListener("focusin", next);
    return () => {
      size.disconnect();
      el.removeEventListener("focusin", next);
      stack.splice(stack.indexOf(id), 1);
      if (!stack.length) document.documentElement.classList.remove("p-lock");
      document.removeEventListener("keydown", key, true);
      if (watch) { watch.onclose = null; watch.destroy(); }
      // поле не трогаем: фокус в нём снова открыл бы клавиатуру; следующая шторка уже поставила фокус к себе — тоже
      const now = document.activeElement, free = !now || now === document.body || el.contains(now);
      if (free && from?.isConnected && !from.matches("input,textarea")) from.focus({ preventScroll: true });
      // iPhone сдвигал страницу к полю в шторке — вернуть её на место
      if (IPHONE && window.location.href === href && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    };
  }, [from]);

  const drag = useRef<{ y: number; t: number } | null>(null);
  const down = (e: PE<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button,a,input")) return;
    drag.current = { y: e.clientY, t: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PE<HTMLElement>) => {
    if (drag.current && box.current) box.current.style.transform = `translateY(${Math.max(0, e.clientY - drag.current.y)}px)`;
  };
  const up = (e: PE<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !box.current) return;
    const dy = e.clientY - d.y;
    if (e.type === "pointerup" && (dy > 90 || (dy > 24 && dy / Math.max(1, e.timeStamp - d.t) > 0.5))) onClose();
    else box.current.style.transform = "";
  };
  return createPortal(
    <>
      <button className="p-scrim" aria-label="Закрыть" tabIndex={-1} onClick={onClose} />
      <section ref={box} className="p-sheet" role="dialog" aria-modal="true" aria-label={label || (typeof title === "string" ? title : undefined)} tabIndex={-1}>
        <div className="p-grab" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <span className="p-gr" />
          {title && (
            <div className="p-sht">
              <div className="p-x"><h2>{title}</h2>{sub && <small>{sub}</small>}</div>
              <button className="p-ib" onClick={onClose} aria-label="Закрыть"><Icon n="x" /></button>
            </div>
          )}
        </div>
        {children}
      </section>
    </>, document.body);
}

/** Выбор одного из списка. */
export function PickSheet<T extends string | number | null>({ title, sub, items, value, onPick, onClose }: {
  title: string; sub?: string; items: { v: T; label: string; note?: string }[]; value: T; onPick: (v: T) => void; onClose: () => void;
}) {
  return (
    <Sheet title={title} sub={sub} onClose={onClose}>
      {items.map((i) => (
        <button key={String(i.v)} className={"p-li" + (i.v === value ? " on" : "")} aria-pressed={i.v === value} onClick={() => { onPick(i.v); onClose(); }}>
          <span className="p-x"><b>{i.label}</b>{i.note && <small>{i.note}</small>}</span>{i.v === value && <Icon n="check" />}
        </button>
      ))}
    </Sheet>
  );
}

/** Поле формы с выбором из списка: значение на виду, по касанию — шторка. */
export function Choice<T extends string | number | null>({ label, items, value, onPick, empty = "Выберите", off }: {
  label: string; items: { v: T; label: string; note?: string }[]; value: T; onPick: (v: T) => void; empty?: string; off?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const cur = items.find((i) => i.v === value);
  return (
    <div className="field"><span aria-hidden="true">{label}</span>
      <button type="button" className="inp p-slc" aria-haspopup="dialog" aria-label={`${label}: ${cur?.label || "не выбрано"}`} disabled={off} onClick={() => setOpen(true)}><span className={cur ? "" : "muted"}>{cur?.label || empty}</span><Icon n="chev" /></button>
      {open && <PickSheet title={label} items={items} value={value} onPick={onPick} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Строка с выключателем. */
export function Toggle({ label, note, on, off, onFlip }: { label: string; note?: ReactNode; on: boolean; off?: boolean; onFlip: () => void }) {
  return (
    <div className="p-kv"><span>{label}{note && <small>{note}</small>}</span>
      <button type="button" className={"tog" + (on ? " on" : "")} role="switch" aria-checked={on} aria-label={label} disabled={off} onClick={onFlip} /></div>
  );
}

/** Переключатель в одну строку: «день · неделю · месяц». */
export function Seg<T extends string>({ label, items, value, onPick }: { label: string; items: [T, string, boolean?][]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="field"><span aria-hidden="true">{label}</span>
      <div className="seg" role="group" aria-label={label}>{items.map(([v, t, off]) => <button key={v} type="button" className={v === value ? "on" : ""} aria-pressed={v === value} disabled={off} onClick={() => onPick(v)}>{t}</button>)}</div></div>
  );
}

/** Строка, которая раскрывается под собой. */
export function Fold({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="p-li p-fold" aria-expanded={open} onClick={() => setOpen(!open)}><span className="p-x"><b>{title}</b>{sub && <small>{sub}</small>}</span><Icon n="chev" /></button>
      {open && <div className="p-pad p-in">{children}</div>}
    </>
  );
}

/** Шторка с одним полем и «Сохранить». Не сохранилось — остаётся открытой, набранное на месте. */
export function TextSheet({ title, sub, value, rows, placeholder, button = "Сохранить", empty = !!value, extra, onSave, onClose }: {
  title: string; sub?: string; value: string; rows: number; placeholder: string; button?: string; /** можно сохранить пустым */ empty?: boolean; /** под кнопкой */ extra?: ReactNode;
  onSave: (v: string) => Promise<boolean>; onClose: () => void;
}) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); if (await onSave(text.trim())) onClose(); else setBusy(false); };
  return (
    <Sheet title={title} sub={sub} onClose={onClose}>
      <div className="p-pad">
        <Grow className="inp" autoFocus rows={rows} max={300} value={text} placeholder={placeholder} aria-label={title} onChange={(e) => setText(e.target.value)} />
        <button className="btn pri wide p-go" disabled={busy || (!text.trim() && !empty)} onClick={save}>{button}</button>
        {extra}
      </div>
    </Sheet>
  );
}

// ---------- дни ----------

/** Дата формы: «вторник, 01.06.2027», по касанию — выбор даты самого телефона: до срока через год в нём ближе, чем листать месяцы. */
export function DateField({ id, value, label, empty = "не задана", short, onPick }: { id: string; value: string | null; label: string; empty?: string; /** без дня недели */ short?: boolean; onPick: (iso: string | null) => void }) {
  return (
    <span className="p-date">
      <span className="inp p-slc" aria-hidden="true"><span className={value ? "num" : "muted"}>{value ? `${short ? "" : `${wdFull(value)}, `}${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}` : empty}</span><Icon n="planned" /></span>
      <input id={id} type="date" value={value || ""} aria-label={label} onChange={(e) => onPick(e.target.value || null)} />
    </span>
  );
}

/** Время: «08:30», по касанию — выбор времени самого телефона. */
export function TimeField({ id, value, label, onPick }: { id: string; value: string; label: string; onPick: (v: string) => void }) {
  return (
    <span className="p-date">
      <span className="inp p-slc" aria-hidden="true"><span className="num">{value}</span><Icon n="clock" /></span>
      <input id={id} type="time" value={value} aria-label={label} onChange={(e) => { if (e.target.value) onPick(e.target.value.slice(0, 5)); }} />
    </span>
  );
}

/** Точки дня: открытые (красная — ждёт другую), сделанные, платёж. */
export function markOf(cal: Calendar | undefined, iso: string): DayMark | undefined {
  const v = cal?.days[iso];
  if (!v) return undefined;
  const open = v.items.filter((t) => t.state !== "done");
  return { open: open.length, blocked: open.filter((t) => t.waiting.some((w) => w.hard)).length, done: v.items.length - open.length, pay: v.pay.length > 0 };
}

/** Месяц в шторке. min — раньше этого дня не выбрать (перенос в прошлое невозможен). */
export function DaySheet({ today, sel, min, label, onPick, onClose }: {
  today: string; sel: string | null; min?: string; label: string; onPick: (iso: string) => void; onClose: () => void;
}) {
  const [first, setFirst] = useState(monthOf(sel || today));
  const grid = gridDays(first);
  const [cal] = useData(() => api.calendar(grid[0], grid[grid.length - 1]), [first]);
  const pick = (iso: string) => { onClose(); onPick(iso); };
  return (
    <Sheet label={label} onClose={onClose}>
      <MonthHead first={first} onShift={(n) => setFirst(shiftMonth(first, n))} onToday={() => pick(today)} />
      <MonthGrid first={first} today={today} sel={sel} band min={min} marks={(iso) => markOf(cal, iso)} onPick={pick} />
      <p className="p-lead p-key">Точка — задача, красная — ждёт другую, жёлтая — платёж.</p>
    </Sheet>
  );
}

/** «Сегодня · Завтра · Дата · Без даты». Выбранный другой день виден на месте «Даты». */
export function DaySeg({ today, value, onPick, none = true }: { today: string; value: string | null; onPick: (d: string | null) => void; none?: boolean }) {
  const [cal, setCal] = useState(false);
  const tomorrow = addDays(today, 1);
  const other = value !== null && value !== today && value !== tomorrow;
  const b = (on: boolean, label: string, f: () => void) => <button type="button" className={on ? "on" : ""} aria-pressed={on} onClick={f}>{label}</button>;
  return (
    <>
      <div className="seg" role="group" aria-label="Когда">
        {b(value === today, "Сегодня", () => onPick(today))}
        {b(value === tomorrow, "Завтра", () => onPick(tomorrow))}
        {b(other, other ? wdShort(value) : "Дата", () => setCal(true))}
        {none && b(value === null, "Без даты", () => onPick(null))}
      </div>
      {cal && <DaySheet label="Выбор дня" today={today} sel={value} min={today} onPick={onPick} onClose={() => setCal(false)} />}
    </>
  );
}

// ---------- вкладки ----------

export function Tabs<T extends string>({ items, value, onPick, label }: { items: { v: T; label: string; n?: number | string }[]; value: T; onPick: (v: T) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { // вкладок больше, чем помещается: выбранную — показать целиком
    const bar = box.current, on = bar?.querySelector(".on")?.getBoundingClientRect();
    if (bar && on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft += on.left - bar.getBoundingClientRect().left - (bar.clientWidth - on.width) / 2;
  }, [value]);
  return (
    <div className="p-lt" role="tablist" aria-label={label} ref={box}>
      {items.map((i) => (
        <button key={i.v} role="tab" aria-selected={i.v === value} className={i.v === value ? "on" : ""} onClick={() => onPick(i.v)}>{i.label}{i.n ? <span>{i.n}</span> : null}</button>
      ))}
    </div>
  );
}

// ---------- поле, которое растёт под текст ----------

export function Grow({ ref, max = 168, autoFocus, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement>; max?: number }) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const fit = useCallback(() => {
    const el = own.current;
    if (!el) return;
    const row = el.parentElement!;
    row.style.height = `${row.offsetHeight}px`; // пока меряем, соседи стоят: лента чата не прыгает на каждой букве
    el.style.height = "auto";
    const h = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    el.style.height = `${Math.min(h, max)}px`;
    el.style.overflowY = h > max ? "auto" : "hidden";
    el.style.touchAction = h > max ? "pan-y" : "";
    row.style.height = "";
  }, [max]);
  useLayoutEffect(fit, [p.value, fit]);
  useEffect(() => { void document.fonts?.ready.then(fit); }, [fit]);
  useLayoutEffect(() => { if (autoFocus) own.current?.focus({ preventScroll: true }); }, []); // без сдвига страницы на iPhone
  return <textarea {...p} ref={(el) => { own.current = el; if (typeof ref === "function") ref(el); else if (ref) ref.current = el; }} />;
}

// ---------- место в списке ----------

/** Страница прокручивается сама, браузер её место не помнит: новая — с начала, «Назад» — туда, где были. */
export function useScrollMemory() {
  const loc = useLocation();
  const type = useNavigationType();
  const pos = useRef(new Map<string, number>());
  const cur = useRef(loc.key);
  const path = useRef<string | null>(null);
  useEffect(() => {
    const was = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    const on = () => {
      if (path.current?.startsWith("/hermes")) return; // там прокручивается лента, а не страница
      if (!document.documentElement.classList.contains("p-lock")) pos.current.set(cur.current, window.scrollY);
      document.documentElement.classList.toggle("p-scrolled", window.scrollY > 4);
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); window.history.scrollRestoration = was; document.documentElement.classList.remove("p-scrolled"); };
  }, []);
  useLayoutEffect(() => {
    const same = path.current === loc.pathname;
    path.current = loc.pathname;
    cur.current = loc.key;
    if (loc.pathname.startsWith("/hermes")) return; // разговор сам показывает конец
    if (type === "REPLACE" && same) return; // выбрали день на том же экране — остаёмся на месте
    const y = type === "POP" ? pos.current.get(loc.key) ?? 0 : 0;
    let id = 0, n = 0;
    const go = () => {
      window.scrollTo(0, y);
      // данные встают чуть позже страницы: пока она короче нужного места — пробуем снова, до полусекунды
      if (y && Math.abs(window.scrollY - y) > 2 && n++ < 30) id = requestAnimationFrame(go);
    };
    go();
    const stop = () => cancelAnimationFrame(id);
    window.addEventListener("touchstart", stop, { passive: true, once: true });
    return () => { stop(); window.removeEventListener("touchstart", stop); };
  }, [loc.key, loc.pathname, type]);
}
