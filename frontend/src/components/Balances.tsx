// «Настройки → Ключи сервисов» и блок «Баланс» в карточке записи реестра «Балансы». Ключ только вводится: Task Hub
// обратно его не отдаёт — видно «задан» и последние 4 знака. Порог, «Где пополнить» — поля реестра.
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, type BalanceBody, type BalanceOverview, type BalanceService, type Provider } from "../api";
import { hm, plural } from "../util";
import { useData, useUi } from "./ui";

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
export const money = (v: number | null | undefined, unit: string) => (v == null ? "—" : `${nf.format(v)}${unit ? " " + unit : ""}`);
const DOT: Record<string, string> = { "в норме": "var(--teal)", "ниже порога": "var(--amb)", "ошибка проверки": "var(--red)" };
const CHIPC: Record<string, string> = { "в норме": "teal", "ниже порога": "amb", "ошибка проверки": "red" };
const days = (n: number) => `${n} ${plural(n, "день", "дня", "дней")}`;
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/\s/g, "").replace(",", ".")));

function Row({ title, sub, children, dot }: { title: ReactNode; sub: ReactNode; children?: ReactNode; dot?: string }) {
  return (
    <div className="set"><div className="conn">{dot && <i className="dot" style={{ background: dot }} />}<div><b>{title}</b><small>{sub}</small></div></div>
      <div className="c">{children}</div></div>
  );
}

/** Части строки о сервисе: баланс, порог, «хватит на», когда проверено, ключ. */
export function parts(x: BalanceService): string[] {
  const p: string[] = [money(x.balance, x.unit) + (x.approx ? ` (${x.approx})` : "")];
  if (x.threshold != null) p.push(`порог ${money(x.threshold, x.unit)}`);
  if (x.days_left != null) p.push(`хватит на ≈ ${days(x.days_left)}`);
  if (x.checked) p.push(`проверено ${x.checked}`);
  if (x.provider !== "manual") p.push(x.key_set ? `ключ …${x.key_hint}` : "ключ не задан");
  return p;
}
/** Строка переносится только между частями, «ключ …wxyz» не рвётся. */
const Line = ({ x }: { x: BalanceService }) => <span className="bline">{[x.provider_ru, ...parts(x)].map((t, i) => <span key={i} className="bpart">{i ? " · " : ""}{t}</span>)}</span>;

type Form = { id: number | null; name: string; provider: Provider; key: string; url: string; header: string; prefix: string;
  path: string; unit: string; threshold: string; days_threshold: string; topup: string; balance: string };

function blank(d: BalanceOverview, provider: Provider = "aitunnel"): Form {
  const p = d.providers.find((x) => x.key === provider)!;
  return { id: null, name: provider === "custom" || provider === "manual" ? "" : p.ru, provider, key: "", url: "",
    header: "Authorization", prefix: "Bearer ", path: "balance", unit: p.unit, threshold: "", days_threshold: "",
    topup: p.topup || "", balance: "" };
}

function ServiceForm({ d, init, cur, onDone }: { d: BalanceOverview; init: Form; cur?: BalanceService; onDone: () => void }) {
  const ui = useUi();
  const [f, setF] = useState<Form>(init);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const pick = (provider: Provider) => setF(f.id === null ? { ...blank(d, provider), name: f.name && f.provider === provider ? f.name : blank(d, provider).name, key: f.key } : { ...f, provider });
  const custom = f.provider === "custom", manual = f.provider === "manual";
  const save = async () => {
    setBusy(true);
    const b: BalanceBody = { provider: f.provider };
    if (custom) Object.assign(b, { url: f.url.trim(), header: f.header, prefix: f.prefix, path: f.path.trim() });
    if (!manual && f.key.trim()) b.key = f.key.trim();
    try {
      let r: BalanceService;
      if (f.id === null) {
        Object.assign(b, { name: f.name.trim(), unit: f.unit.trim(), threshold: num(f.threshold), days_threshold: num(f.days_threshold), topup: f.topup.trim() });
        if (manual) b.balance = num(f.balance);
        r = await api.balanceCreate(b);
      } else r = await api.balancePatch(f.id, b);
      setF({ ...f, key: "" });
      ui.toast(r.error ? `Сохранено, но проверка не прошла: ${r.error}` : r.balance != null ? `«${r.name}»: ${money(r.balance, r.unit)}` : `Сохранено: «${r.name}»`);
      onDone();
    } catch (e) { ui.fail(e); }
    setBusy(false);
  };
  const dropKey = async () => {
    if (!cur) return;
    try { await api.balanceKeyDelete(cur.record_id); ui.toast(`Ключ «${cur.name}» удалён`); onDone(); } catch (e) { ui.fail(e); }
  };
  return (
    <div className="kform" aria-label={f.id === null ? "Новый сервис" : `Подключение «${cur?.name}»`}>
      {f.id === null && <label>Название<input className="inp" value={f.name} maxLength={100} placeholder="например, aitunnel" onChange={set("name")} /></label>}
      <label>Подключение<select className="inp" value={f.provider} onChange={(e) => pick(e.target.value as Provider)}>
        {d.providers.map((p) => <option key={p.key} value={p.key}>{p.key === "elysium" ? "ElysiumAI (elysiumai.net)" : p.ru}</option>)}</select></label>
      {custom && <>
        <label className="w2">Адрес проверки баланса<input className="inp" value={f.url} placeholder="https://api.example.com/v1/balance" onChange={set("url")} /></label>
        <label>Заголовок<input className="inp" value={f.header} onChange={set("header")} /></label>
        <label>Перед ключом<input className="inp" value={f.prefix} onChange={set("prefix")} /></label>
        <label>Поле ответа<input className="inp" value={f.path} placeholder="balance или data.balance" onChange={set("path")} /></label>
      </>}
      {!manual && (
        <label className={custom ? "" : "w2"}>Ключ API<input className="inp" type="password" autoComplete="off" spellCheck={false} value={f.key}
          placeholder={cur?.key_set ? `задан …${cur.key_hint} — пусто, чтобы не менять` : "вставьте ключ"} onChange={set("key")} /></label>
      )}
      {f.id === null && <>
        {(custom || manual) && <label>Единица<input className="inp" value={f.unit} maxLength={20} placeholder="₽, $, кредиты" onChange={set("unit")} /></label>}
        {manual && <label>Баланс сейчас<input className="inp num" inputMode="decimal" value={f.balance} onChange={set("balance")} /></label>}
        <label>Порог<input className="inp num" inputMode="decimal" value={f.threshold} placeholder={`ниже — задача «Пополнить»`} onChange={set("threshold")} /></label>
        <label>Порог, дней<input className="inp num" inputMode="numeric" value={f.days_threshold} placeholder="хватит меньше чем на" onChange={set("days_threshold")} /></label>
        <label className="w2">Где пополнить<input className="inp" value={f.topup} placeholder="https://…" onChange={set("topup")} /></label>
      </>}
      <p className="muted sm w2">{manual ? "Баланс вписываете сами в реестре «Балансы»; порог и задача работают так же. Через 30 дней без обновления — «давно не обновляли»."
        : "Ключ хранится зашифрованным и обратно не показывается — ни здесь, ни Гермесу. Проверка раз в час; ниже порога — задача «Пополнить» и сообщение в Telegram."}</p>
      <div className="row-btns w2">
        <button className="btn sm pri" disabled={busy || (f.id === null && !f.name.trim())} onClick={save}>
          {!manual && f.key.trim() ? "Сохранить и проверить" : "Сохранить"}</button>
        <button className="btn sm" onClick={onDone}>Отмена</button>
        {cur?.key_set && <button className="btn sm ghost danger" onClick={dropKey}>Удалить ключ</button>}
      </div>
    </div>
  );
}

/** Раздел «Ключи сервисов» в «Настройках». */
export function KeysSection() {
  const ui = useUi();
  const [d, reload] = useData(api.balances);
  const [open, setOpen] = useState<number | "new" | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  if (!d) return null;
  const done = () => { setOpen(null); reload(); };
  const check = async (x: BalanceService) => {
    setBusy(x.record_id);
    try {
      const r = await api.balanceCheck(x.record_id);
      ui.toast(r.error ? `«${r.name}»: ${r.error}` : `«${r.name}»: ${money(r.balance, r.unit)}`);
      reload();
    } catch (e) { ui.fail(e); }
    setBusy(null);
  };
  const edit = (x: BalanceService): Form => ({ ...blank(d, x.provider), id: x.record_id, name: x.name, url: x.url || "",
    header: x.header || "Authorization", prefix: x.prefix ?? "Bearer ", path: x.path || "balance" });
  return (
    <>
      {!d.available && (
        <div className="panel"><Row dot="var(--red)" title="Ключ шифрования не задан" sub="Task Hub не примет ключи сервисов, пока в его окружении нет TASKHUB_SECRET_KEY. На сервере его задаёт установка (server/install.sh)."><span className="chip red">ключи не принимаются</span></Row></div>
      )}
      <div className="panel" aria-label="Сервисы">
        {d.items.map((x) => (
          <div key={x.record_id}>
            <Row dot={DOT[x.state || ""] || "var(--line-2)"} title={<>{x.name} <span className={"chip " + (CHIPC[x.state || ""] || "")}>{x.state || x.provider_ru}</span></>}
              sub={<><Line x={x} />{x.error && <span className="err">ошибка: {x.error}</span>}</>}>
              {x.provider !== "manual" && x.key_set && <button className="btn sm" disabled={busy === x.record_id} onClick={() => check(x)}>{busy === x.record_id ? "Проверяю…" : "Проверить"}</button>}
              <button className="btn sm" onClick={() => setOpen(open === x.record_id ? null : x.record_id)}>{open === x.record_id ? "Закрыть" : "Изменить"}</button>
            </Row>
            {open === x.record_id && <ServiceForm d={d} init={edit(x)} cur={x} onDone={done} />}
          </div>
        ))}
        {open === "new" ? <ServiceForm d={d} init={blank(d)} onDone={done} /> : (
          <Row title={d.items.length ? "Ещё сервис" : "Сервисов пока нет"} sub="aitunnel, kie, elysiumai.net, свой сервис по адресу проверки или «вручную» — Task Hub проверяет баланс раз в час">
            <button className="btn sm pri" onClick={() => setOpen("new")}>Добавить сервис</button>
          </Row>
        )}
      </div>
      {d.registry_id && <p className="muted sm">Пороги, «Где пополнить» и история — в реестре <Link to={`/r/${d.registry_id}`}>«Балансы»</Link>.</p>}
    </>
  );
}

/** Блок «Баланс» в карточке записи реестра «Балансы». */
export function BalanceBlock({ recId }: { recId: number }) {
  const ui = useUi();
  const [d, reload] = useData(api.balances, [recId]);
  const [rd, reloadRd] = useData(() => api.balanceReadings(recId), [recId]);
  const [busy, setBusy] = useState(false);
  const x = d?.items.find((i) => i.record_id === recId);
  if (!x) return null;
  const check = async () => {
    setBusy(true);
    try {
      const r = await api.balanceCheck(recId);
      ui.toast(r.error ? `Не проверилось: ${r.error}` : `Баланс: ${money(r.balance, r.unit)}`);
      reload(); reloadRd();
    } catch (e) { ui.fail(e); }
    setBusy(false);
  };
  return (
    <section className="panel" aria-label="Баланс"><div className="ph"><b>Баланс</b><span className="muted">{x.provider_ru}</span></div>
      <div className="pb bal">
        <div className="bal-v"><b className="num">{money(x.balance, x.unit)}</b>{x.approx && <span className="muted">{x.approx} · 200 кредитов за $1, неофициально</span>}</div>
        <p className="muted sm">{[x.checked && `проверено ${x.checked}`, x.days_left != null && `хватит на ≈ ${days(x.days_left)}`,
          x.budget != null && `бюджет ключа ${money(x.budget, x.unit)}`, x.provider !== "manual" && (x.key_set ? `ключ …${x.key_hint}` : "ключ не задан")].filter(Boolean).join(" · ")}</p>
        {x.error && <p className="err sm">Ошибка проверки: {x.error}</p>}
        <div className="row-btns">
          {x.provider !== "manual" && x.key_set && <button className="btn sm teal" disabled={busy} onClick={check}>{busy ? "Проверяю…" : "Проверить сейчас"}</button>}
          <Link className="btn sm" to="/settings#keys">{x.provider === "manual" ? "Подключение" : "Ключ и подключение"}</Link>
        </div>
        {rd && rd.items.length > 0 && (
          <table className="phist" aria-label="Показания"><tbody>{rd.items.slice(0, 8).map((p) => (
            <tr key={p.at}><td className="num">{new Date(p.at).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })} {hm(p.at)}</td>
              <td className="r num">{money(p.value, x.unit)}</td></tr>))}</tbody></table>
        )}
      </div>
    </section>
  );
}
