// Запись реестра на телефоне (макет mockups/phone/record.html): значения, статус в одно касание, связи, задачи, история.
import { useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type Registry } from "../api";
import { Icon } from "../components/Icon";
import { when } from "../components/reg/RecordCard";
import { useData, useUi } from "../components/ui";
import { CHIP, colorOf } from "../reg";
import { ACTOR_RU } from "../util";
import { RecBack, RecSheet, RecTasks, statusOf, Val } from "./records";
import { Bar, Lost, PickSheet, Sheet, useBack, Wait } from "./ui";

export function PhoneRecord({ reg, id, today }: { reg: Registry; id: number; today: string }) {
  const ui = useUi();
  const up = `/r/${reg.id}`;
  const back = useBack(up);
  const [c, , err] = useData(() => api.record(id), [id]);
  const [open, setOpen] = useState<"st" | "ed" | "del" | null>(null);
  if (err instanceof ApiError && err.status === 404) return <Lost icon="list" back={up} up="К списку" title="Записи нет" text="Её удалили. Вернуть можно из журнала." />;
  if (c?.id !== id) return <><Bar back={up} sub={<small>{reg.name}</small>} /><main><Wait /></main><div className="p-foot" /></>;

  const st = statusOf(reg), now = st ? String(c.data[String(st.id)] ?? "") : "";
  const rest = reg.fields.filter((f, i) => i > 0 && f !== st && !f.opts.sys);
  const shut = () => setOpen(null);
  const setSt = async (v: string) => {
    if (v === now) return;
    try { await api.patchRecord(id, { [st!.id]: v }); ui.toast(`${st!.name}: ${v || "без значения"}`, { undoLast: true }); } catch (e) { ui.fail(e); }
  };
  const del = async () => {
    shut();
    try { await api.deleteRecords([id]); ui.toast(`Удалено: «${c.title}»`, { undoLast: true }); back(); } catch (e) { ui.fail(e); }
  };
  const num = ["number", "money", "date", "reminder"];
  return (
    <>
      <Bar back={up} sub={<small>{reg.name}</small>}><button className="p-ib" onClick={() => setOpen("del")} aria-label="Удалить запись" aria-haspopup="dialog"><Icon n="trash" /></button></Bar>
      <main>
        <div className="p-hd"><h1>{c.title}</h1></div>
        <section className="p-sec p-vs" aria-label="Значения">
          <dl className="p-dl">
            {st && <div><dt>{st.name}</dt><dd><button className={now ? CHIP[colorOf(st, now)!] : "chip plain"} aria-haspopup="dialog" aria-label={`${st.name}: ${now || "без значения"}. Сменить`} onClick={() => setOpen("st")}>{now || "выбрать"}<Icon n="chev" /></button></dd></div>}
            {rest.map((f) => <div key={f.id}><dt>{f.name}</dt><dd className={num.includes(f.kind) ? "num" : ""}><Val f={f} c={c} today={today} /></dd></div>)}
            <div><dt>Создана</dt><dd className="num">{when(c.created_at, today)}</dd></div>
          </dl></section>
        <RecTasks c={c} today={today} />
        <RecBack reg={reg} c={c} />
        {c.history.length > 0 && (
          <section className="p-sec"><div className="p-sh"><h2>История</h2></div>
            {c.history.map((h, i) => <div key={h.group_id + i} className={"p-hist" + (h.undone ? " gone" : "")}><time>{when(h.at, today)}</time><span className="p-x"><span>{h.summary}</span><small>{h.actor === "me" ? "вы" : h.actor === "system" && h.source === "api" ? "скрипт" : ACTOR_RU[h.actor]}</small></span></div>)}
          </section>
        )}
        {reg.opts.card_note && <p className="p-lead p-all">{reg.opts.card_note.replace("{title}", c.title)}</p>}
      </main>
      <div className="p-foot">
        {st && <button className="btn grow" aria-haspopup="dialog" onClick={() => setOpen("st")}>Сменить {st.name.toLocaleLowerCase("ru")}</button>}
        <button className="btn pri grow" aria-haspopup="dialog" onClick={() => setOpen("ed")}>Изменить</button>
        <Link className="btn h" to={`/hermes/registry:${reg.id}`} aria-label={`Гермес по реестру «${reg.name}»`}><i className="av">Г</i></Link>
      </div>
      {open === "st" && st && <PickSheet title={`${st.name} ${c.title}`} value={now} onPick={(v) => void setSt(v)} onClose={shut}
        items={[...(st.opts.values || []).map((o) => ({ v: o.v, label: o.v })), ...(st.required ? [] : [{ v: "", label: "Без значения" }])]} />}
      {open === "ed" && <RecSheet reg={reg} card={c} title={c.title} fields={reg.fields.filter((f) => !f.opts.auto && !f.opts.sys)} onClose={shut} />}
      {open === "del" && <Sheet title="Удалить запись?" onClose={shut}><div className="p-pad"><p className="p-ask">«{c.title}» и её значения. Удалённое возвращают «Отменить» и журнал.</p>
        <div className="p-btns eq p-go"><button className="btn" onClick={shut}>Не удалять</button><button className="btn danger" onClick={() => void del()}>Удалить</button></div></div></Sheet>}
    </>
  );
}
