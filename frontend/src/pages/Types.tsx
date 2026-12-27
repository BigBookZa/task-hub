// «Шаблоны → Типы задач»: подсказка с версиями, чек-лист по умолчанию, оценка; справа — как это видно в задаче.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Part, type TaskType, type TypeChecklistItem } from "../api";
import { ArticlePicker } from "../components/kb";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { Dialog, Empty, useData, useUi } from "../components/ui";
import { useHold } from "../live";
import { dur, localDay, shortDay } from "../util";
import { HintView } from "./Task";
import { AskDialog, NameDialog, TplTabs } from "./Templates";

/** «30 мин · в 2 шаблонах · 3 разовых» */
export const typeSub = (t: TaskType) => {
  const n = t.used_in.length;
  return [t.estimate_min ? dur(t.estimate_min) : "без оценки", n ? `в ${n} ${n === 1 ? "шаблоне" : "шаблонах"}` : "", t.single_tasks ? `${t.single_tasks} разовых` : ""].filter(Boolean).join(" · ");
};

/** Новый тип задачи: сразу открывается. */
export function useNewType() {
  const ui = useUi();
  const nav = useNavigate();
  return async (name: string) => {
    try { const t = await api.createType({ name }); ui.toast(`Тип «${t.name}» создан`, { undoLast: true }); nav(`/types/${t.id}`); return true; }
    catch (e) { ui.fail(e); return false; }
  };
}

/** Правка и удаление типа. */
export function useTypeActs(t: TaskType) {
  const ui = useUi();
  const run = async (f: () => Promise<unknown>, said?: string) => {
    try { await f(); if (said) ui.toast(said, { undoLast: true }); return true; } catch (e) { ui.fail(e); return false; }
  };
  const save = (b: Partial<TaskType>, said?: string) => run(() => api.patchType(t.id, b), said);
  return {
    save,
    hint: (hint: string) => save({ hint }, "Подсказка обновлена — во всех открытых задачах этого типа"),
    article: (article_id: number | null) => save({ article_id }, article_id ? "Статья привязана к типу" : "Статья убрана у типа"),
    checklist: (checklist: TypeChecklistItem[], said = "Чек-лист сохранён") => save({ checklist }, said),
    remove: () => run(() => api.deleteType(t.id), `Тип «${t.name}» удалён`),
  };
}

export default function Types() {
  const create = useNewType();
  const params = useParams();
  const [list] = useData(api.types);
  const [counts] = useData(api.counts);
  const [making, setMaking] = useState(false);
  const [asking, setAsking] = useState(false);
  const sel = list?.find((t) => t.id === Number(params.id)) || list?.[0];
  return (
    <Shell fold hermes={{ scope: "pipeline" }}>
      <div className="scr-types fill">
        <div className="top"><h1>Шаблоны</h1><span className="sp" />
          <button className="btn" onClick={() => setAsking(true)}>Описать Гермесу</button>
          <button className="btn pri" onClick={() => setMaking(true)}>+ Тип задачи</button></div>
        <TplTabs on="types" c={counts} />
        {list && list.length === 0 ? (
          <div className="scroll" style={{ display: "flex" }}>
            <Empty icon="types" title="Типов задач нет" text="Тип задачи — подсказка, чек-лист по умолчанию и оценка для задачи, которая повторяется: «Зарегистрировать аккаунты», «Проверить прокси». Пишете один раз, подставляется в каждую такую задачу.">
              <button className="btn pri" onClick={() => setMaking(true)}>+ Тип задачи</button>
              <button className="btn" onClick={() => setAsking(true)}>Описать Гермесу</button>
            </Empty>
          </div>
        ) : (
          <div className="split">
            <div className="tlist">
              {(list || []).map((t) => (
                <Link key={t.id} className={"tc" + (t.id === sel?.id ? " on" : "")} to={`/types/${t.id}`}><b>{t.name}</b><small>{typeSub(t)}</small></Link>
              ))}
            </div>
            {sel ? <Editor key={sel.id} t={sel} /> : <div />}
            {sel ? <Preview t={sel} /> : <div />}
          </div>
        )}
      </div>
      {asking && <AskDialog kind="type" onClose={() => setAsking(false)} />}
      {making && <NameDialog title="Новый тип задачи" label="Название типа" placeholder="Регистрация аккаунтов" onClose={() => setMaking(false)}
        onSave={async (name) => { if (await create(name)) setMaking(false); }} />}
    </Shell>
  );
}

function Editor({ t }: { t: TaskType }) {
  const acts = useTypeActs(t);
  const { save } = acts;
  const nav = useNavigate();
  const [f, setF] = useState({ name: t.name, default_title: t.default_title, estimate_min: t.estimate_min, part: t.part });
  const [cl, setCl] = useState<TypeChecklistItem[]>(t.checklist);
  const [hint, setHint] = useState<string | null>(null);
  const [vers, setVers] = useState(false);
  const [pickArt, setPickArt] = useState(false);
  useEffect(() => { setF({ name: t.name, default_title: t.default_title, estimate_min: t.estimate_min, part: t.part }); setCl(t.checklist); }, [t]);
  const clDirty = JSON.stringify(cl) !== JSON.stringify(t.checklist);
  useHold(clDirty || hint !== null);
  const blur = (k: keyof typeof f) => () => { if (f[k] !== t[k]) save({ [k]: f[k] } as Partial<TaskType>); };
  const upd = (i: number, p: Partial<TypeChecklistItem>) => setCl((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));

  return (
    <div className="ed">
      <input className="name" aria-label="Название типа" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} onBlur={blur("name")} />
      <p className="desc" style={{ marginBottom: 4 }}>Тип задачи — подсказка, чек-лист по умолчанию и оценка. Всё это появляется в каждой задаче этого типа: и в шаге цепочки, и в разовой задаче.</p>
      <div className="sec"><div className="row3">
        <div className="field"><label htmlFor="ty-title">Название по умолчанию</label><input id="ty-title" className="inp" value={f.default_title} placeholder="Зарегистрировать {N} аккаунтов" onChange={(e) => setF({ ...f, default_title: e.target.value })} onBlur={blur("default_title")} /></div>
        <div className="field"><label htmlFor="ty-est">Оценка, минут</label><input id="ty-est" className="inp num" type="number" min={0} value={f.estimate_min ?? ""} onChange={(e) => setF({ ...f, estimate_min: e.target.value ? Number(e.target.value) : null })} onBlur={blur("estimate_min")} /></div>
        <div className="field"><label htmlFor="ty-part">Часть дня</label><select id="ty-part" className="inp" value={f.part ?? ""} onChange={(e) => { const p = (e.target.value || null) as Part | null; setF({ ...f, part: p }); save({ part: p }); }}><option value="">любая</option><option value="morning">утро</option><option value="day">день</option><option value="evening">вечер</option></select></div>
      </div></div>

      <div className="sec">
        <div className="sec-h"><b>Подсказка</b>{t.hint && <span className="muted" style={{ fontSize: 12.5 }}>версия {t.hint_version} · {shortDay(localDay(t.updated_at))}</span>}
          <span className="r">{t.hint_version > 1 && <button className="btn sm ghost" onClick={() => setVers(true)}>История версий</button>}{hint === null && <button className="btn sm" onClick={() => setHint(t.hint)}>Изменить</button>}</span></div>
        {hint !== null ? (
          <div className="field">
            <textarea className="inp" rows={7} autoFocus value={hint} onChange={(e) => setHint(e.target.value)} aria-label="Подсказка"
              placeholder={"Каждый шаг с новой строки.\nНе делать: … или Стоп: … — отдельной строкой, будет выделено красным"} />
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn sm pri" onClick={async () => { await acts.hint(hint); setHint(null); }}>Сохранить</button>
              <button className="btn sm" onClick={() => setHint(null)}>Отмена</button>
            </div>
          </div>
        ) : t.hint ? <div className="hint-e"><HintView text={t.hint} /></div>
          : <div className="muted-note" style={{ paddingTop: 0 }}>Подсказки нет. <button className="link-btn" onClick={() => setHint("")}>Написать</button></div>}
        <div className="arts" style={{ marginTop: 10 }} data-testid="type-article">
          <span className="muted" style={{ fontSize: 12.5 }}>Подробнее в Справочнике:</span>
          {t.article ? (
            <span className="achip x"><Link to={`/kb/${t.article.id}`}><Icon n="kb" size={13} />{t.article.title}</Link>
              <button aria-label="Убрать статью у типа" onClick={() => acts.article(null)}><Icon n="x" size={12} /></button></span>
          ) : null}
          <button className="link-btn" onClick={() => setPickArt(true)}>{t.article ? "сменить" : "выбрать статью"}</button>
          {pickArt && <ArticlePicker title="Статья для типа" onClose={() => setPickArt(false)}
            onPick={(id) => { setPickArt(false); void acts.article(id); }} />}
        </div>
      </div>

      <div className="sec">
        <div className="sec-h"><b>Чек-лист по умолчанию</b><span className="r">
          {clDirty && <><button className="btn sm" onClick={() => setCl(t.checklist)}>Отменить</button><button className="btn sm pri" onClick={() => acts.checklist(cl)}>Сохранить</button></>}
          <button className="btn sm" onClick={() => setCl((xs) => [...xs, { text: "", estimate_min: null, hermes_can: false }])}>+ Пункт</button></span></div>
        {cl.length === 0 ? <div className="muted-note" style={{ paddingTop: 0 }}>Пунктов нет.</div> : (
          <ul className="tcl">
            {cl.map((it, i) => (
              <li key={i}>
                <input className="inp" value={it.text} placeholder="Пункт ({N} — число при запуске)" aria-label={`Пункт ${i + 1}`} onChange={(e) => upd(i, { text: e.target.value })} />
                <button className={"hm" + (it.hermes_can ? " on" : "")} aria-pressed={it.hermes_can} onClick={() => upd(i, { hermes_can: !it.hermes_can })}><i className="av xs">Г</i>может Гермес</button>
                <input className="inp num" type="number" min={0} value={it.estimate_min ?? ""} placeholder="мин" aria-label="Оценка, минут" onChange={(e) => upd(i, { estimate_min: e.target.value ? Number(e.target.value) : null })} />
                <button className="btn sm ghost" aria-label="Удалить пункт" onClick={() => setCl((xs) => xs.filter((_, k) => k !== i))}><Icon n="x" size={13} /></button>
              </li>
            ))}
          </ul>
        )}
        <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>«Может Гермес»: пункт можно отдать ему кнопкой «Гермесу» в задаче. Начнёт после вашего «Подтвердить».</p>
      </div>
      <div style={{ marginTop: 24 }}>
        <button className="btn sm ghost danger" onClick={async () => { if (await acts.remove()) nav("/types"); }}>Удалить тип</button>
      </div>
      {vers && <Versions id={t.id} onClose={() => setVers(false)} />}
    </div>
  );
}

function Versions({ id, onClose }: { id: number; onClose: () => void }) {
  const [v] = useData(() => api.hintVersions(id), [id]);
  return (
    <Dialog title="История версий подсказки" onClose={onClose} width={620}>
      <ul className="vers">{(v || []).map((x) => <li key={x.version}><small>версия {x.version}{x.current ? " · текущая" : ""} · {shortDay(localDay(x.at))}</small>{x.text || "пусто"}</li>)}</ul>
    </Dialog>
  );
}

function Preview({ t }: { t: TaskType }) {
  const lines = t.hint.split("\n").filter((l) => l.trim());
  const title = (t.default_title || t.name).replace("{N}", "20");
  return (
    <aside className="side">
      <h2>Так видно в задаче</h2>
      <p className="muted" style={{ fontSize: 12.5, margin: "-6px 0 12px" }}>карточка «{title}»</p>
      <div className="mini">
        <h3>{title}</h3>
        {lines.length > 0 && <div className="hc"><b>Подсказка</b>{lines.slice(0, 2).map((l, i) => `${i + 1}. ${l.slice(0, 32)}${l.length > 32 ? "…" : ""} `)}{lines.length > 2 && <span className="muted">ещё {lines.length - 2}</span>}</div>}
        {t.checklist.length > 0 && <ul>{t.checklist.slice(0, 3).map((c, i) => <li key={i}><i className="cb" />{c.text.replace("{N}", "20")}</li>)}{t.checklist.length > 3 && <li className="muted">ещё {t.checklist.length - 3} пункта</li>}</ul>}
      </div>
      <section className="panel" style={{ marginTop: 14 }}><div className="ph"><b>Используется</b></div><div className="pb" style={{ paddingTop: 2, paddingBottom: 2 }}>
        {t.used_in.length === 0 && !t.single_tasks ? <p className="muted" style={{ padding: "7px 0", fontSize: 13 }}>Пока нигде.</p> : (
          <ul className="used">
            {t.used_in.map((u) => <li key={u.template_id + "-" + u.step}><Link to={`/templates/${u.template_id}`}>Шаблон «{u.template}» · шаг {u.step}</Link></li>)}
            {t.single_tasks > 0 && <li><span>Разовые задачи</span><span className="muted">{t.single_tasks}</span></li>}
          </ul>
        )}
      </div></section>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Правка подсказки сразу видна во всех открытых задачах этого типа. Закрытые задачи хранят версию, с которой делались.</p>
    </aside>
  );
}
