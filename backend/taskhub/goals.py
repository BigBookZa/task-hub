"""Цели (этап 4): три вида, значение вручную или по реестру, вехи, «успеваем / отстаём», дайджест, полоса дня.

«Успеваем / отстаём» считает Task Hub сам, по прямой, без Гермеса (docs/architecture.md, «Цели»). Гермес читает
цели по MCP, вносит значения и приносит вехи на «Подтвердить». Всё, что меняет пользователь или Гермес, идёт через
функции этого модуля внутри action(...) — с историей и «Откатить». Ежедневные снимки значения по реестру (для
«ниже порога N дней») пишутся вне истории.
"""
from __future__ import annotations

import math
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import registries as R
from . import services as S
from .models import (DONE, GOAL_KINDS, PERIODS, Chain, ChainTemplate, Goal, GoalValue, Milestone, Proposal, RegField,
                     RegView, Task, utcnow)

KIND_RU = {"accum": "накопить к сроку", "rate": "держать темп", "level": "держать уровень",
           "result": "результат по вехам"}
DIR_RU = {"ge": "не меньше", "le": "не больше"}
PERIOD_RU = {"day": "день", "week": "неделю", "month": "месяц"}
MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь",
          "декабрь"]
MONTHS_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]
MONEY = {"₽", "руб", "руб.", "р", "р.", "$", "€"}
LEVEL = {"done": -1, "none": 0, "low": 0, "ok": 0, "behind": 1, "red": 2}
RED_DAYS = 30
SHOW_PERIODS = 6


# ---------------- форматирование ----------------

def fmt_num(v) -> str:
    if v is None:
        return "—"
    n = round(float(v), 2)
    if n == int(n):
        s = f"{int(n):,}"
    else:
        s = f"{n:,.2f}".rstrip("0").rstrip(".")
    return s.replace(",", "\u00a0").replace(".", ",")


def is_money(unit: str) -> bool:
    return (unit or "").strip().lower() in MONEY


def unit_for(n, unit: str) -> str:
    """«постов» → «пост / поста / постов» по числу. Другие единицы — как написаны."""
    u = (unit or "").strip()
    if not u or is_money(u) or not u.endswith("ов") or n is None or float(n) != int(float(n)):
        return u
    k = abs(int(float(n)))
    stem = u[:-2]
    if k % 10 == 1 and k % 100 != 11:
        return stem
    if 2 <= k % 10 <= 4 and not 12 <= k % 100 <= 14:
        return stem + "а"
    return u


def fmt(v, unit: str = "") -> str:
    if v is not None and is_money(unit) and abs(float(v)) >= 100:
        v = round(float(v))
    u = unit_for(v, unit)
    return f"{fmt_num(v)}\u00a0{u}" if u else fmt_num(v)


def ru_date(d: date | None, year: bool = False) -> str:
    if d is None:
        return ""
    return d.strftime("%d.%m.%Y") if year else d.strftime("%d.%m")


def days_word(n: int) -> str:
    return R.days_word(n)


# ---------------- периоды ----------------

def p_start(d: date, period: str) -> date:
    if period == "week":
        return d - timedelta(days=d.weekday())
    if period == "month":
        return d.replace(day=1)
    return d


def p_next(s: date, period: str) -> date:
    if period == "week":
        return s + timedelta(days=7)
    if period == "month":
        return R.add_months(s, 1)
    return s + timedelta(days=1)


def p_prev(s: date, period: str) -> date:
    if period == "week":
        return s - timedelta(days=7)
    if period == "month":
        return (s - timedelta(days=1)).replace(day=1)
    return s - timedelta(days=1)


def p_label(s: date, period: str) -> str:
    return MONTHS_SHORT[s.month - 1] if period == "month" else ru_date(s)


def p_title(s: date, period: str) -> str:
    """«за декабрь», «за неделю с 14.12», «за 21.12»."""
    if period == "month":
        return "за " + MONTHS[s.month - 1]
    if period == "week":
        return "за неделю с " + ru_date(s)
    return "за " + ru_date(s)


# ---------------- значение: вручную и по реестру ----------------

class Ctx:
    """Кэш на один расчёт: записи реестров читаются один раз на все цели и вехи."""

    def __init__(self, db: Session, today: date):
        self.db, self.today = db, today
        self.rows: dict[int, list] = {}
        self.fields: dict[int, list] = {}

    def reg_rows(self, rid: int) -> list:
        if rid not in self.rows:
            self.rows[rid] = R._rows(self.db, rid)
            self.fields[rid] = R.fields_of(self.db, rid)
        return self.rows[rid]


def _rec_day(row, date_fid) -> date | None:
    if date_fid:
        v = (row.data or {}).get(str(date_fid))
        if isinstance(v, dict):
            v = v.get("date")
        if not v:
            return None
        try:
            return date.fromisoformat(str(v)[:10])
        except ValueError:
            return None
    return row.created_at.date() if row.created_at else None


def _view_rows(ctx: Ctx, rid: int, view_id) -> list:
    rows = ctx.reg_rows(rid)
    if view_id:
        v = ctx.db.get(RegView, int(view_id))
        if v is not None and v.registry_id == rid:
            rows = R.apply_filters(ctx.fields[rid], rows, v.filters, ctx.today)
    return rows


def _in_range(rows: list, date_fid, rng) -> list:
    if rng is None:
        return rows
    a, b = rng
    out = []
    for r in rows:
        d = _rec_day(r, date_fid)
        if d is not None and a <= d < b:
            out.append(r)
    return out


def source_value(ctx: Ctx, src: dict, rng: tuple[date, date] | None = None) -> dict:
    """{value, low?, den?, num?} по реестру. rng — [начало, конец) периода темпа."""
    t = src.get("type")
    rid = src.get("registry_id")
    if t not in ("reg", "ratio") or not rid or ctx.db.get(R.Registry, rid) is None:
        return {"value": None, "missing": True}
    dfid = src.get("date_field_id")
    if t == "reg":
        rows = _in_range(_view_rows(ctx, rid, src.get("view_id")), dfid, rng)
        if src.get("measure") == "sum" and src.get("field_id"):
            k = str(src["field_id"])
            total = 0.0
            for r in rows:
                try:
                    total += float((r.data or {}).get(k) or 0)
                except (TypeError, ValueError):
                    pass
            return {"value": total}
        return {"value": float(len(rows))}
    num = len(_in_range(_view_rows(ctx, rid, src.get("num_view_id")), dfid, rng))
    den = len(_in_range(_view_rows(ctx, rid, src.get("den_view_id")), dfid, rng))
    low = den < int(src.get("min_den") or 0)
    return {"value": round(num * 100.0 / den, 1) if den else None, "num": num, "den": den, "low": low}


def _manual(db: Session, gid: int, mid: int | None = None, upto: date | None = None,
            rng: tuple[date, date] | None = None) -> GoalValue | None:
    q = select(GoalValue).where(GoalValue.goal_id == gid, GoalValue.auto.is_(False))
    q = q.where(GoalValue.milestone_id == mid) if mid else q.where(GoalValue.milestone_id.is_(None))
    if upto is not None:
        q = q.where(GoalValue.day <= upto)
    if rng is not None:
        q = q.where(GoalValue.day >= rng[0], GoalValue.day < rng[1])
    return db.scalar(q.order_by(GoalValue.day.desc(), GoalValue.id.desc()).limit(1))


def current_value(ctx: Ctx, g: Goal, rng=None) -> dict:
    src = g.source or {"type": "manual"}
    if src.get("type") in ("reg", "ratio"):
        return source_value(ctx, src, rng)
    if g.id is None:  # предпросмотр несохранённой цели
        v = src.get("value")
        return {"value": float(v) if v not in (None, "") else None}
    m = _manual(ctx.db, g.id, rng=rng) if rng else _manual(ctx.db, g.id)
    return {"value": m.value if m else None, "at": m.day.isoformat() if m else None}


def _value_on(ctx: Ctx, g: Goal, d: date) -> float | None:
    """Значение уровня на конец дня d: сегодня — живое, раньше — снимок или последнее внесённое."""
    if d == ctx.today:
        return current_value(ctx, g).get("value")
    if g.id is None:
        return None
    if (g.source or {}).get("type") in ("reg", "ratio"):
        v = ctx.db.scalar(select(GoalValue.value).where(GoalValue.goal_id == g.id, GoalValue.auto.is_(True),
                                                       GoalValue.day == d).limit(1))
        return v
    m = _manual(ctx.db, g.id, upto=d)
    return m.value if m else None


def _met(v, target, direction) -> bool:
    if v is None:
        return False
    return v >= target if direction != "le" else v <= target


def _sig(level: str, text: str, short: str | None = None, **extra) -> dict:
    return {"level": level, "text": text, "short": short or text, **extra}


def _lag_signal(lag: int, ahead_ok: str = "по плану") -> dict:
    if lag > RED_DAYS:
        return _sig("red", f"отстаём на {lag} {days_word(lag)}", f"−{lag} дн", days=lag)
    if lag > 0:
        return _sig("behind", f"отстаём на {lag} {days_word(lag)}", f"−{lag} дн", days=lag)
    return _sig("ok", ahead_ok, "по плану", days=lag)


def goal_start(g: Goal) -> date:
    return g.since or (g.created_at.date() if g.created_at else date.today())


# ---------------- три вида ----------------

def _eval_accum(ctx: Ctx, g: Goal) -> dict:
    today = ctx.today
    cv = current_value(ctx, g)
    s0 = g.start_value or 0.0
    cur = cv.get("value")
    cur_n = s0 if cur is None else cur
    d0, dl, T = goal_start(g), g.deadline or ctx.today, g.target
    total = max(1, (dl - d0).days)
    el = min(max((today - d0).days, 0), total)
    plan = s0 + (T - s0) * el / total
    lag = round((el / total - (cur_n - s0) / (T - s0)) * total) if T != s0 else 0
    met = _met(cur_n, T, g.direction) and (cur is not None or s0 != 0 or T == 0)
    if cv.get("low"):
        sig = _sig("low", f"мало данных: из всех {cv.get('den', 0)}, нужно не меньше {g.source.get('min_den')}",
                   "мало данных")
    elif met:
        sig = _sig("done", "достигнута")
    elif today > dl:
        sig = _sig("red", "срок прошёл", "срок прошёл", late=True)
    else:
        sig = _lag_signal(lag)
    left = (dl - today).days
    need = T - cur_n
    out = {
        "value": cur, "value_text": fmt(cur_n, g.unit), "of_text": "из " + fmt(T, g.unit),
        "label": "накоплено" if is_money(g.unit) else "сейчас", "plan": plan, "plan_text": fmt(round(plan, 2), g.unit),
        "progress": max(0.0, min(1.0, (cur_n - s0) / (T - s0))) if T != s0 else 1.0,
        "plan_progress": el / total, "left_days": left, "signal": sig,
        "sub": f"срок {ru_date(dl, True)} · " + (f"осталось {left} {days_word(left)}" if left >= 0 else "срок прошёл"),
        "timeline": {"start": d0.isoformat(), "end": dl.isoformat()},
    }
    if not met and left > 0 and sig["level"] in ("behind", "red", "ok"):
        out["need_text"] = f"чтобы успеть, нужно ещё {fmt(abs(need), g.unit)} за {left} {days_word(left)}"
    return out


def _eval_rate(ctx: Ctx, g: Goal) -> dict:
    today, P, T = ctx.today, g.period or "month", g.target
    cs = p_start(today, P)
    nx = p_next(cs, P)
    cv = current_value(ctx, g, (cs, nx))
    v = cv.get("value") or 0.0
    days_in = (nx - cs).days
    el = (today - cs).days + 1
    expected = T * el / days_in
    exp_d = round(expected) if T == int(T) else round(expected, 2)
    since_s = p_start(g.since, P) if g.since else None
    if g.since and today < g.since:
        sig = _sig("none", f"начнётся с {ru_date(g.since)}", "ещё не началось")
    elif cv.get("low"):
        sig = _sig("low", f"мало данных: из всех {cv.get('den', 0)}", "мало данных")
    elif g.direction == "le":
        if v > T:
            sig = _sig("red", f"превышено на {fmt(v - T, g.unit)}", f"+{fmt_num(v - T)}")
        elif v > exp_d:
            sig = _sig("behind", f"выше плана на {fmt(v - exp_d, g.unit)}", f"+{fmt_num(v - exp_d)}")
        else:
            sig = _sig("ok", "в пределах", "по плану")
    else:
        gap = exp_d - v
        if v >= T:
            sig = _sig("ok", f"{PERIOD_RU[P]}: выполнено", "выполнено")
        elif gap > 0:
            sig = _sig("behind", f"отстаём на {fmt(gap, g.unit)}", f"−{fmt_num(gap)}", gap=gap)
        else:
            sig = _sig("ok", "по плану", "по плану")
    # столбики последних периодов
    starts = [cs]
    for _ in range(SHOW_PERIODS - 1):
        starts.insert(0, p_prev(starts[0], P))
    bars = []
    for s in starts:
        cur = s == cs
        val = v if cur else (current_value(ctx, g, (s, p_next(s, P))).get("value") or 0.0)
        before = since_s is not None and s < since_s
        bars.append({"start": s.isoformat(), "label": p_label(s, P), "value": val, "current": cur, "before": before,
                     "met": (not cur) and not before and _met(val, T, g.direction)})
    done_bars = [b for b in bars if not b["current"] and not b["before"]]
    k = sum(b["met"] for b in done_bars)
    streak = 0
    for b in reversed(bars):
        if b["current"]:
            if _met(v, T, g.direction) and g.direction != "le":
                streak += 1
            continue
        if b["before"] or not b["met"]:
            break
        streak += 1
    left = (nx - today).days
    out = {
        "value": v, "value_text": fmt_num(v), "of_text": "из " + fmt(T, g.unit), "label": p_title(cs, P),
        "plan": exp_d, "plan_text": fmt_num(exp_d), "progress": max(0.0, min(1.0, v / T)) if T else 1.0,
        "plan_progress": max(0.0, min(1.0, exp_d / T)) if T else 0.0, "signal": sig, "bars": bars,
        "done_k": k, "done_m": len(done_bars), "streak": streak, "left_days": left,
        "sub": f"{DIR_RU[g.direction]} {fmt(T, g.unit)} в {PERIOD_RU[P]}" + (f" · с {ru_date(g.since, True)}" if g.since else ""),
        "period_title": p_title(cs, P),
    }
    if g.direction != "le" and v < T and left > 0:
        out["need_text"] = f"чтобы успеть, нужно {fmt(T - v, g.unit)} за {left} {days_word(left)}"
    return out


def _eval_level(ctx: Ctx, g: Goal) -> dict:
    today, T = ctx.today, g.target
    cv = current_value(ctx, g)
    v = cv.get("value")
    met = _met(v, T, g.direction)
    below = 0
    if v is not None and not met:
        d = today
        while below < 400:
            x = v if d == today else _value_on(ctx, g, d)
            if x is None or _met(x, T, g.direction):
                break
            below += 1
            d -= timedelta(days=1)
    word = "ниже" if g.direction != "le" else "выше"
    if cv.get("low"):
        sig = _sig("low", f"мало данных: из всех {cv.get('den', 0)}", "мало данных")
    elif v is None:
        sig = _sig("none", "значения ещё нет", "нет значения")
    elif met:
        sig = _sig("ok", "держим", "держим")
    else:
        lvl = "red" if below > RED_DAYS else "behind"
        sig = _sig(lvl, f"{word} порога {below} {days_word(below)}", f"{word} порога", days=below)
    bars = []
    for i in range(SHOW_PERIODS - 1, -1, -1):
        d = today - timedelta(days=i)
        x = v if i == 0 else _value_on(ctx, g, d)
        bars.append({"start": d.isoformat(), "label": ru_date(d), "value": x, "current": i == 0, "before": x is None,
                     "met": x is not None and _met(x, T, g.direction)})
    return {
        "value": v, "value_text": fmt_num(v) if v is not None else "—", "of_text": "порог " + fmt(T, g.unit),
        "label": "сейчас", "plan": T, "plan_text": fmt_num(T),
        "progress": max(0.0, min(1.0, (v or 0) / (T * 1.25))) if T else 1.0,
        "plan_progress": 0.8, "signal": sig, "bars": bars, "below_days": below,
        "sub": f"{DIR_RU[g.direction]} {fmt(T, g.unit)}, без срока",
        "gap_text": (f"не хватает {fmt(abs(T - v), g.unit)}" if g.direction != "le" else f"лишних {fmt(abs(v - T), g.unit)}")
        if v is not None and not met else None,
    }


def vehi(n: int) -> str:
    """«1 вехи», «2 вех»: родительный после «из»."""
    return "вехи" if n % 10 == 1 and n % 100 != 11 else "вех"


def vehi_n(n: int) -> str:
    """«1 веха», «3 вехи», «5 вех» — после числа."""
    if n % 10 == 1 and n % 100 != 11:
        return "веха"
    return "вехи" if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14 else "вех"


def _eval_result(ctx: Ctx, g: Goal, ms: list[dict]) -> dict:
    """Результат по вехам: прогресс — доля отмеченных вех; «отстаём» — дата следующей вехи прошла, а она не отмечена."""
    today = ctx.today
    total, done = len(ms), sum(1 for m in ms if m["done"])
    nxt = next((m for m in ms if not m["done"]), None)
    if total == 0:
        sig = _sig("none", "вех ещё нет", "нет вех")
    elif done == total:
        sig = _sig("done", "достигнута")
    elif g.deadline and today > g.deadline:
        sig = _sig("red", "срок прошёл", "срок прошёл", late=True)
    else:
        lag = (today - date.fromisoformat(nxt["day"])).days
        sig = _lag_signal(lag, "успеваем") if lag > 0 else _sig("ok", "успеваем", "успеваем", days=0)
        if lag > 0:
            sig = {**sig, "text": f"веха «{nxt['name']}» просрочена на {lag} {days_word(lag)}", "milestone": nxt["name"]}
    days = [date.fromisoformat(m["day"]) for m in ms]
    start = goal_start(g)
    end = g.deadline or (max(days) if days else today)
    planned = sum(1 for d in days if d <= today)
    out = {
        "value": done, "value_text": fmt_num(done), "of_text": f"из {total} {vehi(total)}", "label": "пройдено",
        "plan": planned, "plan_text": fmt_num(planned), "progress": done / total if total else 0.0,
        "plan_progress": planned / total if total else 0.0, "signal": sig,
        "sub": (f"срок {ru_date(g.deadline, True)} · " + (f"осталось {(g.deadline - today).days} "
                                                          f"{days_word((g.deadline - today).days)}"
                                                          if g.deadline >= today else "срок прошёл"))
        if g.deadline else "без срока — по вехам",
        "timeline": {"start": start.isoformat(), "end": end.isoformat()},
        "left_days": (g.deadline - today).days if g.deadline else None,
    }
    if nxt:
        left = (date.fromisoformat(nxt["day"]) - today).days
        out["need_text"] = (f"следующая веха «{nxt['name']}» к {ru_date(date.fromisoformat(nxt['day']), True)}, "
                            + (f"через {left} {days_word(left)}" if left > 0 else "сегодня" if left == 0
                               else f"{-left} {days_word(-left)} назад"))
    return out


# ---------------- вехи ----------------

def _chain_progress(db: Session, ch: Chain) -> tuple[int, int, str | None]:
    d = S.chain_dict(db, ch, with_steps=False)
    return d["done"], d["total"], d["current"]


def eval_milestone(ctx: Ctx, g: Goal, m: Milestone, start: date) -> dict:
    db, today = ctx.db, ctx.today
    links, u_done, u_total, planned = [], 0, 0, 0
    for ln in m.links or []:
        t, i = ln.get("type"), ln.get("id")
        if t == "chain":
            ch = db.get(Chain, i)
            if ch is None:
                continue
            dn, tot, cur = _chain_progress(db, ch)
            links.append({"type": t, "id": i, "name": ch.name, "done": dn, "total": tot, "current": cur})
            u_done, u_total = u_done + dn, u_total + max(tot, 1)
        elif t == "task":
            tk = db.get(Task, i)
            if tk is None:
                continue
            dn = 1 if tk.state == DONE else 0
            links.append({"type": t, "id": i, "name": tk.title, "done": dn, "total": 1, "state": tk.state})
            u_done, u_total = u_done + dn, u_total + 1
        elif t == "template":
            tpl = db.get(ChainTemplate, i)
            if tpl is None:
                continue
            n = len(tpl.steps) or 1
            links.append({"type": t, "id": i, "name": ln.get("label") or tpl.name, "template": tpl.name, "done": 0,
                          "total": n, "planned": True})
            u_total += n
            planned += 1
    total = max(1, (m.day - start).days)
    el = min(max((today - start).days, 0), total)
    meas = None
    if m.measure:
        src = m.measure.get("source") or {"type": "manual"}
        mt, md = float(m.measure.get("target") or 0), m.measure.get("direction", "ge")
        if src.get("type") in ("reg", "ratio"):
            sv = source_value(ctx, src)
        else:
            mv = _manual(db, g.id, m.id) if g.id and m.id else None
            sv = {"value": mv.value if mv else None}
        v = sv.get("value")
        plan = mt * el / total
        lag = round((el / total - (v or 0) / mt) * total) if mt else 0
        meas = {"value": v, "target": mt, "direction": md, "plan": round(plan) if mt == int(mt) else round(plan, 2),
                "met": _met(v, mt, md), "lag": lag, "source": src, "low": sv.get("low"),
                "text": f"Сейчас {fmt_num(v) if v is not None else '—'} из {fmt_num(mt)} · по плану к сегодня "
                        f"{fmt_num(round(plan) if mt == int(mt) else round(plan, 2))}"}
    if m.done:
        done_by = "manual"
    elif meas and meas["met"]:
        done_by = "measure"
    elif not meas and links and planned == 0 and u_total and u_done >= u_total:
        done_by = "chains"
    else:
        done_by = None
    if done_by:
        sig = _sig("done", "выполнена")
    elif today > m.day:
        sig = _sig("red", "просрочена", "просрочена", overdue=True)
    elif start > today:
        sig = _sig("none", "ещё не началось")
    elif meas:
        sig = _sig("low", "мало данных") if meas.get("low") else _lag_signal(meas["lag"])
    elif u_total:
        lag = round((el / total - u_done / u_total) * total)
        sig = _lag_signal(lag)
    else:
        sig = _sig("ok", "по плану")
    left = (m.day - today).days
    return {
        "id": m.id, "name": m.name, "day": m.day.isoformat(), "note": m.note, "why": m.why, "origin": m.origin,
        "measure": meas, "links": links, "done": bool(done_by), "done_by": done_by, "manual_done": m.done,
        "signal": sig, "start": start.isoformat(),
        "when": "сегодня" if left == 0 else f"через {left} {days_word(left)}" if left > 0 else
        f"{-left} {days_word(-left)} назад",
    }


def milestones_of(db: Session, gid: int) -> list[Milestone]:
    return list(db.scalars(select(Milestone).where(Milestone.goal_id == gid).order_by(Milestone.day, Milestone.id)))


# ---------------- цель целиком ----------------

def say_example(g: Goal, today: date) -> str:
    """Пример фразы Гермесу для ручного значения — под вид и единицу цели."""
    money = is_money(g.unit)
    if g.kind == "rate":
        n = max(1, round((g.target or 0) * 0.6))
        return f"{p_title(p_start(today, g.period or 'month'), g.period or 'month')} {fmt(n, g.unit)}"
    if money:
        return "пришло 80 тысяч" if g.kind == "accum" else "на счёте 190 тысяч"
    n = max(1, round((g.target or 0) * 0.35))
    return f"сейчас {fmt(n, g.unit)}"


def source_text(db: Session, g: Goal, today: date | None = None) -> str:
    src = g.source or {}
    t = src.get("type", "manual")
    if t == "manual":
        return f"Вносите вы или Гермес: «{say_example(g, today or S.today(db))}»."
    reg = db.get(R.Registry, src.get("registry_id") or 0)
    if reg is None:
        return "Реестр удалён — значение не считается. Выберите другой источник."

    def vname(vid):
        v = db.get(RegView, vid) if vid else None
        return f"на вкладке «{v.name}»" if v else "все записи"

    def fname(fid):
        f = db.get(RegField, fid) if fid else None
        return f.name if f else None

    date_part = ""
    if g.kind == "rate" or src.get("date_field_id"):
        df = fname(src.get("date_field_id"))
        date_part = f", {PERIOD_RU.get(g.period or 'month', 'период')} по полю «{df}»" if df else ", период по дате создания"
    if t == "reg":
        what = f"сумма поля «{fname(src.get('field_id'))}»" if src.get("measure") == "sum" else "число записей"
        return f"По реестру «{reg.name}»: {what} {vname(src.get('view_id'))}{date_part}. Пересчитывается само."
    return (f"Доля в реестре «{reg.name}»: {vname(src.get('num_view_id'))} от «{vname(src.get('den_view_id'))}», в "
            f"процентах{date_part}. Пока «из всех» меньше {src.get('min_den', 10)} — «мало данных».")


def _worst(signals: list[dict]) -> dict | None:
    best = None
    for s in signals:
        if best is None or LEVEL.get(s["level"], 0) > LEVEL.get(best["level"], 0):
            best = s
    return best


def evaluate(db: Session, g: Goal, today: date | None = None, ctx: Ctx | None = None, full: bool = True,
             draft_ms: list[dict] | None = None) -> dict:
    today = today or S.today(db)
    ctx = ctx or Ctx(db, today)
    ms_out = []
    if g.id is not None:
        prev = goal_start(g)
        for m in milestones_of(db, g.id):
            ms_out.append(eval_milestone(ctx, g, m, prev))
            prev = m.day
    elif g.kind == "result":
        ms_out = draft_ms or []
    if g.kind == "result":
        ev = _eval_result(ctx, g, ms_out)
    else:
        ev = {"accum": _eval_accum, "rate": _eval_rate, "level": _eval_level}[g.kind](ctx, g)
    own = ev["signal"]
    active_ms = [m for m in ms_out if m["signal"]["level"] in ("behind", "red")]
    ms_sig = None
    if active_ms:
        w = _worst([m["signal"] for m in active_ms])
        mm = next(m for m in active_ms if m["signal"] is w)
        ms_sig = {**w, "text": (f"веха «{mm['name']}» просрочена" if w.get("overdue") else w["text"]),
                  "milestone": mm["name"]}
    sig = own
    # у результата по вехам статус и так считается по вехам: просроченная веха дальше следующей его не перекрывает
    if g.kind != "result" and own["level"] != "done" and ms_sig and LEVEL[ms_sig["level"]] > LEVEL.get(own["level"], 0):
        sig = ms_sig
    nxt = next((m for m in ms_out if not m["done"]), None)
    out = {
        "id": g.id, "name": g.name, "kind": g.kind, "kind_text": KIND_RU[g.kind], "unit": g.unit, "target": g.target,
        "direction": g.direction, "deadline": g.deadline.isoformat() if g.deadline else None,
        "start_value": g.start_value, "period": g.period, "since": g.since.isoformat() if g.since else None,
        "is_main": g.is_main, "state": g.state, "source": g.source or {"type": "manual"}, "rules": g.rules or "",
        "created_at": S._dt(g.created_at), "closed_at": S._dt(g.closed_at), **ev, "signal": sig, "own_signal": own,
        "milestone_signal": ms_sig, "next_milestone": {"id": nxt["id"], "name": nxt["name"], "day": nxt["day"],
                                                       "signal": nxt["signal"]} if nxt else None,
        "milestones_count": len(ms_out), "milestones_done": sum(m["done"] for m in ms_out),
    }
    out["color"] = "red" if sig["level"] == "red" else "amber" if sig["level"] == "behind" else (
        "teal" if sig["level"] == "done" else "gray")
    out["digest"] = digest_text(out)
    out["say"] = say_example(g, today)
    if full:
        out["milestones"] = ms_out
        out["source_text"] = source_text(db, g) if g.kind != "result" else "Прогресс — сколько вех отмечено."
        out["proposals"] = [{"id": p.id, "title": p.title, "items": len(p.changes or []),
                             "at": S._dt(p.created_at), "changes": [c.get("label") for c in p.changes or []][:12]}
                            for p in db.scalars(select(Proposal).where(Proposal.goal_id == g.id,
                                                                       Proposal.state == "pending")
                                                .order_by(Proposal.id))] if g.id else []
    return out


def digest_text(e: dict) -> str:
    """Строка цели для дайджеста и для Гермеса."""
    name, sig = f"«{e['name']}»", e["signal"]
    if e["kind"] == "result":
        n, total = e.get("value") or 0, e.get("milestones_count") or 0
        if e["state"] == "reached" or sig["level"] == "done":
            return f"{name}: достигнута — все {total} {vehi_n(total)} пройдены." if total else f"{name}: достигнута."
        if not total:
            return f"{name}: вех ещё нет — разложите цель на вехи."
        s = f"{name}: {n} из {total} {vehi(total)}"
        nm = e.get("next_milestone")
        if sig["level"] in ("behind", "red"):
            s += f", {sig['text']}."
        elif nm:
            s += f", следующая — {nm['name']} к {ru_date(date.fromisoformat(nm['day']))}."
        else:
            s += "."
        return s
    if e["state"] == "reached" or sig["level"] == "done":
        return f"{name}: достигнута — {e['value_text']} {e['of_text']}."
    if e["kind"] == "accum":
        s = f"{name}: {e['value_text']} {e['of_text']}"
    elif e["kind"] == "rate":
        s = f"{name}: {e['value_text']} {e['of_text']} {e['period_title']}"
    else:
        cur = fmt(e["value"], e["unit"]) if e.get("value") is not None else "нет значения"
        s = f"{name}: {cur} при пороге {fmt(e['target'], e['unit'])}"
    if sig["level"] in ("behind", "red", "low"):
        s += f", {sig['text']}"
        if sig.get("milestone") and "веха" not in sig["text"]:
            s += f" (веха «{sig['milestone']}»)"
    elif sig["level"] == "none":
        s += f", {sig['text']}"
    else:
        s += ", по плану" if e["kind"] != "level" else ", держим"
    s += "."
    if sig["level"] in ("behind", "red") and e.get("need_text"):
        t = e["need_text"]
        s += " " + t[0].upper() + t[1:] + "."
    if sig["level"] in ("behind", "red") and e.get("gap_text"):
        s += " " + e["gap_text"][0].upper() + e["gap_text"][1:] + "."
    return s


def get_goal(db: Session, gid: int) -> Goal:
    return S._get(db, Goal, gid, "Цель")


def active_goals(db: Session) -> list[Goal]:
    return list(db.scalars(select(Goal).where(Goal.state == "active").order_by(Goal.pos, Goal.id)))


def chain_milestones(db: Session, chain_id: int) -> list[dict]:
    """Вехи действующих целей, к которым ведёт цепочка."""
    goals = {g.id: g.name for g in active_goals(db)}
    ms = db.scalars(select(Milestone).where(Milestone.goal_id.in_(goals)).order_by(Milestone.day, Milestone.id))
    return [{"id": m.id, "name": m.name, "goal_id": m.goal_id, "goal": goals[m.goal_id], "day": m.day.isoformat(), "done": m.done} for m in ms
            if any(x.get("type") == "chain" and x.get("id") == chain_id for x in m.links or [])]


def open_milestones(db: Session) -> list[dict]:
    """Невыполненные вехи действующих целей — выбор при запуске шаблона. templates — какие шаблоны веха ещё ждёт."""
    today = S.today(db)
    ctx = Ctx(db, today)
    return [{"id": m["id"], "name": m["name"], "day": m["day"], "goal_id": g.id, "goal": g.name,
             "templates": [x["id"] for x in m["links"] if x["type"] == "template"]}
            for g in active_goals(db) for m in evaluate(db, g, today, ctx)["milestones"] if not m["done"]]


def main_goal(db: Session) -> Goal | None:
    return db.scalar(select(Goal).where(Goal.state == "active", Goal.is_main.is_(True)).limit(1))


def listing(db: Session) -> dict:
    today = S.today(db)
    ctx = Ctx(db, today)
    act = [evaluate(db, g, today, ctx, full=False) for g in active_goals(db)]
    arch = [{"id": g.id, "name": g.name, "state": g.state, "closed_at": S._dt(g.closed_at), "kind": g.kind,
             "target_text": fmt(g.target, g.unit)}
            for g in db.scalars(select(Goal).where(Goal.state != "active").order_by(Goal.closed_at.desc(), Goal.id.desc()))]
    main = next((x["id"] for x in act if x["is_main"]), None)
    return {"goals": act, "archive": arch, "main_id": main, "today": today.isoformat()}


# ---------------- «Мой день»: полоса и значок цели ----------------

def strip(db: Session) -> dict | None:
    g = main_goal(db)
    if g is None:
        return None
    e = evaluate(db, g, full=False)
    return {"id": g.id, "name": g.name, "progress": e["progress"], "color": e["color"], "signal": e["signal"],
            "value_text": e["value_text"], "of_text": e["of_text"], "kind": g.kind,
            "next_milestone": e["next_milestone"], "label": e.get("label")}


def goal_tasks(db: Session) -> dict[int, dict]:
    """Задачи, которые ведут к вехам активных целей: прямо привязанные и шаги привязанных цепочек."""
    out: dict[int, dict] = {}
    goals = {g.id: g for g in active_goals(db)}
    if not goals:
        return out
    for m in db.scalars(select(Milestone).where(Milestone.goal_id.in_(goals), Milestone.done.is_(False))):
        g = goals[m.goal_id]
        mark = {"goal_id": g.id, "goal": g.name, "milestone": m.name, "main": g.is_main}
        for ln in m.links or []:
            if ln.get("type") == "task":
                out.setdefault(ln.get("id"), mark)
            elif ln.get("type") == "chain":
                for tid in db.scalars(select(Task.id).where(Task.chain_id == ln.get("id"))):
                    if tid not in out or (mark["main"] and not out[tid]["main"]):
                        out[tid] = mark
    return out


def mark_items(db: Session, items: list[dict]) -> list[dict]:
    marks = goal_tasks(db)
    for i in items:
        i["goal"] = marks.get(i["id"])
    return items


def proposals_for_day(db: Session) -> list[dict]:
    """«Жёстко»: предложения по целям висят в «Моём дне», пока не решите."""
    if S.get_settings(db).get("goal_push") != "hard":
        return []
    from . import proposals as P

    return [P.as_dict(p) for p in db.scalars(select(Proposal).where(Proposal.state == "pending",
                                                                   Proposal.goal_id.is_not(None)).order_by(Proposal.id))]


# ---------------- дайджест ----------------

def digest_lines(db: Session, today: date) -> list[str]:
    ctx = Ctx(db, today)
    lines = []
    for g in db.scalars(select(Goal).where(Goal.state == "reached", Goal.closed_at >= datetime.combine(
            today - timedelta(days=1), datetime.min.time()))):
        if g.kind == "result":
            n = len(milestones_of(db, g.id))
            what = f"все {n} {vehi_n(n)} пройдены" if n else "отмечено"
        else:
            what = fmt(g.target, g.unit)
        lines.append(f"Поздравляю: цель «{g.name}» достигнута — {what}. Она ушла в архив целей.")
    for g in active_goals(db):
        e = evaluate(db, g, today, ctx, full=False)
        if g.is_main or e["signal"]["level"] in ("behind", "red", "low"):
            lines.append(("Главная цель " if g.is_main else "Цель ") + e["digest"])
    # предложение, сделанное за последние сутки; «жёстко» — каждое утро, пока пользователь не решит
    q = select(Proposal, Goal.name).join(Goal, Goal.id == Proposal.goal_id).where(Proposal.state == "pending",
                                                                                  Goal.state == "active")
    if S.get_settings(db)["goal_push"] != "hard":
        q = q.where(Proposal.created_at > utcnow() - timedelta(days=1))
    for p, name in db.execute(q.order_by(Proposal.id.desc()).limit(3)):
        lines.append(f"По цели «{name}» Гермес предлагает: «{p.title}» — подтвердите или отклоните в Task Hub.")
    return lines


# ---------------- изменения ----------------

def _num(v, what: str) -> float:
    try:
        n = R._num(v)
    except (TypeError, ValueError):
        raise S.ServiceError(f"{what}: нужно число") from None
    if n is None:
        raise S.ServiceError(f"{what}: нужно число")
    return float(n)


def _direction(v) -> str:
    s = str(v or "ge").strip().lower()
    if s in ("ge", "не меньше", ">=", "min", "больше"):
        return "ge"
    if s in ("le", "не больше", "<=", "max", "меньше"):
        return "le"
    raise S.ServiceError("Направление: «не меньше» (ge) или «не больше» (le)")


def _find_view(db: Session, rid: int, key):
    if key in (None, "", 0):
        return None
    for v in db.scalars(select(RegView).where(RegView.registry_id == rid)):
        if str(v.id) == str(key) or v.name.lower() == str(key).strip().lower():
            return v.id
    raise S.ServiceError(f"Нет вкладки «{key}» в этом реестре")


def clean_source(db: Session, src, kind: str) -> dict:
    if src in (None, "", "manual"):
        return {"type": "manual"}
    if not isinstance(src, dict):
        raise S.ServiceError("Источник значения: {type: manual | reg | ratio, …}")
    t = src.get("type", "manual")
    if t == "manual":
        return {"type": "manual"}
    if t not in ("reg", "ratio"):
        raise S.ServiceError("Источник значения: manual, reg или ratio")
    reg = R.find_registry(db, src.get("registry_id") or src.get("registry"))
    fields = R.fields_of(db, reg.id)
    out: dict = {"type": t, "registry_id": reg.id}
    dkey = src.get("date_field_id") or src.get("date_field")
    if dkey:
        f = R.resolve_field(fields, dkey)
        if f.kind not in ("date", "reminder"):
            raise S.ServiceError(f"Поле «{f.name}» не дата — по нему нельзя делить на периоды")
        out["date_field_id"] = f.id
    elif kind == "rate":
        dates = [f for f in fields if f.kind in ("date", "reminder")]
        if len(dates) == 1:
            out["date_field_id"] = dates[0].id
    if t == "reg":
        out["view_id"] = _find_view(db, reg.id, src.get("view_id") or src.get("view"))
        out["measure"] = "sum" if src.get("measure") == "sum" else "count"
        if out["measure"] == "sum":
            fk = src.get("field_id") or src.get("field")
            if not fk:
                raise S.ServiceError("Для суммы укажите поле «деньги» или число")
            f = R.resolve_field(fields, fk)
            if f.kind not in ("money", "number"):
                raise S.ServiceError(f"Поле «{f.name}» не число и не деньги — сумму не посчитать")
            out["field_id"] = f.id
    else:
        out["num_view_id"] = _find_view(db, reg.id, src.get("num_view_id") or src.get("num_view"))
        if not out["num_view_id"]:
            raise S.ServiceError("Для доли нужна вкладка «часть»")
        out["den_view_id"] = _find_view(db, reg.id, src.get("den_view_id") or src.get("den_view"))
        out["min_den"] = int(_num(src.get("min_den", 10), "Минимум «из всех»"))
    return out


GOAL_FIELDS = ("name", "kind", "target", "unit", "direction", "deadline", "start_value", "period", "since", "source",
               "rules")


def _clean_goal(db: Session, data: dict, cur: Goal | None = None) -> dict:
    unknown = [k for k in data if k not in GOAL_FIELDS and k not in ("is_main", "value")]
    if unknown:
        raise S.ServiceError(f"Нет такого поля цели: {', '.join(unknown)}")
    out: dict = {}
    if "name" in data or cur is None:
        out["name"] = S._title(data.get("name"))[:200]
    kind = data.get("kind", cur.kind if cur else "accum")
    if kind not in GOAL_KINDS:
        raise S.ServiceError("Вид цели: accum (накопить к сроку), rate (держать темп), level (держать уровень) или "
                             "result (результат по вехам)")
    out["kind"] = kind
    if kind == "result":
        # не число, а итог: цель — вехи, значение не вносится
        if cur is None or (cur and cur.kind != "result"):
            out.update(target=0.0, unit="", direction="ge", start_value=None, period=None, since=None)
        data = {k: v for k, v in data.items() if k not in ("target", "unit", "direction", "start_value", "period",
                                                            "since", "source")}
        out["source"] = {"type": "manual"}
    if kind != "result" and ("target" in data or cur is None):
        out["target"] = _num(data.get("target"), "Цель")
    if "unit" in data:
        out["unit"] = str(data.get("unit") or "").strip()[:40]
    if "direction" in data:
        out["direction"] = _direction(data["direction"])
    if "deadline" in data:
        out["deadline"] = S._day(data["deadline"])
    if "start_value" in data:
        out["start_value"] = None if data["start_value"] in (None, "") else _num(data["start_value"], "С чего начинаем")
    if "period" in data:
        out["period"] = data["period"] or None
    if "since" in data:
        out["since"] = S._day(data["since"])
    if "rules" in data:
        out["rules"] = str(data.get("rules") or "").strip()[:4000]
    if "source" in data and kind != "result":
        out["source"] = clean_source(db, data["source"], kind)
    merged = {k: getattr(cur, k) for k in GOAL_FIELDS} if cur else {}
    merged.update(out)
    if kind == "accum" and not merged.get("deadline"):
        raise S.ServiceError("У цели «накопить к сроку» нужен срок")
    if kind == "rate":
        if merged.get("period") not in PERIODS:
            if "period" in out or cur is None:
                raise S.ServiceError("Темп: за день, неделю или месяц (day, week, month)")
    if kind == "accum" and merged.get("start_value") is not None and merged.get("target") == merged.get("start_value"):
        raise S.ServiceError("Цель совпадает с начальным значением")
    if kind != "accum" and "deadline" not in data and cur is None:
        out["deadline"] = None
    return out


def _clean_draft_ms(items) -> list[dict]:
    """Вехи из формы «+ Цель»: [{name, day}] — пустые строки пропускаются, у непустой нужна дата."""
    if items in (None, ""):
        return []
    if not isinstance(items, list):
        raise S.ServiceError("milestones — список вех {name, day}")
    out = []
    for i, it in enumerate(items, 1):
        it = it if isinstance(it, dict) else {"name": it}
        name = str(it.get("name") or "").strip()
        if not name and not it.get("day"):
            continue
        if not name:
            raise S.ServiceError(f"У вехи {i} нет названия")
        d = S._day(it.get("day"))
        if d is None:
            raise S.ServiceError(f"У вехи «{name}» нужна дата")
        out.append({"name": name[:200], "day": d})
    return out


def create_goal(db: Session, who: S.Who, **data) -> Goal:
    value = data.pop("value", None)
    main = data.pop("is_main", None)
    draft = _clean_draft_ms(data.pop("milestones", None))
    vals = _clean_goal(db, data)
    vals.setdefault("direction", "ge")
    vals.setdefault("unit", "")
    vals.setdefault("source", {"type": "manual"})
    has_main = main_goal(db) is not None
    with S._act(db, who, "goals.create", f"Новая цель «{vals['name']}»"):
        pos = (db.scalar(select(func.max(Goal.pos))) or 0) + 1
        g = Goal(**vals, pos=pos, is_main=False)
        db.add(g)
        db.flush()
        if main or not has_main:
            _make_main(db, g)
        if value not in (None, "") and vals["source"]["type"] == "manual" and g.kind != "result":
            db.add(GoalValue(goal_id=g.id, day=S.today(db), value=_num(value, "Значение")))
        for m in sorted(draft, key=lambda x: x["day"]):
            db.add(Milestone(goal_id=g.id, name=m["name"], day=m["day"], origin="hermes" if who.actor == "hermes" else "me"))
        db.flush()
    return g


def update_goal(db: Session, who: S.Who, gid: int, **data) -> Goal:
    g = get_goal(db, gid)
    main = data.pop("is_main", None)
    data.pop("value", None)
    data.pop("milestones", None)  # вехи существующей цели правятся по одной
    if "kind" in data and data["kind"] != g.kind and "source" not in data:
        data["source"] = g.source
    vals = _clean_goal(db, data, g)
    changed = {k: v for k, v in vals.items() if getattr(g, k) != v}
    if not changed and not main:
        return g
    with S._act(db, who, "goals.update", f"Цель «{g.name}»: изменил " + ", ".join(
            _FIELD_RU.get(k, k) for k in changed) if changed else f"«{g.name}» — главная цель"):
        for k, v in changed.items():
            setattr(g, k, v)
        if main:
            _make_main(db, g)
    return g


_FIELD_RU = {"name": "название", "kind": "вид", "target": "цель", "unit": "единицу", "direction": "направление",
             "deadline": "срок", "start_value": "начальное значение", "period": "период", "since": "дату начала",
             "source": "откуда значение", "rules": "правила"}


def _make_main(db: Session, g: Goal) -> None:
    for o in db.scalars(select(Goal).where(Goal.is_main.is_(True), Goal.id != g.id)):
        o.is_main = False
    g.is_main = True
    db.flush()


def set_main(db: Session, who: S.Who, gid: int) -> Goal:
    g = get_goal(db, gid)
    if g.state != "active":
        raise S.ServiceError("Главной может быть только действующая цель")
    if g.is_main:
        return g
    with S._act(db, who, "goals.main", f"«{g.name}» — главная цель"):
        _make_main(db, g)
    return g


def _pass_main(db: Session, g: Goal, touch: bool = True) -> None:
    """Главная уходит из действующих — главной становится следующая цель. touch=False — саму цель не трогать
    (её удаляют: правка перед удалением помешала бы откату)."""
    if not g.is_main:
        return
    if touch:
        g.is_main = False
    nxt = db.scalar(select(Goal).where(Goal.state == "active", Goal.id != g.id).order_by(Goal.pos, Goal.id).limit(1))
    if nxt is not None:
        nxt.is_main = True
    db.flush()


def close_goal(db: Session, who: S.Who, gid: int, reached: bool = False) -> Goal:
    g = get_goal(db, gid)
    if g.state != "active":
        raise S.ServiceError("Цель уже в архиве")
    with S._act(db, who, "goals.close", f"Цель «{g.name}» " + ("достигнута" if reached else "закрыта: не достигнута")):
        g.state, g.closed_at = ("reached" if reached else "closed"), utcnow()
        _pass_main(db, g)
    return g


def reopen_goal(db: Session, who: S.Who, gid: int) -> Goal:
    g = get_goal(db, gid)
    if g.state == "active":
        return g
    with S._act(db, who, "goals.reopen", f"Вернул цель «{g.name}» из архива"):
        g.state, g.closed_at = "active", None
        if main_goal(db) is None:
            _make_main(db, g)
    return g


def delete_goal(db: Session, who: S.Who, gid: int) -> None:
    g = get_goal(db, gid)
    with S._act(db, who, "goals.delete", f"Удалил цель «{g.name}»"):
        for v in db.scalars(select(GoalValue).where(GoalValue.goal_id == gid)):
            db.delete(v)
        for m in milestones_of(db, gid):
            db.delete(m)
        _pass_main(db, g, touch=False)
        db.flush()
        db.delete(g)
    # номер удалённой цели SQLite может отдать новой — несогласованные карточки не должны к ней перейти
    for p in db.scalars(select(Proposal).where(Proposal.goal_id == gid, Proposal.state == "pending")):
        p.state, p.decided_at, p.error = "rejected", utcnow(), "цель удалена"


def set_value(db: Session, who: S.Who, gid: int, value, day=None, milestone_id: int | None = None,
              add: bool = False) -> GoalValue:
    g = get_goal(db, gid)
    d = S._day(day) or S.today(db)
    v = _num(value, "Значение")
    m = None
    if milestone_id:
        m = S._get(db, Milestone, int(milestone_id), "Веха")
        if m.goal_id != g.id:
            raise S.ServiceError("Веха не из этой цели")
        src = (m.measure or {}).get("source") or {"type": "manual"}
        if not m.measure:
            raise S.ServiceError("У вехи нет меры — значение не нужно")
        if src.get("type") != "manual":
            raise S.ServiceError("Мера вехи считается по реестру — вносить значение не нужно")
    elif g.kind == "result":
        raise S.ServiceError(f"У цели «{g.name}» нет числа: она идёт по вехам — отметьте пройденную веху")
    elif (g.source or {}).get("type") in ("reg", "ratio"):
        reg = db.get(R.Registry, g.source.get("registry_id") or 0)
        raise S.ServiceError(f"Значение цели «{g.name}» считается по реестру «{reg.name if reg else '?'}» — "
                             "вносить его не нужно")
    rng = None
    if g.kind == "rate" and m is None:
        s = p_start(d, g.period or "month")
        rng = (s, p_next(s, g.period or "month"))
        same = _manual(db, g.id, rng=rng)
    else:
        same = db.scalar(select(GoalValue).where(GoalValue.goal_id == g.id, GoalValue.auto.is_(False),
                                                 GoalValue.day == d, GoalValue.milestone_id == m.id if m else
                                                 GoalValue.milestone_id.is_(None)).limit(1))
    if add:
        if rng is not None:
            base = same.value if same else 0.0
        else:
            prev = _manual(db, g.id, m.id if m else None, upto=d)
            base = prev.value if prev else ((g.start_value or 0.0) if m is None else 0.0)
        v = base + v
    what = f"веха «{m.name}»" if m else (p_title(rng[0], g.period or "month") if rng else "")
    summary = f"«{g.name}»: {what + ' — ' if what else ''}{fmt(v, g.unit)}"
    with S._act(db, who, "goals.value", summary):
        if same is not None:
            same.value = v
            out = same
        else:
            out = GoalValue(goal_id=g.id, milestone_id=m.id if m else None, day=d, value=v)
            db.add(out)
        db.flush()
    return out


def values_history(db: Session, gid: int, limit: int = 20) -> list[dict]:
    return [{"id": v.id, "day": v.day.isoformat(), "value": v.value, "milestone_id": v.milestone_id}
            for v in db.scalars(select(GoalValue).where(GoalValue.goal_id == gid, GoalValue.auto.is_(False))
                                .order_by(GoalValue.day.desc(), GoalValue.id.desc()).limit(limit))]


# ---------------- вехи: изменения ----------------

def clean_links(db: Session, links) -> list[dict]:
    out, seen = [], set()
    for ln in links or []:
        if isinstance(ln, (int, str)) and str(ln).isdigit():
            ln = {"type": "chain", "id": int(ln)}
        if not isinstance(ln, dict):
            raise S.ServiceError("Привязка: {type: chain | task | template, id}")
        t = ln.get("type")
        try:
            i = int(ln.get("id"))
        except (TypeError, ValueError):
            raise S.ServiceError("Привязка: нужен id") from None
        model = {"chain": Chain, "task": Task, "template": ChainTemplate}.get(t)
        if model is None:
            raise S.ServiceError("Привязка: chain, task или template")
        S._get(db, model, i, {"chain": "Цепочка", "task": "Задача", "template": "Шаблон"}[t])
        item = {"type": t, "id": i}
        if t == "template" and ln.get("label"):
            item["label"] = str(ln["label"]).strip()[:80]
        key = (t, i, item.get("label"))
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def clean_measure(db: Session, measure) -> dict | None:
    if measure in (None, "", {}):
        return None
    if not isinstance(measure, dict):
        raise S.ServiceError("Мера вехи: {target, direction, source}")
    return {"target": _num(measure.get("target"), "Мера вехи"), "direction": _direction(measure.get("direction", "ge")),
            "source": clean_source(db, measure.get("source"), "accum")}


MS_FIELDS = ("name", "day", "note", "why", "measure", "links", "done")


def create_milestone(db: Session, who: S.Who, goal_id: int, name: str, day, note: str = "", why: str = "",
                     measure=None, links=None) -> Milestone:
    g = get_goal(db, goal_id)
    d = S._day(day)
    if d is None:
        raise S.ServiceError("У вехи нужна дата")
    nm = S._title(name)[:200]
    with S._act(db, who, "goals.milestone", f"Веха «{nm}» к {ru_date(d)} в цели «{g.name}»"):
        m = Milestone(goal_id=g.id, name=nm, day=d, note=str(note or "")[:2000], why=str(why or "")[:2000],
                      measure=clean_measure(db, measure), links=clean_links(db, links),
                      origin="hermes" if who.actor == "hermes" else "me")
        db.add(m)
        db.flush()
    return m


def update_milestone(db: Session, who: S.Who, milestone_id: int, **data) -> Milestone:
    m = S._get(db, Milestone, int(milestone_id), "Веха")
    unknown = [k for k in data if k not in MS_FIELDS]
    if unknown:
        raise S.ServiceError(f"Нет такого поля вехи: {', '.join(unknown)}")
    vals: dict = {}
    if "name" in data:
        vals["name"] = S._title(data["name"])[:200]
    if "day" in data:
        vals["day"] = S._day(data["day"])
        if vals["day"] is None:
            raise S.ServiceError("У вехи нужна дата")
    for k in ("note", "why"):
        if k in data:
            vals[k] = str(data[k] or "")[:2000]
    if "measure" in data:
        vals["measure"] = clean_measure(db, data["measure"])
    if "links" in data:
        vals["links"] = clean_links(db, data["links"])
    if "done" in data:
        vals["done"] = bool(data["done"])
        vals["done_at"] = utcnow() if vals["done"] else None
    changed = {k: v for k, v in vals.items() if getattr(m, k) != v}
    if not changed:
        return m
    summary = (f"Веха «{m.name}» выполнена" if changed.get("done") else
               f"Веха «{m.name}»: снял отметку" if "done" in changed and not changed["done"] else
               f"Веха «{m.name}»: изменил " + ", ".join({"name": "название", "day": "дату", "note": "описание",
                                                        "why": "«Откуда даты»", "measure": "меру", "links": "привязки",
                                                        "done_at": "отметку"}.get(k, k) for k in changed))
    with S._act(db, who, "goals.milestone", summary):
        for k, v in changed.items():
            setattr(m, k, v)
    return m


def delete_milestone(db: Session, who: S.Who, milestone_id: int) -> None:
    m = S._get(db, Milestone, int(milestone_id), "Веха")
    with S._act(db, who, "goals.milestone", f"Удалил веху «{m.name}»"):
        for v in db.scalars(select(GoalValue).where(GoalValue.milestone_id == m.id)):
            db.delete(v)
        db.flush()
        db.delete(m)


def preview(db: Session, data: dict) -> dict:
    """Как Task Hub посчитает несохранённую цель — правая колонка формы «+ Цель»."""
    draft = {k: v for k, v in (data or {}).items() if k in GOAL_FIELDS}
    draft["name"] = draft.get("name") or "Новая цель"
    try:
        dms = _clean_draft_ms((data or {}).get("milestones"))
    except S.ServiceError as e:
        return {"error": e.message}
    try:
        vals = _clean_goal(db, draft)
    except S.ServiceError as e:
        return {"error": e.message}
    vals.setdefault("direction", "ge")
    vals.setdefault("unit", "")
    vals.setdefault("source", {"type": "manual"})
    if vals["source"]["type"] == "manual" and data.get("value") not in (None, ""):
        try:
            vals["source"] = {"type": "manual", "value": _num(data["value"], "Значение")}
        except S.ServiceError as e:
            return {"error": e.message}
    g = Goal(**vals, state="active", is_main=False, created_at=utcnow())
    base = db.get(Goal, int(data["id"])) if str(data.get("id") or "").isdigit() else None
    if base is not None:
        # правка цели: считаем по её значениям и вехам, но в базу ничего не пишем
        g.id, g.created_at, g.is_main = base.id, base.created_at, base.is_main
        db.expunge(base)
    try:
        # вехи из формы: у новой цели «результат по вехам» прогресс и дайджест считаются по ним
        out = evaluate(db, g, full=False, draft_ms=[
            {"id": None, "name": m["name"], "day": m["day"].isoformat(), "done": False,
             "signal": _sig("none", "")} for m in sorted(dms, key=lambda x: x["day"])])
        out["source_text"] = source_text(db, g) if g.kind != "result" else (
            "Вехи отмечаете вы галочкой на странице цели или Гермес по вашим словам: «сдал тест A2».")
    finally:
        if base is not None:
            db.rollback()
    return out


def sources(db: Session) -> list[dict]:
    """Реестры для выбора источника: вкладки, поля-числа и деньги, поля-даты."""
    out = []
    for r in db.scalars(select(R.Registry).order_by(R.Registry.pos, R.Registry.id)):
        fields = R.fields_of(db, r.id)
        out.append({"id": r.id, "name": r.name, "count": len(R._rows(db, r.id)),
                    "views": [{"id": v.id, "name": v.name} for v in
                              db.scalars(select(RegView).where(RegView.registry_id == r.id).order_by(RegView.pos))],
                    "numbers": [{"id": f.id, "name": f.name, "kind": f.kind} for f in fields if f.kind in ("money", "number")],
                    "dates": [{"id": f.id, "name": f.name} for f in fields if f.kind in ("date", "reminder")]})
    return out


def links_options(db: Session) -> dict:
    """Что можно привязать к вехе: цепочки, шаблоны (ещё не запущенная цепочка) и задачи беклога и дня."""
    from .models import BACKLOG, PLANNED

    return {
        "chains": [{"id": c.id, "name": c.name} for c in S.list_chains(db)],
        "templates": [{"id": t.id, "name": t.name} for t in db.scalars(select(ChainTemplate).order_by(ChainTemplate.id))],
        "tasks": [{"id": t.id, "title": t.title} for t in db.scalars(
            select(Task).where(Task.state.in_((BACKLOG, PLANNED)), Task.kind == "task").order_by(Task.id.desc()).limit(200))],
    }


# ---------------- расписание ----------------

def tick(db: Session) -> dict:
    """Раз в 10 минут: снимок значения по реестру на сегодня (вне истории) и «достигнута» у накоплений."""
    today = S.today(db)
    ctx = Ctx(db, today)
    snaps, reached = 0, 0
    for g in active_goals(db):
        if g.kind != "rate" and (g.source or {}).get("type") in ("reg", "ratio"):
            v = current_value(ctx, g).get("value")
            if v is not None:
                row = db.scalar(select(GoalValue).where(GoalValue.goal_id == g.id, GoalValue.auto.is_(True),
                                                        GoalValue.day == today).limit(1))
                if row is None:
                    db.add(GoalValue(goal_id=g.id, day=today, value=v, auto=True))
                    snaps += 1
                elif row.value != v:
                    row.value = v
                db.flush()
        if g.kind in ("accum", "result"):
            e = evaluate(db, g, today, ctx, full=False)
            if e["signal"]["level"] == "done":
                close_goal(db, S.SYSTEM, g.id, reached=True)
                reached += 1
    return {"snapshots": snaps, "reached": reached}


def replan_prompt(db: Session, g: Goal) -> str:
    return (f"Пересчитай вехи цели «{g.name}» (goal_id={g.id}). Возьми get_goal: цель, срок, правила расчёта, "
            "нынешние вехи и привязанные цепочки. Разложи цель от срока назад строго по правилам и принеси одно "
            "предложение propose_changes с goal_id: create_milestone для новых вех, update_milestone для тех, где "
            "меняется дата, delete_milestone для лишних. У каждой вехи заполни why — «Откуда даты»: какое правило дало "
            "дату. Сам ничего не меняй, только предложение. Ответь мне в двух строках, что предлагаешь.")
