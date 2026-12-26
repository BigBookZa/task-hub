// «Гермес в Telegram»: что он присылает сам (настоящие дайджесты из данных — как уйдут сегодня) и что можно писать
// ему. Кнопок под сообщениями нет: уведомления идут через webhook Гермеса без модели — отвечать словами. Тексты — общие с
// телефоном (phone/Telegram).
import { Link } from "react-router-dom";
import { api, connectStep } from "../api";
import { Shell } from "../components/Shell";
import { Empty, useData } from "../components/ui";
import { longDay } from "../util";

export const ASK = ["прокси готовы", "acc-0701 зарегистрирован", "идея: проверить новый SMS-сервис", "что у меня сегодня?",
  "запусти партию на четверг", "разбери переносы", "перенеси «Оплатить VPS» на завтра"];

/** Примеры: в таком виде их пишет сам Task Hub (reminders, notices). */
export const SAMPLE = { remind: "15:30 — Созвон с провайдером, 20 мин", step: "Можно начинать «Зарегистрировать 20 аккаунтов»: шаг «Подготовить 20 аккаунтов» готов." };

export function useTelegram() {
  const [info] = useData(api.hermesInfo);
  const [meta] = useData(api.meta);
  const [st] = useData(api.settings);
  const [m] = useData(() => api.digest("morning"));
  const [e] = useData(() => api.digest("evening"));
  return { info, meta, st, m, e, lead: Number(st?.remind_min || 0) };
}

function Bubble({ text, time, me }: { text: string; time: string; me?: boolean }) {
  return <div className={"b" + (me ? " me" : "")}>{text}<time>{time}</time></div>;
}

export default function Telegram() {
  const { info, meta, st, m, e, lead } = useTelegram();
  const ready = info && st && m && e;
  const off = (k: string) => st && st[k] === false;

  return (
    <Shell aside="none">
      <div className="scr-tg fill">
        <div className="top"><div className="crumbs"><Link to="/settings">Настройки</Link>/</div><h1>Гермес в Telegram</h1>
          <span className="sub">какие сообщения приходят и как на них отвечать</span></div>
        {!ready ? <div className="tw" /> : !info.can_notify ? (
          <div className="scroll" style={{ display: "flex" }}>
            <Empty icon="up" title="Telegram ещё не связан с Task Hub"
              text={`Гермес уже отвечает вам в Telegram, но Task Hub пока не может писать через него первым. ${connectStep(meta?.dev, " и перезапустите шлюз Гермеса")} — после этого будут приходить дайджесты и «можно начинать».`}>
              <Link className="btn" to="/settings#digests">Настройки дайджестов</Link>
            </Empty>
          </div>
        ) : (
          <div className="tw">
            <div className="phone" aria-label="Пример переписки с ботом">
              <div className="ph-h"><i className="av sm">Г</i><div><b>Гермес · Task Hub</b><span>бот</span></div></div>
              <div className="msgs">
                <span className="day-l">{longDay(m.day)}</span>
                {!off("digest_morning_on") && <Bubble text={m.text} time={st.digest_morning} />}
                {lead > 0 && <Bubble text={SAMPLE.remind} time="пример" />}
                <Bubble me text="прокси готовы" time="пример" />
                <Bubble text="Отметил «Проверить пачку прокси» готовой. Можно начинать «Подготовить 20 аккаунтов» — это следующий шаг цепочки." time="пример" />
                {st.notify_unblocked !== false && <Bubble text={SAMPLE.step} time="пример" />}
                {!off("digest_evening_on") && <Bubble text={e.text} time={st.digest_evening} />}
              </div>
            </div>
            <div className="ex">
              <h2>Что Гермес пишет сам</h2>
              <div className="kind"><b>Утро, {st.digest_morning}</b><p>{off("digest_morning_on") ? "Утренний дайджест выключен." : "Дайджест: задачи по частям дня, переносы со вчера."}
                <small>Ответ словами: «разбери переносы», «что важнее всего?»</small></p></div>
              <div className="kind"><b>{lead === 60 ? "За час" : lead ? `За ${lead} минут` : "Перед делом"}</b><p>{lead ? "У задачи стоит время — перед началом придёт напоминание: что, во сколько и на сколько." : "Выключено в настройках: «Задача со временем»."}
                <small>Дайджесты и напоминания приходят и в тихие часы</small></p></div>
              <div className="kind"><b>После действия</b><p>Что сделал по вашему сообщению и что это разблокировало. Каждое действие — в журнале Task Hub с кнопкой «Откатить».
                <small>Ответ словами: «откати последнее»</small></p></div>
              <div className="kind"><b>Шаг цепочки</b><p>{st.notify_unblocked === false ? "Выключено в настройках: «Задача, которая ждёт другую»." : "Блокирующий шаг выполнен — «можно начинать» следующий. То же сообщение остаётся в чате задачи."}
                <small>В тихие часы {st.quiet[0]}–{st.quiet[1]} ждёт утра</small></p></div>
              <div className="kind"><b>Вечер, {st.digest_evening}</b><p>{off("digest_evening_on") ? "Вечерний дайджест выключен." : `Итог дня: что сделано, что уйдёт в переносы в ${st.carry_at}, что завтра.`}
                <small>Ответ словами: «перенеси всё на завтра»</small></p></div>
              <div className="kind"><b>Оплата</b><p>Что оплатить и сколько: в день платежа или заранее, как задано у платежа. Просрочен — напомнит ещё раз.<small>Ответ словами: «оплатил»</small></p></div>
              <div className="say-ex"><h2>Что можно писать ему</h2>
                <div>{ASK.map((a) => <span key={a} className="chip">{a}</span>)}</div></div>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
