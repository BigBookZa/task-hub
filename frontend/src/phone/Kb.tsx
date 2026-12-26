// «Справочник» на телефоне (макеты mockups/phone: kb, article, compare): список с поиском, статья крупным текстом, правка
// Гермеса одной строкой сверху, версии в одну колонку. Действия, тексты и сравнение — те же, что на компьютере (pages/Kb,
// pages/KbCompare). Правка статьи — KbEdit.
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError, type Article, type ArticleBrief, type Proposal } from "../api";
import { dm, editOf, TARGETS, useTargets } from "../components/kb";
import { Icon } from "../components/Icon";
import { DiffPieces, DiffView, Markdown } from "../components/md";
import { useData } from "../components/ui";
import { bySection, useArticleActs, useTitles } from "../pages/Kb";
import { useCompare } from "../pages/KbCompare";
import { plural, when } from "../util";
import { Bar, Blank, Choice, Grow, Lost, Seg, Sheet, Tabs, useBack, Wait } from "./ui";

const big = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const NoArticle = () => <Lost icon="kb" back="/kb" up="К справочнику" title="Статьи нет" text="Её удалили или откатили создание. Удалённое возвращает журнал." />;

// ---------- список ----------

type Tab = "guide" | "quick" | "comments";

export default function PhoneKb() {
  const [sp, setSp] = useSearchParams();
  const [list] = useData(api.kb);
  const [q, setQ] = useState(sp.get("q") || "");
  const want = sp.get("tab"), tab: Tab = want === "quick" || want === "comments" ? want : "guide";
  const ask = q.trim();
  const at = (t: Tab, s = "") => ({ ...(t === "guide" ? {} : { tab: t }), ...(s ? { q: s } : {}) });
  /** Открывают статью — поиск остаётся в адресе: «Назад» вернёт к найденному. */
  const keep = () => { if ((sp.get("q") || "") !== ask) setSp(at(tab, ask), { replace: true }); };
  const bar = <Bar back="/more" title="Справочник"><Link className="btn sm" to={"/kb/new" + (tab === "quick" ? "?kind=quick" : "")}><Icon n="plus" />Статья</Link></Bar>;
  if (!list) return <>{bar}<main><Wait /></main></>;
  if (!list.guide.length && !list.quick.length) {
    return (
      <>{bar}<main><Blank icon="kb" title="Справочник пуст" text="Здесь будут инструкции к шагам и короткие ответы. Гермес читает их, когда помогает с задачей.">
        <Link className="btn pri" to="/kb/new">Написать инструкцию</Link><Link className="btn" to="/kb/new?kind=quick">Экспресс-справка</Link></Blank></main></>
    );
  }
  return (
    <>
      {bar}
      <main onClickCapture={(e) => { if ((e.target as Element).closest("a")) keep(); }}>
        <label className="p-srch"><Icon n="search" />
          <input type="search" enterKeyHint="search" autoComplete="off" placeholder="Найти в справочнике" aria-label="Найти в справочнике" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          {q && <button type="button" className="p-ib" aria-label="Очистить поиск" onPointerDown={(e) => e.preventDefault()} onClick={() => setQ("")}><Icon n="x" /></button>}
        </label>
        {ask ? <Found q={ask} /> : (
          <div className="p-tabbed">
            <Tabs<Tab> label="Раздел справочника" value={tab} onPick={(t) => setSp(at(t), { replace: true })}
              items={[{ v: "guide", label: "Инструкции", n: list.guide.length }, { v: "quick", label: "Экспресс-справка", n: list.quick.length }, { v: "comments", label: "Комментарии", n: list.comments }]} />
            {tab === "comments" ? <Feed /> : list[tab].length ? <Rows items={list[tab]} />
              : tab === "quick" ? <Blank icon="kb" title="Экспресс-справки пока нет" text="Короткие ответы на «как это делается»: два-три предложения, без шагов."><Link className="btn pri" to="/kb/new?kind=quick">Написать ответ</Link></Blank>
              : <Blank icon="kb" title="Инструкций пока нет" text="Пошаговые инструкции к шагам шаблона и разовым делам."><Link className="btn pri" to="/kb/new">Написать инструкцию</Link></Blank>}
          </div>
        )}
      </main>
    </>
  );
}

function Rows({ items }: { items: ArticleBrief[] }) {
  const [wait] = useData(() => api.proposals({ state: "pending" }));
  const groups = bySection(items);
  return (
    <>
      {groups.map(([name, arts]) => (
        <section key={name} aria-label={name}>
          {(groups.length > 1 || arts[0].section) && <h2 className="p-gh">{name}</h2>}
          {arts.map((a) => {
            const n = (wait || []).filter((p) => p.article_id === a.id).length;
            return (
              <Link key={a.id} className="p-li" to={`/kb/${a.id}`} data-id={a.id}>
                <span className="p-x"><b>{a.title}</b><small>{a.lead || `версия ${a.version}${a.step ? ` · ${a.step}` : ""}`}</small></span>
                {n > 0 && <span className="chip acc">{n} {plural(n, "правка", "правки", "правок")}</span>}
              </Link>
            );
          })}
        </section>
      ))}
    </>
  );
}

function Feed() {
  const [feed] = useData(api.kbComments);
  if (!feed) return <Wait />;
  if (!feed.length) return <Blank icon="kb" title="Комментариев пока нет" text="Здесь собираются комментарии к статьям: ваши, Гермеса и перенесённые из задач." />;
  return (
    <div data-testid="kb-comments">
      {feed.map((c) => (
        <Link key={c.id} className="p-li" to={`/kb/${c.article_id}`}>
          <span className="p-x"><b>«{c.text}»</b><small>{c.article} · {c.author === "hermes" ? "Гермес" : "вы"}, {dm(c.at)}{c.task_id ? ` · из задачи «${c.task_title}»` : ""}</small></span>
        </Link>
      ))}
    </div>
  );
}

function Found({ q }: { q: string }) {
  const [r] = useData(() => api.kbSearch(q).then((hits) => ({ q, hits })), [q]);
  if (!r) return <Wait />;
  const { hits } = r;
  if (!hits.length) return <Blank icon="search" title="Ничего не нашлось" text={`По «${r.q}» нет ни в названиях, ни в тексте статей.`} />;
  return (
    <div data-testid="kb-search">
      {hits.map((h) => (
        <Link key={h.id} className="p-li" to={`/kb/${h.id}`}>
          <span className="p-x"><b>{h.title}</b><small>{h.kind_ru}{h.section ? ` · ${h.section}` : ""}</small>
            {h.snippet && <span className="p-snip">{h.snippet.before}{h.snippet.hit && <mark className="hitm">{h.snippet.hit}</mark>}{h.snippet.after}</span>}</span>
        </Link>
      ))}
    </div>
  );
}

// ---------- статья ----------

export function PhoneArticle() {
  const id = Number(useParams().id);
  const [a, , err] = useData(() => api.article(id), [id]);
  const [counts] = useData(api.counts);
  if (err instanceof ApiError && err.status === 404) return <NoArticle />;
  if (a?.id !== id || !counts) return <><Bar back="/kb" /><main><Wait /></main></>;
  return <Page key={id} a={a} today={counts.today} />;
}

function Page({ a, today }: { a: Article; today: string }) {
  const up = a.kind === "quick" ? "/kb?tab=quick" : "/kb";
  const back = useBack(up);
  const acts = useArticleActs(a);
  const [list] = useData(api.kb);
  const ctx = useTitles(list);
  const [open, setOpen] = useState<"more" | "link" | "del" | number | null>(null); // число — правка Гермеса
  const [text, setText] = useState("");
  const shut = () => setOpen(null);
  const send = async () => { const was = text; setText(""); if (!(await acts.comment(was.trim()))) setText(was); };
  const edit = a.proposals.find((p) => p.id === open), n = a.proposals.length;
  return (
    <>
      <Bar back={up} sub={<small>{a.kind_ru} · версия {a.version} от {dm(a.last?.at || a.updated_at)}</small>}>
        <button className="p-ib" onClick={() => setOpen("more")} aria-label="Ещё действия" aria-haspopup="dialog"><Icon n="dots" /></button>
      </Bar>
      <main>
        <div className="p-hd"><h1>{a.title}</h1></div>
        {a.proposals.map((p) => (
          <div key={p.id} className="p-note acc p-sug" data-proposal={p.id}><span>Гермес предлагает правку: {editOf(p).what}</span><button className="btn sm" onClick={() => setOpen(p.id)} aria-haspopup="dialog">Посмотреть</button></div>
        ))}
        <article className="p-art mdv" data-testid="article">
          {a.body.trim() ? <Markdown text={a.body} ctx={ctx} /> : <p className="muted">Текста пока нет.</p>}
        </article>
        <section className="p-sec full" data-testid="used-in">
          <div className="p-sh"><h2>Используется в</h2></div>
          {a.used_in.map((u) => (
            <Link key={`${u.target}-${u.id}`} className="p-li" to={u.target === "task" ? `/task/${u.id}` : u.target === "step" ? `/templates/${u.template_id}` : u.target === "type" ? `/types/${u.id}` : `/r/${u.id}`}>
              <span className="p-x"><b>{big(u.label)}</b>{u.target === "task" && <small>{u.state === "done" ? "задача, готова" : "задача"}</small>}</span><Icon n="right" /></Link>
          ))}
          {!a.used_in.length && <p className="p-lead">Пока нигде. Привяжите к задаче или шагу шаблона — статья появится там сама.</p>}
        </section>
        <section className="p-sec" data-testid="article-comments">
          <div className="p-sh"><h2>Комментарии</h2>{a.comments.length > 0 && <span className="c">{a.comments.length}</span>}</div>
          {a.comments.map((c) => (
            <div key={c.id} className="p-hist"><time title={when(c.at, today)}>{dm(c.at)}</time>
              <span className="p-x">{c.text}<small>{c.author === "hermes" ? "Гермес" : "вы"}{c.task_id ? <>, из задачи <Link to={`/task/${c.task_id}`}>«{c.task_title}»</Link></> : null}</small></span>
              <button className="p-ib" onClick={() => void acts.uncomment(c.id)} aria-label={`Удалить комментарий «${c.text}»`}><Icon n="x" /></button></div>
          ))}
          <div className="p-add"><Grow className="inp" rows={1} value={text} placeholder="Комментарий к статье…" aria-label="Комментарий к статье" onChange={(e) => setText(e.target.value)} />{text.trim() && <button className="p-send" onPointerDown={(e) => e.preventDefault()} onClick={send} aria-label="Отправить комментарий"><Icon n="up" /></button>}</div>
        </section>
      </main>
      <div className="p-foot">
        <Link className="btn grow" to={`/kb/${a.id}/edit`}><Icon n="pencil" />Править</Link>
        <Link className="btn grow" to={`/kb/${a.id}/compare`}>Версии, {a.versions.length}</Link>
        <Link className="btn h" to={`/hermes/article:${a.id}`} aria-label={n ? `Гермес по этой статье, ждёт подтверждения: ${n}` : "Гермес по этой статье"}><i className="av">Г</i>{n > 0 && <span className="n">{n}</span>}</Link>
      </div>

      {edit && <EditSheet p={edit} aid={a.id} today={today} acts={acts} onClose={shut} />}
      {open === "link" && <TargetSheet onClose={shut} onPick={(target, id) => void acts.link(target, id)} />}
      {open === "more" && (
        <Sheet title={a.title} onClose={shut}>
          <button className="p-li ic" onClick={() => setOpen("link")}><Icon n="link" /><span className="p-x"><b>Привязать к задаче или шаблону</b></span></button>
          <button className="p-li ic danger" onClick={() => setOpen("del")}><Icon n="trash" /><span className="p-x"><b>Удалить статью</b></span></button>
        </Sheet>
      )}
      {open === "del" && (
        <Sheet title={`Удалить статью «${a.title}»?`} onClose={shut}>
          <div className="p-pad">
            <p className="p-ask">{acts.goes}</p>
            <div className="p-btns eq p-go"><button className="btn" onClick={shut}>Не удалять</button><button className="btn danger" onClick={() => { shut(); void acts.remove().then((ok) => { if (ok) back(); }); }}>Удалить</button></div>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Правка Гермеса: было и стало, почему, «Принять», «Изменить» или «Отклонить». */
function EditSheet({ p, aid, today, acts, onClose }: { p: Proposal; aid: number; today: string; acts: ReturnType<typeof useArticleActs>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const e = editOf(p);
  const run = async (f: Promise<boolean>) => { setBusy(true); if (await f) onClose(); else setBusy(false); };
  return (
    <Sheet title={big(e.what)} sub={`Гермес, ${when(p.created_at, today)}`} onClose={onClose}>
      <div className="p-pad">
        <div className="p-diff">{e.changes.map((c, i) => (c.diff?.length ? <DiffPieces key={i} pieces={c.diff} /> : <p key={i}>{c.label}</p>))}</div>
        {e.why && <p className="p-note">{e.why}</p>}
        {p.error && <p className="p-note red">Не применилось: {p.error}</p>}
        <div className="p-btns eq p-go"><button className="btn acc" disabled={busy} onClick={() => void run(acts.accept(p))}>Принять</button><Link className="btn" to={`/kb/${aid}/edit?p=${p.id}`}>Изменить</Link><button className="btn" disabled={busy} onClick={() => void run(acts.reject(p))}>Отклонить</button></div>
      </div>
    </Sheet>
  );
}

/** К чему привязать статью: задача, шаг шаблона, тип или реестр. */
export function TargetSheet({ onPick, onClose }: { onPick: (target: string, id: number, label: string) => void; onClose: () => void }) {
  const [kind, setKind] = useState("0");
  const [q, setQ] = useState("");
  const t = TARGETS[Number(kind)], items = useTargets(Number(kind), q);
  return (
    <Sheet title="Привязать статью" onClose={onClose}>
      <div className="p-pad"><Seg label="К чему" value={kind} onPick={setKind} items={TARGETS.map((x, i) => [String(i), x.short])} /></div>
      <label className="p-srch"><Icon n="search" /><input type="search" autoComplete="off" placeholder={`Найти: ${t.ru.toLowerCase()}`} aria-label="Найти" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {(items || []).map((x) => <button key={x.id} className="p-li" onClick={() => { onClose(); onPick(t.target, x.id, x.label); }}><span className="p-x"><b className="w4">{x.label}</b></span></button>)}
      {items && !items.length && <p className="p-lead">{q.trim() ? "Ничего не найдено." : t.none}</p>}
    </Sheet>
  );
}

// ---------- версии ----------

export function PhoneCompare() {
  const id = Number(useParams().id);
  return <Versions key={id} id={id} />;
}

function Versions({ id }: { id: number }) {
  const c = useCompare(id);
  const back = useBack(`/kb/${id}`);
  const [whole, setWhole] = useState(false);
  const { art, vers, va, vb } = c;
  if (c.err instanceof ApiError && c.err.status === 404) return <NoArticle />;
  const bar = <Bar back={`/kb/${id}`} title="Версии" sub={art && <small>{art.title}</small>} />;
  if (!art || !vers) return <>{bar}<main><Wait /></main></>;
  if (vers.length < 2) {
    return <>{bar}<main><Blank icon="journal" title="Сравнивать пока не с чем" text={`У статьи одна версия от ${dm(vers[0].at)}. Новая появится после вашей правки или принятой правки Гермеса.`}><Link className="btn" to={`/kb/${id}/edit`}>Править статью</Link></Blank></main></>;
  }
  const items = (not: number) => vers.filter((v) => v.version !== not).map((v) => ({ v: v.version, label: `версия ${v.version}, ${dm(v.at)}`, note: `${v.who}${v.note ? `: ${v.note}` : ""}` }));
  return (
    <>
      {bar}
      <main data-testid="kb-compare">
        <div className="p-pad"><div className="p-f2">
          <Choice label="Было" value={c.a} items={items(c.b)} onPick={(n) => c.pick(n, c.b)} />
          <Choice label="Стало" value={c.b} items={items(c.a)} onPick={(n) => c.pick(c.a, n)} />
        </div></div>
        {vb && <p className="p-lead p-who">{big(vb.who)}{vb.note ? `: ${vb.note}` : ""}</p>}
        {c.st.ins || c.st.del || whole ? <div className="p-art mdv"><DiffView rows={c.rows} only={!whole} ctx={c.ctx} /></div>
          : <p className="p-lead">{va?.title !== vb?.title ? `Текст тот же, изменилось название: «${va?.title}» → «${vb?.title}».` : "Текст тот же."}</p>}
        <div className="p-pad p-gap2"><button className="btn wide" aria-pressed={whole} onClick={() => setWhole(!whole)}>{whole ? "Только изменения" : "Показать статью целиком"}</button></div>
        <section className="p-sec full" data-testid="versions">
          <div className="p-sh"><h2>История</h2></div>
          {vers.map((v) => {
            const text = <><b>Версия {v.version}</b><small>{dm(v.at)} · {v.who}{v.note ? `: ${v.note}` : ""}</small></>;
            return (
              <div key={v.version} className="p-li">
                {v.version === c.cur ? <span className="p-x">{text}</span>
                  : <Link className="p-x" replace to={`?a=${v.version}&b=${c.cur}`} aria-label={`Сравнить версию ${v.version} с нынешней`} onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>{text}</Link>}
                {v.version === c.cur ? <span className="chip">сейчас</span> : <button className="btn sm" aria-label={`Вернуть версию ${v.version}`} onClick={() => void c.revert(v.version).then((ok) => { if (ok) back(); })}>Вернуть</button>}
              </div>
            );
          })}
        </section>
      </main>
    </>
  );
}
