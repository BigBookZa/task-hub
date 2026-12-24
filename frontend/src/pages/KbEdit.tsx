// Правка и новая статья (макет kb-edit): название, вид, раздел с подсказкой, «Используется в», Markdown с кнопками
// и просмотром, скриншот по Ctrl+V / перетаскиванием / кнопкой, подпись версии и «Сохранить версию N».
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, type Article, type ArticleKind, type UsedIn } from "../api";
import { ArticleEditCard, ArticlePicker, TargetPicker } from "../components/kb";
import { Icon } from "../components/Icon";
import { Markdown, editsReflected } from "../components/md";
import { Shell } from "../components/Shell";
import { useData, useUi } from "../components/ui";
import { useTitles } from "./Kb";

const IMG = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`);
const PLACEHOLDER = "Зачем и когда это делать — одним абзацем.\n\n### Порядок\n1. Первый шаг.\n2. Второй шаг.\n\n> **Стоп-сигнал**\n> Когда остановиться и что делать вместо этого.";

type Up = { name: string; size: number; path?: string; state: "load" | "ok" | "err"; error?: string; url?: string };

export default function KbEdit() {
  const { id } = useParams();
  const aid = id ? Number(id) : null;
  const [sp] = useSearchParams();
  const pid = sp.get("p") ? Number(sp.get("p")) : null;
  const [art] = useData(() => (aid ? api.article(aid) : Promise.resolve(null)), [aid], { fresh: true });
  const [pb] = useData(() => (pid ? api.proposalBody(pid) : Promise.resolve(null)), [pid], { fresh: true });
  if (aid && (!art || (pid && !pb))) return <Shell><div className="top"><h1>Справочник</h1></div></Shell>;
  return <Editor key={`${aid}-${pid}`} art={art || null} initBody={pb?.body} initNote={pb?.note} pid={pid}
    kind={(sp.get("kind") as ArticleKind) || "guide"} />;
}

function Editor({ art, initBody, initNote, pid, kind: kind0 }: {
  art: Article | null; initBody?: string; initNote?: string; pid: number | null; kind: ArticleKind;
}) {
  const ui = useUi();
  const nav = useNavigate();
  const [list] = useData(api.kb);
  const ctx = useTitles(list);
  const [title, setTitle] = useState(art?.title || "");
  const [kind, setKind] = useState<ArticleKind>(art?.kind || kind0);
  const [section, setSection] = useState(art?.section || "");
  const [body, setBody] = useState(initBody ?? art?.body ?? "");
  const [note, setNote] = useState(initNote || "");
  const [mode, setMode] = useState<"text" | "view">("text");
  const [secOpen, setSecOpen] = useState(false);
  const [links, setLinks] = useState<UsedIn[]>([]); // у новой статьи — до сохранения
  const [pickT, setPickT] = useState(false);
  const [pickA, setPickA] = useState(false);
  const [up, setUp] = useState<Up | null>(null);
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);

  const dirty = !art ? !!(title.trim() || body.trim())
    : title !== art.title || body !== art.body || kind !== art.kind || section !== art.section || !!pid;
  const textDirty = !art || title !== art.title || body !== art.body;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const secs = (list?.sections || []).filter((s) => !section.trim() || s.name.toLocaleLowerCase("ru").includes(section.trim().toLocaleLowerCase("ru")));
  const exact = (list?.sections || []).some((s) => s.name.toLocaleLowerCase("ru") === section.trim().toLocaleLowerCase("ru"));

  // ---------- вставка в текст ----------
  const insert = (text: string, wrap?: [string, string]) => {
    const el = ta.current;
    const s = el ? el.selectionStart : body.length, e = el ? el.selectionEnd : body.length;
    const sel = body.slice(s, e);
    const piece = wrap ? wrap[0] + (sel || text) + wrap[1] : text;
    const next = body.slice(0, s) + piece + body.slice(e);
    setBody(next);
    requestAnimationFrame(() => {
      if (!ta.current) return;
      ta.current.focus();
      const at = wrap && !sel ? s + wrap[0].length : s + piece.length;
      ta.current.setSelectionRange(at, wrap && !sel ? at + text.length : at);
    });
  };
  const lineStart = () => {
    const s = ta.current?.selectionStart ?? body.length;
    return s === 0 || body[s - 1] === "\n" ? "" : "\n";
  };
  const steps = () => {
    const el = ta.current;
    const s = el?.selectionStart ?? body.length, e = el?.selectionEnd ?? body.length;
    if (s === e) { insert(lineStart() + "1. "); return; }
    const a = body.lastIndexOf("\n", s - 1) + 1;
    const lines = body.slice(a, e).split("\n");
    let n = 0;
    const out = lines.map((l) => (l.trim() ? `${++n}. ${l.replace(/^\s*(\d+[.)]|[-*])\s+/, "")}` : l)).join("\n");
    setBody(body.slice(0, a) + out + body.slice(e));
  };
  const upload = async (f: File) => {
    if (!IMG.includes(f.type)) { ui.toast("Можно только картинки: PNG, JPG, WebP или GIF", { err: true }); return; }
    if (f.size > 10 * 1024 * 1024) { setUp({ name: f.name, size: f.size, state: "err", error: "больше 10 МБ" }); return; }
    const name = f.name && f.name !== "image.png" ? f.name : `скриншот.${f.type.split("/")[1].replace("jpeg", "jpg")}`;
    const local = URL.createObjectURL(f);
    setUp({ name, size: f.size, state: "load", url: local });
    try {
      const r = await api.uploadFile(f, name);
      insert(`${lineStart()}![Скриншот](${r.path})\n`);
      setUp({ name: r.name, size: r.size, path: r.path, state: "ok", url: local });
    } catch (e) {
      setUp({ name, size: f.size, state: "err", error: e instanceof Error ? e.message : String(e), url: local });
    }
  };
  const dropUp = () => {
    if (up?.path) setBody((b) => b.replace(new RegExp(`\\n?!\\[[^\\]]*\\]\\(${up.path!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)\\n?`), "\n"));
    setUp(null);
  };

  // ---------- сохранение ----------
  const save = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      if (!art) {
        const a = await api.createArticle({ title, kind, section, body, note: note.trim(),
          links: links.map((l) => ({ target: l.target, target_id: l.id })) });
        ui.toast(`Статья «${a.title}» создана`, { undoLast: true });
        nav(`/kb/${a.id}${a.kind === "quick" ? "?tab=quick" : ""}`);
      } else {
        const a = await api.saveArticle(art.id, { title, kind, section, body, note: note.trim(), ...(pid ? { proposal_id: pid } : {}) });
        ui.toast(a.version !== art.version ? `Сохранено: версия ${a.version}` : "Сохранено", { undoLast: true });
        nav(`/kb/${a.id}${a.kind === "quick" ? "?tab=quick" : ""}`);
      }
    } catch (e) { ui.fail(e); } finally { setBusy(false); }
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "ы")) { e.preventDefault(); void save(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const cancel = () => nav(art ? `/kb/${art.id}` : "/kb");

  const used = art ? art.used_in : links;
  const unlink = async (u: UsedIn) => {
    if (!art) { setLinks((ls) => ls.filter((x) => !(x.target === u.target && x.id === u.id))); return; }
    try { await api.unlinkArticle(art.id, u.target, u.id); } catch (e) { ui.fail(e); }
  };
  const link = async (target: string, tid: number, label: string) => {
    setPickT(false);
    if (!art) { setLinks((ls) => [...ls, { target: target as UsedIn["target"], id: tid, label }]); return; }
    try { await api.linkArticle(art.id, target, tid); ui.toast("Статья привязана", { undoLast: true }); } catch (e) { ui.fail(e); }
  };

  const changed = useMemo(() => {
    if (!art) return "";
    const parts = [];
    if (title !== art.title) parts.push("название");
    if (body !== art.body) parts.push("текст");
    if (kind !== art.kind) parts.push("вид");
    if (section !== art.section) parts.push("раздел");
    return parts.join(", ");
  }, [art, title, body, kind, section]);

  const side = (
    <aside className="aside" aria-label="Гермес">
      <div className="ah"><i className="av">Г</i><div><b>Гермес</b><span>{art ? "ждёт, пока вы правите" : "в сети"}</span></div></div>
      <div className="kbside">
        {art?.proposals.filter((p) => p.id !== pid).map((p) => (
          <ArticleEditCard key={p.id} p={p} reflected={editsReflected(body, p.changes.flatMap((c) => c.diff || []))} />
        ))}
        {!art && (
          <section className="panel"><div className="ph"><b>Черновик от Гермеса</b></div><div className="pb draft">
            <p>Гермес может написать первую версию по выполненным задачам. Она придёт карточкой в «Подтвердить», в справочник попадёт после вашего «Принять».</p>
            <div className="say2">«Напиши {kind === "quick" ? "экспресс-справку" : "инструкцию"} «{title.trim() || "…"}» по выполненным задачам»</div>
            <button className="btn sm" style={{ alignSelf: "flex-start" }} disabled={!title.trim()}
              onClick={() => api.chatSend("kb", `Напиши черновик ${kind === "quick" ? "экспресс-справки" : "инструкции"} для справочника «${title.trim()}»${section.trim() ? ` (раздел «${section.trim()}»)` : ""} по выполненным задачам и пришли через propose_changes действием create_article.`)
                .then(() => ui.toast("Гермес пишет черновик — придёт в «Подтвердить»"), ui.fail)}>Попросить черновик</button>
          </div></section>
        )}
        <section className="panel"><div className="ph"><b>Разметка</b><span className="muted">как выглядит в статье</span></div>
          <div className="pb" style={{ paddingTop: 2, paddingBottom: 2 }}>
            <ul className="cheat">
              <li><code>### Порядок</code><span>подзаголовок</span></li>
              <li><code>1. Шаг</code><span>нумерованный шаг</span></li>
              <li><code>**текст**</code><span>жирный, главное в шаге</span></li>
              <li><code>&gt; **Стоп-сигнал**</code><span>жёлтая выноска</span></li>
              <li><code>[[Проверка прокси]]</code><span>ссылка на статью</span></li>
              <li><code>Ctrl+V</code><span>скриншот, до 10 МБ: PNG, JPG, WebP, GIF</span></li>
            </ul></div></section>
      </div>
    </aside>
  );

  return (
    <Shell side={side}>
      <div className="top"><h1>Справочник</h1><span className="sp" /></div>
      <div className="kw" data-testid="kb-editor">
        <div className="crumb2">
          <Link to={art ? `/kb/${art.id}` : "/kb"}><Icon n="back" size={14} />{art ? art.title : "Справочник"}</Link>
          <span>· {art ? `правка версии ${art.version}` : "новая статья"}{pid ? " · с правкой Гермеса" : ""}</span>
          {art && changed && <span className="st2" data-testid="dirty"><i />изменено: {changed} · не сохранено</span>}
        </div>
        <div className="edh">
          <input className="ttl" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Название статьи"
            placeholder={kind === "quick" ? "Вопрос, например «Код SMS не пришёл»" : "Название, например «Прогрев: 5 дней»"} autoFocus={!art} />
          <div className="mrow">
            <div className="field"><label>Вид</label>
              <span className="seg">
                <button type="button" className={kind === "guide" ? "on" : ""} onClick={() => setKind("guide")}>Инструкция</button>
                <button type="button" className={kind === "quick" ? "on" : ""} onClick={() => setKind("quick")}>Экспресс-справка</button>
              </span></div>
            <div className="field combo"><label htmlFor="kb-sec">Раздел</label>
              <input id="kb-sec" className="inp" value={section} placeholder="Без раздела" autoComplete="off"
                onChange={(e) => { setSection(e.target.value); setSecOpen(true); }} onFocus={() => setSecOpen(true)}
                onBlur={() => setTimeout(() => setSecOpen(false), 150)} onKeyDown={(e) => e.key === "Escape" && setSecOpen(false)} />
              {secOpen && (secs.length > 0 || (section.trim() && !exact)) && (
                <div className="drop" role="listbox">
                  {secs.map((s) => <button key={s.name} type="button" className={s.name === section ? "on" : ""} onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { setSection(s.name); setSecOpen(false); }}>{s.name}<span>{s.count} {s.count === 1 ? "статья" : s.count < 5 ? "статьи" : "статей"}</span></button>)}
                  {section.trim() && !exact && <button type="button" className="new" onMouseDown={(e) => e.preventDefault()} onClick={() => setSecOpen(false)}>Новый раздел «{section.trim()}»</button>}
                </div>
              )}
            </div>
          </div>
          <div className="urow"><span>Используется в</span>
            <div className="used2">
              {used.map((u) => (
                <span key={`${u.target}-${u.id}`} className="chip">{u.label}
                  <button aria-label={`Отвязать: ${u.label}`} onClick={() => unlink(u)}><Icon n="x" size={12} /></button></span>
              ))}
              <button className="add" type="button" onClick={() => setPickT(true)}>{used.length ? "+ привязать" : "+ привязать задачу, тип, шаг шаблона или реестр"}</button>
            </div></div>
        </div>

        <div className={"mdx" + (dropping ? " dropping" : "")}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => { const f = e.dataTransfer.files[0]; setDropping(false); if (f) { e.preventDefault(); setMode("text"); void upload(f); } }}>
          <div className="tb">
            <span className="seg">
              <button type="button" className={mode === "text" ? "on" : ""} onClick={() => setMode("text")}>Текст</button>
              <button type="button" className={mode === "view" ? "on" : ""} onClick={() => setMode("view")}>Просмотр</button>
            </span>
            <button className="ib" type="button" title="Жирный, Ctrl+B" disabled={mode !== "text"} onClick={() => insert("главное", ["**", "**"])}><b>Ж</b>Жирный</button>
            <button className="ib" type="button" title="Нумерованные шаги" disabled={mode !== "text"} onClick={steps}><Icon n="list" />Шаги</button>
            <button className="ib" type="button" title="Выноска «Стоп-сигнал»" disabled={mode !== "text"} onClick={() => insert(`${lineStart()}\n> **Стоп-сигнал**\n> `)}><Icon n="lock" />Стоп-сигнал</button>
            <span className="sep" />
            <button className="ib" type="button" title="Скриншот из файла; можно вставить Ctrl+V или перетащить" onClick={() => file.current?.click()}><Icon n="card" />Скриншот</button>
            <button className="ib" type="button" title="Ссылка на другую статью" disabled={mode !== "text"} onClick={() => setPickA(true)}><Icon n="kb" />Статья</button>
            <span className="hint2">Ctrl+V вставит скриншот</span>
            <input ref={file} type="file" accept={IMG.join(",")} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setMode("text"); void upload(f); } }} />
          </div>
          {mode === "text" ? (
            <textarea ref={ta} className="src" aria-label="Текст статьи" value={body} placeholder={kind === "quick" ? "Два-три предложения: что делать и чего не делать." : PLACEHOLDER}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "и")) { e.preventDefault(); insert("главное", ["**", "**"]); } }}
              onPaste={(e) => {
                const f = [...e.clipboardData.files].find((x) => IMG.includes(x.type));
                if (f) { e.preventDefault(); void upload(f); }
              }} />
          ) : (
            <div className="prev mdv" data-testid="kb-preview">{body.trim() ? <Markdown text={body} ctx={ctx} /> : <p className="muted">Текста пока нет.</p>}</div>
          )}
          {up && (
            <div className="up" data-testid="kb-upload">
              {up.url && <img src={up.url} alt="" />}
              <div><b>{up.name}</b> <span>· {kb(up.size)}</span></div>
              {up.state === "load" ? <span className="ok2" style={{ color: "var(--muted)" }}>загружается…</span>
                : up.state === "ok" ? <span className="ok2">загружен</span> : <span className="bad">не загрузился: {up.error}</span>}
              <button className="btn sm ghost" onClick={dropUp}>Убрать</button>
            </div>
          )}
        </div>

        <div className="save">
          <div className="field"><label htmlFor="kb-note">Что изменили</label>
            <input id="kb-note" className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder={art ? "правка" : "первая версия"}
              onKeyDown={(e) => e.key === "Enter" && save()} /></div>
          <button className="btn pri" disabled={busy || !title.trim() || (!!art && !dirty)} onClick={save}>
            {!art ? "Сохранить первую версию" : textDirty ? `Сохранить версию ${art.version + 1}` : "Сохранить"}</button>
          <button className="btn" onClick={cancel}>Отмена</button>
          <p className="help">{!art ? (title.trim() ? "Раздел можно оставить пустым: статья попадёт в «Без раздела»." : "Чтобы сохранить, нужно название. Раздел можно оставить пустым: статья попадёт в «Без раздела».")
            : "Пустая подпись запишется как «вы: правка». Старый текст останется в истории версий, его можно сравнить и вернуть."}</p>
        </div>
      </div>
      {pickT && <TargetPicker onPick={link} onClose={() => setPickT(false)} />}
      {pickA && <ArticlePicker title="Ссылка на статью" exclude={art ? [art.id] : []} onClose={() => setPickA(false)}
        onPick={(x) => { setPickA(false); const t = [...(list?.guide || []), ...(list?.quick || [])].find((a) => a.id === x); if (t) insert(`[[${t.title}]]`); }} />}
    </Shell>
  );
}
