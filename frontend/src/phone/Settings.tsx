// «Настройки» на телефоне (макеты mockups/phone: settings, settings-sec): список разделов с тем, что в них сейчас, и
// раздел с вкладками. Что выбирать, проверки, запросы и сообщения — те же, что на компьютере (pages/Settings).
import { useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, type AuthDevice, type HermesInfo, type Part, type Settings as S } from "../api";
import { Icon } from "../components/Icon";
import { useUi } from "../components/ui";
import { ago, came, CITY, howToLock, LEAD, LIMIT, links, offset, PAY, PUSH, SECS, TONE, useBackup, useLinks, useLogin, useSettings, WARMUP, zonesOf, type Sec } from "../pages/Settings";
import { hasDrafts, PART_TITLE, plural } from "../util";
import { Bar, Choice, PickSheet, Sheet, Tabs, TimeField, Wait } from "./ui";

const ICON: Record<Sec, string> = { day: "day", digests: "up", reminders: "bell", hermes: "", login: "lock", backup: "copy", conn: "link" };

// ---------- список разделов ----------

/** Что сказать под названием раздела; bad — что-то сломалось. */
type Note = { text: string; bad?: boolean };

function digestNote(v: S, info: HermesInfo | undefined): Note {
  for (const [k, name] of [["morning", "утренний"], ["evening", "вечерний"]] as const) {
    const c = v[`digest_${k}_on`] && came(info, k);
    if (c && c.bad) return { text: `${name} ${c.text}`, bad: true };
  }
  const on = [v.digest_morning_on && `утром в ${v.digest_morning}`, v.digest_evening_on && `вечером в ${v.digest_evening}`].filter(Boolean);
  return { text: on.join(", ") || "выключены" };
}

export default function PhoneSettings() {
  const { hash } = useLocation();
  const { v } = useSettings();
  const { info } = useLinks();
  const { d } = useLogin();
  const { b } = useBackup();
  const to = SECS.find(([id]) => `#${id}` === hash)?.[0]; // ссылка с компьютера: там разделы — якоря одной страницы
  if (to) return <Navigate to={`/settings/${to}`} replace />;
  const lead = Number(v?.remind_min || 0);
  const note: Record<Sec, Note | null | undefined> = {
    day: v && { text: `${CITY[v.tz] || v.tz} · переносы в ${v.carry_at}` },
    digests: v && digestNote(v, info),
    reminders: v && { text: lead ? `${LEAD.find(([n]) => n === lead)?.[1] || `за ${lead} мин`} до дела` : "о задачах со временем не напоминать" },
    hermes: v && { text: `сам меняет ${LIMIT.find(([n]) => n === v.hermes_bulk_limit)?.[1] || `до ${v.hermes_bulk_limit} объектов`} за раз` },
    login: d && { text: d.configured ? `по паролю · ${d.devices.length} ${plural(d.devices.length, "устройство", "устройства", "устройств")}` : "пароль не задан" },
    backup: b && (b.error ? { text: `не сделана ${ago(b.error.at)}`, bad: true } : b.late ? { text: "сегодня не сделана", bad: true } : { text: b.last ? `последняя ${ago(b.last.at)}` : "пока ни одной" }),
    conn: info && (!info.configured ? { text: "Гермес не подключён" } : !info.ok ? { text: "Гермес не отвечает", bad: true } : { text: info.can_notify ? "Гермес и Telegram на связи" : "Гермес на связи, Telegram не настроен" }),
  };
  return (
    <>
      <Bar back="/more" title="Настройки" />
      <main className="p-set">
        {SECS.map(([id, label]) => (
          <Link key={id} className="p-li ic" to={`/settings/${id}`}>
            {ICON[id] ? <Icon n={ICON[id]} /> : <i className="av">Г</i>}
            <span className="p-x"><b>{label}</b><small className={note[id]?.bad ? "err" : ""}>{note[id]?.text || "\u00a0"}</small></span><Icon n="right" />
          </Link>
        ))}
      </main>
    </>
  );
}

// ---------- раздел ----------

const PANES: Record<Sec, () => ReactNode> = { day: Day, digests: Digests, reminders: Reminders, hermes: Hermes, login: Login, backup: Copies, conn: Conn };

export function PhoneSettingsSec() {
  const { sec } = useParams();
  const nav = useNavigate();
  const at = SECS.find(([id]) => id === sec)?.[0];
  if (!at) return <Navigate to="/settings" replace />;
  const Pane = PANES[at];
  return (
    <>
      <Bar back="/settings" title="Настройки" sub={<small>сохраняются сразу</small>} />
      <main className="p-tabbed">
        <Tabs<Sec> label="Раздел настроек" value={at} items={SECS.map(([v, label]) => ({ v, label }))} onPick={(x) => nav(`/settings/${x}`, { replace: true })} />
        <Pane />
      </main>
    </>
  );
}

/** Строка: название, пояснение, справа значение. По касанию — выбор в шторке. */
function Line({ title, note, value, onTap }: { title: string; note?: string; value: string; onTap: () => void }) {
  return <button className="p-li" aria-haspopup="dialog" onClick={onTap}><span className="p-x"><b>{title}</b>{note && <small>{note}</small>}</span><span className="r">{value}</span></button>;
}

function Pick<T extends string | number>({ title, note, items, value, other, onPick }: {
  title: string; note?: string; items: [T, string][]; value: T; /** значение не из списка: его мог задать Гермес */ other?: (v: T) => string; onPick: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Line title={title} note={note} value={items.find(([x]) => x === value)?.[1] || other?.(value) || String(value)} onTap={() => setOpen(true)} />
      {open && <PickSheet<T> title={title} sub={note} items={items.map(([x, label]) => ({ v: x, label }))} value={value} onPick={onPick} onClose={() => setOpen(false)} />}
    </>
  );
}

function Flip({ title, note, on, onFlip }: { title: string; note: ReactNode; on: boolean; onFlip: () => void }) {
  return (
    <div className="p-li"><span className="p-x"><b>{title}</b><small>{note}</small></span>
      <button className={"tog" + (on ? " on" : "")} role="switch" aria-checked={on} aria-label={title} onClick={onFlip} /></div>
  );
}

/** Время или промежуток: поля открывают выбор времени самого телефона, записывает кнопка. night — промежуток может идти через полночь. */
function Clock({ title, note, value, night, onSave }: { title: string; note?: string; value: string[]; night?: boolean; onSave: (v: string[]) => Promise<boolean> }) {
  const [now, setNow] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const pair = value.length > 1;
  const wrong = !!now && pair && !night && now[1] !== "00:00" && now[0] >= now[1];
  const save = async () => { setBusy(true); if (await onSave(now!)) setNow(null); setBusy(false); };
  return (
    <>
      <Line title={title} note={note} value={value.join(" — ")} onTap={() => setNow(value)} />
      {now && (
        <Sheet title={title} sub={note} onClose={() => setNow(null)}>
          <div className="p-pad">
            <div className={pair ? "p-f2" : undefined}>
              {now.map((x, i) => (
                <div key={i} className="field"><label htmlFor={`tm-${i}`}>{pair ? ["С", "До"][i] : "Время"}</label>
                  <TimeField id={`tm-${i}`} label={pair ? `${title}, ${["с", "до"][i]}` : title} value={x} onPick={(t) => setNow(now.map((y, k) => (k === i ? t : y)))} /></div>
              ))}
            </div>
            {wrong && <p className="p-bad" role="alert">Начало должно быть раньше конца.</p>}
            <button className="btn pri wide p-go" disabled={busy || wrong || now.join() === value.join()} onClick={save}>Сохранить</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Переспросить: кнопка рядом с пальцем, а отменить уже нельзя. */
function Ask({ title, text, yes, onYes, onClose }: { title: string; text: string; yes: string; onYes: () => void; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="p-pad">
        <p className="p-ask">{text}</p>
        <div className="p-btns eq p-go"><button className="btn" onClick={onClose}>Отмена</button><button className="btn danger" onClick={() => { onClose(); onYes(); }}>{yes}</button></div>
      </div>
    </Sheet>
  );
}

function Day() {
  const { v, save } = useSettings();
  if (!v) return <Wait />;
  const p = v.parts as Record<Part, [string, string]>;
  return (
    <>
      <div className="p-pad p-zone">
        <Choice label="Часовой пояс" value={v.tz as string} onPick={(tz) => void save({ tz })} items={zonesOf(v.tz).map((z) => ({ v: z, label: `${CITY[z] || z}, ${offset(z)}` }))} />
        <small>от него считаются утро, день, вечер и полночь переноса</small>
      </div>
      {(["morning", "day", "evening"] as Part[]).map((k) => <Clock key={k} title={PART_TITLE[k]} value={p[k]} onSave={(x) => save({ parts: { ...p, [k]: x } })} />)}
      <Clock title="Перенос незакрытых задач" note="всё невыполненное уходит в «Переносы»" value={[v.carry_at]} onSave={([carry_at]) => save({ carry_at })} />
    </>
  );
}

function Digests() {
  const { v, save } = useSettings();
  const { info } = useLinks();
  if (!v) return <Wait />;
  const digest = (k: "morning" | "evening", title: string, note: string, time: string) => {
    const c = came(info, k), on = `digest_${k}_on`, at = `digest_${k}`;
    return (
      <>
        <Flip title={title} on={!!v[on]} onFlip={() => void save({ [on]: !v[on] })}
          note={<>{note}{c && !c.bad && ` · ${c.text}`}{c?.bad && <span className="err">{c.text}: {c.why}</span>}</>} />
        <Clock title={time} value={[v[at]]} onSave={([x]) => save({ [at]: x })} />
      </>
    );
  };
  return (
    <>
      {digest("morning", "Утренний дайджест", "задачи на день и переносы", "Время утреннего")}
      {digest("evening", "Вечерний дайджест", "что сделано и что на завтра", "Время вечернего")}
      <Clock night title="Тихие часы" note="Гермес не пишет первым и ждёт утра. Дайджесты и напоминания приходят в свой час" value={v.quiet} onSave={(quiet) => save({ quiet })} />
      <Link className="p-more" to="/settings/telegram">Как выглядят сообщения</Link>
    </>
  );
}

function Reminders() {
  const { v, save } = useSettings();
  if (!v) return <Wait />;
  return (
    <>
      <Pick title="Задача со временем" note="сообщение в Telegram перед началом" items={LEAD} value={v.remind_min as number} other={(n) => `за ${n} мин`} onPick={(remind_min) => void save({ remind_min })} />
      <Pick title="Оплата" note="когда поставить задачу «Оплатить» и написать в Telegram. Для новых платежей, у каждого можно своё" items={PAY} value={v.pay_remind_days as number} other={(n) => `за ${n} дн.`} onPick={(pay_remind_days) => void save({ pay_remind_days })} />
      <Flip title="Задача, которая ждёт другую" note="сообщить, когда можно начинать" on={!!v.notify_unblocked} onFlip={() => void save({ notify_unblocked: !v.notify_unblocked })} />
      <Pick title="Прогрев" note="напоминание каждый день прогрева" items={WARMUP} value={v.warmup_part as string} onPick={(warmup_part) => void save({ warmup_part })} />
    </>
  );
}

function Hermes() {
  const { v, save } = useSettings();
  if (!v) return <Wait />;
  return (
    <>
      <Pick title="Лимит без подтверждения" note="больше — сначала покажет списком" items={LIMIT} value={v.hermes_bulk_limit as number} other={(n) => `до ${n} объектов`} onPick={(hermes_bulk_limit) => void save({ hermes_bulk_limit })} />
      <Flip title="Удаление и архив" note="всегда спрашивать" on={v.hermes_delete === "ask"} onFlip={() => void save({ hermes_delete: v.hermes_delete === "ask" ? "allow" : "ask" })} />
      <Flip title="Правки справочника" note="только предлагать, не менять сам" on={v.hermes_kb === "propose"} onFlip={() => void save({ hermes_kb: v.hermes_kb === "propose" ? "allow" : "propose" })} />
      <Pick title="Настойчивость по целям" note="мягко — строка в дайджесте, раз в день — ещё и предложение, когда веха отстаёт, жёстко — каждое утро, пока не решите" items={PUSH} value={v.goal_push as string} onPick={(goal_push) => void save({ goal_push })} />
      <Pick title="Тон" note="как Гермес пишет в чате и Telegram" items={TONE} value={v.tone as string} onPick={(tone) => void save({ tone })} />
    </>
  );
}

function Login() {
  const { d, forget, others, logout, change, f, setF, ready } = useLogin();
  const { meta } = useLinks();
  const [open, setOpen] = useState<AuthDevice | "pw" | "out" | "others" | null>(null);
  const shut = () => setOpen(null);
  if (!d) return <Wait />;
  if (!d.configured) return <div className="p-li"><span className="p-x"><b>Вход по паролю</b><small>{howToLock(meta?.dev)}</small></span><span className="chip">выключен</span></div>;
  return (
    <>
      <div className="p-li"><span className="p-x"><b>Вход по паролю</b><small>сессия 30 дней, с нового устройства — ещё код</small></span><button className="btn sm" onClick={() => setOpen("pw")}>Сменить</button></div>
      <h2 className="p-gh">Устройства</h2>
      {d.devices.map((x) => (
        <div key={x.id} className="p-li"><span className="p-x"><b>{x.label}</b><small>последний раз {x.current ? "сейчас" : ago(x.last_seen)}</small></span>
          {x.current ? <span className="chip teal">это устройство</span> : <button className="btn sm danger" aria-label={`Забыть: ${x.label}`} onClick={() => setOpen(x)}>Забыть</button>}</div>
      ))}
      <div className="p-pad p-exit"><div className="p-btns eq">
        <button className="btn" onClick={() => setOpen("out")}>Выйти</button>
        {d.devices.length > 1 && <button className="btn danger" onClick={() => setOpen("others")}>Выйти на остальных</button>}
      </div></div>
      {open === "pw" && (
        <Sheet title="Новый пароль" sub="на остальных устройствах нужно будет войти заново" onClose={shut}>
          <form className="p-pad" onSubmit={(e) => { e.preventDefault(); if (ready) void change().then((ok) => { if (ok) shut(); }); }}>
            <div className="field"><label htmlFor="pw-was">Текущий пароль</label><input id="pw-was" className="inp" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ current: e.target.value })} /></div>
            <div className="field"><label htmlFor="pw-new">Новый, от 10 знаков</label><input id="pw-new" className="inp" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ next: e.target.value })} /></div>
            <div className="field"><label htmlFor="pw-code">Код из приложения</label><input id="pw-code" className="inp num" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" value={f.code} onChange={(e) => setF({ code: e.target.value })} /></div>
            <button className="btn pri wide p-go" disabled={!ready}>Сменить пароль</button>
          </form>
        </Sheet>
      )}
      {open === "out" && <Ask title="Выйти на этом телефоне?" text={`Чтобы войти снова, хватит пароля.${hasDrafts() ? " Несохранённые статьи в памяти телефона сотрутся." : ""}`} yes="Выйти" onYes={logout} onClose={shut} />}
      {open === "others" && <Ask title="Выйти на остальных?" text="Все устройства, кроме этого, выйдут и будут забыты: там снова понадобятся пароль и код." yes="Выйти на них" onYes={others} onClose={shut} />}
      {open && typeof open === "object" && <Ask title={`Забыть «${open.label}»?`} text="Там снова понадобятся пароль и код из приложения." yes="Забыть" onYes={() => forget(open.id)} onClose={shut} />}
    </>
  );
}

function Copies() {
  const { b, busy, now } = useBackup();
  const last = b?.last && `последняя ${ago(b.last.at)}`;
  return (
    <>
      <div className="p-li"><span className="p-x"><b>Копия каждую ночь</b>
        <small>{!b ? "\u00a0" : b.error ? <span className="err">не сделана {ago(b.error.at)}: {b.error.text}{last ? `; ${last}` : ""}</span>
          : b.late ? <span className="err">сегодня не сделана{last ? `; ${last}` : ""}</span>
          : last ? `${last} · всего ${b.kept}, хранятся 14 дней` : "в 03:00, хранятся 14 дней · пока ни одной"}</small></span>
        <button className="btn sm" disabled={!b || busy} onClick={now}>Сделать</button></div>
      {b?.pc && (
        <div className="p-li"><span className="p-x"><b>Вторая копия на ПК</b><small className={b.pc.late ? "err" : ""}>{b.pc.late ? "компьютер давно её не забирал, последняя " : "компьютер забрал её "}{ago(b.pc.at)}</small></span>
          {!b.pc.late && <span className="chip teal">в порядке</span>}</div>
      )}
      <p className="p-lead p-all">В копии задачи, цели, реестры и справочник со скриншотами. Если копия не сделалась, об этом скажет утренний дайджест.</p>
    </>
  );
}

function Conn() {
  const ui = useUi();
  const { v } = useSettings();
  const { meta, info, reload, testing, test } = useLinks();
  const [busy, setBusy] = useState(false);
  const l = links(v, meta, info), goals = info?.digests.goals;
  const ask = async (go: () => Promise<{ text: string; err?: boolean }>) => {
    setBusy(true);
    try { const r = await go(); ui.toast(r.text, { err: r.err }); reload(); } catch (e) { ui.fail(e); }
    setBusy(false);
  };
  const check = () => ask(async () => {
    const r = await api.hermesInfo();
    return r.ok ? { text: "Гермес отвечает" } : { text: r.configured ? `Гермес не отвечает: ${r.error}` : "Гермес не подключён", err: true };
  });
  const sync = () => ask(async () => {
    const r = await api.digestSync();
    return r.ok ? { text: "Задание Гермеса сверено" } : { text: r.error || "Сверить не вышло", err: true };
  });
  const works = <span className="chip teal">работает</span>;
  /** ok — что написать, когда всё работает; иначе — то же объяснение, что на компьютере. */
  const line = (title: string, x: { state: string; text: string }, ok: string, right: ReactNode) => (
    <div className="p-li"><span className="p-x"><b>{title}</b><small className={x.state === "bad" ? "err" : ""}>{x.state === "ok" ? ok : x.text}</small></span>{right}</div>
  );
  return (
    <>
      {line("Гермес по MCP", l.mcp, `последний вызов ${meta?.mcp.last_call ? ago(meta.mcp.last_call) : ""}`, l.mcp.state === "ok" && works)}
      {line("Чат и расписание", l.chat, `отвечает · Hermes ${info?.version}${info && info.version !== info.pinned ? ` — ждали ${info.pinned}, проверьте совместимость` : ""}`, <button className="btn sm" disabled={busy || !info} onClick={check}>Проверить</button>)}
      {line("Подсказки по целям", l.goals, `к утреннему дайджесту${goals?.at ? ` · ${ago(goals.at)}` : ""}`, l.goals.state === "ok" ? works : goals?.on && <button className="btn sm" disabled={busy} onClick={sync}>Сверить</button>)}
      {line("Telegram", l.tg, "дайджесты, напоминания, оплаты", l.tg.state === "ok" && <button className="btn sm" disabled={testing} onClick={test}>Проба</button>)}
      <p className="p-lead p-all">{meta && `Task Hub ${meta.version}, ${meta.public ? `открыт по адресу ${location.host}` : "открывается только с этого компьютера"}. `}Ключи и токены лежат {meta?.public ? "на сервере" : "в файле .env"}, в интерфейсе их нет.</p>
    </>
  );
}
