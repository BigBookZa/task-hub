// «Настройки»: день и время, дайджесты, напоминания, Гермес, подключения. Сохраняются сразу. Списки выбора, действия
// (use…) и состояние подключений — общие с телефоном (phone/Settings), он рисует их по-своему.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, connectStep, type HermesInfo, type Meta, type Part, type Settings as S } from "../api";
import { Icon } from "../components/Icon";
import { Shell } from "../components/Shell";
import { useData, useUi } from "../components/ui";
import { REMIND, remindRu } from "../reg";
import { hm, localDay, PART_RU, setTz, when } from "../util";

const ZONES = ["Europe/Kaliningrad", "Europe/Moscow", "Europe/Samara", "Asia/Yekaterinburg", "Asia/Omsk", "Asia/Novosibirsk", "Asia/Krasnoyarsk", "Asia/Irkutsk", "Asia/Yakutsk", "Asia/Vladivostok", "Asia/Magadan", "Asia/Kamchatka"];
export const CITY: Record<string, string> = { "Europe/Kaliningrad": "Калининград", "Europe/Moscow": "Москва", "Europe/Samara": "Самара", "Asia/Yekaterinburg": "Екатеринбург", "Asia/Omsk": "Омск", "Asia/Novosibirsk": "Новосибирск", "Asia/Krasnoyarsk": "Красноярск", "Asia/Irkutsk": "Иркутск", "Asia/Yakutsk": "Якутск", "Asia/Vladivostok": "Владивосток", "Asia/Magadan": "Магадан", "Asia/Kamchatka": "Камчатка" };
export const offset = (z: string) => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: z, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((x) => x.type === "timeZoneName");
  return (p?.value || "").replace("GMT", "UTC");
};
/** Пояса для выбора; нынешний, если он не из списка, — первым. */
export const zonesOf = (tz: string) => (ZONES.includes(tz) ? ZONES : [tz, ...ZONES]);
export type Sec = "day" | "digests" | "reminders" | "hermes" | "login" | "backup" | "conn";
export const SECS: [Sec, string][] = [["day", "День и время"], ["digests", "Дайджесты"], ["reminders", "Напоминания"], ["hermes", "Гермес"], ["login", "Вход"], ["backup", "Копии базы"], ["conn", "Подключения"]];
const seen = (ts: string) => new Date(ts).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** «сегодня, 05:30» — по часам пользователя */
export const ago = (ts: string) => when(ts, localDay(new Date().toISOString()));
export const LEAD: [number, string][] = [[0, "не напоминать"], [5, "за 5 минут"], [10, "за 10 минут"], [15, "за 15 минут"], [30, "за 30 минут"], [60, "за час"]];

export const PAY = REMIND.map((n) => [n, remindRu(n)] as [number, string]);
export const WARMUP: [string, string][] = [["morning", "утро"], ["day", "день"], ["evening", "вечер"]];
export const LIMIT: [number, string][] = [[1, "до 1 объекта"], [3, "до 3 объектов"], [5, "до 5 объектов"], [10, "до 10 объектов"]];
export const PUSH: [string, string][] = [["soft", "мягко"], ["daily", "раз в день"], ["hard", "жёстко"]];
export const TONE: [string, string][] = [["short", "коротко, по делу"], ["detailed", "подробно"]];

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
function Time({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input className="inp num tm" value={v} inputMode="numeric" maxLength={5} placeholder="ЧЧ:ММ" aria-label={label}
    onChange={(e) => setV(e.target.value)} onBlur={() => (TIME.test(v) ? v !== value && onSave(v) : setV(value))}
    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />;
}

function Row({ title, sub, children }: { title: string; sub: ReactNode; children: ReactNode }) {
  return <div className="set"><div><b>{title}</b><small>{sub}</small></div><div className="c">{children}</div></div>;
}

/** Настройки с сохранением сразу: на экране новое, пока ответ в пути; не сохранилось — прежнее. */
export function useSettings() {
  const ui = useUi();
  const [s] = useData(api.settings);
  const [own, setOwn] = useState<S>({});
  useEffect(() => setOwn({}), [s]);
  /** true — сохранено. */
  const save = async (b: S): Promise<boolean> => {
    setOwn((x) => ({ ...x, ...b }));
    try {
      const r = await api.patchSettings(b);
      if (b.tz) setTz(r.tz);
      return true;
    } catch (e) {
      setOwn((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !(k in b))));
      ui.fail(e);
      return false;
    }
  };
  return { v: s ? ({ ...s, ...own } as S) : null, save };
}

/** Гермес и Telegram: что подключено, пробное сообщение. */
export function useLinks() {
  const ui = useUi();
  const [meta] = useData(api.meta);
  const [info, reload] = useData(api.hermesInfo);
  const [testing, setTesting] = useState(false);
  const test = () => {
    setTesting(true);
    api.noticeTest().then(() => ui.toast("Пробное сообщение ушло в Telegram")).catch(ui.fail).finally(() => setTesting(false));
  };
  return { meta, info, reload, testing, test };
}

/** Дошёл ли последний дайджест: до 1.8.5 отказ не был виден нигде. */
export function came(info: HermesInfo | undefined, k: "morning" | "evening") {
  const d = info?.digests[k];
  return d?.ok ? { bad: false, text: `последний пришёл ${ago(d.at)}`, why: "" }
    : d?.error ? { bad: true, text: `не пришёл ${ago(d.at)}`, why: d.error } : null;
}

/** Что с подключениями. ok — работает, bad — сломалось, warn — не сработало, off — не настроено или ещё не было. */
export function links(v: S | null, meta: Meta | undefined, info: HermesInfo | undefined) {
  const goals = info?.digests.goals;
  const x = (state: "ok" | "bad" | "warn" | "off", text: string) => ({ state, text });
  return {
    mcp: x(meta?.mcp.last_call ? "ok" : "off", meta ? `${meta.mcp.tools} инструментов · ${meta.mcp.token_set ? "токен задан" : "токен не задан"} · ${meta.mcp.last_call ? "последний вызов " + hm(meta.mcp.last_call) : "ещё не подключался"}` : "…"),
    chat: x(info?.ok ? "ok" : info?.configured ? "bad" : "off", !info ? "…" : !info.configured ? `API-сервер Гермеса не подключён. ${connectStep(meta?.dev)}`
      : info.ok ? `Hermes ${info.version}${info.version !== info.pinned ? ` — ждали ${info.pinned}, проверьте совместимость` : ""} · чат, «Остановить», подсказки по целям`
      : `не отвечает: ${info.error}`),
    goals: x(goals?.ok ? "ok" : goals?.ok === false ? "warn" : "off", !goals ? "…" : !goals.on ? (v?.goal_push === "soft" ? "выключены: настойчивость по целям — «мягко»" : "целей пока нет — подсказывать нечего")
      : goals.ok === false ? `не сработали: ${goals.error}`
      : `Гермес готовит их к утреннему дайджесту${goals.at ? ` · последний раз ${ago(goals.at)}` : ""}${goals.next ? ` · следующий ${ago(goals.next)}` : ""}`),
    tg: x(info?.can_notify ? "ok" : "off", info?.can_notify ? "от бота Гермеса приходят дайджесты, напоминания, оплаты и «можно начинать»" : `уведомления не настроены. ${connectStep(meta?.dev)}`),
  };
}
const DOT = { ok: "var(--teal)", bad: "var(--red)", warn: "var(--amb)", off: "var(--line-2)" };
const Dot = ({ s }: { s: keyof typeof DOT }) => <i className="dot" style={{ background: DOT[s] }} />;

/** «Вход»: устройства, «Забыть», «Выйти на остальных», смена пароля. */
export function useLogin() {
  const ui = useUi();
  const none = { current: "", next: "", code: "" };
  const [d, reload] = useData(api.authDevices);
  const [f, set] = useState(none);
  const [busy, setBusy] = useState(false);
  const setF = (x: Partial<typeof none>) => set((y) => ({ ...y, ...x, ...(x.code === undefined ? {} : { code: x.code.replace(/\D/g, "").slice(0, 6) }) }));
  const forget = (id: number) => api.forgetDevice(id).then((r) => (r.self ? location.reload() : (ui.toast("Устройство забыто: там понадобятся пароль и код"), reload()))).catch(ui.fail);
  const others = () => api.logoutAll().then(() => { ui.toast("Остальные устройства вышли и забыты"); reload(); }).catch(ui.fail);
  const logout = () => api.logout().then(() => location.reload()).catch(ui.fail);
  /** true — пароль сменён. */
  const change = async (): Promise<boolean> => {
    setBusy(true);
    try {
      await api.changePassword(f.current, f.next, f.code);
      ui.toast("Пароль сменён. На остальных устройствах нужно войти заново");
      set(none);
      reload();
      return true;
    } catch (e) { ui.fail(e); return false; } finally { setBusy(false); }
  };
  return { d, f, setF, ready: !busy && !!f.current && f.next.length >= 10 && f.code.length === 6, forget, others, logout, change };
}

/** Пароль не задан — как включить вход. */
export const howToLock = (dev: boolean | undefined) => `не включён: Task Hub открывается без пароля, но только с этого компьютера. Включить — ${dev === false ? "«Пуск → Task Hub → Включить вход по паролю»" : "python -m taskhub.auth link --base <адрес>"}: откроется страница, где задаются пароль и код из приложения.`;

function LoginSection({ dev }: { dev: boolean | undefined }) {
  const { d, f, setF, ready, forget, others, logout, change } = useLogin();
  const [pwOpen, setPwOpen] = useState(false);
  if (!d) return null;
  if (!d.configured) {
    return (
      <div className="panel">
        <Row title="Вход по паролю" sub={howToLock(dev)}>
          <span className="chip">выключен</span>
        </Row>
      </div>
    );
  }
  return (
    <div className="panel">
      <Row title="Вход по паролю" sub={`включён · сессия 30 дней · с нового устройства — ещё код из приложения${d.required ? "" : " · только на этом компьютере"}`}>
        <button className="btn sm" onClick={() => setPwOpen(!pwOpen)}>{pwOpen ? "Отмена" : "Сменить пароль"}</button>
        <button className="btn sm" onClick={logout}>Выйти</button>
      </Row>
      {pwOpen && (
        <div className="pwform">
          <label>Текущий пароль<input className="inp" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ current: e.target.value })} /></label>
          <label>Новый, от 10 знаков<input className="inp" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ next: e.target.value })} /></label>
          <label>Код из приложения<input className="inp num" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" value={f.code} onChange={(e) => setF({ code: e.target.value })} /></label>
          <button className="btn sm pri" disabled={!ready} onClick={() => void change().then((ok) => { if (ok) setPwOpen(false); })}>Сменить</button>
        </div>
      )}
      <div className="dev-list" aria-label="Доверенные устройства">
        {d.devices.map((x) => (
          <Row key={x.id} title={x.label} sub={`впервые ${seen(x.created_at)} · последний раз ${seen(x.last_seen)}`}>
            {x.current && <span className="chip teal">это устройство</span>}
            <button className="btn sm ghost danger" onClick={() => forget(x.id)}>Забыть</button>
          </Row>
        ))}
      </div>
      {d.devices.length > 1 && (
        <Row title="Выйти на остальных устройствах" sub="все, кроме этого, выйдут и будут забыты: там снова понадобятся пароль и код">
          <button className="btn sm danger" onClick={others}>Выйти на остальных</button>
        </Row>
      )}
    </div>
  );
}

/** «Копии базы»: последняя ночная и та, что забрал ПК. Отказ виден здесь и строкой в утреннем дайджесте. */
export function useBackup() {
  const ui = useUi();
  const [b, reload] = useData(api.backup);
  const [busy, setBusy] = useState(false);
  const now = () => {
    setBusy(true);
    api.backupNow().then(() => ui.toast("Копия базы сделана")).catch(ui.fail).finally(() => { setBusy(false); reload(); });
  };
  return { b, busy, now };
}

function BackupSection() {
  const { b, busy, now } = useBackup();
  const last = b?.last && `последняя — ${ago(b.last.at)}`;
  return (
    <div className="panel">
      <Row title="Копия каждую ночь" sub={<>в 03:00, хранятся 14 дней{!b ? null
        : b.error ? <span className="err">не сделана {ago(b.error.at)}: {b.error.text}{last ? `; ${last}` : ""}</span>
        : b.late ? <span className="err">сегодня не сделана; {last}</span>
        : <span className="was">{last ? `${last} · всего ${b.kept}` : "пока ни одной"}</span>}</>}>
        <button className="btn sm" disabled={!b || busy} onClick={now}>Сделать сейчас</button>
      </Row>
      {b?.pc && (
        <Row title="Вторая копия на ПК" sub={<>компьютер сам забирает последнюю раз в день, когда включён
          <span className={b.pc.late ? "err" : "was"}>{b.pc.late ? "давно не забирал, " : ""}последняя — {ago(b.pc.at)}</span></>}>{null}</Row>
      )}
    </div>
  );
}

export default function Settings() {
  const ui = useUi();
  const { v, save } = useSettings();
  const { meta, info, reload: reloadInfo, testing, test: testNotice } = useLinks();
  const [parts, setParts] = useState(false);
  if (!v) return <Shell fold><div className="top"><h1>Настройки</h1></div></Shell>;
  const tm = (k: string) => <Time value={v[k]} label={k} onSave={(x) => save({ [k]: x })} />;
  const sel = (k: string, opts: [string | number, string][]) => (
    <select className="inp" value={v[k]} aria-label={k} onChange={(e) => save({ [k]: typeof opts[0][0] === "number" ? Number(e.target.value) : e.target.value })}>
      {opts.map(([o, l]) => <option key={o} value={o}>{l}</option>)}
    </select>
  );
  const tog = (k: string, on: unknown = true, off: unknown = false) => (
    <button className={"tog" + (v[k] === on ? " on" : "")} role="switch" aria-checked={v[k] === on} aria-label={k} onClick={() => save({ [k]: v[k] === on ? off : on })} />
  );
  const p = v.parts as Record<Part, [string, string]>;
  const last = (k: "morning" | "evening") => {
    const c = came(info, k);
    return c && <span className={c.bad ? "err" : "was"}>{c.text}{c.why && `: ${c.why}`}</span>;
  };
  const link = links(v, meta, info);

  return (
    <Shell fold>
      <div className="scr-settings fill">
        <div className="top"><h1>Настройки</h1><span className="sub">сохраняются сразу</span></div>
        <div className="sw"><div className="cols">
          <nav className="toc">{SECS.map(([id, l]) => <a key={id} href={`#${id}`}>{l}</a>)}</nav>
          <div>
            <section className="sec" id="day"><h2>День и время</h2>
              <div className="panel">
                <Row title="Часовой пояс" sub="от него считаются «утро», «день», «вечер» и полночь переноса">
                  <select className="inp" value={v.tz} aria-label="Часовой пояс" onChange={(e) => save({ tz: e.target.value })}>{zonesOf(v.tz).map((z) => <option key={z} value={z}>{CITY[z] || z}, {offset(z)}</option>)}</select>
                </Row>
                <Row title="Части дня" sub={(["morning", "day", "evening"] as Part[]).map((k) => `${PART_RU[k]} ${p[k][0].slice(0, 2)}–${p[k][1].slice(0, 2)}`).join(" · ")}>
                  <button className="btn sm" onClick={() => setParts(!parts)}>{parts ? "Готово" : "Изменить"}</button>
                </Row>
                {parts && (
                  <div className="set" style={{ gridTemplateColumns: "1fr" }}>
                    {(["morning", "day", "evening"] as Part[]).map((k) => (
                      <div key={k} className="parts"><span>{PART_RU[k]}</span>
                        <Time value={p[k][0]} label={`${PART_RU[k]} с`} onSave={(x) => save({ parts: { ...p, [k]: [x, p[k][1]] } })} />
                        <span className="muted">—</span>
                        <Time value={p[k][1]} label={`${PART_RU[k]} до`} onSave={(x) => save({ parts: { ...p, [k]: [p[k][0], x] } })} />
                      </div>
                    ))}
                  </div>
                )}
                <Row title="Перенос незакрытых задач" sub={`в ${v.carry_at} всё невыполненное уходит в «Переносы» на разбор утром`}>{tm("carry_at")}</Row>
              </div>
            </section>
            <section className="sec" id="digests"><h2>Дайджесты</h2>
              <p>Гермес присылает их в Telegram · <Link to="/settings/telegram">как выглядят сообщения</Link></p>
              <div className="panel">
                <Row title="Утренний дайджест" sub={<>задачи на день по частям, переносы со вчера{last("morning")}</>}><div className="tt">{tm("digest_morning")}{tog("digest_morning_on")}</div></Row>
                <Row title="Вечерний дайджест" sub={<>что сделано, что уйдёт в переносы, что запланировано на завтра{last("evening")}</>}><div className="tt">{tm("digest_evening")}{tog("digest_evening_on")}</div></Row>
                <Row title="Тихие часы" sub="Гермес не пишет первым: ждёт утра. Дайджесты и напоминания ко времени приходят в свой час">
                  <div className="pair">
                    <Time value={v.quiet[0]} label="Тихие часы с" onSave={(x) => save({ quiet: [x, v.quiet[1]] })} />
                    <span className="muted">—</span>
                    <Time value={v.quiet[1]} label="Тихие часы до" onSave={(x) => save({ quiet: [v.quiet[0], x] })} />
                  </div>
                </Row>
              </div>
            </section>
            <section className="sec" id="reminders"><h2>Напоминания</h2>
              <div className="panel">
                <Row title="Задача со временем" sub="сообщение в Telegram перед началом: что, во сколько и на сколько">{sel("remind_min", LEAD)}</Row>
                <Row title="Задача и напоминание об оплате" sub="для новых платежей: в какой день поставить задачу «Оплатить» в «Мой день» и написать в Telegram; у каждого платежа можно своё">{sel("pay_remind_days", PAY)}</Row>
                <Row title="Задача, которая ждёт другую" sub="сообщить, когда блокирующий шаг выполнен">{tog("notify_unblocked")}</Row>
                <Row title="Прогрев" sub="напоминание каждый день прогрева в выбранную часть дня">{sel("warmup_part", WARMUP)}</Row>
              </div>
            </section>
            <section className="sec" id="hermes"><h2>Гермес</h2><p>Что он может сделать сам, а что только после вашего «Подтвердить»</p>
              <div className="panel">
                <Row title="Лимит действий без подтверждения" sub="больше изменений за один раз сначала покажет списком">{sel("hermes_bulk_limit", LIMIT)}</Row>
                <Row title="Удаление и архив" sub="всегда спрашивать">{tog("hermes_delete", "ask", "allow")}</Row>
                <Row title="Правки справочника" sub="только предлагать, не менять сам">{tog("hermes_kb", "propose", "allow")}</Row>
                <Row title="Настойчивость по целям" sub="мягко — только строка в дайджесте; раз в день — ещё и предложение, когда веха отстаёт; жёстко — каждое утро, пока не решите">{sel("goal_push", PUSH)}</Row>
                <Row title="Тон" sub="как Гермес пишет в чате и Telegram">{sel("tone", TONE)}</Row>
              </div>
            </section>
            <section className="sec" id="login"><h2>Вход</h2><p>Кто может открыть Task Hub и с каких устройств</p>
              <LoginSection dev={meta?.dev} />
            </section>
            <section className="sec" id="backup"><h2>Копии базы</h2><p>Задачи, цели, реестры и справочник со скриншотами: если что-то сломается, данные вернём из копии</p>
              <BackupSection />
            </section>
            <section className="sec" id="conn"><h2>Подключения</h2>
              <div className="panel">
                <div className="set"><div className="conn"><Dot s={link.mcp.state} /><div><b>Гермес по MCP</b>
                  <small>{link.mcp.text}</small></div></div>
                  <div className="c"><Link className="btn sm" to="/journal">Журнал</Link></div></div>
                <div className="set"><div className="conn"><Dot s={link.chat.state} /><div><b>Чат и расписание Гермеса</b>
                  <small>{link.chat.text}</small></div></div>
                  <div className="c"><button className="btn sm" onClick={reloadInfo}>Проверить</button></div></div>
                <div className="set"><div className="conn"><Dot s={link.goals.state} /><div><b>Подсказки по целям</b>
                  <small>{link.goals.text}</small></div></div>
                  <div className="c"><button className="btn sm" onClick={() => api.digestSync().then(reloadInfo).catch(ui.fail)}>Сверить</button></div></div>
                <div className="set"><div className="conn"><Dot s={link.tg.state} /><div><b>Telegram</b>
                  <small>{link.tg.text}</small></div></div>
                  <div className="c"><Link className="btn sm ghost" to="/settings/telegram">Что приходит</Link><button className="btn sm" disabled={!info?.can_notify || testing} onClick={testNotice}>Отправить пробное</button></div></div>
                <div className="set"><div className="conn"><Dot s="off" /><div><b>Доступ</b><small>{meta?.public ? `Task Hub открыт по адресу ${location.host}, вход по паролю и коду` : "Task Hub открывается только с этого компьютера"}{meta ? ` · версия ${meta.version}` : ""}</small></div></div><div className="c"><span className="chip">{meta?.public ? "в интернете" : "на ПК"}</span></div></div>
              </div>
              <div className="conn muted" style={{ fontSize: 12.5 }}><Icon n="lock" />Токен MCP, ключ API Гермеса, секрет уведомлений и токен бота лежат в .env, в интерфейсе их нет.</div>
            </section>
          </div>
        </div></div>
      </div>
    </Shell>
  );
}
