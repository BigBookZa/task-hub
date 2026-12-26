// Форматирование дат, времени и длительностей по-русски, в часовом поясе пользователя.
import type { Part, TaskBrief } from "./api";

// Метка во вкладке браузера («● Ждёт вас») — ставит строка состояния Гермеса, заголовок собирает main.tsx.
let titleMark = "";
const titleListeners = new Set<() => void>();
export const getTitleMark = () => titleMark;
export const setTitleMark = (m: string) => {
  if (m === titleMark) return;
  titleMark = m;
  titleListeners.forEach((f) => f());
};
export const onTitleMark = (f: () => void) => void titleListeners.add(f);

let TZ = "Asia/Yekaterinburg";
export const setTz = (tz: string) => void (TZ = tz);
export const tz = () => TZ;

const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export const parseDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => {
  const d = parseDay(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDay(d);
};
export const diffDays = (a: string, b: string) => Math.round((parseDay(a).getTime() - parseDay(b).getTime()) / 864e5);

/** «пн, 21 декабря» */
export const longDay = (iso: string) => {
  const d = parseDay(iso);
  return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
/** «21.12» */
export const shortDay = (iso: string) => iso.slice(8, 10) + "." + iso.slice(5, 7);
/** «пт, 25.12» */
export const wdShort = (iso: string) => `${WD[parseDay(iso).getUTCDay()].replace(/^./, (c) => c.toUpperCase())}, ${shortDay(iso)}`;
const WD_FULL = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
export const wdFull = (iso: string) => WD_FULL[parseDay(iso).getUTCDay()];
/** «22–26.12» или «21.12» */
export const range = (a: string | null, b: string | null) => {
  if (!a) return "";
  if (!b || b === a) return shortDay(a);
  return a.slice(5, 7) === b.slice(5, 7) ? `${a.slice(8, 10)}–${shortDay(b)}` : `${shortDay(a)}–${shortDay(b)}`;
};
/** «сегодня», «завтра», «вчера» или «пт, 25.12» */
export const relDay = (iso: string, today: string) => {
  const n = diffDays(iso, today);
  if (n === 0) return "сегодня";
  if (n === 1) return "завтра";
  if (n === -1) return "вчера";
  return wdShort(iso).toLowerCase();
};

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, ...opts });
/** Время события «09:42» в поясе пользователя */
export const hm = (ts: string) => fmt({ hour: "2-digit", minute: "2-digit" }).format(new Date(ts));
/** День события в поясе пользователя, ISO */
export const localDay = (ts: string) => {
  const p = fmt({ year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ts));
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g("year")}-${g("month")}-${g("day")}`;
};
/** «вчера, 21:10» */
export const when = (ts: string, today: string) => `${relDay(localDay(ts), today)}, ${hm(ts)}`;

/** «1 ч 10 мин», «20 мин» */
export const dur = (min: number | null | undefined) => {
  if (!min) return "";
  const h = Math.floor(min / 60), m = min % 60;
  return h && m ? `${h} ч ${m} мин` : h ? `${h} ч` : `${m} мин`;
};

export const PART_RU: Record<Part, string> = { morning: "утро", day: "день", evening: "вечер" };
export const PART_TITLE: Record<Part, string> = { morning: "Утро", day: "День", evening: "Вечер" };
export const hh = (t: string) => t.slice(0, 2);

export const plural = (n: number, one: string, few: string, many: string) => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
};
export const ordinal = (n: number) => `${n}-й`;

export const SOURCE_RU: Record<string, string> = { web: "веб", chat: "чат", telegram: "Telegram", schedule: "расписание", mcp: "MCP", api: "скрипт" };
export const ACTOR_RU: Record<string, string> = { me: "Вы", hermes: "Гермес", system: "Расписание" };

/** Статус-значок строки задачи */
export const statusClass = (t: TaskBrief, nowId?: number | null) => {
  if (t.state === "done") return "ic done";
  if (t.kind === "idea") return "ic bulb";
  if (t.waiting.some((w) => w.hard)) return "ic blk";
  if (t.id === nowId || (t.checklist && t.checklist.done > 0)) return "ic prog";
  return "ic";
};

export const chainLabel = (t: TaskBrief) => (t.chain ? `${t.chain.name} · ${t.chain.pos}/${t.chain.total}` : t.tag || t.type?.name || "");

/** Есть ли в памяти телефона несохранённые правки статей. */
export const hasDrafts = () => { try { return Object.keys(localStorage).some((k) => k.startsWith("th-draft:")); } catch { return false; } };

/** Забыть несохранённые правки в памяти телефона: одну статью — по началу ключа, все — при выходе из Task Hub. */
export const dropDrafts = (prefix = "th-draft:") => {
  try { Object.keys(localStorage).filter((k) => k.startsWith(prefix)).forEach((k) => localStorage.removeItem(k)); } catch { /* память закрыта — и помнить нечего */ }
};
