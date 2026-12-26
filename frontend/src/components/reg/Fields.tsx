// Поля реестра: список с «Обязательное» и «В таблице», перестановка перетаскиванием, справа — «Новое поле»
// или правка выбранного: смена типа только на совместимый, с подсчётом значений, которые не переживут смену.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Color, type FieldKind, type RegField, type Registry, type Repeat, type StatusValue } from "../../api";
import { CHIP, COMPAT, KIND_GLYPH, KIND_HINT, REMIND, remindRu, REPEAT_RU, SECRET_RE } from "../../reg";
import { plural } from "../../util";
import { Icon } from "../Icon";
import { useData, useUi } from "../ui";

export const KINDS: [FieldKind, string][] = [["text", "Текст"], ["number", "Число"], ["money", "Деньги"], ["date", "Дата"],
  ["reminder", "Дата с напоминанием"], ["status", "Список-статус"], ["flag", "Флажок"], ["url", "Ссылка (URL)"],
  ["ref", "Ссылка на запись"], ["tasklink", "Ссылка на задачу или цепочку"]];
export const COLORS: Color[] = ["gray", "teal", "amber", "red", "blue", "violet"];
export const COLOR_RU: Record<Color, string> = { gray: "серый", teal: "зелёный", amber: "жёлтый", red: "красный", blue: "синий", violet: "фиолетовый" };

/** Чем поле особенное: «уникальное · колонки доски». */
export function fieldMarks(reg: Registry, f: RegField) {
  const s: string[] = [];
  if (f.unique) s.push("уникальное");
  if (reg.board_field === f.id) s.push("колонки доски");
  if (f.opts.auto) s.push("ставится само");
  if (f.opts.sub) s.push("подпись под названием");
  if (reg.pay?.reminder === f.id) s.push("кнопка «Оплачено»");
  return s.join(" · ");
}
/** «каждый месяц», «каждую неделю» */
export const repeatRu = (k: Repeat) => (k === "none" ? "без повтора" : `каждый ${REPEAT_RU[k]}`.replace("каждый неделя", "каждую неделю"));
/** Новое значение списка: цвет — следующий по кругу; повтор и пустое не добавляются. */
export const addValue = (xs: StatusValue[], text: string) => {
  const v = text.trim();
  return !v || xs.some((x) => x.v.toLowerCase() === v.toLowerCase()) ? xs : [...xs, { v, c: COLORS[(xs.length + 1) % COLORS.length] }];
};
/** «Изменить тип»: что станет со значениями, которые в новый тип не превратятся. */
export const lostText = (p: { bad: number; examples: string[] }, kind: FieldKind): [string, string] => [
  `${p.bad} ${plural(p.bad, "значение не превратится", "значения не превратятся", "значений не превратятся")}`,
  ` в «${KINDS.find(([k]) => k === kind)![1]}» и станут пустыми: ${p.examples.map((x) => `«${x}»`).join(", ")}. Откат вернёт их.`];

function Values({ f, names }: { f: RegField; names: Record<number, string> }) {
  if (f.kind === "status") {
    const vs = f.opts.values || [];
    return <div className="vals">{vs.slice(0, 5).map((o) => <span key={o.v} className={CHIP[o.c]}>{o.v}</span>)}
      {vs.length > 5 && <span className="muted sm">ещё {vs.length - 5}</span>}</div>;
  }
  if (f.kind === "ref") return <>реестр <Link to={`/r/${f.opts.registry_id}`}>«{names[f.opts.registry_id!] || "?"}»</Link> · одна запись</>;
  if (f.kind === "tasklink") return <span className="muted">задача или цепочка любого шаблона</span>;
  if (f.kind === "reminder") return <span className="muted">задача {f.opts.remind == null ? "— как в настройках" : remindRu(f.opts.remind)} · {REPEAT_RU[f.opts.repeat || "month"]}</span>;
  if (f.kind === "date" && f.opts.auto) return <span className="muted">{f.opts.auto === "created" ? "дата создания" : "дата последней правки"}</span>;

  return <span className="muted">—</span>;
}

/** Значения списка: подпись и цвет, добавить, убрать. */
function StatusValues({ values, onChange }: { values: StatusValue[]; onChange: (v: StatusValue[]) => void }) {
  const [add, setAdd] = useState("");
  const push = () => {
    const next = addValue(values, add);
    if (next === values) return;
    onChange(next);
    setAdd("");
  };
  return (
    <div className="svals">
      {values.map((o, i) => (
        <div key={i} className="sv">
          <select className="inp" aria-label={`Цвет «${o.v}»`} value={o.c} onChange={(e) => onChange(values.map((x, j) => j === i ? { ...x, c: e.target.value as Color } : x))}>
            {COLORS.map((c) => <option key={c} value={c}>{COLOR_RU[c]}</option>)}
          </select>
          <span className={CHIP[o.c]}>{o.v}</span>
          <button className="btn sm ghost" aria-label={`Убрать «${o.v}»`} onClick={() => onChange(values.filter((_, j) => j !== i))}><Icon n="x" size={13} /></button>
        </div>
      ))}
      <div className="sv"><input className="inp" placeholder="Новое значение" value={add} aria-label="Новое значение списка"
        onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); push(); } }} />
        <button className="btn sm" onClick={push} disabled={!add.trim()}>Добавить</button></div>
    </div>
  );
}

/** Черновик поля: у нового реестра поля собираются до того, как он создан. */
export type FieldDraft = Pick<RegField, "name" | "kind" | "opts" | "unique" | "required" | "in_table">;

/** Поле без вида: название, тип и его параметры, что пропадёт при смене типа, сохранение и удаление. keep — реестра ещё нет:
 * поле не сохраняется, а отдаётся черновиком. */
export function useFieldForm({ reg, field, regs, onDone, keep }: {
  reg: Registry | null; field: RegField | null; regs: { id: number; name: string }[]; onDone: (id?: number) => void; keep?: (f: FieldDraft) => void;
}) {
  const ui = useUi();
  const [name, setName] = useState(field?.name || "");
  const [kind, setKind] = useState<FieldKind>(field?.kind || "text");
  const [values, setValues] = useState<StatusValue[]>(field?.opts.values || [{ v: "новый", c: "gray" }, { v: "готов", c: "teal" }]);
  const [target, setTarget] = useState<number | "">(field?.opts.registry_id ?? (regs.find((r) => r.id !== reg?.id)?.id || ""));
  const [remind, setRemind] = useState(field?.opts.remind ?? -1);  // -1 — как в «Настройках → Напоминания»
  const [repeat, setRepeat] = useState<Repeat>(field?.opts.repeat || "month");
  const [unique, setUnique] = useState(!!field?.unique);
  const [required, setRequired] = useState(!!field?.required);
  const [inTable, setInTable] = useState(field?.in_table ?? true);
  const [preview, setPreview] = useState<{ ok: number; bad: number; examples: string[] } | null>(null);
  useEffect(() => {
    setName(field?.name || ""); setKind(field?.kind || "text"); setUnique(!!field?.unique);
    setRequired(!!field?.required); setInTable(field?.in_table ?? true);
    setValues(field?.opts.values || [{ v: "новый", c: "gray" }, { v: "готов", c: "teal" }]);
    setRemind(field?.opts.remind ?? -1); setRepeat(field?.opts.repeat || "month"); setPreview(null);
    if (field?.opts.registry_id) setTarget(field.opts.registry_id);
  }, [field]);
  useEffect(() => {
    if (!field || kind === field.kind || keep) { setPreview(null); return; }
    api.kindPreview(field.id, kind).then(setPreview, () => setPreview(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, kind]);
  const allowed = field && !keep ? [field.kind, ...(COMPAT[field.kind] || [])] : KINDS.map(([k]) => k);
  const opts = () => {
    if (kind === "status") return { values };
    if (kind === "ref") return { registry_id: target || undefined };
    if (kind === "reminder") return { remind: remind < 0 ? null : remind, repeat };
    return {};
  };
  const changed = !!field && (name !== field.name || kind !== field.kind || unique !== !!field.unique || required !== !!field.required || inTable !== field.in_table
    || (kind === "status" && values !== field.opts.values) || (kind === "reminder" && (remind !== (field.opts.remind ?? -1) || repeat !== (field.opts.repeat || "month"))));
  const save = async (): Promise<boolean> => {
    if (keep || !reg) { keep?.({ name: name.trim(), kind, opts: opts(), unique, required, in_table: inTable }); onDone(); return true; }
    try {
      if (field) {
        const b: Partial<RegField> = { name };
        if (required !== field.required) b.required = required;
        if (inTable !== field.in_table) b.in_table = inTable;
        if (kind !== field.kind) b.kind = kind;
        if (unique !== field.unique) b.unique = unique;
        if (["status", "reminder"].includes(kind) && kind === field.kind) b.opts = opts();
        await api.patchField(field.id, b);
        ui.toast(preview?.bad ? `Тип изменён; ${preview.bad} ${plural(preview.bad, "значение", "значения", "значений")} очищено — «Отменить» вернёт` : "Поле сохранено", { undoLast: true });
        onDone(field.id);
      } else {
        const f = await api.addField(reg.id, { name, kind, opts: opts(), unique, required, in_table: inTable });
        ui.toast(`Добавлено поле «${f.name}»`, { undoLast: true });
        onDone();
        setName("");
      }
      return true;
    } catch (e) { ui.fail(e); return false; }
  };
  const del = async () => {
    if (!field) return;
    try { await api.deleteField(field.id); ui.toast(`Поле «${field.name}» удалено вместе со значениями`, { undoLast: true }); onDone(); } catch (e) { ui.fail(e); }
  };
  return { name, setName, kind, setKind, values, setValues, target, setTarget, remind, setRemind, repeat, setRepeat, unique, setUnique, required, setRequired,
    inTable, setInTable, preview, allowed, secret: SECRET_RE.test(name), ready: !!name.trim() && !(kind === "ref" && !target), changed, save, del };
}

function Panel({ reg, field, regs, onDone }: { reg: Registry; field: RegField | null; regs: { id: number; name: string }[]; onDone: (id?: number) => void }) {
  const { name, setName, kind, setKind, values, setValues, target, setTarget, remind, setRemind, repeat, setRepeat, unique, setUnique, preview, allowed, secret, ready, save, del } =
    useFieldForm({ reg, field, regs, onDone });
  return (
    <section className="panel nf" aria-label={field ? "Поле" : "Новое поле"}>
      <div className="ph"><b>{field ? `Поле «${field.name}»` : "Новое поле"}</b>
        {field && <button className="btn sm ghost r" onClick={() => onDone()}>Новое поле</button>}</div>
      <div className="pb">
        <div className="field"><label htmlFor="nf-name">Название</label>
          <input id="nf-name" className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, «Продлить до»"
            onKeyDown={(e) => e.key === "Enter" && name.trim() && void save()} /></div>
        {secret && <div className="warn"><b>Похоже на секрет.</b> Храните пароли, токены и ключи в менеджере паролей, а здесь — только название записи или ссылку на неё.</div>}
        <div className="field"><span id="nf-kind">Тип поля</span>
          <div className="types" role="radiogroup" aria-labelledby="nf-kind">
            {KINDS.filter(([k]) => allowed.includes(k)).map(([k, ru]) => (
              <button key={k} role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
                <i>{KIND_GLYPH[k]}</i>{ru}{KIND_HINT[k] && <small>{KIND_HINT[k]}</small>}</button>
            ))}
          </div>
          {field && <p className="muted sm">Тип меняется только на близкий: текст ↔ список и ссылка, число ↔ деньги, дата ↔ дата с напоминанием.</p>}
        </div>
        {preview && (preview.bad ? (
          <div className="warn"><b>{lostText(preview, kind)[0]}</b>{lostText(preview, kind)[1]}</div>
        ) : <p className="muted sm">Все {preview.ok} {plural(preview.ok, "значение", "значения", "значений")} переживут смену типа.</p>)}
        {kind === "status" && (!field || field.kind === "status") && <div className="field"><span>Значения</span><StatusValues values={values} onChange={setValues} /></div>}
        {kind === "ref" && !field && (
          <div className="field"><label htmlFor="nf-target">На какой реестр</label>
            <select id="nf-target" className="inp" value={target} onChange={(e) => setTarget(+e.target.value)}>
              {regs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></div>
        )}
        {kind === "reminder" && (!field || field.kind === "reminder") && (<>
          <div className="sub2">
            <div className="field"><label htmlFor="nf-rem">Задача и напоминание</label>
              <select id="nf-rem" className="inp" value={remind} onChange={(e) => setRemind(+e.target.value)}>
                <option value={-1}>как в настройках</option>
                {REMIND.map((n) => <option key={n} value={n}>{remindRu(n)}</option>)}</select></div>
            <div className="field"><label htmlFor="nf-rep">Повтор</label>
              <select id="nf-rep" className="inp" value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
                {(Object.keys(REPEAT_RU) as Repeat[]).map((k) => <option key={k} value={k}>{repeatRu(k)}</option>)}</select></div>
          </div>
          <p className="muted sm">У записи появится кнопка «Оплачено»: дата сдвинется на период. В выбранный день — задача «Оплатить» в «Мой день», строка в дайджесте и сообщение в Telegram.</p>
        </>)}
        {["text", "number", "url"].includes(kind) && (
          <label className="rowtg"><span>Уникальное — не бывает двух записей с одним значением; импорт по нему обновляет</span>
            <button type="button" className={"tog" + (unique ? " on" : "")} role="switch" aria-checked={unique} onClick={() => setUnique(!unique)} /></label>
        )}
        <div className="row-btns">
          <button className="btn pri" disabled={!ready} onClick={save}>{field ? "Сохранить" : "Добавить поле"}</button>
          {field ? <button className="btn danger" onClick={del}>Удалить поле</button> : <button className="btn" onClick={() => setName("")}>Отмена</button>}
        </div>
      </div>
    </section>
  );
}

export function Fields({ reg }: { reg: Registry }) {
  const ui = useUi();
  const [meta] = useData(api.regMeta);
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const names = Object.fromEntries((meta?.items || []).map((r) => [r.id, r.name]));
  const field = reg.fields.find((f) => f.id === sel) || null;
  const toggle = async (f: RegField, k: "required" | "in_table") => {
    try { await api.patchField(f.id, { [k]: !f[k] }); } catch (e) { ui.fail(e); }
  };
  const move = async (to: number) => {
    if (drag == null || drag === to) return;
    const ids = reg.fields.map((f) => f.id).filter((id) => id !== drag);
    ids.splice(ids.indexOf(to), 0, drag);
    setDrag(null);
    try { await api.reorderFields(reg.id, ids); } catch (e) { ui.fail(e); }
  };
  return (
    <div className="fw"><div className="fcols">
      <section className="panel">
        <table className="fl">
          <thead><tr><th /><th>Поле</th><th>Тип поля</th><th>Значения и связи</th><th>Обязательное</th><th>В таблице</th></tr></thead>
          <tbody>
            {reg.fields.map((f) => (
              <tr key={f.id} className={(sel === f.id ? "sel" : "") + (drag === f.id ? " drag" : "")} onClick={() => setSel(f.id)}
                draggable onDragStart={() => setDrag(f.id)} onDragEnd={() => setDrag(null)} onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); void move(f.id); }}>
                <td className="h" title="Перетащите, чтобы поменять порядок">⋮⋮</td>
                <td><b>{f.name}</b>{fieldMarks(reg, f) && <small>{fieldMarks(reg, f)}</small>}{f.warning && <small className="wtx">похоже на секрет</small>}</td>
                <td><span className="ty"><i>{KIND_GLYPH[f.kind]}</i>{f.kind_ru}</span></td>
                <td><Values f={f} names={names} /></td>
                <td onClick={(e) => e.stopPropagation()}><button className={"tog" + (f.required ? " on" : "")} role="switch" aria-checked={f.required}
                  aria-label={`«${f.name}» обязательное`} onClick={() => toggle(f, "required")} disabled={!!f.opts.auto} /></td>
                <td onClick={(e) => e.stopPropagation()}><button className={"tog" + (f.in_table ? " on" : "")} role="switch" aria-checked={f.in_table}
                  aria-label={`«${f.name}» в таблице`} onClick={() => toggle(f, "in_table")} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="note-safe"><Icon n="lock" />Поля для паролей, токенов и ключей не бывает. Если в названии поля «пароль», «токен» или «ключ», Task Hub предупредит.</div>
      </section>
      <Panel reg={reg} field={field} regs={meta?.items || []} onDone={(id) => setSel(id ?? null)} />
    </div></div>
  );
}
