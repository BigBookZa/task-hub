// Markdown справочника: блоки (абзац, ### заголовок, нумерованные шаги, список, выноска «> **Стоп-сигнал**», код),
// внутри строки — **жирный**, `код`, ![подпись](files/…), [[Статья]], [текст](ссылка). Без HTML: только React-элементы.
// Здесь же сравнение версий: по блокам, внутри изменённого блока — по словам.
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";

export type BlockType = "h" | "p" | "ol" | "ul" | "quote" | "code";
export interface Block { t: BlockType; level?: number; n?: number; text: string }

const OL = /^\s{0,3}(\d+)[.)]\s+(.*)$/;
const UL = /^\s{0,3}[-*]\s+(.*)$/;
const H = /^\s{0,3}(#{1,6})\s+(.*)$/;
const Q = /^\s{0,3}>\s?(.*)$/;

export function parseBlocks(md: string): Block[] {
  const lines = (md || "").replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let cur: Block | null = null;
  const end = () => { if (cur) out.push(cur); cur = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      end();
      const body: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      out.push({ t: "code", text: body.join("\n") });
      continue;
    }
    if (!line.trim()) { end(); continue; }
    let m: RegExpMatchArray | null;
    if ((m = line.match(H))) { end(); out.push({ t: "h", level: m[1].length, text: m[2].trim() }); continue; }
    if ((m = line.match(OL))) { end(); cur = { t: "ol", n: Number(m[1]), text: m[2] }; continue; }
    if ((m = line.match(UL))) { end(); cur = { t: "ul", text: m[1] }; continue; }
    if ((m = line.match(Q))) {
      const c = cur as Block | null;
      if (c && c.t === "quote") c.text += "\n" + m[1];
      else { end(); cur = { t: "quote", text: m[1] }; }
      continue;
    }
    const c = cur as Block | null;
    // строка с отступом под шагом — продолжение шага (картинка, пояснение)
    if (c && (c.t === "ol" || c.t === "ul") && /^\s{2,}\S/.test(line)) { c.text += "\n" + line.trim(); continue; }
    if (c && c.t === "p") { c.text += "\n" + line; continue; }
    end();
    cur = { t: "p", text: line };
  }
  end();
  return out;
}

export interface MdCtx { titles?: Record<string, number> }

const norm = (s: string) => s.toLocaleLowerCase("ru").replace(/ё/g, "е").trim();
// Картинки — только свои скриншоты (files/…): чужой адрес в статье не узнает, что её открыли, и не подменит картинку.
const FILE = /^\/?files\/[^/\\?#]+$/;
const src = (s: string) => (FILE.test(s) ? (s.startsWith("/") ? s : "/" + s) : "");
/** Ссылка внутри Task Hub («/kb/3») — без «//» и «/\\» (это уже чужой сайт); внешняя — только http(s). */
export const safeHref = (s: string): { href: string; external: boolean } | null =>
  /^\/(?![/\\])/.test(s) ? { href: s, external: false } : /^https?:\/\/[^\s]+$/i.test(s) ? { href: s, external: true } : null;

const INL = /(\*\*[^*]+\*\*|`[^`]+`|!\[[^\]]*\]\([^)\s]+\)|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)\s]+\))/g;

export function inline(text: string, ctx: MdCtx = {}, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(INL)) {
    const s = m[0];
    if (m.index! > last) out.push(text.slice(last, m.index));
    const id = `${key}-${k++}`;
    if (s.startsWith("**")) out.push(<b key={id}>{inline(s.slice(2, -2), ctx, id)}</b>);
    else if (s.startsWith("`")) out.push(<code key={id}>{s.slice(1, -1)}</code>);
    else if (s.startsWith("![")) {
      const mm = s.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/)!;
      const url = src(mm[2]);
      out.push(url ? <img key={id} src={url} alt={mm[1]} loading="lazy" /> : <span key={id} className="muted">[картинка: {mm[1]}]</span>);
    } else if (s.startsWith("[[")) {
      const t = s.slice(2, -2);
      const aid = ctx.titles?.[norm(t)];
      out.push(aid ? <Link key={id} to={`/kb/${aid}`} className="kbref">{t}</Link> : <span key={id} className="kbref none" title="Такой статьи нет">{t}</span>);
    } else {
      const mm = s.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)!;
      const u = safeHref(mm[2]);
      out.push(!u ? mm[1] : u.external
        ? <a key={id} href={u.href} target="_blank" rel="noopener noreferrer">{mm[1]}</a>
        : <Link key={id} to={u.href}>{mm[1]}</Link>);
    }
    last = m.index! + s.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Текст с переносами строк: каждая строка — inline, картинка отдельной строкой. */
function lines(text: string, ctx: MdCtx, key: string): ReactNode {
  const ls = text.split("\n");
  return ls.map((l, i) => <Fragment key={i}>{inline(l, ctx, `${key}-${i}`)}{i < ls.length - 1 ? <br /> : null}</Fragment>);
}

function quote(b: Block, ctx: MdCtx, key: string, cls = ""): ReactNode {
  const ls = b.text.split("\n");
  const head = ls[0].match(/^\*\*(.+)\*\*\s*$/);
  return (
    <div key={key} className={"call" + (head && /^стоп/i.test(head[1]) ? " halt" : "") + cls}>
      {head && <b>{head[1]}</b>}
      {lines((head ? ls.slice(1) : ls).join("\n"), ctx, key)}
    </div>
  );
}

function block(b: Block, ctx: MdCtx, key: string): ReactNode {
  if (b.t === "h") return b.level! <= 3 ? <h3 key={key}>{inline(b.text, ctx, key)}</h3> : <h4 key={key}>{inline(b.text, ctx, key)}</h4>;
  if (b.t === "quote") return quote(b, ctx, key);
  if (b.t === "code") return <pre key={key}><code>{b.text}</code></pre>;
  return <p key={key}>{lines(b.text, ctx, key)}</p>;
}

/** Блоки подряд одного списка — одним <ol>/<ul>. */
function group(bs: { b: Block; node: ReactNode; cls?: string }[]): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < bs.length; ) {
    const t = bs[i].b.t;
    if (t === "ol" || t === "ul") {
      const run: typeof bs = [];
      while (i < bs.length && bs[i].b.t === t) run.push(bs[i++]);
      const items = run.map((x, k) => <li key={k} value={t === "ol" ? x.b.n : undefined} className={x.cls}>{x.node}</li>);
      out.push(t === "ol" ? <ol key={`l${i}`} start={run[0].b.n}>{items}</ol> : <ul key={`l${i}`}>{items}</ul>);
    } else {
      out.push(bs[i].node);
      i++;
    }
  }
  return out;
}

export function Markdown({ text, ctx = {} }: { text: string; ctx?: MdCtx }) {
  const bs = parseBlocks(text);
  return <>{group(bs.map((b, i) => ({ b, node: b.t === "ol" || b.t === "ul" ? lines(b.text, ctx, `b${i}`) : block(b, ctx, `b${i}`) })))}</>;
}

// ---------- сравнение ----------

export type Seg = { k: "=" | "-" | "+"; s: string };

function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): [number, number][] {
  const n = a.length, m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (eq(a[i], b[j])) { pairs.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Слова двух строк: что убрано, что добавлено. Пробелы входят в слово слева. */
export function wordDiff(a: string, b: string): Seg[] {
  const ta = a.match(/\S+\s*|\s+/g) || [], tb = b.match(/\S+\s*|\s+/g) || [];
  const key = (s: string) => s.trim();
  const pairs = lcs(ta, tb, (x, y) => key(x) === key(y));
  const out: Seg[] = [];
  const push = (k: Seg["k"], s: string) => { if (!s) return; const l = out[out.length - 1]; if (l && l.k === k) l.s += s; else out.push({ k, s }); };
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [ta.length, tb.length] as [number, number]]) {
    push("-", ta.slice(i, pi).join(""));
    push("+", tb.slice(j, pj).join(""));
    if (pi < ta.length) push("=", tb[pj]);
    i = pi + 1; j = pj + 1;
  }
  return out;
}

export interface DiffRow { kind: "same" | "chg" | "del" | "ins"; b: Block; segs?: Seg[] }

export function diffBlocks(a: string, b: string): DiffRow[] {
  const A = parseBlocks(a), B = parseBlocks(b);
  const same = (x: Block, y: Block) => x.t === y.t && x.text === y.text && x.level === y.level;
  const pairs = lcs(A, B, same);
  const rows: DiffRow[] = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [A.length, B.length] as [number, number]]) {
    const dels = A.slice(i, pi), inss = B.slice(j, pj);
    // изменённый блок того же вида — сравнение по словам, остальное — удалено / добавлено целиком
    const k = Math.min(dels.length, inss.length);
    for (let x = 0; x < Math.max(dels.length, inss.length); x++) {
      const d = dels[x], n = inss[x];
      if (x < k && d.t === n.t) rows.push({ kind: "chg", b: n, segs: wordDiff(d.text, n.text) });
      else {
        if (d) rows.push({ kind: "del", b: d });
        if (n) rows.push({ kind: "ins", b: n });
      }
    }
    if (pi < A.length) rows.push({ kind: "same", b: B[pj] });
    i = pi + 1; j = pj + 1;
  }
  return rows;
}

const plainInline = (s: string) => s.replace(/\*\*|`/g, "").replace(/!\[([^\]]*)\]\([^)]*\)/g, "[картинка: $1]").replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");

function segNodes(segs: Seg[]): ReactNode {
  return segs.map((x, i) => x.k === "=" ? <Fragment key={i}>{plainInline(x.s)}</Fragment>
    : x.k === "-" ? <del key={i} className="d">{plainInline(x.s)}</del> : <ins key={i} className="d">{plainInline(x.s)}</ins>);
}

export function diffStats(rows: DiffRow[]): { ins: number; del: number } {
  let ins = 0, del = 0;
  for (const r of rows) {
    if (r.kind === "ins") ins++;
    else if (r.kind === "del") del++;
    else if (r.kind === "chg") { if (r.segs!.some((s) => s.k === "+")) ins++; if (r.segs!.some((s) => s.k === "-")) del++; }
  }
  return { ins, del };
}

/** Статья с изменениями. only — только изменённые блоки, между ними «N без изменений». */
export function DiffView({ rows, only, ctx = {} }: { rows: DiffRow[]; only: boolean; ctx?: MdCtx }) {
  const items: { b: Block; node: ReactNode; cls?: string }[] = [];
  let skipped = 0;
  const fold = (k: string) => {
    if (only && skipped) items.push({ b: { t: "p", text: "" }, node: <div key={k} className="fold">{skipped} без изменений</div> });
    skipped = 0;
  };
  rows.forEach((r, i) => {
    const key = `d${i}`;
    if (r.kind === "same") {
      if (only) { skipped++; return; }
      items.push({ b: r.b, node: r.b.t === "ol" || r.b.t === "ul" ? lines(r.b.text, ctx, key) : block(r.b, ctx, key) });
      return;
    }
    fold(`f${i}`);
    const cls = r.kind === "chg" ? "chg" : r.kind === "del" ? "chg out" : "chg in";
    const content: ReactNode = r.kind === "chg" ? segNodes(r.segs!)
      : r.kind === "del" ? <del className="d">{plainInline(r.b.text)}</del> : <ins className="d">{plainInline(r.b.text)}</ins>;
    if (r.b.t === "ol" || r.b.t === "ul") items.push({ b: r.b, node: content, cls });
    else if (r.b.t === "h") items.push({ b: r.b, node: <h3 key={key} className={cls}>{content}</h3> });
    else if (r.b.t === "quote") items.push({ b: r.b, node: <div key={key} className={"call " + cls}>{content}</div> });
    else items.push({ b: r.b, node: <p key={key} className={cls}>{content}</p> });
  });
  fold("fend");
  return <>{group(items)}</>;
}

/** Куски «было / стало» правки Гермеса. */
export function DiffPieces({ pieces }: { pieces: { before: string; del: string; ins: string; after: string }[] }) {
  return (
    <>{pieces.map((p, i) => (
      <p key={i}>{p.before}{p.del && <del className="d">{p.del}</del>}{p.del && p.ins ? " " : ""}{p.ins && <ins className="d">{p.ins}</ins>}{p.after}</p>
    ))}</>
  );
}

/** Правка Гермеса уже есть в тексте (вы вписали то же самое) — как _reflected на сервере. */
export function editsReflected(body: string, pieces: { del: string; ins: string }[] | null | undefined): boolean {
  if (!pieces?.length) return false;
  const plain = body.replace(/\*\*/g, "");
  return pieces.every((p) => (!p.ins || plain.includes(p.ins)) && (!p.del || !plain.includes(p.del) || p.ins.includes(p.del)));
}
