// «Оплаты» на телефоне (макеты mockups/phone: payments, payment, payment-sub): платежи по срокам, «Балансы», «История
// оплат», карточка сервиса. «Оплачено», «Следить за балансом» и значения — те же, что на компьютере (pages/Registry,
// components/Balances). У остальных реестров своего экрана для телефона пока нет.
import { useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError, type BalanceService, type PayLogRow, type RecordCard, type RecordRow, type RegField, type Registry, type Reminder, type Repeat, type Value } from "../api";
import { balSub, bmoney, canCheck, checkedRu, CHIPC, days, OPT_RU, Spark, useFollow } from "../components/Balances";
import { Icon } from "../components/Icon";
import { draftOf, FieldInput, valueOf, type Draft } from "../components/reg/FieldInput";
import { by, when } from "../components/reg/RecordCard";
import { useData, useUi } from "../components/ui";
import RegistryPage from "../pages/Registry";
import { CHIP, colorOf, dayRu, isRem, leftWords, money, numStr, REMIND, remindRu, show } from "../reg";
import { ACTOR_RU, addDays, localDay, plural, shortDay, wdFull } from "../util";
import { Bar, Blank, Choice, DateField, Fold, Grow, PickSheet, Sheet, Tabs, Toggle, useBack, Wait } from "./ui";

const PER: Record<Repeat, string> = { none: "разово", week: "в неделю", month: "в месяц", quarter: "в квартал", year: "в год" };
const EVERY: Record<Repeat, string> = { none: "разово", week: "каждую неделю", month: "каждый месяц", quarter: "каждый квартал", year: "каждый год" };
const SHIFT: Record<Repeat, string> = { none: "дата очистится", week: "дата сдвинется на неделю", month: "дата сдвинется на месяц", quarter: "дата сдвинется на квартал", year: "дата сдвинется на год" };
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

/** Поля оплаты: сервис, описание, сумма, дата с напоминанием. */
function payFields(reg: Registry) {
  const by = (id: number | null) => reg.fields.find((f) => f.id === id);
  return { title: reg.fields[0], sub: reg.fields.find((f) => f.opts.sub), mf: by(reg.pay!.money), rf: by(reg.pay!.reminder)! };
}
const remOf = (v: Value | undefined): Reminder | null => (v !== undefined && isRem(v) ? v : null);
const link = (id: number) => `?rec=${id}`;

/** «Оплачено»: дата уезжает на следующий срок, «Отменить» — в сообщении. */
function usePaid(reg: Registry, today: string) {
  const ui = useUi();
  return async (id: number) => {
    try {
      const c = await api.paid(id), next = remOf(c.data[String(reg.pay!.reminder)])?.date;
      ui.toast(`Оплачено: «${c.title}»${next ? `, следующий ${dayRu(next, today)}` : ""}`, { undoLast: true });
    } catch (e) { ui.fail(e); }
  };
}

export default function PhoneRegistry() {
  const id = Number(useParams().id);
  const [sp] = useSearchParams();
  const [reg, , err] = useData(() => api.registry(id), [id]);
  const [counts] = useData(api.counts);
  if (!err && (reg?.id !== id || !counts)) return <><Bar back="/more" /><main><Wait /></main></>;
  if (!reg?.pay || !reg.opts.avatars) return <RegistryPage mode="table" />;
  const rec = Number(sp.get("rec"));
  return rec ? <Service key={rec} reg={reg} id={rec} today={counts!.today} /> : <Payments key={id} reg={reg} today={counts!.today} />;
}

// ---------- список ----------

type Tab = "all" | "bal" | "log";

function Payments({ reg, today }: { reg: Registry; today: string }) {
  const [sp, setSp] = useSearchParams();
  const [add, setAdd] = useState(sp.get("new") === "1");
  const [follow, setFollow] = useState<RecordCard | null>(null);
  const [list] = useData(() => api.records(reg.id, {}), [reg.id]);
  const month = reg.summary?.kind === "pay" ? reg.summary.month : 0;
  const bals = list?.balances || {}, nb = Object.keys(bals).length;
  const want = sp.get("tab"), tab: Tab = want === "log" ? "log" : want === "bal" && nb ? "bal" : "all";
  const em = reg.opts.empty || {};
  return (
    <>
      <Bar back="/more" title={reg.name} sub={month ? <small>в месяц {money(month)}</small> : undefined}>
        <button className="btn sm" onClick={() => setAdd(true)} aria-haspopup="dialog"><Icon n="plus" />Запись</button>
      </Bar>
      <main>
        {!list ? <Wait /> : !reg.count ? (
          <Blank icon="card" title={em.title || "Сервисов пока нет"} text={em.text || "Добавьте VPS, прокси и подписки — Гермес напомнит о платеже. Для сервисов с балансом включите «Следить за балансом»."}><button className="btn pri" onClick={() => setAdd(true)}>Добавить запись</button></Blank>
        ) : <div className="p-tabbed">
          <Tabs<Tab> label="Вид оплат" value={tab} onPick={(t) => setSp(t === "all" ? {} : { tab: t }, { replace: true })}
            items={[{ v: "all", label: "Все", n: reg.count }, ...(nb ? [{ v: "bal" as const, label: "Балансы", n: nb }] : []), { v: "log", label: "История оплат" }]} />
          {tab === "all" ? <All reg={reg} rows={list.rows} bals={bals} today={today} />
            : tab === "bal" ? <Bals items={list.rows.filter((r) => bals[String(r.id)]).map((r) => ({ ...bals[String(r.id)], title: r.title }))} today={today} />
            : <Log rid={reg.id} today={today} />}
        </div>}
      </main>
      {add && <PaySheet reg={reg} onClose={() => { setAdd(false); if (sp.get("new")) setSp({}, { replace: true }); }} onDone={(c, watch) => { if (watch) setFollow(c); }} />}
      {follow && <FollowSheet card={follow} onClose={() => setFollow(null)} />}
    </>
  );
}

function All({ reg, rows, bals, today }: { reg: Registry; rows: RecordRow[]; bals: Record<string, BalanceService>; today: string }) {
  const { sub, mf, rf } = payFields(reg);
  const paid = usePaid(reg, today);
  const week = addDays(today, 7);
  const xs = rows.map((r) => {
    const rem = remOf(r.data[String(rf.id)]);
    return { r, rem, date: rem?.date || null, sum: mf ? money(r.data[String(mf.id)]) : "", x: bals[String(r.id)], about: sub ? String(r.data[String(sub.id)] ?? "") : "" };
  });
  const dated = xs.filter((i) => i.date).sort((a, b) => a.date!.localeCompare(b.date!));
  const soon = dated.filter((i) => i.date! <= week), later = dated.filter((i) => i.date! > week);
  const bal = xs.filter((i) => !i.date && !i.sum && i.x), none = xs.filter((i) => !i.date && !(!i.sum && i.x));
  const amount = reg.summary?.kind === "pay" ? reg.summary.week.amount : 0;
  const right = (v: ReactNode, cls = "") => <span className={"r" + cls}>{v}</span>;
  return (
    <>
      {soon.length > 0 && <h2 className="p-gh">Ближайшие 7 дней{amount > 0 && <span className="r2">{money(amount)}</span>}</h2>}
      {soon.map(({ r, rem, date, sum, x }) => {
        const late = date! < today, due = date! <= addDays(today, rem!.remind);
        return (
          <div key={r.id} className="p-li" data-id={r.id}>
            <Link className="p-x" to={link(r.id)}><b>{r.title}</b><small><em className={late ? "red" : due ? "ambt" : ""}>{dayRu(date, today)}, {leftWords(date!, today)}</em>{sum && ` · ${sum} ${PER[rem!.repeat]}`}{x?.low && <> · <em className="red">на счёте {bmoney(x.balance, x.unit)}</em></>}</small></Link>
            <button className={"btn sm" + (due ? " teal" : "")} aria-label={`Оплачено: ${r.title}`} onClick={() => void paid(r.id)}>Оплачено</button>
          </div>
        );
      })}
      {later.length > 0 && <h2 className="p-gh">{soon.length ? "Дальше" : "Позже, чем через 7 дней"}</h2>}
      {later.map(({ r, rem, date, sum, x, about }) => (
        <Link key={r.id} className="p-li" to={link(r.id)} data-id={r.id}><span className="p-x"><b>{r.title}</b><small>{dayRu(date, today)}{x ? <> · <em className={x.low ? "red" : ""}>на счёте {bmoney(x.balance, x.unit)}</em></> : about && ` · ${about}`}{rem!.repeat !== "month" && ` · ${rem!.repeat === "none" ? "разово" : `раз ${PER[rem!.repeat]}`}`}</small></span>{sum && right(sum)}</Link>
      ))}
      {none.length > 0 && <h2 className="p-gh">Без даты</h2>}
      {none.map(({ r, sum, x, about }) => (
        <Link key={r.id} className="p-li" to={link(r.id)} data-id={r.id}><span className="p-x"><b>{r.title}</b><small>{x ? <em className={x.low ? "red" : ""}>на счёте {bmoney(x.balance, x.unit)}</em> : about || "дата платежа не задана"}</small></span>{sum && right(sum)}</Link>
      ))}
      {bal.length > 0 && <h2 className="p-gh">По балансу</h2>}
      {bal.map(({ r, x }) => {
        const s = balSub(x!);
        return <Link key={r.id} className="p-li" to={link(r.id)} data-id={r.id}><span className="p-x"><b>{r.title}</b><small className={s.err ? "red" : ""}>{s.text.replace(/^ниже /, "ниже порога ")}</small></span>{right(bmoney(x!.balance, x!.unit), x!.low ? " red" : "")}</Link>;
      })}
      <Link className="p-more" to={`/r/${reg.id}/fields`}>Поля реестра</Link>
    </>
  );
}

function Bals({ items, today }: { items: (BalanceService & { title: string })[]; today: string }) {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const auto = items.filter(canCheck);
  const bad = (x: BalanceService) => Number(x.low || x.state === "ошибка проверки");
  // даты вида «24.12.2026 08:00» — сравниваем по времени проверки
  const last = checkedRu([...auto].sort((a, b) => (b.checked_at || "").localeCompare(a.checked_at || ""))[0]?.checked || null, today);
  const check = async () => {
    setBusy(true);
    const rs = await Promise.allSettled(auto.map((x) => api.balanceCheck(x.record_id)));
    const ok = rs.filter((r) => r.status === "fulfilled" && !r.value.error).length, err = rs.length - ok;
    ui.toast(err ? `Проверено ${ok} из ${rs.length}: у остальных ошибка` : `Проверено: ${ok} ${plural(ok, "баланс", "баланса", "балансов")}`);
    setBusy(false);
  };
  return (
    <>
      {[...items].sort((a, b) => bad(b) - bad(a)).map((x) => {
        const s = [x.threshold != null && `порог ${bmoney(x.threshold, x.unit)}`, x.days_left != null && `хватит на ≈ ${days(x.days_left)}`].filter(Boolean).join(" · ");
        return (
          <Link key={x.record_id} className="p-li" to={link(x.record_id)} data-id={x.record_id}>
            <span className="p-x"><b>{x.title}</b><small>{x.error ? `ошибка: ${x.error}` : s || (x.provider === "manual" ? "вписываете сами" : "порог не задан")}</small>{x.state && x.state !== "в норме" && <em className={"chip " + (CHIPC[x.state] ?? "")}>{x.state}</em>}</span>
            <span className={"r v" + (x.low ? " red" : "")}>{bmoney(x.balance, x.unit)}</span>
          </Link>
        );
      })}
      {auto.length > 0 ? <>
        <p className="p-lead p-all">{last ? `Проверено ${last.replace(", ", " в ")}, проверяется раз в час.` : "Проверяется раз в час."}</p>
        <div className="p-pad"><button className="btn wide" disabled={busy} onClick={() => void check()}>{busy ? "Проверяю…" : "Проверить сейчас"}</button></div>
      </> : <p className="p-lead p-all">Эти балансы вписываете вы: сервиса с ключом здесь нет.</p>}
    </>
  );
}

function Log({ rid, today }: { rid: number; today: string }) {
  const [log] = useData(() => api.payLog(rid), [rid]);
  if (!log) return <Wait />;
  if (!log.items.length) return <Blank icon="journal" title="Оплат ещё не отмечали" text="Нажмите «Оплачено» у сервиса — платёж появится здесь." />;
  const months: { m: string; sum: number; rows: PayLogRow[] }[] = [];
  for (const p of log.items) {
    const m = localDay(p.at).slice(0, 7);
    if (months[months.length - 1]?.m !== m) months.push({ m, sum: 0, rows: [] });
    const at = months[months.length - 1];
    at.sum += p.sum;
    at.rows.push(p);
  }
  return (
    <>
      {months.map(({ m, sum, rows }) => (
        <section key={m}>
          <h2 className="p-gh">{MONTHS[Number(m.slice(5)) - 1]}{m.slice(0, 4) !== today.slice(0, 4) && ` ${m.slice(0, 4)}`}{sum > 0 && <span className="r2">{money(sum)}</span>}</h2>
          {rows.map((p, i) => {
            const d = localDay(p.at), text = <><span className="p-x"><b>{p.title}</b><small>{d === today ? "сегодня" : shortDay(d)} · {p.record_id === null ? "сервис удалён" : p.kind === "topup" ? p.text : by(p.actor, p.source)}</small></span><span className="r">{p.amount}</span></>;
            return p.record_id === null ? <div key={i} className="p-li">{text}</div> : <Link key={i} className="p-li" to={link(p.record_id)}>{text}</Link>;
          })}
        </section>
      ))}
      {log.more && <p className="p-lead p-all">Здесь последние {log.items.length}. Более ранние — в карточке сервиса.</p>}
    </>
  );
}

// ---------- карточка сервиса ----------

type Which = "more" | "pay" | "follow" | "edit" | null;

function Service({ reg, id, today }: { reg: Registry; id: number; today: string }) {
  const ui = useUi();
  const up = `/r/${reg.id}`;
  const back = useBack(up);
  const paid = usePaid(reg, today);
  const [c, , err] = useData(() => api.record(id), [id]);
  const [open, setOpen] = useState<Which>(null);
  const [busy, setBusy] = useState(false);
  if (err instanceof ApiError && err.status === 404) return <><Bar back={up} /><main><Blank icon="card" title="Записи нет" text="Её удалили. Удалённое возвращает журнал."><Link className="btn" to={up}>К оплатам</Link><Link className="btn ghost" to="/journal?actor=me">Журнал</Link></Blank></main></>;
  if (c?.id !== id) return <><Bar back={up} sub={<small>{reg.name}</small>} /><main><Wait /></main><div className="p-foot" /></>;

  const { title, sub, mf, rf } = payFields(reg);
  const rem = remOf(c.data[String(rf.id)]), date = rem?.date || null, sum = mf ? money(c.data[String(mf.id)]) : "", about = sub ? String(c.data[String(sub.id)] ?? "") : "";
  const x = c.balance, only = !!x && !date && !sum; // сервис только с балансом: ни суммы, ни даты платежа
  const late = !!date && date < today, due = !!date && date <= addDays(today, rem!.remind);
  const extra = reg.fields.filter((f) => ![title, sub, mf, rf].includes(f) && !f.opts.sys && show(f, c.data[String(f.id)], c.titles, today));
  const topup = x?.topup && /^https?:\/\//i.test(x.topup) ? x.topup : null;
  const shut = () => setOpen(null);
  const check = async () => {
    setBusy(true);
    try { const r = await api.balanceCheck(id); ui.toast(r.error ? `«${r.name}»: ${r.error}` : `«${r.name}»: ${bmoney(r.balance, r.unit)}`); } catch (e) { ui.fail(e); }
    setBusy(false);
  };
  const del = async () => {
    shut();
    try { await api.deleteRecords([id]); ui.toast(`Удалено: «${c.title}»`, { undoLast: true }); back(); } catch (e) { ui.fail(e); }
  };
  const li = (icon: string, label: string, f: () => void, danger = false) => <button className={"p-li ic" + (danger ? " danger" : "")} onClick={f}><Icon n={icon} /><span className="p-x"><b>{label}</b></span></button>;
  const ask = x?.provider === "manual" ? "Баланс и порог" : "Ключ, порог и подключение";
  const act = !x ? null : canCheck(x) ? <button className="btn grow" disabled={busy} onClick={() => void check()}>{busy ? "Проверяю…" : "Проверить"}</button>
    : <button className="btn grow" onClick={() => setOpen("follow")}>{x.provider === "manual" ? "Вписать баланс" : "Вписать ключ"}</button>;
  const fill = topup && <a className={"btn grow" + (only ? " pri" : "")} href={topup} target="_blank" rel="noreferrer noopener"><Icon n="out" />Пополнить</a>;
  const hermes = <Link className="btn h" to={`/hermes/registry:${reg.id}`} aria-label={`Гермес по реестру «${reg.name}»`}><i className="av">Г</i></Link>;
  return (
    <>
      <Bar back={up} sub={<small>{reg.name}</small>}><button className="p-ib" onClick={() => setOpen("more")} aria-label="Ещё действия" aria-haspopup="dialog"><Icon n="dots" /></button></Bar>
      <main className="p-serv">
        <div className="p-hd"><h1>{c.title}</h1>{about && <p>{about}</p>}</div>
        {!only && (
          <section className="p-sec" aria-label="Платёж">
            <div className="p-vrow"><span className="p-bigv">{sum || "Без суммы"}</span>{date && <span className={"chip" + (late ? " red" : due ? " amb" : "")}>{leftWords(date, today)}</span>}</div>
            <dl className="p-dl">
              <div><dt>Платёж</dt><dd className="num">{date ? `${wdFull(date)}, ${shortDay(date)}.${date.slice(0, 4)}` : "дата не задана"}</dd></div>
              {rem && <div><dt>Период</dt><dd>{EVERY[rem.repeat]}</dd></div>}
              {date && <div><dt>{rem!.task ? "Задача" : "Напоминание"}</dt><dd>{remindRu(rem!.remind)}{rem!.task && ", в «Мой день»"}</dd></div>}
            </dl>
            <button className="btn wide" onClick={() => setOpen("pay")}>Сумма, дата и напоминание</button>
          </section>
        )}
        {x && (
          <section className="p-sec" aria-label="Баланс">
            {!only && <div className="p-sh"><h2>Баланс</h2></div>}
            <div className="p-vrow"><span className={"p-bigv" + (x.low ? " red" : "")}>{bmoney(x.balance, x.unit)}</span>{x.state && <span className={"chip " + (CHIPC[x.state] ?? "")}>{x.state}</span>}</div>
            <p className="p-foothint">{[x.checked && `${x.provider === "manual" ? "вписано" : "проверено"} ${checkedRu(x.checked, today)}`, x.days_left != null && `хватит на ≈ ${days(x.days_left)}`, x.approx].filter(Boolean).join(" · ") || (!x.error && "ещё не проверяли")}</p>
            {x.error && <p className="p-note red">Ошибка проверки: {x.error}</p>}
            <Spark items={x.readings} threshold={x.threshold} />
            <dl className="p-dl">
              <div><dt>Порог</dt><dd className="num">{[x.threshold != null && bmoney(x.threshold, x.unit), x.days_threshold != null && days(x.days_threshold)].filter(Boolean).join(" или ") || "не задан"}</dd></div>
              {x.provider === "manual" ? <div><dt>Проверка</dt><dd>вписываете сами</dd></div> : <div><dt>Ключ</dt><dd className="num">{x.key_set ? `задан, …${x.key_hint}` : "не задан"}</dd></div>}
              {x.budget != null && <div><dt>Бюджет ключа</dt><dd className="num">{bmoney(x.budget, x.unit)}</dd></div>}
            </dl>
            <button className="btn wide" onClick={() => setOpen("follow")}>{ask}</button>
            {!only && <div className="p-btns eq p-gap2">{act}{fill}</div>}
          </section>
        )}
        {extra.length > 0 && <section className="p-sec"><dl className="p-dl">{extra.map((f) => <div key={f.id}><dt>{f.name}</dt><dd className={["number", "money", "date"].includes(f.kind) ? "num" : ""}><Val f={f} c={c} today={today} /></dd></div>)}</dl></section>}
        {c.tasks.length + c.chains.length > 0 && (
          <section className="p-sec full"><div className="p-sh"><h2>Задачи</h2><span className="c">{c.tasks.length + c.chains.length}</span></div>
            {c.tasks.map((t) => <Link key={t.id} className="p-li" to={`/task/${t.id}`}><span className="p-x"><b className={t.state === "done" ? "muted" : ""}>{t.title}</b><small>{t.state === "done" ? "сделана" : t.day ? (t.day === today ? "сегодня" : dayRu(t.day, today)) : "без даты"}</small></span><Icon n="right" /></Link>)}
            {c.chains.map((h) => <Link key={"c" + h.id} className="p-li" to={`/chains/${h.id}`}><span className="p-x"><b>{h.name}</b><small>цепочка, {h.done} из {h.total}</small></span><Icon n="right" /></Link>)}
          </section>
        )}
        <section className="p-sec"><div className="p-sh"><h2>{only ? "История пополнений" : "История оплат"}</h2></div>
          {c.payments.map((p, i) => (
            <div key={p.group_id || `${p.at}-${i}`} className="p-hist"><time>{p.for ? shortDay(p.for) : when(p.at, today)}</time><span className="p-x">{p.kind === "topup" ? "Пополнено" : "Оплачено"}<small>{p.kind === "topup" ? p.text!.replace(/^пополнено: /, "") : by(p.actor, p.source)}</small></span>{p.amount && <span className="num">{p.amount}</span>}</div>
          ))}
          {!c.payments.length && <p className="p-none">{only ? "Пополнений пока не было." : "Оплат ещё не отмечали."}</p>}
        </section>
        {reg.incoming.map((b) => ({ b, xs: c.back[String(b.field_id)] || [] })).filter((y) => y.xs.length).map(({ b, xs }) => (
          <section key={b.field_id} className="p-sec"><div className="p-sh"><h2>{b.registry}</h2><span className="c">{xs.length}</span></div><div className="p-chips">{xs.map((y) => <Link key={y.id} className="chip" to={`/r/${b.registry_id}?rec=${y.id}`}>{y.title}</Link>)}</div></section>
        ))}
        {c.history.length > 0 && (
          <section className="p-sec full"><Fold title="История изменений">
            {c.history.map((h, i) => <div key={h.group_id + i} className={"p-hist" + (h.undone ? " gone" : "")}><time>{when(h.at, today)}</time><span className="p-x"><span>{h.actor === "me" ? "" : `${h.actor === "system" && h.source === "api" ? "Скрипт" : ACTOR_RU[h.actor]}: `}{h.summary}</span></span></div>)}
          </Fold></section>
        )}
      </main>
      <div className="p-foot">{only ? <>{act}{fill || hermes}</> : <><button className="btn teal grow" onClick={() => void paid(id)}>Оплачено сегодня</button>{hermes}</>}</div>

      {open === "more" && (
        <Sheet title={c.title} onClose={shut}>
          {li("pencil", "Название и описание", () => setOpen("edit"))}
          {only && li("card", "Сумма, дата и напоминание", () => setOpen("pay"))}
          {x ? !only && li("pulse", ask, () => setOpen("follow")) : li("pulse", "Следить за балансом", () => setOpen("follow"))}
          {li("trash", "Удалить запись", () => void del(), true)}
        </Sheet>
      )}
      {open === "pay" && <PaySheet reg={reg} card={c} onClose={shut} />}
      {open === "edit" && <EditSheet reg={reg} card={c} onClose={shut} />}
      {open === "follow" && <FollowSheet card={c} onClose={shut} />}
    </>
  );
}

/** Значение своего поля: список — цветом, ссылки — ссылками. */
function Val({ f, c, today }: { f: RegField; c: RecordCard; today: string }) {
  const v = c.data[String(f.id)], text = show(f, v, c.titles, today);
  if (f.kind === "status") return <span className={CHIP[colorOf(f, v)!]}>{text}</span>;
  if (f.kind === "ref") return <Link to={`/r/${f.opts.registry_id}?rec=${v}`}>{text}</Link>;
  if (f.kind === "url" && /^https?:\/\//i.test(String(v))) return <a href={String(v)} target="_blank" rel="noreferrer noopener">{text}</a>;
  if (f.kind === "tasklink") { const o = v as { task?: number; chain?: number }; return <Link to={o.task ? `/task/${o.task}` : `/chains/${o.chain}`}>{text}</Link>; }
  return <>{text}</>;
}

// ---------- шторки ----------

/** «Новая оплата» и «Сумма, дата и напоминание». onDone — после добавления, watch — просили следить за балансом. */
function PaySheet({ reg, card, onClose, onDone }: { reg: Registry; card?: RecordCard; onClose: () => void; onDone?: (c: RecordCard, watch: boolean) => void }) {
  const ui = useUi();
  const { title, mf, rf } = payFields(reg);
  const r: Reminder = remOf(card?.data[String(rf.id)]) || { date: null, repeat: rf.opts.repeat || "month", remind: rf.opts.remind ?? reg.pay!.remind_default ?? 0, task: true };
  const was = mf ? card?.data[String(mf.id)] : null;
  const [name, setName] = useState("");
  const [sum, setSum] = useState(was == null ? "" : numStr(was));
  const [date, setDate] = useState(r.date);
  const [rep, setRep] = useState<Repeat>(r.repeat);
  const [remind, setRemind] = useState(r.remind);
  const [task, setTask] = useState(r.task);
  const [watch, setWatch] = useState(false);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const near = [...new Set([0, 1, 2, 7, remind])].sort((a, b) => a - b);
  const save = async () => {
    setBusy(true);
    const values: Record<string, unknown> = { [rf.id]: { date, repeat: rep, remind, task } };
    if (mf) values[mf.id] = sum.trim();
    if (!card) values[title.id] = name.trim();
    try {
      const c = card ? await api.patchRecord(card.id, values) : await api.createRecord(reg.id, values);
      ui.toast(card ? "Сохранено" : `Добавлено: «${c.title}»`, { undoLast: true });
      onClose();
      onDone?.(c, watch);
    } catch (e) { ui.fail(e); setBusy(false); }
  };
  return (
    <Sheet title={card ? card.title : "Новая оплата"} sub={card ? `после «Оплачено» ${SHIFT[rep]}` : undefined} onClose={onClose}>
      <div className="p-pad">
        {!card && <label className="field">{title.name}<Grow className="inp" rows={1} autoFocus value={name} placeholder="Например: VPS" onChange={(e) => setName(e.target.value.replace(/\n/g, " "))} /></label>}
        <div className="p-f2">
          {mf && <label className="field">{mf.name}, ₽<input className="inp num" inputMode="decimal" autoComplete="off" value={sum} placeholder="1 290" onChange={(e) => setSum(e.target.value)} /></label>}
          <Choice<Repeat> label="Период" value={rep} onPick={setRep} items={(Object.keys(EVERY) as Repeat[]).map((v) => ({ v, label: EVERY[v] }))} />
        </div>
        <div className="field"><label htmlFor="pay-day">{rf.name}</label><DateField id="pay-day" label={rf.name} empty="без даты" value={date} onPick={setDate} /></div>
        <div className="field"><span id="pay-rem">Задача и напоминание</span>
          <div className="p-chips" role="group" aria-labelledby="pay-rem">
            {near.map((n) => <button key={n} type="button" className={"chip" + (n === remind ? " sel" : " plain")} aria-pressed={n === remind} onClick={() => setRemind(n)}>{remindRu(n)}</button>)}
            <button type="button" className="chip plain" aria-haspopup="dialog" onClick={() => setOther(true)}>другой срок</button>
          </div></div>
        <Toggle label="Ставить задачу «Оплатить»" note={card ? "в «Мой день»" : "в «Мой день», за выбранный срок"} on={task} onFlip={() => setTask(!task)} />
        {!card && reg.opts.system === "payments" && <Toggle label="Следить за балансом" note="ключ и порог — после сохранения" on={watch} onFlip={() => setWatch(!watch)} />}
        <button className="btn pri wide p-go" disabled={busy || (!card && !name.trim())} onClick={() => void save()}>{card ? "Сохранить" : "Добавить"}</button>
      </div>
      {other && <PickSheet title="Задача и напоминание" items={REMIND.map((v) => ({ v, label: remindRu(v) }))} value={remind} onPick={setRemind} onClose={() => setOther(false)} />}
    </Sheet>
  );
}

/** «Название и описание» и свои поля реестра: всё, кроме суммы, даты и баланса. */
function EditSheet({ reg, card, onClose }: { reg: Registry; card: RecordCard; onClose: () => void }) {
  const ui = useUi();
  const { mf, rf } = payFields(reg);
  const fields = reg.fields.filter((f) => f !== mf && f !== rf && !f.opts.sys && !f.opts.auto);
  const was = (f: RegField) => draftOf(f, card.data[String(f.id)], card.titles);
  const [d, setD] = useState<Record<number, Draft>>(() => Object.fromEntries(fields.map((f) => [f.id, was(f)])));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const values = Object.fromEntries(fields.filter((f) => d[f.id] !== was(f)).map((f) => [f.id, valueOf(f, d[f.id])]));
    if (!Object.keys(values).length) { onClose(); return; }
    setBusy(true);
    try { await api.patchRecord(card.id, values); ui.toast("Сохранено", { undoLast: true }); onClose(); } catch (e) { ui.fail(e); setBusy(false); }
  };
  return (
    <Sheet title="Название и описание" sub={card.title} onClose={onClose}>
      <div className="p-pad">
        {fields.map((f) => <div key={f.id} className="field"><label htmlFor={`pe-${f.id}`}>{f.name}</label><FieldInput id={`pe-${f.id}`} f={f} value={d[f.id]} onChange={(v) => setD({ ...d, [f.id]: v })} onEnter={() => void save()} onEscape={onClose} /></div>)}
        <button className="btn pri wide p-go" disabled={busy || !String(d[reg.fields[0].id]).trim()} onClick={() => void save()}>Сохранить</button>
      </div>
    </Sheet>
  );
}

/** «Следить за балансом»: подключение, ключ, порог, где пополнить. */
function FollowSheet({ card, onClose }: { card: RecordCard; onClose: () => void }) {
  const cur = card.balance || undefined;
  const { d, f, set, pick, custom, manual, busy, save, dropKey, unfollow, keyHint } = useFollow(card, cur, onClose);
  const unit = (custom || manual ? f.unit.trim() : cur?.provider === f.provider ? cur.unit : d?.providers.find((p) => p.key === f.provider)?.unit) || "";
  const inp = (k: Parameters<typeof set>[0], label: string, p: { ph?: string; num?: boolean } = {}) => (
    <label className="field">{label}<input className={"inp" + (p.num ? " num" : "")} inputMode={p.num ? "decimal" : undefined} autoComplete="off" autoCapitalize="none" spellCheck={false} value={f[k]} placeholder={p.ph} onChange={set(k)} /></label>
  );
  return (
    <Sheet title={cur ? (manual ? "Баланс и порог" : "Ключ и подключение") : "Следить за балансом"} sub={`${card.title}${manual ? "" : ", раз в час"}`} onClose={onClose}>
      {!d ? <div className="p-wait s" aria-busy="true" /> : (
        <div className="p-pad">
          {!d.available && !manual && <p className="p-note red">На этом Task Hub не задан ключ шифрования, ключ сервиса сохранить нельзя. «Вручную» работает.</p>}
          <Choice label="Подключение" value={f.provider} onPick={pick} items={d.providers.map((p) => ({ v: p.key, label: OPT_RU[p.key] || p.ru }))} />
          {custom && <>
            {inp("url", "Адрес проверки баланса", { ph: "https://api.example.com/v1/balance" })}
            <div className="p-f2">{inp("header", "Заголовок")}{inp("prefix", "Перед ключом")}</div>
            <div className="p-f2">{inp("path", "Поле ответа", { ph: "balance" })}{inp("unit", "Единица", { ph: "₽, $, кредиты" })}</div>
          </>}
          {manual ? <div className="p-f2">{inp("balance", "Баланс сейчас", { num: true })}{inp("unit", "Единица", { ph: "₽, $, кредиты" })}</div>
            : <label className="field">Ключ API<input className="inp" type="password" autoComplete="off" spellCheck={false} value={f.key} placeholder={keyHint || "вставьте ключ"} onChange={set("key")} /><small>{custom ? "Хранится зашифрованным, уходит только по адресу проверки. Гермес его не видит" : "Хранится зашифрованным, Гермес его не видит"}</small></label>}
          <div className="p-f2">{inp("threshold", `Порог${unit ? `, ${unit}` : ""}`, { num: true, ph: "не задан" })}{inp("days_threshold", "Порог, дней", { num: true, ph: "не задан" })}</div>
          {inp("topup", "Где пополнить", { ph: "https://…" })}
          {manual && <p className="p-foothint">Через 30 дней без обновления — «давно не обновляли». Баланс и порог видит Гермес.</p>}
          <button className="btn pri wide p-go" disabled={busy} onClick={() => void save()}>{busy ? "Сохраняю…" : !manual && f.key.trim() ? "Сохранить и проверить" : "Сохранить"}</button>
          {cur && <div className="p-btns eq p-gap2">{cur.key_set && <button className="btn" onClick={() => void dropKey()}>Удалить ключ</button>}<button className="btn danger" onClick={() => void unfollow()}>Не следить</button></div>}
        </div>
      )}
    </Sheet>
  );
}
