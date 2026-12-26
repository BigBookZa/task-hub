// Баланс сервиса в «Оплатах» (1.8.2): блок «Баланс» в карточке записи, «Следить за балансом» и форма подключения,
// ячейка «Баланс» в списке и вид «Балансы». Ключ только вводится: Task Hub обратно его не отдаёт — видно «задан» и
// последние 4 знака. Порог, «Порог, дней», «Где пополнить» — значения записи, их видит Гермес.
import { useState } from "react";
import { api, type BalanceBody, type BalanceService, type Provider, type RecordCard } from "../api";
import { plural } from "../util";
import { Icon } from "./Icon";
import { useData, useUi } from "./ui";

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const nf2 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** «312 ₽», «$38,20», «4 860 кр.»; null — «—». */
export function bmoney(v: number | null | undefined, unit: string): string {
  if (v == null) return "—";
  if (unit === "$") return "$" + (Number.isInteger(v) ? nf.format(v) : nf2.format(v));
  if (unit === "кредиты") return `${nf.format(v)}\u00a0кр.`;
  return `${nf.format(v)}${unit ? "\u00a0" + unit : ""}`;
}
export const days = (n: number) => `${n} ${plural(n, "день", "дня", "дней")}`;
export const CHIPC: Record<string, string> = { "в норме": "teal", "ниже порога": "red", "ошибка проверки": "red", "нет ключа": "", "давно не обновляли": "amb" };
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/\s/g, "").replace(",", ".")));
export const canCheck = (x: BalanceService) => x.provider !== "manual" && x.key_set;

/** «сегодня, 08:00» / «23.12, 08:00» из «24.12.2026 08:00»; коротко — «в 08:00» / «23.12». */
export function checkedRu(s: string | null, today: string, short = false): string | null {
  if (!s) return null;
  const [d, t] = s.split(" ");
  const iso = d ? `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : "";
  if (iso === today) return short ? `в ${t}` : `сегодня, ${t}`;
  return short ? d.slice(0, 5) : `${d.slice(0, 5)}, ${t}`;
}

/** Подпись под балансом в списке «Все»: почему красное или сколько хватит. */
export function balSub(x: BalanceService): { text: string; err?: boolean } {
  if (x.state === "ошибка проверки") return { text: "ошибка проверки", err: true };
  if (x.state === "нет ключа") return { text: "ключ не задан" };
  if (x.state === "давно не обновляли") return { text: "давно не обновляли" };
  if (x.low) return { text: x.threshold != null && x.balance != null && x.balance < x.threshold ? `ниже ${bmoney(x.threshold, x.unit)}` : `хватит на ≈ ${days(x.days_left ?? 0)}` };
  if (x.approx) return { text: `${x.approx}${x.threshold != null ? ` · порог ${nf.format(x.threshold)}` : ""}` };
  if (x.days_left != null) return { text: `хватит на ≈ ${days(x.days_left)}` };
  if (x.threshold != null) return { text: `порог ${bmoney(x.threshold, x.unit)}` };
  return { text: x.provider_ru };
}

/** Ячейка «Баланс» в списке «Оплат». */
export function BalCell({ x }: { x?: BalanceService }) {
  if (!x) return <span className="dash">—</span>;
  const s = balSub(x);
  return <span className={"bl" + (x.low ? " low" : "") + (s.err ? " err" : "")}><b>{bmoney(x.balance, x.unit)}</b><small>{s.text}</small></span>;
}

/** «Проверить» в строке и «Проверить сейчас» в карточке: запрос к сервису сейчас. */
export function CheckBtn({ x, teal }: { x: BalanceService; teal?: boolean }) {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  if (!canCheck(x)) return null;
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.balanceCheck(x.record_id);
      ui.toast(r.error ? `«${r.name}»: ${r.error}` : `«${r.name}»: ${bmoney(r.balance, r.unit)}`);
    } catch (e) { ui.fail(e); }
    setBusy(false);
  };
  return <button className={"btn sm" + (teal ? " teal" : "")} disabled={busy} onClick={(e) => { e.stopPropagation(); void go(); }}>{busy ? "Проверяю…" : teal ? "Проверить сейчас" : "Проверить"}</button>;
}

/** Вид «Балансы» в «Оплатах»: сервис, баланс, порог, хватит на, состояние. */
export function BalanceRows({ items, sel, onSel, today, initials }: {
  items: (BalanceService & { title: string })[]; sel: number | null; onSel: (id: number) => void; today: string; initials: (s: string) => string;
}) {
  return (<>
    <div className="svc b hd"><span /><span>Сервис</span><span className="r">Баланс</span><span className="r">Порог</span><span className="r">Хватит на</span><span>Состояние</span><span /></div>
    <div className="list-w">
      {items.map((x) => {
        const ch = checkedRu(x.checked, today, true);
        return (
          <div key={x.record_id} className={"svc b" + (sel === x.record_id ? " sel" : "")} data-id={x.record_id} onClick={() => onSel(x.record_id)}>
            <span className="lg">{initials(x.title)}</span>
            <span className="n"><b>{x.title}</b><small>{x.error ? `ошибка: ${x.error}` : ch ? `проверено ${ch}` : x.provider === "manual" ? "вписываете сами" : "ещё не проверяли"}</small></span>
            <span className={"r num" + (x.low ? " low-v" : "")}>{bmoney(x.balance, x.unit)}</span>
            <span className="r num">{x.threshold != null ? bmoney(x.threshold, x.unit) : <span className="dash">—</span>}</span>
            <span className="r num">{x.days_left != null ? `≈ ${x.days_left} дн.` : <span className="dash">—</span>}</span>
            <span>{x.state && <span className={"chip " + (CHIPC[x.state] ?? "")}>{x.state}</span>}</span>
            <span className="r"><CheckBtn x={x} /></span>
          </div>
        );
      })}
    </div>
  </>);
}

/** Столбики последних 14 показаний; ниже порога — красные. */
export function Spark({ items, threshold }: { items: { at: string; value: number }[]; threshold: number | null }) {
  const pts = [...items].reverse().slice(-14);
  if (pts.length < 2) return null;
  const max = Math.max(...pts.map((p) => p.value), threshold ?? 0) || 1;
  return (
    <div className="spark" aria-label={`Баланс за последние ${pts.length} проверок`}>
      {pts.map((p) => <i key={p.at} className={threshold != null && p.value < threshold ? "l" : ""} style={{ height: `${Math.max(4, (p.value / max) * 100)}%` }} title={nf.format(p.value)} />)}
    </div>
  );
}

/** Блок «Баланс» в карточке записи «Оплат» со «Следить за балансом». */
export function BalanceBlock({ card, today }: { card: RecordCard; today: string }) {
  const [edit, setEdit] = useState(false);
  const x = card.balance!;
  if (edit) return <FollowForm card={card} cur={x} onDone={() => setEdit(false)} />;
  const ch = checkedRu(x.checked, today);
  const meta = [ch && `проверено ${ch}`, x.days_left != null && `хватит на ≈ ${days(x.days_left)}`,
    x.budget != null && `бюджет ключа ${bmoney(x.budget, x.unit)}`, x.approx && `${x.approx} (200 кредитов за $1, неофициально)`,
    x.provider !== "manual" && (x.key_set ? `ключ …${x.key_hint}` : "ключ не задан")].filter(Boolean).join(" · ");
  return (
    <section className="panel" aria-label="Баланс"><div className="ph"><b>Баланс</b><span className="muted">{x.provider === "manual" ? "вписываете сами" : `${x.provider_ru} · раз в час`}</span></div>
      <div className="pb balb">
        <div className="balv"><b className={"num" + (x.low ? " low" : "")}>{bmoney(x.balance, x.unit)}</b>{x.state && <span className={"chip " + (CHIPC[x.state] ?? "")}>{x.state}</span>}</div>
        {meta && <div className="meta">{meta}</div>}
        {x.error && <p className="err sm">Ошибка проверки: {x.error}</p>}
        <Spark items={x.readings} threshold={x.threshold} />
        <div className="kv2"><div><small>Порог</small><b>{x.threshold != null ? bmoney(x.threshold, x.unit) : <span className="muted">не задан</span>}</b></div>
          <div><small>Порог, дней</small><b>{x.days_threshold != null ? nf.format(x.days_threshold) : <span className="muted">не задан</span>}</b></div></div>
        <div className="btns">
          <CheckBtn x={x} teal />
          <button className="btn sm" onClick={() => setEdit(true)}>{x.provider === "manual" ? "Баланс и порог" : "Ключ и подключение"}</button>
          {x.topup && /^https?:\/\//i.test(x.topup) && <a className="lnk" href={x.topup} target="_blank" rel="noreferrer noopener">Пополнить ↗</a>}
        </div>
      </div>
    </section>
  );
}

/** Карточка записи без баланса: «Баланс на счёте» → «Следить за балансом». */
export function FollowPanel({ card }: { card: RecordCard }) {
  const [open, setOpen] = useState(false);
  if (open) return <FollowForm card={card} onDone={() => setOpen(false)} />;
  return (
    <section className="panel"><div className="pb follow">
      <span className="ico2"><Icon n="pulse" /></span>
      <div><b>Баланс на счёте</b><p>Если у сервиса есть баланс, Task Hub будет проверять его раз в час и поставит задачу «Пополнить», когда он станет ниже порога.</p>
        <button className="btn sm" onClick={() => setOpen(true)}>Следить за балансом</button></div>
    </div></section>
  );
}

type Form = { provider: Provider; key: string; url: string; header: string; prefix: string; path: string; unit: string;
  threshold: string; days_threshold: string; topup: string; balance: string };
export const OPT_RU: Record<Provider, string> = { aitunnel: "AITUNNEL — баланс в ₽", kie: "KIE — баланс в кредитах", elysium: "ElysiumAI — баланс в $",
  custom: "Свой сервис — по адресу проверки", manual: "Вручную — баланс вписываете сами" };
const str = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));

/** Поля «Следить за балансом» и сохранение — общие для карточки на компьютере и шторки на телефоне. */
export function useFollow(card: RecordCard, cur: BalanceService | undefined, onDone: () => void) {
  const ui = useUi();
  const [d] = useData(api.balances);
  const [f, setF] = useState<Form>(() => ({ provider: cur?.provider || "aitunnel", key: "", url: cur?.url || "", header: cur?.header || "Authorization",
    prefix: cur?.prefix ?? "Bearer ", path: cur?.path || "balance", unit: cur?.unit || "", threshold: str(cur?.threshold),
    days_threshold: str(cur?.days_threshold), topup: cur?.topup || "", balance: str(cur?.balance) }));
  const [busy, setBusy] = useState(false);
  const prov = d?.providers.find((p) => p.key === f.provider);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const pick = (p: Provider) => {
    const np = d!.providers.find((x) => x.key === p)!;
    const oldTop = prov?.topup || "";
    setF({ ...f, provider: p, unit: cur && cur.provider === p ? cur.unit : np.unit, topup: !f.topup || f.topup === oldTop ? np.topup || "" : f.topup });
  };
  const custom = f.provider === "custom", manual = f.provider === "manual";
  const save = async () => {
    setBusy(true);
    // пустой порог у включённого слежения — «убрать порог» (""), у нового — не передавать
    const thr = (s: string) => (s.trim() === "" ? (cur ? ("" as unknown as null) : undefined) : num(s));
    const b: BalanceBody = { provider: f.provider, topup: f.topup.trim() };
    const t1 = thr(f.threshold), t2 = thr(f.days_threshold);
    if (t1 !== undefined) b.threshold = t1;
    if (t2 !== undefined) b.days_threshold = t2;
    if (custom || manual) b.unit = f.unit.trim();
    if (custom) Object.assign(b, { url: f.url.trim(), header: f.header, prefix: f.prefix, path: f.path.trim() });
    if (manual && f.balance.trim() !== "") b.balance = num(f.balance);
    if (!manual && f.key.trim()) b.key = f.key.trim();
    try {
      const r = await api.balanceFollow(card.id, b);
      ui.toast(r.error ? `Сохранено, но проверка не прошла: ${r.error}` : r.balance != null ? `«${r.name}»: ${bmoney(r.balance, r.unit)}` : `«${r.name}»: слежу за балансом`);
      onDone();
    } catch (e) { ui.fail(e); }
    setBusy(false);
  };
  const dropKey = async () => {
    try { await api.balanceKeyDelete(card.id); ui.toast(`Ключ «${card.title}» удалён`); onDone(); } catch (e) { ui.fail(e); }
  };
  const unfollow = async () => {
    try { await api.balanceUnfollow(card.id); ui.toast(`«${card.title}»: баланс больше не проверяется`, { undoLast: true }); onDone(); } catch (e) { ui.fail(e); }
  };
  const safe = manual ? "Баланс вписываете сами — здесь или полем «Баланс». Через 30 дней без обновления — «давно не обновляли». Гермес видит баланс и порог."
    : `Ключ хранится зашифрованным и уходит только ${custom ? "по адресу проверки" : `в ${prov?.ru}`}. Гермес видит баланс и порог, ключ — нет.`;
  const keyHint = cur?.key_set && cur.provider === f.provider ? `задан …${cur.key_hint} — пусто, чтобы не менять` : "";
  return { d, f, set, pick, custom, manual, busy, save, dropKey, unfollow, safe, keyHint };
}

/** «Следить за балансом»: подключение, ключ, порог, «Где пополнить». С ключом — сохранить и сразу проверить. */
export function FollowForm({ card, cur, onDone }: { card: RecordCard; cur?: BalanceService; onDone: () => void }) {
  const { d, f, set, pick, custom, manual, busy, save, dropKey, unfollow, safe, keyHint } = useFollow(card, cur, onDone);
  if (!d) return <section className="panel" aria-label="Следить за балансом"><div className="pb"><div className="st" /></div></section>;
  return (
    <section className="panel" aria-label="Следить за балансом"><div className="ph"><b>{cur ? (manual ? "Баланс и порог" : "Ключ и подключение") : "Следить за балансом"}</b></div>
      <div className="pb balf">
        {!d.available && !manual && <p className="err sm">На этом Task Hub не задан ключ шифрования (TASKHUB_SECRET_KEY) — ключ сервиса сохранить нельзя. «Вручную» работает.</p>}
        <div className="field"><label htmlFor="bf-prov">Подключение</label>
          <select id="bf-prov" className="inp" value={f.provider} onChange={(e) => pick(e.target.value as Provider)}>
            {d.providers.map((p) => <option key={p.key} value={p.key}>{OPT_RU[p.key] || p.ru}</option>)}</select></div>
        {custom && <>
          <div className="field"><label htmlFor="bf-url">Адрес проверки баланса</label><input id="bf-url" className="inp" value={f.url} placeholder="https://api.example.com/v1/balance" onChange={set("url")} /></div>
          <div className="fg">
            <div className="field"><label htmlFor="bf-h">Заголовок</label><input id="bf-h" className="inp" value={f.header} onChange={set("header")} /></div>
            <div className="field"><label htmlFor="bf-pre">Перед ключом</label><input id="bf-pre" className="inp" value={f.prefix} onChange={set("prefix")} /></div>
            <div className="field"><label htmlFor="bf-path">Поле ответа</label><input id="bf-path" className="inp" value={f.path} placeholder="balance или data.balance" onChange={set("path")} /></div>
            <div className="field"><label htmlFor="bf-unit">Единица</label><input id="bf-unit" className="inp" value={f.unit} maxLength={20} placeholder="₽, $, кредиты" onChange={set("unit")} /></div>
          </div>
        </>}
        {!manual && <div className="field"><label htmlFor="bf-key">Ключ API</label>
          <input id="bf-key" className="inp" type="password" autoComplete="off" spellCheck={false} value={f.key}
            placeholder={keyHint || "вставьте ключ — он не будет виден после сохранения"} onChange={set("key")} /></div>}
        {manual && <div className="fg">
          <div className="field"><label htmlFor="bf-bal">Баланс сейчас</label><input id="bf-bal" className="inp num" inputMode="decimal" value={f.balance} onChange={set("balance")} /></div>
          <div className="field"><label htmlFor="bf-unit">Единица</label><input id="bf-unit" className="inp" value={f.unit} maxLength={20} placeholder="₽, $, кредиты" onChange={set("unit")} /></div>
        </div>}
        <div className="fg">
          <div className="field"><label htmlFor="bf-thr">Порог</label><input id="bf-thr" className="inp num" inputMode="decimal" value={f.threshold} placeholder="не задан" onChange={set("threshold")} /></div>
          <div className="field"><label htmlFor="bf-days">Порог, дней</label><input id="bf-days" className="inp num" inputMode="numeric" value={f.days_threshold} placeholder="не задан" onChange={set("days_threshold")} /></div>
        </div>
        <div className="field"><label htmlFor="bf-top">Где пополнить</label><input id="bf-top" className="inp" value={f.topup} placeholder="https://…" onChange={set("topup")} /></div>
        <div className="safe"><Icon n="lock" />{safe}</div>
        <div className="btns">
          <button className="btn sm pri" disabled={busy} onClick={save}>{!manual && f.key.trim() ? "Сохранить и проверить" : "Сохранить"}</button>
          <button className="btn sm" onClick={onDone}>Отмена</button>
          {cur?.key_set && <button className="btn sm ghost" onClick={dropKey}>Удалить ключ</button>}
          {cur && <button className="btn sm ghost danger lnk" onClick={unfollow}>Не следить</button>}
        </div>
      </div>
    </section>
  );
}
