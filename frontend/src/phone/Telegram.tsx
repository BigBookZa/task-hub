// «Гермес в Telegram» на телефоне (макет mockups/phone/telegram.html): что он присылает сам. Дайджесты настоящие, как уйдут
// сегодня, остальное — примеры в том виде, в каком их пишет Task Hub.
import { Link } from "react-router-dom";
import { connectStep } from "../api";
import { ASK, SAMPLE, useTelegram } from "../pages/Telegram";
import { plural } from "../util";
import { Bar, Blank, Wait } from "./ui";

export default function PhoneTelegram() {
  const { info, meta, st, m, e, lead } = useTelegram();
  const head = <Bar back="/settings/digests" title="Гермес в Telegram" sub={<small>что он присылает сам</small>} />;
  if (!info || !st || !m || !e) return <>{head}<main><Wait /></main></>;
  if (!info.can_notify) {
    return (
      <>{head}<main><Blank icon="up" title="Telegram ещё не связан с Task Hub" text={`Гермес уже отвечает вам в Telegram, но сам Task Hub пока не может написать первым. ${connectStep(meta?.dev)}.`}>
        <Link className="btn" to="/settings/digests">Настройки дайджестов</Link></Blank></main></>
    );
  }
  const n = Number(st.pay_remind_days || 0);
  const msg = (title: string, on: boolean, text: string, real?: boolean) => (
    <section className="p-tgw">
      <h2>{title}{on && !real && <small>пример</small>}</h2>
      {on ? <div className="p-tg">{text}</div> : <p className="muted">Выключено в настройках.</p>}
    </section>
  );
  return (
    <>
      {head}
      <main className="p-tgs">
        {msg(`Утро, ${st.digest_morning}`, st.digest_morning_on !== false, m.text, true)}
        {msg(lead === 60 ? "За час до дела" : lead ? `За ${lead} ${plural(lead, "минуту", "минуты", "минут")} до дела` : "Перед делом", lead > 0, SAMPLE.remind)}
        {msg("Шаг цепочки освободился", st.notify_unblocked !== false, SAMPLE.step)}
        {msg("Оплата", true, `${n ? `Через ${n} ${plural(n, "день", "дня", "дней")}` : "Сегодня"} платёж: «VPS» — 1 290 ₽. Ответьте «оплатил» — отмечу «Оплачено» и сдвину дату.`)}
        {msg(`Вечер, ${st.digest_evening}`, st.digest_evening_on !== false, e.text, true)}
        <section className="p-tgw"><h2>Что можно писать ему</h2><div className="p-chips">{ASK.map((a) => <span key={a} className="chip">{a}</span>)}</div></section>
      </main>
    </>
  );
}
