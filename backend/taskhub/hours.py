"""«Часы в дне» (1.9.10): сколько дел запланировано и сколько на них есть времени.

Время — часы утра, дня и вечера из настроек. Сколько займёт задача — оценка пунктов чек-листа, а без них оценка самой
задачи; у многодневной она делится поровну на её дни. Задачи без оценки в сумму не входят, их число видно рядом.
В заголовке части дня — весь план, сделанное тоже. Предупреждение на сегодня считает от текущего времени: хватит ли
оставшихся часов на оставшиеся дела. Само ничего не переносит: подсказывает одну задачу, которую можно сдвинуть."""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import clock
from . import services as S
from .models import DONE, PARTS, Link, Task

WARN_FROM = 5  # минут: меньше — не о чем говорить
IN_PART = {"morning": "Утром", "day": "Днём", "evening": "Вечером", None: "Сегодня"}


def _min(hhmm: str) -> int:
    return int(hhmm[:2]) * 60 + int(hhmm[3:])


def words(n: int) -> str:
    """90 → «1 ч 30 мин»."""
    h, m = divmod(int(n), 60)
    return f"{h} ч {m} мин" if h and m else f"{h} ч" if h else f"{m} мин"


def span(part: list[str]) -> tuple[int, int]:
    """Начало и конец части дня в минутах; «21:00–00:00» кончается в полночь."""
    a, b = _min(part[0]), _min(part[1])
    return a, (b + 1440 if b < a else b)


def days_of(i: dict) -> int:
    if not i["until_day"] or not i["day"]:
        return 1
    return max(1, (date.fromisoformat(i["until_day"]) - date.fromisoformat(i["day"])).days + 1)


def of_task(i: dict) -> tuple[int | None, int]:
    """Минут на этот день: всего (None — оценки нет) и осталось."""
    cl, n = i["checklist"], days_of(i)
    listed = (cl or {}).get("est_min") or 0
    full = listed or i["estimate_min"]
    if not full:
        return None, 0
    if i["state"] == DONE:
        left = 0
    elif listed:
        left = cl["left_min"]
    else:  # пункты без оценок: 12 из 20 сделано — осталось две пятых
        left = full * (1 - cl["done"] / cl["total"]) if cl else full
    return max(1, round(full / n)), round(left / n)


def view(db: Session, plan: dict) -> dict:
    """Часы для плана дня (S.day_plan): по частям, всего и подсказка. Каждой задаче плана добавляет mins."""
    d, today = date.fromisoformat(plan["day"]), date.fromisoformat(plan["today"])
    now = None
    if d == today:
        t = clock.now(S.tzinfo(db))
        now = t.hour * 60 + t.minute
    parts: dict[str | None, dict] = {}
    for p in (*PARTS, None):
        a, b = span(plan["parts"][p]) if p else (0, 0)
        parts[p] = {"avail": b - a, "planned": 0, "unrated": 0, "left": 0,
                    "left_avail": b - a if now is None else max(0, b - max(a, now)), "ended": now is not None and bool(p) and now >= b}
    left_of: dict[int, int] = {}
    for i in plan["items"]:
        full, left = of_task(i)
        i["mins"] = full
        x = parts[i["part"] if i["part"] in PARTS else None]
        if full is None:
            x["unrated"] += i["state"] != DONE
        else:
            x["planned"] += full
            x["left"] += left
            left_of[i["id"]] = left
    total = {k: sum(x[k] for x in parts.values()) for k in ("avail", "planned", "unrated", "left", "left_avail")}
    return {"parts": {p: {k: parts[p][k] for k in ("avail", "planned", "unrated")} for p in PARTS},
            "none": {k: parts[None][k] for k in ("planned", "unrated")},
            "avail": total["avail"], "planned": total["planned"], "unrated": total["unrated"],
            "hint": _hint(db, plan, parts, total, left_of) if d >= today else None}


def _hint(db: Session, plan: dict, parts: dict, total: dict, left_of: dict[int, int]) -> dict | None:
    """Что не помещается: первая перегруженная часть дня, а если каждая по себе в порядке — день целиком. Часть дня уже
    кончилась — её дела остаются на сегодня и считаются только в общем итоге."""
    part = next((p for p in PARTS if not parts[p]["ended"] and parts[p]["left"] - parts[p]["left_avail"] >= WARN_FROM), None)
    x = parts[part] if part else total
    over = x["left"] - x["left_avail"]
    if over < WARN_FROM:
        return None
    is_today = plan["day"] == plan["today"]
    ends = plan["parts"][part][1] if part else max((plan["parts"][p] for p in PARTS), key=lambda y: span(y)[1])[1]
    out = {"part": part, "over": over, "left_avail": x["left_avail"], "until": ends,
           "cut": is_today and x["left_avail"] < x["avail"], "task": None, "to": None,
           "next_day": (date.fromisoformat(plan["day"]) + timedelta(days=1)).isoformat()}
    from .registries import payment_of

    # оплаты, многодневные, задачи с точным временем и та, что «Сейчас», остаются на месте
    can = [i for i in plan["items"] if i["state"] != DONE and left_of.get(i["id"]) and not i["time"] and days_of(i) == 1 and i["id"] != plan["now_id"]
           and (part is None or i["part"] == part) and payment_of(db, i["id"]) is None]
    if not can:
        return out
    holds = set(db.scalars(select(Link.blocker_id).join(Task, Task.id == Link.blocked_id).where(
        Link.blocker_id.in_([i["id"] for i in can]), Task.state != DONE)))
    # лучше та, что никого не держит; из них — самая короткая, которой хватает, иначе самая длинная
    best = min(can, key=lambda i: (i["id"] in holds, left_of[i["id"]] < over,
                                   left_of[i["id"]] if left_of[i["id"]] >= over else -left_of[i["id"]]))
    mins = left_of[best["id"]]
    out["task"] = {"id": best["id"], "title": best["title"], "mins": mins}
    if part:
        later = PARTS[PARTS.index(part) + 1:]
        out["to"] = next((p for p in later if parts[p]["left_avail"] - parts[p]["left"] >= mins), None)
    return out


def text(hint: dict, day_word: str = "") -> str:
    """«Днём не поместится 1 ч» — для дайджеста и Гермеса; о причине, если время уже ушло: «до 18:00 осталось 3 ч»."""
    s = f"{IN_PART[hint['part']] if hint['part'] or not day_word else day_word} не поместится {words(hint['over'])}"
    if hint["cut"]:
        s += f": до {hint['until']} осталось {words(hint['left_avail'])}" if hint["left_avail"] else ": время на сегодня вышло"
    return s


def digest_line(db: Session, plan: dict) -> str | None:
    h = view(db, plan)["hint"]
    if h is None:
        return None
    return text({**h, "cut": False}) + (f". Можно сдвинуть «{h['task']['title']}» ({words(h['task']['mins'])})." if h["task"] else ".")
