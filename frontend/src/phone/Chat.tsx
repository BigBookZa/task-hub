// Гермес на телефоне — свой экран (макеты mockups/phone/chat.html и chat-task.html). /hermes — общий чат, /hermes/task:12 —
// чат задачи, цели, статьи, реестра или раздела. Сам разговор — тот же useChat, что в панели на компьютере.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type SyntheticEvent } from "react";
import { useParams } from "react-router-dom";
import { api, type ChatScope, type ChatThreadInfo } from "../api";
import { chatPeek, LiveRun, NotConfigured, placeholderOf, suggestions, Timeline, useChat } from "../components/Chat";
import { useHermes } from "../components/HermesBar";
import { Icon } from "../components/Icon";
import { ScopeLabel } from "../components/Shell";
import { useData } from "../components/ui";
import { localDay, plural } from "../util";
import { Bar, Grow, Sheet, Wait } from "./ui";
import { IPHONE } from "./usePhone";

/** Подсказки над полем: подпись короткая, Гермесу уходит полная фраза. */
const chipsOf = (scope: string): [string, string][] => (scope.startsWith("task:")
  ? [["Разбей на шаги", "Разбей эту задачу на шаги чек-листа"], ["С чего начать?", "С чего начать эту задачу?"], ["Перенеси на завтра", "Перенеси эту задачу на завтра"]]
  : suggestions(scope).map((t) => [t, t]));

/** Лента держится конца разговора, пока её не листают вверх. Под пальцем сама не едет: строка убегала бы из-под него. */
function useFeed(sig: string) {
  const box = useRef<HTMLElement>(null);
  const stick = useRef(true), finger = useRef(-1e9);
  const end = useCallback(() => {
    const el = box.current;
    if (el && stick.current && performance.now() - finger.current > 600) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => {
    const el = box.current!, root = document.documentElement;
    let last = 0, room = 0, timer = 0;
    const on = () => {
      // лента сдвинулась и сама: рядом выросло или сжалось поле (на iPhone — с первой буквой). Листают — когда высота та же
      const was = room;
      room = el.scrollHeight - el.clientHeight;
      if (room - el.scrollTop < 2) stick.current = true;
      else if (el.scrollTop < last && (room === was || performance.now() - finger.current < 600)) stick.current = false;
      last = el.scrollTop;
      root.classList.toggle("p-scrolled", last > 4);
    };
    const hold = () => { finger.current = performance.now(); };
    const free = (e: TouchEvent) => { if (!e.touches.length) { finger.current = -1e9; timer = window.setTimeout(end, 150); } };
    const size = new ResizeObserver(end); // открылась клавиатура, выросло поле — конец остаётся виден
    const quiet = { passive: true } as const;
    size.observe(el);
    el.addEventListener("scroll", on, quiet);
    el.addEventListener("touchstart", hold, quiet);
    el.addEventListener("touchmove", hold, quiet);
    el.addEventListener("touchend", free, quiet);
    el.addEventListener("touchcancel", free, quiet);
    return () => {
      size.disconnect();
      window.clearTimeout(timer);
      root.classList.remove("p-scrolled");
      el.removeEventListener("scroll", on);
      el.removeEventListener("touchstart", hold);
      el.removeEventListener("touchmove", hold);
      el.removeEventListener("touchend", free);
      el.removeEventListener("touchcancel", free);
    };
  }, [end]);
  useLayoutEffect(() => {
    end();
    const id = requestAnimationFrame(end);
    return () => cancelAnimationFrame(id);
  }, [sig, end]);
  return { box, toEnd: () => { stick.current = true; end(); } };
}

/** Касание поля: iPhone подвигает страницу, чтобы поле встало в середину экрана, и шапка уезжает. Фокус — без сдвига. */
const still = (e: MouseEvent<HTMLTextAreaElement>) => {
  if (!IPHONE || document.activeElement === e.currentTarget) return;
  e.preventDefault();
  e.currentTarget.focus({ preventScroll: true });
};
/** Касание кнопки не забирает фокус у поля: клавиатура остаётся открытой. */
const keep = { onPointerDown: (e: SyntheticEvent) => e.preventDefault(), onMouseDown: (e: SyntheticEvent) => e.preventDefault() };

export default function PhoneChat() {
  const scope = useParams().scope || "day";
  return <Talk key={scope} scope={scope} />;
}

function Talk({ scope }: { scope: string }) {
  const [counts] = useData(api.counts);
  const connected = !!useHermes()?.connected;
  const [info, setInfo] = useState<ChatScope | null>(() => chatPeek(scope)?.scope ?? null);
  const onInfo = useCallback((s: ChatScope | null) => setInfo(s), []);
  const { st, live, text, setText, view, setView, past, setPast, fresh, sig, ro, busy, send, stop, fresher } = useChat(scope, onInfo);
  const root = scope === "day";

  const { box, toEnd } = useFeed(sig);
  const say = (t?: string) => { toEnd(); send(t); };

  const items = st?.items || [];
  const empty = !items.length && !live;
  const off = !!st && !st.configured;
  return (
    <>
      <Bar back={root ? undefined : info?.link || "/more"} title="Гермес" lead={root ? <i className="av l">Г</i> : undefined} sub={<small><ScopeLabel info={info} connected={connected} /></small>}>
        <button className="p-ib" onClick={() => setPast(true)} disabled={!st || (!st.past && !st.thread)} aria-label="Прошлые разговоры" aria-haspopup="dialog"><Icon n="journal" /></button>
        <button className="p-ib" onClick={fresher} disabled={!st?.thread || ro || busy} aria-label="Новый разговор"><Icon n="pencil" /></button>
      </Bar>
      <main className="p-talk" ref={box} data-testid="chat-stream" aria-live="polite">
        {ro && st?.thread && <div className="p-note p-ro" data-testid="chat-readonly"><Icon n="lock" />{st.thread.label} · только чтение</div>}
        {!st ? <Wait /> : off ? <NotConfigured /> : empty && !ro ? (
          <div className="p-empty">
            <i className="av l">Г</i>
            <h2>{!connected ? "Гермес не отвечает" : fresh || st.past ? "Новый разговор" : root ? "Гермес на связи" : `Гермес: ${st.scope.label.toLowerCase()}`}</h2>
            <p>{!connected ? "Его шлюз не запущен. Когда он вернётся, здесь появятся его ответы и действия."
              : fresh || st.past ? "Прошлые темы сюда не переходят. Задачи, цели и справочник Гермес берёт из Task Hub."
              : root ? "Спросите его о чём угодно. Здесь же появятся его действия по задачам — с кнопками «Откатить» и «Подтвердить»."
              : scope.startsWith("task:") ? "Гермес видит задачу, цепочку и подсказку." : "Здесь разговор только про этот раздел — в других чатах его нет."}</p>
          </div>
        ) : <><Timeline items={items} ro={ro} mid={counts?.today || localDay(new Date().toISOString())} />{live && !ro && <LiveRun live={live} scope={scope} />}</>}
        {st?.error && <div className="say note err">Не удалось прочитать переписку: {st.error}</div>}
      </main>
      {ro ? (
        <div className={"p-comp" + (root ? "" : " low")} data-testid="chat-roc"><p>Это прошлый разговор: сюда не пишут. Гермес найдёт его, если попросить.</p><button className="btn wide" onClick={() => setView(null)}>К текущему разговору</button></div>
      ) : !off && (
        <div className={"p-comp" + (root ? "" : " low")}>
          {!busy && !text && <div className="p-sugg">{chipsOf(scope).map(([label, t]) => <button key={t} className="chip plain" onClick={() => say(t)}>{label}</button>)}</div>}
          <div className="in">
            <Grow className="inp" rows={1} max={140} value={text} placeholder={placeholderOf(scope)} aria-label="Сообщение Гермесу" onMouseDown={still} onChange={(e) => setText(e.target.value)} />
            {busy ? <button className="p-send stop" {...keep} onClick={stop} aria-label="Остановить ответ Гермеса"><i /></button>
              : <button className="p-send" {...keep} onClick={() => say()} disabled={!text.trim()} aria-label="Отправить"><Icon n="up" /></button>}
          </div>
        </div>
      )}
      {past && <Past scope={scope} current={view ?? st?.thread?.id ?? null} onClose={() => setPast(false)} onPick={(t) => { toEnd(); setPast(false); setView(t.current ? null : t.id); }} />}
    </>
  );
}

function Past({ scope, current, onPick, onClose }: { scope: string; current: number | null; onPick: (t: ChatThreadInfo) => void; onClose: () => void }) {
  const [r] = useData(() => api.chatThreads(scope), [scope]);
  return (
    <Sheet title="Прошлые разговоры" sub={scope === "day" ? "каждое утро общий чат начинается заново" : "новый — по кнопке или после 7 дней тишины"} onClose={onClose}>
      {!r ? <Wait /> : r.threads.length === 0 ? <p className="p-lead">Прошлых разговоров ещё нет.</p> : r.threads.map((t) => {
        const on = t.id === current || (current === null && t.current);
        return (
          <button key={t.id} className={"p-li" + (on ? " on" : "")} aria-pressed={on} onClick={() => onPick(t)}>
            <span className="p-x"><b>{t.title ? `«${t.title}»` : "Без сообщений"}</b><small>{t.label}{t.msgs ? ` · ${t.msgs} ${plural(t.msgs, "сообщение", "сообщения", "сообщений")}` : ""}</small></span>{on && <Icon n="check" />}
          </button>
        );
      })}
      <p className="p-lead p-key">Старый разговор открывается только для чтения. Гермес найдёт в нём нужное, если попросить.</p>
    </Sheet>
  );
}
