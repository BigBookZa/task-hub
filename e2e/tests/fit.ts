// Замер экрана телефона. Ширины 390, 360 и 430: нет прокрутки вбок, касание от 44px (по-настоящему — чем отвечают точки в
// 21px от середины), текст от 12px, ничего не обрезано. В светлой и тёмной теме: контраст текста от 4,5 (крупного — от 3).
// own: false — раздел без своего телефонного вида: только прокрутка вбок и мелкий текст.
import type { Page } from "@playwright/test";

const probe = (own: boolean) => {
  const bad: string[] = [];
  const W = document.documentElement.clientWidth;
  const sheets = document.querySelectorAll(".p-sheet");
  const sheet = sheets[sheets.length - 1];
  const name = (e: Element) => `${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]} «${(e.getAttribute("aria-label") || e.textContent || (e as HTMLInputElement).placeholder || "").trim().slice(0, 28)}»`;
  const seen = (e: Element) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0; };
  /** лежит в ряду, который сам прокручивается вбок (вкладки, таблица, доска, график) */
  const inRow = (e: Element) => { for (let x = e.parentElement; x && !x.matches(".p-app,.p-sheet,body"); x = x.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(x).overflowX)) return true; return false; };
  const scope: Element = sheet || document.body;
  if (document.documentElement.scrollWidth > W + 1) bad.push(`прокрутка вбок: ${document.documentElement.scrollWidth} > ${W}`);
  for (const e of scope.querySelectorAll("*")) {
    if (!seen(e) || e.closest(".p-scrim,.toast,svg") || inRow(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right > W + 1 || r.left < -1) { bad.push(`за краем экрана (${Math.round(r.left)}…${Math.round(r.right)}): ${name(e)}`); break; }
  }
  if (own) {
    for (const e of scope.querySelectorAll<HTMLElement>("button,a,input,textarea,select")) {
      if (!seen(e) || e.closest(".p-scrim,.toast") || (e as HTMLButtonElement).disabled) continue;
      e.scrollIntoView({ block: "center", inline: "center" });
      const r = e.getBoundingClientRect();
      const mine = (x: number, y: number) => { const h = document.elementFromPoint(x, y); return !!h && (e === h || e.contains(h) || (h.contains(e) && h.tagName === "LABEL")); };
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (e.tagName === "A" && getComputedStyle(e).display === "inline") { if (r.height < 18) bad.push(`ссылка мелкая: ${name(e)}`); continue; }
      if (!mine(cx, cy)) { bad.push(`закрыто другим: ${name(e)}`); continue; }
      if (!mine(cx, cy - 21) || !mine(cx, cy + 21)) bad.push(`касание меньше 44 по высоте (${Math.round(r.height)}): ${name(e)}`);
      if (!mine(cx - 20, cy) || !mine(cx + 20, cy)) bad.push(`касание узкое (${Math.round(r.width)}): ${name(e)}`);
    }
  }
  const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const p = walk.currentNode.parentElement!;
    if (!walk.currentNode.textContent!.trim() || !seen(p) || p.closest("script,style,noscript")) continue;
    const s = getComputedStyle(p), px = parseFloat(s.fontSize);
    if (px < 12) bad.push(`текст ${px}px: ${name(p)}`);
    if (!own) continue;
    if (p.scrollWidth > p.clientWidth + 1 && p.clientWidth > 0 && s.overflowX !== "visible" && s.textOverflow !== "ellipsis" && !p.matches("textarea,.p-lt,.p-sugg,.p-chain")) bad.push(`обрезано: ${name(p)}`);
    const host = p.closest(".btn,.chip,.seg button");
    if (!host || s.textOverflow === "ellipsis") continue;
    const line = document.createRange();
    line.selectNodeContents(walk.currentNode);
    const t = line.getBoundingClientRect(), h = host.getBoundingClientRect();
    if (t.right > h.right + 1 || t.left < h.left - 1 || t.bottom > h.bottom + 1) bad.push(`не влезло в кнопку: ${name(host)}`);
  }
  return [...new Set(bad)];
};

const pale = () => {
  const px = (c: string) => {
    const m = c.match(/[\d.]+/g)!.map(Number), k = c.startsWith("color(") ? 255 : 1;
    return [m[0] * k, m[1] * k, m[2] * k, m[3] ?? 1];
  };
  const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const over = (top: number[], a: number, low: number[]) => low.slice(0, 3).map((v, i) => v * (1 - a) + top[i] * a);
  const back = (e: Element) => {
    const st: number[][] = [];
    for (let x: Element | null = e; x; x = x.parentElement) { const b = px(getComputedStyle(x).backgroundColor); if (b[3] > 0) st.push(b); if (b[3] >= 1) break; }
    return st.reverse().reduce((c, b) => over(b, b[3], c), [255, 255, 255]);
  };
  const sheets = document.querySelectorAll(".p-sheet"), sheet = sheets[sheets.length - 1];
  const walk = document.createTreeWalker(sheet || document.body, NodeFilter.SHOW_TEXT);
  const bad: string[] = [];
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement!, t = walk.currentNode.textContent!.trim(), s = getComputedStyle(e);
    if (!t || e.closest("script,style,noscript,.p-scrim,.toast,:disabled") || !e.getBoundingClientRect().width || s.visibility === "hidden") continue;
    let o = 1;
    for (let x: Element | null = e; x; x = x.parentElement) o *= Number(getComputedStyle(x).opacity);
    const bg = back(e), c = px(s.color), a = lum(over(c, c[3] * o, bg)), b = lum(bg);
    const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), fs = parseFloat(s.fontSize);
    if (k < (fs >= 24 || (fs >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5)) bad.push(`бледный текст ${k.toFixed(2)}: «${t.slice(0, 24)}»`);
  }
  return [...new Set(bad)];
};

/** Что не так на открытом экране: пустой список — всё в порядке. */
export async function fit(page: Page, name: string, { own = true, widths = [360, 430, 390] }: { own?: boolean; widths?: number[] } = {}) {
  const bad: string[] = [];
  const { height } = page.viewportSize()!;
  await page.emulateMedia({ reducedMotion: "reduce" }); // без движения: замер сразу на месте
  await page.evaluate(() => document.fonts.ready);
  for (const width of widths) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    bad.push(...(await page.evaluate(probe, own)).map((x) => `${name}, ${width}: ${x}`));
  }
  if (!own) return bad;
  const was = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    bad.push(...(await page.evaluate(pale)).map((x) => `${name}, ${theme}: ${x}`));
  }
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, was);
  return bad;
}
