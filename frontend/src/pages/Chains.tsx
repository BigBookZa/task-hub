// «Цепочки»: список слева (по шаблону / без шаблона), справа шаги выбранной цепочки.
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type ChainInfo, type Step } from "../api";
import { canShift, ShiftDialog, TplDialog } from "../components/ChainMove";
import { Shell } from "../components/Shell";
import { Dialog, Empty, useData, useUi } from "../components/ui";
import { dur, localDay, range, shortDay } from "../util";

type F = "all" | "tpl" | "free" | "arch";

/** «Партия П-07»; имя шаблона не повторяется, если оно уже есть в имени цепочки. */
export const chainTitle = (c: ChainInfo) => (c.template && !c.name.startsWith(c.template.name) ? `${c.template.name} ${c.name}` : c.name);
/** «запущена 20.12», а собранная из своих задач — «собрана 20.12». */
export const startedOn = (c: ChainInfo) => `${c.template ? "запущена" : "собрана"} ${shortDay(localDay(c.created_at))}`;
/** День шага прошёл, а очередь до него не дошла. */
export const stepLate = (s: Step, today: string) => !!s.day && s.day < today;

/** Цепочки группами по шаблону, собранные вручную — последними. */
export function byTemplate(cs: ChainInfo[]): [string, ChainInfo[]][] {
  const m = new Map<string, ChainInfo[]>();
  for (const c of cs) {
    const k = c.template ? `По шаблону «${c.template.name}»` : "Без шаблона";
    m.set(k, [...(m.get(k) || []), c]);
  }
  return [...m.entries()].sort((a, b) => (a[0] === "Без шаблона" ? 1 : b[0] === "Без шаблона" ? -1 : 0));
}

/** Чек-листы всей цепочки: сделано, всего, сколько минут осталось. */
export function chainSums(steps: Step[]) {
  const [done, total] = steps.reduce((a, s) => [a[0] + (s.checklist?.done || 0), a[1] + (s.checklist?.total || 0)], [0, 0]);
  return { done, total, left: steps.filter((s) => s.state !== "done").reduce((a, s) => a + (s.checklist?.left_min || 0), 0) };
}

/** Убрать цепочку в архив или вернуть. */
export function useArchive() {
  const ui = useUi();
  return async (c: ChainInfo) => {
    try {
      await api.archiveChain(c.id, !c.archived);
      ui.toast(c.archived ? "Цепочка вернулась из архива" : "Цепочка в архиве", { undoLast: true });
      return true;
    } catch (e) { ui.fail(e); return false; }
  };
}

/** Задачи, которые можно взять в цепочку: открытые и ещё ни в какой не стоят. */
export function useFreeTasks(q: string) {
  const [tasks] = useData(() => api.tasks({ q: q || undefined }), [q]);
  return tasks?.filter((t) => (t.state === "planned" || t.state === "backlog" || t.state === "carry") && !t.chain && t.kind === "task");
}

/** Новая цепочка из своих задач без вида: название, поиск, отметки по порядку, сборка. */
export function useNewChain(onClose: () => void) {
  const ui = useUi();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const open = useFreeTasks(q);
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const save = async () => {
    try {
      const c = await api.createChain(name, picked);
      ui.toast(`Цепочка «${c.name}» собрана`, { undoLast: true });
      onClose();
      nav(`/chains/${c.id}`);
    } catch (e) { ui.fail(e); }
  };
  return { name, setName, q, setQ, picked, toggle, open, ready: !!name.trim() && picked.length > 0, save };
}

const stepCls = (s: Step) => (s.status === "done" ? "f" : s.status === "waiting" ? "b" : s.status === "current" ? "c" : "");

export default function Chains() {
  const params = useParams();
  const nav = useNavigate();
  const [f, setF] = useState<F>("all");
  const [making, setMaking] = useState(false);
  const [active] = useData(() => api.chains(false));
  const [arch] = useData(() => api.chains(true));
  const list = (f === "arch" ? arch : active) || [];
  const shown = list.filter((c) => (f === "tpl" ? !!c.template : f === "free" ? !c.template : true));
  const selId = Number(params.id) || shown[0]?.id;
  const groups = useMemo(() => byTemplate(shown), [shown]);
  const none = active && arch && active.length === 0 && arch.length === 0;

  return (
    <Shell fold hermes={{ scope: "pipeline" }}>
      <div className="scr-chains fill">
        <div className="top">
          <h1>Цепочки</h1>{!none && <span className="sub">связанные задачи, показанные шагами</span>}<span className="sp" />
          {!none && <span className="seg">{([["all", "Все"], ["tpl", "По шаблону"], ["free", "Без шаблона"], ["arch", "Архив"]] as [F, string][]).map(([k, l]) =>
            <button key={k} className={f === k ? "on" : ""} onClick={() => { setF(k); nav("/chains"); }}>{l}</button>)}</span>}
          <button className="btn" onClick={() => setMaking(true)}>+ Цепочка</button>
          <Link className="btn pri" to="/templates">Запустить шаблон</Link>
        </div>
        {none ? (
          <div className="scroll" style={{ display: "flex" }}>
            <Empty icon="list" title="Цепочек пока нет" text="Цепочка — задачи, связанные «блокирует»: следующая не начнётся, пока не готова предыдущая. Её можно запустить из шаблона или собрать из своих задач.">
              <button className="btn pri" onClick={() => setMaking(true)}>+ Цепочка</button><Link className="btn" to="/templates">Запустить шаблон</Link>
            </Empty>
          </div>
        ) : (
          <div className="split">
            <div className="blist">
              {shown.length === 0 && <Empty sm icon="list" title={f === "arch" ? "В архиве пусто" : "Таких цепочек нет"} />}
              {groups.map(([g, cs]) => (
                <div key={g}>
                  <div className="grp">{g}</div>
                  {cs.map((c) => (
                    <Link key={c.id} className={"bc" + (c.id === selId ? " on" : "")} to={`/chains/${c.id}`}>
                      <div className="h"><b>{c.name}</b>{c.current && <span className={"chip " + (c.done === c.total ? "grn" : "teal")}>{c.current.toLowerCase()}</span>}<span className="r muted num">{c.done}/{c.total}</span></div>
                      <p>{startedOn(c).replace(/^./, (x) => x.toUpperCase())}{c.params?.N ? ` · N = ${c.params.N}` : ""}</p>
                      <div className="stbar">{Array.from({ length: c.total }, (_, i) => <i key={i} className={i < c.done ? "f" : i === c.done ? "c" : ""} />)}</div>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
            {selId ? <Detail id={selId} /> : <div />}
          </div>
        )}
      </div>
      {making && <NewChain onClose={() => setMaking(false)} />}
    </Shell>
  );
}

function Detail({ id }: { id: number }) {
  const archive = useArchive();
  const [c] = useData(() => api.chain(id), [id]);
  const [today] = useData(api.counts);
  const [open, setOpen] = useState<"shift" | "tpl" | null>(null);
  if (!c) return <div className="det" />;
  const steps = c.steps || [];
  const sum = chainSums(steps);
  return (
    <div className="det">
      <h2>{chainTitle(c)}</h2>
      <div className="meta">
        {(c.milestones || []).map((m) => <Link key={m.id} className="chip acc" data-new="chain" to={`/goals/${m.goal_id}`}>веха «{m.name}» · {shortDay(m.day)}</Link>)}
        {c.template && <Link className="chip" to={`/templates/${c.template.id}`}>шаблон «{c.template.name}»</Link>}
        <span className="chip">{startedOn(c)}</span>
        {c.params?.N ? <span className="chip">N = {String(c.params.N)}</span> : null}
        <span className="sp" />
        {today && canShift(c) && <button className="btn sm" data-new="chain" onClick={() => setOpen("shift")}>Сдвинуть</button>}
        {steps.length > 0 && <button className="btn sm" data-new="chain" onClick={() => setOpen("tpl")}>Сделать шаблон</button>}
        <button className="btn sm" onClick={() => void archive(c)}>{c.archived ? "Вернуть из архива" : "В архив"}</button>
      </div>
      {steps.length === 0 ? <Empty sm icon="list" title="В цепочке нет задач" text="Задачи могли удалить. Откатить удаление можно в журнале." /> : (
        <div className="pipe" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0,1fr))` }}>
          {steps.map((s) => (
            <Link key={s.id} className={"stp " + ({ f: "d", c: "c", b: "b", "": "" } as Record<string, string>)[stepCls(s)]} to={`/task/${s.id}`}>
              <small>шаг {s.pos} · {s.day ? range(s.day, s.until_day) : "без даты"}</small>
              <b>{s.title}</b>
              {s.status === "done" ? <span className="chip teal">готово</span>
                : s.status === "waiting" ? <span className="chip red">ждёт шаг {s.pos - 1}</span>
                : s.status === "current" ? <span className="chip teal">{s.checklist ? `${s.checklist.done} / ${s.checklist.total}` : "сейчас"}</span>
                : s.state === "carry" ? <span className="chip amb">в переносах</span>
                : <span className="chip">{today && stepLate(s, today.today) ? "просрочен" : "по плану"}</span>}
            </Link>
          ))}
        </div>
      )}
      <div className="tiles">
        <div className="tile"><small>Шагов готово</small><b className="num">{c.done} <span>из {c.total}</span></b></div>
        <div className="tile"><small>Пункты чек-листов</small><b className="num">{sum.done} <span>из {sum.total}</span></b></div>
        <div className="tile"><small>Осталось по оценке</small><b className="num">{sum.left ? dur(sum.left) : "—"}</b></div>
        <div className="tile"><small>Переносов</small><b className="num">{c.carry_total}</b></div>
      </div>
      {open === "shift" && today && <ShiftDialog c={c} today={today.today} onClose={() => setOpen(null)} />}
      {open === "tpl" && <TplDialog c={c} onClose={() => setOpen(null)} />}
    </div>
  );
}

function NewChain({ onClose }: { onClose: () => void }) {
  const { name, setName, q, setQ, picked, toggle, open = [], ready, save } = useNewChain(onClose);
  return (
    <Dialog title="Новая цепочка" onClose={onClose}
      foot={<><button className="btn" onClick={onClose}>Отмена</button><button className="btn pri" disabled={!ready} onClick={save}>Собрать</button></>}>
      <div className="field"><label htmlFor="ch-name">Название</label><input id="ch-name" className="inp" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Переезд Гермеса на новый VPS" /></div>
      <div className="field">
        <span>Задачи по порядку — каждая блокирует следующую. Отмечайте в нужном порядке.</span>
        <input className="inp" placeholder="Найти задачу…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск задачи" />
        <div className="pick">
          {open.length === 0 ? <span className="muted" style={{ padding: 8 }}>Нет свободных задач: все уже в цепочках или закрыты</span> : open.map((t) => (
            <label key={t.id}><input type="checkbox" checked={picked.includes(t.id)} onChange={() => toggle(t.id)} />{t.title}
              {picked.includes(t.id) && <span className="n">{picked.indexOf(t.id) + 1}</span>}</label>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
