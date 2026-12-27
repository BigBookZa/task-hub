// «Новая задача» шторкой (макеты mockups/phone/new.html и new-list.html): разбор названия тот же, что в окне на компьютере.
import { useRef, useState } from "react";
import { Marks, useNewTask } from "../components/NewTask";
import { Icon } from "../components/Icon";
import { dur, hh, PART_RU, PART_TITLE, plural, relDay } from "../util";
import type { Part } from "../api";
import { DaySeg, Grow, PickSheet, Sheet } from "./ui";

const PARTS: Part[] = ["morning", "day", "evening"];

export function PhoneNewTask({ today, day, type: of, onClose }: { today: string; day: string | null; type?: number; onClose: () => void }) {
  const n = useNewTask(today, day, onClose, of);
  const { lines, line, p, parts, shownDay, shownPart, types, typeId } = n;
  const area = useRef<HTMLTextAreaElement>(null);
  const [pick, setPick] = useState<"part" | "type" | "rep" | null>(null);
  const range = (x: Part) => (parts?.[x] ? `${hh(parts[x][0])}–${hh(parts[x][1])}` : "");

  if (lines) {
    return (
      <Sheet title="Новые задачи" sub="каждая строка — задача, лишние снимите" onClose={onClose}>
        <ul className="p-cl flat" aria-label="Список задач">
          {lines.map((l) => {
            const x = n.read(l);
            const when = n.dayOf(x);
            const note = [when ? relDay(when, today) : "без даты", x.time || (x.part ? PART_RU[x.part] : ""), x.est ? dur(x.est) : "", x.rep ? n.repText(x.rep) : ""].filter(Boolean).join(" · ");
            return (
              <li key={l.id} className="p-it">
                <button className={"p-cb" + (l.on ? " on" : "")} role="checkbox" aria-checked={l.on} aria-label={`Добавить: ${l.text}`} onClick={() => n.edit(l.id, (y) => ({ ...y, on: !y.on }))}><i><Icon n="check" /></i></button>
                <span className={"p-x" + (l.on ? "" : " muted")}>{x.title || l.text}<small>{l.on ? note : "не добавлять"}</small></span>
              </li>
            );
          })}
        </ul>
        <div className="p-pad">
          <span className="p-cap">Когда — для строк без своей даты</span>
          <DaySeg today={today} value={n.d} onPick={n.pickDay} />
          <button className="btn pri wide p-go" disabled={n.busy || !n.ready.length} onClick={n.saveAll}>Добавить {n.ready.length} {plural(n.ready.length, "задачу", "задачи", "задач")}</button>
          <button className="btn ghost wide" onClick={n.single}>Одной задачей</button>
        </div>
      </Sheet>
    );
  }

  const type = types?.find((t) => t.id === typeId);
  return (
    <>
      <Sheet title="Новая задача" onClose={onClose}>
        <div className="p-pad">
          <Grow ref={area} className="inp" rows={2} autoFocus value={line.text} aria-label="Название" enterKeyHint="done" autoComplete="off"
            placeholder={typeId ? "по умолчанию — из типа" : "Что сделать? Например, «завтра в 15:30, 20 мин»"}
            onChange={(e) => { const v = e.target.value.replace(/\s*\n\s*/g, " "); n.setLine((l) => ({ ...l, text: v })); }} onPaste={n.paste}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void n.save(false); } }} />
          <div className="p-chips p-marks" aria-live="polite">{p.marks.length > 0 && <Marks p={p} onDrop={(k) => { n.setLine((l) => n.drop(l, k)); area.current?.focus(); }} />}</div>
          <DaySeg today={today} value={shownDay} onPick={n.pickDay} />
          {/* три в ряд: с клавиатурой шторка помещается целиком */}
          <div className="p-f3">
            <button className="inp p-slc" aria-haspopup="dialog" aria-label={shownPart ? `${PART_TITLE[shownPart]} · ${range(shownPart)}` : undefined} onClick={() => setPick("part")}><span className={shownPart ? "" : "muted"}>{shownPart ? PART_TITLE[shownPart] : "Часть дня"}</span></button>
            <button className="inp p-slc" aria-haspopup="dialog" onClick={() => setPick("type")}><span className={type ? "" : "muted"}>{type?.name || "Тип задачи"}</span></button>
            <button className="inp p-slc p-rep" aria-haspopup="dialog" aria-label={n.shownRep ? `Повтор: ${n.repText(n.shownRep)}` : "Повтор"} onClick={() => setPick("rep")}><span className={n.shownRep ? "" : "muted"}>{n.shownRep ? n.repText(n.shownRep) : "Повтор"}</span></button>
          </div>
          <div className="p-btns p-go">
            <button className="btn" disabled={n.busy || (!p.title && !typeId)} onClick={() => n.save(true)}>Создать и открыть</button>
            <button className="btn pri grow" disabled={n.busy || (!p.title && !typeId)} onClick={() => n.save(false)}>Добавить</button>
          </div>
        </div>
      </Sheet>
      {pick === "part" && (
        <PickSheet<Part | ""> title="Часть дня" value={shownPart || ""} onClose={() => setPick(null)} onPick={(v) => n.pickPart(v || null)}
          items={[{ v: "", label: "Без части дня" }, ...PARTS.map((x) => ({ v: x, label: PART_TITLE[x], note: range(x) }))]} />
      )}
      {pick === "rep" && (
        <PickSheet<number> title="Повтор" sub="другой повтор — в карточке задачи" value={p.rep ? -2 : n.rep} onClose={() => setPick(null)} onPick={(v) => { if (v !== -2) n.pickRep(v); }}
          items={[{ v: -1, label: "Не повторять" }, ...(p.rep ? [{ v: -2, label: n.repText(p.rep), note: "из названия" }] : []), ...n.picks.map((r, k) => ({ v: k, label: n.repText(r) }))]} />
      )}
      {pick === "type" && (
        <PickSheet<number | ""> title="Тип задачи" sub="подставит подсказку, чек-лист и оценку" value={typeId} onClose={() => setPick(null)} onPick={(v) => n.setTypeId(v)}
          items={[{ v: "", label: "Без типа" }, ...(types || []).map((t) => ({ v: t.id, label: t.name, note: t.estimate_min ? dur(t.estimate_min) : undefined }))]} />
      )}
    </>
  );
}
