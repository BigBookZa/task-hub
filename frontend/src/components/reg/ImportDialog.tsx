// Импорт: CSV-файл или вставка списка (строка — запись). Предпросмотр первых строк, выбор колонка → поле,
// совпадение по уникальному полю обновляет запись. Весь импорт откатывается одним «Откатить».
import { useEffect, useRef, useState } from "react";
import { api, type ImportPreview, type ImportResult, type Registry } from "../../api";
import { plural } from "../../util";
import { Dialog, useUi } from "../ui";

/** Файл в UTF-8 или в Windows-1251 (выгрузка из Excel). */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf = new TextDecoder("utf-8").decode(buf);
  return utf.includes("\ufffd") ? new TextDecoder("windows-1251").decode(buf) : utf;
}

export function ImportDialog({ reg, onClose, startPaste }: { reg: Registry; onClose: () => void; startPaste?: boolean }) {
  const ui = useUi();
  const [mode, setMode] = useState<"file" | "paste">(startPaste ? "paste" : "file");
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [pv, setPv] = useState<ImportPreview | null>(null);
  const [header, setHeader] = useState<boolean | undefined>(undefined);
  const [map, setMap] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ImportResult | null>(null);
  // для какого текста и заголовков уже есть предпросмотр: заголовки, которые угадал сам предпросмотр, второго запроса
  // не делают — иначе его ответ сбрасывал колонки, выбранные сразу после загрузки файла
  const shown = useRef("");
  useEffect(() => {
    if (!text.trim()) { setPv(null); shown.current = ""; return; }
    if (shown.current === `${header}|${text}`) return;
    let alive = true;
    const t = window.setTimeout(() => {
      api.importPreview(reg.id, text, header).then((p) => {
        if (!alive) return; // текст или заголовки уже сменились — ждём ответ на новые
        shown.current = `${header ?? p.header}|${text}`;
        setPv(p);
        if (header === undefined) setHeader(p.header);
        setMap(Object.fromEntries(p.columns.map((c) => [String(c.index), c.field_id])));
      }, (e) => { if (alive) ui.fail(e); });
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, header, reg.id]);
  const key = reg.fields.find((f) => f.unique && Object.values(map).includes(f.id));
  const run = async () => {
    if (!pv) return;
    setBusy(true);
    try {
      const r = await api.importRun(reg.id, { text, header: !!header, mapping: map, source: mode === "file" ? source : "" });
      setRes(r);
      if (r.created || r.updated) {
        ui.toast(`Импорт: ${r.created} новых${r.updated ? `, ${r.updated} обновлено` : ""}${r.skipped ? `, ${r.skipped} пропущено` : ""}`, { undoLast: true });
      }
      if (!r.skipped) onClose();
    } catch (e) { ui.fail(e); } finally { setBusy(false); }
  };
  const used = Object.values(map).filter(Boolean).length;
  return (
    <Dialog title={`Импорт в «${reg.name}»`} onClose={onClose} width={760}
      foot={<>
        {pv && <span className="muted sm sp">{key ? `Совпадение по «${key.name}» обновит запись, а не добавит вторую.` : "Все строки станут новыми записями."}</span>}
        <button className="btn" onClick={onClose}>{res ? "Закрыть" : "Отмена"}</button>
        {!res && <button className="btn pri" disabled={!pv || !used || busy} onClick={run}>
          {pv ? `Загрузить ${pv.total} ${plural(pv.total, "строку", "строки", "строк")}` : "Загрузить"}</button>}
      </>}>
      {res ? (
        <div className="imp-res">
          <p>Добавлено {res.created}, обновлено {res.updated}, пропущено {res.skipped}. «Отменить» в сообщении внизу откатит весь импорт.</p>
          {res.errors.length > 0 && <ul className="conflicts">{res.errors.map((e) => <li key={e.line}>Строка {e.line}: {e.error}</li>)}</ul>}
        </div>
      ) : (<>
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={mode === "file"} className={mode === "file" ? "on" : ""} onClick={() => setMode("file")}>CSV-файл</button>
          <button role="tab" aria-selected={mode === "paste"} className={mode === "paste" ? "on" : ""} onClick={() => setMode("paste")}>Вставить список</button>
        </div>
        {mode === "file" ? (
          <label className="drop-file">
            <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setSource(f.name); setHeader(undefined); setText(await readText(f));
            }} />
            <b>{source || "Выберите файл"}</b><span className="muted sm">CSV или TSV, разделитель найдётся сам: «;», «,», табуляция. Первая строка — заголовки, если совпадают с полями.</span>
          </label>
        ) : (
          <textarea className="inp paste" rows={5} value={text} placeholder={"Одна строка — одна запись, например:\nmp-ru-120\nmp-ru-121\n…или строки из таблицы, скопированные из Excel"}
            aria-label="Список для импорта" onChange={(e) => { setHeader(undefined); setText(e.target.value); }} />
        )}
        {pv && (<>
          <div className="imp-h">
            <span className="muted sm">{pv.total} {plural(pv.total, "строка", "строки", "строк")} · разделитель: {pv.delimiter}</span>
            <label className="rowtg sm"><button type="button" className={"tog" + (header ? " on" : "")} role="switch" aria-checked={!!header}
              onClick={() => setHeader(!header)} /><span>Первая строка — заголовки</span></label>
          </div>
          <div className="imp-tbl">
            <table className="tbl">
              <thead><tr>{pv.columns.map((c) => (
                <th key={c.index}>
                  <select className="inp" aria-label={`Колонка «${c.name}»`} value={map[String(c.index)] ?? ""}
                    onChange={(e) => setMap({ ...map, [String(c.index)]: e.target.value ? +e.target.value : null })}>
                    <option value="">не загружать</option>
                    {reg.fields.filter((f) => !f.opts.auto).map((f) => <option key={f.id} value={f.id}>→ {f.name}</option>)}
                  </select>
                  <small>{c.name}</small>
                </th>))}</tr></thead>
              <tbody>{pv.rows.map((r, i) => <tr key={i}>{pv.columns.map((c) => <td key={c.index}>{r[c.index] ?? ""}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </>)}
      </>)}
    </Dialog>
  );
}
