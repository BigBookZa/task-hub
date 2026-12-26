// «Шаблоны» на телефоне (макеты mockups/phone: templates, template, type): цепочки и типы задач одним экраном, шаг шаблона
// и запуск шторкой, подсказка и чек-лист типа. Действия, тексты и расчёт дней — те же, что на компьютере (pages/Templates, Types).
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type Part, type TaskType, type Template, type TplStep, type TypeChecklistItem } from "../api";
import { askHermes } from "../components/Chat";
import { Icon } from "../components/Icon";
import { useData, useUi } from "../components/ui";
import { HintView } from "../pages/Task";
import { newStep, stepDay, useNewTemplate, useRun, useTemplateActs } from "../pages/Templates";
import { typeSub, useNewType, useTypeActs } from "../pages/Types";
import { dur, localDay, PART_RU, PART_TITLE, plural, range, shortDay } from "../util";
import { readEst } from "../when";
import { ArticleSheet } from "./KbEdit";
import { Bar, Blank, Choice, DateField, Fold, Grow, Lost, Sheet, Tabs, TextSheet, Toggle, usePhoneUi, Wait } from "./ui";

type Kind = "tpl" | "type";
const ASK: Record<Kind, { hint: string; example: string; say: (t: string) => string }> = {
  tpl: { hint: "Гермес соберёт шаги и принесёт на «Подтвердить».", example: "партия: прокси, аккаунты, регистрация, прогрев 5 дней, постинг",
    say: (t) => `Собери шаблон цепочки: ${t}\nПокажи шаги и принеси на «Подтвердить».` },
  type: { hint: "Гермес напишет подсказку и чек-лист и принесёт на «Подтвердить».", example: "проверка прокси: все отвечают, город совпадает, 30 минут, утром",
    say: (t) => `Заведи тип задачи: ${t}\nПокажи подсказку, чек-лист и оценку и принеси на «Подтвердить».` },
};
const PARTS: Part[] = ["morning", "day", "evening"];
const partItems = (none: string) => [{ v: null as Part | null, label: none }, ...PARTS.map((p) => ({ v: p as Part | null, label: PART_TITLE[p] }))];
const digits = (s: string) => s.replace(/\D/g, "").slice(0, 3);
const sure = (title: string, text: string, yes: string, act: () => void, onClose: () => void) => (
  <Sheet title={title} onClose={onClose}><div className="p-pad"><p className="p-ask">{text}</p>
    <div className="p-btns eq p-go"><button className="btn" onClick={onClose}>Не удалять</button><button className="btn danger" onClick={act}>{yes}</button></div></div></Sheet>
);

// ---------- список ----------

export default function PhoneTemplates({ on }: { on: Kind }) {
  const nav = useNavigate();
  const [tpls] = useData(api.templates);
  const [types] = useData(api.types);
  const [making, setMaking] = useState<Kind | null>(null);
  const [asking, setAsking] = useState<Kind | null>(null);
  const bar = <Bar back="/more" title="Шаблоны"><button className="btn sm" aria-haspopup="dialog" onClick={() => setMaking(on)}><Icon n="plus" />Шаблон</button></Bar>;
  const sheets = (
    <>
      {making && <NewSheet kind={making} onKind={setMaking} onAsk={() => { setAsking(making); setMaking(null); }} onClose={() => setMaking(null)} />}
      {asking && <AskSheet kind={asking} onClose={() => setAsking(null)} />}
    </>
  );
  if (!tpls || !types) return <>{bar}<main><Wait /></main>{sheets}</>;
  const row = (to: string, name: string, sub: string) => <Link key={to} className="p-li" to={to}><span className="p-x"><b>{name}</b><small>{sub}</small></span><Icon n="right" /></Link>;
  const ask = <button className="btn" aria-haspopup="dialog" onClick={() => setAsking(on)}>Описать Гермесу</button>;
  return (
    <>
      {bar}
      <main className="p-tabbed">
        <Tabs<Kind> label="Что повторяется" value={on} onPick={(v) => nav(v === "tpl" ? "/templates" : "/types", { replace: true })}
          items={[{ v: "tpl", label: "Цепочки", n: tpls.length }, { v: "type", label: "Типы задач", n: types.length }]} />
        {on === "tpl" ? (tpls.length ? (
          <>
            {tpls.map((t) => row(`/templates/${t.id}`, t.name, `${t.steps.length} ${plural(t.steps.length, "шаг", "шага", "шагов")} · ${t.runs ? `запускался ${t.runs} ${plural(t.runs, "раз", "раза", "раз")}` : "ещё не запускался"}`))}
            <div className="p-pad p-gap2"><div className="p-note acc">Новый шаблон проще описать словами: «{ASK.tpl.example}».<div className="p-btns">{ask}</div></div></div>
          </>
        ) : (
          <Blank icon="templates" title="Шаблонов цепочек нет" text="Шаблон — повторяющийся набор шагов. Запуск на дату создаёт цепочку с готовыми задачами.">
            <button className="btn pri" aria-haspopup="dialog" onClick={() => setMaking("tpl")}>Новый шаблон</button>{ask}
          </Blank>
        )) : types.length ? types.map((t) => row(`/types/${t.id}`, t.name, typeSub(t))) : (
          <Blank icon="types" title="Типов задач нет" text="Тип — подсказка, чек-лист и оценка для задачи, которая повторяется. Пишете один раз, подставляется в каждую.">
            <button className="btn pri" aria-haspopup="dialog" onClick={() => setMaking("type")}>Новый тип</button>{ask}
          </Blank>
        )}
      </main>
      {sheets}
    </>
  );
}

function NewSheet({ kind, onKind, onAsk, onClose }: { kind: Kind; onKind: (k: Kind) => void; onAsk: () => void; onClose: () => void }) {
  const make = { tpl: useNewTemplate(), type: useNewType() };
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); if (!(await make[kind](name.trim()))) setBusy(false); };
  const seg = (k: Kind, label: string) => <button type="button" className={k === kind ? "on" : ""} aria-pressed={k === kind} onClick={() => onKind(k)}>{label}</button>;
  return (
    <Sheet title={kind === "tpl" ? "Новый шаблон" : "Новый тип задачи"} onClose={onClose}>
      <div className="p-pad">
        <div className="seg" role="group" aria-label="Что создать">{seg("tpl", "Цепочка")}{seg("type", "Тип задачи")}</div>
        <label className="field">Название<input className="inp" value={name} placeholder={kind === "tpl" ? "Например: Партия" : "Например: Регистрация аккаунтов"} autoComplete="off" enterKeyHint="done"
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
        <button className="btn pri wide p-go" disabled={busy || !name.trim()} onClick={() => void save()}>{kind === "tpl" ? "Создать и добавить шаги" : "Создать"}</button>
        <button className="btn ghost wide" onClick={onAsk}>Описать Гермесу</button>
      </div>
    </Sheet>
  );
}

function AskSheet({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const ui = useUi(), a = ASK[kind];
  const send = async (t: string) => { try { await askHermes("pipeline", a.say(t)); return true; } catch (e) { ui.fail(e); return false; } };
  return <TextSheet title="Описать Гермесу" sub={a.hint} value="" rows={3} placeholder={`Например: ${a.example}`} button="Отправить" onSave={send} onClose={onClose} />;
}

// ---------- шаблон цепочки ----------

// Жёсткая ли связь, в шаблоне записано у предыдущего шага, а на экране — у того, который ждёт: с ним она и переезжает.
interface Row { s: TplStep; waits: boolean }
const rowsOf = (xs: TplStep[]): Row[] => xs.map((s, i) => ({ s, waits: i === 0 || xs[i - 1].link_hard }));
const stepsOf = (rs: Row[]): TplStep[] => rs.map(({ s }, i) => ({ ...s, link_hard: rs[i + 1]?.waits ?? true }));

export function PhoneTemplate() {
  const id = Number(useParams().id);
  const [t, , err] = useData(() => api.template(id), [id]);
  if (err instanceof ApiError && err.status === 404) return <Lost icon="templates" back="/templates" up="К шаблонам" title="Шаблона нет" text="Его удалили. Вернуть можно из журнала." />;
  if (!t || t.id !== id) return <><Bar back="/templates" /><main><Wait /></main></>;
  return <Tpl key={id} tpl={t} />;
}

function Tpl({ tpl }: { tpl: Template }) {
  const nav = useNavigate();
  const acts = useTemplateActs(tpl);
  const [open, setOpen] = useState<"more" | "name" | "del" | "run" | { step: number } | null>(null);
  const rows = rowsOf(tpl.steps), shut = () => setOpen(null);
  const put = async (rs: Row[], said: string) => { if (await acts.put({ steps: stepsOf(rs) }, said)) shut(); };
  const at = open && typeof open === "object" ? open.step : -1;
  const li = (icon: string, label: string, f: () => void, danger = false) => <button className={"p-li ic" + (danger ? " danger" : "")} onClick={f}><Icon n={icon} /><span className="p-x"><b>{label}</b></span></button>;
  return (
    <>
      <Bar back="/templates" sub={<small>Шаблон цепочки</small>}>
        <button className="p-ib" onClick={() => setOpen("more")} aria-label="Ещё действия" aria-haspopup="dialog"><Icon n="dots" /></button>
      </Bar>
      <main>
        <div className="p-hd p-say"><h1>{tpl.name}</h1>{tpl.description && <p>{tpl.description}</p>}</div>
        <section className="p-sec"><div className="p-sh"><h2>Шаги</h2><span className="c">{rows.length}</span><button className="btn ghost sm r" aria-haspopup="dialog" onClick={() => setOpen({ step: rows.length })}>Добавить</button></div>
          <ol className="p-vl p-steps">{rows.map(({ s, waits }, i) => (
            <li key={s.id ?? i} className="nm"><span className="k">{i + 1}</span>
              <button className="t" aria-haspopup="dialog" onClick={() => setOpen({ step: i })}>{s.title || "Без названия"}</button>
              <small className="num">{[stepDay(s) + (s.part ? `, ${PART_RU[s.part]}` : ""), s.estimate_min ? dur(s.estimate_min) + (s.duration_days > 1 ? " в день" : "") : "", s.checklist_len ? `чек-лист ${s.checklist_len}` : "", waits ? "" : "можно начать раньше"].filter(Boolean).join(" · ")}</small></li>
          ))}</ol></section>
      </main>
      <div className="p-foot">
        <button className="btn pri grow" aria-haspopup="dialog" onClick={() => setOpen("run")}>Запустить на дату</button>
        <Link className="btn h" to="/hermes/pipeline" aria-label="Гермес: чат про цепочки и шаблоны"><i className="av">Г</i></Link>
      </div>
      {open === "more" && <Sheet title={tpl.name} onClose={shut}>{li("pencil", "Название и описание", () => setOpen("name"))}{li("trash", "Удалить шаблон", () => setOpen("del"), true)}</Sheet>}
      {open === "name" && <NameSheet tpl={tpl} onSave={async (b) => { if (await acts.put(b, "Сохранено")) shut(); }} onClose={shut} />}
      {open === "del" && sure("Удалить шаблон?", `«${tpl.name}» и ${rows.length} ${plural(rows.length, "шаг", "шага", "шагов")}. Запущенные по нему цепочки останутся.`, "Удалить", () => void acts.remove().then((ok) => { if (ok) nav("/templates", { replace: true }); }), shut)}
      {open === "run" && <RunSheet tpl={tpl} onClose={shut} />}
      {at >= 0 && (
        <StepSheet key={at} tpl={tpl} n={at + 1} row={rows[at]} onClose={shut}
          onSave={(r) => void put(rows[at] ? rows.map((x, i) => (i === at ? r : x)) : [...rows, r], rows[at] ? `Сохранил шаг ${at + 1}` : `Добавил шаг ${at + 1}`)}
          onMove={rows[at] && ((r, d) => { const xs = rows.map((x, i) => (i === at ? r : x)); [xs[at], xs[at + d]] = [xs[at + d], xs[at]]; void put(xs, d < 0 ? "Шаг поднялся" : "Шаг опустился"); })}
          onDrop={() => void put(rows.filter((_, i) => i !== at), "Шаг удалён")} />
      )}
    </>
  );
}

function NameSheet({ tpl, onSave, onClose }: { tpl: Template; onSave: (b: { name: string; description: string }) => void; onClose: () => void }) {
  const [name, setName] = useState(tpl.name);
  const [text, setText] = useState(tpl.description);
  return (
    <Sheet title="Название и описание" onClose={onClose}>
      <div className="p-pad">
        <label className="field">Название<input className="inp" value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Описание<Grow className="inp" rows={3} value={text} placeholder="Что это за цепочка, когда её запускать" onChange={(e) => setText(e.target.value)} /></label>
        <button className="btn pri wide p-go" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), description: text.trim() })}>Сохранить</button>
      </div>
    </Sheet>
  );
}

/** Шаг шаблона. Набранное не пропадает: «Выше» и «Ниже» сохраняют его вместе с перестановкой. */
function StepSheet({ tpl, n, row, onSave, onMove, onDrop, onClose }: {
  tpl: Template; n: number; row?: Row; onSave: (r: Row) => void; onMove?: (r: Row, d: -1 | 1) => void; onDrop: () => void; onClose: () => void;
}) {
  const [types] = useData(api.types);
  const [kb] = useData(api.kb);
  const [s, setS] = useState<TplStep>(row?.s || newStep(tpl.steps));
  const [waits, setWaits] = useState(row?.waits ?? true);
  const [day, setDay] = useState(String(s.day_offset));
  const [len, setLen] = useState(String(s.duration_days));
  const [art, setArt] = useState(false);
  const upd = (p: Partial<TplStep>) => setS((x) => ({ ...x, ...p }));
  const byDefault = (id: number | null) => { const t = types?.find((x) => x.id === id); return t ? t.default_title || t.name : ""; };
  const type = types?.find((x) => x.id === s.type_id);
  // название, взятое из прежнего типа, меняется вместе с типом; своё — остаётся
  const pickType = (id: number | null) => upd({ type_id: id, title: s.type_id && s.title === byDefault(s.type_id) ? "" : s.title });
  const days = Math.max(1, Number(len) || 1);
  const out = (): Row => ({ s: { ...s, title: s.title.trim(), short: s.short.trim(), day_offset: Number(day) || 0, duration_days: days }, waits });
  const num = (label: string, v: string, set: (v: string) => void) => <label className="field">{label}<input className="inp num" inputMode="numeric" autoComplete="off" value={v} onChange={(e) => set(digits(e.target.value))} /></label>;
  return (
    <Sheet title={`Шаг ${n}`} sub={`шаблон «${tpl.name}»`} onClose={onClose}>
      <div className="p-pad">
        <label className="field">Название<Grow className="inp" rows={1} value={s.title} placeholder={byDefault(s.type_id) || "{N} — число при запуске"} autoComplete="off" onChange={(e) => upd({ title: e.target.value.replace(/\s*\n\s*/g, " ") })} /></label>
        <Choice<number | null> label="Тип задачи: подсказка и чек-лист" value={s.type_id} onPick={pickType} items={[{ v: null, label: "Без типа" }, ...(types || []).map((t) => ({ v: t.id as number | null, label: t.name, note: typeSub(t) }))]} />
        <div className="p-f2">{num("День от запуска", day, setDay)}
          <Choice<Part | null> label="Часть дня" value={s.part} onPick={(part) => upd({ part })} items={partItems(type?.part ? `Из типа: ${PART_RU[type.part]}` : "Любая")} /></div>
        <Fold title="Сколько дней, подпись, статья" sub={[`${days} ${plural(days, "день", "дня", "дней")}`, s.short.trim() && `«${s.short.trim()}»`, s.article?.title].filter(Boolean).join(" · ")}>
          {num("Сколько дней", len, setLen)}
          <label className="field">Подпись в полосе цепочки<input className="inp" value={s.short} maxLength={40} placeholder="Аккаунты" autoComplete="off" onChange={(e) => upd({ short: e.target.value })} /></label>
          <div className="field"><span aria-hidden="true">Статья справочника</span><button type="button" className="inp p-slc" aria-haspopup="dialog" aria-label={`Статья справочника: ${s.article?.title || "без статьи"}`} onClick={() => setArt(true)}><span className={s.article ? "" : "muted"}>{s.article?.title || "без статьи"}</span><Icon n="chev" /></button></div>
        </Fold>
        {n > 1 && <Toggle label="Ждёт предыдущий шаг" note="выключите, если можно начать раньше" on={waits} onFlip={() => setWaits(!waits)} />}
        <button className="btn pri wide p-go" disabled={!s.title.trim() && !s.type_id} onClick={() => onSave(out())}>{row ? "Сохранить" : "Добавить"}</button>
        {onMove && <div className="p-btns eq p-gap2">
          <button className="btn" disabled={n === 1} onClick={() => onMove(out(), -1)}>Выше</button>
          <button className="btn" disabled={n === tpl.steps.length} onClick={() => onMove(out(), 1)}>Ниже</button>
          <button className="btn danger" disabled={tpl.steps.length === 1} onClick={onDrop}>Удалить</button></div>}
      </div>
      {art && <ArticleSheet title="Статья справочника" none list={kb} onClose={() => setArt(false)} onPick={(a) => upd({ article_id: a?.id ?? null, article: a })} />}
    </Sheet>
  );
}

/** «Прокси, Аккаунты — 24.12; Прогрев — 25–29.12; Постинг — 30.12, вечер» */
function plan(pv: { title: string; short: string; day: string; until_day: string | null; part: Part | null }[]) {
  const out: { at: string; names: string[]; part: Part | null }[] = [];
  for (const p of pv) {
    const at = range(p.day, p.until_day), last = out[out.length - 1];
    if (last?.at === at) { last.names.push(p.short || p.title); last.part = null; } else out.push({ at, names: [p.short || p.title], part: p.part });
  }
  return out.map((g) => `${g.names.join(", ")} — ${g.at}${g.part ? `, ${PART_RU[g.part]}` : ""}`).join("; ");
}

function RunSheet({ tpl, onClose }: { tpl: Template; onClose: () => void }) {
  const [counts] = useData(api.counts);
  const [ms] = useData(api.openMilestones);
  const r = useRun(tpl, counts?.today);
  const [chosen, setChosen] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const mine = chosen === undefined ? ms?.find((m) => m.templates.includes(tpl.id))?.id ?? null : chosen; // веха уже ждёт этот шаблон
  const k = tpl.steps.length, rich = [tpl.steps.some((s) => s.has_hint) && "подсказками", tpl.steps.some((s) => s.checklist_len) && "чек-листами"].filter(Boolean).join(" и ");
  const name = <label className="field">Название<input className="inp" value={r.name} placeholder={r.defName} autoComplete="off" onChange={(e) => r.setName(e.target.value)} /></label>;
  const go = async () => { setBusy(true); if (!(await r.run(mine))) setBusy(false); };
  return (
    <Sheet title={`Запустить «${tpl.name}»`} sub={`создаст ${k} ${plural(k, "задачу", "задачи", "задач")}${rich ? ` с ${rich}` : ""}`} onClose={onClose}>
      <div className="p-pad">
        {r.usesN ? <div className="p-f2">{name}<label className="field">{"Сколько, {N}"}<input className="inp num" inputMode="numeric" autoComplete="off" placeholder="20" value={r.n} onChange={(e) => r.setN(digits(e.target.value))} /></label></div> : name}
        <div className="field"><label htmlFor="run-day">Первый день</label><DateField id="run-day" label="Первый день" value={r.first || null} onPick={(d) => r.setStart(d || "")} /></div>
        {ms && ms.length > 0 && <Choice<number | null> label="Веха цели" value={mine} onPick={setChosen} items={[{ v: null, label: "Без вехи" }, ...ms.map((m) => ({ v: m.id as number | null, label: `${m.name} · ${m.goal}`, note: `до ${shortDay(m.day)}` }))]} />}
        {r.pv.length > 0 && <div className="p-note p-gap2 num">{plan(r.pv)}.</div>}
        <button className="btn pri wide p-go" disabled={busy || !r.first} onClick={() => void go()}>Запустить</button>
      </div>
    </Sheet>
  );
}

// ---------- тип задачи ----------

export function PhoneType() {
  const id = Number(useParams().id);
  const [t, , err] = useData(() => api.type(id), [id]);
  if (err instanceof ApiError && err.status === 404) return <Lost icon="types" back="/types" up="К типам" title="Типа нет" text="Его удалили. Вернуть можно из журнала." />;
  if (!t || t.id !== id) return <><Bar back="/types" /><main><Wait /></main></>;
  return <Type key={id} t={t} />;
}

const itemNote = (x: TypeChecklistItem) => [x.estimate_min ? dur(x.estimate_min) : "", x.hermes_can ? "может Гермес" : ""].filter(Boolean).join(" · ");

function Type({ t }: { t: TaskType }) {
  const nav = useNavigate();
  const { add } = usePhoneUi();
  const acts = useTypeActs(t);
  const [tpls] = useData(api.templates);
  const [open, setOpen] = useState<"prop" | "hint" | "vers" | "del" | { item: number } | null>(null);
  const shut = () => setOpen(null);
  const row = (label: string, v: ReactNode) => <div><dt>{label}</dt><dd>{v}</dd></div>;
  const at = open && typeof open === "object" ? open.item : -1;
  const list = async (xs: TypeChecklistItem[], said: string) => { if (await acts.checklist(xs, said)) shut(); };
  const none = <span className="muted">—</span>;
  return (
    <>
      <Bar back="/types" sub={<small>Тип задачи</small>}>
        <button className="p-ib" onClick={() => setOpen("prop")} aria-label="Изменить название, оценку и часть дня" aria-haspopup="dialog"><Icon n="pencil" /></button>
      </Bar>
      <main>
        <div className="p-hd p-say"><h1>{t.name}</h1><p>Подсказка и чек-лист появляются в каждой задаче этого типа.</p></div>
        <section className="p-sec p-vs" aria-label="Что подставится">
          <dl className="p-dl">{row("Название", t.default_title || none)}{row("Оценка", t.estimate_min ? dur(t.estimate_min) : none)}{row("Часть дня", t.part ? PART_RU[t.part] : "любая")}
            {t.article && row("Статья", <Link to={`/kb/${t.article.id}`}>{t.article.title}</Link>)}</dl></section>
        <section className="p-sec"><div className="p-sh"><h2>Подсказка</h2>{t.hint && <span className="c">версия {t.hint_version}</span>}<button className="btn ghost sm r" aria-haspopup="dialog" onClick={() => setOpen("hint")}>{t.hint ? "Изменить" : "Написать"}</button></div>
          {t.hint ? <div className="p-note acc p-hint"><HintView text={t.hint} /></div> : <p className="p-none">Подсказки нет.</p>}</section>
        <section className="p-sec full"><div className="p-sh"><h2>Чек-лист по умолчанию</h2>{t.checklist.length > 0 && <span className="c">{t.checklist.length}</span>}<button className="btn ghost sm r" aria-haspopup="dialog" onClick={() => setOpen({ item: t.checklist.length })}>Добавить</button></div>
          {t.checklist.map((x, i) => <button key={i} className="p-li" aria-haspopup="dialog" onClick={() => setOpen({ item: i })}><span className="p-x"><b className="w4">{x.text}</b>{itemNote(x) && <small>{itemNote(x)}</small>}</span></button>)}
          {!t.checklist.length && <p className="p-none">Пунктов нет.</p>}</section>
        {(t.used_in.length > 0 || t.single_tasks > 0) && (
          <section className="p-sec full"><div className="p-sh"><h2>Где используется</h2></div>
            {t.used_in.map((u) => { const k = tpls?.find((x) => x.id === u.template_id)?.runs || 0; return <Link key={`${u.template_id}-${u.step}`} className="p-li" to={`/templates/${u.template_id}`}><span className="p-x"><b>Шаблон «{u.template}», шаг {u.step}</b></span>{k > 0 && <span className="r">{k} {plural(k, "запуск", "запуска", "запусков")}</span>}</Link>; })}
            {t.single_tasks > 0 && <div className="p-li"><span className="p-x"><b>Разовые задачи</b></span><span className="r">{t.single_tasks}</span></div>}</section>
        )}
      </main>
      <div className="p-foot"><button className="btn pri grow" aria-haspopup="dialog" onClick={() => add(undefined, t.id)}>Новая задача этого типа</button></div>
      {open === "prop" && <PropSheet t={t} onSave={async (b) => { if (await acts.save(b, "Сохранено")) shut(); }} onDrop={() => setOpen("del")} onClose={shut} />}
      {open === "del" && sure("Удалить тип?", `«${t.name}» с подсказкой и чек-листом. Задачи этого типа останутся, шаги шаблонов — тоже, но без типа.`, "Удалить", () => void acts.remove().then((ok) => { if (ok) nav("/types", { replace: true }); }), shut)}
      {open === "hint" && <TextSheet title="Подсказка" sub={t.hint ? `сейчас версия ${t.hint_version}` : "видна во всех задачах этого типа"} value={t.hint} rows={8} placeholder={"Каждый шаг с новой строки.\nСтоп: … — отдельной строкой, будет красным"}
        button={t.hint ? `Сохранить версию ${t.hint_version + 1}` : "Сохранить"} onSave={async (v) => v === t.hint.trim() || acts.hint(v)} onClose={shut} extra={t.hint_version > 1 && <button className="btn ghost wide" onClick={() => setOpen("vers")}>История версий</button>} />}
      {open === "vers" && <Versions id={t.id} onClose={shut} />}
      {at >= 0 && <ItemSheet key={at} it={t.checklist[at]} onClose={shut}
        onSave={(x) => void list(t.checklist[at] ? t.checklist.map((y, i) => (i === at ? x : y)) : [...t.checklist, x], t.checklist[at] ? "Сохранено" : "Добавил пункт")}
        onDrop={() => void list(t.checklist.filter((_, i) => i !== at), "Пункт удалён")} />}
    </>
  );
}

/** Оценка словами: «20 мин», «1,5 ч». ok — понятно, что написано. */
function Est({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const bad = readEst(value) === undefined;
  return <label className="field">Оценка<input className="inp" value={value} placeholder={placeholder} autoComplete="off" aria-invalid={bad} onChange={(e) => onChange(e.target.value)} />{bad && <small className="red">В виде «20 мин» или «1,5 ч»</small>}</label>;
}

function PropSheet({ t, onSave, onDrop, onClose }: { t: TaskType; onSave: (b: Partial<TaskType>) => void; onDrop: () => void; onClose: () => void }) {
  const [kb] = useData(api.kb);
  const [f, setF] = useState({ name: t.name, default_title: t.default_title, part: t.part, article: t.article || null });
  const [est, setEst] = useState(dur(t.estimate_min));
  const [art, setArt] = useState(false);
  const min = readEst(est);
  const text = (k: "name" | "default_title", label: string, ph?: string) => <label className="field">{label}<Grow className="inp" rows={1} value={f[k]} placeholder={ph} autoComplete="off" onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/\s*\n\s*/g, " ") })} /></label>;
  return (
    <Sheet title="Тип задачи" sub="изменения увидят все задачи этого типа" onClose={onClose}>
      <div className="p-pad">
        {text("name", "Название типа")}
        {text("default_title", "Название задачи по умолчанию", "Зарегистрировать {N} аккаунтов")}
        <div className="p-f2"><Est value={est} onChange={setEst} placeholder="2 ч" />
          <Choice<Part | null> label="Часть дня" value={f.part} onPick={(part) => setF({ ...f, part })} items={partItems("Любая")} /></div>
        <div className="field"><span aria-hidden="true">Подробнее в Справочнике</span><button type="button" className="inp p-slc" aria-haspopup="dialog" aria-label={`Статья: ${f.article?.title || "без статьи"}`} onClick={() => setArt(true)}><span className={f.article ? "" : "muted"}>{f.article?.title || "без статьи"}</span><Icon n="chev" /></button></div>
        <button className="btn pri wide p-go" disabled={!f.name.trim() || min === undefined} onClick={() => onSave({ name: f.name.trim(), default_title: f.default_title.trim(), part: f.part, estimate_min: min ?? null, article_id: f.article?.id ?? null })}>Сохранить</button>
        <button className="btn ghost danger wide" onClick={onDrop}>Удалить тип</button>
      </div>
      {art && <ArticleSheet title="Статья для типа" none list={kb} onClose={() => setArt(false)} onPick={(article) => setF({ ...f, article })} />}
    </Sheet>
  );
}

function ItemSheet({ it, onSave, onDrop, onClose }: { it?: TypeChecklistItem; onSave: (x: TypeChecklistItem) => void; onDrop: () => void; onClose: () => void }) {
  const [text, setText] = useState(it?.text || "");
  const [est, setEst] = useState(dur(it?.estimate_min));
  const [can, setCan] = useState(!!it?.hermes_can);
  const min = readEst(est);
  return (
    <Sheet title={it ? "Пункт чек-листа" : "Новый пункт"} sub="появится в новых задачах этого типа" onClose={onClose}>
      <div className="p-pad">
        <label className="field">Текст<Grow className="inp" rows={1} value={text} placeholder="Например: сверить почты" autoComplete="off" onChange={(e) => setText(e.target.value.replace(/\s*\n\s*/g, " "))} /></label>
        <Est value={est} onChange={setEst} placeholder="10 мин" />
        <Toggle label="Может Гермес" note="пункт можно отдать ему кнопкой в задаче" on={can} onFlip={() => setCan(!can)} />
        <button className="btn pri wide p-go" disabled={!text.trim() || min === undefined} onClick={() => onSave({ text: text.trim(), estimate_min: min ?? null, hermes_can: can })}>{it ? "Сохранить" : "Добавить"}</button>
        {it && <button className="btn ghost danger wide" onClick={onDrop}>Удалить пункт</button>}
      </div>
    </Sheet>
  );
}

function Versions({ id, onClose }: { id: number; onClose: () => void }) {
  const [v] = useData(() => api.hintVersions(id), [id]);
  return (
    <Sheet title="История версий подсказки" onClose={onClose}>
      <div className="p-pad p-vers">{(v || []).map((x) => <section key={x.version}><small>версия {x.version}{x.current ? ", сейчас" : ""} · {shortDay(localDay(x.at))}</small><p>{x.text || "пусто"}</p></section>)}</div>
    </Sheet>
  );
}
