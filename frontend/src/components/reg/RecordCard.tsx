// Карточка записи справа: значения, «Изменить», у оплат — «Оплачено сегодня» и история оплат (с пополнениями
// баланса), блок «Баланс» или «Следить за балансом», история изменений, задачи и записи, которые ссылаются на эту.
// Режим «new» — новая запись.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type RecordCard as Card, type Registry, type Reminder, type Repeat } from "../../api";
import { CHIP, colorOf, dayRu, isRem, leftWords, REMIND, remindRu, REPEAT_RU, show } from "../../reg";
import { useHold } from "../../live";
import { BalanceBlock, bmoney, FollowPanel } from "../Balances";
import { ACTOR_RU, hm, localDay, shortDay } from "../../util";
import { Icon } from "../Icon";
import { Empty, useData, useUi } from "../ui";
import { draftOf, FieldInput, valueOf, type Draft } from "./FieldInput";


function Lock({ children }: { children: React.ReactNode }) {
  return <div className="safe"><Icon n="lock" />{children}</div>;
}

export function when(ts: string, today: string) {
  const d = localDay(ts);
  return d === today ? hm(ts) : shortDay(d);
}

export const by = (actor: string, source: string) => actor === "hermes" ? (source === "telegram" ? "отметил Гермес из Telegram" : "отметил Гермес")
  : actor === "system" ? (source === "api" ? "отметил скрипт" : "по задаче «Оплатить»") : "отмечено вручную";

/** Блок оплаты: сумма, период, дата, «задача и напоминание за», задача в «Мой день», «Оплачено сегодня». */
function PayBlock({ reg, card, today }: { reg: Registry; card: Card; today: string }) {
  const ui = useUi();
  const money_f = reg.fields.find((f) => f.id === reg.pay!.money);
  const rem_f = reg.fields.find((f) => f.id === reg.pay!.reminder)!;
  const cur = card.data[String(rem_f.id)];
  const r: Reminder = isRem(cur) ? cur : { date: null, repeat: rem_f.opts.repeat || "month", remind: rem_f.opts.remind ?? reg.pay!.remind_default ?? 0, task: true };
  const [sum, setSum] = useState(money_f ? draftOf(money_f, card.data[String(money_f.id)], {}) : "");
  const [date, setDate] = useState(draftOf(rem_f, cur, {}));
  const [rep, setRep] = useState<Repeat>(r.repeat);
  const [remind, setRemind] = useState(r.remind);
  const [task, setTask] = useState(r.task);
  useEffect(() => {
    setSum(money_f ? draftOf(money_f, card.data[String(money_f.id)], {}) : "");
    setDate(draftOf(rem_f, cur, {}));
    setRep(r.repeat); setRemind(r.remind); setTask(r.task);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card]);
  const dirty = (money_f && sum !== draftOf(money_f, card.data[String(money_f.id)], {})) || date !== draftOf(rem_f, cur, {})
    || rep !== r.repeat || remind !== r.remind || task !== r.task;
  useHold(!!dirty);
  const save = async () => {
    const values: Record<string, unknown> = { [rem_f.id]: { date: String(date).trim() || null, repeat: rep, remind, task } };
    if (money_f) values[money_f.id] = String(sum).trim();
    try { await api.patchRecord(card.id, values); ui.toast("Сохранено"); } catch (e) { ui.fail(e); }
  };
  const paid = async () => {
    try {
      if (dirty) await save();
      const c = await api.paid(card.id);
      const nd = (c.data[String(rem_f.id)] as Reminder | undefined)?.date;
      ui.toast(nd ? `Оплачено. Следующий платёж — ${dayRu(nd, today)}` : "Оплачено", { undoLast: true });
    } catch (e) { ui.fail(e); }
  };
  return (
    <section className="panel"><div className="pb payf">
      <div className="fg">
        {money_f && <div className="field"><label htmlFor="pf-sum">Сумма</label>
          <FieldInput id="pf-sum" f={money_f} value={sum} onChange={setSum} onEnter={save} /></div>}
        <div className="field"><label htmlFor="pf-rep">Период</label>
          <select id="pf-rep" className="inp" value={rep} onChange={(e) => setRep(e.target.value as Repeat)}>
            {(Object.keys(REPEAT_RU) as Repeat[]).map((k) => <option key={k} value={k}>{REPEAT_RU[k]}</option>)}
          </select></div>
        <div className="field"><label htmlFor="pf-date">{rem_f.name}</label>
          <FieldInput id="pf-date" f={rem_f} value={date} onChange={setDate} onEnter={save} /></div>
        <div className="field"><label htmlFor="pf-rem">Задача и напоминание</label>
          <select id="pf-rem" className="inp" value={remind} onChange={(e) => setRemind(+e.target.value)}>
            {(REMIND.includes(remind) ? REMIND : [...REMIND, remind].sort((a, b) => a - b)).map((n) => <option key={n} value={n}>{remindRu(n)}</option>)}
          </select></div>
      </div>
      <label className="rowtg"><span>Ставить задачу «Оплатить» в «Мой день»</span>
        <button type="button" className={"tog" + (task ? " on" : "")} role="switch" aria-checked={task} onClick={() => setTask(!task)} /></label>
      <p className="muted sm">{rep === "none" ? "После «Оплачено» дата очистится." : `После «Оплачено» дата сдвинется на ${REPEAT_RU[rep]}.`}
        {" "}{remind === 0 ? "В день платежа" : `За ${remindRu(remind).slice(3)} до платежа`}{task ? " — задача «Оплатить» в «Мой день»," : ""} строка в дайджесте и сообщение в Telegram{remind > 0 ? "; не оплачено к дню платежа — ещё одно сообщение" : ""}.</p>
      <div className="row-btns">
        <button className="btn teal" onClick={paid}>Оплачено сегодня</button>
        <button className="btn" disabled={!dirty} onClick={save}>Сохранить</button>
      </div>
    </div></section>
  );
}

function Values({ reg, card, today, editing, withPay, onDone }: {
  reg: Registry; card: Card | null; today: string; editing: boolean; withPay: boolean; onDone: (id?: number) => void;
}) {
  const ui = useUi();
  // поля баланса показывает блок «Баланс»; сумму и дату — блок оплаты (у сервиса только с балансом его нет — тогда здесь)
  const own = reg.fields.filter((f) => !f.opts.sys);
  const fields = own.filter((f) => withPay || (!(reg.pay && f.id === reg.pay.reminder) && !(reg.pay && f.id === reg.pay.money && card)));
  const init = () => Object.fromEntries(reg.fields.map((f) => [f.id, draftOf(f, card?.data[String(f.id)], card?.titles || {})]));
  const [d, setD] = useState<Record<number, Draft>>(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setD(init()), [card, editing]);
  useHold(editing);
  const save = async () => {
    const values: Record<string, unknown> = {};
    for (const f of reg.fields) {
      if (f.opts.auto) continue;
      const was = draftOf(f, card?.data[String(f.id)], card?.titles || {});
      if (JSON.stringify(was) !== JSON.stringify(d[f.id])) values[f.id] = valueOf(f, d[f.id]);
    }
    try {
      if (!card) { const c = await api.createRecord(reg.id, values); ui.toast(`Добавлено: «${c.title}»`, { undoLast: true }); onDone(c.id); return; }
      if (Object.keys(values).length) await api.patchRecord(card.id, values);
      onDone(card.id);
    } catch (e) { ui.fail(e); }
  };
  if (editing) {
    return (
      <section className="panel"><div className="pb edf">
        {(card ? fields : own).filter((f) => !f.opts.auto).map((f) => (
          <div className="field" key={f.id}>
            <label htmlFor={`rf-${f.id}`}>{f.name}{f.required ? " *" : ""}</label>
            <FieldInput id={`rf-${f.id}`} f={f} value={d[f.id]} onChange={(v) => setD({ ...d, [f.id]: v })} onEnter={save}
              onEscape={() => onDone(card?.id)} autoFocus={f === reg.fields[0]} />
          </div>
        ))}
        <div className="row-btns">
          <button className="btn pri" onClick={save}>{card ? "Сохранить" : "Добавить"}</button>
          <button className="btn" onClick={() => onDone(card?.id)}>Отмена</button>
        </div>
      </div></section>
    );
  }
  if (!card) return null;
  return (
    <section className="panel"><div className="pb">
      <dl className="kv">
        {fields.map((f) => {
          const v = card.data[String(f.id)];
          const text = show(f, v, card.titles, today);
          let dd: React.ReactNode = text || <span className="muted">—</span>;
          if (text && f.kind === "status") dd = <span className={CHIP[colorOf(f, v)!]}>{text}</span>;
          if (text && f.kind === "ref") dd = <Link to={`/r/${f.opts.registry_id}?rec=${v}`}>{text}</Link>;
          if (text && f.kind === "url" && /^https?:\/\//i.test(String(v))) dd = <a href={String(v)} target="_blank" rel="noreferrer noopener">{text}</a>;
          if (text && f.kind === "tasklink") {
            const o = v as { task?: number; chain?: number };
            const ch = card.chains.find((c) => c.id === o.chain);
            dd = <><Link to={o.task ? `/task/${o.task}` : `/chains/${o.chain}`}>{text}</Link>{ch && <span className="muted">· {ch.done} из {ch.total}</span>}</>;
          }
          return <div className="kvr" key={f.id}><dt>{f.name}</dt><dd className={["number", "money", "date"].includes(f.kind) ? "num" : ""}>{dd}</dd></div>;
        })}
        <div className="kvr"><dt>Создана</dt><dd className="num">{when(card.created_at, today)}</dd></div>
      </dl>
    </div></section>
  );
}

export function RecordCardPanel({ reg, recId, today, onClose, onSel }: {
  reg: Registry; recId: number | "new" | null; today: string; onClose: () => void; onSel: (id: number | null) => void;
}) {
  const ui = useUi();
  const [card] = useData(() => (typeof recId === "number" ? api.record(recId) : Promise.resolve(null)), [recId]);
  const [editing, setEditing] = useState(false);
  useEffect(() => setEditing(recId === "new"), [recId]);
  if (recId === null) {
    return (
      <aside className="aside rcard" aria-label="Карточка записи">
        <div className="ah"><div><b>{reg.opts.empty?.card || "Карточка записи"}</b></div>
          <button className="btn sm ghost hcol" onClick={onClose} title="Скрыть карточку" aria-label="Скрыть карточку"><Icon n="fold" /></button></div>
        <div className="fill"><Empty sm icon={reg.pay ? "journal" : reg.icon === "users" || reg.icon === "globe" ? reg.icon : "list"} text={reg.opts.empty?.card_hint || `Выберите запись в таблице — здесь появятся все её поля, история${reg.pay ? ", оплаты" : ""} и связи.`} title="" /></div>
      </aside>
    );
  }
  if (recId !== "new" && (!card || card.id !== recId)) return <aside className="aside rcard" aria-label="Карточка записи"><div className="st" /></aside>;
  const c = recId === "new" ? null : card!;
  const sub = c ? reg.fields.filter((f) => f.opts.sub || f.kind === "tasklink").map((f) => show(f, c.data[String(f.id)], c.titles, today)).filter(Boolean)[0] : null;
  const rem = reg.pay && c ? c.data[String(reg.pay.reminder)] : null;
  const pays = reg.opts.system === "payments";
  // сервис только с балансом: ни суммы, ни даты платежа — блока оплаты нет, сумму и дату можно вписать через «Изменить»
  const balOnly = !!(c?.balance && !(isRem(rem) && rem.date) && !(reg.pay?.money && c.data[String(reg.pay.money)]));
  const back = c ? reg.incoming.map((b) => ({ b, xs: c.back[String(b.field_id)] || [] })).filter((x) => x.xs.length) : [];
  const tasks = c && (c.tasks.length > 0 || c.chains.length > 0) && (
    <section className="panel"><div className="ph"><b>Задачи</b><span className="muted">{c.tasks.length + c.chains.length}</span></div>
      <div className="pb tasks">
        {c.chains.map((ch) => (
          <Link key={`c${ch.id}`} className="trow" to={`/chains/${ch.id}`}><i className={"ic" + (ch.done === ch.total ? " done" : ch.done ? " prog" : "")} />
            <span className="t">{ch.name}</span><span className="chip">{ch.done}/{ch.total}</span></Link>))}
        {c.tasks.map((t) => (
          <Link key={t.id} className="trow" to={`/task/${t.id}`}><i className={"ic" + (t.state === "done" ? " done" : "")} />
            <span className="t">{t.title}</span>{t.day && <span className="chip">{shortDay(t.day)}</span>}</Link>))}
      </div></section>
  );
  const del = async () => {
    if (!c) return;
    try { await api.deleteRecords([c.id]); ui.toast(`Удалено: «${c.title}»`, { undoLast: true }); onSel(null); } catch (e) { ui.fail(e); }
  };
  return (
    <aside className="aside rcard" aria-label="Карточка записи">
      <div className="ah">
        <div className="tt"><b>{c ? c.title : `Новая запись`}</b>
          <span>{c ? (reg.pay && isRem(rem) && rem.date ? `платёж ${dayRu(rem.date, today)} · ${leftWords(rem.date, today)}`
            : c.balance ? `баланс ${bmoney(c.balance.balance, c.balance.unit)}${c.balance.state ? ` · ${c.balance.state}` : ""}` : sub || reg.name) : reg.name}</span></div>
        {c && !editing && <button className="btn sm r" onClick={() => setEditing(true)}>Изменить</button>}
        <button className="btn sm ghost hcol" onClick={onClose} title="Скрыть карточку" aria-label="Скрыть карточку"><Icon n="fold" /></button>
      </div>
      <div className="rside">
        {c && reg.pay && !editing && !balOnly && <PayBlock reg={reg} card={c} today={today} />}
        {c && pays && !editing && (c.balance ? <BalanceBlock key={c.id} card={c} today={today} /> : <FollowPanel key={c.id} card={c} />)}
        {pays && tasks}
        <Values reg={reg} card={c} today={today} editing={editing} withPay={balOnly && editing}
          onDone={(id) => { setEditing(false); if (id) onSel(id); else if (!c) onSel(null); }} />
        {c && reg.pay && (
          <section className="panel"><div className="ph"><b>История оплат</b>{c.payments.length > 0 && <span className="muted">{c.payments.length}</span>}</div>
            <div className="pb tight">{c.payments.length ? (
              <table className="phist"><tbody>{c.payments.map((p, i) => (
                <tr key={p.group_id || `${p.at}-${i}`}><td className="num">{p.for ? shortDay(p.for) : when(p.at, today)}</td><td>{p.kind === "topup" ? p.text : by(p.actor, p.source)}</td>
                  <td className={"r num" + (p.kind === "topup" ? " up" : "")}>{p.amount || ""}</td></tr>))}</tbody></table>
            ) : <p className="muted sm">{c.balance ? "Оплат и пополнений ещё не было." : "Оплат ещё не отмечали."}</p>}</div></section>
        )}
        {back.map(({ b, xs }) => (
          <section className="panel" key={b.field_id}><div className="ph"><b>{b.registry}</b><span className="muted">{xs.length} · поле «{b.name}»</span></div>
            <div className="pb links">{xs.map((x) => <Link key={x.id} className="chip" to={`/r/${b.registry_id}?rec=${x.id}`}>{x.title}</Link>)}</div></section>
        ))}
        {!pays && tasks}
        {c && c.history.length > 0 && (
          <section className="panel"><div className="ph"><b>История</b></div><div className="pb">
            <ul className="tl2">{c.history.slice(0, 8).map((h, i) => (
              <li key={h.group_id + i} className={h.undone ? "gone" : ""}><time className="num">{when(h.at, today)}</time>
                <span>{h.actor !== "me" ? `${ACTOR_RU[h.actor] === "Расписание" && h.source === "api" ? "Скрипт" : ACTOR_RU[h.actor]}: ` : ""}{h.summary}</span></li>))}
            </ul></div></section>
        )}
        {c && reg.opts.card_note && <Lock>{reg.opts.card_note.replace("{title}", c.title)}</Lock>}
        {c && editing && <button className="btn danger sm" onClick={del}>Удалить запись</button>}
      </div>
    </aside>
  );
}
