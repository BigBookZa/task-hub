// Замер прокрутки экрана Task Hub: страница целиком, столбцы оболочки, прокручиваемые области по ширине.
import type { Page } from "@playwright/test";

export async function measure(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.scrollingElement!;
    if (root.scrollHeight > innerHeight + 4) out.push(`страница по высоте: ${root.scrollHeight} > ${innerHeight}`);
    if (root.scrollWidth > innerWidth + 4) out.push(`страница по ширине: ${root.scrollWidth} > ${innerWidth}`);
    // столбцы оболочки и неподвижные части не должны обрезать содержимое
    const fixed = [".main", ".nav", ".aside", ".top", ".tabs", ".now", ".carry", ".keys", ".toolbar", ".comp", ".ah", ".dsw", ".other", ".wvh", ".pside", ".mh"];
    for (const sel of fixed) {
      document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
        if (!el.offsetParent && sel !== ".main") return;
        if (el.scrollWidth > el.clientWidth + 4) out.push(`${sel} по ширине: ${el.scrollWidth} > ${el.clientWidth}`);
        if (sel === ".main" && el.scrollHeight > el.clientHeight + 4) out.push(`.main по высоте: ${el.scrollHeight} > ${el.clientHeight}`);
      });
    }
    // прокручиваемые области листают только по вертикали
    document.querySelectorAll<HTMLElement>(".scroll,.st,.lw,.sw,.blist,.det,.tlist,.ed,.side,.bl,.ideas,.tblw,.list-w,.rside,.bw,.fw,.rnew,.gw,.gform,.calc,.ved,.tl,.chart,.kbl,.art,.kbs,.kbc,.kbside,.mdx,.mdx .prev,.src,.art2,.kw,.wl,.dd").forEach((el) => {
      if (el.offsetParent && el.scrollWidth > el.clientWidth + 4) out.push(`${el.className} по ширине: ${el.scrollWidth} > ${el.clientWidth}`);
    });
    return out;
  });
}
