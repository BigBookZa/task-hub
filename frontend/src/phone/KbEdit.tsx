// Правка и новая статья на телефоне (макет mockups/phone/article-edit): название, разметка кнопками, фото с телефона,
// просмотр; вид, раздел и привязки — в шторке. Поля и сохранение — те же, что на компьютере (pages/KbEdit).
// Несохранённое лежит в памяти телефона: iPhone выгружает страницу из памяти, а «Назад» случается движением от края.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError, type Article, type ArticleKind, type KbList } from "../api";
import { askHermes } from "../components/Chat";
import { useFindArticle } from "../components/kb";
import { Icon } from "../components/Icon";
import { Markdown } from "../components/md";
import { useData, useUi } from "../components/ui";
import { IMG, PLACEHOLDER, QUICK_HOLDER, sizeRu, startOf, useArticleForm, type ArticleFields } from "../pages/KbEdit";
import { dropDrafts, hm, localDay, plural, relDay } from "../util";
import { TargetSheet } from "./Kb";
import { Bar, Fold, Grow, Lost, Seg, Sheet, useBack, Wait } from "./ui";

/** Разметка статьи: что написать — что получится. */
const CHEAT: [string, string][] = [
  ["### Порядок", "подзаголовок"], ["1. Шаг", "нумерованный шаг"], ["**текст**", "жирный, главное в шаге"],
  ["> **Стоп-сигнал**", "выноска: когда остановиться"], ["[[Проверка прокси]]", "ссылка на статью"],
];

// ---------- несохранённое ----------

/** v — версия, от которой начали править; at — когда набрано последнее. */
type Kept = ArticleFields & { v: number; at: string };
const place = (aid: number | null, pid: number | null) => `th-draft:kb:${aid ?? "new"}:${pid ?? ""}`;
const same = (a: ArticleFields, b: ArticleFields) => a.title === b.title && a.body === b.body && a.kind === b.kind && a.section === b.section && a.note === b.note;
function kept(key: string): Kept | null {
  try { return JSON.parse(localStorage.getItem(key) || "null") as Kept | null; } catch { return null; }
}

/** Фото телефона — 3–12 МБ и по мобильной сети идёт минуту, а в статье нужна ширина экрана: до 2000 точек по длинной
    стороне, JPEG. Вместе с лишним уходит и место съёмки. Не вышло — отправляется как есть. */
async function lighter(f: File): Promise<File> {
  if (IMG.includes(f.type) && (f.type === "image/gif" || f.size < 1_500_000)) return f;
  try {
    const pic = await createImageBitmap(f), k = Math.min(1, 2000 / Math.max(pic.width, pic.height));
    const c = document.createElement("canvas");
    c.width = Math.round(pic.width * k);
    c.height = Math.round(pic.height * k);
    c.getContext("2d")!.drawImage(pic, 0, 0, c.width, c.height);
    pic.close();
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.86));
    return b && (b.size < f.size || !IMG.includes(f.type)) ? new File([b], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch { return f; }
}

// ---------- экран ----------

export default function PhoneKbEdit() {
  const { id } = useParams();
  const aid = id ? Number(id) : null;
  const [sp] = useSearchParams();
  const pid = Number(sp.get("p")) || null;
  const [art, , err] = useData(() => (aid ? api.article(aid) : Promise.resolve(null)), [aid], { fresh: true });
  const [pb, , perr] = useData(() => (pid ? api.proposalBody(pid) : Promise.resolve(null)), [pid], { fresh: true });
  const [fresh, setFresh] = useState(0);
  const key = place(aid, pid);
  if (err instanceof ApiError && err.status === 404) return <Lost icon="kb" back="/kb" up="К справочнику" title="Статьи нет" text="Её удалили или откатили создание. Удалённое возвращает журнал." />;
  if (aid && (art?.id !== aid || (pid && !pb && !perr))) return <><Bar back={`/kb/${aid}`} title="Правка статьи" /><main><Wait /></main></>;
  const again = () => { localStorage.removeItem(key); setFresh(fresh + 1); };
  return <Form key={key + fresh} at={key} art={art || null} pid={pb ? pid : null} was={kept(key)} onAgain={again}
    start={startOf(art || null, sp.get("kind") === "quick" ? "quick" : "guide", pb)} />;
}

function Form({ at, art, pid, start, was: was0, onAgain }: { at: string; art: Article | null; pid: number | null; start: ArticleFields; was: Kept | null; onAgain: () => void }) {
  const ui = useUi();
  const nav = useNavigate();
  const back = useBack(art ? `/kb/${art.id}` : "/kb");
  const [{ was, base, v }] = useState({ was: was0, base: start, v: was0?.v ?? art?.version ?? 0 }); // с чего начали: статью могут сменить с компьютера, пока её правят здесь
  const [counts] = useData(api.counts);
  const gone = useRef(false); // сохранили или отказались — больше не запоминать
  const forget = () => { gone.current = true; dropDrafts(place(art?.id ?? null, null)); };
  const f = useArticleForm({ art, pid, start: was || start, lighter, done: (a) => { forget(); if (art) back(); else nav(`/kb/${a.id}`, { replace: true }); } });
  const [view, setView] = useState(false);
  const [open, setOpen] = useState<"opt" | "leave" | "again" | "art" | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const shut = () => setOpen(null);

  const { title, kind, section, body, note, used } = f;
  // правка Гермеса уже отличается от статьи, но своего в ней ещё ничего нет — спрашивать и запоминать нечего
  const touched = !same({ title, kind, section, body, note }, base);
  useEffect(() => { if (!touched && !gone.current && !same(start, base)) onAgain(); }); // своего ещё нет — начать с новой статьи
  useEffect(() => {
    if (gone.current) return;
    try {
      if (touched) localStorage.setItem(at, JSON.stringify({ title, kind, section, body, note, links: art ? undefined : used, v, at: new Date().toISOString() } satisfies Kept));
      else localStorage.removeItem(at);
    } catch { /* память телефона закрыта или полна — правка живёт, пока открыта страница */ }
  }, [at, art, v, title, kind, section, body, note, used, touched]);

  const close = () => (touched ? setOpen("leave") : back());
  const kindRu = kind === "quick" ? "Экспресс-справка" : "Инструкция";
  const tool = (label: string, run: () => void, off = view) => <button type="button" className="btn" disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>;
  const moved = !!art && v !== art.version && !gone.current;
  return (
    <>
      <Bar close={close} title={art ? "Правка статьи" : "Новая статья"} sub={<small data-testid="dirty">{pid ? "с правкой Гермеса, не сохранено" : art && f.changed ? `не сохранено: ${f.changed}` : `${kindRu} · ${section.trim() || "без раздела"}`}</small>}>
        <button className="btn sm" onClick={() => setOpen("opt")} aria-haspopup="dialog">Вид и раздел</button>
      </Bar>
      <main className="p-edit">
        <div className="p-pad">
          {(was ? counts : moved) && (
            <div className="p-note amb p-sug" role="status"><span>{was && counts && `Вернулась несохранённая ${art ? "правка" : "статья"}: ${relDay(localDay(was.at), counts.today)}, ${hm(was.at)}. `}{moved && `${was ? "С тех пор" : "Пока вы правили,"} статья изменилась, сейчас версия ${art.version}.`}</span><button className="btn sm" onClick={() => setOpen("again")} aria-haspopup="dialog">Начать заново</button></div>
          )}
          <Grow className="inp p-ttl" rows={1} value={title} aria-label="Название статьи" placeholder={kind === "quick" ? "Вопрос: «Код SMS не пришёл»" : "Название: «Прогрев: 5 дней»"} onChange={(e) => f.setTitle(e.target.value.replace(/\n/g, " "))} />
        </div>
        <div className="p-tools" role="toolbar" aria-label="Разметка">
          {tool("Жирный", f.bold)}{tool("Шаги", f.steps)}{tool("Стоп-сигнал", f.stop)}
          <button type="button" className="btn" disabled={view || f.up?.state === "load"} onClick={() => file.current?.click()}><Icon n="camera" />Фото</button>
          <button type="button" className={"btn" + (view ? " cur" : "")} aria-pressed={view} onClick={() => setView(!view)}>Просмотр</button>
          {tool("Ссылка", () => setOpen("art"))}
          <input ref={file} type="file" accept={IMG.join(",")} hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) void f.upload(x); }} />
        </div>
        <div className="p-pad">
          {view ? <div className="p-art mdv p-view" data-testid="kb-preview">{body.trim() ? <Markdown text={body} ctx={f.ctx} /> : <p className="muted">Текста пока нет.</p>}</div>
            : <Grow ref={f.ta} className="inp p-src" rows={12} max={1e6} aria-label="Текст статьи" value={body} placeholder={kind === "quick" ? QUICK_HOLDER : PLACEHOLDER} onChange={(e) => f.setBody(e.target.value)} />}
          {f.up && (
            <div className="p-up" data-testid="kb-upload">
              {f.up.url ? <img src={f.up.url} alt="" /> : <span />}
              <span className="p-x"><b>{f.up.state === "load" ? "Фото загружается…" : f.up.state === "ok" ? "Фото в статье" : "Фото не загрузилось"}</b><small className={f.up.state === "err" ? "red" : ""}>{f.up.error || sizeRu(f.up.size)}</small></span>
              {f.up.state !== "load" && <button className="p-ib" onClick={f.dropUp} aria-label="Убрать фото"><Icon n="x" /></button>}
            </div>
          )}
          {art ? <label className="field">Что изменили<input className="inp" value={note} autoComplete="off" enterKeyHint="done" placeholder="например: ждём код 5 минут" onChange={(e) => f.setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
            : <button type="button" className="p-go2" disabled={!title.trim()} onClick={() => askHermes("kb", f.wish).then(() => { if (!body.trim()) forget(); }, ui.fail)}><i className="av">Г</i>Попросить черновик у Гермеса</button>}
          {!art && <p className="p-foothint p-near">{title.trim() ? "Напишет по выполненным задачам и пришлёт в «Подтвердить»." : "Сначала впишите название: по нему Гермес напишет текст."}</p>}
        </div>
        <section className="p-sec full"><Fold title="Как оформить текст">
          <dl className="p-cheat">{CHEAT.map(([code, what]) => <div key={code}><dt><code>{code}</code></dt><dd>{what}</dd></div>)}</dl>
        </Fold></section>
      </main>
      <div className="p-foot"><button className="btn pri grow" disabled={!f.ready} onClick={f.save}>{!art ? "Сохранить первую версию" : f.textDirty ? `Сохранить версию ${art.version + 1}` : "Сохранить"}</button></div>

      {open === "opt" && <Options f={f} live={!!art} onClose={shut} />}
      {open === "art" && <ArticleSheet not={art?.id} list={f.list} onClose={shut} onPick={(a) => { if (a) f.refer(a.title); }} />}
      {(open === "leave" || open === "again") && (
        <Sheet title={open === "leave" ? "Закрыть без сохранения?" : "Начать заново?"} onClose={shut}>
          <div className="p-pad"><p className="p-ask">{!art ? "Набранное пропадёт." : open === "leave" ? "Правка пропадёт, статья останется прежней." : `Правка пропадёт, откроется нынешний текст статьи${moved ? `, версия ${art.version}` : ""}.`}</p>
            <div className="p-btns eq p-go"><button className="btn" onClick={shut}>Вернуться</button>{open === "leave" ? <button className="btn danger" onClick={() => { forget(); back(); }}>Не сохранять</button> : <button className="btn danger" onClick={onAgain}>Начать заново</button>}</div></div>
        </Sheet>
      )}
    </>
  );
}

// ---------- вид, раздел, привязки ----------

function Options({ f, live, onClose }: { f: ReturnType<typeof useArticleForm>; live: boolean; onClose: () => void }) {
  const [pick, setPick] = useState<"sec" | "to" | null>(null);
  return (
    <>
      <Sheet title="Вид и раздел" onClose={onClose}>
        <div className="p-pad">
          <Seg<ArticleKind> label="Вид" value={f.kind} onPick={f.setKind} items={[["guide", "Инструкция"], ["quick", "Экспресс-справка"]]} />
          <div className="field"><span aria-hidden="true">Раздел</span>
            <button type="button" className="inp p-slc" aria-haspopup="dialog" aria-label={`Раздел: ${f.section.trim() || "без раздела"}`} onClick={() => setPick("sec")}><span className={f.section.trim() ? "" : "muted"}>{f.section.trim() || "Без раздела"}</span><Icon n="chev" /></button></div>
          <div className="field"><span>Используется в</span>
            <div className="p-chips p-marks">
              {f.used.map((u) => <span key={`${u.target}-${u.id}`} className="chip">{u.label}<button type="button" onClick={() => void f.unlink(u)} aria-label={`Отвязать: ${u.label}`}><Icon n="x" /></button></span>)}
              <button type="button" className="chip plain" aria-haspopup="dialog" onClick={() => setPick("to")}>Привязать</button>
            </div></div>
          <p className="p-foothint">{live ? "Привязки сохраняются сразу, вид и раздел — вместе со статьёй." : "Всё это сохранится вместе со статьёй."}</p>
          <button className="btn pri wide p-go" onClick={onClose}>Готово</button>
        </div>
      </Sheet>
      {pick === "sec" && <SectionSheet value={f.section} list={f.list?.sections || []} onPick={f.setSection} onClose={() => setPick(null)} />}
      {pick === "to" && <TargetSheet onPick={(t, id, label) => void f.link(t, id, label)} onClose={() => setPick(null)} />}
    </>
  );
}

function SectionSheet({ value, list, onPick, onClose }: { value: string; list: KbList["sections"]; onPick: (v: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const low = (s: string) => s.toLocaleLowerCase("ru"), t = q.trim();
  const row = (v: string, label: string, note?: string) => (
    <button key={v} type="button" className={"p-li" + (v === value.trim() ? " on" : "")} aria-pressed={v === value.trim()} onClick={() => { onPick(v); onClose(); }}>
      <span className="p-x"><b>{label}</b>{note && <small>{note}</small>}</span>{v === value.trim() && <Icon n="check" />}</button>
  );
  return (
    <Sheet title="Раздел" onClose={onClose}>
      <label className="p-srch"><Icon n="search" /><input type="search" autoComplete="off" placeholder="Найти или назвать новый" aria-label="Найти раздел или назвать новый" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {t && !list.some((s) => low(s.name) === low(t)) && row(t, `Новый раздел «${t}»`)}
      {!t && row("", "Без раздела")}
      {list.filter((s) => low(s.name).includes(low(t))).map((s) => row(s.name, s.name, `${s.count} ${plural(s.count, "статья", "статьи", "статей")}`))}
    </Sheet>
  );
}

/** Выбор статьи: в тексте другой статьи, у типа задачи, у шага шаблона. none — можно оставить без статьи. */
export function ArticleSheet({ title = "Ссылка на статью", none, not, list, onPick, onClose }: {
  title?: string; none?: boolean; not?: number; list: KbList | undefined; onPick: (a: { id: number; title: string } | null) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const items = useFindArticle(q, list, not ? [not] : []);
  return (
    <Sheet title={title} onClose={onClose}>
      <label className="p-srch"><Icon n="search" /><input type="search" autoComplete="off" placeholder="Найти статью…" aria-label="Найти статью" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {none && !q.trim() && <button className="p-li" onClick={() => { onClose(); onPick(null); }}><span className="p-x"><b className="w4">Без статьи</b></span></button>}
      {items.map((a) => <button key={a.id} className="p-li" onClick={() => { onClose(); onPick({ id: a.id, title: a.title }); }}><span className="p-x"><b className="w4">{a.title}</b><small>{a.kind_ru}{a.section ? ` · ${a.section}` : ""}</small></span></button>)}
      {list && !items.length && <p className="p-lead">{q.trim() ? "Ничего не найдено." : not ? "Других статей пока нет." : "В справочнике пока нет статей."}</p>}
    </Sheet>
  );
}
