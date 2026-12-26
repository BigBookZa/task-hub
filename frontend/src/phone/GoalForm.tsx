// Новая цель и правка цели на телефоне (макет mockups/phone/goal-new). Поля, предпросмотр и сохранение — те же, что на
// компьютере (pages/GoalForm); реже нужное (направление, с чего начинаем) свёрнуто.
import { useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type Goal, type GoalKind } from "../api";
import { Icon } from "../components/Icon";
import { useData } from "../components/ui";
import { useGoalForm } from "../pages/GoalForm";
import { num, sigChip } from "../pages/Goals";
import { Lost } from "./Goals";
import { Bar, Choice, DateField, Fold, Grow, Seg, Toggle, useBack, Wait } from "./ui";

const KINDS: [GoalKind, string, string][] = [
  ["accum", "Накопить к сроку", "5 млн ₽ к 12.12.2027 или долг 300 тыс. → 0"],
  ["rate", "Держать темп", "каждый период с нуля: 30 постов в месяц"],
  ["level", "Держать уровень", "всегда не ниже порога: 80 живых аккаунтов"],
  ["result", "Результат по вехам", "не число, а итог: английский до B1"],
];
const DIRS: ["ge" | "le", string][] = [["ge", "Не меньше"], ["le", "Не больше"]];
const HOLDER: Partial<Record<GoalKind, [string, string]>> = { accum: ["5 000 000", "₽"], rate: ["30", "постов"], level: ["200 000", "₽"] };

export default function PhoneGoalForm() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const [g, , err] = useData(() => (editId ? api.goal(editId) : Promise.resolve(undefined)), [editId]);
  if (err instanceof ApiError && err.status === 404) return <Lost back="/goals" title="Цели нет" text="Её удалили или откатили создание. Удалённое возвращает журнал." />;
  if (editId && g?.id !== editId) return <><Bar back={`/goals/${editId}`} title="Правка цели" /><main><Wait /></main></>;
  return <Form key={editId || "new"} editId={editId} />;
}

function Form({ editId }: { editId: number | null }) {
  const nav = useNavigate();
  const up = editId ? `/goals/${editId}` : "/goals";
  const back = useBack(up);
  const f = useGoalForm(editId, (id) => (editId ? back() : nav(`/goals/${id}`, { replace: true })), num);
  const { kind, goal, list, reg, views } = f;
  const result = kind === "result", big = HOLDER[kind];
  const lead = list?.goals.find((x) => x.id === list.main_id && x.id !== editId);
  const mainOn = f.main || f.first;
  const dir = <Seg label="Направление" value={f.dir} onPick={f.setDir} items={DIRS} />;
  const all = views.map((v) => ({ v: String(v.id), label: v.name }));
  return (
    <>
      <Bar back={up} title={editId ? "Правка цели" : "Новая цель"} sub={editId && goal ? <small>{goal.name}</small> : undefined} />
      <main className="p-form">
        <div className="p-pad">
          <label className="field">Название<Grow className="inp" rows={1} value={f.name} placeholder="Например, «Подушка 600 тыс.»" onChange={(e) => f.setName(e.target.value.replace(/\n/g, " "))} /></label>
          <div className="field"><span id="gk">Вид цели</span>
            <div role="radiogroup" aria-labelledby="gk">
              {KINDS.map(([k, t, d]) => <button key={k} type="button" className={"p-opt" + (kind === k ? " on" : "")} role="radio" aria-checked={kind === k} onClick={() => f.setKind(k)}><i /><span><b>{t}</b><small>{d}</small></span></button>)}
            </div></div>
          {big && (
            <div className="p-f2">
              <label className="field">{kind === "level" ? "Порог" : "Сколько"}<input className="inp num" inputMode="decimal" autoComplete="off" value={f.target} placeholder={big[0]} onChange={(e) => f.setTarget(e.target.value)} /></label>
              <label className="field">Единица<input className="inp" autoComplete="off" value={f.unit} placeholder={big[1]} onChange={(e) => f.setUnit(e.target.value)} /></label>
            </div>
          )}
          {(kind === "accum" || result) && <div className="field"><label htmlFor="g-day">Срок{result ? ", если есть" : ""}</label><DateField id="g-day" label="Срок цели" empty="не задан" value={f.deadline || null} onPick={(d) => f.setDeadline(d || "")} /></div>}
          {kind === "rate" && <Seg label="За" value={f.period} onPick={f.setPeriod} items={[["day", "День"], ["week", "Неделю"], ["month", "Месяц"]]} />}
          {kind === "level" && dir}
        </div>

        {!result && (
          <section className="p-sec full">
            {kind !== "level" && (
              <Fold title={kind === "accum" ? "Направление и начало" : "Направление и дата начала"} sub={`${f.dir === "ge" ? "не меньше" : "не больше"}${kind === "accum" ? ` · с ${f.startValue.trim() || "нуля"}` : f.since ? ` · с ${f.since.slice(8, 10)}.${f.since.slice(5, 7)}.${f.since.slice(0, 4)}` : ""}`}>
                {dir}
                {kind === "accum" ? <>
                  <label className="field">С чего начинаем<input className="inp num" inputMode="decimal" autoComplete="off" value={f.startValue} placeholder="0" onChange={(e) => f.setStartValue(e.target.value)} /></label>
                  <p className="p-foothint">Отсюда до цели Task Hub ведёт прямую к сроку. Для долга: 300 000 и «Не больше».</p>
                </> : <>
                  <div className="field"><label htmlFor="g-since">С даты, если нужно</label><DateField id="g-since" label="С даты" value={f.since || null} empty="с сегодняшнего дня" onPick={(d) => f.setSince(d || "")} /></div>
                  <p className="p-foothint">До этой даты темп не считается и в дайджест не попадает.</p>
                </>}
              </Fold>
            )}
            <Fold title="Откуда значение" sub={f.srcType === "manual" ? "вносите вы или Гермес" : f.srcType === "reg" ? `по реестру${reg ? ` «${reg.name}»` : ""}` : `доля в реестре${reg ? ` «${reg.name}»` : ""}`}>
              <Choice label="Как считать" value={f.srcType} onPick={f.setSrcType} items={[
                { v: "manual", label: "Вношу я или Гермес", note: "«за декабрь 28 постов» — здесь или в чате" },
                ...(f.noRegs ? [] : [{ v: "reg" as const, label: "По реестру", note: "число записей или сумма поля, само" }, { v: "ratio" as const, label: "Доля двух счётчиков", note: "выживаемость, конверсия: часть от всех" }])]} />
              {f.srcType === "manual" && !editId && <label className="field">{kind === "rate" ? "За этот период уже" : "Сейчас"}<input className="inp num" inputMode="decimal" autoComplete="off" value={f.value} placeholder="0" onChange={(e) => f.setValue(e.target.value)} /></label>}
              {f.noRegs && <p className="p-foothint">Реестров пока нет. Заведёте, например, «Посты» — цель сможет считаться сама.</p>}
              {f.srcType !== "manual" && reg && <>
                <Choice<number> label="Реестр" value={reg.id} items={f.regs.map((r) => ({ v: r.id, label: r.name }))} onPick={f.pickReg} />
                {f.srcType === "reg" ? <>
                  <Choice label="Что считать" value={f.measure} onPick={f.setMeasure} items={[{ v: "count", label: "Число записей" }, ...reg.numbers.map((x) => ({ v: `sum:${x.id}`, label: `Сумма поля «${x.name}»` }))]} />
                  <Choice label="Только вкладка" value={f.viewId} onPick={f.setViewId} items={[{ v: "", label: "Все записи" }, ...all]} />
                  {kind === "rate" && <Choice label="Делить на периоды по дате" value={f.dateField} onPick={f.setDateField} items={[{ v: "", label: "Дата создания записи" }, ...reg.dates.map((x) => ({ v: String(x.id), label: x.name }))]} />}
                </> : <>
                  <div className="p-f2">
                    <Choice label="Часть" value={f.numView} onPick={f.setNumView} empty="Вкладка" items={all} off={!all.length} />
                    <Choice label="Из всех" value={f.denView} onPick={f.setDenView} items={[{ v: "", label: "Все записи" }, ...all]} />
                  </div>
                  <label className="field">Считать, когда «из всех» не меньше<input className="inp num" inputMode="numeric" autoComplete="off" value={f.minDen} onChange={(e) => f.setMinDen(e.target.value)} /></label>
                  <p className="p-foothint">{all.length ? "Пока записей меньше, статус «мало данных», а не «отстаём»." : `У реестра «${reg.name}» нет вкладок. Сохраните в нём фильтр — он станет вкладкой.`}</p>
                </>}
              </>}
            </Fold>
          </section>
        )}

        <div className="p-pad">
          {result && !editId && (
            <div className="field"><span>Вехи</span>
              <div className="p-msrs" data-testid="ms-rows">
                {f.rows.map((r, i) => (
                  <div key={i} className="p-msr">
                    <input className="inp" autoComplete="off" value={r.name} aria-label={`Веха ${i + 1}`} placeholder={i ? "Следующая веха" : "A1: базовый курс"} onChange={(e) => f.setRows(f.rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
                    <DateField id={`ms-${i}`} short label={`Дата вехи ${i + 1}`} empty="дата" value={r.day || null} onPick={(d) => f.setRows(f.rows.map((x, k) => (k === i ? { ...x, day: d || "" } : x)))} />
                  </div>
                ))}
              </div>
              <button type="button" className="p-go2" onClick={() => f.setRows([...f.rows, { name: "", day: "" }])}><Icon n="plus" />Веха</button>
              {!f.rowsOk && <p className="p-foothint">У каждой вехи нужны название и дата.</p>}
            </div>
          )}
          <label className="field">Правила расчёта, по строке<Grow className="inp" rows={3} max={260} value={f.rules} placeholder={"Откладывать с каждой выплаты 20%\nЗапас к каждой вехе: не меньше месяца"} onChange={(e) => f.setRules(e.target.value)} /></label>
          {!editId && <Toggle label="Разложить на вехи с Гермесом" note={f.rules.trim() || result ? "принесёт даты карточкой «Подтвердить»" : "по правилам расчёта: без них раскладывать не по чему"} on={f.replan} onFlip={() => f.setReplan(!f.replan)} />}
          <Toggle label="Главная цель" note={f.first ? "первая цель становится главной сама" : goal?.is_main ? "уже главная" : lead ? `сейчас главная — «${lead.name}»` : "полоса на «Моём дне» и приоритет в плане"} on={mainOn} off={f.first || !!goal?.is_main} onFlip={() => f.setMain(!f.main)} />
          <Calc p={f.preview} asked={result || !!f.target.trim()} />
        </div>
      </main>
      <div className="p-foot"><button className="btn" onClick={back}>Отмена</button><button className="btn pri grow" disabled={!f.ready || f.busy} onClick={f.submit}>{editId ? "Сохранить" : "Создать цель"}</button></div>
    </>
  );
}

/** «Как посчитает Task Hub»: то же число и та же строка дайджеста, что будут у цели после сохранения. */
function Calc({ p, asked }: { p: Goal | null; asked: boolean }) {
  if (!p || !asked) return null;
  if (p.error) return <div className="p-note red p-calc2" role="status">{p.error}</div>;
  if (p.kind === "result" && !p.milestones_count) return null;
  return (
    <section className="p-note p-calc2" data-testid="goal-preview" aria-label="Как посчитает Task Hub">
      <div className="h"><b>Как посчитает Task Hub</b><span className={sigChip(p.signal)}>{p.signal.short || p.signal.text}</span></div>
      <p>{p.kind === "level" ? `Сейчас ${p.value_text}, ${p.of_text}` : `${p.value_text} ${p.of_text}${p.kind === "rate" && p.period_title ? ` ${p.period_title}` : ""}${p.kind === "result" ? " пройдено" : ` · по плану к сегодня ${p.plan_text || num(p.plan)}`}`}</p>
      <p>В дайджесте: {p.digest}</p>
    </section>
  );
}
