// Общие части справочника: карточка правки Гермеса, выбор статьи, выбор «к чему привязать», строка статей у задачи,
// типа, шага и реестра.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type ArticleRef, type KbList, type KbOptions, type Proposal } from "../api";
import { localDay, shortDay } from "../util";
import { Icon } from "./Icon";
import { DiffPieces } from "./md";
import { Dialog, useData, useUi } from "./ui";

export const dm = (ts: string) => shortDay(localDay(ts));
export const VIA_RU: Record<ArticleRef["via"], string> = { own: "", step: "шаг шаблона", type: "тип задачи" };

/** Правка Гермеса: изменения статьи, что предлагает и почему. */
export function editOf(p: Proposal) {
  const changes = p.changes.filter((c) => c.tool === "update_article");
  return { changes, what: changes.map((c) => c.label).join(", "), why: changes.map((c) => c.why).find(Boolean) };
}

/** «Гермес предлагает правку»: куски «было / стало», почему, Принять / Изменить / Отклонить. */
export function ArticleEditCard({ p, reflected }: { p: Proposal; reflected?: boolean }) {
  const ui = useUi();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const pending = p.state === "pending";
  const { changes: kb, what, why } = editOf(p);
  const run = (f: () => Promise<unknown>, done: string) => {
    setBusy(true);
    f().then(() => ui.toast(done)).catch(ui.fail).finally(() => setBusy(false));
  };
  return (
    <section className="conf" data-proposal={p.id} data-testid="kb-edit-card">
      <div className="h">{pending ? "Гермес предлагает правку" : p.title}
        <span>{pending ? what.slice(0, 60) : p.outcome || (p.state === "accepted" ? "принято" : "отклонено")}</span></div>
      <div className="pdiff">{kb.map((c, i) => c.diff?.length ? <DiffPieces key={i} pieces={c.diff} /> : <p key={i}>{c.label}</p>)}</div>
      {why && <div className="pwhy2">{why}</div>}
      {p.error && pending && <div className="perr">Не применилось: {p.error}</div>}
      {pending && reflected && <div className="wait">Вы уже вписали это в текст. После сохранения карточка закроется сама как «учтено».</div>}
      {pending && !reflected && (
        <div className="a">
          <button className="btn sm acc" disabled={busy} onClick={() => run(() => api.accept(p.id), "Правка принята — новая версия статьи")}>Принять</button>
          <button className="btn sm" disabled={busy} onClick={() => nav(`/kb/${p.article_id}/edit?p=${p.id}`)}>Изменить</button>
          <button className="btn sm ghost" disabled={busy} onClick={() => run(() => api.reject(p.id), "Правка отклонена")}>Отклонить</button>
        </div>
      )}
    </section>
  );
}

/** Статьи по запросу; пусто — все. */
export function useFindArticle(q: string, list: KbList | undefined, exclude: number[] = []) {
  const [hits] = useData(() => (q.trim() ? api.kbSearch(q) : Promise.resolve(null)), [q]);
  return (hits ?? (list ? [...list.guide, ...list.quick] : [])).filter((a) => !exclude.includes(a.id)).slice(0, 40);
}

/** Выбрать статью: поиск по справочнику. */
export function ArticlePicker({ title, onPick, onClose, exclude = [] }: {
  title: string; onPick: (id: number) => void; onClose: () => void; exclude?: number[];
}) {
  const [q, setQ] = useState("");
  const [list] = useData(api.kb);
  const items = useFindArticle(q, list, exclude);
  return (
    <Dialog title={title} onClose={onClose}>
      <input className="inp" autoFocus placeholder="Найти статью…" aria-label="Найти статью" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="picklist">
        {items.length === 0 ? <span className="muted" style={{ padding: 10 }}>{list && !list.guide.length && !list.quick.length ? "В справочнике пока нет статей" : "Ничего не найдено"}</span>
          : items.map((a) => <button key={a.id} onClick={() => onPick(a.id)}>{a.title}<small>{a.kind_ru}{a.section ? ` · ${a.section}` : ""}</small></button>)}
      </div>
    </Dialog>
  );
}

export const TARGETS: { key: keyof KbOptions; target: string; ru: string; short: string; none: string }[] = [
  { key: "tasks", target: "task", ru: "Задача", short: "Задача", none: "Открытых задач нет." },
  { key: "steps", target: "step", ru: "Шаг шаблона", short: "Шаг", none: "Шаблонов цепочек пока нет." },
  { key: "types", target: "type", ru: "Тип задачи", short: "Тип", none: "Типов задач пока нет." },
  { key: "registries", target: "registry", ru: "Реестр", short: "Реестр", none: "Реестров пока нет." },
];
/** Что можно привязать: вид из TARGETS и поиск по названию. */
export function useTargets(kind: number, q: string) {
  const [opts] = useData(api.kbOptions);
  const s = q.trim().toLocaleLowerCase("ru");
  return opts?.[TARGETS[kind].key].filter((x) => !s || x.label.toLocaleLowerCase("ru").includes(s)).slice(0, 60);
}

/** «+ привязать»: задача, шаг шаблона, тип или реестр. */
export function TargetPicker({ onPick, onClose }: { onPick: (target: string, id: number, label: string) => void; onClose: () => void }) {
  const [kind, setKind] = useState(0);
  const [q, setQ] = useState("");
  const t = TARGETS[kind];
  const items = useTargets(kind, q) || [];
  return (
    <Dialog title="Привязать статью" onClose={onClose}>
      <span className="seg" style={{ alignSelf: "flex-start" }}>
        {TARGETS.map((x, i) => <button key={x.key} className={i === kind ? "on" : ""} onClick={() => setKind(i)}>{x.ru}</button>)}
      </span>
      <input className="inp" autoFocus placeholder="Найти…" aria-label="Найти" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="picklist">
        {items.length === 0 ? <span className="muted" style={{ padding: 10 }}>Ничего не найдено</span>
          : items.map((x) => <button key={x.id} onClick={() => onPick(t.target, x.id, x.label)}>{x.label}<small>{t.ru}</small></button>)}
      </div>
    </Dialog>
  );
}

/** Статьи у задачи или реестра: ссылки, «+ статья», отвязать свою. */
export function ArticleChips({ items, target, targetId, compact }: {
  items: ArticleRef[]; target: "task" | "registry"; targetId: number; compact?: boolean;
}) {
  const ui = useUi();
  const [pick, setPick] = useState(false);
  const add = async (aid: number) => {
    setPick(false);
    try { await api.linkArticle(aid, target, targetId); ui.toast("Статья привязана", { undoLast: true }); } catch (e) { ui.fail(e); }
  };
  const drop = async (aid: number) => {
    try { await api.unlinkArticle(aid, target, targetId); ui.toast("Статья отвязана", { undoLast: true }); } catch (e) { ui.fail(e); }
  };
  return (
    <div className="arts" data-testid={`articles-${target}`}>
      {items.map((a) => (
        <span key={a.id} className={"achip" + (a.via === "own" ? " x" : "")}>
          <Link to={`/kb/${a.id}`} title={a.title}><Icon n="kb" size={13} />{a.title}{VIA_RU[a.via] && <small>· {VIA_RU[a.via]}</small>}</Link>
          {a.via === "own" && <button aria-label={`Отвязать статью «${a.title}»`} onClick={() => drop(a.id)}><Icon n="x" size={12} /></button>}
        </span>
      ))}
      <button className="link-btn" onClick={() => setPick(true)}>{items.length || compact ? "+ статья" : "+ привязать статью"}</button>
      {pick && <ArticlePicker title="Привязать статью" exclude={items.filter((a) => a.via === "own").map((a) => a.id)} onPick={add} onClose={() => setPick(false)} />}
    </div>
  );
}
