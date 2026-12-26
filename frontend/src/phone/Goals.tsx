// «Цели» на телефоне (макеты mockups/phone: goals, goal, milestone): список, карточка цели с вехами сверху вниз, правка
// вехи. Действия, тексты и сохранение — те же, что на компьютере (pages/Goals).
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, type Goal, type GoalSignal, type GoalSources, type Milestone, type MsLink } from "../api";
import { askHermes, ProposalCard } from "../components/Chat";
import { Icon } from "../components/Icon";
import { useData, useUi } from "../components/ui";
import { MiniBars, num, ruDate, sigChip, sigLine, useGoalActs, useGoalValue, useMilestone } from "../pages/Goals";
import { plural, shortDay } from "../util";
import { Bar, Blank, Choice, DateField, Fold, Grow, Seg, Sheet, TextSheet, Toggle, useBack, Wait } from "./ui";

const PER: Record<string, string> = { day: "в день", week: "в неделю", month: "в месяц" };
const TONE: Record<Goal["color"], string> = { red: "red", amber: "amb", teal: "", gray: "" };
const big = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const chip = (s: GoalSignal) => (s.level === "ok" ? "chip teal" : sigChip(s));

/** Столбики темпа и уровня. От 10 тысяч — в тысячах, от миллиона — в миллионах: иначе соседние числа слипаются. */
function Chart({ g }: { g: Goal }) {
  const top = Math.max(Math.abs(g.target), ...g.bars!.map((b) => Math.abs(b.value || 0)));
  const [k, word] = top >= 1e6 ? [1e6, "млн"] : top >= 1e4 ? [1e3, "тыс."] : [1, ""];
  const per = g.kind === "level" || g.period === "day" ? "По дням" : g.period === "week" ? "По неделям" : "По месяцам";
  const unit = word && [word, g.unit].filter(Boolean).join(" ");
  return (
    <section className="p-sec" aria-label={per}><MiniBars g={g} fmt={(v) => num(v / k)} />
      <p className="p-foothint">{[per + (unit && `, ${unit}`), g.kind === "rate" && `выполнено ${g.done_k} из ${g.done_m}`, g.streak ? `серия: ${g.streak} подряд` : ""].filter(Boolean).join(" · ")}</p></section>
  );
}

// ---------- список ----------

const kindLine = (g: Goal) => [g.is_main ? "главная" : "",
  g.kind === "accum" ? `до ${ruDate(g.deadline)}` : g.kind === "rate" ? `темп · ${num(g.target)} ${PER[g.period || "month"]}`
    : g.kind === "level" ? `уровень · ${g.direction === "le" ? "не больше" : "не меньше"} ${num(g.target)}` : `результат по вехам${g.deadline ? ` · до ${ruDate(g.deadline)}` : ""}`].filter(Boolean).join(" · ");

function factLine(g: Goal) {
  const n = g.next_milestone, next = n ? `«${n.name}» ${shortDay(n.day)}` : "";
  if (g.kind === "rate") return `${g.value_text} ${g.of_text} ${g.period_title || ""} · к сегодня нужно ${g.plan_text}`;
  if (g.kind === "level") return `сейчас ${g.value_text}${g.signal.level === "ok" ? "" : `, ${g.signal.text}`}`;
  if (g.kind === "result" && !g.milestones_count) return "вех пока нет";
  return `${g.value_text} ${g.of_text}${next ? ` · ${g.kind === "result" ? "следующая" : "веха"} ${next}` : ""}`;
}

export default function PhoneGoals() {
  const ui = useUi();
  const [list] = useData(api.goals);
  const [arch, setArch] = useState(false);
  const bar = <Bar back="/more" title="Цели"><Link className="btn sm" to="/goals/new"><Icon n="plus" />Цель</Link></Bar>;
  if (!list) return <>{bar}<main><Wait /></main></>;
  const tell = () => askHermes("goals", "Хочу завести цель. Спроси, что за цель, к какому сроку и как считать, и принеси её на «Подтвердить».").catch(ui.fail);
  return (
    <>
      {bar}
      <main>
        {list.goals.map((g) => (
          <Link key={g.id} className="p-gl" to={`/goals/${g.id}`} data-goal={g.id}>
            <span className="h"><b>{g.name}</b><span className={chip(g.signal)}>{g.signal.short}</span></span>
            <small>{kindLine(g)}</small>
            <span className="p-pb"><i className={TONE[g.color]} style={{ width: `${g.progress * 100}%` }} /></span>
            <small>{factLine(g)}</small>
          </Link>
        ))}
        {!list.goals.length && (
          <Blank icon="goals" title={list.archive.length ? "Действующих целей нет" : "Целей пока нет"} text="Цель — измеримый итог и срок. Гермес разложит её на вехи и поставит выше задачи, которые к ней ведут.">
            <Link className="btn pri" to="/goals/new">Новая цель</Link><button className="btn" onClick={tell}>Описать Гермесу</button>
          </Blank>
        )}
        {list.archive.length > 0 && <button className="p-more" aria-expanded={arch} onClick={() => setArch(!arch)}>{arch ? "Свернуть закрытые" : `Закрытые цели, ${list.archive.length}`}</button>}
        {arch && list.archive.map((a) => (
          <Link key={a.id} className="p-li" to={`/goals/${a.id}`}><span className="p-x"><b className="muted">{a.name}</b><small>{a.state === "reached" ? "достигнута" : "не достигнута"} · {a.target_text}</small></span><Icon n="right" /></Link>
        ))}
      </main>
    </>
  );
}

// ---------- карточка цели ----------

export function Lost({ back, title, text }: { back: string; title: string; text: string }) {
  return <><Bar back={back} /><main><Blank icon="goals" title={title} text={text}><Link className="btn" to={back}>{back === "/goals" ? "К целям" : "К цели"}</Link><Link className="btn ghost" to="/journal?actor=me">Журнал</Link></Blank></main></>;
}

export function PhoneGoal() {
  const id = Number(useParams().id);
  const [g, , err] = useData(() => api.goal(id), [id]);
  const [counts] = useData(api.counts);
  if (err instanceof ApiError && err.status === 404) return <Lost back="/goals" title="Цели нет" text="Её удалили или откатили создание. Удалённое возвращает журнал." />;
  if (!g || g.id !== id || !counts) return <><Bar back="/goals" /><main><Wait /></main></>;
  return <Card key={id} g={g} today={counts.today} />;
}

type Which = "more" | "value" | "del" | "rules" | null;

function Card({ g, today }: { g: Goal; today: string }) {
  const acts = useGoalActs();
  const back = useBack("/goals");
  const [open, setOpen] = useState<Which>(null);
  const [props] = useData(() => api.proposals({ state: "pending" }), [g.id]);
  const mine = (props || []).filter((p) => p.goal_id === g.id);
  const shut = () => setOpen(null);
  const ms = g.milestones || [], live = g.state === "active", result = g.kind === "result";
  const lines = (g.rules || "").split("\n").map((s) => s.trim()).filter(Boolean);
  const whys = ms.filter((m) => m.why);
  const level = g.signal.level;
  const tone = !live ? "" : level === "red" ? " red" : level === "behind" ? " amb" : level === "ok" || level === "done" ? " teal" : "";
  const line = sigLine(g, today);
  const next = ms.find((m) => m.id === g.next_milestone?.id);
  const li = (icon: ReactNode, label: string, f: () => void, danger = false) => <button className={"p-li ic" + (danger ? " danger" : "")} onClick={f}>{icon}<span className="p-x"><b>{label}</b></span></button>;
  const leave = (f: Promise<boolean>) => { shut(); void f.then((ok) => { if (ok) back(); }); };
  return (
    <>
      <Bar back="/goals" sub={<small>{!live ? "Закрытая цель" : g.is_main ? "Главная цель" : "Цели"}</small>}>
        <button className="p-ib" onClick={() => setOpen("more")} aria-label="Ещё действия" aria-haspopup="dialog"><Icon n="dots" /></button>
      </Bar>
      <main className="p-goal">
        <div className="p-hd">
          <h1>{g.name}</h1><p>{g.sub}</p>
          <div className="p-bigv">{g.value_text} <span>{g.of_text}{g.kind === "rate" && g.period_title ? ` ${g.period_title}` : ""}</span></div>
          <div className={"p-note" + tone} data-testid="goal-signal">{live ? <><b>{big(g.signal.text)}</b>{line && ` — ${line}`}</> : g.state === "reached" ? "Цель достигнута и лежит в архиве." : "Цель закрыта: не достигнута."}</div>
        </div>
        {g.bars?.some((b) => b.value !== null) && <Chart g={g} />}
        {mine.length > 0 && <div className="p-props p-gap2">{mine.map((p) => <ProposalCard key={p.id} p={p} />)}</div>}
        <section className="p-sec">
          <div className="p-sh"><h2>Вехи</h2>{ms.length > 0 && <span className="c">{g.milestones_done ? `${g.milestones_done} из ${ms.length}` : ms.length}</span>}{live && <Link className="btn ghost sm r" to={`/goals/${g.id}/m/new`}>Добавить</Link>}</div>
          {ms.length === 0 && <p className="p-none">{result ? "Вех пока нет, а прогресс этой цели считается по ним. Добавьте сами или попросите Гермеса разложить цель." : g.kind === "accum" ? "Вех пока нет. Гермес разложит цель от срока назад по правилам расчёта, или добавьте веху сами." : "У темпа и уровня вехи необязательны."}</p>}
          {(ms.length > 0 || g.deadline) && (
            <ol className="p-vl" data-testid="milestones">
              {ms.map((m) => <Ms key={m.id} g={g} m={m} tick={result && live ? () => void acts.tick(m) : undefined} />)}
              {g.deadline && (g.kind === "accum" || !ms.length || g.deadline > ms[ms.length - 1].day) && <li className="end"><span className="k" /><b className="t">{g.kind === "accum" ? `${num(g.target)}${g.unit ? `\u00a0${g.unit}` : ""}` : "Срок цели"}</b><small className="num">{ruDate(g.deadline)}{g.kind === "accum" ? " · срок цели" : ""}</small></li>}
            </ol>
          )}
        </section>
        <section className="p-sec full">
          {!result && <Fold title="Откуда значение"><p>{g.source_text}</p>{live && <Link className="p-go2" to={`/goals/${g.id}/edit`}>Изменить</Link>}</Fold>}
          <Fold title="Правила расчёта" sub={lines.length ? `${lines.length} ${plural(lines.length, "правило", "правила", "правил")}` : "пока нет"}>
            {lines.length ? <ol>{lines.map((l, i) => <li key={i}>{l}</li>)}</ol> : <p>По правилам Гермес раскладывает цель на вехи: «раскачка 6 месяцев», «партия 20 аккаунтов в неделю».</p>}
            {live && <button className="p-go2" onClick={() => setOpen("rules")}>{lines.length ? "Изменить" : "Добавить правило"}</button>}
          </Fold>
          {whys.length > 0 && <Fold title="Откуда даты">{whys.map((m) => <p key={m.id}><b>{m.name}</b> — {m.why} → {ruDate(m.day, false)}</p>)}</Fold>}
          {live && <Fold title="Строка в утреннем дайджесте"><p>{g.digest}</p></Fold>}
        </section>
      </main>
      <div className="p-foot">
        {!live ? <button className="btn grow" onClick={() => void acts.reopen(g)}>Вернуть в работу</button>
          : result ? (next ? <button className="btn teal grow" onClick={() => void acts.tick(next)}>Веха пройдена</button>
            : ms.length ? <button className="btn teal grow" onClick={() => leave(acts.close(g, true))}>Цель достигнута</button> : <Link className="btn pri grow" to={`/goals/${g.id}/m/new`}>Добавить веху</Link>)
          : g.source.type === "manual" ? <button className="btn pri grow" onClick={() => setOpen("value")}>Внести значение</button>
          : <Link className="btn grow" to={`/r/${g.source.registry_id}`}>Открыть реестр</Link>}
        <Link className="btn h" to={`/hermes/goal:${g.id}`} aria-label={mine.length ? `Гермес по этой цели, ждёт подтверждения: ${mine.length}` : "Гермес по этой цели"}><i className="av">Г</i>{mine.length > 0 && <span className="n">{mine.length}</span>}</Link>
      </div>

      {open === "value" && <ValueSheet g={g} onClose={shut} />}
      {open === "rules" && <TextSheet title="Правила расчёта" sub="каждое с новой строки" value={g.rules || ""} rows={4} empty placeholder={"Раскачка от первого поста до дохода: не меньше 6 месяцев\nЗапас к каждой вехе: не меньше месяца"} onClose={shut} onSave={(v) => acts.rules(g, v)} />}
      {open === "more" && (
        <Sheet title={g.name} onClose={shut}>
          {live && <Link className="p-li ic" to={`/goals/${g.id}/edit`}><Icon n="pencil" /><span className="p-x"><b>Изменить цель</b></span></Link>}
          {live && li(<i className="av">Г</i>, "Пересчитать вехи с Гермесом", () => { shut(); void acts.replan(g); })}
          {live && !g.is_main && li(<Icon n="goals" />, "Сделать главной", () => { shut(); void acts.main(g); })}
          {live && li(<Icon n="check" />, "Достигнута", () => leave(acts.close(g, true)))}
          {live && li(<Icon n="box" />, "Закрыть: не достигнута", () => leave(acts.close(g, false)))}
          {li(<Icon n="trash" />, "Удалить цель", () => setOpen("del"), true)}
        </Sheet>
      )}
      {open === "del" && (
        <Sheet title={`Удалить цель «${g.name}»?`} onClose={shut}>
          <div className="p-pad">
            <p className="p-ask">Удалятся {ms.length > 0 ? `${ms.length} ${plural(ms.length, "веха", "вехи", "вех")} и ` : ""}все записанные значения.{live ? " Если история нужна — «Закрыть: не достигнута», цель уйдёт в архив." : ""} Удалённое возвращают «Отменить» и журнал.</p>
            <div className="p-btns eq p-go"><button className="btn" onClick={shut}>Не удалять</button><button className="btn danger" onClick={() => leave(acts.remove(g))}>Удалить</button></div>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Точка на линии вех. У «результата по вехам» кружок нажимается: пройдена или нет. */
function Ms({ g, m, tick }: { g: Goal; m: Milestone; tick?: () => void }) {
  const late = !m.done && m.signal.level === "red", lag = !m.done && m.signal.level === "behind";
  const text = [m.measure?.text, m.note].filter(Boolean).join(". ");
  const state = m.done ? (g.kind === "result" ? "пройдена" : "выполнена") : m.signal.short;
  const k = <Icon n="check" />;
  return (
    <li className={m.done ? "d" : late ? "late" : lag ? "lag" : ""} data-ms={m.id}>
      {tick ? <button className="k" role="checkbox" aria-checked={m.done} disabled={m.done && !m.manual_done} aria-label={m.done ? `Снять отметку с вехи «${m.name}»` : `Отметить веху «${m.name}» пройденной`} onClick={tick}>{k}</button> : <span className="k">{k}</span>}
      <Link className="t" to={`/goals/${g.id}/m/${m.id}`}>{m.name}</Link>
      <small className="num">{ruDate(m.day)}{m.done ? "" : ` · ${m.when}`} · <em className={late ? "red" : lag ? "ambt" : ""}>{state}</em></small>
      {text && <p>{text}</p>}
      {m.links.length > 0 && (
        <div className="p-chips">{m.links.map((l) => {
          const ready = !l.planned && l.done === l.total;
          return <Link key={l.type + l.id + (l.label || "")} className={"chip" + (ready ? " teal" : "")} to={l.type === "chain" ? `/chains/${l.id}` : l.type === "task" ? `/task/${l.id}` : `/templates/${l.id}`}>{l.name}{l.planned ? " · не запущена" : l.current ? ` · ${l.current.toLowerCase()}` : l.type === "chain" && !ready ? ` · ${l.done} из ${l.total}` : ""}</Link>;
        })}</div>
      )}
    </li>
  );
}

function ValueSheet({ g, onClose }: { g: Goal; onClose: () => void }) {
  const { v, setV, busy, label, save } = useGoalValue(g, onClose);
  const add = g.kind === "accum";
  return (
    <Sheet title={add ? "Внести значение" : label} sub={`сейчас ${g.value_text}${g.kind === "rate" ? ` ${g.of_text}` : ""}`} onClose={onClose}>
      <div className="p-pad">
        <Grow className="inp num" rows={1} autoFocus inputMode="decimal" enterKeyHint="done" autoComplete="off" value={v} placeholder={add ? "80 000" : g.value !== null ? num(g.value) : "0"} aria-label="Новое значение"
          onChange={(e) => setV(e.target.value.replace(/\n/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(false); } }} />
        <p className="p-foothint">Или скажите Гермесу: «{g.say}»</p>
        <div className="p-btns eq p-go">
          <button className={"btn" + (add ? "" : " pri")} disabled={busy || !v.trim()} onClick={() => save(false)}>Записать</button>
          {add && <button className="btn pri" disabled={busy || !v.trim()} onClick={() => save(true)}>Прибавить</button>}
        </div>
      </div>
    </Sheet>
  );
}

// ---------- веха ----------

export function PhoneMilestone() {
  const { id, mid } = useParams();
  const gid = Number(id), isNew = mid === "new";
  const [g, , err] = useData(() => api.goal(gid), [gid], { fresh: true });
  const [counts] = useData(api.counts);
  if (err instanceof ApiError && err.status === 404) return <Lost back="/goals" title="Цели нет" text="Её удалили или откатили создание. Удалённое возвращает журнал." />;
  if (!g || g.id !== gid || !counts) return <><Bar back={`/goals/${gid}`} /><main><Wait /></main></>;
  if (!isNew && !g.milestones?.some((m) => m.id === Number(mid))) return <Lost back={`/goals/${gid}`} title="Вехи нет" text="Её удалили. Удалённое возвращает журнал." />;
  return <MsForm key={mid} g={g} mid={isNew ? null : Number(mid)} today={counts.today} />;
}

const LINK_RU: Record<MsLink["type"], string> = { chain: "цепочка", task: "задача", template: "шаблон" };

function MsForm({ g, mid, today }: { g: Goal; mid: number | null; today: string }) {
  const back = useBack(`/goals/${g.id}`);
  const f = useMilestone(g, mid, today, back);
  const { m, src, reg, mode } = f;
  const [link, setLink] = useState(false);
  const regs = src?.registries || [];
  const why = m?.why ? `Откуда дата: ${m.why}` : m?.origin === "hermes" ? "Предложил Гермес" : "";
  const seen = m?.measure && m.measure.source.type === (mode === "reg" ? "reg" : "manual") ? m.measure : null;
  return (
    <>
      <Bar back={`/goals/${g.id}`} title={mid ? "Веха" : "Новая веха"} sub={<small>цели «{g.name}»</small>}>
        {mid && <button className="p-ib" aria-label="Удалить веху" onClick={f.remove}><Icon n="trash" /></button>}
      </Bar>
      <main>
        <div className="p-pad">
          <label className="field">Название<Grow className="inp" rows={1} value={f.name} placeholder="Например, «Накоплено 300 тыс.»" onChange={(e) => f.setName(e.target.value.replace(/\n/g, " "))} /></label>
          <div className="field"><label htmlFor="ms-day">Дата</label><DateField id="ms-day" label="Дата вехи" value={f.day} onPick={(d) => f.setDay(d || "")} />{why && <small>{why}</small>}</div>
          <label className="field">Описание, если нужно<Grow className="inp" rows={1} value={f.note} placeholder="5 партий по 20, выживает 80%" onChange={(e) => f.setNote(e.target.value.replace(/\n/g, " "))} /></label>
          <Seg label="Чем меряем" value={mode} onPick={f.setMode} items={[["none", "Без меры"], ["reg", "По реестру", !regs.length], ["manual", "Вручную"]]} />
          {mode === "none" && <p className="p-foothint">Выполнена, когда готовы все привязанные цепочки и задачи или когда вы отметите её сами.</p>}
          {mode === "reg" && reg && (
            <div className="p-f2">
              <Choice label="Реестр" value={f.regId ?? null} items={regs.map((r) => ({ v: r.id as number | null, label: r.name }))} onPick={(v) => v && f.pickReg(v)} />
              <Choice<number | null> label="Вкладка" value={f.viewId ?? null} items={[{ v: null, label: "Все записи" }, ...reg.views.map((v) => ({ v: v.id, label: v.name }))]} onPick={f.setViewId} />
            </div>
          )}
          {mode !== "none" && <>
            <div className="p-f2">
              <label className="field">{mode === "reg" ? "Записей" : "Цель"}<input className="inp num" inputMode="decimal" autoComplete="off" value={f.target} placeholder="100" onChange={(e) => f.setTarget(e.target.value)} /></label>
              {mode === "manual" ? <label className="field">Сейчас<input className="inp num" inputMode="decimal" autoComplete="off" value={f.cur} placeholder={seen?.value != null ? num(seen.value) : "0"} onChange={(e) => f.setCur(e.target.value)} /></label>
                : seen && <div className="field"><span>Сейчас</span><p className="p-val"><b className="num">{seen.value === null ? "—" : num(seen.value)}</b> <span>по плану {num(seen.plan)}</span></p></div>}
            </div>
            <Seg label="Нужно" value={f.dir} onPick={f.setDir} items={[["ge", "Не меньше"], ["le", "Не больше"]]} />
          </>}
        </div>
        <section className="p-sec full">
          <div className="p-sh"><h2>Цепочки и задачи</h2><button className="btn ghost sm r" disabled={!src} onClick={() => setLink(true)}>Привязать</button></div>
          {f.links.length === 0 && <p className="p-lead">Ничего не привязано.</p>}
          {f.links.map((l) => (
            <div key={`${l.type}:${l.id}:${l.label || ""}`} className="p-li"><span className="p-x"><b className="w4">{l.name}</b><small>{LINK_RU[l.type]}</small></span>
              <span className="r">{l.planned ? "не запущена" : `${l.done} из ${l.total}`}</span>
              <button className="p-ib" aria-label={`Отвязать: ${l.name}`} onClick={() => f.setLinks(f.links.filter((x) => x !== l))}><Icon n="x" /></button></div>
          ))}
        </section>
        {mid && <div className="p-pad"><Toggle label="Выполнена" on={f.done} onFlip={() => f.setDone(!f.done)} note={mode === "none" ? "можно отметить и раньше срока" : "отметится сама, когда мера наберётся"} /></div>}
      </main>
      <div className="p-foot"><button className="btn" onClick={back}>Отмена</button><button className="btn pri grow" disabled={!f.ready} onClick={f.save}>{mid ? "Сохранить" : "Добавить веху"}</button></div>
      {link && src && <LinkPick src={src} has={(t, i) => f.links.some((l) => l.type === t && l.id === i)} onPick={(t, i, n) => { setLink(false); f.addLink(t, i, n); }} onClose={() => setLink(false)} />}
    </>
  );
}

function LinkPick({ src, has, onPick, onClose }: { src: GoalSources; has: (t: MsLink["type"], id: number) => boolean; onPick: (t: MsLink["type"], id: number, name: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const all = [...src.chains.map((x) => ({ t: "chain" as const, id: x.id, name: x.name })), ...src.templates.map((x) => ({ t: "template" as const, id: x.id, name: x.name })), ...src.tasks.map((x) => ({ t: "task" as const, id: x.id, name: x.title }))];
  const s = q.trim().toLowerCase();
  const found = all.filter((x) => !has(x.t, x.id) && x.name.toLowerCase().includes(s));
  return (
    <Sheet title="Привязать к вехе" sub="цепочка, задача или шаблон, который ещё не запускали" onClose={onClose}>
      <label className="p-srch"><Icon n="search" /><input type="search" placeholder="Найти…" aria-label="Найти цепочку или задачу" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {found.slice(0, 30).map((x) => <button key={x.t + x.id} className="p-li" onClick={() => onPick(x.t, x.id, x.name)}><span className="p-x"><b className="w4">{x.name}</b></span><span className="r">{LINK_RU[x.t]}</span></button>)}
      {!found.length && <p className="p-lead">{all.length ? "Ничего не найдено." : "Цепочек и задач пока нет."}</p>}
      {found.length > 30 && <p className="p-lead p-key">Показаны первые 30 из {found.length} — уточните поиск.</p>}
    </Sheet>
  );
}
