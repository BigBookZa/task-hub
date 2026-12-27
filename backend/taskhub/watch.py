"""«Слежение» (1.9.9): отвечают ли сайты и порты, сколько места на диске сервера, запущены ли программы.

Раз в 5 минут Task Hub сам всё проверяет. Три неудачи подряд — задача в «Моём дне» и сообщение в Telegram, одна на
поломку; заработало — задача закрывается сама. Диск — по порогу, без трёх проверок: он не «мигает». Сертификат сайта
кончается раньше, чем через 14 дней, — отдельная задача. В тихие часы сообщение ждёт утра, если у адреса не включено
«Писать и в тихие часы»; поправилось до отправки — утром придёт одна строка «ночью не отвечал, сейчас работает».

Адреса вводит только человек после входа (в MCP этих действий нет), внутренние адреса запрещены, как у «своего сервиса»
в балансах. Состояние пишется вне журнала. Когда у самого сервера нет интернета, неудачи не считаются. Упавший целиком
сервер отсюда не виден: за ним смотрит задание Windows на ПК (deploy/pc/server-watch.ps1)."""
from __future__ import annotations

import logging
import re
import shutil
import socket
import ssl
import subprocess
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import httpx
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from . import balances as B
from . import registries as R
from . import services as S
from .models import ARCHIVED, DONE, Notice, Task, Watch, WatchEvent, utcnow

log = logging.getLogger("taskhub.watch")

EVERY_MIN = 5
FAILS = 3  # неудач подряд до тревоги; у диска — сразу
FAIL_GAP = 200  # секунд: «Проверить сейчас» несколько раз подряд — одна неудача, а не три
CERT_DAYS = 14
TIMEOUT = 15.0
HOPS = 4
MAX_BODY = 1_000_000
MAX_WATCHES = 50
KEEP_EVENTS_DAYS = 180
DISK_WARN = 90
CHECK_GAP = 5  # секунд между «Проверить» одного адреса
ADDR = ("site", "port")
KINDS = (*ADDR, "disk", "units")
_UNIT_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9@_.:-]{0,99}\.service")
# чужие службы системы в списке выбора не нужны; свои лежат в /etc/systemd/system, из пакетов — только эти
_OWN_UNITS = "/etc/systemd/system/"
_EXTRA_UNITS = ("nginx.service", "docker.service", "redis-server.service")

# для тестов и разработки: подмена сети и списка программ
_transport: httpx.BaseTransport | None = None
_connect = socket.create_connection
_demo_units: dict[str, tuple[str, bool]] | None = None
DEMO_UNITS = {"panel.service": ("Панель контента", True), "pins.service": ("Генератор картинок", True),
              "hive.service": ("Hive", True), "tgbot.service": ("Бот Telegram", True), "nginx.service": ("Веб-сервер nginx", True)}


@dataclass
class Result:
    ok: bool
    error: str | None = None
    cert_until: datetime | None = None
    value: dict | None = None


# ---------------- проверки (без базы) ----------------

def _host_port(target: str) -> tuple[str, int]:
    host, _, port = target.rpartition(":")
    return host.strip("[]"), int(port)


def clean_target(kind: str, target: str) -> str:
    """Адрес из поля формы → как хранится: https://… у сайта, имя:порт у порта."""
    t = (target or "").strip()
    if not t:
        raise S.ServiceError("Укажите адрес")
    if len(t) > 500 or any(ord(c) < 33 for c in t):
        raise S.ServiceError("Адрес — одна строка без пробелов, до 500 знаков")
    if kind == "site":
        if "://" not in t:
            t = "https://" + t
        try:
            p = urlsplit(t)
            port = p.port
        except ValueError:
            raise S.ServiceError("Адрес сайта записан с ошибкой") from None
        if p.scheme not in ("https", "http"):
            raise S.ServiceError("Адрес сайта начинается с https:// или http://")
        if p.username or p.password or not p.hostname:
            raise S.ServiceError("Адрес — без логина и пароля, с именем сайта")
        host, port = p.hostname, port or (443 if p.scheme == "https" else 80)
    else:
        t = re.sub(r"^[a-z]+://", "", t, flags=re.I).rstrip("/")
        m = re.fullmatch(r"(\[[0-9A-Fa-f:]+\]|[^\s:/@]+):(\d{1,5})", t)
        if not m or not 1 <= int(m[2]) <= 65535:
            raise S.ServiceError("Порт — адрес сервера, двоеточие и номер: 203.0.113.5:443")
        host, port = m[1].strip("[]"), int(m[2])
    try:
        B.public_ips(host, port)
    except B.BalanceError as e:
        raise S.ServiceError(e.message[0].upper() + e.message[1:]) from None
    return t


def _why(e: Exception) -> str:
    s = str(e).lower()
    if isinstance(e, httpx.TimeoutException) or isinstance(e, (TimeoutError, socket.timeout)):
        return f"не ответил за {int(TIMEOUT)} секунд"
    if "certificate" in s:
        return "сертификат истёк" if "expired" in s else "сертификат не подходит к адресу" if "hostname" in s or "not valid for" in s \
            else "сертификату нельзя доверять"
    if isinstance(e, (httpx.ConnectError, ConnectionRefusedError)):
        return "соединение не устанавливается"
    return "соединение оборвалось"


def _cert_of(r: httpx.Response) -> datetime | None:
    st = r.extensions.get("network_stream")
    o = st.get_extra_info("ssl_object") if st is not None else None
    if o is None:
        return None
    end = (o.getpeercert() or {}).get("notAfter")
    return datetime.fromtimestamp(ssl.cert_time_to_seconds(end), timezone.utc).replace(tzinfo=None) if end else None


def check_site(url: str, word: str | None) -> Result:
    """Сайт отвечает: код до 400, а также 401, 403 и 429 — дверь закрыта, но дом на месте. Переадресации — до четырёх,
    каждая проверяется на внутренний адрес."""
    cert = None
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=False, trust_env=False, transport=_transport,
                          headers={"User-Agent": "TaskHub-watch", "Accept": "text/html,*/*"}) as c:
            for hop in range(HOPS + 1):
                p = urlsplit(url)
                if p.scheme not in ("http", "https") or not p.hostname:
                    return Result(False, "сайт переадресует на непонятный адрес", cert)
                B.public_ips(p.hostname, p.port or (443 if p.scheme == "https" else 80))
                with c.stream("GET", url) as r:
                    if hop == 0:
                        cert = _cert_of(r)
                    code = r.status_code
                    if code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        continue
                    if code >= 400 and code not in (401, 403, 429):
                        return Result(False, "страница не найдена (404)" if code == 404 else f"ошибка {code}", cert)
                    if word:
                        body = b""
                        for part in r.iter_bytes():
                            body += part
                            if len(body) > MAX_BODY:
                                break
                        text = body[:MAX_BODY].decode(r.encoding or "utf-8", "replace")
                        if word.casefold() not in text.casefold():
                            return Result(False, f"на странице нет слова «{word}»", cert)
                    return Result(True, None, cert)
            return Result(False, "сайт переадресует по кругу", cert)
    except B.BalanceError as e:
        return Result(False, e.message, cert)
    except (httpx.HTTPError, OSError, ValueError, LookupError) as e:
        return Result(False, _why(e), cert)


def check_port(target: str) -> Result:
    host, port = _host_port(target)
    try:
        ip = B.public_ips(host, port)[0]
        _connect((ip, port), TIMEOUT).close()
        return Result(True)
    except B.BalanceError as e:
        return Result(False, e.message)
    except OSError as e:
        return Result(False, _why(e))


def check_disk(path: str, warn: int) -> Result:
    u = shutil.disk_usage(path)
    pct = round(u.used / (u.used + u.free) * 100)  # как в df: место, доступное не только root
    v = {"pct": pct, "free": u.free, "total": u.total}
    return Result(pct < warn, None if pct < warn else f"занято {pct} %", value=v)


def _systemctl(*args: str) -> str:
    r = subprocess.run(["systemctl", "--no-pager", *args], capture_output=True, text=True, encoding="utf-8", timeout=15)
    if r.returncode and not r.stdout:
        raise OSError((r.stderr or "systemctl").strip()[:200])
    return r.stdout


def units_available() -> bool:
    return _demo_units is not None or shutil.which("systemctl") is not None


def _show(names: list[str]) -> list[dict]:
    out = _systemctl("show", "--property=Id,Description,FragmentPath,ActiveState,LoadState", *names)
    return [dict(ln.split("=", 1) for ln in block.splitlines() if "=" in ln) for block in out.split("\n\n") if block.strip()]


def unit_choices() -> list[dict]:
    """Программы сервера на выбор: свои (из /etc/systemd/system) и nginx, docker, redis — запущенные или упавшие."""
    if _demo_units is not None:
        return [{"u": u, "n": n, "on": on} for u, (n, on) in _demo_units.items()]
    if not units_available():
        return []
    names = [ln.split()[0] for ln in _systemctl("list-units", "--type=service", "--state=running,failed", "--plain",
                                                "--no-legend").splitlines() if ln.split()]
    names = [n for n in names if _UNIT_RE.fullmatch(n)]
    if not names:
        return []
    return sorted(({"u": x["Id"], "n": (x.get("Description") or x["Id"])[:80], "on": x.get("ActiveState") == "active"}
                   for x in _show(names) if x.get("FragmentPath", "").startswith(_OWN_UNITS) or x.get("Id") in _EXTRA_UNITS),
                  key=lambda x: x["n"].lower())


def check_units(units: list[dict]) -> Result:
    if _demo_units is not None:
        on = {u: v[1] for u, v in _demo_units.items()}
    else:
        try:
            on = {x["Id"]: x.get("ActiveState") in ("active", "reloading") for x in _show([x["u"] for x in units])}
        except (OSError, subprocess.SubprocessError) as e:
            log.warning("systemctl: %s", e)
            return Result(False, "сервер не отдал список программ")
    down = [x["n"] for x in units if not on.get(x["u"])]
    v = {"on": len(units) - len(down), "total": len(units), "down": [x["u"] for x in units if not on.get(x["u"])]}
    return Result(not down, None if not down else "не запущено: " + ", ".join(down), value=v)


def online() -> bool:
    """Есть ли интернет у самого сервера: два известных адреса, без данных."""
    for a in (("1.1.1.1", 443), ("77.88.8.8", 53)):
        try:
            _connect(a, 5).close()
            return True
        except OSError:
            pass
    return False


def _spec(w: Watch) -> tuple:
    o = w.opts or {}
    return (w.kind, w.target, o.get("word"), int(o.get("warn") or DISK_WARN), list(o.get("units") or []))


def run_check(spec: tuple) -> Result:
    kind, target, word, warn, units = spec
    try:
        if kind == "site":
            return check_site(target, word)
        if kind == "port":
            return check_port(target)
        if kind == "disk":
            return check_disk(target, warn)
        return check_units(units)
    except Exception:  # одна проверка не должна ронять остальные
        log.exception("watch check")
        return Result(False, "проверить не получилось")


# ---------------- состояние, задачи, сообщения ----------------

def ago_ru(sec: float) -> str:
    m = max(1, round(sec / 60))
    if m < 60:
        return f"{m} мин"
    h, m = divmod(m, 60)
    if h < 24:
        return f"{h} ч {m} мин" if m else f"{h} ч"
    return f"{h // 24} {R.days_word(h // 24)}"


def _local(db: Session, at: datetime) -> str:
    return at.replace(tzinfo=timezone.utc).astimezone(S.tzinfo(db)).strftime("%H:%M")


def _close_task(db: Session, tid: int | None, note: str) -> None:
    t = db.get(Task, tid) if tid else None
    if t is not None and t.state not in (DONE, ARCHIVED):
        with S._act(db, S.SYSTEM, "watch.recovered", f"{note} — «{t.title}»"):
            S.add_comment(db, S.SYSTEM, t.id, note)
            S.complete_task(db, S.SYSTEM, t.id, force=True)


def _task(db: Session, w: Watch, title: str) -> int | None:
    if not (w.opts or {}).get("task", True):
        return None
    return S.create_task(db, S.SYSTEM, title[:300], day=S.today(db), estimate_min=15, tag="слежение").id


def _trouble(w: Watch) -> tuple[str, str]:
    """Название задачи и начало сообщения."""
    if w.kind == "disk":
        return f"Освободить место на сервере: {w.error}", f"На сервере кончается место: {w.error}."
    if w.kind == "units":
        return f"Программы на сервере: {w.error}", f"Программы на сервере: {w.error}."
    return f"Не отвечает: {w.name}", f"«{w.name}» не отвечает: {w.error}."


def _alarm(db: Session, w: Watch) -> None:
    from .notices import add as add_notice

    title, text = _trouble(w)
    w.state, w.since = "bad", w.first_fail or utcnow()
    w.task_id = _task(db, w, title)
    ev = WatchEvent(watch_id=w.id, kind="down", at=w.since, text=w.error or "")
    db.add(ev)
    db.flush()
    tail = " Задача — в «Моём дне»." if w.task_id else ""
    add_notice(db, "watch", text + tail, task_id=w.task_id, now=bool((w.opts or {}).get("night")), key=f"watch:{ev.id}")


def _recover(db: Session, w: Watch) -> None:
    from .notices import add as add_notice

    now = utcnow()
    ev = db.scalar(select(WatchEvent).where(WatchEvent.watch_id == w.id, WatchEvent.kind == "down",
                                            WatchEvent.ended_at.is_(None)).order_by(WatchEvent.id.desc()).limit(1))
    since = w.since or now
    took = ago_ru((now - since).total_seconds())
    if w.kind == "disk":
        note = f"Место на диске есть: занято {(w.value or {}).get('pct', '?')} %"
    elif w.kind == "units":
        note = f"Все программы на сервере запущены (стояли {took})"
    else:
        note = f"«{w.name}» снова работает, не отвечал {took}"
    _close_task(db, w.task_id, note)
    first = db.scalar(select(Notice).where(Notice.key == f"watch:{ev.id}")) if ev is not None else None
    if ev is not None:
        ev.ended_at = now
    if first is not None and first.sent_at is None:  # ждало утра, а беда уже прошла — одно сообщение вместо двух
        first.text, first.task_id = f"{note}. Было с {_local(db, since)} до {_local(db, now)}, делать ничего не нужно.", None
    else:
        add_notice(db, "watch", note + ".", now=bool((w.opts or {}).get("night")))
    w.state, w.since, w.task_id = "ok", None, None


def _cert(db: Session, w: Watch) -> None:
    from .notices import add as add_notice

    days = cert_days(w)
    want = w.kind == "site" and (w.opts or {}).get("cert", True) and days is not None and days < CERT_DAYS
    if want and not w.cert_warned:
        till = w.cert_until.strftime("%d.%m.%Y")
        left = f"через {days} {R.days_word(days)}" if days > 0 else "сегодня" if days == 0 else "уже истёк"
        w.cert_warned = True
        w.cert_task_id = _task(db, w, f"Продлить сертификат «{w.name}» — до {till}")
        db.add(WatchEvent(watch_id=w.id, kind="cert", at=utcnow(), text=f"сертификат до {till}"))
        add_notice(db, "watch", f"Сертификат «{w.name}» кончается {left}, {till}. После этого браузеры перестанут открывать сайт.",
                   task_id=w.cert_task_id)
    elif not want and w.cert_warned:
        if days is not None:
            _close_task(db, w.cert_task_id, f"Сертификат продлён до {w.cert_until.strftime('%d.%m.%Y')}")
        w.cert_warned, w.cert_task_id = False, None


def cert_days(w: Watch) -> int | None:
    return (w.cert_until - utcnow()).days if w.cert_until is not None else None


def apply(db: Session, w: Watch, r: Result) -> None:
    """Записать итог одной проверки: тревога, восстановление, сертификат."""
    now = utcnow()
    w.checked_at = now
    if r.value is not None:
        w.value = r.value
    if r.cert_until is not None:
        w.cert_until = r.cert_until
    if r.ok:
        w.error, w.fails, w.first_fail, w.fail_at = None, 0, None, None
        if w.state == "bad":
            _recover(db, w)
        w.state = "ok"
        _cert(db, w)
    else:
        w.error = (r.error or "не отвечает")[:300]
        if w.fails == 0:
            w.first_fail = now
        if w.fails == 0 or w.fail_at is None or (now - w.fail_at).total_seconds() >= FAIL_GAP:
            w.fails, w.fail_at = w.fails + 1, now
        if w.state != "bad" and w.fails >= (1 if w.kind == "disk" else FAILS):
            _alarm(db, w)
    db.flush()


def _due(w: Watch) -> bool:
    if not w.enabled or (w.paused_until is not None and w.paused_until > utcnow()):
        return False
    return w.kind != "units" or bool((w.opts or {}).get("units"))


def tick(SM, only: int | None = None) -> dict:
    """Проверить всё, за чем следим (или одно). Сеть — вне открытой транзакции, итоги — одной записью."""
    with SM() as db:
        q = select(Watch).order_by(Watch.id)
        jobs = [(w.id, _spec(w)) for w in db.scalars(q if only is None else q.where(Watch.id == only)) if only is not None or _due(w)]
    if not jobs:
        return {"checked": 0, "failed": 0}
    with ThreadPoolExecutor(min(8, len(jobs))) as ex:
        res = dict(zip([i for i, _ in jobs], ex.map(run_check, [s for _, s in jobs])))
    away = {i for i, s in jobs if s[0] in ADDR and not res[i].ok}
    skip = away if away and _transport is None and not B.allow_local() and not online() else set()
    if skip:
        log.warning("watch: no internet on this server, %s failures ignored", len(skip))
    with SM() as db:
        for i, _ in jobs:
            w = db.get(Watch, i)
            if w is not None and i not in skip:
                apply(db, w, res[i])
        db.execute(delete(WatchEvent).where(WatchEvent.at < utcnow() - timedelta(days=KEEP_EVENTS_DAYS),
                                            (WatchEvent.kind == "cert") | WatchEvent.ended_at.is_not(None)))
        db.commit()
    if skip and only is not None:
        raise S.ServiceError("У сервера сейчас нет интернета — проверить нельзя")
    return {"checked": len(jobs), "failed": sum(1 for i, _ in jobs if not res[i].ok)}


# ---------------- действия человека ----------------

def startup(SM, db_path: str) -> None:
    """Строки «Место на диске» и «Программы на сервере» есть всегда: их не добавляют и не удаляют, а выключают."""
    here = str(Path(db_path).resolve().parent) if db_path != ":memory:" else str(Path.cwd())
    with SM() as db:
        ensure_own(db, here)
        db.commit()


def ensure_own(db: Session, here: str | None = None) -> None:
    have = {w.kind: w for w in db.scalars(select(Watch).where(Watch.kind.in_(("disk", "units"))))}
    if "disk" not in have:
        db.add(Watch(kind="disk", name="Место на диске", target=here or str(Path.cwd()), opts={"warn": DISK_WARN}))
    elif here and have["disk"].target != here:
        have["disk"].target = here
    if "units" not in have and units_available():
        db.add(Watch(kind="units", name="Программы на сервере", target="systemd", opts={"units": []}))
    db.flush()


def get(db: Session, wid: int) -> Watch:
    w = db.get(Watch, wid)
    if w is None:
        raise S.NotFound("Такого адреса нет: его удалили")
    return w


def _flag(v, what: str) -> bool:
    if not isinstance(v, bool):
        raise S.ServiceError(f"{what}: да или нет")
    return v


def _set(w: Watch, name=None, word=None, cert=None, task=None, night=None, warn=None, units=None, enabled=None) -> None:
    o = dict(w.opts or {})
    if name is not None and w.kind in ADDR:
        n = str(name).strip()
        if not 1 <= len(n) <= 80:
            raise S.ServiceError("Название — от 1 до 80 знаков")
        w.name = n
    if word is not None:
        s = str(word).strip()
        if len(s) > 100:
            raise S.ServiceError("Слово на странице — до 100 знаков")
        o["word"] = s or None
    for k, v, ru in (("cert", cert, "Напоминать о сертификате"), ("task", task, "Ставить задачу"), ("night", night, "Писать в тихие часы")):
        if v is not None:
            o[k] = _flag(v, ru)
    if warn is not None:
        if isinstance(warn, bool) or not isinstance(warn, int) or not 50 <= warn <= 99:
            raise S.ServiceError("Предупреждать о месте — от 50 до 99 %")
        o["warn"] = warn
    if units is not None:
        if w.kind != "units" or not isinstance(units, list) or len(units) > 40:
            raise S.ServiceError("Программы — список до 40 строк")
        out = []
        for x in units:
            u, n = (str(x.get("u") or ""), str(x.get("n") or "").strip()) if isinstance(x, dict) else ("", "")
            if not _UNIT_RE.fullmatch(u):
                raise S.ServiceError("Программа названа с ошибкой")
            out.append({"u": u, "n": (n or u.removesuffix(".service"))[:80]})
        o["units"] = out
    if enabled is not None:
        w.enabled = _flag(enabled, "Следить")
    w.opts = o


def _calm(db: Session, w: Watch, note: str) -> None:
    """Проверяем уже не то или больше не следим: открытая поломка и её задача закрываются без сообщения."""
    if w.state == "bad":
        _close_task(db, w.task_id, note)
        for ev in db.scalars(select(WatchEvent).where(WatchEvent.watch_id == w.id, WatchEvent.ended_at.is_(None),
                                                      WatchEvent.kind == "down")):
            ev.ended_at = utcnow()
            db.execute(delete(Notice).where(Notice.key == f"watch:{ev.id}", Notice.sent_at.is_(None)))
    _close_task(db, w.cert_task_id, note)
    w.state = w.error = w.since = w.first_fail = w.fail_at = w.task_id = w.cert_task_id = w.cert_until = w.value = None
    w.fails, w.cert_warned, w.checked_at = 0, False, None


def create(db: Session, kind: str, name: str, target: str, word: str | None = None, cert: bool = True, task: bool = True,
           night: bool = False) -> Watch:
    if kind not in ADDR:
        raise S.ServiceError("Что проверять: сайт или порт сервера")
    if len(list(db.scalars(select(Watch.id)))) >= MAX_WATCHES:
        raise S.ServiceError(f"Больше {MAX_WATCHES} адресов не добавить")
    t = clean_target(kind, target)
    if db.scalar(select(Watch.id).where(Watch.kind == kind, Watch.target == t)):
        raise S.ServiceError("За этим адресом уже следим")
    w = Watch(kind=kind, name="", target=t, opts={})
    _set(w, name=(name or "").strip() or short_target(t)[:80], word=word, cert=cert, task=task, night=night)
    db.add(w)
    db.flush()
    db.add(WatchEvent(watch_id=w.id, kind="start", at=utcnow(), text="начали следить"))
    db.flush()
    return w


def update(db: Session, wid: int, name=None, target=None, kind=None, word=None, cert=None, task=None, night=None, warn=None,
           units=None, enabled=None) -> Watch:
    w = get(db, wid)
    if w.kind in ADDR and (target is not None or kind is not None):
        k = kind or w.kind
        if k not in ADDR:
            raise S.ServiceError("Что проверять: сайт или порт сервера")
        t = clean_target(k, target if target is not None else w.target)
        if (k, t) != (w.kind, w.target):
            if db.scalar(select(Watch.id).where(Watch.kind == k, Watch.target == t, Watch.id != w.id)):
                raise S.ServiceError("За этим адресом уже следим")
            _calm(db, w, "Адрес поменяли, следим за новым")
            w.kind, w.target = k, t
    _set(w, name, word, cert, task, night, warn, units, enabled)
    if enabled is False:
        _calm(db, w, "Больше не следим")
    if enabled is True or enabled is False:
        w.paused_until = None
    if w.kind == "units" and not w.opts.get("units"):
        _calm(db, w, "Программы для слежения не выбраны")
    if cert is False:
        _cert(db, w)
    db.flush()
    return w


def remove(db: Session, wid: int) -> None:
    w = get(db, wid)
    if w.kind not in ADDR:
        raise S.ServiceError("Эту строку не удаляют — её можно выключить")
    _calm(db, w, "Больше не следим")
    db.execute(delete(WatchEvent).where(WatchEvent.watch_id == w.id))
    db.delete(w)
    db.flush()


def pause(db: Session, wid: int, hours: int) -> Watch:
    """0 — снять паузу."""
    w = get(db, wid)
    if isinstance(hours, bool) or not isinstance(hours, int) or not 0 <= hours <= 168:
        raise S.ServiceError("Пауза — от 1 часа до 7 дней")
    w.paused_until = utcnow() + timedelta(hours=hours) if hours else None
    db.flush()
    return w


def check_now(SM, wid: int, gap: float | None = None) -> dict:
    gap = CHECK_GAP if gap is None else gap
    with SM() as db:
        w = get(db, wid)
        if w.kind == "units" and not (w.opts or {}).get("units"):
            raise S.ServiceError("Сначала выберите программы")
        if not w.enabled:
            raise S.ServiceError("Слежение выключено")
        if w.checked_at and not B.allow_local() and (utcnow() - w.checked_at).total_seconds() < gap:
            raise S.ServiceError("Только что проверяли — подождите пару секунд")
    tick(SM, wid)
    with SM() as db:
        return card(db, get(db, wid))


# ---------------- для интерфейса ----------------

def short_target(t: str) -> str:
    return re.sub(r"^https?://", "", t).rstrip("/")


def _iso(v: datetime | None) -> str | None:
    return v.isoformat(timespec="seconds") + "Z" if v else None


def hours(w: Watch, events: list[WatchEvent], now: datetime) -> list[int | None]:
    """Последние 24 часа по часу: 1 — работало, 0 — был сбой, None — ещё не следили."""
    out: list[int | None] = []
    for k in range(24):
        a, b = now - timedelta(hours=24 - k), now - timedelta(hours=23 - k)
        if w.checked_at is None or b <= w.created_at:
            out.append(None)
        else:
            out.append(0 if any(e.kind == "down" and e.at < b and (e.ended_at is None or e.ended_at > a) for e in events) else 1)
    return out


def view_state(w: Watch) -> str:
    if not w.enabled or (w.kind == "units" and not (w.opts or {}).get("units")):
        return "off"
    if w.paused_until is not None and w.paused_until > utcnow():
        return "paused"
    if w.state == "bad":
        return "bad"
    if w.checked_at is None:
        return "new"
    return "trying" if w.fails else "cert" if w.cert_warned else "ok"


def brief(w: Watch, events: list[WatchEvent], now: datetime) -> dict:
    o = w.opts or {}
    return {"id": w.id, "kind": w.kind, "name": w.name, "target": w.target if w.kind in ADDR else None,
            "short": short_target(w.target) if w.kind in ADDR else None, "state": view_state(w), "error": w.error,
            "since": _iso(w.since), "checked_at": _iso(w.checked_at), "paused_until": _iso(w.paused_until),
            "enabled": w.enabled, "word": o.get("word"), "cert": o.get("cert", True), "task": o.get("task", True),
            "night": o.get("night", False), "warn": o.get("warn", DISK_WARN), "units": o.get("units") or [], "value": w.value,
            "cert_until": w.cert_until.date().isoformat() if w.cert_until and w.kind == "site" else None,
            "cert_days": cert_days(w) if w.kind == "site" else None, "hours": hours(w, events, now)}


def overview(db: Session) -> dict:
    now = utcnow()
    ws = list(db.scalars(select(Watch).order_by(Watch.id)))
    evs: dict[int, list[WatchEvent]] = {}
    for e in db.scalars(select(WatchEvent).where(WatchEvent.kind == "down", (WatchEvent.ended_at.is_(None)) |
                                                 (WatchEvent.ended_at > now - timedelta(hours=25)))):
        evs.setdefault(e.watch_id, []).append(e)
    order = {"bad": 0, "trying": 1, "cert": 2}
    items = [brief(w, evs.get(w.id, []), now) for w in ws]
    items.sort(key=lambda x: (x["kind"] not in ADDR, order.get(x["state"], 3) if x["kind"] in ADDR else 0, x["id"]))
    return {"items": items, "every": EVERY_MIN, "bad": sum(1 for x in items if x["state"] == "bad")}


def bad_count(db: Session) -> int:
    return sum(1 for w in db.scalars(select(Watch).where(Watch.state == "bad")) if view_state(w) == "bad")


def card(db: Session, w: Watch) -> dict:
    now = utcnow()
    evs = list(db.scalars(select(WatchEvent).where(WatchEvent.watch_id == w.id).order_by(WatchEvent.at.desc(), WatchEvent.id.desc())
                          .limit(60)))
    tasks = [t for t in (db.get(Task, i) for i in (w.task_id, w.cert_task_id) if i) if t is not None and t.state != ARCHIVED]
    return {**brief(w, evs, now),
            "tasks": [{"id": t.id, "title": t.title, "done": t.state == DONE} for t in tasks],
            "events": [{"id": e.id, "kind": e.kind, "at": _iso(e.at), "ended_at": _iso(e.ended_at), "text": e.text,
                        "took": ago_ru((e.ended_at - e.at).total_seconds()) if e.ended_at else None} for e in evs[:20]]}
