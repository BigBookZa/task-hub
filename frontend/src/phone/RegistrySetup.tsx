// Устройство реестра на телефоне (макеты mockups/phone: fields, import, registry-new): поля с перестановкой пальцем, импорт
// списка, новый реестр. Поле, импорт и создание — те же, что на компьютере (components/reg, pages/RegistryNew).
import { useRef, useState, type KeyboardEvent, type PointerEvent as PE } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type Color, type FieldKind, type RegField, type Registry, type Repeat, type StatusValue } from "../api";
import { Icon } from "../components/Icon";
import { addValue, COLOR_RU, COLORS, fieldMarks, KINDS, lostText, repeatRu, useFieldForm, type FieldDraft } from "../components/reg/Fields";
import { useImport } from "../components/reg/ImportDialog";
import { useData, useUi } from "../components/ui";
import { useRegActs } from "../pages/Registry";
import { ABOUT, useNewRegistry } from "../pages/RegistryNew";
import { CHIP, DOT, KIND_HINT, REMIND, remindRu, REPEAT_RU } from "../reg";
import { plural } from "../util";
import { Bar, Choice, follow, Grow, Lost, PickSheet, Sheet, TextSheet, Toggle, useBack, Wait } from "./ui";

const low = (s: string) => s.toLocaleLowerCase("ru");
type Names = { id: number; name: string }[];

/** Реестр по адресу для экрана «Поля» и «Импорт». */
function useReg() {
  const id = Number(useParams().id);
  const [reg, , err] = useData(() => api.registry(id), [id]);
  const lost = err instanceof ApiError && err.status === 404;
  const stub = lost ? <Lost icon="list" back="/more" up="К разделам" title="Реестра нет" text="Его удалили. Вернуть можно из журнала." /> : <><Bar back={`/r/${id}`} /><main><Wait /></main></>;
  return { reg: reg?.id === id && !lost ? reg : null, stub };
}

// ---------- поля ----------

/** «текст · уникальное, обязательное», «список-статус · 6 значений, колонки доски» */
function fieldNote(f: FieldDraft, names: Names, marks = "") {
  const vs = f.opts.values || [];
  const kind = f.kind === "ref" ? `ссылка на запись реестра «${names.find((r) => r.id === f.opts.registry_id)?.name || "?"}»` : low(KINDS.find(([k]) => k === f.kind)![1]);
  const more = [f.kind === "status" && (vs.length <= 3 ? vs.map((o) => o.v).join(", ") : `${vs.length} ${plural(vs.length, "значение", "значения", "значений")}`),
    ...marks.split(" · "), f.required && "обязательное", !f.in_table && "скрыто в списке"].filter(Boolean).join(", ");
  return [kind, more].filter(Boolean).join(" · ");
}

export function PhoneFields() {
  const { reg, stub } = useReg();
  return reg ? <Fields key={reg.id} reg={reg} /> : stub;
}

function Fields({ reg }: { reg: Registry }) {
  const ui = useUi();
  const nav = useNavigate();
  const acts = useRegActs()(reg);
  const [meta] = useData(api.regMeta);
  const [open, setOpen] = useState<{ f: RegField | null } | "del" | null>(null);
  // перестановка: строка идёт за пальцем, соседи уступают место, на сервер — новый порядок, когда палец отпустили
  const [drag, setDrag] = useState<{ id: number; dy: number; ids: number[] } | null>(null);
  const from = useRef(0);
  const rows = useRef(new Map<number, HTMLElement>());
  const names = meta?.items || [], ids = drag?.ids || reg.fields.map((f) => f.id), shut = () => setOpen(null);
  const put = async (xs: number[]) => {
    if (xs.join() === reg.fields.map((f) => f.id).join()) return;
    try { await api.reorderFields(reg.id, xs); ui.toast("Порядок сохранён", { undoLast: true }); } catch (e) { ui.fail(e); }
  };
  const shift = (id: number, d: -1 | 1) => { const xs = reg.fields.map((f) => f.id), i = xs.indexOf(id); if (xs[i + d] === undefined) return; [xs[i], xs[i + d]] = [xs[i + d], xs[i]]; return put(xs); };
  const down = (e: PE<HTMLElement>, id: number) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = e.clientY; setDrag({ id, dy: 0, ids }); };
  const move = (e: PE<HTMLElement>) => {
    if (!drag) return;
    const xs = [...drag.ids], i = xs.indexOf(drag.id), dy = e.clientY - from.current, to = i + Math.sign(dy);
    const h = rows.current.get(xs[to])?.offsetHeight || 0;
    if (h && Math.abs(dy) > h / 2) { [xs[i], xs[to]] = [xs[to], xs[i]]; from.current += Math.sign(dy) * h; }
    setDrag({ id: drag.id, ids: xs, dy: e.clientY - from.current });
  };
  const up = async (e: PE<HTMLElement>) => { if (!drag) return; if (e.type === "pointerup") await put(drag.ids); setDrag(null); };
  const keys = (e: KeyboardEvent, id: number) => { const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (d) { e.preventDefault(); void shift(id, d); } };
  const n = reg.fields.length, f = open && typeof open === "object" ? open.f : null;
  return (
    <>
      <Bar back={`/r/${reg.id}`} title="Поля" sub={<small>{reg.name} · {n} {plural(n, "поле", "поля", "полей")}</small>}><button className="p-ib" onClick={() => setOpen("del")} aria-label="Удалить реестр" aria-haspopup="dialog"><Icon n="trash" /></button></Bar>
      <main>
        {ids.map((id) => reg.fields.find((x) => x.id === id)).map((x) => x && (
          <div key={x.id} className={"p-li ic p-fld" + (drag?.id === x.id ? " drag" : "")} data-field={x.id} ref={(el) => { if (el) rows.current.set(x.id, el); else rows.current.delete(x.id); }}
            style={drag?.id === x.id ? { transform: `translateY(${drag.dy}px)` } : undefined}>
            <button className="p-ib p-grip" aria-label={`Переставить поле «${x.name}»`} onPointerDown={(e) => down(e, x.id)} onPointerMove={move} onPointerUp={(e) => void up(e)} onPointerCancel={(e) => void up(e)} onKeyDown={(e) => keys(e, x.id)}><Icon n="grip" /></button>
            <button className="p-x" aria-haspopup="dialog" onClick={() => setOpen({ f: x })}><b>{x.name}</b><small>{fieldNote(x, names, fieldMarks(reg, x))}</small>{x.warning && <small className="red">похоже на секрет</small>}</button><Icon n="right" />
          </div>
        ))}
        <p className="p-lead p-all">Порядок меняется перетаскиванием за точки. Поля для паролей и токенов не бывает.</p>
      </main>
      <div className="p-foot"><button className="btn pri grow" aria-haspopup="dialog" onClick={() => setOpen({ f: null })}><Icon n="plus" />Поле</button></div>
      {open && open !== "del" && meta && <FieldSheet key={f?.id || 0} reg={reg} field={f} regs={names} onClose={shut} onShift={f ? (d) => { shut(); void shift(f.id, d); } : undefined} />}
      {open === "del" && <Sheet title={`Удалить реестр «${reg.name}»?`} onClose={shut}><div className="p-pad"><p className="p-ask">{acts.goes}</p>
        <div className="p-btns eq p-go"><button className="btn" onClick={shut}>Не удалять</button><button className="btn danger" onClick={() => void acts.dropReg().then((ok) => { if (ok) nav("/more", { replace: true }); })}>Удалить</button></div></div></Sheet>}
    </>
  );
}

/** Поле: название, тип и его параметры. keep — реестра ещё нет: поле уходит черновиком, onDrop убирает его из списка. */
function FieldSheet({ reg, field, regs, keep, onShift, onDrop, onClose }: {
  reg: Registry | null; field: RegField | null; regs: Names; keep?: (f: FieldDraft) => void; onShift?: (d: -1 | 1) => void; onDrop?: () => void; onClose: () => void;
}) {
  const x = useFieldForm({ reg, field, regs, keep, onDone: onClose });
  const [sure, setSure] = useState(false);
  const kinds = KINDS.filter(([k]) => x.allowed.includes(k) && (k !== "ref" || regs.length > 0));
  const at = reg && field ? reg.fields.indexOf(field) : -1;
  const same = !field || !!keep || x.kind === field.kind; // параметры прежнего типа: у нового они появятся после смены
  const go = async (d: -1 | 1) => { if (!x.changed || await x.save()) onShift!(d); }; // набранное не пропадает
  if (sure && field) return (
    <Sheet title={`Удалить поле «${field.name}»?`} onClose={onClose}><div className="p-pad"><p className="p-ask">Его значения пропадут во всех записях. «Отменить» и журнал вернут поле вместе с ними.</p>
      <div className="p-btns eq p-go"><button className="btn" onClick={() => setSure(false)}>Не удалять</button><button className="btn danger" onClick={() => void x.del()}>Удалить</button></div></div></Sheet>
  );
  return (
    <Sheet title={field ? `Поле «${field.name}»` : "Новое поле"} onClose={onClose}>
      <div className="p-pad">
        <label className="field">Название<input className="inp" value={x.name} placeholder="Например: Продлить до" autoComplete="off" enterKeyHint="done" onChange={(e) => x.setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
        {x.secret && <p className="p-note amb p-gap2">Похоже на секрет. Пароли, токены и ключи храните в менеджере паролей, а здесь — только название записи в нём.</p>}
        <Choice<FieldKind> label="Тип поля" value={x.kind} onPick={x.setKind} off={kinds.length < 2} items={kinds.map(([v, label]) => ({ v, label, note: KIND_HINT[v] }))} />
        {x.preview && (x.preview.bad ? <p className="p-note red p-gap2"><b>{lostText(x.preview, x.kind)[0]}</b>{lostText(x.preview, x.kind)[1]}</p>
          : <p className="p-foothint">{x.preview.ok ? `Значения сохранятся: ${x.preview.ok}.` : "Значений пока нет, терять нечего."}</p>)}
        {x.kind === "status" && same && <StatusValues values={x.values} onChange={x.setValues} />}
        {x.kind === "ref" && (!field || !!keep) && <Choice<number | ""> label="На какой реестр" value={x.target} onPick={x.setTarget} items={regs.map((r) => ({ v: r.id as number | "", label: r.name }))} />}
        {x.kind === "reminder" && same && (
          <div className="p-f2">
            <Choice label="Напомнить" value={x.remind} onPick={x.setRemind} items={[{ v: -1, label: "как обычно", note: "срок из «Настроек»" }, ...REMIND.map((v) => ({ v, label: remindRu(v) }))]} />
            <Choice<Repeat> label="Повтор" value={x.repeat} onPick={x.setRepeat} items={(Object.keys(REPEAT_RU) as Repeat[]).map((v) => ({ v, label: repeatRu(v) }))} />
          </div>
        )}
        <Toggle label="Показывать в списке" on={x.inTable} onFlip={() => x.setInTable(!x.inTable)} />
        {!field?.opts.auto && <Toggle label="Обязательное" on={x.required} onFlip={() => x.setRequired(!x.required)} />}
        {["text", "number", "url"].includes(x.kind) && <Toggle label="Уникальное" note="двух записей с одним значением не бывает, импорт по нему обновляет" on={x.unique} onFlip={() => x.setUnique(!x.unique)} />}
        <button className="btn pri wide p-go" disabled={!x.ready} onClick={() => void x.save()}>{field ? "Сохранить" : "Добавить поле"}</button>
        {field && <div className="p-btns eq p-gap2">
          {onShift && <><button className="btn" disabled={at === 0 || !x.ready} onClick={() => void go(-1)}>Выше</button><button className="btn" disabled={at === reg!.fields.length - 1 || !x.ready} onClick={() => void go(1)}>Ниже</button></>}
          {(!keep || onDrop) && <button className="btn danger" disabled={reg?.fields.length === 1} onClick={() => (onDrop ? onDrop() : setSure(true))}>Удалить</button>}</div>}
      </div>
    </Sheet>
  );
}

/** Значения списка: цвет касанием, крестик убирает, новое — внизу. */
function StatusValues({ values, onChange }: { values: StatusValue[]; onChange: (v: StatusValue[]) => void }) {
  const [text, setText] = useState("");
  const [paint, setPaint] = useState<StatusValue | null>(null);
  const push = () => { onChange(addValue(values, text)); setText(""); follow(); };
  return (
    <div className="field"><span aria-hidden="true">Значения</span>
      <ul className="p-vals" aria-label="Значения списка">{values.map((o) => (
        <li key={o.v}><button type="button" className={CHIP[o.c]} aria-haspopup="dialog" aria-label={`${o.v}, цвет ${COLOR_RU[o.c]}`} onClick={() => setPaint(o)}>{o.v}<Icon n="chev" /></button>
          <button type="button" className="p-ib" aria-label={`Убрать «${o.v}»`} onClick={() => onChange(values.filter((y) => y !== o))}><Icon n="x" /></button></li>
      ))}</ul>
      <div className="p-add"><input className="inp p-x" value={text} placeholder="Новое значение" aria-label="Новое значение" autoComplete="off" enterKeyHint="done" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); push(); } }} />
        <button type="button" className="btn" disabled={!text.trim()} onPointerDown={(e) => e.preventDefault()} onClick={push}>Добавить</button></div>
      {paint && <Sheet title={`Цвет «${paint.v}»`} onClose={() => setPaint(null)}>
        {COLORS.map((c: Color) => <button key={c} type="button" className={"p-li ic" + (c === paint.c ? " on" : "")} aria-pressed={c === paint.c} onClick={() => { onChange(values.map((y) => (y === paint ? { ...y, c } : y))); setPaint(null); }}><i className="p-dot" style={{ background: DOT[c] }} /><span className="p-x"><b>{COLOR_RU[c]}</b></span>{c === paint.c && <Icon n="check" />}</button>)}
      </Sheet>}
    </div>
  );
}

// ---------- импорт ----------

export function PhoneImport() {
  const { reg, stub } = useReg();
  return reg ? <Import key={reg.id} reg={reg} /> : stub;
}

const SEP: Record<string, string> = { "точка с запятой": "«;»", запятая: "«,»", черта: "«|»", табуляция: "табуляция" };
/** «20 строк, разделитель «;»»; у списка без разделителя — только сколько строк */
const size = (n: number, sep: string) => `${n} ${plural(n, "строка", "строки", "строк")}${SEP[sep] ? `, разделитель ${SEP[sep]}` : ""}`;

function Import({ reg }: { reg: Registry }) {
  const back = useBack(`/r/${reg.id}`);
  const x = useImport(reg, back, !!reg.opts.empty?.paste);
  const file = useRef<HTMLInputElement>(null);
  const [col, setCol] = useState<number | null>(null);
  const { pv, res } = x;
  const own = reg.fields.filter((f) => !f.opts.auto && !f.opts.sys);
  const to = (i: number) => own.find((f) => f.id === x.map[String(i)]);
  const bar = <Bar back={`/r/${reg.id}`} title="Импорт CSV" sub={<small>в реестр «{reg.name}»</small>} />;
  if (res) return (
    <>
      {bar}
      <main>
        <p className="p-lead p-all">Добавлено {res.created}, обновлено {res.updated}, пропущено {res.skipped}. Весь импорт отменяется одной кнопкой в журнале.</p>
        {res.errors.length > 0 && <section className="p-sec"><div className="p-sh"><h2>Пропущенные строки</h2><span className="c">{res.errors.length}</span></div>
          {res.errors.map((e) => <div key={e.line} className="p-hist"><time>{e.line}</time><span className="p-x">{e.error}</span></div>)}</section>}
      </main>
      <div className="p-foot"><button className="btn pri grow" onClick={back}>К списку</button></div>
    </>
  );
  const seg = (m: "file" | "paste", label: string) => <button type="button" className={m === x.mode ? "on" : ""} aria-pressed={m === x.mode} onClick={() => x.setMode(m)}>{label}</button>;
  const ex = (i: number) => { const v = (pv?.rows || []).map((r) => r[i]).filter(Boolean); return v.length ? v.slice(0, 2).join(", ") + (v.length > 2 ? "…" : "") : "пусто"; };
  return (
    <>
      {bar}
      <main className="p-pad">
        <div className="seg" role="group" aria-label="Откуда взять записи">{seg("file", "Файл")}{seg("paste", "Вставить список")}</div>
        <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void x.pickFile(f); }} />
        {x.mode === "file" ? (x.source ? (
          <div className="p-filec"><span className="p-x"><b>{x.source}</b><small>{pv ? size(pv.total, pv.delimiter) : "читаю…"}</small></span><button className="btn sm" onClick={() => file.current?.click()}>Другой файл</button></div>
        ) : (
          <><button className="btn wide p-go" onClick={() => file.current?.click()}>Выбрать файл</button><p className="p-foothint">CSV или TSV: таблицу Excel сохраните как CSV. Разделитель и кодировка найдутся сами.</p></>
        )) : <Grow className="inp p-paste" rows={4} max={220} value={x.text} aria-label="Список для импорта" autoCapitalize="none" spellCheck={false} placeholder={"Одна строка — одна запись:\nmp-ru-120\nmp-ru-121"} onChange={(e) => x.paste(e.target.value)} />}
        {pv && x.text.trim() && (
          <>
            {x.mode === "paste" && <p className="p-foothint">{size(pv.total, pv.delimiter)}</p>}
            <Toggle label="Первая строка — заголовки" on={!!x.header} onFlip={() => x.setHeader(!x.header)} />
            <div className="p-sh p-gap2"><h2>Куда загрузить</h2></div>
            {pv.columns.map((c) => (
              <div key={c.index} className="p-map"><span className="p-x"><b>{c.name}</b><small>{ex(c.index)}</small></span>
                <button type="button" className="inp p-slc" aria-haspopup="dialog" aria-label={`Поле для «${c.name}»: ${to(c.index)?.name || "не загружать"}`} onClick={() => setCol(c.index)}><span className={to(c.index) ? "" : "muted"}>{to(c.index)?.name || "не загружать"}</span><Icon n="chev" /></button></div>
            ))}
            <p className="p-note p-go">{x.key ? `Если ${low(x.key.name)} уже есть в реестре, запись обновится, а не добавится второй раз.` : "Все строки станут новыми записями."}</p>
          </>
        )}
      </main>
      <div className="p-foot"><button className="btn" onClick={back}>Отмена</button><button className="btn pri grow" disabled={!pv || !x.used || x.busy || !x.text.trim()} onClick={() => void x.run()}>{x.busy ? "Загружаю…" : pv ? `Загрузить ${pv.total} ${plural(pv.total, "строку", "строки", "строк")}` : "Загрузить"}</button></div>
      {col !== null && <PickSheet<number | null> title={`Куда загрузить «${pv?.columns.find((c) => c.index === col)?.name}»`} value={x.map[String(col)] ?? null} onPick={(v) => x.to(col, v)} onClose={() => setCol(null)}
        items={[{ v: null, label: "Не загружать" }, ...own.map((f) => ({ v: f.id as number | null, label: f.name, note: low(f.kind_ru) }))]} />}
    </>
  );
}

// ---------- новый реестр ----------

const FIRST: FieldDraft = { name: "Название", kind: "text", opts: {}, unique: false, required: true, in_table: true };
const asField = (d: FieldDraft): RegField => ({ ...d, id: 0, pos: 0, kind_ru: "", warning: null });

export function PhoneRegistryNew() {
  const nav = useNavigate();
  const back = useBack("/more");
  const acts = useNewRegistry();
  const [meta] = useData(api.regMeta);
  const [name, setName] = useState("");
  const [fields, setFields] = useState<FieldDraft[]>([FIRST]);
  const [open, setOpen] = useState<number | "ask" | null>(null);
  const [busy, setBusy] = useState(false);
  const shut = () => setOpen(null);
  const made = async (p: Promise<Registry | null>) => { setBusy(true); const r = await p; if (r) nav(`/r/${r.id}`, { replace: true }); else setBusy(false); };
  const tpls = (meta?.templates || []).filter((t) => !t.exists);
  const at = typeof open === "number" ? open : -1;
  if (!meta) return <><Bar back="/more" title="Новый реестр" /><main><Wait /></main></>;
  return (
    <>
      <Bar back="/more" title="Новый реестр" />
      <main>
        <div className="p-pad"><label className="field">Название<input className="inp" value={name} placeholder="Например: SIM-карты" autoComplete="off" enterKeyHint="done" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
          <span className="p-cap">Поля, первое — название записи</span></div>
        {fields.map((f, i) => <button key={i} className="p-li" aria-haspopup="dialog" onClick={() => setOpen(i)}><span className="p-x"><b className="w4">{f.name}</b></span><span className="r">{low(KINDS.find(([k]) => k === f.kind)![1])}</span></button>)}
        <div className="p-pad p-gap2"><button className="btn" aria-haspopup="dialog" onClick={() => setOpen(fields.length)}><Icon n="plus" />Поле</button>
          <div className="p-note acc p-go">Или опишите словами: «SIM-карты: номер, оператор, баланс, продлить до». Гермес покажет поля на подтверждение.<div className="p-btns p-gap2"><button className="btn" aria-haspopup="dialog" onClick={() => setOpen("ask")}>Описать Гермесу</button></div></div></div>
        {tpls.length > 0 && <section className="p-sec full"><div className="p-sh"><h2>Заготовки</h2></div>
          {tpls.map((t) => <div key={t.key} className="p-li ic"><Icon n={t.icon} /><span className="p-x"><b>{t.name}</b><small>{ABOUT[t.key]}</small></span><button className="btn sm" aria-label={`Завести «${t.name}»`} disabled={busy} onClick={() => void made(acts.fromTemplate(t.key))}>Завести</button></div>)}</section>}
      </main>
      <div className="p-foot"><button className="btn" onClick={back}>Отмена</button><button className="btn pri grow" disabled={busy || !name.trim()} onClick={() => void made(acts.create(name.trim(), fields))}>Создать реестр</button></div>
      {at >= 0 && <FieldSheet key={at} reg={null} field={fields[at] ? asField(fields[at]) : null} regs={meta.items} keep={(f) => setFields((xs) => (xs[at] ? xs.map((y, i) => (i === at ? f : y)) : [...xs, f]))}
        onDrop={fields[at] && fields.length > 1 ? () => { setFields((xs) => xs.filter((_, i) => i !== at)); shut(); } : undefined} onClose={shut} />}
      {open === "ask" && <TextSheet title="Описать Гермесу" sub="покажет поля на «Подтвердить»" value="" rows={3} placeholder="Например: SIM-карты: номер, оператор, баланс, продлить до" button="Отправить" onSave={acts.ask} onClose={shut} />}
    </>
  );
}
