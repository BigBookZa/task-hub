// «Журнал Гермеса» на телефоне (макет mockups/phone/journal.html): действия по дням с «Откатить», фильтр — в шторке.
// Фильтр лежит в адресе: из журнала открывают задачу, а «Назад» возвращает к тем же записям.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Group } from "../api";
import { Icon } from "../components/Icon";
import { useUi } from "../components/ui";
import { dayTitle, JOURNAL_MAX, useJournal } from "../pages/Journal";
import { hm, plural } from "../util";
import { Bar, Blank, Seg, Sheet, Wait } from "./ui";

type Who = "hs" | "me" | "";
type From = "" | "chat" | "telegram" | "schedule";
const WHO: [Who, string][] = [["hs", "Гермеса"], ["me", "Мои"], ["", "Все"]];
const FROM: [From, string][] = [["", "Все"], ["chat", "Чат"], ["telegram", "Telegram"], ["schedule", "Сам"]];
const DAYS: [string, string][] = [["1", "1"], ["7", "7"], ["30", "30"], ["365", "Год"]];
/** Откуда пришло действие; «mcp» — сделано до 1.9.4 или идёт сразу несколько дел: откуда, неизвестно. */
const CAME: Record<string, string> = { chat: "чат", telegram: "Telegram", schedule: "по расписанию", web: "после «Подтвердить»", api: "скрипт" };

const noteOf = (g: Group) => [
  g.actor === "me" ? "вы" : CAME[g.source], g.undo_of && "откат действия", g.detail,
  g.count > 1 && `${g.count} ${plural(g.count, "изменение", "изменения", "изменений")}`,
].filter(Boolean).join(" · ");

export default function PhoneJournal() {
  const ui = useUi();
  const [sp, setSp] = useSearchParams();
  const [open, setOpen] = useState(false);
  const who = (sp.get("actor") ?? "hs") as Who, from = (sp.get("from") || "") as From, days = sp.get("days") || "7";
  const [q, setQ] = useState(sp.get("q") || ""); // в адрес — когда шторку закрыли: Safari не даёт менять его на каждой букве
  const { rows, cut, byDay, st, today } = useJournal({ who, source: who === "me" ? "" : from, days: Number(days) || 7, q: q.trim() });
  const put = (k: string, v: string, def: string) => setSp((x) => { const n = new URLSearchParams(x); if (v === def) n.delete(k); else n.set(k, v); return n; }, { replace: true });
  const chosen = [
    who !== "hs" && (who === "me" ? "мои действия" : "все действия"),
    who !== "me" && from && { chat: "из чата", telegram: "из Telegram", schedule: "сам, по расписанию" }[from],
    days !== "7" && (days === "1" ? "за сутки" : days === "365" ? "за год" : `за ${days} дней`),
    q.trim() && `«${q.trim()}»`,
  ].filter(Boolean).join(", ");
  const none = rows && rows.length === 0 && !chosen;
  const shut = () => { setOpen(false); put("q", q.trim(), ""); };
  const clear = (to: Record<string, string> = {}) => { setQ(""); setSp(to, { replace: true }); };
  return (
    <>
      <Bar back="/more" title="Журнал Гермеса" sub={st && <small>сегодня {st.today} {plural(st.today, "изменение", "изменения", "изменений")}{st.undone_today ? `, ${st.undone_today} откачено` : ""}</small>}>
        <button className="p-ib" onClick={() => setOpen(true)} aria-label="Фильтр" aria-haspopup="dialog"><Icon n="filter" /></button>
      </Bar>
      <main>
        {chosen && <div className="p-note p-flt"><span>Показаны {chosen}</span><button className="btn ghost sm" onClick={() => clear()}>Сбросить</button></div>}
        {!rows ? <Wait /> : none ? (
          <Blank icon="journal" title="За 7 дней Гермес ничего не менял" text="Здесь появится каждое его действие с кнопкой «Откатить».">
            <Link className="btn" to="/settings/hermes">Что ему можно</Link><button className="btn ghost" onClick={() => clear({ actor: "me" })}>Мои изменения</button>
          </Blank>
        ) : byDay.length === 0 ? <Blank icon="journal" title="Ничего не нашлось" text="Возьмите срок больше или уберите фильтр." />
          : byDay.map(([d, gs]) => (
            <section key={d}>
              <h2 className="p-gh">{dayTitle(d, today)}</h2>
              <div className="p-pad">{gs.map((g) => (
                <div key={g.group_id} className={"p-hist" + (g.undone_by ? " gone" : "")}><time>{hm(g.at)}</time>
                  <span className="p-x"><span>{g.summary}</span><small>{[noteOf(g), g.undone_by && "откачено"].filter(Boolean).join(" · ")}</small></span>
                  {g.undone_by ? null : g.undo_of ? (g.task_ids[0] ? <Link className="btn ghost sm" to={`/task/${g.task_ids[0]}`}>Открыть</Link> : null)
                    : <button className="btn ghost sm" onClick={() => void ui.undo(g.group_id)}>Откатить</button>}</div>
              ))}</div>
            </section>
          ))}
        {cut && <p className="p-lead p-all">Показаны последние {JOURNAL_MAX} действий. Более ранние — по фильтру: чьи они и откуда.</p>}
      </main>
      {open && (
        <Sheet title="Что показать" onClose={shut}>
          <label className="p-srch"><Icon n="search" />
            <input type="search" enterKeyHint="search" autoComplete="off" placeholder="Задача, аккаунт, слово" aria-label="Найти в журнале" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            {q && <button type="button" className="p-ib" aria-label="Очистить поиск" onPointerDown={(e) => e.preventDefault()} onClick={() => setQ("")}><Icon n="x" /></button>}
          </label>
          <div className="p-pad">
            <Seg<Who> label="Чьи действия" items={WHO} value={who} onPick={(v) => put("actor", v, "hs")} />
            {who !== "me" && <Seg<From> label="Откуда" items={FROM} value={from} onPick={(v) => put("from", v, "")} />}
            <Seg label="За сколько дней" items={DAYS} value={days} onPick={(v) => put("days", v, "7")} />
            <button className="btn pri wide p-go" onClick={shut}>Показать</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
