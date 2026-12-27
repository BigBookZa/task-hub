// Повтор задачи: правило словами и следующий раз — для окошка «Повтор» и меток в названии. То же самое считает служба
// (backend/taskhub/repeat.py); обе стороны сверяются по одной таблице e2e/tests/repeat-cases.json.
import { addDays, isoDay, parseDay, plural } from "./util";

export type Every = "day" | "week" | "month" | "year";
export interface Rule { every: Every; n?: number; days?: number[]; base?: "plan" | "done"; dom?: number }
export interface TaskRepeat extends Rule { n: number; base: "plan" | "done"; at: string; text: string; next: string | null }

export const EVERY: Every[] = ["day", "week", "month", "year"];
export const WD_RU = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const FORMS: Record<Every, [string, string, string, string]> = {
  day: ["каждый день", "день", "дня", "дней"], week: ["каждую неделю", "неделю", "недели", "недель"],
  month: ["каждый месяц", "месяц", "месяца", "месяцев"], year: ["каждый год", "год", "года", "лет"],
};
const EACH_WD = ["каждый", "каждый", "каждую", "каждый", "каждую", "каждую", "каждое"];

/** «день», «дня», «дней» — к числу n; у недели — «неделю». */
export const unit = (every: Every, n: number) => plural(n, FORMS[every][1], FORMS[every][2], FORMS[every][3]);
/** «Каждый» 21 день, «Каждую» 1 неделю, «Каждые» 3 месяца. */
export const each = (every: Every, n: number) => (plural(n, "1", "", "") ? (every === "week" ? "каждую" : "каждый") : "каждые");
const wd = (iso: string) => parseDay(iso).getUTCDay() || 7;

const addMonths = (iso: string, n: number, dom?: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(y, m - 1 + n, Math.min(dom || d, last))));
};

/** Правило целиком: чего не хватает — от дня at, на который стоит задача. */
export function full(r: Rule, at: string): Rule & { n: number; base: "plan" | "done" } {
  const n = r.n || 1, base = r.base || "plan";
  if (r.every === "week") return { every: r.every, n, base, ...(base === "plan" ? { days: r.days?.length ? [...r.days].sort((a, b) => a - b) : [wd(at)] } : {}) };
  if (r.every === "day") return { every: r.every, n, base };
  return { every: r.every, n, base, dom: r.dom || Number(at.slice(8)) };
}

export function text(rule: Rule, at: string): string {
  const { every, n, base, days, dom } = full(rule, at);
  if (base === "done") return `через ${n === 1 ? "" : `${n} `}${unit(every, n)} после выполнения`;
  const head = n === 1 ? FORMS[every][0] : `${each(every, n)} ${n} ${unit(every, n)}`;
  if (every === "week") {
    const s = days!.join("");
    if (n === 1 && s === "12345") return "по будням";
    if (n === 1 && s === "67") return "по выходным";
    if (n === 1 && s.length === 7) return "каждый день";
    if (n === 1 && s.length === 1) return `${EACH_WD[days![0] - 1]} ${WD_RU[days![0] - 1]}`;
    return `${head}: ${days!.map((x) => WD_RU[x - 1]).join(", ")}`;
  }
  return every === "month" ? `${head}, ${dom}-го` : head;
}

function step(r: ReturnType<typeof full>, d: string): string {
  if (r.every === "day") return addDays(d, r.n);
  if (r.every === "week") {
    if (!r.days) return addDays(d, 7 * r.n);
    const later = r.days.find((x) => x > wd(d));
    const monday = addDays(d, 1 - wd(d));
    return later ? addDays(monday, later - 1) : addDays(monday, 7 * r.n + r.days[0] - 1);
  }
  return addMonths(d, r.n * (r.every === "year" ? 12 : 1), r.dom);
}

/** Следующий раз, если этот (день at) закрыть сегодня. */
export function after(rule: Rule, at: string, today: string): string {
  const r = full(rule, at);
  if (r.base === "done") return step({ ...r, days: undefined, dom: undefined }, today);
  let d = step(r, at);
  while (d <= today) d = step(r, d);
  return d;
}

/** День, на который встанет задача без даты: ближайший подходящий, не раньше сегодня. */
export function firstDay(rule: Rule, today: string): string {
  if ((rule.base || "plan") === "plan") {
    if (rule.every === "week" && rule.days?.length) for (let k = 0; k < 7; k++) if (rule.days.includes(wd(addDays(today, k)))) return addDays(today, k);
    if (rule.every === "month" && rule.dom) { const d = addMonths(today, 0, rule.dom); return d >= today ? d : addMonths(today, 1, rule.dom); }
  }
  return today;
}

/** «пропущено 2 раза» */
export const missedText = (n: number) => `пропущено ${n} ${plural(n, "раз", "раза", "раз")}`;
