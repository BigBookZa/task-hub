// «Шаблоны → Цепочки»: шаги шаблона со связями «блокирует» и запуск на дату. «Описать Гермесу» — шаблон или тип со слов.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Part, type Template, type TplStep } from "../api";
import { askHermes } from "../components/Chat";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { DayInput, Dialog, Empty, useData, useUi } from "../components/ui";
import { useHold } from "../live";
import { addDays, dur, longDay, PART_RU, plural, range } from "../util";

export function TplTabs({ on, c }: { on: "tpl" | "types"; c?: { templates: number; types: number } }) {
  return (
    <div className="tabs">
      <Link className={on === "tpl" ? "on" : ""} to="/templates">Цепочки<span className="num">{c?.templates || ""}</span></Link>
      <Link className={on === "types" ? "on" : ""} to="/types">Типы задач<span className="num">{c?.types || ""}</span></Link>
    </div>
  );
}

/** «день 0», «день 1–5» — когда идёт шаг, считая от запуска. */
export const stepDay = (s: TplStep) => (s.duration_days > 1 ? `день ${s.day_offset}–${s.day_offset + s.duration_days - 1}` : `день ${s.day_offset}`);
/** Новый шаг встаёт на последний день предыдущего. */
export const newStep = (xs: TplStep[]): TplStep => {
  const last = xs[xs.length - 1];
  return { type_id: null, title: "", short: "", day_offset: last ? last.day_offset + last.duration_days - 1 : 0, duration_days: 1, part: null, link_hard: true };
};

/** Новый шаблон: с одним шагом, пустых не бывает; сразу открывается. */
export function useNewTemplate() {
  const ui = useUi();
  const nav = useNavigate();
  return async (name: string) => {
    try {
      const t = await api.createTemplate({ name, steps: [{ ...newStep([]), title: "Первый шаг" }] });
      ui.toast(`Шаблон «${t.name}» создан`, { undoLast: true });
      nav(`/templates/${t.id}`);
      return true;
    } catch (e) { ui.fail(e); return false; }
  };
}

/** «Описать Гермесу»: что подсказать и какую просьбу он получит — на компьютере и на телефоне одно и то же. */
export type AskKind = "tpl" | "type";
export const ASK: Record<AskKind, { label: string; hint: string; example: string; say: (t: string) => string }> = {
  tpl: { label: "Что за шаблон", hint: "Гермес соберёт шаги и принесёт на «Подтвердить».", example: "партия: прокси, аккаунты, регистрация, прогрев 5 дней, постинг",
    say: (t) => `Собери шаблон цепочки: ${t}\nПокажи шаги и принеси на «Подтвердить».` },
  type: { label: "Что за тип задачи", hint: "Гермес напишет подсказку и чек-лист и принесёт на «Подтвердить».", example: "проверка прокси: все отвечают, город совпадает, 30 минут, утром",
    say: (t) => `Заведи тип задачи: ${t}\nПокажи подсказку, чек-лист и оценку и принеси на «Подтвердить».` },
};
export function useAsk(kind: AskKind) {
  const ui = useUi();
  return async (t: string) => { try { await askHermes("pipeline", ASK[kind].say(t)); return true; } catch (e) { ui.fail(e); return false; } };
}

/** Правка и удаление шаблона. */
export function useTemplateActs(tpl: Template) {
  const ui = useUi();
  const run = async (f: () => Promise<unknown>, said?: string) => {
    try { await f(); if (said) ui.toast(said, { undoLast: true }); return true; } catch (e) { ui.fail(e); return false; }
  };
  return {
    put: (b: { name?: string; description?: string; steps?: TplStep[] }, said?: string) => run(() => api.putTemplate(tpl.id, b), said),
    remove: () => run(() => api.deleteTemplate(tpl.id), `Шаблон «${tpl.name}» удалён`),
  };
}

/** Запуск шаблона на дату без вида: название, число, первый день, что получится, запуск. */
export function useRun(tpl: Template, today?: string) {
  const ui = useUi();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [n, setN] = useState("");
  const [start, setStart] = useState("");
  const defName = `${tpl.name} ${tpl.runs + 1}`;
  const usesN = tpl.steps.some((s) => (s.title || "").includes("{N}"));
  const first = start || (today ? addDays(today, 1) : "");
  const [pv] = useData(() => (first ? api.preview(tpl.id, first, n || undefined) : Promise.resolve([])), [tpl, first, n]);
  const run = async (milestone_id?: number | null) => {
    try {
      const c = await api.runTemplate(tpl.id, { start: first, name: name.trim() || defName, n: n || null, milestone_id });
      ui.toast(`Запущено: ${c.name}, ${c.total} ${plural(c.total, "задача", "задачи", "задач")}`, { undoLast: true });
      nav(`/chains/${c.id}`);
      return true;
    } catch (e) { ui.fail(e); return false; }
  };
  return { name, setName, defName, n, setN, usesN, first, setStart, pv: pv || [], run };
}

export default function Templates() {
  const create = useNewTemplate();
  const params = useParams();
  const [list] = useData(api.templates);
  const [counts] = useData(api.counts);
  const [making, setMaking] = useState(false);
  const [asking, setAsking] = useState(false);
  const sel = list?.find((t) => t.id === Number(params.id)) || list?.[0];

  return (
    <Shell fold hermes={{ scope: "pipeline" }}>
      <div className="scr-tpl fill">
        <div className="top"><h1>Шаблоны</h1><span className="sp" />
          <button className="btn" onClick={() => setAsking(true)}>Описать Гермесу</button>
          <button className="btn pri" onClick={() => setMaking(true)}>+ Шаблон цепочки</button></div>
        <TplTabs on="tpl" c={counts} />
        {list && list.length === 0 ? (
          <div className="scroll" style={{ display: "flex" }}>
            <Empty icon="templates" title="Шаблонов цепочек нет" text="Шаблон цепочки: повторяющийся набор шагов со связями «блокирует». Каждый шаг становится задачей своего типа. Запуск на дату создаёт цепочку с готовыми задачами."
              eg={<>Проще всего описать словами: <span className="chip">{ASK.tpl.example}</span></>}>
              <button className="btn pri" onClick={() => setAsking(true)}>Описать Гермесу</button>
              <button className="btn" onClick={() => setMaking(true)}>+ Шаблон цепочки</button>
            </Empty>
          </div>
        ) : (
          <div className="split">
            <div className="tlist">
              {(list || []).map((t) => (
                <Link key={t.id} className={"tc" + (t.id === sel?.id ? " on" : "")} to={`/templates/${t.id}`}>
                  <b>{t.name}</b><small>{t.steps.length} {t.steps.length < 5 ? "шага" : "шагов"} · запускался {t.runs} раз</small>
                </Link>
              ))}
            </div>
            {sel ? <Editor key={sel.id} tpl={sel} /> : <div />}
            {sel ? <Run key={"r" + sel.id} tpl={sel} today={counts?.today} /> : <div />}
          </div>
        )}
      </div>
      {asking && <AskDialog kind="tpl" onClose={() => setAsking(false)} />}
      {making && <NameDialog title="Новый шаблон цепочки" label="Название" placeholder="Партия" onClose={() => setMaking(false)}
        onSave={async (name) => { if (await create(name)) setMaking(false); }} />}
    </Shell>
  );
}

const drafts: Record<AskKind, string> = { tpl: "", type: "" }; // закрыли окно мимо — написанное не пропало

export function AskDialog({ kind, onClose }: { kind: AskKind; onClose: () => void }) {
  const ask = useAsk(kind), a = ASK[kind];
  const [v, setV] = useState(drafts[kind]);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (busy || !v.trim()) return;
    setBusy(true);
    if (await ask(v.trim())) { drafts[kind] = ""; onClose(); } else setBusy(false);
  };
  return (
    <Dialog title="Описать Гермесу" onClose={onClose} foot={<><button className="btn" onClick={onClose}>Отмена</button><button className="btn pri" disabled={busy || !v.trim()} onClick={() => void send()}>Отправить</button></>}>
      <div className="field"><label htmlFor="ask">{a.label}</label><textarea id="ask" className="inp" rows={4} autoFocus value={v} placeholder={`Например: ${a.example}`}
        onChange={(e) => { setV(e.target.value); drafts[kind] = e.target.value; }} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send(); }} /></div>
      <p className="muted sm">{a.hint}</p>
    </Dialog>
  );
}

export function NameDialog({ title, label, placeholder, onSave, onClose }: {
  title: string; label: string; placeholder?: string; onSave: (v: string) => void; onClose: () => void;
}) {
  const [v, setV] = useState("");
  return (
    <Dialog title={title} onClose={onClose} foot={<><button className="btn" onClick={onClose}>Отмена</button><button className="btn pri" disabled={!v.trim()} onClick={() => onSave(v.trim())}>Создать</button></>}>
      <div className="field"><label htmlFor="nd">{label}</label><input id="nd" className="inp" autoFocus value={v} placeholder={placeholder}
        onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && v.trim() && onSave(v.trim())} /></div>
    </Dialog>
  );
}

const when = (s: TplStep) => (s.part ? `${stepDay(s)} · ${PART_RU[s.part]}` : stepDay(s));

function Editor({ tpl }: { tpl: Template }) {
  const acts = useTemplateActs(tpl);
  const nav = useNavigate();
  const [types] = useData(api.types);
  const [kbl] = useData(api.kb);
  const [name, setName] = useState(tpl.name);
  const [desc, setDesc] = useState(tpl.description);
  const [steps, setSteps] = useState<TplStep[]>(tpl.steps);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { setSteps(tpl.steps); setName(tpl.name); setDesc(tpl.description); }, [tpl]);
  const dirty = JSON.stringify(steps) !== JSON.stringify(tpl.steps);
  useHold(dirty);

  const saveMeta = (b: { name?: string; description?: string }) => void acts.put(b);
  const saveSteps = async () => { if (await acts.put({ steps }, "Шаги сохранены")) setOpen(null); };
  const upd = (i: number, p: Partial<TplStep>) => setSteps((xs) => xs.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const moveStep = (i: number, d: number) => setSteps((xs) => { const a = [...xs]; [a[i], a[i + d]] = [a[i + d], a[i]]; return a; });

  return (
    <div className="ed">
      <input className="name" aria-label="Название шаблона" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== tpl.name && saveMeta({ name })} />
      <textarea className="desc" rows={2} aria-label="Описание шаблона" placeholder="Что это за цепочка, когда её запускать" value={desc}
        onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== tpl.description && saveMeta({ description: desc })} />
      <div className="toolbar" style={{ padding: "0 0 12px" }}>
        <b style={{ fontWeight: 600 }}>Шаги</b><span className="muted">{steps.length}</span><span className="sp" />
        {dirty && <><button className="btn sm" onClick={() => { setSteps(tpl.steps); setOpen(null); }}>Отменить</button><button className="btn sm pri" onClick={saveSteps}>Сохранить шаги</button></>}
        <button className="btn sm" onClick={() => { setSteps((xs) => [...xs, newStep(xs)]); setOpen(steps.length); }}>+ Шаг</button>
      </div>
      <div className="steps">
        {steps.map((s, i) => {
          const t = types?.find((x) => x.id === s.type_id);
          const title = s.title || t?.default_title || t?.name || "Без названия";
          const est = t?.estimate_min;
          return (
            <div key={i}>
              <div className={"sp2" + (open === i ? " open" : "")}>
                <span className="n">{i + 1}</span>
                <div style={{ minWidth: 0 }}>
                  <b>{title}</b>
                  <small>{t ? <>тип <Link to={`/types/${t.id}`}>«{t.name}»</Link>{t.hint ? " · подсказка" : ""}{t.checklist.length ? ` · чек-лист ${t.checklist.length}` : ""}</> : "без типа"}{s.short ? ` · в полосе: «${s.short}»` : ""}
                    {s.article ? <> · статья <Link to={`/kb/${s.article.id}`}>«{s.article.title}»</Link></> : null}</small>
                </div>
                <div className="chips">
                  <span className="chip">{when(s)}</span>
                  {est ? <span className="chip">{dur(est)}{s.duration_days > 1 ? "/день" : ""}</span> : null}
                  <span className="ctl">
                    <button className="btn sm ghost" aria-label="Выше" disabled={i === 0} onClick={() => moveStep(i, -1)}><Icon n="arrowUp" size={14} /></button>
                    <button className="btn sm ghost" aria-label="Ниже" disabled={i === steps.length - 1} onClick={() => moveStep(i, 1)}><Icon n="arrowDown" size={14} /></button>
                    <button className="btn sm ghost" onClick={() => setOpen(open === i ? null : i)}>{open === i ? "Свернуть" : "Изменить"}</button>
                  </span>
                </div>
                {open === i && (
                  <div className="form">
                    <div className="field wide"><label>Название задачи ({"{N}"} — число при запуске)</label><input className="inp" value={s.title} placeholder={t?.default_title || "Название"} onChange={(e) => upd(i, { title: e.target.value })} /></div>
                    <div className="field"><label>Тип задачи</label><select className="inp" value={s.type_id ?? ""} onChange={(e) => upd(i, { type_id: e.target.value ? Number(e.target.value) : null })}><option value="">без типа</option>{(types || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
                    <div className="field"><label>Подпись в полосе</label><input className="inp" value={s.short} placeholder="Аккаунты" onChange={(e) => upd(i, { short: e.target.value })} /></div>
                    <div className="field"><label>Статья справочника</label><select className="inp" aria-label="Статья справочника" value={s.article_id ?? ""}
                      onChange={(e) => { const a = [...(kbl?.guide || []), ...(kbl?.quick || [])].find((x) => x.id === Number(e.target.value));
                        upd(i, { article_id: a ? a.id : null, article: a ? { id: a.id, title: a.title } : null }); }}>
                      <option value="">без статьи</option>{[...(kbl?.guide || []), ...(kbl?.quick || [])].map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></div>
                    <div className="field"><label>Часть дня</label><select className="inp" value={s.part ?? ""} onChange={(e) => upd(i, { part: (e.target.value || null) as Part | null })}><option value="">из типа</option><option value="morning">утро</option><option value="day">день</option><option value="evening">вечер</option></select></div>
                    <div className="field"><label>День от начала</label><input className="inp num" type="number" min={0} value={s.day_offset} onChange={(e) => upd(i, { day_offset: Number(e.target.value) })} /></div>
                    <div className="field"><label>Сколько дней</label><input className="inp num" type="number" min={1} value={s.duration_days} onChange={(e) => upd(i, { duration_days: Math.max(1, Number(e.target.value)) })} /></div>
                    <div className="field" style={{ justifyContent: "flex-end" }}><button className="btn sm danger" onClick={() => { setSteps((xs) => xs.filter((_, k) => k !== i)); setOpen(null); }}>Удалить шаг</button></div>
                  </div>
                )}
              </div>
              {i < steps.length - 1 && (
                <div className="lnk"><i />
                  <button className={"chip" + (s.link_hard ? " red" : "")} onClick={() => upd(i, { link_hard: !s.link_hard })} title="Переключить жёсткую и мягкую связь">блокирует</button>
                  шаг {i + 2} — {s.link_hard ? "жёсткая связь" : "мягкая связь: можно начать раньше с предупреждением"}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 24 }}>
        <button className="btn sm ghost danger" onClick={async () => { if (await acts.remove()) nav("/templates"); }}>Удалить шаблон</button>
      </div>
    </div>
  );
}

function Run({ tpl, today }: { tpl: Template; today?: string }) {
  const { name, setName, defName, n, setN, usesN, first, setStart, pv, run } = useRun(tpl, today);
  return (
    <aside className="side">
      <h2>Запустить на дату</h2>
      <div className="field"><label htmlFor="r-name">Название цепочки</label><input id="r-name" className="inp" value={name} placeholder={defName} onChange={(e) => setName(e.target.value)} /></div>
      {usesN && <div className="field"><label htmlFor="r-n">Сколько ({"{N}"})</label><input id="r-n" className="inp num" inputMode="numeric" value={n} placeholder="20" onChange={(e) => setN(e.target.value)} /></div>}
      <div className="field"><label htmlFor="r-day">Первый день{first ? ` · ${longDay(first)}` : ""}</label><DayInput id="r-day" today={today || ""} value={first} onPick={setStart} /></div>
      <div className="pv">{pv.map((p) => <div key={p.pos}><span>{p.title}</span><span>{range(p.day, p.until_day)}{p.part ? " " + PART_RU[p.part] : ""}</span></div>)}</div>
      <button className="btn pri wide" style={{ marginTop: 14 }} disabled={!first} onClick={() => void run()}>Запустить на дату</button>
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Каждый шаг станет задачей своего типа с подсказкой и чек-листом, шаги свяжутся «блокирует». Запуск можно откатить из журнала.</p>
    </aside>
  );
}
