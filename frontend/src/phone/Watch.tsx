// «Слежение» на телефоне (1.9.9, макет mockups/phone/watch.html): список, карточка, шторки адреса, диска и программ.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, type WatchCard, type WatchItem } from "../api";
import { Icon } from "../components/Icon";
import { useData } from "../components/ui";
import { ago, checkedAgo, Day24, dmy, eventText, eventWhen, gb, isAddr, stateOf, subOf, useTicker, useUnits, useWatchActs, useWatchForm } from "../components/Watch";
import { plural } from "../util";
import { Bar, Blank, Fold, Seg, Sheet, Toggle, useBack, Wait } from "./ui";

const line = (x: WatchItem) => (x.state === "ok" || x.state === "bad" || x.state === "trying") && !isAddr(x) ? (x.kind === "disk" && x.value?.free != null ? `свободно ${gb(x.value.free)} из ${gb(x.value.total!)} ГБ` : subOf(x))
  : x.state === "bad" ? `не отвечает ${x.since ? ago(x.since) : ""}`.trim() : x.state === "cert" ? `сертификат кончится ${x.cert_days! > 0 ? `через ${x.cert_days} ${plural(x.cert_days!, "день", "дня", "дней")}` : "сегодня"}` : stateOf(x).text;

export default function PhoneWatch() {
  const [d, , err] = useData(api.watch);
  const [adding, setAdding] = useState(false);
  const acts = useWatchActs();
  useTicker();
  const items = d?.items || [], addr = items.filter(isAddr), own = items.filter((x) => !isAddr(x));
  const li = (x: WatchItem) => (
    <Link key={x.id} className="p-li p-w" to={`/watch/${x.id}`}><i className={"wdot " + stateOf(x).dot} /><span className="p-x"><b>{x.name}</b><small className={x.state === "bad" ? "red" : ""}>{line(x)}</small></span>
      {x.kind === "disk" && x.value?.pct != null && <span className="r">{x.value.pct} %</span>}
      {x.kind === "units" && x.value?.total ? <span className="r">{x.value.on} из {x.value.total}</span> : null}<Icon n="right" size={18} /></Link>
  );
  return (
    <>
      <Bar back="/more" title="Слежение" sub={d && <small>{d.bad ? `не в порядке: ${d.bad} из ${items.length}` : "сбоев нет"}</small>}><button className="btn sm" onClick={() => setAdding(true)} aria-haspopup="dialog"><Icon n="plus" />Адрес</button></Bar>
      <main>
        {!d && !err && <Wait />}
        {addr.length > 0 && <><h2 className="p-gh">Сайты и порты</h2>{addr.map(li)}</>}
        {d && !addr.length && <Blank icon="globe" title="Адресов пока нет" text="Добавьте сайт или порт сервера. Task Hub будет проверять его каждые 5 минут и поставит задачу, если он перестанет отвечать." />}
        {own.length > 0 && <><h2 className="p-gh">Сервер, где стоит Task Hub</h2>{own.map(li)}</>}
        {d && <div className="p-pad p-gap2"><button className="btn wide" disabled={acts.busy} onClick={() => void acts.checkAll()}>{acts.busy ? "Проверяю…" : "Проверить всё"}</button></div>}
      </main>
      {adding && <WatchSheet onClose={() => setAdding(false)} />}
    </>
  );
}

export function PhoneWatchCard() {
  const id = Number(useParams().id);
  const back = useBack("/watch");
  const [x, , err] = useData(() => api.watchCard(id), [id]);
  const [counts] = useData(api.counts);
  const [open, setOpen] = useState<null | "more" | "edit" | "del">(null);
  const acts = useWatchActs();
  useTicker();
  if (err instanceof ApiError && err.status === 404) return <><Bar back="/watch" /><main><Blank icon="pulse" title="Адреса нет" text="Его удалили."><Link className="btn" to="/watch">К слежению</Link></Blank></main></>;
  if (x?.id !== id || !counts) return <><Bar back="/watch" sub={<small>Слежение</small>} /><main><Wait /></main><div className="p-foot" /></>;
  const s = stateOf(x), addr = isAddr(x), pick = x.kind === "units" && !x.units.length, off = x.state === "off";
  const shut = () => setOpen(null);
  const dl = (k: string, v: string) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  const li = (icon: string, label: string, f: () => void, danger = false) => <button className={"p-li ic" + (danger ? " danger" : "")} onClick={f}><Icon n={icon} /><span className="p-x"><b>{label}</b></span></button>;
  return (
    <>
      <Bar back="/watch" sub={<small>Слежение</small>}><button className="p-ib" onClick={() => setOpen("more")} aria-label="Ещё действия" aria-haspopup="dialog"><Icon n="dots" /></button></Bar>
      <main>
        <div className="p-hd"><h1>{x.name}</h1><p>{addr ? x.short : "сервер, где стоит Task Hub"}</p></div>
        <section className="p-sec" aria-label="Состояние"><span className={"chip " + s.chip}>{s.text}</span>
          <dl className="p-dl">
            {x.since && x.state === "bad" && dl("Началось", eventWhen({ at: x.since } as WatchCard["events"][number], counts.today))}
            {x.error && dl(addr ? "Ответ" : "Что не так", x.error)}
            {x.kind === "disk" && x.value?.free != null && dl("Свободно", `${gb(x.value.free)} из ${gb(x.value.total!)} ГБ`)}
            {x.kind === "disk" && dl("Предупредить", `когда занято ${x.warn} %`)}
            {x.cert_until && dl("Сертификат", `до ${dmy(x.cert_until)}`)}
            {!off && dl("Проверено", checkedAgo(x))}
          </dl>
          {!off && x.kind !== "disk" && <div className="p-w24"><Day24 x={x} /><small>последние 24 часа</small></div>}
        </section>
        {x.tasks.length > 0 && <section className="p-sec full"><div className="p-sh"><h2>{x.tasks.length > 1 ? "Задачи" : "Задача"}</h2></div>
          {x.tasks.map((t) => <Link key={t.id} className="p-li" to={`/task/${t.id}`}><span className="p-x"><b>{t.title}</b><small>{t.done ? "сделана" : "закроется сама, когда всё наладится"}</small></span><Icon n="right" size={18} /></Link>)}</section>}
        {x.kind === "units" && x.units.length > 0 && <section className="p-sec full"><div className="p-sh"><h2>Программы</h2></div>
          {x.units.map((u) => { const down = x.value?.down?.includes(u.u); return <div className="p-li p-w" key={u.u}><i className={"wdot " + (down ? "red" : "")} /><span className="p-x"><b>{u.n}</b></span><span className={"r" + (down ? " red" : "")}>{down ? "не запущена" : "работает"}</span></div>; })}</section>}
        {x.events.length > 0 && <section className="p-sec"><div className="p-sh"><h2>Что было</h2></div>
          {x.events.map((e) => <div className="p-hist" key={e.id}><time>{eventWhen(e, counts.today)}</time><span className="p-x">{eventText(e, x)}</span></div>)}</section>}
      </main>
      <div className="p-foot">
        {pick ? <button className="btn pri grow" onClick={() => setOpen("edit")}>Выбрать программы</button>
          : off ? <button className="btn pri grow" disabled={acts.busy} onClick={() => void acts.enable(x, true)}>Следить снова</button>
          : <><button className="btn pri grow" disabled={acts.busy} onClick={() => void acts.check(x)}>{acts.busy ? "Проверяю…" : "Проверить сейчас"}</button>
            <button className="btn" disabled={acts.busy} onClick={() => void acts.pause(x, x.state === "paused" ? 0 : 1)}>{x.state === "paused" ? "Снять паузу" : "Пауза на час"}</button></>}
      </div>
      {open === "more" && <Sheet title={x.name} onClose={shut}>
        {li("pencil", x.kind === "units" ? "Программы и сообщения" : x.kind === "disk" ? "Порог и сообщения" : "Адрес и сообщения", () => setOpen("edit"))}
        {!off && li("moon", "Не следить", () => { shut(); void acts.enable(x, false); })}
        {addr && li("trash", "Удалить", () => setOpen("del"), true)}
      </Sheet>}
      {open === "del" && <Sheet title="Удалить адрес?" onClose={shut}><div className="p-pad"><p>«{x.name}» и история сбоев удалятся, вернуть их нельзя.</p>
        <div className="p-btns eq p-gap2"><button className="btn" onClick={shut}>Оставить</button><button className="btn pri" onClick={async () => { shut(); if (await acts.remove(x)) back(); }}>Удалить</button></div></div></Sheet>}
      {open === "edit" && <WatchSheet cur={x} onClose={shut} />}
    </>
  );
}

function WatchSheet({ cur, onClose }: { cur?: WatchCard; onClose: () => void }) {
  const form = useWatchForm(cur, onClose);
  const { f, set } = form;
  const site = f.kind === "site";
  return (
    <Sheet title={cur ? cur.name : "Новый адрес"} sub={form.addr ? "проверим сразу после сохранения" : undefined} onClose={onClose}>
      <form className="p-pad" onSubmit={(e) => { e.preventDefault(); if (form.ready && !form.busy) void form.save(); }}>
        {form.addr && <>
          <label className="field">Название<input className="inp" autoFocus={!cur} maxLength={80} autoComplete="off" value={f.name} placeholder="Например: Сайт магазина" onChange={(e) => set({ name: e.target.value })} /></label>
          <Seg label="Что проверять" items={[["site", "Сайт"], ["port", "Порт сервера"]]} value={f.kind as "site" | "port"} onPick={(kind) => set({ kind })} />
          <label className="field">{site ? "Адрес сайта" : "Адрес и порт"}<input className="inp" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} value={f.target} placeholder={site ? "shop.example.ru" : "203.0.113.5:443"} onChange={(e) => set({ target: e.target.value })} /></label>
        </>}
        {f.kind === "disk" && <label className="field">Предупредить, когда занято, %<input className="inp num" inputMode="numeric" maxLength={2} value={f.warn} onChange={(e) => set({ warn: e.target.value.replace(/\D/g, "") })} /></label>}
        {f.kind === "units" && <Units form={form} />}
        <Toggle label="Ставить задачу, если что-то не так" on={f.task} onFlip={() => set({ task: !f.task })} />
        <Toggle label="Писать и в тихие часы" on={f.night} onFlip={() => set({ night: !f.night })} />
        {site && <Fold title="Слово на странице и сертификат">
          <label className="field">На странице должно быть слово<input className="inp" maxLength={100} autoComplete="off" value={f.word} placeholder="Необязательно" onChange={(e) => set({ word: e.target.value })} /></label>
          <Toggle label="Напоминать о сертификате" note="за 14 дней до конца" on={f.cert} onFlip={() => set({ cert: !f.cert })} /></Fold>}
        {form.err && <p className="p-note red" role="alert">{form.err}</p>}
        <button className="btn pri wide p-go" disabled={form.busy || !form.ready}>{form.busy ? "Проверяю…" : "Сохранить и проверить"}</button>
      </form>
    </Sheet>
  );
}

function Units({ form }: { form: ReturnType<typeof useWatchForm> }) {
  const u = useUnits(form);
  if (u.failed) return <p className="p-note red">Сервер не отдал список программ.</p>;
  if (!u.loading && !u.all.length) return <p className="p-note">Запущенных программ, за которыми можно следить, не нашлось.</p>;
  return (
    <div className="p-units" role="group" aria-label="За какими программами следить">
      {u.all.map((x) => <button key={x.u} type="button" className="p-li" role="checkbox" aria-checked={u.has(x.u)} onClick={() => u.flip(x)}><i className={"wbox" + (u.has(x.u) ? " on" : "")}>{u.has(x.u) && <Icon n="check" />}</i>
        <span className="p-x"><b>{x.n}</b><small>{x.u.replace(/\.service$/, "")}{x.on ? "" : " · сейчас не запущена"}</small></span></button>)}
    </div>
  );
}
