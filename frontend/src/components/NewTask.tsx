// Окно «Новая задача»: название, когда, часть дня, тип. Тип подставляет подсказку, чек-лист и оценку.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type Part } from "../api";
import { PART_RU } from "../util";
import { DateSeg, Dialog, useData, useUi } from "./ui";

export function NewTask({ today, day, onClose, open = true }: { today: string; day?: string | null; onClose: () => void; open?: boolean }) {
  const ui = useUi();
  const nav = useNavigate();
  const [types] = useData(api.types);
  const [title, setTitle] = useState("");
  const [d, setD] = useState<string | null>(day === undefined ? today : day);
  const [part, setPart] = useState<Part | null>(null);
  const [typeId, setTypeId] = useState<number | "">("");
  const [busy, setBusy] = useState(false);

  const save = async (go: boolean) => {
    if (!title.trim() && !typeId) return;
    setBusy(true);
    try {
      const t = await api.createTask({ title, day: d, part, type_id: typeId || null });
      ui.toast(d ? `Задача на ${d === today ? "сегодня" : "выбранный день"}` : "Задача в беклоге", { undoLast: true });
      onClose();
      if (go) nav(`/task/${t.id}`);
    } catch (e) {
      ui.fail(e);
      setBusy(false);
    }
  };

  return (
    <Dialog title="Новая задача" onClose={onClose}
      foot={<>
        <button className="btn" disabled={busy} onClick={() => save(open)}>{open ? "Создать и открыть" : "Создать"}</button>
        <button className="btn pri" disabled={busy || (!title.trim() && !typeId)} onClick={() => save(false)}>Добавить</button>
      </>}>
      <div className="field">
        <label htmlFor="nt-title">Название</label>
        <input id="nt-title" className="inp" autoFocus value={title} placeholder={typeId ? "по умолчанию — из типа" : "Что сделать"}
          onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save(false)} />
      </div>
      <div className="field">
        <span>Когда</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <DateSeg today={today} value={d} onPick={setD} />
          <button className={"btn sm" + (d === null ? " pri" : "")} onClick={() => setD(null)}>Без даты</button>
        </div>
      </div>
      <div className="field">
        <span>Часть дня</span>
        <div className="seg" style={{ alignSelf: "flex-start" }}>
          {(["morning", "day", "evening"] as Part[]).map((p) => (
            <button key={p} className={part === p ? "on" : ""} onClick={() => setPart(part === p ? null : p)}>{PART_RU[p]}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="nt-type">Тип задачи</label>
        <select id="nt-type" className="inp" value={typeId} onChange={(e) => setTypeId(e.target.value ? Number(e.target.value) : "")}>
          <option value="">без типа</option>
          {(types || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
    </Dialog>
  );
}
