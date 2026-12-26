// Форма «+ Цель» и правка цели: вид, число и единица, срок или период, откуда значение (вручную, по реестру, доля),
// правила; у «результата по вехам» — вместо числа список вех. Справа — как посчитает Task Hub: предпросмотр с сервера
// на каждое изменение.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Goal, type GoalKind } from "../api";
import { Shell } from "../components/Shell";
import { useData, useUi } from "../components/ui";
import { MiniBars, sigChip } from "./Goals";

type Src = "manual" | "reg" | "ratio";
const num = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(v);
const clean = (s: string) => s.replace(/\s/g, "").replace(",", ".");

/** Поля формы цели, предпросмотр и сохранение — общие для компьютера и телефона. done — куда идти после сохранения,
    text — как показать число цели в поле. */
export function useGoalForm(editId: number | null, done: (id: number) => void, text: (v: number) => string = String) {
  const ui = useUi();
  const [src] = useData(api.goalSources);
  const [list] = useData(api.goals);
  const [goal] = useData(() => (editId ? api.goal(editId) : Promise.resolve(undefined)), [editId], { fresh: true });

  const [name, setName] = useState("");
  const [kind, setKind] = useState<GoalKind>("accum");
  const [target, setTarget] = useState("");
  const [unit, setUnit] = useState("");
  const [deadline, setDeadline] = useState("");
  const [dir, setDir] = useState<"ge" | "le">("ge");
  const [startValue, setStartValue] = useState("");
  const [period, setPeriod] = useState<"day" | "week" | "month">("month");
  const [since, setSince] = useState("");
  const [main, setMain] = useState(false);
  const [srcType, setSrcType] = useState<Src>("manual");
  const [regId, setRegId] = useState<number | undefined>();
  const [measure, setMeasure] = useState("count");
  const [viewId, setViewId] = useState("");
  const [dateField, setDateField] = useState("");
  const [numView, setNumView] = useState("");
  const [denView, setDenView] = useState("");
  const [minDen, setMinDen] = useState("10");
  const [value, setValue] = useState("");
  const [rules, setRules] = useState("");
  const [replan, setReplan] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Goal | null>(null);
  const [rows, setRows] = useState<{ name: string; day: string }[]>([{ name: "", day: "" }, { name: "", day: "" }]);
  const loaded = useRef(false);

  // правка: один раз заполнить поля из цели
  useEffect(() => {
    if (!goal || loaded.current) return;
    loaded.current = true;
    setName(goal.name); setKind(goal.kind); setTarget(text(goal.target)); setUnit(goal.unit);
    setDeadline(goal.deadline || ""); setDir(goal.direction); setStartValue(goal.start_value === null ? "" : text(goal.start_value));
    setPeriod(goal.period || "month"); setSince(goal.since || ""); setMain(goal.is_main); setRules(goal.rules || "");
    const s = goal.source;
    setSrcType(s.type);
    if (s.registry_id) setRegId(s.registry_id);
    setMeasure(s.measure === "sum" && s.field_id ? `sum:${s.field_id}` : "count");
    setViewId(s.view_id ? String(s.view_id) : ""); setDateField(s.date_field_id ? String(s.date_field_id) : "");
    setNumView(s.num_view_id ? String(s.num_view_id) : ""); setDenView(s.den_view_id ? String(s.den_view_id) : "");
    setMinDen(String(s.min_den ?? 10));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goal]);

  const regs = src?.registries || [];
  const noRegs = !!src && regs.length === 0;
  const reg = regs.find((r) => r.id === regId);
  const first = !!list && list.goals.length === 0 && !editId;

  useEffect(() => {
    if (srcType !== "manual" && !regId && regs.length) setRegId(regs[0].id);
  }, [srcType, regId, regs]);
  // единственное поле-дата реестра — по нему темп делится на периоды
  useEffect(() => {
    if (reg && !dateField && reg.dates.length === 1 && kind === "rate" && !loaded.current) setDateField(String(reg.dates[0].id));
  }, [reg, kind, dateField]);

  const filled = rows.filter((r) => r.name.trim() || r.day);
  const body = useMemo(() => {
    if (kind === "result") {
      return { name: name.trim(), kind, rules, deadline: deadline || null,
        ...(editId ? {} : { milestones: rows.filter((r) => r.name.trim() || r.day).map((r) => ({ name: r.name.trim(), day: r.day })) }) };
    }
    const source = srcType === "manual" ? { type: "manual" }
      : srcType === "reg" ? {
        type: "reg", registry_id: regId, view_id: viewId ? Number(viewId) : null,
        measure: measure.startsWith("sum") ? "sum" : "count", ...(measure.startsWith("sum") ? { field_id: Number(measure.split(":")[1]) } : {}),
        ...(dateField ? { date_field_id: Number(dateField) } : {}),
      } : {
        type: "ratio", registry_id: regId, num_view_id: numView ? Number(numView) : null, den_view_id: denView ? Number(denView) : null,
        min_den: Number(minDen) || 0, ...(dateField ? { date_field_id: Number(dateField) } : {}),
      };
    return {
      name: name.trim(), kind, target: clean(target), unit: unit.trim(), direction: dir, rules,
      deadline: kind === "accum" ? deadline || null : null,
      ...(kind === "accum" ? { start_value: startValue.trim() ? clean(startValue) : null } : {}),
      ...(kind === "rate" ? { period, since: since || null } : {}),
      source,
    };
  }, [name, kind, target, unit, dir, rules, deadline, startValue, period, since, srcType, regId, viewId, measure, dateField, numView, denView, minDen, rows, editId]);

  // предпросмотр: с задержкой, только последний ответ
  useEffect(() => {
    if (kind !== "result" && !target.trim()) { setPreview(null); return; }
    let alive = true;
    const t = window.setTimeout(() => {
      api.goalPreview({ ...body, ...(editId ? { id: editId } : {}), ...(srcType === "manual" && value.trim() ? { value: clean(value) } : {}) })
        .then((p) => alive && setPreview(p)).catch(() => alive && setPreview(null));
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
  }, [body, value, srcType, target, editId, kind]);

  const submit = async () => {
    setBusy(true);
    try {
      if (editId) {
        const b: Record<string, unknown> = { ...body };
        if (main && !goal?.is_main) b.is_main = true;
        await api.patchGoal(editId, b);
        ui.toast(`Цель «${name}» сохранена`, { undoLast: true });
        done(editId);
      } else {
        const g = await api.createGoal({ ...body, is_main: main || first, ...(srcType === "manual" && value.trim() ? { value: clean(value) } : {}) });
        ui.toast(`Цель «${g.name}» создана`, { undoLast: true });
        if (replan && (rules.trim() || (kind === "result" && !filled.length))) api.goalReplan(g.id).then(() => ui.toast("Гермес раскладывает цель на вехи — карточка «Подтвердить» появится на странице цели")).catch(() => undefined);
        done(g.id);
      }
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };

  const rowsOk = filled.every((r) => r.name.trim() && r.day);
  const ready = kind === "result"
    ? name.trim() && rowsOk && (!!editId || filled.length > 0 || replan)
    : name.trim() && target.trim() && (kind !== "accum" || deadline) && (srcType === "manual" || regId) && (srcType !== "ratio" || numView);
  const views = reg?.views || [];
  /** Другой реестр: вкладки и поля прежнего к нему не подходят. */
  const pickReg = (rid: number) => { setRegId(rid); setViewId(""); setDateField(""); setMeasure("count"); setNumView(""); setDenView(""); };
  return {
    goal, list, first, busy, ready, submit, preview, noRegs, regs, reg, views, pickReg, rows, setRows, rowsOk,
    name, setName, kind, setKind, target, setTarget, unit, setUnit, deadline, setDeadline, dir, setDir, startValue, setStartValue, period, setPeriod,
    since, setSince, main, setMain, srcType, setSrcType, regId, measure, setMeasure, viewId, setViewId, dateField, setDateField,
    numView, setNumView, denView, setDenView, minDen, setMinDen, value, setValue, rules, setRules, replan, setReplan,
  };
}

export default function GoalForm() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const nav = useNavigate();
  const {
    goal, list, first, busy, ready, submit, preview, noRegs, regs, reg, views, pickReg, rows, setRows, rowsOk,
    name, setName, kind, setKind, target, setTarget, unit, setUnit, deadline, setDeadline, dir, setDir, startValue, setStartValue, period, setPeriod,
    since, setSince, main, setMain, srcType, setSrcType, regId, measure, setMeasure, viewId, setViewId, dateField, setDateField,
    numView, setNumView, denView, setDenView, minDen, setMinDen, value, setValue, rules, setRules, replan, setReplan,
  } = useGoalForm(editId, (gid) => nav(`/goals/${gid}`));
  const kindOpt = (k: GoalKind, t: string, d: string) => (
    <button type="button" className={"opt" + (kind === k ? " on" : "")} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>
      <b><i />{t}</b><span>{d}</span></button>
  );
  const srcOpt = (k: Src, t: string, d: string) => {
    const off = k !== "manual" && noRegs;
    return (
      <button type="button" className={"opt" + (srcType === k ? " on" : "")} role="radio" aria-checked={srcType === k} aria-disabled={off}
        onClick={() => !off && setSrcType(k)}><b><i />{t}</b><span>{d}</span></button>
    );
  };
  const dirSeg = (
    <div className="field"><span>Направление</span><span className="seg">
      <button type="button" className={dir === "ge" ? "on" : ""} onClick={() => setDir("ge")}>не меньше</button>
      <button type="button" className={dir === "le" ? "on" : ""} onClick={() => setDir("le")}>не больше</button></span></div>
  );

  return (
    <Shell aside="none">
      <div className="top"><div className="crumbs"><Link to="/goals">Цели</Link>›</div><h1>{editId ? goal?.name || "Цель" : "Новая цель"}</h1><span className="sp" />
        <Link className="btn" to={editId ? `/goals/${editId}` : "/goals"}>Отмена</Link>
        <button className="btn pri" disabled={!ready || busy} onClick={submit}>{editId ? "Сохранить" : "Создать цель"}</button></div>
      <div className="gform"><div className="gcols">
        <form className="gmain" onSubmit={(e) => { e.preventDefault(); if (ready) submit(); }}>
          <section className="gsec">
            <h2>Что и к какому сроку</h2>
            <div className="field"><label htmlFor="g-name">Название</label>
              <input id="g-name" className="inp" value={name} autoFocus={!editId} placeholder="Например, «Машина за 5 млн» или «Посты в Telegram»" onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><span>Вид цели</span>
              <div className="opts c2" role="radiogroup" aria-label="Вид цели">
                {kindOpt("accum", "Накопить к сроку", "Значение идёт к цели к дате: 5 млн ₽ к 12.12.2027, долг 300 тыс. → 0 к 01.06.")}
                {kindOpt("rate", "Держать темп", "Каждый период с нуля: 30 постов в месяц, 300 тыс. ₽ в месяц.")}
                {kindOpt("level", "Держать уровень", "Всегда не ниже порога, без срока: подушка 200 тыс., 80 живых аккаунтов.")}
                {kindOpt("result", "Результат по вехам", "Не число, а итог: английский до B1, пройти кулинарный курс. Прогресс — сколько вех пройдено.")}
              </div></div>
            {kind === "accum" && <>
              <div className="frow c4">
                <div className="field"><label htmlFor="a-n">Цель</label><input id="a-n" className="inp num" inputMode="decimal" value={target} placeholder="5 000 000" onChange={(e) => setTarget(e.target.value)} /></div>
                <div className="field"><label htmlFor="a-u">Единица</label><input id="a-u" className="inp" value={unit} placeholder="₽ или постов" onChange={(e) => setUnit(e.target.value)} /></div>
                <div className="field"><label htmlFor="a-d">Срок</label><input id="a-d" className="inp num" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
                {dirSeg}
              </div>
              <div className="frow c2">
                <div className="field"><label htmlFor="a-from">С чего начинаем <span className="muted">(необязательно)</span></label><input id="a-from" className="inp num" inputMode="decimal" value={startValue} placeholder="0" onChange={(e) => setStartValue(e.target.value)} /></div>
                <p className="help">От этого значения до цели Task Hub ведёт прямую к сроку. Для «снизить долг с 300 тыс. до 0» впишите 300 000 и направление «не больше».</p>
              </div>
            </>}
            {kind === "rate" && <>
              <div className="frow c4">
                <div className="field"><label htmlFor="r-n">Сколько</label><input id="r-n" className="inp num" inputMode="decimal" value={target} placeholder="30" onChange={(e) => setTarget(e.target.value)} /></div>
                <div className="field"><label htmlFor="r-u">Единица</label><input id="r-u" className="inp" value={unit} placeholder="постов" onChange={(e) => setUnit(e.target.value)} /></div>
                <div className="field"><span>За</span><span className="seg">
                  {([["day", "день"], ["week", "неделю"], ["month", "месяц"]] as const).map(([k, l]) => (
                    <button key={k} type="button" className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{l}</button>))}</span></div>
                {dirSeg}
              </div>
              <div className="frow c2">
                <div className="field"><label htmlFor="r-from">С даты <span className="muted">(необязательно)</span></label><input id="r-from" className="inp num" type="date" value={since} onChange={(e) => setSince(e.target.value)} /></div>
                <p className="help">До этой даты темп не считается и в дайджест не попадает: удобно, когда постинг начнётся только с первой партии.</p>
              </div>
            </>}
            {kind === "level" && (
              <div className="frow c4">
                <div className="field"><label htmlFor="l-n">Порог</label><input id="l-n" className="inp num" inputMode="decimal" value={target} placeholder="200 000" onChange={(e) => setTarget(e.target.value)} /></div>
                <div className="field"><label htmlFor="l-u">Единица</label><input id="l-u" className="inp" value={unit} placeholder="₽ или аккаунтов" onChange={(e) => setUnit(e.target.value)} /></div>
                {dirSeg}
                <p className="help">Без срока и вех: каждый день сравнивается текущее значение с порогом.</p>
              </div>
            )}
            {kind === "result" && (
              <div className="frow c2">
                <div className="field"><label htmlFor="x-d">Срок <span className="muted">(необязательно)</span></label><input id="x-d" className="inp num" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
                <p className="help">Цель достигнута, когда отмечена последняя веха. Отстаём — когда прошла дата следующей вехи, а она не отмечена. Одно действие вроде «сварить кофе» лучше завести задачей.</p>
              </div>
            )}
            <label className="rowtg"><span>Главная цель<small>{first ? "Полоса на «Моём дне» и приоритет при «Собрать день». Первая цель становится главной сама."
              : `Полоса на «Моём дне» и приоритет при «Собрать день».${list?.main_id && list.main_id !== editId ? ` Сейчас главная — «${list.goals.find((x) => x.id === list.main_id)?.name}».` : ""}`}</small></span>
              <button type="button" className={"tog" + (main || first ? " on" : "")} role="switch" aria-checked={main || first} aria-label="Главная цель"
                disabled={first || (!!editId && !!goal?.is_main)} onClick={() => setMain(!main)} /></label>
          </section>

          {kind !== "result" && <section className="gsec">
            <h2>Откуда значение</h2>
            <div className="opts c3" role="radiogroup" aria-label="Откуда значение">
              {srcOpt("manual", "Вношу я или Гермес", "«За декабрь 28 постов» на странице цели или в чате.")}
              {srcOpt("reg", "Считать по реестру", "Число записей или сумма поля. Пересчитывается само.")}
              {srcOpt("ratio", "Доля двух счётчиков", "Выживаемость, конверсия: часть записей от всех, в процентах.")}
            </div>
            {srcType === "manual" && !editId && (
              <div className="srcbox"><div className="frow c2">
                <div className="field"><label htmlFor="m-cur">{kind === "rate" ? "За этот период" : "Сейчас"}</label><input id="m-cur" className="inp num" inputMode="decimal" value={value} placeholder="0" onChange={(e) => setValue(e.target.value)} /></div>
                <p className="help">Каждое значение пишется в журнал и откатывается. Гермесу достаточно сказать: «{preview?.say || "за декабрь пришло 80 тысяч"}».</p>
              </div></div>
            )}
            {srcType === "reg" && reg && (
              <div className="srcbox">
                <div className="frow c2">
                  <div className="field"><label htmlFor="s-reg">Реестр</label><select id="s-reg" className="inp" value={regId} onChange={(e) => pickReg(Number(e.target.value))}>
                    {regs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
                  <div className="field"><label htmlFor="s-what">Что считать</label><select id="s-what" className="inp" value={measure} onChange={(e) => setMeasure(e.target.value)}>
                    <option value="count">Число записей</option>{reg.numbers.map((f) => <option key={f.id} value={`sum:${f.id}`}>Сумма поля «{f.name}»</option>)}</select></div>
                </div>
                <div className="frow c2">
                  <div className="field"><label htmlFor="s-view">Только вкладка <span className="muted">(необязательно)</span></label><select id="s-view" className="inp" value={viewId} onChange={(e) => setViewId(e.target.value)}>
                    <option value="">Все записи</option>{views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
                  {kind === "rate" && <div className="field"><label htmlFor="s-date">Делить на периоды по дате</label><select id="s-date" className="inp" value={dateField} onChange={(e) => setDateField(e.target.value)}>
                    <option value="">Дата создания записи</option>{reg.dates.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>}
                </div>
                <p className="help">Число записей, сумма поля «деньги» или поля-числа. Для темпа запись относится к периоду по выбранной дате; без поля-даты — по дате создания.</p>
              </div>
            )}
            {srcType === "ratio" && reg && (
              <div className="srcbox">
                <div className="frow c3">
                  <div className="field"><label htmlFor="q-reg">Реестр</label><select id="q-reg" className="inp" value={regId} onChange={(e) => pickReg(Number(e.target.value))}>
                    {regs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
                  <div className="field"><label htmlFor="q-num">Часть: вкладка</label><select id="q-num" className="inp" value={numView} onChange={(e) => setNumView(e.target.value)}>
                    <option value="">Выберите вкладку</option>{views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
                  <div className="field"><label htmlFor="q-den">Из всех: вкладка</label><select id="q-den" className="inp" value={denView} onChange={(e) => setDenView(e.target.value)}>
                    <option value="">Все записи</option>{views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
                </div>
                <div className="frow c2">
                  <div className="field"><label htmlFor="q-min">Считать, когда «из всех» не меньше</label><input id="q-min" className="inp num" inputMode="numeric" value={minDen} onChange={(e) => setMinDen(e.target.value)} /></div>
                  <p className="help">Пока записей меньше, статус «мало данных», а не «отстаём»: 1 бан из 2 аккаунтов не даст тревогу «выживаемость 50 %».</p>
                </div>
                {!views.length && <p className="help">У реестра «{reg.name}» нет вкладок. Сохраните фильтр в реестре — он станет вкладкой.</p>}
              </div>
            )}
            {noRegs && (
              <div className="srcbox">
                <p className="help">Реестров пока нет. Заведите, например, «Посты» в разделе «Реестры», и цель будет считаться сама. Пока значение можно вносить вручную.</p>
                <div><Link className="btn sm" to="/registries/new">+ Реестр</Link></div>
              </div>
            )}
          </section>}

          <section className="gsec">
            <h2>Вехи и правила{kind !== "result" && <span>необязательно</span>}</h2>
            {kind === "result" && !editId && (
              <div className="mlist" data-testid="ms-rows">
                {rows.map((r, i) => (
                  <div key={i} className="gmrow">
                    <span className="mn num">{i + 1}</span>
                    <input className="inp" value={r.name} aria-label={`Веха ${i + 1}`} placeholder={i === 0 ? "Например, «A1: базовый курс»" : "Следующая веха"}
                      onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
                    <input className="inp num" type="date" value={r.day} aria-label={`Дата вехи ${i + 1}`}
                      onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, day: e.target.value } : x)))} />
                  </div>
                ))}
                <div><button type="button" className="btn sm" onClick={() => setRows([...rows, { name: "", day: "" }])}>+ Веха</button></div>
                <p className="help">{rowsOk ? "Хотя бы одна веха. Не знаете, на что разбить, — включите «Разложить на вехи с Гермесом» ниже." : "У каждой вехи нужны название и дата."}</p>
              </div>
            )}
            {kind === "result" && !!editId && <p className="help">Вехи этой цели меняются на её странице: «+ Веха», галочка, правка по щелчку.</p>}
            <div className="field"><label htmlFor="g-rules">Правила расчёта, по строке</label>
              <textarea id="g-rules" className="inp" rows={3} value={rules} onChange={(e) => setRules(e.target.value)}
                placeholder={"Раскачка от первого поста до дохода: не меньше 6 месяцев\nЗапас к каждой вехе: не меньше месяца"} /></div>
            {!editId && (
              <label className="rowtg"><span>Разложить на вехи с Гермесом<small>Гермес посчитает вехи от срока назад по правилам и принесёт карточку «Подтвердить» с датами и «Откуда даты». Сам ничего не создаст.</small></span>
                <button type="button" className={"tog" + (replan ? " on" : "")} role="switch" aria-checked={replan} aria-label="Разложить на вехи с Гермесом" onClick={() => setReplan(!replan)} /></label>
            )}
          </section>
        </form>

        <aside className="calc">
          <section className="panel" data-testid="goal-preview">
            <div className="ph"><b>Как посчитает Task Hub</b></div>
            {preview && !preview.error ? <Preview p={preview} /> : (
              <div className="pb">
                {preview?.error && target.trim() ? <p className="ferr">{preview.error}</p> : null}
                <p className="help">Заполните цель и откуда брать значение: здесь появится, как Task Hub её посчитает, что будет в полосе «Моего дня» и в утреннем дайджесте.</p>
                <p className="help">Статус «успеваем / отстаём» считается по прямой: у накопления — от начала до срока, у темпа — внутри периода, у уровня — сравнением с порогом каждый день.</p>
              </div>
            )}
          </section>
        </aside>
      </div></div>
    </Shell>
  );
}

function Preview({ p }: { p: Goal }) {
  const behind = p.signal.level === "behind" || p.signal.level === "red";
  return (
    <div className="pb">
      <div>
        <div className="big">{p.value_text} <span>{p.of_text}{p.kind === "rate" && p.period_title ? ` ${p.period_title}` : ""}{p.kind === "result" ? " пройдено" : ""}</span></div>
        <div className="pbar" style={{ marginTop: 10 }}><span className={"f" + (behind ? "" : " ok")} style={{ width: `${p.progress * 100}%` }} />
          {p.kind !== "level" && p.kind !== "result" && <span className="pl" style={{ left: `${p.plan_progress * 100}%` }} />}</div>
        <div className="pcap">{p.kind === "result"
          ? <><span>вех: {p.milestones_count}</span><span>{p.next_milestone ? `следующая к ${p.next_milestone.day.slice(8, 10)}.${p.next_milestone.day.slice(5, 7)}` : "вех пока нет"}</span></>
          : <><span>сейчас {p.value_text}</span><span>{p.kind === "level" ? `порог ${num(p.target)}` : `по плану к сегодня — ${p.plan_text}`}</span></>}</div>
      </div>
      <div><span className={sigChip(p.signal)}>{p.signal.text}</span></div>
      {p.bars && (
        <div>
          <MiniBars g={p} />
          {p.kind === "rate" && <p className="help" style={{ marginTop: 8 }}>Выполнено {p.done_k} из {p.done_m}{p.streak ? ` · серия: ${p.streak} подряд` : ""}.</p>}
        </div>
      )}
      {p.source_text && <p className="help">{p.source_text}</p>}
      <div className="digest"><b>В утреннем дайджесте:</b> {p.digest}</div>
    </div>
  );
}
