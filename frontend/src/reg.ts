// Реестры: показ значений полей, деньги, даты платежей, цвета значений списка.
import type { Color, RegField, Reminder, Repeat, Value } from "./api";
import { diffDays, plural, shortDay } from "./util";

export const CHIP: Record<Color, string> = { gray: "chip", teal: "chip teal", amber: "chip amb", red: "chip red", blue: "chip acc", violet: "chip vio" };
export const DOT: Record<Color, string> = {
  gray: "var(--muted)", teal: "var(--teal)", amber: "var(--amb)", red: "var(--red)", blue: "var(--acc)", violet: "var(--vio)",
};
export const REPEAT_RU: Record<Repeat, string> = { none: "без повтора", week: "неделя", month: "месяц", quarter: "квартал", year: "год" };
export const KIND_GLYPH: Record<string, string> = {
  text: "Аа", number: "12", money: "₽", date: "31", reminder: "⏰", status: "◉", flag: "✓", url: "↗", ref: "⇢", tasklink: "≡",
};
export const KIND_HINT: Record<string, string> = {
  money: "₽, сумма в таблице", reminder: "для оплат и продлений", status: "цвета, колонки доски", ref: "другого реестра",
};
/** Какие типы можно получить из этого без потери смысла (как COMPAT на сервере). */
export const COMPAT: Record<string, string[]> = {
  text: ["status", "url"], status: ["text"], url: ["text"], number: ["money"], money: ["number"], date: ["reminder"], reminder: ["date"],
};
export const SECRET_RE = /парол|токен|ключ|секрет|pin-?код|cvv|2fa|password|passwd|token|secret|api.?key/i;

const NB = "\u00a0";
/** «1 290 ₽» */
export const money = (n: unknown) => {
  const v = typeof n === "number" ? n : Number(n);
  if (n === null || n === undefined || n === "" || Number.isNaN(v)) return "";
  const s = Math.round(v * 100) / 100;
  return s.toLocaleString("ru-RU", { maximumFractionDigits: 2 }).replace(/\s/g, NB) + NB + "₽";
};
export const numStr = (n: unknown) => (typeof n === "number" ? n.toLocaleString("ru-RU", { maximumFractionDigits: 3 }).replace(/\s/g, NB) : String(n ?? ""));
export const dayRu = (iso: string | null | undefined, today?: string) => {
  if (!iso) return "";
  return today && iso.slice(0, 4) !== today.slice(0, 4) ? `${shortDay(iso)}.${iso.slice(2, 4)}` : shortDay(iso);
};
/** «через 2 дня», «сегодня», «просрочено 3 дня» */
export const leftWords = (iso: string, today: string) => {
  const n = diffDays(iso, today);
  if (n === 0) return "сегодня";
  if (n === 1) return "завтра";
  if (n < 0) return `просрочено ${-n} ${plural(-n, "день", "дня", "дней")}`;
  return `через ${n} ${plural(n, "день", "дня", "дней")}`;
};
export const daysRu = (n: number) => (n === 0 ? "в день платежа" : `${n} ${plural(n, "день", "дня", "дней")}`);
/** «Задача и напоминание»: в день платежа / за N дней. */
export const remindRu = (n: number) => (n === 0 ? "в день платежа" : `за ${n} ${plural(n, "день", "дня", "дней")}`);
export const REMIND = [0, 1, 2, 3, 5, 7, 10, 14, 30];

export const isRem = (v: Value): v is Reminder => !!v && typeof v === "object" && "repeat" in v;

/** Текст значения для таблицы, доски и карточки. titles — названия записей, задач и цепочек (r12, t5, c3). */
export function show(f: RegField, v: Value | undefined, titles: Record<string, string>, today?: string): string {
  if (v === null || v === undefined || v === "") return "";
  switch (f.kind) {
    case "money": return money(v);
    case "number": return numStr(v);
    case "date": return dayRu(String(v), today);
    case "reminder": return isRem(v) && v.date ? dayRu(v.date, today) : "";
    case "flag": return v ? "да" : "нет";
    case "ref": return titles[`r${v}`] || `№${v}`;
    case "tasklink": {
      const o = v as { task?: number; chain?: number };
      return o.task ? titles[`t${o.task}`] || `задача №${o.task}` : titles[`c${o.chain}`] || `цепочка №${o.chain}`;
    }
    default: return String(v);
  }
}

export const colorOf = (f: RegField, v: Value | undefined): Color | null =>
  f.kind === "status" ? f.opts.values?.find((x) => x.v === v)?.c || "gray" : null;

/** Значение поля для поля ввода (строкой). */
export function editText(f: RegField, v: Value | undefined, titles: Record<string, string>): string {
  if (v === null || v === undefined) return "";
  if (f.kind === "date") return v ? `${String(v).slice(8, 10)}.${String(v).slice(5, 7)}.${String(v).slice(0, 4)}` : "";
  if (f.kind === "reminder") return isRem(v) && v.date ? `${v.date.slice(8, 10)}.${v.date.slice(5, 7)}.${v.date.slice(0, 4)}` : "";
  if (f.kind === "ref" || f.kind === "tasklink") return show(f, v, titles);
  if (f.kind === "flag") return v ? "да" : "";
  return String(v);
}

/** Две буквы для значка сервиса: «VPS · Ubuntu» → «VP», «Proxy-Seller» → «PS». */
export const initials = (s: string) => {
  const w = s.replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/[\s-]+/).filter(Boolean);
  const t = w.length > 1 && w[1].length > 0 && /^\p{Lu}/u.test(w[1]) ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2);
  return t.toUpperCase();
};

/** Сортировка строк таблицы на клиенте не нужна — сервер отдаёт по sort/desc. Ширина колонки по типу поля, px. */
export const COL_W: Record<string, number> = {
  number: 96, money: 112, date: 92, reminder: 132, status: 120, flag: 76, url: 180, ref: 124, tasklink: 112, text: 160,
};
