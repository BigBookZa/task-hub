// Справочник: вкладки «Инструкции / Экспресс-справка / Комментарии», поиск, список по разделам (перетаскивание
// внутри раздела), статья, справа — правки Гермеса, история версий и комментарии (макет kb).
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, type Article, type ArticleBrief, type ArticleKind, type ChatScope, type KbList, type Proposal } from "../api";
import { Chat } from "../components/Chat";
import { useHermes } from "../components/HermesBar";
import { dm } from "../components/kb";
import { Icon } from "../components/Icon";
import { Markdown, type MdCtx } from "../components/md";
import { ScopeLabel, Shell } from "../components/Shell";
import { Dialog, Empty, useData, useUi } from "../components/ui";
import { plural } from "../util";

// только что удалённые статьи: пока список не перечитан, на них не переходить
const gone = new Set<number>();

const norm = (s: string) => s.toLocaleLowerCase("ru").replace(/ё/g, "е").trim();

export function useTitles(list: KbList | undefined): MdCtx {
  return useMemo(() => ({
    titles: Object.fromEntries([...(list?.guide || []), ...(list?.quick || [])].map((a) => [norm(a.title), a.id])),
  }), [list]);
}

/** Статьи по разделам, в порядке списка. */
export function bySection(items: ArticleBrief[]) {
  const g: [string, ArticleBrief[]][] = [];
  for (const a of items) {
    const s = a.section || "Без раздела", last = g[g.length - 1];
    if (last && last[0] === s) last[1].push(a); else g.push([s, [a]]);
  }
  return g;
}

/** Действия со статьёй — общие для компьютера и телефона; true — получилось. */
export function useArticleActs(a: Article) {
  const ui = useUi();
  const n = a.versions.length;
  const run = async (f: () => Promise<unknown>, msg = "", undoLast = true) => {
    try { await f(); if (msg) ui.toast(msg, { undoLast }); return true; } catch (e) { ui.fail(e); return false; }
  };
  return {
    remove: () => run(() => api.deleteArticle(a.id).then(() => gone.add(a.id)), `Статья «${a.title}» удалена`),
    comment: (text: string) => run(() => api.commentArticle(a.id, { text })),
    uncomment: (id: number) => run(() => api.deleteArticleComment(id), "Комментарий удалён"),
    link: (target: string, id: number) => run(() => api.linkArticle(a.id, target, id), "Статья привязана"),
    accept: (p: Proposal) => run(() => api.accept(p.id), "Правка принята — новая версия статьи", false),
    reject: (p: Proposal) => run(() => api.reject(p.id), "Правка отклонена", false),
    /** Что пропадёт вместе со статьёй. */
    goes: `Уйдут ${n > 1 ? `все ${n} ${plural(n, "версия", "версии", "версий")}` : "текст"}, комментарии и ссылки из задач, типов и шаблонов. Вернуть можно кнопкой «Отменить» или из журнала.`,
  };
}

export function KbTop({ q, setQ, kind }: { q?: string; setQ?: (s: string) => void; kind?: ArticleKind }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!setQ) return;
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !el.closest("input,textarea,select,[contenteditable]")) { e.preventDefault(); ref.current?.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [setQ]);
  return (
    <div className="top"><h1>Справочник</h1><span className="sp" />
      {setQ && (
        <label className="search"><Icon n="search" />
          <input ref={ref} placeholder="Найти в справочнике" aria-label="Найти в справочнике" value={q}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQ("")} />
          {!q && <kbd>/</kbd>}
        </label>
      )}
      <Link className="btn pri" to={`/kb/new${kind === "quick" ? "?kind=quick" : ""}`}>+ Статья</Link>
    </div>
  );
}

export default function Kb() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const [list] = useData(api.kb);
  const [q, setQ] = useState("");
  const aid = id ? Number(id) : null;
  const [art, , artErr] = useData(() => (aid ? api.article(aid) : Promise.resolve(null)), [aid]);
  const ctx = useTitles(list);
  const tab = (sp.get("tab") as ArticleKind | "comments" | null) || (art ? art.kind : "guide");
  const items = list ? (tab === "quick" ? list.quick : list.guide) : [];
  // без номера — первая статья вкладки
  const shown: Article | null = aid ? (art || null) : null;
  const nav = useNavigate();
  useEffect(() => {
    const first = items.find((x) => !gone.has(x.id));
    if (!aid && list && tab !== "comments" && first && !q) nav(`/kb/${first.id}${tab === "quick" ? "?tab=quick" : ""}`, { replace: true });
  }, [aid, list, tab, items, q, nav]);
  // список перечитан — удалённых в нём нет, а вернувшиеся «Отменить» снова можно открывать
  const seen = useRef(list);
  useEffect(() => { if (list && seen.current && list !== seen.current) gone.clear(); seen.current = list; }, [list]);

  const setTab = (t: string) => { setQ(""); if (aid) nav(`/kb?tab=${t}`); else setSp({ tab: t }); };
  const empty = list && !list.guide.length && !list.quick.length;
  const side = shown && !q && tab !== "comments" ? <ArticleSide a={shown} /> : undefined;

  let body: ReactNode;
  if (!list) body = <div className="kw" />;
  else if (q.trim()) body = <SearchResults q={q} />;
  else if (tab === "comments") body = <CommentFeed />;
  else if (empty) body = (
    <div className="kw"><Empty icon="kb" title="Справочник пуст"
      text="Здесь будут инструкции к шагам шаблона, экспресс-справка с короткими ответами на «как это делается» и комментарии, оставленные в задачах. Гермес читает всё это, когда помогает с задачей.">
      <Link className="btn pri" to="/kb/new">+ Инструкция</Link><Link className="btn" to="/kb/new?kind=quick">+ Экспресс-справка</Link></Empty></div>);
  else if (!items.length) body = (
    <div className="kw"><Empty icon="kb" title={tab === "quick" ? "Экспресс-справки пока нет" : "Инструкций пока нет"}
      text={tab === "quick" ? "Короткие ответы на «как это делается»: два-три предложения, без шагов." : "Пошаговые инструкции к шагам шаблона и разовым делам."}>
      <Link className="btn pri" to={`/kb/new${tab === "quick" ? "?kind=quick" : ""}`}>+ Статья</Link></Empty></div>);
  else body = (
    <div className="kbsplit">
      <ArticleList items={items} current={shown?.id ?? aid} tab={tab} />
      {artErr ? <div className="kw"><Empty icon="kb" title="Статья не найдена" text="Её удалили или ссылка неверная." /></div>
        : shown ? <ArticleView a={shown} ctx={ctx} /> : <div className="art" />}
    </div>
  );

  return (
    <Shell side={side} hermes={{ scope: side && shown ? `article:${shown.id}` : "kb" }}>
      <KbTop q={q} setQ={setQ} kind={tab === "quick" ? "quick" : "guide"} />
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "guide"} className={tab === "guide" ? "on" : ""} onClick={() => setTab("guide")}>Инструкции{list && list.guide.length ? <span>{list.guide.length}</span> : null}</button>
        <button role="tab" aria-selected={tab === "quick"} className={tab === "quick" ? "on" : ""} onClick={() => setTab("quick")}>Экспресс-справка{list && list.quick.length ? <span>{list.quick.length}</span> : null}</button>
        <button role="tab" aria-selected={tab === "comments"} className={tab === "comments" ? "on" : ""} onClick={() => setTab("comments")}>Комментарии{list && list.comments ? <span>{list.comments}</span> : null}</button>
      </div>
      {body}
    </Shell>
  );
}

function ArticleList({ items, current, tab }: { items: ArticleBrief[]; current: number | null; tab: string }) {
  const ui = useUi();
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const groups = useMemo(() => bySection(items), [items]);
  const drop = async (target: ArticleBrief) => {
    const from = items.find((x) => x.id === drag);
    setDrag(null); setOver(null);
    if (!from || from.id === target.id || from.section !== target.section) return;
    const ids = items.filter((x) => x.section === target.section && x.id !== from.id).map((x) => x.id);
    ids.splice(ids.indexOf(target.id), 0, from.id);
    try { await api.reorderArticles(ids); } catch (e) { ui.fail(e); }
  };
  return (
    <nav className="kbl" aria-label="Статьи">
      {groups.map(([sec, arts]) => (
        <Fragment key={sec}>
          <div className="al-h">{sec}</div>
          {arts.map((a) => (
            <Link key={a.id} to={`/kb/${a.id}${tab === "quick" ? "?tab=quick" : ""}`} draggable
              className={(a.id === current ? "on" : "") + (drag === a.id ? " drag" : "") + (over === a.id && drag !== a.id ? " over" : "")}
              onDragStart={(e) => { setDrag(a.id); e.dataTransfer.effectAllowed = "move"; }}
              onDragOver={(e) => { if (drag !== null && items.find((x) => x.id === drag)?.section === a.section) { e.preventDefault(); setOver(a.id); } }}
              onDragLeave={() => setOver((o) => (o === a.id ? null : o))} onDragEnd={() => { setDrag(null); setOver(null); }}
              onDrop={(e) => { e.preventDefault(); void drop(a); }}>
              {a.title}<small>v{a.version}{a.step ? ` · ${a.step}` : ""}</small>
            </Link>
          ))}
        </Fragment>
      ))}
    </nav>
  );
}

function versionLine(a: Article): string {
  const v = a.last;
  if (!v) return `версия ${a.version}`;
  const who = v.actor === "hermes" ? (v.accepted ? `правил Гермес ${dm(v.at)}, принято вами` : `правил Гермес ${dm(v.at)}`) : `правили вы ${dm(v.at)}`;
  return `версия ${a.version} · ${a.version === 1 ? `создана ${dm(v.at)}` : who}`;
}

function ArticleView({ a, ctx }: { a: Article; ctx: MdCtx }) {
  const acts = useArticleActs(a);
  const nav = useNavigate();
  const [del, setDel] = useState(false);
  const remove = async () => { setDel(false); if (await acts.remove()) nav(`/kb${a.kind === "quick" ? "?tab=quick" : ""}`); };
  return (
    <article className="art" data-testid="article">
      <h2>{a.title}</h2>
      <div className="meta">
        <span className="chip">{a.kind_ru}</span><span>{versionLine(a)}</span><span>· {a.minutes} мин чтения</span>
        <span className="sp" />
        <Link className="btn sm" to={`/kb/${a.id}/edit`}>Править</Link>
        <a className="btn sm ghost" href={`/kb/${a.id}`} target="_blank" rel="noreferrer" title="Открыть статью в новой вкладке">В новой вкладке</a>
        <button className="btn sm ghost danger" onClick={() => setDel(true)}>Удалить</button>
      </div>
      <div className="mdv">{a.body.trim() ? <Markdown text={a.body} ctx={ctx} /> : <p className="muted">Текста пока нет. <Link to={`/kb/${a.id}/edit`}>Написать</Link></p>}</div>
      <div className="used" data-testid="used-in">Используется в:
        {a.used_in.length ? a.used_in.map((u, i) => (
          <Link key={i} className="chip" to={u.target === "task" ? `/task/${u.id}` : u.target === "step" ? `/templates/${u.template_id}`
            : u.target === "type" ? `/types/${u.id}` : `/r/${u.id}`}>{u.label}</Link>
        )) : <span>пока нигде. Привязать можно в правке статьи или в карточке задачи.</span>}
      </div>
      {del && (
        <Dialog title={`Удалить статью «${a.title}»?`} onClose={() => setDel(false)}
          foot={<><button className="btn" onClick={() => setDel(false)}>Не удалять</button><button className="btn danger" onClick={remove}>Удалить</button></>}>
          <p>{acts.goes}</p>
        </Dialog>
      )}
    </article>
  );
}

/** Панель статьи: вкладки «Гермес» (чат этой статьи, правки приходят карточкой «было/стало»), «История версий»,
 * «Комментарии». Точка у «Гермеса» — правка ждёт решения. */
function ArticleSide({ a }: { a: Article }) {
  const acts = useArticleActs(a);
  const connected = !!useHermes()?.connected;
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"chat" | "ver" | "cm">("chat");
  const [info, setInfo] = useState<ChatScope | null>(null);
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    if (!(await acts.comment(t))) setText(t);
  };
  const tabBtn = (k: typeof tab, label: ReactNode) => (
    <button role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}</button>
  );
  return (
    <aside className="aside" aria-label="Гермес и история статьи">
      <div className="ah"><i className="av">Г</i><div style={{ minWidth: 0 }}><b>Гермес</b><ScopeLabel info={info ?? { scope: `article:${a.id}`, label: "Статья", name: a.title, link: "", task_id: null, bar: "" }} connected={connected} /></div></div>
      <div className="ptabs" role="tablist" aria-label="Панель статьи">
        {tabBtn("chat", <>Гермес{a.proposals.length > 0 && <i className="dot" title="Правка ждёт вашего решения" />}</>)}
        {tabBtn("ver", <>История версий<span>{a.versions.length}</span></>)}
        {tabBtn("cm", <>Комментарии{a.comments.length ? <span>{a.comments.length}</span> : null}</>)}
      </div>
      {tab === "chat" ? <Chat scope={`article:${a.id}`} connected={connected} onInfo={setInfo} /> : (
      <div className="kbside">
        {tab === "ver" && <section className="panel"><div className="ph"><b>История версий</b><span className="muted">{a.versions.length}</span></div>
          <div className="pb" style={{ paddingTop: 4, paddingBottom: 4 }}>
            <ul className="ver" data-testid="versions">
              {a.versions.map((v, i) => (
                <li key={v.version}><b>v{v.version}</b><span>{dm(v.at)} · {v.who}{v.note ? `: ${v.note}` : ""}</span>
                  {i === 0 ? (a.versions.length > 1 ? <Link className="lnk" to={`/kb/${a.id}/compare?a=${a.versions[1].version}&b=${v.version}`}>Сравнить</Link> : <span />)
                    : <Link className="lnk" to={`/kb/${a.id}/compare?a=${v.version}&b=${a.version}`}>Сравнить</Link>}
                </li>
              ))}
            </ul></div></section>}
        {tab === "cm" && <section className="panel"><div className="ph"><b>Комментарии</b><span className="muted">{a.comments.length || ""}</span></div>
          <div className="pb kcm">
            {a.comments.map((c) => (
              <div key={c.id} className="one">«{c.text}» <small>· {c.author === "hermes" ? "Гермес" : "вы"}
                {c.task_id ? <>, из задачи <Link to={`/task/${c.task_id}`}>«{c.task_title}»</Link></> : null}, {dm(c.at)}</small>
                <button className="x" onClick={() => void acts.uncomment(c.id)} aria-label="Удалить комментарий">удалить</button></div>
            ))}
            <input className="inp" placeholder="Комментарий к статье…" aria-label="Комментарий к статье" value={text}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
          </div></section>}
      </div>)}
    </aside>
  );
}

function SearchResults({ q }: { q: string }) {
  const [hits] = useData(() => api.kbSearch(q), [q]);
  return (
    <div className="kbs" data-testid="kb-search">
      {!hits ? null : hits.length === 0 ? <Empty icon="search" title="Ничего не нашлось" text={`По «${q}» нет ни в названиях, ни в тексте статей.`} />
        : hits.map((h) => (
          <Link key={h.id} className="res" to={`/kb/${h.id}${h.kind === "quick" ? "?tab=quick" : ""}`}>
            <b>{h.title}</b><small>{h.kind_ru}{h.section ? ` · ${h.section}` : ""} · v{h.version}</small>
            {h.snippet && <p>{h.snippet.before}{h.snippet.hit && <mark className="hitm">{h.snippet.hit}</mark>}{h.snippet.after}</p>}
          </Link>
        ))}
    </div>
  );
}

function CommentFeed() {
  const [feed] = useData(api.kbComments);
  return (
    <div className="kbc" data-testid="kb-comments">
      {!feed ? null : feed.length === 0 ? <Empty icon="kb" title="Комментариев пока нет"
        text="Здесь собираются комментарии к статьям: ваши, Гермеса и перенесённые из задач кнопкой «В статью»." />
        : feed.map((c) => (
          <div key={c.id} className="cm2"><span className={"ava2" + (c.author === "hermes" ? " h" : "")}>{c.author === "hermes" ? "Г" : "Я"}</span>
            <div><small>к статье <Link to={`/kb/${c.article_id}`}>«{c.article}»</Link>{c.task_id ? <> · из задачи <Link to={`/task/${c.task_id}`}>«{c.task_title}»</Link></> : null} · {dm(c.at)}</small>
              <p>{c.text}</p></div></div>
        ))}
    </div>
  );
}
