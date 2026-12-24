"""Балансы сервисов (1.8.0): реестр «Балансы», подключения aitunnel / kie / elysiumai / свой сервис / вручную.

Раз в час Task Hub сам спрашивает сервисы. Баланс ниже порога (суммой или «хватит на ≈ N дней») — задача «Пополнить …»
на сегодня и сообщение в Telegram, одна на срабатывание. Баланс снова выше порога — задача закрывается сама с
«Пополнено: было → стало». Закрыта руками раньше — новой нет, пока баланс не поднимется выше порога и снова не упадёт.
3 неудачи проверки подряд — одно сообщение. Ключи — только в service_source, зашифрованные (secretbox); ни в реестре,
ни в журнале, ни в MCP их нет. Значения реестра Task Hub пишет «тихо», вне действий: ежечасная проверка не засоряет
историю записи и откат."""
from __future__ import annotations

import ipaddress
import logging
import os
import re
import socket
from datetime import datetime, timedelta
from urllib.parse import urlsplit

import httpx
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from . import registries as R
from . import secretbox
from . import services as S
from .models import ARCHIVED, DONE, BalanceReading, RegField, Record, Registry, ServiceSource, Task, utcnow

log = logging.getLogger("taskhub.balances")

SYSTEM_KEY = "balances"
REG_NAME = "Балансы"
STATE_OK, STATE_LOW, STATE_ERR, STATE_NOKEY, STATE_STALE = ("в норме", "ниже порога", "ошибка проверки", "нет ключа",
                                                            "давно не обновляли")
# (ключ, название, тип, в таблице, opts)
FIELDS = [
    ("name", "Сервис", "text", True, {}),
    ("balance", "Баланс", "number", True, {}),
    ("unit", "Единица", "text", True, {}),
    ("threshold", "Порог", "number", True, {}),
    ("days_threshold", "Порог, дней", "number", False, {}),
    ("days_left", "Хватит на, дней", "number", True, {}),
    ("budget", "Бюджет ключа", "number", False, {}),
    ("checked", "Проверено", "text", False, {}),
    ("state", "Состояние", "status", True, {"values": [{"v": STATE_OK, "c": "teal"}, {"v": STATE_LOW, "c": "amber"},
                                                        {"v": STATE_ERR, "c": "red"}, {"v": STATE_NOKEY, "c": "gray"},
                                                        {"v": STATE_STALE, "c": "gray"}]}),
    ("topup", "Где пополнить", "url", False, {}),
]
SYS_KEYS = tuple(k for k, *_ in FIELDS)

PROVIDERS = {
    "aitunnel": {"ru": "AITUNNEL", "url": "https://api.aitunnel.ru/v1/aitunnel/balance", "unit": "₽",
                 "topup": "https://aitunnel.ru/"},
    "kie": {"ru": "KIE", "url": "https://api.kie.ai/api/v1/chat/credit", "unit": "кредиты", "topup": "https://kie.ai/"},
    "elysium": {"ru": "ElysiumAI", "url": "https://elysiumai.net/v1/balance", "unit": "$",
                "topup": "https://elysiumai.net/"},
    "custom": {"ru": "Свой сервис", "unit": ""},
    "manual": {"ru": "Вручную", "unit": "₽"},
}
API = ("aitunnel", "kie", "elysium", "custom")
KIE_CODES = {401: "ключ не подошёл (401)", 402: "на счёте не осталось кредитов (402)",
             429: "сервис просит проверять реже (429)", 455: "у сервиса технические работы (455)",
             500: "сервис временно не отвечает (500)"}
KIE_USD = 200  # кредитов за $1 — неофициально (сторонний источник), только подсказка «≈ $»
FAILS_NOTIFY = 3
STALE_DAYS = 30
RATE_DAYS = 14
KEEP_DAYS = 90
CHECK_GAP = 30  # секунд между «Проверить сейчас» одного сервиса
MAX_BODY = 1_000_000
_HEADER_RE = re.compile(r"[A-Za-z0-9-]{1,60}")
_PATH_RE = re.compile(r"[A-Za-z0-9_\-]+(\.[A-Za-z0-9_\-]+){0,9}")

# для тестов: подмена транспорта и разрешения имён
_transport: httpx.BaseTransport | None = None
_resolve = socket.getaddrinfo


class BalanceError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


# ---------------- реестр ----------------

def find_registry(db: Session) -> Registry | None:
    for r in db.scalars(select(Registry).order_by(Registry.id)):
        if (r.opts or {}).get("system") == SYSTEM_KEY:
            return r
    return None


def ensure_registry(db: Session, who: S.Who) -> Registry:
    r = find_registry(db)
    if r is not None:
        have = {(f.opts or {}).get("sys") for f in R.fields_of(db, r.id)}
        missing = [x for x in FIELDS if x[0] not in have]
        if missing:  # поле удалили руками — вернуть (без него порог или баланс негде показать)
            names = {f.name.lower() for f in R.fields_of(db, r.id)}
            with S._act(db, who, "balances.fields", f"Вернул поля реестра «{r.name}»"):
                pos = len(names) + 1
                for k, name, kind, in_table, opts in missing:
                    nm = name if name.lower() not in names else f"{name} (Task Hub)"
                    R._new_field(db, r, {"name": nm, "kind": kind, "in_table": in_table, "opts": {**opts, "sys": k}}, pos)
                    pos += 1
        return r
    taken = {x.name.lower() for x in db.scalars(select(Registry))}
    name = REG_NAME if REG_NAME.lower() not in taken else "Балансы сервисов"
    return R.create_registry(db, who, name, [{"name": n, "kind": kd, "in_table": it, "opts": {**o, "sys": k}}
                                             for k, n, kd, it, o in FIELDS], icon="card", opts={"system": SYSTEM_KEY})


def fmap(db: Session, reg_id: int) -> dict[str, RegField]:
    return {(f.opts or {}).get("sys"): f for f in R.fields_of(db, reg_id) if (f.opts or {}).get("sys") in SYS_KEYS}


def is_balance_record(db: Session, rec: Record) -> bool:
    r = db.get(Registry, rec.registry_id)
    return r is not None and (r.opts or {}).get("system") == SYSTEM_KEY


def _get(rec: Record, fm: dict, k: str):
    f = fm.get(k)
    return (rec.data or {}).get(str(f.id)) if f else None


def _put(rec: Record, fm: dict, values: dict) -> None:
    """Тихая запись значений (вне действия): ежечасная проверка не попадает в историю записи."""
    d = dict(rec.data or {})
    for k, v in values.items():
        f = fm.get(k)
        if f is None:
            continue
        if v in (None, ""):
            d.pop(str(f.id), None)
        else:
            d[str(f.id)] = v
    if d != (rec.data or {}):
        rec.data = d


def _num(v) -> float | None:
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        try:
            return float(v.replace(" ", "").replace(",", "."))
        except ValueError:
            return None
    return None


def fmt(v: float | None) -> str:
    if v is None:
        return "—"
    s = f"{v:,.2f}".replace(",", " ").replace(".", ",")
    return s[:-3] if s.endswith(",00") else s


def _unit(rec: Record, fm: dict, src: ServiceSource | None) -> str:
    u = _get(rec, fm, "unit")
    if u:
        return str(u)
    return PROVIDERS.get(src.provider if src else "manual", {}).get("unit", "")


def _local_now(db: Session) -> datetime:
    return datetime.now(S.tzinfo(db))


def _stamp(db: Session) -> str:
    return _local_now(db).strftime("%d.%m.%Y %H:%M")


# ---------------- запрос к сервису ----------------

def allow_local() -> bool:
    return os.environ.get("TASKHUB_BALANCE_ALLOW_LOCAL") == "1"


def check_url(url: str) -> str:
    """Адрес «своего сервиса»: только https, без логина в адресе, не на внутренние адреса (иначе ключ можно увести
    на сам сервер — к Гермесу или к Task Hub). Проверяет и то, во что разрешается имя."""
    url = (url or "").strip()
    if not url:
        raise BalanceError("Укажите адрес проверки баланса")
    if len(url) > 500 or any(c in url for c in "\r\n\t "):
        raise BalanceError("Адрес проверки — одна строка без пробелов, до 500 знаков")
    p = urlsplit(url)
    local_ok = allow_local()
    if p.scheme != "https" and not (local_ok and p.scheme == "http"):
        raise BalanceError("Адрес проверки должен начинаться с https://")
    if p.username or p.password or not p.hostname:
        raise BalanceError("Адрес проверки — без логина и пароля, с именем сервера")
    try:
        infos = _resolve(p.hostname, p.port or (443 if p.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except OSError:
        raise BalanceError(f"Имя «{p.hostname}» не находится") from None
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        if local_ok and ip.is_loopback:
            continue
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            raise BalanceError("Адрес проверки ведёт во внутреннюю сеть — так нельзя")
    return url


def _dig(j, path: str):
    cur = j
    for part in path.split("."):
        if isinstance(cur, list) and part.isdigit():
            i = int(part)
            cur = cur[i] if i < len(cur) else None
        elif isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
    return cur


def parse(provider: str, j, path: str | None = None) -> tuple[float, float | None]:
    """Баланс и бюджет ключа (только у aitunnel) из ответа сервиса."""
    if not isinstance(j, (dict, list)):
        raise BalanceError("ответ сервиса не похож на баланс")
    budget = None
    if provider == "aitunnel":
        value = _num(j.get("balance")) if isinstance(j, dict) else None
        budget = _num(j.get("budget")) if isinstance(j, dict) else None
        field = "balance"
    elif provider == "kie":
        code = j.get("code") if isinstance(j, dict) else None
        if code != 200:
            raise BalanceError(KIE_CODES.get(code, f"сервис ответил кодом {code}"))
        value, field = _num(j.get("data")), "data"
    elif provider == "elysium":
        value = _num(j.get("balance")) if isinstance(j, dict) else None
        if value is None and isinstance(j, dict) and isinstance(j.get("data"), dict):
            value = _num(j["data"].get("balance"))
        field = "balance"
    else:
        field = path or "balance"
        value = _num(_dig(j, field))
    if value is None:
        raise BalanceError(f"в ответе нет числа в поле «{field}»")
    return value, budget


def spec_of(src: ServiceSource) -> dict:
    if src.provider == "custom":
        return {"provider": "custom", "url": src.url or "", "header": src.header or "Authorization",
                "prefix": "Bearer " if src.prefix is None else src.prefix, "path": src.path or "balance"}
    return {"provider": src.provider, "url": PROVIDERS[src.provider]["url"], "header": "Authorization",
            "prefix": "Bearer ", "path": None}


def fetch(spec: dict, key: str) -> tuple[float, float | None]:
    """Один запрос к сервису. Ни ключ, ни тело ответа в текст ошибки не попадают. Перенаправления не выполняются:
    иначе заголовок с ключом ушёл бы по чужому адресу."""
    url = check_url(spec["url"]) if spec["provider"] == "custom" else spec["url"]
    headers = {"Accept": "application/json", "User-Agent": "TaskHub-balance/1.8",
               spec["header"]: f"{spec['prefix']}{key}"}
    try:
        with httpx.Client(timeout=httpx.Timeout(15.0), follow_redirects=False, trust_env=False,
                          transport=_transport) as c:
            r = c.get(url, headers=headers)
    except httpx.HTTPError:
        raise BalanceError("нет связи с сервисом") from None
    code = r.status_code
    if 300 <= code < 400:
        raise BalanceError(f"сервис перенаправляет ({code}) — проверьте адрес проверки")
    if code in (401, 403):
        raise BalanceError(f"ключ не подошёл ({code})")
    if code == 402:
        raise BalanceError("на счёте не осталось денег (402)")
    if code == 404:
        raise BalanceError("адрес проверки не найден (404)")
    if code == 429:
        raise BalanceError("сервис просит проверять реже (429)")
    if code >= 500:
        raise BalanceError(f"сервис временно не отвечает ({code})")
    if code != 200:
        raise BalanceError(f"сервис ответил {code}")
    if len(r.content) > MAX_BODY:
        raise BalanceError("ответ сервиса слишком большой")
    try:
        j = r.json()
    except ValueError:
        raise BalanceError("ответ сервиса — не JSON") from None
    return parse(spec["provider"], j, spec.get("path"))


# ---------------- расчёт и пороги ----------------

def days_left(points: list[tuple[datetime, float]], current: float) -> int | None:
    """Хватит на ≈ N дней по среднему расходу за окно; пополнения (рост) в расход не идут. Нужен хотя бы день истории."""
    if len(points) < 2:
        return None
    pts = sorted(points)
    span = (pts[-1][0] - pts[0][0]).total_seconds() / 86400
    if span < 1:
        return None
    spend = sum(max(0.0, a[1] - b[1]) for a, b in zip(pts, pts[1:]))
    if spend <= 0:
        return None
    return max(0, int(current / (spend / span))) if current > 0 else 0


def _days_word(n: float) -> str:
    return R.days_word(int(n))


def evaluate(db: Session, rec: Record, fm: dict, src: ServiceSource | None) -> str:
    """Пороги по текущему балансу записи: задача и сообщение на срабатывание, автозакрытие при восстановлении."""
    from .notices import add as add_notice

    value = _num(_get(rec, fm, "balance"))
    if value is None:
        return "none"
    thr = _num(_get(rec, fm, "threshold"))
    dthr = _num(_get(rec, fm, "days_threshold"))
    days = _num(_get(rec, fm, "days_left"))
    unit = _unit(rec, fm, src)
    name = R.rec_title(R.fields_of(db, rec.registry_id), rec)
    below_sum = thr is not None and value < thr
    below_days = dthr is not None and days is not None and days < dthr
    m = dict(rec.meta or {})
    u = f" {unit}" if unit else ""
    out = "same"
    if below_sum or below_days:
        if not m.get("alert"):
            reason = (f"баланс {fmt(value)}{u}, порог {fmt(thr)}{u}" if below_sum else
                      f"хватит на ≈ {int(days)} {_days_word(days)}, порог {fmt(dthr)} {_days_word(dthr)}")
            db.flush()  # тихие значения — до действия, иначе попадут в группу «Создал задачу»
            t = S.create_task(db, S.SYSTEM, f"Пополнить «{name}» — {reason}", day=S.today(db), estimate_min=10,
                              tag="баланс")
            add_notice(db, "balance", f"Баланс «{name}»: {reason}. Задача «Пополнить» — в «Моём дне».", task_id=t.id)
            m.update(alert=True, alert_task_id=t.id, alert_from=value)
            out = "alert"
        state = STATE_LOW
    else:
        if m.get("alert"):
            tid = m.get("alert_task_id")
            t = db.get(Task, tid) if tid else None
            was = _num(m.get("alert_from"))
            note = (f"Пополнено: {fmt(was)} → {fmt(value)}{u}" if was is not None and value > was
                    else f"Баланс снова выше порога: {fmt(value)}{u}")
            if t is not None and t.state not in (DONE, ARCHIVED):
                db.flush()
                with S._act(db, S.SYSTEM, "balances.topped_up", f"{note} — «{name}»"):
                    S.add_comment(db, S.SYSTEM, t.id, note)
                    S.complete_task(db, S.SYSTEM, t.id, force=True)
            for k in ("alert", "alert_task_id", "alert_from"):
                m.pop(k, None)
            m["topped_up"] = note
            out = "recovered"
        state = STATE_OK
    _put(rec, fm, {"state": state})
    if m != (rec.meta or {}):
        rec.meta = m
    db.flush()
    return out


def _reading(db: Session, rec_id: int, value: float) -> list[tuple[datetime, float]]:
    now = utcnow()
    db.add(BalanceReading(record_id=rec_id, at=now, value=value))
    db.execute(delete(BalanceReading).where(BalanceReading.record_id == rec_id,
                                            BalanceReading.at < now - timedelta(days=KEEP_DAYS)))
    db.flush()
    since = now - timedelta(days=RATE_DAYS)
    return [(x.at, x.value) for x in db.scalars(select(BalanceReading).where(
        BalanceReading.record_id == rec_id, BalanceReading.at >= since).order_by(BalanceReading.at))]


def apply_success(db: Session, rec_id: int, value: float, budget: float | None) -> str:
    rec = db.get(Record, rec_id)
    src = db.get(ServiceSource, rec_id)
    if rec is None or not is_balance_record(db, rec):
        return "gone"
    fm = fmap(db, rec.registry_id)
    pts = _reading(db, rec_id, value)
    _put(rec, fm, {"balance": round(value, 2), "budget": round(budget, 2) if budget is not None else None,
                   "days_left": days_left(pts, value), "checked": _stamp(db)})
    if not _get(rec, fm, "unit"):
        _put(rec, fm, {"unit": _unit(rec, fm, src)})
    if src is not None:
        src.checked_at = src.ok_at = utcnow()
        src.error, src.fails = None, 0
    return evaluate(db, rec, fm, src)


def apply_failure(db: Session, rec_id: int, message: str) -> bool:
    """Неудача проверки. Возвращает True, если отправлено сообщение (ровно на 3-й неудаче подряд)."""
    from .notices import add as add_notice

    rec = db.get(Record, rec_id)
    src = db.get(ServiceSource, rec_id)
    if rec is None or src is None:
        return False
    fm = fmap(db, rec.registry_id)
    src.checked_at, src.error = utcnow(), message[:200]
    src.fails = (src.fails or 0) + 1
    _put(rec, fm, {"state": STATE_ERR})
    db.flush()
    if src.fails == FAILS_NOTIFY:
        name = R.rec_title(R.fields_of(db, rec.registry_id), rec)
        add_notice(db, "balance", f"Не могу проверить баланс «{name}»: {message}. Ключ и подключение — "
                                  "«Настройки → Ключи сервисов».")
        return True
    return False


def on_record_saved(db: Session, rec: Record, before: dict | None) -> None:
    """Правка записи «Балансов» руками или Гермесом: баланс «вручную» — показание и «Проверено»; изменили баланс или
    порог — пересчитать пороги."""
    if not is_balance_record(db, rec):
        return
    fm = fmap(db, rec.registry_id)
    src = db.get(ServiceSource, rec.id)
    before = before or {}

    def changed(k: str) -> bool:
        f = fm.get(k)
        return f is not None and (before.get(str(f.id)) != (rec.data or {}).get(str(f.id)))

    manual = src is None or src.provider == "manual"
    if manual and changed("balance"):
        v = _num(_get(rec, fm, "balance"))
        if v is not None:
            pts = _reading(db, rec.id, v)
            _put(rec, fm, {"days_left": days_left(pts, v), "checked": _stamp(db)})
            m = dict(rec.meta or {})
            m["manual_at"] = utcnow().isoformat(timespec="seconds")
            rec.meta = m
    if changed("balance") or changed("threshold") or changed("days_threshold"):
        evaluate(db, rec, fm, src)


# ---------------- подключения (только интерфейс, не MCP) ----------------

def _clean_key(key: str) -> str:
    k = (key or "").strip()
    if not 8 <= len(k) <= 500:
        raise S.ServiceError("Ключ — от 8 до 500 знаков")
    if any(ord(c) < 33 or ord(c) == 127 for c in k):
        raise S.ServiceError("Ключ — одна строка без пробелов")
    return k


def _set_source(src: ServiceSource, provider: str, url, header, prefix, path) -> None:
    if provider not in PROVIDERS:
        raise S.ServiceError("Подключение: " + ", ".join(PROVIDERS))
    src.provider = provider
    if provider != "custom":
        src.url = src.header = src.prefix = src.path = None
        return
    if url is not None:
        try:
            src.url = check_url(url)
        except BalanceError as e:
            raise S.ServiceError(e.message) from None
    if not src.url:
        raise S.ServiceError("Укажите адрес проверки баланса")
    if header is not None:
        h = (header or "").strip() or "Authorization"
        if not _HEADER_RE.fullmatch(h):
            raise S.ServiceError("Заголовок — латинские буквы, цифры и дефис")
        src.header = h
    if prefix is not None:
        if len(prefix) > 40 or any(ord(c) < 32 for c in prefix):
            raise S.ServiceError("«Перед ключом» — до 40 знаков, одной строкой")
        src.prefix = prefix
    if path is not None:
        pth = (path or "").strip() or "balance"
        if not _PATH_RE.fullmatch(pth):
            raise S.ServiceError("Поле ответа — имена через точку: balance или data.balance")
        src.path = pth


def _store_key(src: ServiceSource, key: str) -> None:
    k = _clean_key(key)
    try:
        src.key_enc = secretbox.seal(src.record_id, k)
    except secretbox.SecretError as e:
        raise S.ServiceError(str(e)) from None
    src.key_hint, src.key_set_at = k[-4:], utcnow()
    src.fails, src.error = 0, None


def balance_record(db: Session, rec_id: int) -> Record:
    rec = R.get_record(db, rec_id)
    if not is_balance_record(db, rec):
        raise S.ServiceError("Это не запись реестра «Балансы»")
    return rec


def create_service(db: Session, who: S.Who, name: str, provider: str = "aitunnel", key: str | None = None,
                   url: str | None = None, header: str | None = None, prefix: str | None = None,
                   path: str | None = None, unit: str | None = None, threshold=None, days_threshold=None,
                   topup: str | None = None, balance=None) -> Record:
    if provider not in PROVIDERS:
        raise S.ServiceError("Подключение: " + ", ".join(PROVIDERS))
    if key and provider == "manual":
        raise S.ServiceError("У «вручную» ключа нет")
    probe = ServiceSource(record_id=0)
    _set_source(probe, provider, url, header, prefix, path)  # ошибки адреса — до создания записи
    if key:
        _clean_key(key)
        if not secretbox.available():
            raise S.ServiceError("На этом Task Hub не задан ключ шифрования (TASKHUB_SECRET_KEY) — ключи сервисов "
                                 "хранить нельзя")
    reg = ensure_registry(db, who)
    fm = fmap(db, reg.id)
    p = PROVIDERS[provider]
    vals = {"name": (name or "").strip() or p["ru"], "unit": (unit or "").strip() or p.get("unit") or None,
            "threshold": threshold, "days_threshold": days_threshold, "topup": (topup or "").strip() or p.get("topup"),
            "state": STATE_OK if provider == "manual" else STATE_NOKEY}
    if provider == "manual" and balance not in (None, ""):
        vals["balance"] = balance
    values = {fm[k].id: v for k, v in vals.items() if k in fm and v not in (None, "")}
    rec = R.create_record(db, who, reg.id, values, summary=f"Добавил сервис «{vals['name']}» в «{reg.name}»")
    src = ServiceSource(record_id=rec.id, fails=0)
    _set_source(src, provider, url, header, prefix, path)
    db.add(src)
    if key:
        _store_key(src, key)
    db.flush()  # баланс «вручную» уже учла правка записи (registries._after_save)
    return rec


def update_source(db: Session, who: S.Who, rec_id: int, provider: str | None = None, key: str | None = None,
                  url: str | None = None, header: str | None = None, prefix: str | None = None,
                  path: str | None = None) -> Record:
    rec = balance_record(db, rec_id)
    src = db.get(ServiceSource, rec.id)
    if src is None:
        src = ServiceSource(record_id=rec.id, provider="manual", fails=0)
        db.add(src)
    new = provider or src.provider
    if new != src.provider or url is not None or header is not None or prefix is not None or path is not None:
        _set_source(src, new, url, header, prefix, path)
        src.fails, src.error = 0, None
    if new == "manual":
        src.key_enc = src.key_hint = src.key_set_at = None
    elif key:
        _store_key(src, key)
    fm = fmap(db, rec.registry_id)
    if new != "manual" and not src.key_enc:
        _put(rec, fm, {"state": STATE_NOKEY})
    db.flush()
    return rec


def clear_key(db: Session, who: S.Who, rec_id: int) -> Record:
    rec = balance_record(db, rec_id)
    src = db.get(ServiceSource, rec.id)
    if src is not None:
        src.key_enc = src.key_hint = src.key_set_at = None
        if src.provider != "manual":
            _put(rec, fmap(db, rec.registry_id), {"state": STATE_NOKEY})
    db.flush()
    return rec


def _job(db: Session, rec: Record, src: ServiceSource | None) -> tuple[dict, str] | str | None:
    """Что проверить: (spec, ключ) | текст ошибки | None (проверять нечего)."""
    if src is None or src.provider not in API or not src.key_enc:
        return None
    try:
        return spec_of(src), secretbox.unseal(rec.id, src.key_enc)
    except secretbox.SecretError as e:
        return str(e)


def check_now(SM, rec_id: int) -> dict:
    """«Проверить сейчас»: запрос к сервису вне открытой транзакции базы."""
    with SM() as db:
        rec = balance_record(db, rec_id)
        src = db.get(ServiceSource, rec.id)
        gap = 0 if allow_local() else CHECK_GAP  # в сценариях браузера проверки идут подряд
        if src is not None and src.checked_at and (utcnow() - src.checked_at).total_seconds() < gap:
            raise S.ServiceError(f"Проверяли меньше {CHECK_GAP} секунд назад — подождите немного")
        job = _job(db, rec, src)
        if job is None:
            raise S.ServiceError("Проверять нечего: у сервиса «вручную» или не задан ключ")
    result: tuple | str
    if isinstance(job, str):
        result = job
    else:
        try:
            result = fetch(*job)
        except BalanceError as e:
            result = e.message
    with SM() as db:
        if isinstance(result, str):
            apply_failure(db, rec_id, result)
        else:
            apply_success(db, rec_id, *result)
        db.commit()
        return service_dict(db, db.get(Record, rec_id))


def tick(SM) -> dict:
    """Раз в час: проверить все подключённые сервисы; «вручную» без обновления 30 дней — «давно не обновляли»."""
    jobs: list[tuple[int, object]] = []
    with SM() as db:
        reg = find_registry(db)
        if reg is None:
            return {"checked": 0, "failed": 0}
        fm = fmap(db, reg.id)
        for rec in db.scalars(select(Record).where(Record.registry_id == reg.id)):
            src = db.get(ServiceSource, rec.id)
            if src is None or src.provider == "manual":
                at = (rec.meta or {}).get("manual_at") or (rec.created_at.isoformat() if rec.created_at else None)
                if at and utcnow() - datetime.fromisoformat(at) > timedelta(days=STALE_DAYS):
                    _put(rec, fm, {"state": STATE_STALE})
                continue
            job = _job(db, rec, src)
            if job is None:
                _put(rec, fm, {"state": STATE_NOKEY})
            else:
                jobs.append((rec.id, job))
        db.commit()
    done = {"checked": 0, "failed": 0}
    for rec_id, job in jobs:
        if isinstance(job, str):
            result: tuple | str = job
        else:
            try:
                result = fetch(*job)
            except BalanceError as e:
                result = e.message
            except Exception:  # чужой сервис не должен ронять проверку остальных
                log.exception("balance fetch")
                result = "непредвиденная ошибка проверки"
        try:
            with SM() as db:
                if isinstance(result, str):
                    apply_failure(db, rec_id, result)
                    done["failed"] += 1
                else:
                    apply_success(db, rec_id, *result)
                    done["checked"] += 1
                db.commit()
        except Exception:
            log.exception("balance apply")
    return done


# ---------------- для интерфейса ----------------

def service_dict(db: Session, rec: Record) -> dict:
    fm = fmap(db, rec.registry_id)
    src = db.get(ServiceSource, rec.id)
    prov = src.provider if src else "manual"
    bal = _num(_get(rec, fm, "balance"))
    approx = f"≈ ${fmt(bal / KIE_USD)}" if prov == "kie" and bal is not None else None

    def iso(v):
        return v.isoformat(timespec="seconds") + "Z" if v else None

    return {"record_id": rec.id, "name": R.rec_title(R.fields_of(db, rec.registry_id), rec), "provider": prov,
            "provider_ru": PROVIDERS[prov]["ru"], "url": src.url if src and prov == "custom" else None,
            "header": (src.header or "Authorization") if src and prov == "custom" else None,
            "prefix": ("Bearer " if src.prefix is None else src.prefix) if src and prov == "custom" else None,
            "path": (src.path or "balance") if src and prov == "custom" else None,
            "key_set": bool(src and src.key_enc), "key_hint": src.key_hint if src and src.key_enc else None,
            "key_set_at": iso(src.key_set_at) if src else None, "checked_at": iso(src.checked_at) if src else None,
            "ok_at": iso(src.ok_at) if src else None, "error": src.error if src else None,
            "fails": src.fails if src else 0, "balance": bal, "unit": _unit(rec, fm, src),
            "budget": _num(_get(rec, fm, "budget")), "threshold": _num(_get(rec, fm, "threshold")),
            "days_threshold": _num(_get(rec, fm, "days_threshold")), "days_left": _num(_get(rec, fm, "days_left")),
            "checked": _get(rec, fm, "checked"), "state": _get(rec, fm, "state"), "topup": _get(rec, fm, "topup"),
            "approx": approx, "alert_task_id": (rec.meta or {}).get("alert_task_id")}


def readings(db: Session, rec_id: int, limit: int = 12) -> list[dict]:
    rows = db.scalars(select(BalanceReading).where(BalanceReading.record_id == rec_id)
                      .order_by(BalanceReading.at.desc()).limit(limit))
    return [{"at": x.at.isoformat(timespec="seconds") + "Z", "value": x.value} for x in rows]


def overview(db: Session) -> dict:
    reg = find_registry(db)
    items = []
    if reg is not None:
        for rec in db.scalars(select(Record).where(Record.registry_id == reg.id).order_by(Record.pos, Record.id)):
            items.append(service_dict(db, rec))
    return {"available": secretbox.available(), "registry_id": reg.id if reg else None,
            "providers": [{"key": k, "ru": v["ru"], "unit": v.get("unit", ""), "topup": v.get("topup")}
                          for k, v in PROVIDERS.items()], "items": items}
