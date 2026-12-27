// Дата, время, часть дня и оценка прямо в названии: «Созвон завтра в 15:30, 20 мин» → «Созвон», завтра, 15:30, 20 мин.
// Понятое вырезается из названия и показывается метками. Сомнительное остаётся словами: «отчёт за 24.12»,
// «в 3 магазинах», «перенести на пятницу», «через 20 мин», два разных дня в одной строке.
import type { Part } from "./api";
import { firstDay, text as repeatText, type Rule } from "./repeat";
import { addDays, diffDays, dur, isoDay, PART_RU, parseDay, wdShort } from "./util";

export type Parts = Record<Part, [string, string]>;
export type MarkKind = "rep" | "day" | "time" | "part" | "est";
export interface Mark {
  kind: MarkKind; from: number; to: number; words: string; label: string;
  day?: string; time?: string; part?: Part; est?: number; rep?: Rule;
}
export interface Parsed { title: string; marks: Mark[]; day?: string; time?: string; part?: Part; est?: number; /** «каждый понедельник» */ rep?: Rule }

/** Часть дня по времени — границы из «Настроек». */
export const partOf = (time: string, parts?: Parts): Part =>
  time < (parts?.day[0] || "12:00") ? "morning" : time < (parts?.evening[0] || "18:00") ? "day" : "evening";

// ---------- разбор на слова ----------

const UNIT = /^(ч|час|часа|часов|часам|м|мин|минут|минута|минуты|минуту)$/;
interface Tok { t: string; raw: string; from: number; to: number; gap: boolean }
const tokens = (text: string): Tok[] => {
  const out: Tok[] = [];
  const re = /\d{1,2}:\d{2}(?!\d)|\d+(?:[.,]\d+)*|\p{L}+|[^\s\p{L}\d]/gu;
  let end = -1;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const k: Tok = { t: m[0].toLowerCase().replace(/ё/g, "е"), raw: m[0], from: m.index, to: m.index + m[0].length, gap: m.index !== end };
    const p = out[out.length - 1];
    // «1С», «3х» — одно слово: иначе «с» из «1С 15:30» сошло бы за предлог. Единицы («15ч», «20мин») остаются отдельно
    if (p && !k.gap && /^\d+$/.test(p.t) && /^\p{L}/u.test(k.t) && !UNIT.test(k.t)) out[out.length - 1] = { ...p, t: p.t + k.t, raw: p.raw + k.raw, to: k.to };
    else out.push(k);
    end = k.to;
  }
  return out;
};

const words = (s: string) => new Set(s.split(" "));
// после предлога это уже не «когда сделать», а часть дела: «отчёт за 24.12», «перенести на пятницу», «до завтра»
const PREP = words("за от до к ко с со по на после перед из для о об обо про у при между кроме без около через под над в во вместо № # v n версия версии версию релиз");
const DASH = words("- – — ‑ −");
const UNITS = words("% ₽ $ € руб р рублей кг г гб мб тб м км см мм л шт млн млрд тыс тысяч раза раз х x ° ч час часа часов мин минут сек");
// Map, а не объект: у объекта «constructor» из названия нашёлся бы как день недели
const dict = <T>(o: Record<string, T>) => new Map(Object.entries(o));
const DAY_WORD = dict({ сегодня: 0, завтра: 1, послезавтра: 2 });
const WD = dict({ понедельник: 1, вторник: 2, среду: 3, четверг: 4, пятницу: 5, субботу: 6, воскресенье: 0 });
const WD2 = dict({ пн: 1, вт: 2, ср: 3, чт: 4, пт: 5, сб: 6, вс: 0 });
const WD_BY = dict({ понедельникам: 1, вторникам: 2, средам: 3, четвергам: 4, пятницам: 5, субботам: 6, воскресеньям: 7 });
const EACH = words("каждый каждую каждое каждые");
const OFTEN = dict<Rule["every"]>({ ежедневно: "day", еженедельно: "week", ежемесячно: "month", ежегодно: "year" });
const UNIT_OF: [RegExp, Rule["every"]][] = [[/^д(ень|ня|ней)$/, "day"], [/^недел(ю|и|ь)$/, "week"], [/^месяц(а|ев)?$/, "month"], [/^(год|года|лет)$/, "year"]];
const PART_WORD = dict<Part>({ утром: "morning", днем: "day", вечером: "evening" });
const NEXT = words("следующий следующую следующее");
const THIS = words("этот эту это ближайший ближайшую ближайшее");
const MONTH = dict({
  января: 1, янв: 1, февраля: 2, фев: 2, февр: 2, марта: 3, мар: 3, апреля: 4, апр: 4, мая: 5, июня: 6, июн: 6, июля: 7, июл: 7,
  августа: 8, авг: 8, сентября: 9, сен: 9, сент: 9, октября: 10, окт: 10, ноября: 11, ноя: 11, нояб: 11, декабря: 12, дек: 12,
});
const HOUR = words("ч час часа часов часам");
const MIN = words("мин минут минута минуты минуту");
const NO_EST = words("через за до после каждые каждый каждую по в от с под более менее больше меньше спустя последние первые раз из течение течении пауза паузу ждать ждем ждите подождать х x * ×");
const NO_TIME = words("раз уложиться успеть позже раньше");
const NO_EST_NEXT = words("назад спустя после до раньше позже подряд утра дня вечера ночи");
const PER = words("день неделю месяц сутки час");
const TZ = words("мск msk utc gmt");
const NEAR = 300; // «24.12» сразу после 24.12 — это про прошедший день, а не про следующий год

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (h: number, m: number) => `${pad(h)}:${pad(m)}`;
const real = (y: number, mo: number, d: number): string | null => {
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  const t = new Date(iso + "T00:00:00Z");
  return !isNaN(+t) && isoDay(t) === iso ? iso : null;
};
const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))));
};

type Hit = { n: number; skip?: boolean } & Partial<Omit<Mark, "from" | "to" | "words" | "label">> & { hour?: { h: number; m: number; bare: boolean }; end?: { h: number; m: number } };

class Reader {
  tk: Tok[];
  private today: string;
  private caps: boolean; // всё название заглавными — «ПТ» тоже день
  constructor(text: string, today: string) { this.tk = tokens(text); this.today = today; this.caps = text === text.toUpperCase(); }

  /** Слова внутри кавычек — чьё-то название: «Посмотреть фильм „Завтра“». */
  quoted(): Set<number> {
    const out = new Set<number>();
    const pairs: Record<string, string> = { "«": "»", "“": "”", "„": "“", '"': '"' };
    for (let i = 0; i < this.tk.length; i++) {
      const close = Object.hasOwn(pairs, this.at(i)) ? this.tk.findIndex((x, k) => k > i && x.t === pairs[this.at(i)]) : -1;
      if (close < 0) continue;
      for (let k = i; k <= close; k++) out.add(k);
      i = close;
    }
    return out;
  }

  /** Находка — отдельные слова, а не кусок адреса или имени файла: «site.ru/28.12», «28.12.pdf», «3х20 мин». */
  apart(i: number, j: number) {
    if (i > 0 && !this.tk[i].gap && !/^[(,;:~≈]$/.test(this.at(i - 1))) return false;
    const a = this.tk[j], b = this.tk[j + 1];
    return !a || a.gap || (/^[),.;:!?…]$/.test(a.t) && !(a.t === "." && b && !b.gap));
  }

  at(i: number) { return this.tk[i]?.t ?? ""; }
  num(i: number) { return /^\d{1,3}$/.test(this.at(i)) ? Number(this.at(i)) : NaN; }
  /** «24–28.12», «28 и 29 декабря»: одно число из диапазона или списка. */
  private left(i: number) {
    const p = this.at(i - 1), pp = this.at(i - 2);
    if (p === "и" || p === "или") return this.dayish(pp);
    return (DASH.has(p) || p === "/") && /^\d/.test(pp) && !(this.tk[i - 1].gap && this.tk[i].gap);
  }
  private right(j: number) {
    const n = this.at(j), nn = this.at(j + 1);
    if (n === "и" || n === "или") return this.dayish(nn);
    return (DASH.has(n) || n === "/") && /^\d/.test(nn) && !(this.tk[j].gap && this.tk[j + 1].gap);
  }
  private dayish(w: string) { return /^\d/.test(w) || DAY_WORD.has(w) || WD.has(w) || WD2.has(w); }
  private free(i: number, j: number) { return !PREP.has(this.at(i - 1)) && !this.left(i) && !this.right(j); }

  // ----- день -----
  private nearest(mo: number, d: number): string | null {
    const y = Number(this.today.slice(0, 4));
    let iso = real(y, mo, d);
    if (!iso || iso < this.today) iso = real(y + 1, mo, d);
    return iso && diffDays(iso, this.today) <= NEAR ? iso : null;
  }
  private weekday(wd: number, next: boolean) {
    const now = parseDay(this.today).getUTCDay();
    if (!next) return addDays(this.today, (wd - now + 7) % 7 || 7);
    const monday = addDays(this.today, 7 - ((now + 6) % 7)); // понедельник следующей недели
    return addDays(monday, (wd + 6) % 7);
  }
  private date(i: number): Hit | null {
    const m = /^(\d{1,2})\.(\d{2})(?:\.(\d{4}|\d{2}))?$/.exec(this.at(i));
    if (m) {
      let j = i + 1;
      if (UNITS.has(this.at(j)) && !(m[3] && this.at(j) === "г")) return null;
      if (!m[3] && m[1].length === 1 && /^[a-z]+$/.test(this.at(i - 1))) return null; // «Python 3.11»
      if (m[3] && (this.at(j) === "г" || this.at(j) === "года")) j += this.at(j + 1) === "." && !this.tk[j + 1].gap ? 2 : 1;
      if (!this.free(i, j)) return null;
      const y = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : 0;
      const day = y ? real(y, +m[2], +m[1]) : this.nearest(+m[2], +m[1]);
      return day && day >= this.today ? { n: j - i, kind: "day", day } : null;
    }
    const d = /^\d{1,2}$/.test(this.at(i)) ? Number(this.at(i)) : 0;
    if (!d) return null;
    const mo = MONTH.get(this.at(i + 1));
    if (mo) {
      let j = i + 2, y = 0;
      if (this.at(i + 1).length <= 4 && mo !== 5 && this.at(j) === "." && !this.tk[j].gap) j++;
      if (/^20\d\d$/.test(this.at(j))) {
        y = Number(this.at(j++));
        if (this.at(j) === "года" || this.at(j) === "г") j += this.at(j + 1) === "." && !this.tk[j + 1].gap ? 2 : 1;
      }
      if (!this.free(i, j) || (this.at(i - 1) === "," && /^\d{1,2}$/.test(this.at(i - 2)))) return null;
      const day = y ? real(y, mo, d) : this.nearest(mo, d);
      return day && day >= this.today ? { n: j - i, kind: "day", day } : null;
    }
    if (this.at(i + 1) === "числа" && this.free(i, i + 2) && !/^кажд/.test(this.at(i + 2))) {
      const [y, m0] = this.today.split("-").map(Number);
      for (let k = 0; k < 3; k++) {
        const day = real(y + Math.floor((m0 - 1 + k) / 12), ((m0 - 1 + k) % 12) + 1, d);
        if (day && day >= this.today) return { n: 2, kind: "day", day };
      }
    }
    return null;
  }
  private isWd(i: number) {
    const w = this.at(i);
    if (WD.has(w)) return true;
    return WD2.has(w) && (this.caps || !/^\p{Lu}{2}$/u.test(this.tk[i].raw)); // «СБ», «ВС» — сокращения, а не дни
  }
  private wdList(j: number) { return (/^[,/]$|^и$|^или$/.test(this.at(j)) || DASH.has(this.at(j))) && this.isWd(j + 1); }
  day(i: number): Hit | null {
    const w = this.at(i);
    if (DAY_WORD.has(w)) return this.free(i, i + 1) ? { n: 1, kind: "day", day: addDays(this.today, DAY_WORD.get(w)!) } : null;
    if (w === "через") {
      const shift = (unit: string, n: number) => /^д(ень|ня|ней)$/.test(unit) ? addDays(this.today, n) : /^недел[юиь]$/.test(unit) ? addDays(this.today, 7 * n)
        : /^месяц(а|ев)?$/.test(unit) && n <= 12 ? addMonths(this.today, n) : null;
      const n = this.num(i + 1);
      const j = n >= 1 ? i + 3 : i + 2;
      const day = n >= 1 ? shift(this.at(i + 2), n) : this.at(i + 1) === "день" ? null : shift(this.at(i + 1), 1); // «через день» — то ли завтра, то ли каждый второй
      return day && diffDays(day, this.today) <= 366 && !/^(после|с|от)$/.test(this.at(j)) ? { n: j - i, kind: "day", day } : null;
    }
    if (w === "в" || w === "во") {
      const next = NEXT.has(this.at(i + 1));
      const k = i + 1 + (next || THIS.has(this.at(i + 1)) ? 1 : 0);
      if (!this.isWd(k) || this.wdList(k + 1)) return null;
      const dt = k === i + 1 ? this.date(k + (this.at(k + 1) === "," ? 2 : 1)) : null; // «в пт, 26.12»
      if (dt) return { ...dt, n: k + (this.at(k + 1) === "," ? 2 : 1) + dt.n - i };
      return { n: k + 1 - i, kind: "day", day: this.weekday((WD.get(this.at(k)) ?? WD2.get(this.at(k)))!, next) };
    }
    if (WD2.has(w) && this.isWd(i) && !/^\d/.test(this.at(i - 1)) && !PREP.has(this.at(i - 1))) {
      const c = this.at(i + 1) === "," ? 2 : 1;
      const dt = this.date(i + c);
      if (dt) return { ...dt, n: c + dt.n }; // «сб, 26.12»
      if (this.wdList(i + 1) || this.wdList(i - 1) || (this.at(i + 1) === "." && !this.tk[i + 1].gap)) return null; // «ср. чек»
      const edge = i === 0 || i === this.tk.length - 1 || this.at(i + 1) === "," || !!this.time(i + 1) || !!this.part(i + 1);
      return edge ? { n: 1, kind: "day", day: this.weekday(WD2.get(w)!, false) } : null;
    }
    return this.date(i);
  }

  // ----- повтор -----
  private unit(i: number) { return UNIT_OF.find(([re]) => re.test(this.at(i)))?.[1]; }
  /** «пн», «пн и чт», «понедельник, среду»: дни недели подряд с места i. */
  private wds(i: number, by: boolean): { n: number; days: number[] } | null {
    const one = (k: number) => (by ? WD_BY.get(this.at(k)) : WD.has(this.at(k)) ? WD.get(this.at(k))! || 7 : undefined) ?? (WD2.has(this.at(k)) ? WD2.get(this.at(k))! || 7 : undefined);
    const days: number[] = [];
    let j = i;
    for (let x = one(j); x; x = one(j)) {
      days.push(x);
      j++;
      if (/^[,и]$/.test(this.at(j)) && one(j + 1)) j++;
      else break;
    }
    return days.length ? { n: j - i, days: [...new Set(days)].sort((a, b) => a - b) } : null;
  }
  rep(i: number): Hit | null {
    const w = this.at(i), prev = this.at(i - 1);
    if (prev === "не" || prev === "почти" || PREP.has(prev)) return null;
    const hit = (n: number, rep: Rule): Hit => ({ n, kind: "rep", rep });
    if (OFTEN.has(w)) return hit(1, { every: OFTEN.get(w)! });
    if (EACH.has(w)) {
      const u = this.unit(i + 1);
      if (u) { // «каждый месяц 5 числа»
        const dom = u === "month" && this.at(i + 3) === "числа" ? this.num(i + 2) : 0;
        return dom >= 1 && dom <= 31 ? hit(4, { every: "month", dom }) : hit(2, { every: u });
      }
      const n = this.num(i + 1);
      if (w === "каждое" && n >= 1 && n <= 31 && this.at(i + 2) === "число") return hit(3, { every: "month", dom: n });
      const un = n >= 1 && n <= 99 ? this.unit(i + 2) : undefined;
      if (un) return hit(3, { every: un, n });
      const d = this.wds(i + 1, false);
      return d && hit(1 + d.n, { every: "week", days: d.days });
    }
    if (w === "раз" && this.at(i + 1) === "в" && !/^\d/.test(prev)) {
      const u = this.unit(i + 2);
      if (u) return hit(3, { every: u });
      const n = this.num(i + 2), un = n >= 1 && n <= 99 ? this.unit(i + 3) : undefined;
      return un ? hit(4, { every: un, n }) : null;
    }
    if (w === "по") {
      if (this.at(i + 1) === "будням") return hit(2, { every: "week", days: [1, 2, 3, 4, 5] });
      if (this.at(i + 1) === "выходным") return hit(2, { every: "week", days: [6, 7] });
      const d = this.wds(i + 1, true);
      return d && hit(1 + d.n, { every: "week", days: d.days });
    }
    const dom = this.num(i); // «1 числа каждого месяца»
    return dom >= 1 && dom <= 31 && this.at(i + 1) === "числа" && this.at(i + 2) === "каждого" && this.at(i + 3) === "месяца" ? hit(4, { every: "month", dom }) : null;
  }

  // ----- время -----
  private clock(i: number) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(this.at(i));
    return m && +m[1] < 24 && +m[2] < 60 ? { h: +m[1], m: +m[2], bare: false } : null;
  }
  private tz(j: number) { return TZ.has(this.at(j)) || (this.at(j) === "по" && /^(мск|москв|екб|екат|местн|киев|минск)/.test(this.at(j + 1))); }
  private okNext(j: number) {
    const n = this.at(j);
    if (!n || /^[,.;:!?()]$/.test(n)) return true;
    if (!this.tk[j].gap) return false; // «в 1С», «в 3-м»
    if (DASH.has(n)) return true;
    if (/^(с|со|у|для|на)$/.test(n)) return this.at(j + 1) !== "половиной";
    return !!(this.rep(j) || this.day(j) || this.part(j) || this.est(j));
  }
  time(i: number): Hit | null {
    const w = this.at(i);
    const pre = /^(в|к|с|во)$/.test(w) ? 1 : 0;
    const k = i + pre;
    const a = this.clock(k);
    if (a) {
      if (!pre && (PREP.has(this.at(i - 1)) || NO_TIME.has(this.at(i - 1)) || this.left(i))) return null;
      const b = DASH.has(this.at(k + 1)) || this.at(k + 1) === "до" ? this.clock(k + 2) : null;
      if (b) return this.tz(k + 3) ? { n: k + 3 - i, skip: true } : { n: k + 3 - i, kind: "time", hour: a, end: b };
      if (this.tz(k + 1) || this.right(k + 1)) return null;
      return { n: pre + 1, kind: "time", hour: a };
    }
    if ((w !== "в" && w !== "к") || NO_TIME.has(this.at(i - 1))) return null; // «раз в 2 часа»
    if (w === "в" && this.at(k) === "полдень") return { n: 2, kind: "time", hour: { h: 12, m: 0, bare: false } };
    if (w === "в" && this.at(k) === "час" && this.at(k + 1) === "дня") return { n: 3, kind: "time", hour: { h: 13, m: 0, bare: false } };
    const dot = /^(\d{1,2})\.(\d{2})$/.exec(this.at(k)); // «в 15.30»
    if (dot) return +dot[1] < 24 && +dot[2] < 60 && this.okNext(k + 1) ? { n: 2, kind: "time", hour: { h: +dot[1], m: +dot[2], bare: false } } : null;
    const h = /^\d{1,2}$/.test(this.at(k)) ? Number(this.at(k)) : NaN;
    if (!(h < 24)) return null;
    if (DASH.has(this.at(k + 1)) && !this.tk[k + 1].gap && /^[0-5]\d$/.test(this.at(k + 2)) && !this.tk[k + 2].gap) // «в 15-30»
      return this.okNext(k + 3) ? { n: 4, kind: "time", hour: { h, m: Number(this.at(k + 2)), bare: false } } : null;
    let j = k + 1, m = 0;
    if (HOUR.has(this.at(j))) {
      j++;
      if (/^[0-5]?\d$/.test(this.at(j)) && MIN.has(this.at(j + 1))) { m = Number(this.at(j)); j += 2; }
    }
    const s = this.at(j);
    const h2 = s === "утра" ? (h >= 1 && h < 12 ? h : NaN) : s === "дня" ? (h === 12 ? 12 : h >= 1 && h <= 6 ? h + 12 : NaN)
      : s === "вечера" ? (h >= 4 && h < 12 ? h + 12 : NaN) : s === "ночи" ? (h === 12 ? 0 : h <= 5 ? h : h >= 10 && h < 12 ? h + 12 : NaN) : null;
    if (h2 !== null) return h2 >= 0 && !this.tz(j + 1) ? { n: j + 1 - i, kind: "time", hour: { h: h2, m, bare: false } } : null;
    if (h < 1 || this.tz(j)) return null;
    if (j > k + 1) return { n: j - i, kind: "time", hour: { h, m, bare: true } };
    return w === "в" && this.okNext(j) ? { n: 2, kind: "time", hour: { h, m: 0, bare: true } } : null;
  }

  // ----- часть дня -----
  part(i: number): Hit | null {
    const early = /^(рано|поздно)$/.test(this.at(i)) ? 1 : 0;
    const w = this.at(i + early);
    if (w === "с" && this.at(i + early + 1) === "утра") return { n: early + 2, kind: "part", part: "morning" };
    const part = PART_WORD.get(w);
    if (!part || PREP.has(this.at(i - 1)) || /\p{L}{2}[иы]м$/u.test(this.at(i - 1)) || this.at(i + early + 1) === "рождения") return null;
    return { n: early + 1, kind: "part", part };
  }

  // ----- оценка -----
  est(i: number): Hit | null {
    const pre = /^(на|около|примерно|~|≈)$/.test(this.at(i)) ? 1 : 0;
    const k = i + pre;
    if (NO_EST.has(this.at(i - 1)) || (!pre && this.at(i - 1) === "на")) return null;
    let j = k, min = 0;
    const n = /^\d{1,3}(?:[.,]\d)?$/.test(this.at(k)) ? Number(this.at(k).replace(",", ".")) : NaN;
    if (this.at(k) === "полчаса") { min = 30; j = k + 1; }
    else if (this.at(k) === "полтора" && this.at(k + 1) === "часа") { min = 90; j = k + 2; }
    else if (this.at(k) === "час" && this.at(i) === "на") { min = 60; j = k + 1; }
    else if (n > 0 && MIN.has(this.at(k + 1)) && Number.isInteger(n)) { min = n; j = k + 2; }
    else if (n > 0 && HOUR.has(this.at(k + 1))) {
      min = Math.round(n * 60);
      j = k + 2;
      const q = this.at(j) === "." && !this.tk[j].gap ? j + 1 : j;
      if (/^[0-5]?\d$/.test(this.at(q)) && (MIN.has(this.at(q + 1)) || this.at(q + 1) === "м")) { min += Number(this.at(q)); j = q + 2; }
    }
    if (!min || min > 720) return null;
    if (/^(мин|ч)$/.test(this.at(j - 1)) && this.at(j) === "." && !this.tk[j].gap) j++;
    const range = DASH.has(this.at(k - 1)) && /^\d{1,3}$/.test(this.at(k - 2)) && !/^(в|к)$/.test(this.at(k - 3));
    if (range || this.left(k) || NO_EST_NEXT.has(this.at(j)) || (this.at(j) === "в" && PER.has(this.at(j + 1)))) return null;
    // «15 минут растяжки»: без оценки от названия останется обрывок
    if (!i && /^\p{L}/u.test(this.at(j)) && !this.day(j) && !this.time(j) && !this.part(j)) return null;
    return { n: j - i, kind: "est", est: min };
  }
}

/** «в 3» — это 15:00, «вечером в 8» — 20:00, «утром в 6» — 06:00. «6:00» с минутами — как написано. */
const settle = (x: { h: number; m: number; bare?: boolean }, part?: Part) => {
  const pm = part === "evening" ? x.h >= 4 && x.h < 12 : part === "day" ? x.h >= 1 && x.h <= 6 : !part && x.bare ? x.h >= 1 && x.h <= 6 : false;
  return hhmm(x.h + (pm ? 12 : 0), x.m);
};
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const offKey = (kind: MarkKind, w: string) => `${kind}:${w.toLowerCase()}`;
export const offKeys = (p: Parsed, kind: MarkKind) => p.marks.filter((m) => m.kind === kind).map((m) => offKey(kind, m.words));

/** Разбирает название. off — слова, которые пользователь крестиком вернул в название. */
export function readTitle(text: string, today: string, off: string[] = []): Parsed {
  const r = new Reader(text, today);
  const hits: (Hit & { kind: MarkKind; from: number; to: number; words: string })[] = [];
  const quoted = r.quoted();
  for (let i = 0; i < r.tk.length;) {
    const h = quoted.has(i) ? null : r.rep(i) || r.time(i) || r.day(i) || r.part(i) || r.est(i);
    if (!h || !r.apart(i, i + h.n)) { i++; continue; }
    const from = r.tk[i].from, to = r.tk[i + h.n - 1].to;
    const w = text.slice(from, to);
    if (!h.skip && h.kind && !off.includes(offKey(h.kind, w))) hits.push({ ...h, kind: h.kind, from, to, words: w });
    i += h.n;
  }
  const only = <T,>(kind: MarkKind, val: (h: Hit) => T): T | undefined => {
    const vs = new Set(hits.filter((h) => h.kind === kind).map(val));
    return vs.size === 1 ? [...vs][0] : undefined; // два разных дня или времени — не угадывать
  };
  const day = only("day", (h) => h.day);
  const reps = only("rep", (h) => JSON.stringify(h.rep));
  const rep = reps ? JSON.parse(reps) as Rule : undefined;
  // «в пн в 10 созвон, в среду отчёт»: к какому дню время — не угадать, поэтому и время остаётся словами
  const torn = day === undefined && hits.some((h) => h.kind === "day");
  const part = torn ? undefined : only("part", (h) => h.part);
  const slot = torn ? undefined : only("time", (h) => settle(h.hour!, part) + (h.end ? "–" + settle({ ...h.end, bare: h.hour!.bare }, part) : ""));
  const [time, end] = slot ? slot.split("–") : [];
  const len = end ? mins(end) - mins(time) : 0;
  const okTime = !!time && (!end || (len > 0 && len <= 360)); // «часы работы 10:00–20:00» — не созвон
  const own = only("est", (h) => h.est);
  const est = own ?? (okTime && len ? len : undefined);
  const label: Record<MarkKind, string | false | undefined> = {
    rep: rep && repeatText(rep, day ?? firstDay(rep, today)),
    day: day && wdShort(day).toLowerCase(), time: okTime && slot + (len && !own ? ` · ≈ ${dur(len)}` : ""), part: part && PART_RU[part], est: own ? `≈ ${dur(own)}` : undefined,
  };
  const marks: Mark[] = hits.filter((h) => label[h.kind]).map((h) => ({
    kind: h.kind, from: h.from, to: h.to, words: h.words, label: label[h.kind] as string,
    ...(h.kind === "rep" ? { rep } : h.kind === "day" ? { day } : h.kind === "time" ? { time } : h.kind === "part" ? { part } : { est: own }),
  }));
  return { title: cut(text, marks), marks, day, time: okTime ? time : undefined, part, est, ...(rep ? { rep } : {}) };
}

const SEP = /[\s,;:–—‑−-]/;
/** Убирает понятое из названия вместе с лишними запятыми и пробелами вокруг. */
export function cut(text: string, marks: { from: number; to: number }[]): string {
  if (!marks.length) return text.trim();
  // соседние метки, между которыми только запятые и пробелы, — один вырез
  const gaps: [number, number][] = [];
  for (const m of [...marks].sort((a, b) => a.from - b.from)) {
    const last = gaps[gaps.length - 1];
    if (last && [...text.slice(last[1], m.from)].every((c) => SEP.test(c))) last[1] = m.to;
    else gaps.push([m.from, m.to]);
  }
  let out = text.slice(0, gaps[0][0]);
  gaps.forEach(([, to], i) => {
    const right = text.slice(to, gaps[i + 1]?.[0] ?? text.length);
    let a = out.length, b = 0;
    while (a > 0 && SEP.test(out[a - 1])) a--;
    while (b < right.length && SEP.test(right[b])) b++;
    const L = out.slice(0, a), R = right.slice(b);
    const sep = (out.slice(a).match(/[^\s]/) || right.slice(0, b).match(/[^\s]/) || [""])[0];
    if (!L || !R) out = L + R;
    else if (/^[.!?)»]/.test(R) || /[(«]$/.test(L)) out = L + R;
    else out = L + (/[–—-]/.test(sep) ? ` ${sep} ` : sep ? sep + " " : " ") + R;
  });
  out = out.replace(/\s*\(\s*\)/g, "").trim();
  const first = /\p{L}/u.exec(text);
  // «Завтра позвонить маме» → «Позвонить маме»
  return gaps[0][0] <= (first?.index ?? 0) && first && first[0] !== first[0].toLowerCase() ? out.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : out;
}

// ---------- вставленный список ----------

export const MAX_LIST = 100;
/** Строки вставленного текста без маркеров списка: «- », «• », «1. », «[ ] ». */
export const splitLines = (text: string): string[] => text.split(/\r\n|[\r\n\u2028\u2029]/)
  .map((l) => l.replace(/\t+/g, " ").trim().replace(/^(?:(?:[-–—*•·▪◦○●‣]|\[[ xх]?\]|\d{1,3}[.)])\s+|[☐☑✓✔□]\s*)+/iu, "").trim())
  .filter(Boolean);

// ---------- поля «Время» и «Оценка» ----------

/** «15:30», «15.30», «1530», «15» → «15:30»; пусто → null; непонятно → undefined. */
export function readTime(s: string): string | null | undefined {
  const t = s.trim();
  if (!t) return null;
  const m = /^(\d{1,2})(?:\s*[:.\- ]?\s*(\d{2}))?$/.exec(t);
  if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return undefined;
  return m[2] ? hhmm(+m[1], +m[2]) : settle({ h: +m[1], m: 0, bare: m[1][0] !== "0" });
}
/** «20», «20 мин», «1,5 ч», «1 ч 30 мин», «1:30» → минуты; пусто → null; непонятно → undefined. */
export function readEst(s: string): number | null | undefined {
  const t = s.trim().replace(/(\d\s*)м\.?$/i, "$1мин");
  if (!t) return null;
  if (/^\d{1,3}$/.test(t)) return +t > 0 && +t <= 720 ? +t : undefined;
  const c = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (c) return +c[1] * 60 + +c[2] || undefined;
  const r = new Reader(/^час$/i.test(t) ? "на час" : t, "2026-01-01");
  const h = r.est(0);
  return h && h.n === r.tk.length ? h.est : undefined;
}
