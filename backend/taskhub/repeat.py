"""Повтор задачи (1.9.8): правило, словами, следующая дата.

Правило лежит у задачи (Task.repeat):
  every — day | week | month | year; n — раз в сколько; days — дни недели 1..7 (пн..вс), только у недели по календарю;
  dom — число месяца, на которое вставала задача (31 в коротком месяце — последний день);
  base — plan (по календарю) | done (от дня, когда сделали);
  at — день этого раза по расписанию: перенос задачи на другой день расписание не сдвигает.

Открытая задача у повтора всегда одна: следующая создаётся по «Готово» (services.complete_task), а не сделанная к
следующему разу сама встаёт на него с отметкой «пропущено N раз» (services.run_carry). То же самое словами и датой считает
frontend/src/repeat.ts — обе стороны сверяются по одной таблице e2e/tests/repeat-cases.json.
"""
from __future__ import annotations

import calendar
from datetime import date, timedelta

EVERY = ("day", "week", "month", "year")
WD = ("пн", "вт", "ср", "чт", "пт", "сб", "вс")
MAX_N = 99
FORMS = {  # каждый/каждую/каждые …, через …
    "day": ("каждый день", "день", "дня", "дней"), "week": ("каждую неделю", "неделю", "недели", "недель"),
    "month": ("каждый месяц", "месяц", "месяца", "месяцев"), "year": ("каждый год", "год", "года", "лет"),
}


def _plural(n: int, one: str, few: str, many: str) -> str:
    a, b = n % 100, n % 10
    if 10 < a < 20:
        return many
    return one if b == 1 else few if 1 < b < 5 else many


def add_months(d: date, n: int, dom: int | None = None) -> date:
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    return date(y, m, min(dom or d.day, calendar.monthrange(y, m)[1]))


def clean(rule, at: date) -> dict | None:
    """Правило с экрана или от Гермеса → то, что хранится. ValueError — чего не хватает, словами."""
    if not rule or (isinstance(rule, dict) and rule.get("every") in (None, "", "none")):
        return None
    if not isinstance(rule, dict) or rule.get("every") not in EVERY:
        raise ValueError(f"Повтор: every — {', '.join(EVERY)} или none")
    every = rule["every"]
    try:
        n = int(rule.get("n") or 1)
        days = sorted({int(x) for x in rule.get("days") or []})
    except (TypeError, ValueError):
        raise ValueError("Повтор: n — целое число, days — дни недели 1..7") from None
    if not 1 <= n <= MAX_N:
        raise ValueError(f"Повтор: раз в 1–{MAX_N}")
    if any(not 1 <= x <= 7 for x in days):
        raise ValueError("Повтор: дни недели — 1 (пн) … 7 (вс)")
    base = rule.get("base") or "plan"
    if base not in ("plan", "done"):
        raise ValueError("Повтор: base — plan (по календарю) или done (от дня, когда сделали)")
    out = {"every": every, "n": n, "base": base, "at": at.isoformat()}
    if every == "week" and base == "plan":
        out["days"] = days or [at.isoweekday()]
    if every in ("month", "year"):
        dom = rule.get("dom")
        out["dom"] = dom if isinstance(dom, int) and 1 <= dom <= 31 else at.day
    return out


def first_day(rule: dict, today: date) -> date:
    """На какой день встаёт задача без даты: ближайший подходящий, у недели и числа месяца — не раньше сегодня."""
    if rule.get("base", "plan") == "plan":
        if rule.get("every") == "week" and rule.get("days"):
            return next(d for d in (today + timedelta(days=k) for k in range(7)) if d.isoweekday() in rule["days"])
        if rule.get("every") == "month" and isinstance(rule.get("dom"), int):
            d = add_months(today, 0, rule["dom"])
            return d if d >= today else add_months(today, 1, rule["dom"])
    return today


def step(rule: dict, d: date) -> date:
    """Следующий раз по расписанию после дня d (d — день из расписания)."""
    n, every = rule["n"], rule["every"]
    if every == "day":
        return d + timedelta(days=n)
    if every == "week":
        days = rule.get("days")
        if not days:
            return d + timedelta(days=7 * n)
        later = [x for x in days if x > d.isoweekday()]
        monday = d - timedelta(days=d.isoweekday() - 1)
        return monday + timedelta(days=later[0] - 1) if later else monday + timedelta(days=7 * n + days[0] - 1)
    return add_months(d, n * (12 if every == "year" else 1), rule.get("dom"))


def after(rule: dict, today: date) -> date:
    """Когда следующий раз, если этот закрыть сегодня: по календарю — первый день расписания позже и этого раза, и
    сегодня; «от дня, когда сделали» — отсчёт от сегодня."""
    if rule["base"] == "done":
        free = {k: v for k, v in rule.items() if k not in ("dom", "days")}
        return step(free, today)
    d = step(rule, date.fromisoformat(rule["at"]))
    while d <= today:
        d = step(rule, d)
    return d


def passed(rule: dict, today: date) -> list[date]:
    """Разы по расписанию, которые наступили после этого, сегодня включительно. От дня выполнения — не наступают."""
    if rule["base"] == "done":
        return []
    out, d = [], step(rule, date.fromisoformat(rule["at"]))
    while d <= today:
        out.append(d)
        d = step(rule, d)
    return out


def text(rule: dict) -> str:
    """«каждый пн», «по будням», «каждые 2 недели: пн, чт», «каждый месяц, 5-го», «через 30 дней после выполнения»."""
    n, every = rule["n"], rule["every"]
    whole, one, few, many = FORMS[every]
    if rule["base"] == "done":
        return f"через {'' if n == 1 else f'{n} '}{_plural(n, one, few, many)} после выполнения"
    each = whole if n == 1 else f"{'каждый' if every != 'week' else 'каждую'} {n} {one}" if _plural(n, "1", "", "") else \
        f"каждые {n} {_plural(n, one, few, many)}"
    if every == "week":
        days = rule.get("days") or []
        if n == 1:
            if days == [1, 2, 3, 4, 5]:
                return "по будням"
            if days == [6, 7]:
                return "по выходным"
            if len(days) == 7:
                return "каждый день"
            if len(days) == 1:
                return f"{('каждый', 'каждый', 'каждую', 'каждый', 'каждую', 'каждую', 'каждое')[days[0] - 1]} {WD[days[0] - 1]}"
        return f"{each}: {', '.join(WD[x - 1] for x in days)}"
    if every == "month":
        return f"{each}, {rule['dom']}-го"
    return each


def view(rule: dict | None, today: date) -> dict | None:
    if not rule:
        return None
    return {**rule, "text": text(rule), "next": after(rule, today).isoformat() if rule["base"] == "plan" else None}


def times(n: int) -> str:
    """«1 раз», «2 раза», «5 раз»."""
    return f"{n} {_plural(n, 'раз', 'раза', 'раз')}"
