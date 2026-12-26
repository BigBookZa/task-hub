// Новый реестр: заготовки «Аккаунты», «Прокси», «Оплаты» (только поля, без записей), свой реестр с первым полем
// или «Описать Гермесу» — он предложит поля карточкой «Подтвердить».
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type FieldKind, type RegField, type Registry } from "../api";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { useData, useUi } from "../components/ui";
import { SECRET_RE } from "../reg";

const KINDS: [FieldKind, string][] = [["text", "Текст"], ["number", "Число"], ["money", "Деньги"], ["date", "Дата"],
  ["reminder", "Дата с напоминанием"], ["status", "Список-статус"], ["flag", "Флажок"], ["url", "Ссылка (URL)"]];
export const ABOUT: Record<string, string> = {
  accounts: "Логин, почта, статус по шагам конвейера, партия и прокси. Паролей не хранит.",
  proxies: "Адрес, провайдер, гео, отклик и статус проверки. Скрипты пишут результат через API.",
  payments: "VPS, прокси, антидетект, модели. «Оплачено» сдвигает дату, Гермес напоминает.",
};

/** Новый реестр без вида: свой, из заготовки или словами для Гермеса. */
export function useNewRegistry() {
  const ui = useUi();
  const made = async (f: () => Promise<Registry>, said: (r: Registry) => string) => {
    try { const r = await f(); ui.toast(said(r), { undoLast: true }); return r; } catch (e) { ui.fail(e); return null; }
  };
  return {
    create: (name: string, fields: Partial<RegField>[]) => made(() => api.createRegistry(name, fields), (r) => `Реестр «${r.name}» создан`),
    fromTemplate: (key: string) => made(() => api.fromTemplate(key), (r) => `Реестр «${r.name}» заведён — поля готовы, записей нет`),
    /** Просьба Гермесу: ответ и поля на «Подтвердить» придут в чат реестров. */
    ask: async (text: string) => {
      try {
        await api.chatSend("registries", `Заведи реестр: ${text}. Предложи название и поля через propose_changes (create_registry), сам не создавай.`);
        window.dispatchEvent(new CustomEvent("th-chat", { detail: { scope: "registries" } }));
        return true;
      } catch (e) { ui.fail(e); return false; }
    },
  };
}

export default function RegistryNew() {
  const ui = useUi();
  const nav = useNavigate();
  const acts = useNewRegistry();
  const [meta] = useData(api.regMeta);
  const [name, setName] = useState("");
  const [first, setFirst] = useState("Название");
  const [kind, setKind] = useState<FieldKind>("text");
  const [ask, setAsk] = useState("");
  const create = async () => {
    const r = await acts.create(name, [{ name: first || "Название", kind, required: true }]);
    if (r) nav(`/r/${r.id}/fields`);
  };
  const tpl = async (key: string) => {
    const r = await acts.fromTemplate(key);
    if (r) nav(`/r/${r.id}`);
  };
  const hermes = async () => {
    const text = ask.trim();
    if (!text || !(await acts.ask(text))) return;
    setAsk("");
    ui.toast("Гермес готовит поля — карточка «Подтвердить» появится справа");
  };
  const has = (meta?.items.length || 0) > 0;
  return (
    <Shell hermes={{ scope: "registries" }}>
      <div className="top"><h1>{has ? "Новый реестр" : "Реестры"}</h1>
        <span className="sub">{has ? "заготовка, свой или описать Гермесу" : "свои таблицы: аккаунты, прокси, оплаты и что угодно ещё"}</span></div>
      <div className="scroll"><div className="rnew">
        <section>
          <h2 className="h2">Заготовки <span className="muted">только поля, записи — ваши</span></h2>
          <div className="tpls">
            {(meta?.templates || []).map((t) => (
              <div key={t.key} className="tpl panel">
                <div className="tpl-h"><span className="lg"><Icon n={t.icon} /></span><b>{t.name}</b></div>
                <p className="muted sm">{ABOUT[t.key]}</p>
                <div className="vals">{t.fields.slice(0, 6).map((f) => <span key={f} className="chip">{f}</span>)}{t.fields.length > 6 && <span className="muted sm">ещё {t.fields.length - 6}</span>}</div>
                {t.exists ? <span className="muted sm tpl-a">Уже заведён</span>
                  : <button className="btn tpl-a" onClick={() => tpl(t.key)}>Завести «{t.name}»</button>}
              </div>
            ))}
          </div>
        </section>
        <div className="rnew2">
          <section className="panel"><div className="ph"><b>Свой реестр</b></div><div className="pb nw">
            <div className="field"><label htmlFor="rn-name">Название реестра</label>
              <input id="rn-name" className="inp" value={name} placeholder="Например, «SIM-карты»" onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && name.trim() && void create()} /></div>
            <div className="sub2">
              <div className="field"><label htmlFor="rn-first">Первое поле — название записи</label>
                <input id="rn-first" className="inp" value={first} onChange={(e) => setFirst(e.target.value)} /></div>
              <div className="field"><label htmlFor="rn-kind">Тип</label>
                <select id="rn-kind" className="inp" value={kind} onChange={(e) => setKind(e.target.value as FieldKind)}>
                  {KINDS.map(([k, ru]) => <option key={k} value={k}>{ru}</option>)}</select></div>
            </div>
            {SECRET_RE.test(first) && <div className="warn"><b>Похоже на секрет.</b> Пароли, токены и ключи храните в менеджере паролей.</div>}
            <p className="muted sm">Остальные поля добавите на следующем шаге или прямо в таблице кнопкой «+ Поле».</p>
            <div className="row-btns"><button className="btn pri" disabled={!name.trim()} onClick={create}>Создать реестр</button></div>
          </div></section>
          <section className="panel"><div className="ph"><i className="av sm">Г</i><b>Описать Гермесу</b></div><div className="pb nw">
            <textarea className="inp" rows={3} value={ask} aria-label="Что учитывать в реестре"
              placeholder="SIM-карты: номер, оператор, баланс, продлить до" onChange={(e) => setAsk(e.target.value)} />
            <p className="muted sm">Гермес предложит название и поля карточкой «Подтвердить» — ничего не создастся, пока вы не нажмёте.</p>
            <div className="row-btns"><button className="btn" disabled={!ask.trim()} onClick={hermes}>Описать Гермесу</button></div>
          </div></section>
        </div>
      </div></div>
    </Shell>
  );
}
