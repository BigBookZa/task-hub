// «Беклог и идеи» на телефоне (макет mockups/phone/backlog.html): три вкладки, поиск, запись идеи, «Запланировать» в шторке.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type TaskBrief } from "../api";
import { Icon } from "../components/Icon";
import { RepeatMark, useAnswered, waitedText } from "../components/Repeat";
import { useData, useUi } from "../components/ui";
import { addDays, localDay, relDay, shortDay, when } from "../util";
import { stepOf, useTaskActs, WaitSheet } from "./tasks";
import { Bar, Blank, DaySheet, Grow, Sheet, Tabs, usePhoneUi, Wait } from "./ui";

type Tab = "backlog" | "ideas" | "wait" | "archive";

export default function PhoneBacklog() {
  const ui = useUi();
  const { add } = usePhoneUi();
  const [search, setSearch] = useSearchParams();
  const tab = (["ideas", "wait", "archive"].includes(search.get("tab") || "") ? search.get("tab") : "backlog") as Tab;
  const [q, setQ] = useState("");
  const [idea, setIdea] = useState("");
  const [act, setAct] = useState<TaskBrief | null>(null);
  const [date, setDate] = useState<TaskBrief | null>(null);
  const [longer, setLonger] = useState<TaskBrief | null>(null);
  const answered = useAnswered();
  const [counts] = useData(api.counts);
  const today = counts?.today || "";
  const acts = useTaskActs(today);
  const find = q.trim() || undefined;
  const [list] = useData(() => (tab === "wait" ? api.tasks({ answer: 1 }) : tab === "archive" ? api.tasks({ state: "archived", q: find }) : api.tasks({ state: "backlog", kind: tab === "ideas" ? "idea" : "task", q: find })), [tab, find]);

  const addIdea = async () => {
    const text = idea.trim();
    if (!text) return;
    setIdea("");
    try { await api.createTask({ title: text, kind: "idea" }); ui.toast("Идея записана", { undoLast: true }); } catch (e) { setIdea(text); ui.fail(e); }
  };
  const run = (f: () => Promise<unknown>) => { setAct(null); void f(); };
  const search1 = (label: string) => (
    <label className="p-srch"><Icon n="search" /><input type="search" placeholder={label} aria-label={label} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" /></label>
  );
  const none = q.trim() ? <Blank icon="search" title="Ничего не найдено" /> : null;
  return (
    <>
      <Bar back="/more" title="Беклог и идеи" />
      <main>
        <Tabs label="Беклог, идеи, жду ответа, архив" value={tab} onPick={(v) => { setQ(""); setSearch(v === "backlog" ? {} : { tab: v }, { replace: true }); }}
          items={[{ v: "backlog", label: "Беклог", n: counts?.backlog }, { v: "ideas", label: "Идеи", n: counts?.ideas }, { v: "wait", label: "Жду ответа", n: counts?.answers }, { v: "archive", label: "Архив", n: counts?.archive }]} />
        {tab === "backlog" && (
          <>
            {(counts?.backlog || q) ? search1("Поиск по беклогу") : null}
            {!list ? <Wait /> : list.length === 0 ? none || (
              <Blank icon="backlog" title="Беклог пуст" text="Сюда попадают задачи без даты: «на когда-нибудь» и вернувшиеся из переносов."><button className="btn pri" onClick={() => add(null)}>Добавить задачу</button></Blank>
            ) : list.map((t) => (
              <div key={t.id} className="p-li" data-task={t.id}>
                <Link className="p-x" to={`/task/${t.id}`}><b className="w4">{t.title}</b><small>{[t.carried_from ? `вернулась из переносов ${shortDay(t.carried_from)}` : shortDay(localDay(t.created_at)), stepOf(t)].filter(Boolean).join(" · ")}</small></Link>
                <button className="p-ib" onClick={() => setAct(t)} aria-label={`Запланировать: ${t.title}`}><Icon n="planned" /></button>
              </div>
            ))}
          </>
        )}
        {tab === "ideas" && (
          <>
            <div className="p-pad p-idea">
              <Grow className="inp" rows={2} placeholder="Записать идею…" aria-label="Новая идея" value={idea} onChange={(e) => setIdea(e.target.value)} />
              {idea.trim() && <button className="btn pri wide" onClick={addIdea}>Записать</button>}
            </div>
            {!list ? <Wait /> : list.length === 0 ? <Blank icon="bulb" title="Идей пока нет" text="Записывайте сюда сырые мысли. Из идеи потом делается задача." /> : list.map((t) => (
              <section key={t.id} className="p-id" data-task={t.id} aria-label={t.title}>
                <Link to={`/task/${t.id}`}>{t.title}</Link><small>{shortDay(localDay(t.created_at))}{t.tag ? ` · ${t.tag}` : ""}</small>
                <div className="p-btns">
                  <button className="btn sm" onClick={() => acts.run(async () => { await api.patchTask(t.id, { kind: "task" }); }, "Идея стала задачей в беклоге")}>В задачу</button>
                  <button className="btn sm" onClick={() => acts.run(async () => { await api.archive(t.id); }, "Идея в архиве")}>В архив</button>
                </div>
              </section>
            ))}
          </>
        )}
        {tab === "wait" && (!list ? <Wait /> : list.length === 0 ? (
          <Blank icon="clock" title="Ответов не ждёте" text="Написали кому-то и ждёте — нажмите в задаче «Жду ответа». До выбранного дня её не будет ни в плане, ни в «Переносах»." />
        ) : list.filter((t) => t.wait).map((t) => (
          <section key={t.id} className="p-id" data-task={t.id} aria-label={t.title}>
            <Link to={`/task/${t.id}`}>{t.title}<RepeatMark t={t} /></Link>
            <small>{[t.wait!.who, waitedText(t.wait!.since, today), t.state === "carry" ? "в «Переносах»" : t.day! > today ? `вернётся ${relDay(t.day!, today)}` : "в плане сегодня"].filter(Boolean).join(" · ")}</small>
            <div className="p-btns">
              <button className="btn sm" onClick={() => void answered(t)}>Ответ получен</button>
              <button className="btn sm" onClick={() => setLonger(t)}>Ждать ещё</button>
            </div>
          </section>
        )))}
        {tab === "archive" && (
          <>
            {(counts?.archive || q) ? search1("Поиск по архиву") : null}
            {!list ? <Wait /> : list.length === 0 ? none || <Blank icon="archive" title="Архив пуст" text="Сюда попадает то, что вы убрали «В архив». Вернуть можно в любой момент." /> : list.map((t) => (
              <div key={t.id} className="p-li" data-task={t.id}>
                <Link className="p-x" to={`/task/${t.id}`}><b className="w4 muted">{t.title}</b><small>{t.done_at && today ? `закрыта ${when(t.done_at, today)}` : t.kind === "idea" ? "идея" : shortDay(localDay(t.created_at))}</small></Link>
                <button className="btn sm" onClick={() => acts.run(async () => { await api.backlog(t.id); }, "Вернул в беклог")}>Вернуть</button>
              </div>
            ))}
          </>
        )}
      </main>
      {act && (
        <Sheet title={act.title} sub="сейчас без даты" onClose={() => setAct(null)}>
          <div className="p-pad"><div className="p-btns eq">
            <button className="btn" onClick={() => run(() => acts.plan(act, today))}>Сегодня</button>
            <button className="btn" onClick={() => run(() => acts.plan(act, addDays(today, 1)))}>Завтра</button>
            <button className="btn" onClick={() => { setDate(act); setAct(null); }}><Icon n="planned" />Дата</button>
          </div></div>
          <div className="p-gap" />
          <Link className="p-li ic" to={`/task/${act.id}`}><Icon n="templates" /><span className="p-x"><b>Открыть задачу</b></span></Link>
          <button className="p-li ic" onClick={() => run(() => acts.archive(act))}><Icon n="archive" /><span className="p-x"><b>В архив</b></span></button>
        </Sheet>
      )}
      {longer && <WaitSheet t={longer} today={today} onClose={() => setLonger(null)} />}
      {date && <DaySheet label="Запланировать на день" today={today} sel={null} min={today} onPick={(d) => void acts.plan(date, d)} onClose={() => setDate(null)} />}
    </>
  );
}
