// Вход в Task Hub и первая настройка входа по одноразовой ссылке (/setup#<токен>).
// Пароль + код из приложения на новом устройстве; на доверенном — только пароль.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, type SetupInfo } from "../api";

function Card({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand"><img src="/favicon.svg" alt="" width={28} height={28} /><span>Task Hub</span></div>
        <h1>{title}</h1>
        <p className="auth-sub">{sub}</p>
        {children}
      </div>
    </main>
  );
}

const msg = (e: unknown) => (e instanceof ApiError ? e.message : "Нет связи с Task Hub — попробуйте ещё раз");
const digits = (s: string) => s.replace(/\D/g, "").slice(0, 6);

export function Login({ trusted }: { trusted: boolean }) {
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api.login(pw, code);
      location.replace(location.pathname + location.search);
    } catch (x) {
      setErr(msg(x));
      setCode("");
      setBusy(false);
    }
  };
  return (
    <Card title="Вход" sub={trusted ? "Это устройство уже знакомо — достаточно пароля." : "Новое устройство: нужны пароль и код из приложения-аутентификатора."}>
      <form className="auth-form" onSubmit={submit}>
        <label>Пароль<input className="inp" type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {!trusted && (
          <label>Код из приложения<input className="inp num code" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" value={code} onChange={(e) => setCode(digits(e.target.value))} /></label>
        )}
        {err && <div className="auth-err" role="alert">{err}</div>}
        <button className="btn pri wide" disabled={busy || !pw || (!trusted && code.length !== 6)}>Войти</button>
      </form>
      <p className="auth-note">После 5 неудачных попыток вход с этого адреса закрывается на 15 минут. Сессия живёт 30 дней.</p>
    </Card>
  );
}

const group = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();

export function Setup() {
  const token = useRef(decodeURIComponent(location.hash.slice(1)));
  const [info, setInfo] = useState<SetupInfo | null>(null);
  const [fatal, setFatal] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // токен — только в памяти: адрес без него не останется в истории браузера
    history.replaceState(null, "", "/setup");
    if (!token.current) {
      setFatal("В ссылке нет ключа настройки. Попросите новую ссылку.");
      return;
    }
    api.setupStart(token.current).then(setInfo).catch((e) => setFatal(msg(e)));
  }, []);

  if (fatal) return <Card title="Настройка входа" sub={fatal}><a className="btn wide" href="/">На главную</a></Card>;
  if (!info) return <Card title="Настройка входа" sub="Проверяю ссылку…"><div /></Card>;

  const short = pw.length > 0 && pw.length < info.min_password;
  const differ = pw2.length > 0 && pw !== pw2;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api.setupFinish(token.current, pw, code);
      location.replace("/");
    } catch (x) {
      setErr(msg(x));
      setCode("");
      setBusy(false);
    }
  };
  return (
    <Card title="Настройка входа" sub={info.replaces ? "Новый пароль и код заменят прежние: все устройства выйдут, и на каждом понадобится войти заново." : "Задайте пароль и подключите приложение кодов. Ссылка одноразовая."}>
      <form className="auth-form" onSubmit={submit}>
        <div className="auth-step"><b>1</b><span>Пароль — не короче {info.min_password} знаков. Храните его в менеджере паролей.</span></div>
        <label>Пароль<input className="inp" type="password" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <label>Ещё раз<input className="inp" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
        {(short || differ) && <div className="auth-hint">{short ? `Ещё ${info.min_password - pw.length} зн.` : "Пароли не совпадают"}</div>}
        <div className="auth-step"><b>2</b><span>Отсканируйте код в приложении (Google Authenticator, Яндекс Ключ, Aegis, 1Password).</span></div>
        <div className="auth-qr">
          <img src={info.qr} alt="QR-код для приложения кодов" width={180} height={180} />
          <div><small>Или введите ключ вручную</small><code data-testid="totp-secret">{group(info.secret)}</code></div>
        </div>
        <label>Код из приложения<input className="inp num code" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" value={code} onChange={(e) => setCode(digits(e.target.value))} /></label>
        {err && <div className="auth-err" role="alert">{err}</div>}
        <button className="btn pri wide" disabled={busy || short || pw.length === 0 || pw !== pw2 || code.length !== 6}>Сохранить и войти</button>
      </form>
    </Card>
  );
}
