// «Слежение» (1.9.9, макет mockups/watch.html): список проверок и карточка справа. Слова, форма и действия — components/Watch.
import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type WatchCard, type WatchItem } from "../api";
import { Shell } from "../components/Shell";
import { Dialog, Empty, useData } from "../components/ui";
import { checkedAgo, Day24, dmy, eventText, eventWhen, isAddr, stateOf, subOf, useTicker, useUnits, useWatchActs, useWatchForm } from "../components/Watch";
import { plural } from "../util";

export default function Watch() {
  const id = Number(useParams().id) || 0;
  const nav = useNavigate();
  const [d] = useData(api.watch);
  const [adding, setAdding] = useState(false);
  const acts = useWatchActs();
  useTicker();
  const items = d?.items || [];
  // карточка без адреса в строке браузера — первая по важности, и она не меняется, когда список пересортировался
  const first = useRef(0);
  if (id) first.current = 0;
  else if (!items.some((x) => x.id === first.current)) first.current = items[0]?.id || 0;
  const sel = items.find((x) => x.id === (id || first.current)) || items[0];
  const addr = items.filter(isAddr), own = items.filter((x) => !isAddr(x));
  const pick = (x: { id: number }) => { setAdding(false); nav(`/watch/${x.id}`, { replace: true }); };
  const side = (
    <aside className="aside" aria-label={adding ? "Новый адрес" : sel?.name || "Слежение"}>
      {adding ? <WatchEdit onDone={pick} onCancel={() => setAdding(false)} /> : sel && <Card key={sel.id} id={sel.id} onGone={() => nav("/watch", { replace: true })} />}
    </aside>
  );
  return (
    <Shell side={side}>
      <div className="top"><h1>Слежение</h1>
        {d && <span className="sub">{items.length} {plural(items.length, "проверка", "проверки", "проверок")} · {d.bad ? `не в порядке: ${d.bad}` : "сбоев нет"}</span>}
        <span className="sp" />
        <button className="btn" disabled={acts.busy || !d} onClick={() => void acts.checkAll()}>{acts.busy ? "Проверяю…" : "Проверить всё"}</button>
        <button className="btn pri" onClick={() => setAdding(true)}>+ Адрес</button></div>
      <div className="wlist">
        {d && <h2 className="wg">Сайты и порты</h2>}
        {addr.map((x) => <Row key={x.id} x={x} on={!adding && sel?.id === x.id} onPick={() => pick(x)} />)}
        {d && !addr.length && (
          <Empty sm icon="globe" title="Адресов пока нет" text="Добавьте сайт или порт сервера. Task Hub будет проверять его каждые 5 минут и поставит задачу, если он перестанет отвечать.">
            {!adding && <button className="btn" onClick={() => setAdding(true)}>+ Адрес</button>}</Empty>
        )}
        {own.length > 0 && <h2 className="wg">Сервер, где стоит Task Hub</h2>}
        {own.map((x) => <Row key={x.id} x={x} on={!adding && sel?.id === x.id} onPick={() => pick(x)} />)}
      </div>
    </Shell>
  );
}

function Row({ x, on, onPick }: { x: WatchItem; on: boolean; onPick: () => void }) {
  const s = stateOf(x);
  return (
    <button className={"wr" + (on ? " sel" : "")} aria-pressed={on} onClick={onPick}>
      <i className={"wdot " + s.dot} /><span className="n"><b>{x.name}</b><small title={subOf(x)}>{subOf(x)}</small></span>
      {x.kind === "disk" ? (x.value?.pct != null ? <span className="use"><span><i style={{ width: `${x.value.pct}%` }} className={x.state === "bad" ? "f" : ""} /></span><b className="num">{x.value.pct} %</b></span> : <span />)
        : x.state === "off" ? <span /> : <Day24 x={x} />}
      <span className={"chip " + s.chip}>{s.text}</span><span className="at num">{x.checked_at && x.state !== "off" ? checkedAgo(x) : ""}</span>
    </button>
  );
}

function Card({ id, onGone }: { id: number; onGone: () => void }) {
  const [x] = useData(() => api.watchCard(id), [id]);
  const [counts] = useData(api.counts);
  const [edit, setEdit] = useState(false);
  const [ask, setAsk] = useState(false);
  const acts = useWatchActs();
  if (!x || !counts) return null;
  if (edit) return <WatchEdit cur={x} onDone={() => setEdit(false)} onCancel={() => setEdit(false)} />;
  const s = stateOf(x), addr = isAddr(x), pick = x.kind === "units" && !x.units.length;
  return (
    <>
      <div className="ah"><div className="wt"><b>{x.name}</b><span title={x.target || undefined}>{addr ? x.short : "сервер, где стоит Task Hub"}</span></div><button className="btn sm r" onClick={() => setEdit(true)}>{pick ? "Выбрать" : "Изменить"}</button></div>
      <div className="wside">
        <section className="panel" aria-label="Состояние"><div className="pb wst">
          <div className="big"><i className={"wdot " + s.dot} />{s.text.replace(/^./, (c) => c.toUpperCase())}</div>
          <p className="meta">{about(x)}</p>
          {!pick && <div className="wbtns">
            {x.state === "off" ? <button className="btn pri sm" disabled={acts.busy} onClick={() => void acts.enable(x, true)}>Следить снова</button>
              : <><button className="btn pri sm" disabled={acts.busy} onClick={() => void acts.check(x)}>{acts.busy ? "Проверяю…" : "Проверить сейчас"}</button>
                <button className="btn sm" disabled={acts.busy} onClick={() => void acts.pause(x, x.state === "paused" ? 0 : 1)}>{x.state === "paused" ? "Снять паузу" : "Пауза на час"}</button></>}
          </div>}
        </div></section>
        {x.tasks.length > 0 && <section className="panel"><div className="ph"><b>{x.tasks.length > 1 ? "Задачи" : "Задача"}</b></div><div className="pb">{x.tasks.map((t) => (
          <div className="wtask" key={t.id}><span>{t.title}<small>{t.done ? "сделана" : "закроется сама, когда всё наладится"}</small></span><Link className="btn sm" to={`/task/${t.id}`}>Открыть</Link></div>))}</div></section>}
        {x.kind === "units" && x.units.length > 0 && <section className="panel"><div className="ph"><b>Программы</b></div><div className="pb tight">{x.units.map((u) => {
          const down = x.value?.down?.includes(u.u);
          return <div className="wunit" key={u.u}><i className={"wdot " + (down ? "red" : "")} /><span>{u.n}</span><small>{down ? "не запущена" : "работает"}</small></div>;
        })}</div></section>}
        {x.events.length > 0 && <section className="panel"><div className="ph"><b>Что было</b></div><div className="pb tight">{x.events.map((e) => (
          <div className="wev" key={e.id}><time>{eventWhen(e, counts.today)}</time><span>{eventText(e, x)}</span></div>))}</div></section>}
        {x.state !== "off" && !pick && !addr && <button className="btn ghost sm wend" onClick={() => void acts.enable(x, false)}>Не следить</button>}
        {addr && <div className="wend">{x.state !== "off" && <button className="btn ghost sm" onClick={() => void acts.enable(x, false)}>Не следить</button>}<button className="btn ghost sm danger" onClick={() => setAsk(true)}>Удалить</button></div>}
      </div>
      {ask && <Dialog title="Удалить адрес?" onClose={() => setAsk(false)} foot={<><button className="btn" onClick={() => setAsk(false)}>Оставить</button><button className="btn pri" onClick={async () => { setAsk(false); if (await acts.remove(x)) onGone(); }}>Удалить</button></>}>
        <p>«{x.name}» и история сбоев удалятся, вернуть их нельзя. Если нужно остановить на время, есть «Не следить».</p></Dialog>}
    </>
  );
}

function about(x: WatchCard): string {
  if (x.state === "off") return x.kind === "units" && x.enabled ? "Выберите программы: Task Hub будет следить, чтобы они были запущены." : "Проверки остановлены, сообщений и задач не будет.";
  const every = "Проверяем каждые 5 минут.";
  if (x.state === "bad" && isAddr(x)) return `Последняя проверка: ${x.error}. Тревога после трёх неудач подряд.`;
  if (x.state === "bad") return `${x.error!.replace(/^./, (c) => c.toUpperCase())}.`;
  if (x.state === "trying") return `Последняя проверка: ${x.error}. Поставим задачу после трёх неудач подряд.`;
  if (x.state === "cert") return `Сертификат до ${dmy(x.cert_until!)}. После этого браузеры перестанут открывать сайт.`;
  if (x.state === "new") return every;
  return `Проверено ${checkedAgo(x)}. ${every}${x.cert_until ? ` Сертификат до ${dmy(x.cert_until)}.` : ""}`;
}

function WatchEdit({ cur, onDone, onCancel }: { cur?: WatchCard; onDone: (x: WatchCard) => void; onCancel: () => void }) {
  const form = useWatchForm(cur, onDone);
  const { f, set } = form;
  const tog = (label: string, k: "cert" | "task" | "night") => (
    <div className="wtog"><span>{label}</span><button type="button" className={"tog" + (f[k] ? " on" : "")} role="switch" aria-checked={f[k]} aria-label={label} onClick={() => set({ [k]: !f[k] })} /></div>
  );
  return (
    <form className="wform" onSubmit={(e) => { e.preventDefault(); if (form.ready && !form.busy) void form.save(); }}>
      <div className="ah"><div className="wt"><b>{cur ? cur.name : "Новый адрес"}</b><span>{cur && !form.addr ? "сервер, где стоит Task Hub" : "проверим сразу после сохранения"}</span></div></div>
      <div className="wside">
        {form.addr && <>
          <div className="field"><label htmlFor="w-name">Название</label><input id="w-name" className="inp" autoFocus={!cur} maxLength={80} value={f.name} placeholder="Например: Сайт магазина" onChange={(e) => set({ name: e.target.value })} /></div>
          <div className="field"><span>Что проверять</span><div className="seg" role="group" aria-label="Что проверять">
            {([["site", "Сайт"], ["port", "Порт сервера"]] as const).map(([k, l]) => <button key={k} type="button" className={f.kind === k ? "on" : ""} aria-pressed={f.kind === k} onClick={() => set({ kind: k })}>{l}</button>)}</div></div>
          <div className="field"><label htmlFor="w-target">{f.kind === "site" ? "Адрес сайта" : "Адрес и порт"}</label><input id="w-target" className="inp" autoComplete="off" spellCheck={false} value={f.target} placeholder={f.kind === "site" ? "shop.example.ru" : "203.0.113.5:443"} onChange={(e) => set({ target: e.target.value })} /></div>
          {f.kind === "site" && <div className="field"><label htmlFor="w-word">На странице должно быть слово</label><input id="w-word" className="inp" maxLength={100} value={f.word} placeholder="Необязательно, например: Каталог" onChange={(e) => set({ word: e.target.value })} /></div>}
          {f.kind === "site" && tog("Напоминать о сертификате за 14 дней", "cert")}
        </>}
        {f.kind === "disk" && <div className="field"><label htmlFor="w-warn">Предупредить, когда занято, %</label><input id="w-warn" className="inp num" inputMode="numeric" maxLength={2} value={f.warn} onChange={(e) => set({ warn: e.target.value.replace(/\D/g, "") })} /></div>}
        {f.kind === "units" && <Units form={form} />}
        {tog("Ставить задачу, если что-то не так", "task")}
        {tog("Писать и в тихие часы", "night")}
        {form.err && <p className="err sm" role="alert">{form.err}</p>}
        <div className="wbtns"><button className="btn pri" disabled={form.busy || !form.ready}>{form.busy ? "Проверяю…" : "Сохранить и проверить"}</button><button type="button" className="btn" onClick={onCancel}>Отмена</button></div>
      </div>
    </form>
  );
}

function Units({ form }: { form: ReturnType<typeof useWatchForm> }) {
  const u = useUnits(form);
  if (u.failed) return <p className="err sm">Сервер не отдал список программ.</p>;
  if (!u.loading && !u.all.length) return <p className="meta">Запущенных программ, за которыми можно следить, не нашлось.</p>;
  return (
    <fieldset className="wpick"><legend>За какими программами следить</legend>
      {u.all.map((x) => <label key={x.u}><input type="checkbox" checked={u.has(x.u)} onChange={() => u.flip(x)} /><span>{x.n}<small>{x.u.replace(/\.service$/, "")}{x.on ? "" : " · сейчас не запущена"}</small></span></label>)}
    </fieldset>
  );
}
