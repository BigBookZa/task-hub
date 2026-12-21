// «Беклог и идеи»: задачи без даты слева, сырые идеи справа; вкладки беклог / идеи / архив.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type TaskBrief } from "../api";
import { Icon } from "../components/Icon";
import { NewTask } from "../components/NewTask";
import { Shell } from "../components/Shell";
import { DateSeg, Empty, useData, useOutside, useUi } from "../components/ui";
import { chainLabel, localDay, shortDay } from "../util";

type Tab = "backlog" | "ideas" | "archive";

export default function Backlog() {
  const ui = useUi();
  const [tab, setTab] = useState<Tab>("backlog");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"new" | "old">("new");
  const [adding, setAdding] = useState(false);
  const [idea, setIdea] = useState("");
  const [counts] = useData(api.counts);
  const [backlog] = useData(() => api.tasks({ state: "backlog", kind: "task", q: q || undefined }), [q]);
  const [ideas] = useData(() => api.tasks({ state: "backlog", kind: "idea", q: q || undefined }), [q]);
  const [archive] = useData(() => (tab === "archive" ? api.tasks({ state: "archived", q: q || undefined }) : Promise.resolve([])), [tab, q]);
  const today = counts?.today || "";

  const sorted = (xs: TaskBrief[] | undefined) => (sort === "new" ? xs || [] : [...(xs || [])].reverse());
  const addIdea = async () => {
    if (!idea.trim()) return;
    const text = idea;
    setIdea("");
    try { await api.createTask({ title: text, kind: "idea" }); ui.toast("Идея записана", { undoLast: true }); }
    catch (e) { setIdea(text); ui.fail(e); }
  };
  const ideaBox = (
    <div className="quick"><input className="inp" placeholder="Записать идею…" aria-label="Новая идея" value={idea}
      onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addIdea()} /><button className="btn" onClick={addIdea}>Добавить</button></div>
  );

  const bl = sorted(backlog), id = sorted(ideas);
  const showIdeas = tab !== "archive";
  return (
    <Shell aside="none">
      <div className="scr-backlog fill">
        <div className="top">
          <h1>Беклог и идеи</h1><span className="sp" />
          <label className="search"><Icon n="search" /><input placeholder="Поиск по беклогу, идеям и архиву" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <button className="btn pri" onClick={() => setAdding(true)}>+ Задача</button>
        </div>
        <div className="tabs" role="tablist">
          {([["backlog", "Беклог", counts?.backlog], ["ideas", "Идеи", counts?.ideas], ["archive", "Архив", counts?.archive]] as const).map(([k, l, n]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}<span className="num">{n || ""}</span></button>
          ))}
        </div>
        {tab === "archive" ? (
          <div className="two" style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
            <section className="col">
              <div className="colh"><h2>Архив</h2><span className="muted">закрытые и убранные задачи и идеи</span></div>
              {(archive || []).length === 0 ? <section className="panel"><Empty icon="backlog" title="Архив пуст" text="Сюда попадает то, что вы убрали «В архив». Вернуть можно в любой момент." /></section> : (
                <div className="bl">{(archive || []).map((t) => <Row key={t.id} t={t} today={today} archived />)}</div>
              )}
            </section>
          </div>
        ) : (
          <div className="two">
            <section className="col" style={tab === "ideas" ? { display: "none" } : undefined}>
              <div className="colh"><h2>Беклог</h2><span className="muted">задачи без даты</span>
                <div className="r"><label className="filter">Сортировка:<select value={sort} onChange={(e) => setSort(e.target.value as "new" | "old")}><option value="new">новые</option><option value="old">старые</option></select></label></div>
              </div>
              {bl.length === 0 ? (
                <section className="panel"><Empty icon="backlog" title={q ? "Ничего не найдено" : "Беклог пуст"} text={q ? undefined : "Сюда попадают задачи без даты: «на когда-нибудь», вернувшиеся из переносов и то, что Гермес записал из чата."}>
                  {!q && <button className="btn pri" onClick={() => setAdding(true)}>+ Задача</button>}
                </Empty></section>
              ) : <div className="bl">{bl.map((t) => <Row key={t.id} t={t} today={today} />)}</div>}
            </section>
            {showIdeas && (
              <section className="col" style={tab === "ideas" ? { gridColumn: "1 / 3" } : undefined}>
                <div className="colh"><h2>Идеи</h2><span className="muted">сырые мысли, ещё не задачи</span></div>
                {id.length === 0 ? (
                  <section className="panel"><Empty icon="bulb" title={q ? "Ничего не найдено" : "Идей пока нет"} text={q ? undefined : "Записывайте сюда сырые мысли. Из идеи потом делается задача."}>{!q && ideaBox}</Empty></section>
                ) : (
                  <>{ideaBox}<div className="ideas">{id.map((t) => <Idea key={t.id} t={t} />)}</div></>
                )}
              </section>
            )}
          </div>
        )}
      </div>
      {adding && today && <NewTask today={today} day={null} onClose={() => setAdding(false)} open={false} />}
    </Shell>
  );
}

function Row({ t, today, archived }: { t: TaskBrief; today: string; archived?: boolean }) {
  const ui = useUi();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  const sub = t.carried_from ? `вернулась из переносов · ${shortDay(t.carried_from)}` : shortDay(localDay(t.created_at));
  const label = chainLabel(t);
  return (
    <div className="row" data-task={t.id} onClick={(e) => !(e.target as HTMLElement).closest("button,.pop") && nav(`/task/${t.id}`)}>
      <i className={t.kind === "idea" ? "ic bulb" : t.state === "done" ? "ic done" : "ic"} />
      <span className="t">{t.title}<small>{sub}</small></span>
      {label ? <span className={"chip" + (t.tag === "Гермес" ? " acc" : "")}>{label}</span> : <span />}
      {archived ? (
        <button className="btn sm" onClick={async () => { try { await api.backlog(t.id); ui.toast("Вернул в беклог", { undoLast: true }); } catch (e) { ui.fail(e); } }}>Вернуть</button>
      ) : (
        <div style={{ position: "relative" }} ref={ref}>
          <button className="btn sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>Запланировать</button>
          {open && <div className="pop" style={{ right: 0, top: 34 }}>
            <DateSeg today={today} onPick={async (d) => { setOpen(false); try { await api.plan(t.id, d); ui.toast(`«${t.title}» запланирована`, { undoLast: true }); } catch (e) { ui.fail(e); } }} />
          </div>}
        </div>
      )}
    </div>
  );
}

function Idea({ t }: { t: TaskBrief }) {
  const ui = useUi();
  const go = async (f: () => Promise<unknown>, msg: string) => { try { await f(); ui.toast(msg, { undoLast: true }); } catch (e) { ui.fail(e); } };
  return (
    <div className="idea" data-task={t.id}>
      <p>{t.title}</p>
      <div className="f"><i className="ic bulb xs" />{shortDay(localDay(t.created_at))}{t.tag ? ` · ${t.tag}` : ""}
        <div className="r">
          <button className="btn sm" onClick={() => go(() => api.patchTask(t.id, { kind: "task" }), "Идея стала задачей в беклоге")}>В задачу</button>
          <button className="btn sm ghost" onClick={() => go(() => api.archive(t.id), "Идея в архиве")}>В архив</button>
        </div>
      </div>
    </div>
  );
}
