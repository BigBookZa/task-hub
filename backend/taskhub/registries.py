"""Свои реестры: поля, записи, фильтры, сводка, импорт, «Оплачено» и напоминания (этап 3).

Как и задачи, всё меняется только здесь и внутри action(...): у каждой правки есть автор, источник и «Откатить».
Значения записи — JSON {id поля: значение}; его всегда заменяют новым словарём (не правят на месте), иначе
SQLAlchemy не увидит изменения.
"""
from __future__ import annotations

import calendar
import csv
import io
import re
from datetime import date, datetime, timedelta

from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from . import services as S
from .models import DONE, FIELD_KINDS, Chain, Change, RegField, Record, Registry, RegView, Task, utcnow

KIND_RU = {"text": "Текст", "number": "Число", "money": "Деньги", "date": "Дата", "reminder": "Дата с напоминанием",
           "status": "Список-статус", "flag": "Флажок", "url": "Ссылка (URL)", "ref": "Ссылка на запись",
           "tasklink": "Ссылка на задачу или цепочку"}
COLORS = ("gray", "teal", "amber", "red", "blue", "violet")
REPEATS = {"none": "без повтора", "week": "каждую неделю", "month": "каждый месяц", "quarter": "каждый квартал",
           "year": "каждый год"}
PERIOD_RU = {"none": "разово", "week": "неделя", "month": "месяц", "quarter": "квартал", "year": "год"}
PER_MONTH = {"week": 52 / 12, "month": 1.0, "quarter": 1 / 3, "year": 1 / 12, "none": 0.0}
# смена типа поля с данными — только на совместимый
COMPAT = {"text": {"status", "url"}, "status": {"text"}, "url": {"text"}, "number": {"money"}, "money": {"number"},
          "date": {"reminder"}, "reminder": {"date"}}
SECRET_RE = re.compile(r"парол|токен|ключ|секрет|pin-?код|cvv|2fa|password|passwd|token|secret|api.?key", re.I)
ICONS = ("table", "users", "globe", "card", "phone", "box")
MAX_RECORDS_IMPORT = 20000


def secret_warning(name: str) -> str | None:
    if SECRET_RE.search(name or ""):
        return (f"Поле «{name}» похоже на секрет. Храните его в менеджере паролей, а здесь только ссылку на запись: "
                "реестр видит Гермес.")
    return None


# ---------------- доступ ----------------

def get_registry(db: Session, rid: int) -> Registry:
    return S._get(db, Registry, rid, "Реестр")


def get_field(db: Session, fid: int) -> RegField:
    return S._get(db, RegField, fid, "Поле")


def get_record(db: Session, rec_id: int) -> Record:
    return S._get(db, Record, rec_id, "Запись")


def fields_of(db: Session, rid: int) -> list[RegField]:
    return list(db.scalars(select(RegField).where(RegField.registry_id == rid).order_by(RegField.pos, RegField.id)))


def find_registry(db: Session, key) -> Registry:
    """Реестр по id или названию (без учёта регистра)."""
    if isinstance(key, int) or (isinstance(key, str) and key.isdigit()):
        return get_registry(db, int(key))
    name = str(key or "").strip().lower()
    for r in db.scalars(select(Registry)):
        if r.name.lower() == name:
            return r
    raise S.NotFound(f"Реестр «{key}» не найден")


def resolve_field(fields: list[RegField], key) -> RegField:
    if isinstance(key, int) or (isinstance(key, str) and key.isdigit()):
        for f in fields:
            if f.id == int(key):
                return f
    name = str(key or "").strip().lower()
    for f in fields:
        if f.name.lower() == name:
            return f
    raise S.ServiceError(f"Нет поля «{key}». Поля: {', '.join(f.name for f in fields)}")


def title_field(fields: list[RegField]) -> RegField | None:
    return fields[0] if fields else None


def rec_title(fields: list[RegField], rec: Record) -> str:
    tf = title_field(fields)
    v = (rec.data or {}).get(str(tf.id)) if tf else None
    return show(tf, v) if tf and v not in (None, "") else f"Запись {rec.id}"


def default_remind(db: Session, f: RegField) -> int:
    """За сколько дней до платежа ставить задачу и напоминать: своё у поля, иначе «Настройки → Напоминания»."""
    r = (f.opts or {}).get("remind")
    return int(r) if r is not None else int(S.get_settings(db)["pay_remind_days"])


def pay_fields(fields: list[RegField]) -> tuple[RegField | None, RegField | None]:
    money = next((f for f in fields if f.kind == "money"), None)
    rem = next((f for f in fields if f.kind == "reminder"), None)
    return money, rem


# ---------------- значения ----------------

def money_str(v) -> str:
    if v in (None, ""):
        return ""
    n = float(v)
    s = f"{n:,.2f}".rstrip("0").rstrip(".") if n != int(n) else f"{int(n):,}"
    return s.replace(",", "\u00a0") + "\u00a0₽"


def show(f: RegField, v) -> str:
    """Значение для текста: дайджест, Гермес, название записи."""
    if v in (None, ""):
        return ""
    if f.kind == "money":
        return money_str(v)
    if f.kind == "number":
        return f"{v:g}" if isinstance(v, float) else str(v)
    if f.kind == "date":
        return _ru_date(v)
    if f.kind == "reminder":
        return _ru_date(v.get("date")) if isinstance(v, dict) else ""
    if f.kind == "flag":
        return "да" if v else "нет"
    if f.kind == "tasklink" and isinstance(v, dict):
        return f"задача {v['task']}" if v.get("task") else f"цепочка {v.get('chain')}"
    return str(v)


def _ru_date(iso: str | None) -> str:
    if not iso:
        return ""
    return f"{iso[8:10]}.{iso[5:7]}"


def _num(v):
    if isinstance(v, bool):
        raise ValueError
    if isinstance(v, (int, float)):
        return v
    s = str(v).replace("\u00a0", "").replace(" ", "").replace("₽", "").replace("руб.", "").replace("руб", "")
    s = s.replace(",", ".").strip()
    if not s:
        return None
    n = float(s)
    return int(n) if n == int(n) else n


def _date_iso(v, today: date | None = None) -> str | None:
    if v in (None, ""):
        return None
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    s = str(v).strip()
    try:
        return date.fromisoformat(s[:10]).isoformat()
    except ValueError:
        pass
    m = re.fullmatch(r"(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?", s)
    if not m:
        raise ValueError
    d, mo = int(m.group(1)), int(m.group(2))
    y = int(m.group(3)) if m.group(3) else (today or date.today()).year
    if m.group(3) and len(m.group(3)) == 2:
        y += 2000
    out = date(y, mo, d)
    if not m.group(3) and today and out < today - timedelta(days=180):
        out = date(y + 1, mo, d)
    return out.isoformat()


def _flag(v) -> bool:
    if isinstance(v, bool):
        return v
    s = str(v).strip().lower()
    if s in ("1", "да", "yes", "true", "+", "y", "д", "on", "✓", "x"):
        return True
    if s in ("0", "нет", "no", "false", "-", "n", "н", "off", ""):
        return False
    raise ValueError


def coerce(db: Session, f: RegField, v, current=None):
    """Значение для поля f или ServiceError с понятным текстом. None — пусто."""
    if v is None or (isinstance(v, str) and not v.strip() and f.kind != "reminder"):
        return None
    try:
        if f.kind == "text":
            return str(v).strip()[:1000]
        if f.kind == "url":
            s = str(v).strip()[:500]
            if " " in s:
                raise ValueError
            if re.match(r"^[a-z][a-z0-9+.-]*:(?!\d)", s, re.I) and not re.match(r"^https?://", s, re.I):
                raise ValueError  # только http(s): javascript:, file:, data: в ссылку не попадут
            if not re.match(r"^https?://", s, re.I):
                # без схемы: «site.ru/path» — ссылка, «name@mail.ru» и «просто текст» — нет
                if "@" in s.split("/")[0] or "." not in s.split("/")[0]:
                    raise ValueError
                s = "https://" + s
            return s
        if f.kind in ("number", "money"):
            return _num(v)
        if f.kind == "date":
            return _date_iso(v, S.today(db))
        if f.kind == "flag":
            return _flag(v)
        if f.kind == "status":
            s = str(v).strip()
            for o in (f.opts or {}).get("values", []):
                if o["v"].lower() == s.lower():
                    return o["v"]
            vals = ", ".join(o["v"] for o in (f.opts or {}).get("values", []))
            raise S.ServiceError(f"В поле «{f.name}» нет значения «{s}». Можно: {vals}")
        if f.kind == "reminder":
            base = dict(current) if isinstance(current, dict) else {
                "date": None, "repeat": (f.opts or {}).get("repeat", "month"), "remind": default_remind(db, f),
                "task": True}
            if isinstance(v, dict):
                if "date" in v:
                    base["date"] = _date_iso(v["date"], S.today(db))
                if "repeat" in v:
                    if v["repeat"] not in REPEATS:
                        raise S.ServiceError(f"Повтор: {', '.join(REPEATS)}")
                    base["repeat"] = v["repeat"]
                if "remind" in v:
                    r = int(v["remind"])
                    if not 0 <= r <= 60:
                        raise S.ServiceError("«Задача и напоминание за» — от 0 до 60 дней")
                    base["remind"] = r
                if "task" in v:
                    base["task"] = bool(v["task"])
            else:
                base["date"] = _date_iso(v, S.today(db))
            return base
        if f.kind == "ref":
            target = (f.opts or {}).get("registry_id")
            if isinstance(v, dict):
                v = v.get("id")
            if isinstance(v, int) or (isinstance(v, str) and v.isdigit() and target is None):
                rec = db.get(Record, int(v))
                if rec is None or rec.registry_id != target:
                    raise S.ServiceError(f"В поле «{f.name}» — запись не из нужного реестра")
                return rec.id
            rec = find_by_title(db, target, str(v))
            if rec is None:
                reg = db.get(Registry, target)
                raise S.ServiceError(f"В реестре «{reg.name if reg else '?'}» нет записи «{v}»")
            return rec.id
        if f.kind == "tasklink":
            if isinstance(v, dict) and (v.get("task") or v.get("chain")):
                if v.get("task"):
                    S.get_task(db, int(v["task"]))
                    return {"task": int(v["task"])}
                S._get(db, Chain, int(v["chain"]), "Цепочка")
                return {"chain": int(v["chain"])}
            if isinstance(v, int):
                S.get_task(db, v)
                return {"task": v}
            name = str(v).strip().lower()
            ch = next((c for c in db.scalars(select(Chain)) if c.name.lower() == name), None)
            if ch:
                return {"chain": ch.id}
            raise S.ServiceError(f"Нет цепочки «{v}»")
    except S.ServiceError:
        raise
    except (ValueError, TypeError, OverflowError) as e:
        what = {"number": "число", "money": "сумма", "date": "дата (24.12.2026)", "reminder": "дата (24.12.2026)",
                "flag": "да или нет", "url": "ссылка (https://…)"}.get(f.kind, "значение")
        raise S.ServiceError(f"В поле «{f.name}» ожидается {what}, а не «{v}»") from e
    raise S.ServiceError(f"Неизвестный тип поля {f.kind}")


def find_by_title(db: Session, rid: int | None, text: str) -> Record | None:
    if rid is None:
        return None
    fields = fields_of(db, rid)
    tf = title_field(fields)
    if tf is None:
        return None
    key, want = str(tf.id), text.strip().lower()
    for rec in db.scalars(select(Record).where(Record.registry_id == rid)):
        v = (rec.data or {}).get(key)
        if v is not None and str(v).strip().lower() == want:
            return rec
    return None


# ---------------- сериализация ----------------

def field_dict(f: RegField) -> dict:
    return {"id": f.id, "name": f.name, "kind": f.kind, "kind_ru": KIND_RU[f.kind], "pos": f.pos,
            "required": f.required, "unique": f.unique, "in_table": f.in_table, "opts": f.opts or {},
            "warning": secret_warning(f.name)}


def view_dict(v: RegView) -> dict:
    return {"id": v.id, "name": v.name, "filters": v.filters or [], "pos": v.pos}


def reg_brief(db: Session, r: Registry) -> dict:
    n = db.scalar(select(func.count()).select_from(Record).where(Record.registry_id == r.id)) or 0
    return {"id": r.id, "name": r.name, "icon": r.icon, "count": n, "pos": r.pos}


def reg_dict(db: Session, r: Registry) -> dict:
    fields = fields_of(db, r.id)
    money, rem = pay_fields(fields)
    incoming = [f for f in db.scalars(select(RegField).where(RegField.kind == "ref"))
                if (f.opts or {}).get("registry_id") == r.id]
    names = {x.id: x.name for x in db.scalars(select(Registry))}
    views = list(db.scalars(select(RegView).where(RegView.registry_id == r.id).order_by(RegView.pos, RegView.id)))
    return {**reg_brief(db, r), "opts": r.opts or {}, "fields": [field_dict(f) for f in fields],
            "views": [view_dict(v) for v in views],
            "pay": {"money": money.id if money else None, "reminder": rem.id,
                    "remind_default": default_remind(db, rem)} if rem else None,
            "incoming": [{"field_id": f.id, "registry_id": f.registry_id, "registry": names.get(f.registry_id, "?"),
                          "name": f.name} for f in incoming],
            "board_field": _board_field(r, fields)}


def _board_field(r: Registry, fields: list[RegField]) -> int | None:
    want = ((r.opts or {}).get("board") or {}).get("field_id")
    st = [f for f in fields if f.kind == "status"]
    if any(f.id == want for f in st):
        return want
    # по умолчанию — поле «Статус», если оно есть, иначе первый список
    named = [f for f in st if f.name.strip().lower() == "статус"]
    return (named or st)[0].id if st else None


def rec_dict(rec: Record, fields: list[RegField]) -> dict:
    m = rec.meta or {}
    return {"id": rec.id, "registry_id": rec.registry_id, "data": rec.data or {}, "title": rec_title(fields, rec),
            "created_at": S._dt(rec.created_at), "updated_at": S._dt(rec.updated_at),
            "pay_task_id": m.get("pay_task_id")}


def values_by_name(fields: list[RegField], rec: Record, db: Session | None = None) -> dict:
    """Значения записи по названиям полей — так их видит Гермес."""
    out: dict = {"id": rec.id}
    for f in fields:
        v = (rec.data or {}).get(str(f.id))
        if v in (None, ""):
            continue
        if f.kind == "ref" and db is not None:
            t = db.get(Record, v)
            out[f.name] = rec_title(fields_of(db, t.registry_id), t) if t else v
        elif f.kind == "reminder" and isinstance(v, dict):
            out[f.name] = {"дата": v.get("date"), "повтор": REPEATS.get(v.get("repeat"), v.get("repeat")),
                           "напомнить_за_дней": v.get("remind")}
        else:
            out[f.name] = v
    return out


# ---------------- реестры ----------------

def _clean_name(name: str, what: str = "Название") -> str:
    s = (name or "").strip()
    if not s:
        raise S.ServiceError(f"{what} не может быть пустым")
    return s[:100]


def create_registry(db: Session, who: S.Who, name: str, fields: list[dict] | None = None, icon: str = "table",
                    opts: dict | None = None) -> Registry:
    name = _clean_name(name, "Название реестра")
    if any(r.name.lower() == name.lower() for r in db.scalars(select(Registry))):
        raise S.ServiceError(f"Реестр «{name}» уже есть")
    fields = fields or [{"name": "Название", "kind": "text"}]
    with S._act(db, who, "registries.create", f"Создал реестр «{name}»"):
        pos = (db.scalar(select(func.max(Registry.pos))) or 0) + 1
        r = Registry(name=name, icon=icon if icon in ICONS else "table", pos=pos, opts=dict(opts or {}))
        db.add(r)
        db.flush()
        for k, fd in enumerate(fields):
            _new_field(db, r, fd, k)
    return r


def _new_field(db: Session, r: Registry, fd: dict, pos: float) -> RegField:
    name = _clean_name(fd.get("name", ""), "Название поля")
    kind = fd.get("kind", "text")
    if kind not in FIELD_KINDS:
        raise S.ServiceError(f"Тип поля: {', '.join(FIELD_KINDS)}")
    if any(f.name.lower() == name.lower() for f in fields_of(db, r.id)):
        raise S.ServiceError(f"Поле «{name}» уже есть")
    f = RegField(registry_id=r.id, name=name, kind=kind, pos=pos, required=bool(fd.get("required")),
                 unique=bool(fd.get("unique")), in_table=fd.get("in_table", True) is not False,
                 opts=_clean_opts(db, kind, fd.get("opts") or {}))
    db.add(f)
    db.flush()
    return f


def _clean_opts(db: Session, kind: str, opts: dict) -> dict:
    out: dict = {}
    if kind == "status":
        vals, seen = [], set()
        for k, o in enumerate(opts.get("values") or []):
            v = (o.get("v") if isinstance(o, dict) else str(o)).strip()
            if not v or v.lower() in seen:
                continue
            seen.add(v.lower())
            c = o.get("c") if isinstance(o, dict) else None
            vals.append({"v": v[:40], "c": c if c in COLORS else COLORS[(k + 1) % len(COLORS)]})
        out["values"] = vals
    elif kind == "ref":
        rid = opts.get("registry_id")
        if rid is None or db.get(Registry, rid) is None:
            raise S.ServiceError("Для ссылки на запись выберите реестр")
        out["registry_id"] = rid
    elif kind == "reminder":
        if opts.get("remind") is not None:
            r = int(opts["remind"])
            if not 0 <= r <= 60:
                raise S.ServiceError("«Задача и напоминание за» — от 0 до 60 дней")
            out["remind"] = r
        rep = opts.get("repeat", "month")
        if rep not in REPEATS:
            raise S.ServiceError(f"Повтор: {', '.join(REPEATS)}")
        out["repeat"] = rep
    elif kind == "date" and opts.get("auto") in ("created", "updated"):
        out["auto"] = opts["auto"]
    if opts.get("sub") and kind in ("text", "url"):
        out["sub"] = True
    if isinstance(opts.get("sys"), str) and re.fullmatch(r"[a-z_]{1,20}", opts["sys"]):
        out["sys"] = opts["sys"]  # поле баланса в «Оплатах», которое заполняет Task Hub
    return out


def update_registry(db: Session, who: S.Who, rid: int, name: str | None = None, icon: str | None = None,
                    opts: dict | None = None) -> Registry:
    r = get_registry(db, rid)
    with S._act(db, who, "registries.update", f"Изменил реестр «{r.name}»"):
        if name is not None:
            name = _clean_name(name, "Название реестра")
            if any(x.id != r.id and x.name.lower() == name.lower() for x in db.scalars(select(Registry))):
                raise S.ServiceError(f"Реестр «{name}» уже есть")
            r.name = name
        if icon is not None and icon in ICONS:
            r.icon = icon
        if opts is not None:
            r.opts = {**(r.opts or {}), **opts}
    return r


def delete_registry(db: Session, who: S.Who, rid: int) -> None:
    r = get_registry(db, rid)
    with S._act(db, who, "registries.delete", f"Удалил реестр «{r.name}»"):
        for f in db.scalars(select(RegField).where(RegField.kind == "ref")):
            if (f.opts or {}).get("registry_id") == rid and f.registry_id != rid:
                _drop_field(db, f)
        for rec in db.scalars(select(Record).where(Record.registry_id == rid)):
            db.delete(rec)
        for v in db.scalars(select(RegView).where(RegView.registry_id == rid)):
            db.delete(v)
        from .kb import drop_links_of

        drop_links_of(db, "registry", rid)
        db.flush()
        for f in fields_of(db, rid):
            db.delete(f)
        db.flush()
        db.delete(r)


# ---------------- поля ----------------

def add_field(db: Session, who: S.Who, rid: int, name: str, kind: str = "text", opts: dict | None = None,
              required: bool = False, unique: bool = False, in_table: bool = True) -> RegField:
    r = get_registry(db, rid)
    with S._act(db, who, "registries.add_field", f"Добавил поле «{name}» в «{r.name}»"):
        pos = max((f.pos for f in fields_of(db, rid)), default=-1) + 1
        return _new_field(db, r, {"name": name, "kind": kind, "opts": opts or {}, "required": required,
                                  "unique": unique, "in_table": in_table}, pos)


def kind_preview(db: Session, fid: int, kind: str) -> dict:
    """Сколько значений переживёт смену типа."""
    f = get_field(db, fid)
    if kind == f.kind:
        return {"ok": 0, "bad": 0, "examples": []}
    if kind not in COMPAT.get(f.kind, set()):
        raise S.ServiceError(f"«{KIND_RU[f.kind]}» нельзя превратить в «{KIND_RU.get(kind, kind)}»")
    ok, bad, ex = 0, 0, []
    probe = RegField(name=f.name, kind=kind, opts=_kind_opts(db, f, kind))
    for rec in db.scalars(select(Record).where(Record.registry_id == f.registry_id)):
        v = (rec.data or {}).get(str(f.id))
        if v in (None, ""):
            continue
        try:
            coerce(db, probe, _plain(f, v))
            ok += 1
        except S.ServiceError:
            bad += 1
            if len(ex) < 5:
                ex.append(str(_plain(f, v)))
    return {"ok": ok, "bad": bad, "examples": ex}


def _plain(f: RegField, v):
    if f.kind == "reminder" and isinstance(v, dict):
        return v.get("date")
    return v


def _kind_opts(db: Session, f: RegField, kind: str) -> dict:
    """Настройки нового типа: из списка — все встреченные значения текста."""
    if kind == "status":
        seen: list[str] = []
        for rec in db.scalars(select(Record).where(Record.registry_id == f.registry_id)):
            v = (rec.data or {}).get(str(f.id))
            if v not in (None, "") and str(v).strip() and str(v).strip().lower() not in [x.lower() for x in seen]:
                seen.append(str(v).strip()[:40])
        return {"values": [{"v": v, "c": COLORS[(k + 1) % len(COLORS)]} for k, v in enumerate(seen[:30])]}
    if kind == "reminder":
        return {"repeat": "month"}
    return {}


def update_field(db: Session, who: S.Who, fid: int, name: str | None = None, kind: str | None = None,
                 opts: dict | None = None, required: bool | None = None, unique: bool | None = None,
                 in_table: bool | None = None) -> RegField:
    f = get_field(db, fid)
    with S._act(db, who, "registries.update_field", f"Изменил поле «{f.name}»"):
        if name is not None:
            name = _clean_name(name, "Название поля")
            if any(x.id != f.id and x.name.lower() == name.lower() for x in fields_of(db, f.registry_id)):
                raise S.ServiceError(f"Поле «{name}» уже есть")
            f.name = name
        if kind is not None and kind != f.kind:
            if kind not in COMPAT.get(f.kind, set()):
                raise S.ServiceError(f"«{KIND_RU[f.kind]}» нельзя превратить в «{KIND_RU.get(kind, kind)}»")
            new_opts = _kind_opts(db, f, kind)
            probe = RegField(name=f.name, kind=kind, opts=new_opts)
            key = str(f.id)
            for rec in db.scalars(select(Record).where(Record.registry_id == f.registry_id)):
                v = (rec.data or {}).get(key)
                if v in (None, ""):
                    continue
                try:
                    nv = coerce(db, probe, _plain(f, v))
                except S.ServiceError:
                    nv = None  # не распознано — пусто; откат вернёт
                d = dict(rec.data)
                if nv is None:
                    d.pop(key, None)
                else:
                    d[key] = nv
                rec.data = d
            f.kind, f.opts = kind, new_opts
        if opts is not None:
            f.opts = _clean_opts(db, f.kind, {**(f.opts or {}), **opts})
        if required is not None:
            f.required = bool(required)
        if unique is not None:
            if unique:
                _check_unique_all(db, f)
            f.unique = bool(unique)
        if in_table is not None:
            f.in_table = bool(in_table)
    return f


def _check_unique_all(db: Session, f: RegField) -> None:
    seen: set = set()
    for rec in db.scalars(select(Record).where(Record.registry_id == f.registry_id)):
        v = (rec.data or {}).get(str(f.id))
        if v in (None, ""):
            continue
        k = str(v).strip().lower()
        if k in seen:
            raise S.ServiceError(f"В поле «{f.name}» уже есть повторы («{v}») — уникальным его не сделать")
        seen.add(k)


def _drop_field(db: Session, f: RegField) -> None:
    key = str(f.id)
    for rec in db.scalars(select(Record).where(Record.registry_id == f.registry_id)):
        if key in (rec.data or {}):
            d = dict(rec.data)
            d.pop(key)
            rec.data = d
    db.flush()
    db.delete(f)


def delete_field(db: Session, who: S.Who, fid: int) -> None:
    f = get_field(db, fid)
    fields = fields_of(db, f.registry_id)
    if len(fields) == 1:
        raise S.ServiceError("У реестра должно остаться хотя бы одно поле")
    with S._act(db, who, "registries.delete_field", f"Удалил поле «{f.name}»"):
        _drop_field(db, f)


def reorder_fields(db: Session, who: S.Who, rid: int, ids: list[int]) -> None:
    fields = {f.id: f for f in fields_of(db, rid)}
    if sorted(ids) != sorted(fields):
        raise S.ServiceError("Нужен полный список полей реестра")
    with S._act(db, who, "registries.reorder_fields", "Изменил порядок полей"):
        for k, i in enumerate(ids):
            fields[i].pos = float(k)


# ---------------- записи ----------------

def _apply(db: Session, fields: list[RegField], data: dict, values: dict, rec_id: int | None) -> dict:
    out = dict(data)
    for key, v in (values or {}).items():
        f = resolve_field(fields, key)
        if (f.opts or {}).get("auto"):
            continue
        nv = coerce(db, f, v, out.get(str(f.id)))
        if nv is None:
            out.pop(str(f.id), None)
        else:
            out[str(f.id)] = nv
    for f in fields:
        if f.required and out.get(str(f.id)) in (None, "") and not (f.opts or {}).get("auto"):
            first = ((f.opts or {}).get("values") or [{}])[0].get("v")
            if rec_id is None and f.kind == "status" and first and str(f.id) not in {str(resolve_field(fields, k).id) for k in (values or {})}:
                # новая запись без статуса — первое значение списка («подготовка»): вставленный список логинов заводится
                out[str(f.id)] = first
                continue
            raise S.ServiceError(f"Поле «{f.name}» обязательное")
    return out


def _check_unique(db: Session, rid: int, fields: list[RegField], data: dict, rec_id: int | None) -> None:
    uniq = [f for f in fields if f.unique and data.get(str(f.id)) not in (None, "")]
    if not uniq:
        return
    for rec in db.scalars(select(Record).where(Record.registry_id == rid)):
        if rec.id == rec_id:
            continue
        for f in uniq:
            a, b = (rec.data or {}).get(str(f.id)), data[str(f.id)]
            if a is not None and str(a).strip().lower() == str(b).strip().lower():
                raise S.ServiceError(f"Запись с полем «{f.name}» = «{b}» уже есть", record_id=rec.id)


def _auto(fields: list[RegField], data: dict, today_iso: str, created: bool) -> dict:
    out = dict(data)
    for f in fields:
        a = (f.opts or {}).get("auto")
        if a == "updated" or (a == "created" and created):
            out[str(f.id)] = today_iso
    return out


def create_record(db: Session, who: S.Who, rid: int, values: dict | None = None, summary: str | None = None) -> Record:
    r = get_registry(db, rid)
    fields = fields_of(db, rid)
    data = _apply(db, fields, {}, values or {}, None)
    _check_unique(db, rid, fields, data, None)
    data = _auto(fields, data, S.today(db).isoformat(), True)
    tmp = Record(registry_id=rid, data=data)
    title = rec_title(fields, tmp)
    with S._act(db, who, "registries.create_record", summary or f"Добавил «{title}» в «{r.name}»"):
        pos = (db.scalar(select(func.max(Record.pos)).where(Record.registry_id == rid)) or 0) + 1
        rec = Record(registry_id=rid, data=data, meta={}, pos=pos)
        db.add(rec)
        db.flush()
    _after_save(db, rec, {})
    return rec


def _diff_summary(fields: list[RegField], before: dict, after: dict, title: str) -> str:
    changed = [f for f in fields if before.get(str(f.id)) != after.get(str(f.id))]
    if len(changed) == 1:
        f = changed[0]
        v = show(f, after.get(str(f.id)))
        if f.kind == "ref" and after.get(str(f.id)):
            v = f"запись {after[str(f.id)]}"
        return f"«{title}»: {f.name.lower()} — {v or 'пусто'}" if v else f"«{title}»: убрал {f.name.lower()}"
    return f"Изменил «{title}»: {', '.join(f.name.lower() for f in changed[:4])}"


def update_record(db: Session, who: S.Who, rec_id: int, values: dict, summary: str | None = None) -> Record:
    rec = get_record(db, rec_id)
    fields = fields_of(db, rec.registry_id)
    data = _apply(db, fields, rec.data or {}, values, rec.id)
    _check_unique(db, rec.registry_id, fields, data, rec.id)
    if data == (rec.data or {}):
        return rec
    data = _auto(fields, data, S.today(db).isoformat(), False)
    title = rec_title(fields, rec)
    before = dict(rec.data or {})
    with S._act(db, who, "registries.update_record", summary or _diff_summary(fields, rec.data or {}, data, title)):
        rec.data = data
        rec.updated_at = utcnow()
    _after_save(db, rec, before)
    return rec


def _after_save(db: Session, rec: Record, before: dict | None) -> None:
    r = db.get(Registry, rec.registry_id)
    if r is not None and (r.opts or {}).get("system") == "payments":
        from .balances import on_record_saved

        on_record_saved(db, rec, before)


def bulk_update(db: Session, who: S.Who, rid: int, ids: list[int], values: dict) -> int:
    r = get_registry(db, rid)
    fields = fields_of(db, rid)
    recs = [get_record(db, i) for i in ids]
    if any(x.registry_id != rid for x in recs):
        raise S.ServiceError("Записи из другого реестра")
    names = ", ".join(resolve_field(fields, k).name.lower() for k in values)
    befores = {}
    with S._act(db, who, "registries.bulk_update", f"Изменил {len(recs)} записей в «{r.name}»: {names}"):
        for rec in recs:
            data = _apply(db, fields, rec.data or {}, values, rec.id)
            _check_unique(db, rid, fields, data, rec.id)
            if data != (rec.data or {}):
                befores[rec.id] = dict(rec.data or {})
                rec.data = _auto(fields, data, S.today(db).isoformat(), False)
                rec.updated_at = utcnow()
    for rec in recs:
        if rec.id in befores:
            _after_save(db, rec, befores[rec.id])
    return len(recs)


def delete_records(db: Session, who: S.Who, ids: list[int]) -> int:
    recs = [get_record(db, i) for i in ids]
    if not recs:
        return 0
    fields = fields_of(db, recs[0].registry_id)
    what = f"«{rec_title(fields, recs[0])}»" if len(recs) == 1 else f"{len(recs)} записей"
    reg = get_registry(db, recs[0].registry_id)
    with S._act(db, who, "registries.delete_records", f"Удалил {what} из «{reg.name}»"):
        for f in db.scalars(select(RegField).where(RegField.kind == "ref")):
            if (f.opts or {}).get("registry_id") != reg.id:
                continue
            gone = {x.id for x in recs}
            for src in db.scalars(select(Record).where(Record.registry_id == f.registry_id)):
                if (src.data or {}).get(str(f.id)) in gone:
                    d = dict(src.data)
                    d.pop(str(f.id))
                    src.data = d
        for rec in recs:
            db.delete(rec)
    return len(recs)


# ---------------- «Оплачено» ----------------

def add_months(d: date, n: int) -> date:
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def next_date(d: date, repeat: str) -> date | None:
    if repeat == "week":
        return d + timedelta(days=7)
    if repeat == "month":
        return add_months(d, 1)
    if repeat == "quarter":
        return add_months(d, 3)
    if repeat == "year":
        return add_months(d, 12)
    return None


def mark_paid(db: Session, who: S.Who, rec_id: int, field: int | str | None = None, from_task: bool = False) -> Record:
    rec = get_record(db, rec_id)
    fields = fields_of(db, rec.registry_id)
    money, rem = pay_fields(fields)
    if field is not None:
        rem = resolve_field(fields, field)
    if rem is None or rem.kind != "reminder":
        raise S.ServiceError("У записи нет поля «дата с напоминанием» — «Оплачено» негде отметить")
    v = dict((rec.data or {}).get(str(rem.id)) or {"date": None, "repeat": (rem.opts or {}).get("repeat", "month"),
                                                     "remind": default_remind(db, rem), "task": True})
    cur = date.fromisoformat(v["date"]) if v.get("date") else S.today(db)
    nxt = next_date(cur, v.get("repeat", "month"))
    v["date"] = nxt.isoformat() if nxt else None
    title = rec_title(fields, rec)
    amount = money_str((rec.data or {}).get(str(money.id))) if money else ""
    nxt_s = f", следующий {_ru_date(v['date'])}" if v["date"] else ""
    with S._act(db, who, "registries.mark_paid", f"Оплачено: «{title}»{' — ' + amount if amount else ''}{nxt_s}",
                detail=amount or None):
        d = dict(rec.data or {})
        d[str(rem.id)] = v
        rec.data = d
        rec.updated_at = utcnow()
        m = dict(rec.meta or {})
        tid = m.pop("pay_task_id", None)
        m.pop("pay_task_for", None)
        m.pop("notified", None)
        m.pop("notified_pre", None)
        rec.meta = m
        if tid and not from_task:
            t = db.get(Task, tid)
            if t is not None and t.state != DONE:
                S.complete_task(db, who, tid, force=True)
    return rec


def payment_of(db: Session, task_id: int) -> Record | None:
    """Запись платежа, по которой стоит эта задача «Оплатить …»."""
    return db.scalars(select(Record).where(func.json_extract(Record.meta, "$.pay_task_id") == task_id)).first()


def on_task_done(db: Session, task: Task) -> None:
    """«Готово» у задачи «Оплатить …» = «Оплачено» у записи (той же группой журнала)."""
    rec = payment_of(db, task.id)
    if rec is not None:
        act = db.info.get("action")
        who = S.Who(act.actor, act.source) if act else S.ME
        mark_paid(db, who, rec.id, from_task=True)


def payments_history(db: Session, rec_id: int, limit: int = 12) -> list[dict]:
    """«Оплачено» по кнопке, от Гермеса и через «Готово» у задачи «Оплатить …» (тогда инструмент — tasks.complete)."""
    rec = get_record(db, rec_id)
    money, rem = pay_fields(fields_of(db, rec.registry_id))
    rows = db.scalars(select(Change).where(Change.entity == "record", Change.entity_id == str(rec_id),
                                           Change.op == "update", Change.undone_by.is_(None),
                                           or_(Change.tool.like("%mark_paid"), Change.tool.like("%complete%")))
                      .order_by(Change.id.desc()).limit(limit))
    out = []
    for c in rows:
        amount = c.detail if c.tool and c.tool.endswith("mark_paid") else None
        if amount is None and money is not None:
            amount = money_str(((c.after or {}).get("data") or {}).get(str(money.id))) or None
        paid_for = (((c.before or {}).get("data") or {}).get(str(rem.id)) or {}).get("date") if rem else None
        out.append({"at": S._dt(c.at), "actor": c.actor, "source": c.source, "amount": amount, "for": paid_for,
                    "group_id": c.group_id})
    return out


def payments_log(db: Session, rid: int, limit: int = 200) -> tuple[list[dict], bool]:
    """«История оплат» всего реестра, свежие сверху: «Оплачено» у каждой записи, в том числе уже удалённой (record_id —
    None). Второе значение — есть ли что-то старше показанного."""
    fields = fields_of(db, rid)
    money, rem = pay_fields(fields)
    if rem is None:
        return [], False
    live = {str(r.id): rec_title(fields, r) for r in _rows(db, rid)}
    names = dict(live)
    for c in db.scalars(select(Change).where(Change.entity == "record", Change.op == "delete", Change.undone_by.is_(None),
                                             func.json_extract(Change.before, "$.registry_id") == rid)):
        names.setdefault(c.entity_id, rec_title(fields, Record(id=int(c.entity_id), data=(c.before or {}).get("data"))))
    rows = list(db.scalars(select(Change).where(
        Change.entity == "record", Change.op == "update", Change.undone_by.is_(None), Change.entity_id.in_(names),
        or_(Change.tool.like("%mark_paid"), Change.tool.like("%complete%"))).order_by(Change.id.desc()).limit(limit + 1)))
    out = []
    for c in rows[:limit]:
        # сумма — какой она была в момент оплаты; без даты и повтора меняется только время записи, тогда — из подписи
        v = ((c.before or {}).get("data") or {}).get(str(money.id)) if money else None
        amount = money_str(v) or (c.detail if (c.tool or "").endswith("mark_paid") else None)
        out.append({"record_id": int(c.entity_id) if c.entity_id in live else None, "title": names[c.entity_id],
                    "at": S._dt(c.at), "actor": c.actor, "source": c.source, "amount": amount or None,
                    "sum": _rub(amount)})
    return out, len(rows) > limit


def _rub(s: str | None) -> float:
    """«1 290,50 ₽» → 1290.5; пусто — 0."""
    n = re.sub(r"[^0-9.,]", "", s or "").replace(",", ".")
    return float(n) if n else 0.0


def record_history(db: Session, rec_id: int, limit: int = 20) -> list[dict]:
    rows = db.scalars(select(Change).where(Change.entity == "record", Change.entity_id == str(rec_id))
                      .order_by(Change.id.desc()).limit(limit))
    return [{"at": S._dt(c.at), "actor": c.actor, "source": c.source, "summary": c.summary, "group_id": c.group_id,
             "undone": bool(c.undone_by), "tool": c.tool} for c in rows]


# ---------------- фильтры, список, сводка ----------------

OPS_RU = {"eq": "=", "ne": "≠", "contains": "содержит", "empty": "пусто", "filled": "заполнено", "lt": "<", "gt": ">",
          "within": "в ближайшие N дней", "overdue": "просрочено", "true": "да", "false": "нет"}


def _cmp_val(f: RegField, v):
    if f.kind == "reminder" and isinstance(v, dict):
        return v.get("date")
    return v


def match(f: RegField, v, op: str, want, today: date) -> bool:
    v = _cmp_val(f, v)
    empty = v in (None, "")
    if op == "empty":
        return empty
    if op == "filled":
        return not empty
    if op == "true":
        return bool(v)
    if op == "false":
        return not v
    if op == "eq":
        if isinstance(want, list):
            return (not empty) and str(v).lower() in [str(w).lower() for w in want]
        return (not empty) and str(v).lower() == str(want).lower()
    if op == "ne":
        if isinstance(want, list):
            return empty or str(v).lower() not in [str(w).lower() for w in want]
        return empty or str(v).lower() != str(want).lower()
    if empty:
        return False
    if op == "contains":
        return str(want).lower() in str(v).lower()
    if op in ("lt", "gt"):
        try:
            a, b = (float(v), float(want)) if f.kind in ("number", "money") else (str(v), str(want))
        except (TypeError, ValueError):
            return False
        return a < b if op == "lt" else a > b
    if op == "within":
        return str(v) <= (today + timedelta(days=int(want or 0))).isoformat()
    if op == "overdue":
        return str(v) < today.isoformat()
    return True


def apply_filters(fields: list[RegField], recs: list[Record], filters: list[dict], today: date) -> list[Record]:
    by = {f.id: f for f in fields}
    flt = [(by.get(int(x.get("field_id"))), x.get("op", "eq"), x.get("value")) for x in filters or []
           if str(x.get("field_id", "")).isdigit()]
    flt = [x for x in flt if x[0] is not None]
    if not flt:
        return recs
    return [r for r in recs if all(match(f, (r.data or {}).get(str(f.id)), op, v, today) for f, op, v in flt)]


def _search(fields: list[RegField], recs: list[Record], q: str) -> list[Record]:
    q = q.strip().lower()
    if not q:
        return recs
    return [r for r in recs if any(q in str(_cmp_val(f, (r.data or {}).get(str(f.id))) or "").lower() for f in fields)]


def _sort(fields: list[RegField], recs: list[Record], sort: int | None, desc: bool) -> list[Record]:
    f = next((x for x in fields if x.id == sort), None)
    if f is None:
        return sorted(recs, key=lambda r: (r.pos, r.id), reverse=desc)

    def key(r: Record):
        v = _cmp_val(f, (r.data or {}).get(str(f.id)))
        if v in (None, ""):
            return (1, "")
        if f.kind in ("number", "money"):
            return (0, float(v))
        if f.kind == "status":
            vals = [o["v"] for o in (f.opts or {}).get("values", [])]
            return (0, vals.index(v) if v in vals else 99)
        return (0, str(v).lower())

    full = [r for r in recs if key(r)[0] == 0]
    empty = [r for r in recs if key(r)[0] == 1]
    return sorted(full, key=key, reverse=desc) + empty


def _rows(db: Session, rid: int) -> list:
    """Записи реестра только для чтения — строками, без объектов ORM: на 10 000 записей в разы быстрее."""
    return db.execute(select(Record.__table__).where(Record.registry_id == rid)).all()


def backlinks(db: Session, rid: int) -> dict[int, dict[str, list[dict]]]:
    """Кто ссылается на записи реестра: {id записи: {id поля-источника: [{id, title}]}}."""
    out: dict[int, dict[str, list[dict]]] = {}
    for f in db.scalars(select(RegField).where(RegField.kind == "ref")):
        if (f.opts or {}).get("registry_id") != rid:
            continue
        src_fields = fields_of(db, f.registry_id)
        for src in _rows(db, f.registry_id):
            t = (src.data or {}).get(str(f.id))
            if t is not None:
                out.setdefault(t, {}).setdefault(str(f.id), []).append({"id": src.id, "title": rec_title(src_fields, src)})
    return out


def chain_records(db: Session, chain_id: int) -> list[dict]:
    """Реестры, где есть записи этой цепочки: поле «ссылка на задачу или цепочку» и сколько записей."""
    out = []
    for f in db.scalars(select(RegField).where(RegField.kind == "tasklink").order_by(RegField.registry_id, RegField.pos)):
        n = sum(((r.data or {}).get(str(f.id)) or {}).get("chain") == chain_id for r in _rows(db, f.registry_id))
        if n:
            out.append({"registry_id": f.registry_id, "registry": get_registry(db, f.registry_id).name, "field_id": f.id,
                        "count": n})
    return out


def ref_titles(db: Session, fields: list[RegField], recs: list[Record]) -> dict[str, str]:
    """Названия записей, на которые ссылаются поля, и задач/цепочек — чтобы таблица не ходила за каждой."""
    want: dict[int, set[int]] = {}
    tasks, chains = set(), set()
    for f in fields:
        k = str(f.id)
        if f.kind == "ref":
            target = (f.opts or {}).get("registry_id")
            want.setdefault(target, set()).update(r.data[k] for r in recs if (r.data or {}).get(k) is not None)
        elif f.kind == "tasklink":
            for r in recs:
                v = (r.data or {}).get(k)
                if isinstance(v, dict):
                    (tasks if v.get("task") else chains).add(v.get("task") or v.get("chain"))
    out: dict[str, str] = {}
    for rid, ids in want.items():
        if not ids or rid is None:
            continue
        fs = fields_of(db, rid)
        for rec in db.scalars(select(Record).where(Record.id.in_(ids))):
            out[f"r{rec.id}"] = rec_title(fs, rec)
    for t in db.scalars(select(Task).where(Task.id.in_(tasks))) if tasks else []:
        out[f"t{t.id}"] = t.title
    for c in db.scalars(select(Chain).where(Chain.id.in_(chains))) if chains else []:
        out[f"c{c.id}"] = c.name
    return out


def list_records(db: Session, rid: int, filters: list[dict] | None = None, q: str = "", sort: int | None = None,
                 desc: bool = False, view_id: int | None = None) -> dict:
    get_registry(db, rid)
    fields = fields_of(db, rid)
    today = S.today(db)
    recs = _rows(db, rid)
    total = len(recs)
    if view_id:
        v = S._get(db, RegView, view_id, "Фильтр")
        recs = apply_filters(fields, recs, v.filters, today)
    recs = apply_filters(fields, recs, filters or [], today)
    recs = _search(fields, recs, q)
    recs = _sort(fields, recs, sort, desc)
    back = backlinks(db, rid)
    return {"total": total, "count": len(recs), "titles": ref_titles(db, fields, recs),
            "rows": [{**rec_dict(r, fields), "back": back.get(r.id, {})} for r in recs]}


def view_counts(db: Session, rid: int, recs: list | None = None) -> dict[int, int]:
    fields = fields_of(db, rid)
    today = S.today(db)
    recs = recs if recs is not None else _rows(db, rid)
    return {v.id: len(apply_filters(fields, recs, v.filters, today))
            for v in db.scalars(select(RegView).where(RegView.registry_id == rid))}


def summary(db: Session, rid: int, recs: list | None = None) -> dict | None:
    """Плитки над таблицей: у оплат — в месяц / следующий / за 7 дней; у реестра со списком — по значениям."""
    r = get_registry(db, rid)
    fields = fields_of(db, rid)
    recs = recs if recs is not None else _rows(db, rid)
    today = S.today(db)
    money, rem = pay_fields(fields)
    if rem is not None:
        month, nxt, week = 0.0, None, []
        for rec in recs:
            v = (rec.data or {}).get(str(rem.id)) or {}
            amt = float((rec.data or {}).get(str(money.id)) or 0) if money else 0.0
            month += amt * PER_MONTH.get(v.get("repeat", "none"), 0.0)
            d = v.get("date")
            if not d:
                continue
            if nxt is None or d < nxt[0]:
                nxt = (d, rec, amt)
            if d <= (today + timedelta(days=7)).isoformat():
                week.append(amt)
        low = None
        if (r.opts or {}).get("system") == "payments":
            from .balances import low_summary

            low = low_summary(db, rid)
        return {"kind": "pay", "low": low, "month": round(month), "next": {
            "date": nxt[0], "title": rec_title(fields, nxt[1]), "amount": nxt[2], "record_id": nxt[1].id,
            "days": (date.fromisoformat(nxt[0]) - today).days} if nxt else None,
            "week": {"count": len(week), "amount": sum(week)}}
    bf = _board_field(r, fields)
    if bf is None or not (r.opts or {}).get("tiles"):
        return None
    f = next(x for x in fields if x.id == bf)
    counts = {o["v"]: 0 for o in (f.opts or {}).get("values", [])}
    for rec in recs:
        v = (rec.data or {}).get(str(f.id))
        if v in counts:
            counts[v] += 1
    tiles = [{"label": o["v"], "color": o["c"], "count": counts[o["v"]]} for o in (f.opts or {}).get("values", [])][:3]
    free = None
    incoming = [x for x in db.scalars(select(RegField).where(RegField.kind == "ref"))
                if (x.opts or {}).get("registry_id") == rid]
    if incoming:
        used = set(backlinks(db, rid))
        src = db.get(Registry, incoming[0].registry_id)
        free = {"label": f"Свободны, без записи «{src.name if src else '?'}»", "count": sum(1 for x in recs if x.id not in used)}
    return {"kind": "status", "field_id": f.id, "total": len(recs), "tiles": tiles, "free": free}


def hermes_note(db: Session, rid: int) -> dict | None:
    """Последнее действие Гермеса с записями реестра за сутки — плашка над таблицей с «Откатить»."""
    ids = {str(i) for i in db.scalars(select(Record.id).where(Record.registry_id == rid))}
    rows = db.scalars(select(Change).where(Change.entity == "record", Change.actor == "hermes",
                                           Change.at >= utcnow() - timedelta(days=1)).order_by(Change.id.desc()).limit(200))
    for c in rows:
        if c.entity_id in ids or (c.op == "delete" and (c.before or {}).get("registry_id") == rid):
            return {"summary": c.summary, "group_id": c.group_id, "at": S._dt(c.at), "undone": bool(c.undone_by)}
    return None


# ---------------- сохранённые фильтры ----------------

def create_view(db: Session, who: S.Who, rid: int, name: str, filters: list[dict]) -> RegView:
    r = get_registry(db, rid)
    name = _clean_name(name, "Название фильтра")[:60]
    with S._act(db, who, "registries.create_view", f"Сохранил фильтр «{name}» в «{r.name}»"):
        pos = (db.scalar(select(func.max(RegView.pos)).where(RegView.registry_id == rid)) or 0) + 1
        v = RegView(registry_id=rid, name=name, filters=_clean_filters(db, rid, filters), pos=pos)
        db.add(v)
        db.flush()
    return v


def _clean_filters(db: Session, rid: int, filters: list[dict]) -> list[dict]:
    fields = {f.id: f for f in fields_of(db, rid)}
    out = []
    for x in filters or []:
        fid = int(x.get("field_id", 0))
        if fid not in fields:
            raise S.ServiceError("Фильтр по полю не из этого реестра")
        op = x.get("op", "eq")
        if op not in OPS_RU:
            raise S.ServiceError(f"Условие: {', '.join(OPS_RU)}")
        out.append({"field_id": fid, "op": op, "value": x.get("value")})
    if not out:
        raise S.ServiceError("Фильтр без условий")
    return out


def update_view(db: Session, who: S.Who, vid: int, name: str | None = None, filters: list[dict] | None = None) -> RegView:
    v = S._get(db, RegView, vid, "Фильтр")
    with S._act(db, who, "registries.update_view", f"Изменил фильтр «{v.name}»"):
        if name is not None:
            v.name = _clean_name(name, "Название фильтра")[:60]
        if filters is not None:
            v.filters = _clean_filters(db, v.registry_id, filters)
    return v


def delete_view(db: Session, who: S.Who, vid: int) -> None:
    v = S._get(db, RegView, vid, "Фильтр")
    with S._act(db, who, "registries.delete_view", f"Удалил фильтр «{v.name}»"):
        db.delete(v)


# ---------------- импорт ----------------

def _parse(text: str) -> tuple[list[list[str]], str]:
    text = (text or "").lstrip("\ufeff")
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if not lines:
        raise S.ServiceError("Пусто: вставьте строки или выберите файл CSV")
    counts = {d: min(ln.count(d) for ln in lines[:20]) for d in ("\t", ";", ",", "|")}
    delim = max(counts, key=lambda d: counts[d])
    if counts[delim] == 0:
        return [[ln.strip()] for ln in lines], ""
    rows = list(csv.reader(io.StringIO("\n".join(lines)), delimiter=delim))
    return [[c.strip() for c in r] for r in rows], delim


# чужие выгрузки подписывают колонки по-английски: login — это «Логин», proxy — «Прокси»
_HEADERS = {"login": "логин", "user": "логин", "username": "логин", "email": "почта", "e-mail": "почта", "mail": "почта", "phone": "телефон",
            "proxy": "прокси", "status": "статус", "comment": "комментарий", "comments": "комментарий", "note": "заметка", "notes": "заметка",
            "date": "дата", "price": "сумма", "amount": "сумма", "country": "страна", "city": "город", "provider": "провайдер", "service": "сервис"}


def _guess(fields: list[RegField], name: str) -> int | None:
    n = name.strip().lower()
    n = _HEADERS.get(n, n)
    for f in fields:
        if f.name.lower() == n:
            return f.id
    for f in fields:
        if n and (n in f.name.lower() or f.name.lower() in n):
            return f.id
    return None


def import_preview(db: Session, rid: int, text: str, header: bool | None = None) -> dict:
    fields = fields_of(db, rid)
    rows, delim = _parse(text)
    width = max(len(r) for r in rows)
    first = rows[0]
    if header is None:
        # заголовки — если хоть одна ячейка первой строки совпала с названием поля
        header = any(_guess(fields, c) is not None and len(c) < 40 for c in first) and len(rows) > 1
    names = [first[i] if header and i < len(first) else f"Колонка {i + 1}" for i in range(width)]
    body = rows[1:] if header else rows
    cols = []
    used: set[int] = set()
    for i, n in enumerate(names):
        g = _guess(fields, n) if header else None
        if g in used:
            g = None
        if g is None and not header and i < len(fields) and fields[i].id not in used:
            g = fields[i].id if width == 1 or i < len(fields) else None
        if g is not None:
            used.add(g)
        cols.append({"index": i, "name": n, "field_id": g})
    return {"delimiter": {"\t": "табуляция", ";": "точка с запятой", ",": "запятая", "|": "черта", "": "строка"}[delim],
            "header": header, "columns": cols, "rows": body[:6], "total": len(body)}


def import_rows(db: Session, who: S.Who, rid: int, text: str, header: bool, mapping: dict, source_name: str = "") -> dict:
    r = get_registry(db, rid)
    fields = fields_of(db, rid)
    by = {f.id: f for f in fields}
    rows, _ = _parse(text)
    body = rows[1:] if header else rows
    if len(body) > MAX_RECORDS_IMPORT:
        raise S.ServiceError(f"За раз — не больше {MAX_RECORDS_IMPORT} строк")
    mp = {int(k): int(v) for k, v in (mapping or {}).items() if v not in (None, "", 0) and int(v) in by}
    if not mp:
        raise S.ServiceError("Выберите, в какое поле идёт хотя бы одна колонка")
    key_f = next((by[f] for f in mp.values() if by[f].unique), None)
    index: dict[str, Record] = {}
    if key_f:
        for rec in db.scalars(select(Record).where(Record.registry_id == rid)):
            v = (rec.data or {}).get(str(key_f.id))
            if v not in (None, ""):
                index[str(v).strip().lower()] = rec
    created = updated = skipped = 0
    errors: list[dict] = []
    today_iso = S.today(db).isoformat()
    pos = (db.scalar(select(func.max(Record.pos)).where(Record.registry_id == rid)) or 0) + 1
    what = source_name or "списка"
    with S._act(db, who, "registries.import", f"Импорт {what} в «{r.name}»") as act:
        for n, row in enumerate(body, start=2 if header else 1):
            values = {fid: row[i] for i, fid in mp.items() if i < len(row) and row[i] != ""}
            if not values:
                continue
            try:
                target = None
                if key_f and values.get(key_f.id):
                    target = index.get(str(values[key_f.id]).strip().lower())
                if target is not None:
                    data = _apply(db, fields, target.data or {}, values, target.id)
                    if data != (target.data or {}):
                        target.data = _auto(fields, data, today_iso, False)
                        target.updated_at = utcnow()
                        updated += 1
                else:
                    data = _apply(db, fields, {}, values, None)
                    if not key_f:
                        _check_unique(db, rid, fields, data, None)
                    rec = Record(registry_id=rid, data=_auto(fields, data, today_iso, True), meta={}, pos=pos)
                    pos += 1
                    db.add(rec)
                    created += 1
                    if key_f and data.get(str(key_f.id)) is not None:
                        index[str(data[str(key_f.id)]).strip().lower()] = rec
            except S.ServiceError as e:
                skipped += 1
                if len(errors) < 50:
                    errors.append({"line": n, "error": e.message})
        act.summary = f"Импорт {what} в «{r.name}»: {created} новых" + (f", {updated} обновлено" if updated else "")
    # часть строк журнала записалась при автосбросе со старой подписью — подпись одна на всю группу
    db.execute(update(Change).where(Change.group_id == act.group_id).values(summary=act.summary))
    return {"created": created, "updated": updated, "skipped": skipped, "errors": errors,
            "group_id": act.group_id if (created or updated) else None}


# ---------------- вход для скриптов ----------------

MAX_EXT_ITEMS = 1000


def _same(f: RegField, have, want) -> bool:
    if isinstance(have, str) and isinstance(want, str):
        return have.strip().lower() == want.strip().lower()
    return have == want


def ext_upsert(db: Session, who: S.Who, rid: int, items: list) -> dict:
    """Скрипт присылает [{match: {поле: значение}, values: {...}}]: нашлась одна запись — обновить, нет — создать."""
    r = get_registry(db, rid)
    fields = fields_of(db, rid)
    if len(items) > MAX_EXT_ITEMS:
        raise S.ServiceError(f"За раз — не больше {MAX_EXT_ITEMS} записей")
    recs = list(db.scalars(select(Record).where(Record.registry_id == rid)))
    created = updated = 0
    errors: list[dict] = []
    ids: list[int] = []
    today_iso = S.today(db).isoformat()
    with S._act(db, who, "ext.records", f"Скрипт: записи «{r.name}»") as act:
        for n, it in enumerate(items):
            try:
                if not isinstance(it, dict):
                    raise S.ServiceError("Элемент — объект {match, values}")
                match, values = it.get("match") or {}, it.get("values") or {}
                if not isinstance(match, dict) or not isinstance(values, dict):
                    raise S.ServiceError("match и values — объекты {поле: значение}")
                if not match and not values:
                    raise S.ServiceError("Пустой элемент")
                want = [(f, coerce(db, f, v)) for f, v in ((resolve_field(fields, k), v) for k, v in match.items())]
                found = [x for x in recs if all(_same(f, (x.data or {}).get(str(f.id)), w) for f, w in want)] if want else []
                if len(found) > 1:
                    raise S.ServiceError(f"По match нашлось {len(found)} записей — уточните условие")
                if found:
                    rec = found[0]
                    data = _apply(db, fields, rec.data or {}, values, rec.id)
                    _check_unique(db, rid, fields, data, rec.id)
                    if data != (rec.data or {}):
                        rec.data = _auto(fields, data, today_iso, False)
                        rec.updated_at = utcnow()
                        updated += 1
                else:
                    data = _apply(db, fields, {}, {**match, **values}, None)
                    _check_unique(db, rid, fields, data, None)
                    pos = (db.scalar(select(func.max(Record.pos)).where(Record.registry_id == rid)) or 0) + 1
                    rec = Record(registry_id=rid, data=_auto(fields, data, today_iso, True), meta={}, pos=pos)
                    db.add(rec)
                    db.flush()
                    recs.append(rec)
                    created += 1
                ids.append(rec.id)
            except S.ServiceError as e:
                errors.append({"index": n, "error": e.message})
        act.summary = f"Скрипт: «{r.name}» — " + ", ".join(
            x for x in (f"{updated} обновлено" if updated else "", f"{created} новых" if created else "") if x)
    if created or updated:
        db.execute(update(Change).where(Change.group_id == act.group_id).values(summary=act.summary))
    return {"created": created, "updated": updated, "errors": errors, "ids": ids,
            "group_id": act.group_id if (created or updated) else None}


# ---------------- заготовки ----------------

# подвал и пустой экран «Оплат»: до 1.8.2 и сейчас (старый текст у заведённого реестра меняется при запуске)
PAY_NOTE_OLD = ("Карты, логины и ключи API здесь не хранятся. Кнопка «Оплачено» только сдвигает дату следующего платежа "
                "и пишет строку в историю.")
PAY_NOTE = ("Карты и логины здесь не хранятся. Ключ API для проверки баланса хранится зашифрованным — его не видят ни "
            "экран, ни Гермес, видны только последние 4 знака.")
PAY_HINT_OLD = "Здесь будут сумма, период, дата следующего платежа и история оплат выбранного сервиса."
PAY_HINT = "Здесь будут сумма, дата платежа, баланс на счёте и история оплат выбранного сервиса."
PAY_EMPTY_OLD = ("Добавьте VPS, прокси, антидетект и подписки на модели. Гермес напомнит в Telegram за несколько дней "
                 "до каждого платежа.")
PAY_EMPTY = ("Добавьте VPS, прокси и подписки — Гермес напомнит о платеже. Для сервисов с балансом на счёте (aitunnel, "
             "kie, elysiumai) включите «Следить за балансом» — Task Hub поставит задачу «Пополнить», когда баланс "
             "станет ниже порога.")


def _vals(*pairs: tuple[str, str]) -> dict:
    return {"values": [{"v": v, "c": c} for v, c in pairs]}


TEMPLATES: dict[str, dict] = {
    "accounts": {"name": "Аккаунты", "icon": "users", "opts": {"note": "Реестр не хранит паролей, кодов и cookie — они "
                 "остаются в антидетекте и менеджере паролей. Здесь только логин, почта, статус и связи.",
                 "card_note": "Пароль от этого аккаунта — в менеджере паролей, запись «{title}». Гермес его не видит.",
                 "empty": {"text": "Поля уже есть: логин, почта, статус, партия, прокси. Добавьте запись, загрузите CSV "
                           "или скажите Гермесу «заведи 20 аккаунтов из файла». Пароли реестр не хранит.",
                           "add": "+ Аккаунт", "import": "Импорт CSV", "card": "Карточка аккаунта",
                           "card_hint": "Выберите аккаунт в таблице — здесь появятся статус, партия, прокси и история."}},
                 "fields": [
                     {"name": "Логин", "kind": "text", "unique": True, "required": True},
                     {"name": "Почта", "kind": "text"},
                     {"name": "Телефон", "kind": "text", "in_table": False},
                     {"name": "Статус", "kind": "status", "required": True, "opts": _vals(
                         ("подготовка", "gray"), ("готов", "teal"), ("прогрев", "amber"), ("постинг", "teal"),
                         ("пересоздать", "red"), ("бан", "red"))},
                     {"name": "Партия", "kind": "tasklink"},
                     {"name": "Площадка", "kind": "status", "in_table": False, "opts": _vals(("VK", "blue"),
                                                                                         ("Telegram", "blue"))},
                     {"name": "Обновлён", "kind": "date", "opts": {"auto": "updated"}},
                 ]},
    "proxies": {"name": "Прокси", "icon": "globe", "opts": {"tiles": True, "note": "Логины и пароли прокси не "
                "хранятся: проверка идёт через антидетект на VPS, в реестре только адрес, провайдер и результат.",
                "empty": {"title": "Прокси пока нет", "text": "Вставьте список от провайдера — по строке «хост:порт». "
                          "Скрипт проверки на VPS пишет отклик и статус сюда через API, живые и мёртвые видно в плитках.",
                          "add": "+ Прокси", "import": "Импорт списка", "paste": True, "card": "Карточка прокси",
                          "card_hint": "Выберите прокси — здесь появятся адрес, отклик, статус проверки и аккаунты на нём."}},
                "fields": [
                    {"name": "Имя", "kind": "text", "unique": True, "required": True},
                    {"name": "Хост : порт", "kind": "text"},
                    {"name": "Провайдер", "kind": "text"},
                    {"name": "Тип", "kind": "status", "opts": _vals(("моб. 4G", "blue"), ("резидентный", "violet"),
                                                                    ("серверный", "gray"))},
                    {"name": "Гео", "kind": "text"},
                    {"name": "Отклик, мс", "kind": "number"},
                    {"name": "Проверен", "kind": "date"},
                    {"name": "Статус", "kind": "status", "opts": _vals(("живой", "teal"), ("медленный", "amber"),
                                                                      ("не отвечает", "red"))},
                    {"name": "Оплачен до", "kind": "date"},
                ]},
    "payments": {"name": "Оплаты", "icon": "card", "opts": {"avatars": True, "system": "payments", "note": PAY_NOTE,
                 "empty": {"title": "Сервисов пока нет", "text": PAY_EMPTY,
                           "add": "+ Сервис", "card": "Карточка сервиса",
                           "card_hint": PAY_HINT}},
                 "fields": [
                     {"name": "Сервис", "kind": "text", "required": True, "unique": True},
                     {"name": "Описание", "kind": "text", "opts": {"sub": True}},
                     {"name": "Сумма", "kind": "money"},
                     {"name": "Следующий платёж", "kind": "reminder", "opts": {"remind": 3, "repeat": "month"}},
                 ]},
}


def from_template(db: Session, who: S.Who, key: str) -> Registry:
    t = TEMPLATES.get(key)
    if t is None:
        raise S.ServiceError(f"Заготовки: {', '.join(TEMPLATES)}")
    with S._act(db, who, "registries.from_template", f"Завёл реестр «{t['name']}» из заготовки"):
        fields = [dict(f) for f in t["fields"]]
        regs = {r.name.lower(): r for r in db.scalars(select(Registry))}
        if key == "accounts" and "прокси" in regs:
            fields.insert(5, {"name": "Прокси", "kind": "ref", "opts": {"registry_id": regs["прокси"].id}})
        opts = dict(t["opts"])
        if key == "payments" and any((x.opts or {}).get("system") == "payments" for x in regs.values()):
            opts.pop("system", None)  # отметка «Оплат» — у одного реестра
        r = create_registry(db, who, t["name"], fields, t["icon"], opts)
        if key == "proxies" and "аккаунты" in regs:
            acc = regs["аккаунты"]
            if not any(f.kind == "ref" and (f.opts or {}).get("registry_id") == r.id for f in fields_of(db, acc.id)):
                name = "Прокси" if not any(f.name.lower() == "прокси" for f in fields_of(db, acc.id)) else "Прокси (ссылка)"
                add_field(db, who, acc.id, name, "ref", {"registry_id": r.id})
    return r


# ---------------- напоминания ----------------

def due_payments(db: Session, today: date, horizon: int | None = None) -> list[dict]:
    """Записи с «датой с напоминанием»: просроченные и те, до которых осталось не больше «напомнить за» дней."""
    out = []
    for r in db.scalars(select(Registry)):
        fields = fields_of(db, r.id)
        money, rem = pay_fields(fields)
        if rem is None:
            continue
        for rec in db.scalars(select(Record).where(Record.registry_id == r.id)):
            v = (rec.data or {}).get(str(rem.id))
            if not isinstance(v, dict) or not v.get("date"):
                continue
            d = date.fromisoformat(v["date"])
            left = (d - today).days
            if left <= (horizon if horizon is not None else int(v.get("remind", 0))):
                out.append({"registry": r, "record": rec, "fields": fields, "value": v, "date": d, "left": left,
                            "title": rec_title(fields, rec),
                            "amount": money_str((rec.data or {}).get(str(money.id))) if money else ""})
    return sorted(out, key=lambda x: x["date"])


def digest_line(db: Session, today: date) -> str | None:
    due = due_payments(db, today)
    items = [x for x in due if x["left"] >= 0]
    late = [x for x in due if x["left"] < 0]
    if not items and not late:
        return None
    parts = []
    for x in late + items:
        when = ("просрочено с " + _ru_date(x["value"]["date"])) if x["left"] < 0 else (
            "сегодня" if x["left"] == 0 else "завтра" if x["left"] == 1 else f"{_ru_date(x['value']['date'])}, через "
            f"{x['left']} {days_word(x['left'])}")
        parts.append(f"{x['title']}{' ' + x['amount'] if x['amount'] else ''} — {when}")
    return "Оплатить: " + "; ".join(parts) + "."


def days_word(n: int) -> str:
    n = abs(n)
    if n % 10 == 1 and n % 100 != 11:
        return "день"
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return "дня"
    return "дней"


def tick(db: Session) -> dict:
    """Раз в 10 минут. «Задача и напоминание за N дней»: с дня (дата − N) — задача «Оплатить …» в «Мой день» и
    сообщение «Через N дней платёж»; в день платежа, если не оплачено, — ещё сообщение; просрочено — «Просрочен».
    Служебные отметки — в meta, вне истории. Возвращает, что сделано (для тестов)."""
    from .notices import add as add_notice

    today = S.today(db)
    sent, tasks = 0, 0
    for x in due_payments(db, today):
        rec, v = x["record"], x["value"]
        m = dict(rec.meta or {})
        due_iso = v["date"]
        amount = ' — ' + x['amount'] if x['amount'] else ''
        if x["left"] > 0 and m.get("notified_pre") != due_iso:
            add_notice(db, "payment", f"Через {x['left']} {days_word(x['left'])} платёж: «{x['title']}»{amount} "
                                      f"({_ru_date(due_iso)}). Ответьте «оплатил» — отмечу «Оплачено» и сдвину дату.")
            m["notified_pre"] = due_iso
            sent += 1
        if x["left"] <= 0 and m.get("notified") != due_iso:
            text = (f"Сегодня платёж: «{x['title']}»{' — ' + x['amount'] if x['amount'] else ''}." if x["left"] == 0 else
                    f"Просрочен платёж: «{x['title']}»{' — ' + x['amount'] if x['amount'] else ''} (с "
                    f"{_ru_date(due_iso)}).") + " Ответьте «оплатил» — отмечу «Оплачено» и сдвину дату."
            add_notice(db, "payment", text)
            m["notified"] = due_iso
            sent += 1
        if v.get("task", True) and m.get("pay_task_for") != due_iso:
            day = today
            until = f" до {_ru_date(due_iso)}" if x["left"] > 0 else ""
            title = f"Оплатить «{x['title']}»{amount}{until}"
            t = S.create_task(db, S.SYSTEM, title, day=day, part="morning", estimate_min=10, tag="оплата")
            db.flush()
            m["pay_task_id"], m["pay_task_for"] = t.id, due_iso
            tasks += 1
        if m != (rec.meta or {}):
            rec.meta = m
            db.flush()  # сразу, вне действия: иначе автосброс внутри следующего create_task запишет meta в его группу
    return {"notices": sent, "tasks": tasks}
