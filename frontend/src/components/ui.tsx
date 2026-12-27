// Общие кусочки интерфейса: пустое состояние, окно, сообщения с «Отменить», откат с конфликтом, выбор даты.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, lastDid, onChange, trackGets, type Conflict, type TaskBrief, type TaskFull } from "../api";
import { addDays, longDay, wdShort } from "../util";
import { Icon } from "./Icon";

export function Empty({ icon, title, text, eg, children, sm, avatar }: {
  icon?: string; title: string; text?: ReactNode; /** Пример под текстом. */ eg?: ReactNode; children?: ReactNode; sm?: boolean; avatar?: boolean;
}) {
  return (
    <div className={"empty" + (sm ? " sm" : "")}>
      <div className="ico">{avatar ? <i className="av">Г</i> : <Icon n={icon || "list"} />}</div>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {eg && <p className="eg">{eg}</p>}
      {children && <div className="a">{children}</div>}
    </div>
  );
}

export function Dialog({ title, onClose, children, foot, width }: {
  title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; width?: number;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dlg" role="dialog" aria-modal="true" aria-label={title} style={width ? { width } : undefined}>
        <div className="dh"><h2>{title}</h2><span className="sp" /><button className="btn sm ghost" onClick={onClose} aria-label="Закрыть"><Icon n="x" size={14} /></button></div>
        <div className="db">{children}</div>
        {foot && <div className="df">{foot}</div>}
      </div>
    </div>
  );
}

// ---------- сообщения и откат ----------

interface Extra { label: string; /** group — действие, о котором сообщение */ run: (group: string | null) => void }
interface Toast { id: number; text: string; err?: boolean; undo?: () => void; extra?: { label: string; run: () => void } }
interface Ctx {
  toast: (text: string, o?: { err?: boolean; undoLast?: boolean; /** вторая кнопка: что ещё предложить */ extra?: Extra }) => void;
  fail: (e: unknown) => void;
  undo: (group: string) => Promise<boolean>;
}
const ToastCtx = createContext<Ctx>(null!);
export const useUi = () => useContext(ToastCtx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const [conflict, setConflict] = useState<{ group: string; list: Conflict[]; resolve: (ok: boolean) => void } | null>(null);
  const seq = useRef(0);

  const drop = (id: number) => setItems((xs) => xs.filter((x) => x.id !== id));
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq.current;
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
    window.setTimeout(() => drop(id), t.extra ? 12000 : t.err ? 6000 : 7000);
  }, []);

  const undo = useCallback(async (group: string, force = false): Promise<boolean> => {
    try {
      await api.undo(group, force);
      push({ text: "Откатил" });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        return new Promise<boolean>((resolve) => setConflict({ group, list: e.data.conflicts, resolve }));
      }
      push({ text: e instanceof Error ? e.message : String(e), err: true });
      return false;
    }
  }, [push]);

  const ctx: Ctx = {
    toast: (text, o) => {
      const g = o?.undoLast ? lastDid() : null; // своё действие, а не последнее: рядом могли сделать что-то на телефоне
      const x = o?.extra;
      push({ text, err: o?.err, undo: g ? () => void undo(g) : undefined, extra: x && { label: x.label, run: () => x.run(g) } });
    },
    fail: (e) => push({ text: e instanceof Error ? e.message : String(e), err: true }),
    undo,
  };

  return (
    <ToastCtx.Provider value={ctx}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={"toast" + (t.err ? " err" : "") + (t.extra ? " two" : "")}>
            <span>{t.text}</span>
            {t.extra && <button onClick={() => { drop(t.id); t.extra!.run(); }}>{t.extra.label}</button>}
            {t.undo && <button onClick={() => { drop(t.id); t.undo!(); }}>Отменить</button>}
          </div>
        ))}
      </div>
      {conflict && (
        <Dialog title="С тех пор это меняли" onClose={() => { conflict.resolve(false); setConflict(null); }}
          foot={<>
            <button className="btn" onClick={() => { conflict.resolve(false); setConflict(null); }}>Не откатывать</button>
            <button className="btn pri" onClick={async () => {
              const c = conflict; setConflict(null);
              c.resolve(await undo(c.group, true));
            }}>Откатить всё равно</button>
          </>}>
          <p>Откат вернёт старые значения поверх более поздних правок:</p>
          <ul className="conflicts">{conflict.list.map((c, i) => <li key={i}>{c.message}</li>)}</ul>
        </Dialog>
      )}
    </ToastCtx.Provider>
  );
}

// ---------- загрузка данных ----------

// Последний ответ каждого загрузчика. Каждая страница рисует оболочку заново, и без этого на каждом переходе по
// меню пустело всё — список реестров, счётчики, страница — пока не придёт ответ (через интернет 0,1–0,5 с).
// Теперь сразу видны прошлые данные, свежие встают на их место. Ключ — запрошенные GET-адреса и текст загрузчика.
const last = new Map<string, unknown>();
const LAST_MAX = 300;
const remember = (k: string, d: unknown) => {
  last.delete(k);
  last.set(k, d);
  if (last.size > LAST_MAX) last.delete(last.keys().next().value as string);
};

/** Загружает данные и перезагружает их после любого изменения через API. Пока идёт первый ответ — прошлые данные
 * того же запроса; fresh — только свежие (форма правки заполняется из них один раз и не должна взять старое). */
export function useData<T>(load: () => Promise<T>, deps: unknown[] = [], opts?: { fresh?: boolean }): [T | undefined, () => void, unknown] {
  const [data, setData] = useState<T>();
  const [err, setErr] = useState<unknown>();
  const ref = useRef(load);
  ref.current = load;
  const fresh = !!opts?.fresh;
  const seq = useRef(0);
  const cur = useRef<T | undefined>(undefined); // что на экране
  const run = useCallback((first: boolean, soft = false) => {
    const put = (d: T) => { cur.current = d; setData(d); setErr(undefined); };
    const f = ref.current;
    const n = ++seq.current;
    const [p, urls] = trackGets(f);
    const key = urls.length ? urls.join(" ") + "|" + String(f) : "";
    if (first && key && !fresh && last.has(key)) put(last.get(key) as T);
    // ответ запуска, который уже сменился новым (другие параметры, перечитка), на экран не попадает: иначе пустой
    // ответ раннего запуска затирал данные позднего
    p.then((d) => {
      if (key) remember(key, d);
      if (n !== seq.current) return;
      // изменилось где-то ещё, но не то, что здесь: экран и начатые на нём правки остаются как есть
      if (soft && cur.current !== undefined && JSON.stringify(d) === JSON.stringify(cur.current)) { setErr(undefined); return; }
      put(d);
    }, (e) => { if (n === seq.current) setErr(e); });
  }, [fresh]);
  const reload = useCallback(() => run(false), [run]);
  // до отрисовки: прошлые данные встают раньше, чем экран успеет показаться пустым
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => run(true), deps);
  useEffect(() => onChange((soft) => run(false, soft)), [run]);
  return [data, reload, err];
}

/** « · следующий раз — пн, 4 января» — у задачи с повтором. */
export const nextText = (r: TaskFull) => (r.next ? ` · следующий раз — ${longDay(r.next.day)}` : "");

/** Кружок задачи: готово или вернуть в работу — с сообщением и «Отменить». Ждёт другую задачу — говорит какую. */
export function useCheck() {
  const ui = useUi();
  return async (t: TaskBrief) => {
    try {
      if (t.state === "done") {
        await api.reopen(t.id);
        ui.toast(`«${t.title}» снова в работе`, { undoLast: true });
      } else {
        const r = await api.complete(t.id);
        const freed = (r.freed?.length ? ` · больше не ждёт: «${r.freed[0].title}»` : "") + nextText(r);
        ui.toast(`Готово: «${t.title}»${freed}`, { undoLast: true });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) ui.toast(`Сначала нужно закрыть: ${e.message.replace(/^Ждёт: /, "")}`, { err: true });
      else ui.fail(e);
    }
  };
}

// ---------- выбор даты ----------

export function DateSeg({ today, value, onPick, extra = true }: {
  today: string; value?: string | null; onPick: (d: string) => void; extra?: boolean;
}) {
  const [custom, setCustom] = useState(false);
  const opts = [{ d: today, l: "Сегодня" }, { d: addDays(today, 1), l: "Завтра" }];
  if (extra) {
    const fri = (5 - new Date(today).getUTCDay() + 7) % 7 || 7;
    if (fri > 1) opts.push({ d: addDays(today, fri), l: wdShort(addDays(today, fri)) });
  }
  // выбранный день не из списка (например, из «Запланированных») — своей кнопкой, чтобы было видно, куда встанет
  if (value && !opts.some((o) => o.d === value)) opts.push({ d: value, l: wdShort(value) });
  return (
    <div className="seg">
      {opts.map((o) => <button key={o.d} className={value === o.d ? "on" : ""} onClick={() => onPick(o.d)}>{o.l}</button>)}
      {custom ? (
        <DayInput today={today} autoFocus label="Дата" onPick={onPick} onCancel={() => setCustom(false)} />
      ) : (
        <button onClick={() => setCustom(true)}>Дата…</button>
      )}
    </div>
  );
}

/** «24.12», «24.12.26» или «24.12.2026» → ISO. Без года — ближайшая такая дата не раньше сегодня. */
export function parseDay(text: string, today: string): string | null {
  const m = /^\s*(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?\s*$/.exec(text);
  if (!m) return null;
  const [d, mo] = [+m[1], +m[2]];
  let y = m[3] ? +m[3] : +today.slice(0, 4);
  if (m[3] && m[3].length === 2) y += 2000;
  const iso = (yy: number) => `${yy}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const ok = (s: string) => { const t = new Date(s + "T00:00:00Z"); return !isNaN(+t) && t.toISOString().slice(0, 10) === s; };
  let out = iso(y);
  if (!ok(out)) return null;
  if (!m[3] && out < today) out = iso(y + 1);
  return ok(out) ? out : null;
}

/** Поле даты в русском формате: не зависит от языка браузера (у input type=date он бывает американским). */
export function DayInput({ today, value, onPick, onCancel, label, autoFocus, id }: {
  today: string; value?: string; onPick: (d: string) => void; onCancel?: () => void; label?: string; autoFocus?: boolean; id?: string;
}) {
  const show = (iso?: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
  const [text, setText] = useState(show(value));
  const [bad, setBad] = useState(false);
  // набрано, но ещё не принято: день по умолчанию, пришедший с сервера позже, такой текст не затирает — иначе цепочка
  // молча вставала на завтра вместо введённого дня
  const draft = useRef(false);
  useEffect(() => { if (!draft.current) setText(show(value)); }, [value]);
  const commit = () => {
    const d = parseDay(text, today);
    draft.current = !d && !!text.trim();
    if (!text.trim()) { onCancel?.(); return; }
    setBad(!d);
    if (d && d !== value) onPick(d);
  };
  // без «сегодня» дату без года не понять: из поля уже ушли, а оно пришло только теперь — принять
  useEffect(() => { if (bad) commit(); }, [today]);
  const err = bad && !!today;
  return (
    <input id={id} className={"inp num" + (err ? " bad" : "")} autoFocus={autoFocus} value={text} placeholder="дд.мм.гггг" inputMode="numeric"
      aria-label={id ? undefined : label} aria-invalid={err || undefined} title={err ? "Дата в виде 24.12 или 24.12.2026" : undefined}
      onChange={(e) => { draft.current = true; setText(e.target.value); setBad(false); }} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") onCancel?.(); }} />
  );
}

/** Закрыть всплывающее меню по щелчку мимо. */
export function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", f);
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("mousedown", f); window.removeEventListener("keydown", k); };
  }, [open, close]);
  return ref;
}
