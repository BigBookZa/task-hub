// «Слежение» (1.9.9): слова состояний, форма адреса, выбор программ и действия — общие для компьютера (pages/Watch) и
// телефона (phone/Watch). Макеты — mockups/watch.html и mockups/phone/watch.html.
import { useEffect, useState } from "react";
import { api, type WatchCard, type WatchItem, type WatchKind } from "../api";
import { plural, when } from "../util";
import { useData, useUi } from "./ui";

const NB = "\u00a0";
export const isAddr = (x: { kind: WatchKind }) => x.kind === "site" || x.kind === "port";

/** Сколько прошло: «12 мин», «3 ч», «2 дня». */
export function ago(ts: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - Date.parse(ts)) / 60000));
  if (m < 1) return "меньше минуты";
  if (m < 60) return `${m}${NB}мин`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}${NB}ч` : `${Math.floor(h / 24)}${NB}${plural(Math.floor(h / 24), "день", "дня", "дней")}`;
}
export const checkedAgo = (x: WatchItem) => (!x.checked_at ? "ещё не проверяли" : Date.now() - Date.parse(x.checked_at) < 60000 ? "только что" : `${ago(x.checked_at)} назад`);
const hm = (ts: string) => new Date(ts).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
export const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const daysRu = (n: number) => `${n}${NB}${plural(n, "день", "дня", "дней")}`;
export const gb = (b: number) => (b / 2 ** 30).toLocaleString("ru-RU", { maximumFractionDigits: b < 100 * 2 ** 30 ? 1 : 0 });

/** Цвет точки и слова состояния. Слова полные: цвет — только подсказка. */
export function stateOf(x: WatchItem): { dot: string; chip: string; text: string } {
  if (x.state === "off") return { dot: "off", chip: "", text: x.kind === "units" && x.enabled ? "не выбраны" : "не следим" };
  if (x.state === "paused") return { dot: "off", chip: "", text: `пауза до ${hm(x.paused_until!)}` };
  if (x.state === "new") return { dot: "off", chip: "", text: "ещё не проверяли" };
  if (x.state === "trying") return { dot: "amb", chip: "amb", text: "проверяем ещё раз" };
  if (x.state === "bad") return { dot: "red", chip: "red", text: x.kind === "disk" ? "мало места" : x.kind === "units" ? "не все запущены" : `не отвечает ${x.since ? ago(x.since) : ""}`.trim() };
  if (x.state === "cert") return { dot: "amb", chip: "amb", text: x.cert_days! > 0 ? `сертификат, ${daysRu(x.cert_days!)}` : "сертификат истекает" };
  return { dot: "", chip: "teal", text: x.kind === "disk" ? "в норме" : x.kind === "units" ? "работают" : "работает" };
}

/** Подпись под названием в списке. */
export function subOf(x: WatchItem): string {
  if (x.kind === "disk") return x.value?.free != null ? `свободно ${gb(x.value.free)} из ${gb(x.value.total!)}${NB}ГБ · предупредить от ${x.warn}${NB}%` : `предупредить от ${x.warn}${NB}%`;
  if (x.kind === "units") {
    if (!x.units.length) return "выберите, за какими следить";
    const down = x.units.filter((u) => x.value?.down?.includes(u.u)).map((u) => u.n);
    return down.length ? `не запущено: ${down.join(", ")}` : x.units.map((u) => u.n).join(", ");
  }
  if ((x.state === "bad" || x.state === "trying") && x.error) return `${x.short} · ${x.error}`;
  return x.cert_until ? `${x.short} · сертификат до ${dmy(x.cert_until)}` : x.short!;
}

export const eventText = (e: WatchCard["events"][number], x: WatchCard) => {
  if (e.kind !== "down") return e.text;
  if (!isAddr(x)) return e.text + (e.took ? `, ${e.took}` : "");
  const what = e.took ? "не отвечал" : "не отвечает";
  return e.took ? `${what} ${e.took}${e.text ? ": " + e.text : ""}` : `${what}: ${e.text}`;
};
export const eventWhen = (e: WatchCard["events"][number], today: string) => when(e.at, today);

/** Полоска последних суток: час — столбик. */
export function Day24({ x }: { x: WatchItem }) {
  const bad = x.hours.filter((h) => h === 0).length;
  return (
    <span className="w24" role="img" aria-label={bad ? `За сутки сбои в ${bad} ${plural(bad, "часе", "часах", "часах")} из 24` : "За сутки сбоев не было"} title="Последние 24 часа">
      {x.hours.map((h, i) => <i key={i} className={h === 0 ? "f" : h === null ? "n" : ""} />)}
    </span>
  );
}

/** Время на экране идёт само: «не отвечает 12 мин» не застывает. */
export function useTicker() {
  const [, set] = useState(0);
  useEffect(() => { const t = window.setInterval(() => set((n) => n + 1), 20000); return () => window.clearInterval(t); }, []);
}

/** Действия с сообщениями: проверить, пауза, включить, удалить. */
export function useWatchActs() {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const wrap = async <T,>(f: () => Promise<T>, say?: (r: T) => string): Promise<T | undefined> => {
    setBusy(true);
    try { const r = await f(); if (say) ui.toast(say(r)); return r; } catch (e) { ui.fail(e); return undefined; } finally { setBusy(false); }
  };
  const told = (r: WatchCard) => (r.error ? `«${r.name}»: ${r.error}` : `«${r.name}»: ${stateOf(r).text}`);
  return {
    busy,
    check: (x: WatchItem) => wrap(() => api.watchCheck(x.id), told),
    checkAll: () => wrap(api.watchCheckAll, (r) => (r.bad ? `Проверено, не в порядке: ${r.bad}` : "Проверено, всё в порядке")),
    pause: (x: WatchItem, hours: number) => wrap(() => api.watchPause(x.id, hours), () => (hours ? `«${x.name}»: пауза на час` : `«${x.name}»: снова следим`)),
    enable: (x: WatchItem, enabled: boolean) => wrap(() => api.watchPatch(x.id, { enabled }), () => (enabled ? `«${x.name}»: снова следим` : `«${x.name}»: больше не следим`)),
    remove: (x: WatchItem) => wrap(() => api.watchDelete(x.id), () => `Удалено: «${x.name}»`),
  };
}

/** Поля адреса, диска и программ. save — true, если сохранилось. */
export function useWatchForm(cur: WatchCard | undefined, onDone: (x: WatchCard) => void) {
  const ui = useUi();
  const [f, setF] = useState({ kind: (cur?.kind ?? "site") as WatchKind, name: cur?.name ?? "", target: cur?.target ?? "", word: cur?.word ?? "",
    cert: cur?.cert ?? true, task: cur?.task ?? true, night: cur?.night ?? false, warn: String(cur?.warn ?? 90), units: cur?.units ?? [] });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (p: Partial<typeof f>) => { setErr(""); setF((v) => ({ ...v, ...p })); };
  const addr = isAddr(f);
  const ready = addr ? !!f.target.trim() : f.kind === "disk" ? /^\d{2}$/.test(f.warn.trim()) : true;
  const save = async () => {
    setBusy(true);
    setErr("");
    const same = { task: f.task, night: f.night };
    const body: Record<string, unknown> = addr ? { kind: f.kind, name: f.name.trim(), target: f.target.trim(), word: f.kind === "site" ? f.word.trim() : "", cert: f.cert, ...same }
      : f.kind === "disk" ? { warn: Number(f.warn), ...same } : { units: f.units, ...same };
    if (cur && addr && !f.name.trim()) delete body.name;
    try {
      const x = cur ? await api.watchPatch(cur.id, body) : await api.watchCreate(body);
      ui.toast(x.error ? `Сохранено. «${x.name}»: ${x.error}` : `Сохранено. «${x.name}»: ${stateOf(x).text}`);
      onDone(x);
    } catch (e) { setErr((e as Error).message || "Не сохранилось"); setBusy(false); }
  };
  return { f, set, busy, err, addr, ready, save };
}
export type WatchForm = ReturnType<typeof useWatchForm>;

/** Программы сервера на выбор: выбранные раньше остаются в списке, даже если сейчас не запущены. */
export function useUnits(form: WatchForm) {
  const [d, , err] = useData(api.watchUnits);
  const known = d?.items || [];
  const all = [...form.f.units.filter((u) => !known.some((k) => k.u === u.u)).map((u) => ({ ...u, on: false })), ...known];
  const has = (u: string) => form.f.units.some((x) => x.u === u);
  const flip = (u: { u: string; n: string }) => form.set({ units: has(u.u) ? form.f.units.filter((x) => x.u !== u.u) : [...form.f.units, { u: u.u, n: u.n }] });
  return { all, has, flip, loading: !d && !err, failed: !!err };
}
