// Сравнение версий статьи (макет kb-compare): «Было → Стало», «Весь текст / Только изменения», «Вернуть vN».
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { dm } from "../components/kb";
import { Icon } from "../components/Icon";
import { DiffView, diffBlocks, diffStats } from "../components/md";
import { Shell } from "../components/Shell";
import { Empty, useData, useUi } from "../components/ui";
import { useTitles } from "./Kb";

/** Две версии статьи и что между ними изменилось — общее для компьютера и телефона. */
export function useCompare(aid: number) {
  const [sp, setSp] = useSearchParams();
  const ui = useUi();
  const [art, , err] = useData(() => api.article(aid), [aid]);
  const [vers] = useData(() => api.articleVersions(aid), [aid]);
  const [list] = useData(api.kb);
  const ctx = useTitles(list);
  const cur = art?.version ?? 0;
  const a = Number(sp.get("a")) || (vers && vers.length > 1 ? vers[1].version : 0);
  const b = Number(sp.get("b")) || cur;
  const va = vers?.find((v) => v.version === a);
  const vb = vers?.find((v) => v.version === b);
  const rows = useMemo(() => (va && vb ? diffBlocks(va.body || "", vb.body || "") : []), [va, vb]);
  const pick = (x: number, y: number) => setSp({ a: String(x), b: String(y) }, { replace: true });
  const revert = async (n: number) => {
    try { const r = await api.revertArticle(aid, n); ui.toast(`Текст v${n} вернулся версией ${r.version}`, { undoLast: true }); return true; }
    catch (e) { ui.fail(e); return false; }
  };
  return { art, vers, err, ctx, cur, a, b, va, vb, rows, st: diffStats(rows), pick, revert };
}

export default function KbCompare() {
  const aid = Number(useParams().id);
  const nav = useNavigate();
  const { art, vers, ctx, cur, a, b, va, vb, rows, st, pick, revert } = useCompare(aid);
  const [only, setOnly] = useState(false);
  const label = (n: number) => { const v = vers?.find((x) => x.version === n); return v ? `${dm(v.at)} · ${v.who}${v.note ? `: ${v.note}` : ""}` : ""; };

  const side = art && vers ? (
    <aside className="aside" aria-label="История версий">
      <div className="ah"><i className="av">Г</i><div><b>Гермес</b><span>по статье «{art.title}»</span></div></div>
      <div className="kbside">
        <section className="panel"><div className="ph"><b>История версий</b><span className="muted">{vers.length}</span></div>
          <div className="pb" style={{ paddingTop: 4, paddingBottom: 4 }}>
            <ul className="ver">
              {vers.map((v) => (
                <li key={v.version} className={v.version === a || v.version === b ? "pick" : ""}><b>v{v.version}</b>
                  <span>{dm(v.at)} · {v.who}{v.note ? `: ${v.note}` : ""}</span>
                  {v.version === b ? <span className="chip grn">стало</span> : v.version === a ? <span className="chip red">было</span>
                    : <button className="lnk" onClick={() => pick(v.version, b)}>Сравнить с v{b}</button>}
                </li>
              ))}
            </ul></div></section>
      </div>
    </aside>
  ) : undefined;

  return (
    <Shell side={side}>
      <div className="top"><h1>Справочник</h1><span className="sp" /><Link className="btn pri" to="/kb/new">+ Статья</Link></div>
      {!art || !vers ? <div className="kw" /> : vers.length < 2 ? (
        <div className="kw">
          <div className="crumb2"><Link to={`/kb/${aid}`}><Icon n="back" size={14} />{art.title}</Link><span>· история версий</span></div>
          <div className="lone"><Empty icon="journal" title="Сравнивать пока не с чем"
            text={`У статьи одна версия от ${dm(vers[0].at)}. Новая появится после вашей правки или принятой правки Гермеса.`}>
            <Link className="btn" to={`/kb/${aid}/edit`}>Править статью</Link></Empty></div>
        </div>
      ) : (
        <div className="kw" data-testid="kb-compare">
          <div className="crumb2"><Link to={`/kb/${aid}`}><Icon n="back" size={14} />{art.title}</Link><span>· история версий</span></div>
          <div className="cmph">
            <h2>Что изменилось</h2>
            <div className="pair">
              <div className="field"><label htmlFor="cmp-a">Было</label>
                <select id="cmp-a" className="inp" value={a} onChange={(e) => pick(Number(e.target.value), b)}>
                  {vers.filter((v) => v.version !== b).map((v) => <option key={v.version} value={v.version}>v{v.version} · {label(v.version)}</option>)}
                </select></div>
              <span className="arr"><Icon n="carry" size={16} /></span>
              <div className="field"><label htmlFor="cmp-b">Стало</label>
                <select id="cmp-b" className="inp" value={b} onChange={(e) => pick(a, Number(e.target.value))}>
                  {vers.filter((v) => v.version !== a).map((v) => <option key={v.version} value={v.version}>v{v.version} · {label(v.version)}</option>)}
                </select></div>
            </div>
            <div className="stat2" data-testid="cmp-stat">
              {st.ins ? <span className="chip grn">+ {st.ins} {st.ins === 1 ? "вставка" : st.ins < 5 ? "вставки" : "вставок"}</span> : null}
              {st.del ? <span className="chip red">− {st.del} {st.del === 1 ? "удаление" : st.del < 5 ? "удаления" : "удалений"}</span> : null}
              <span>{!st.ins && !st.del ? (va?.title !== vb?.title ? "текст тот же, изменилось название" : "текст тот же") : "остальной текст без изменений"}</span>
              <span className="seg">
                <button type="button" className={!only ? "on" : ""} onClick={() => setOnly(false)}>Весь текст</button>
                <button type="button" className={only ? "on" : ""} onClick={() => setOnly(true)}>Только изменения</button>
              </span>
            </div>
          </div>
          <div className="art2 mdv"><DiffView rows={rows} only={only} ctx={ctx} /></div>
          <div className="back2">
            {a !== cur ? <p className="help">«Вернуть v{a}» запишет текст v{a} новой версией {cur + 1}. Версия {cur} останется в истории, вернуть можно и её.</p>
              : <p className="help">v{a} — текущая версия.</p>}
            <span className="sp" />
            {a !== cur && <button className="btn" onClick={() => void revert(a).then((ok) => { if (ok) nav(`/kb/${aid}`); })}>Вернуть v{a}</button>}
            <Link className="btn ghost" to={`/kb/${aid}`}>Закрыть</Link>
          </div>
        </div>
      )}
    </Shell>
  );
}
