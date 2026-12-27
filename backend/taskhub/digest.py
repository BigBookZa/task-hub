"""Дайджесты: текст Task Hub собирает из данных (инструмент MCP digest) и в час из настроек отправляет сам — тем же
путём, что «можно начинать»: webhook Гермеса без модели (notices.py).

До 1.8.5 их слали задания Гермеса по расписанию; на сервере у его профиля taskhub нет Telegram, и ни один не дошёл.
Гермесу осталось одно задание — «Task Hub · Цели»: там нужна модель. Оно готовит предложение до утреннего дайджеста,
а дайджест показывает его строкой, поэтому Telegram заданию не нужен. Task Hub заводит, меняет и убирает его сам через
API-сервер Hermes (/api/jobs), прежние задания дайджестов удаляет. Чужих заданий не трогает: только с этим префиксом.
"""
from __future__ import annotations

import logging
import threading
import time
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import clock
from . import services as S
from .hermes_client import Hermes, HermesError
from .models import DONE, Notice
from .notices import add, known, utc
from .repeat import times

log = logging.getLogger("taskhub")
PREFIX = "Task Hub · "
KINDS = {"morning": "Утренний дайджест", "evening": "Вечерний дайджест"}
GOALS_JOB = "Цели"
SILENT = "[SILENT]"
LIMIT = 3900  # сообщение Telegram — до 4096 знаков
# в свой час не вышло — догоняем, но не дольше: план нужен до обеда, а итог дня ночью ни к чему
LATE = {"morning": timedelta(hours=6), "evening": timedelta(hours=2)}
GOALS_BEFORE = 15  # минут до утреннего дайджеста: Гермес успевает предложить шаг по цели
WEEKDAY = ["понедельник", "вторник", "среду", "четверг", "пятницу", "субботу", "воскресенье"]
MONTH = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября",
         "декабря"]
PART = {"morning": "Утро", "day": "День", "evening": "Вечер", None: "Без части дня"}  # в тексте — со строчной: «· утро: …»


def _n(k: int, one: str, few: str, many: str) -> str:
    if k % 10 == 1 and k % 100 != 11:
        return f"{k} {one}"
    if k % 10 in (2, 3, 4) and k % 100 not in (12, 13, 14):
        return f"{k} {few}"
    return f"{k} {many}"


def _tasks(k: int) -> str:
    return _n(k, "задача", "задачи", "задач")


def _q(items: list[dict], n: int = 4, note=lambda i: "") -> str:
    out = ", ".join(f"«{i['title']}»{note(i)}" for i in items[:n])
    return out + (f" и ещё {len(items) - n}" if len(items) > n else "")


def _carried(items: list[dict], today: date) -> str:
    """«Со вчера» — только о вчерашнем; что застряло раньше — с датой, когда было в плане."""
    yesterday = (today - timedelta(days=1)).isoformat()

    def since(i: dict) -> str:
        day = i["carried_from"]
        return f" (с {day[8:]}.{day[5:7]})" if day and day < yesterday else ""

    head = "Не закрыт" if any(since(i) for i in items) else "Со вчера не закрыт"
    return f"{head}{'а' if len(items) == 1 else 'ы'}: {_q(items, note=since)}"


def _line(i: dict) -> str:
    s = i["title"]
    if i.get("time"):
        s += f" ({i['time']})"
    if i.get("wait"):
        s += f" — ждали ответа{': ' + i['wait']['who'] if i['wait']['who'] else ''}"
    if i.get("missed"):
        s += f" — пропущено {times(i['missed'])}"
    hard = [w for w in i.get("waiting") or [] if w.get("hard")]
    if hard:
        s += f" — ждёт «{hard[0]['title']}»"
    return s


def compose(db: Session, kind: str) -> dict:
    if kind not in KINDS:
        raise S.ServiceError("kind: morning или evening")
    d = S.today(db)
    if kind == "morning":
        plan = S.day_plan(db, d)
        items = [i for i in plan["items"] if i["state"] != DONE]
        lines = [f"Доброе утро. План на {WEEKDAY[d.weekday()]}, {d.day} {MONTH[d.month - 1]} — {_tasks(len(items))}."
                 if items else "Доброе утро. На сегодня в плане пусто."]
        for part in ("morning", "day", "evening", None):
            got = [i for i in items if i["part"] == part]
            if got:
                lines.append(f"· {PART[part].lower()}: " + "; ".join(_line(i) for i in got[:6])
                             + (f"; ещё {len(got) - 6}" if len(got) > 6 else ""))
        from .hours import digest_line as hours_line

        over = hours_line(db, plan)
        if over:
            lines.append(over)
        if plan["carry"]:
            lines.append(f"{_carried(plan['carry'], d)} — решите в «Переносах»: сегодня, завтра или в беклог.")
        from .registries import digest_line  # здесь: registries сам зовёт services

        pay = digest_line(db, d)
        if pay:
            lines.append(pay)
        from .goals import digest_lines as goal_lines

        lines.extend(goal_lines(db, d))
        from .backup import problem as backup_problem

        bad = backup_problem(db)
        if not items and not plan["carry"]:
            backlog = len(S.list_tasks(db, state="backlog", kind="task"))
            if backlog:
                lines.append(f"В беклоге {_tasks(backlog)} — можно взять что-то на сегодня.")
        if bad:
            lines.append(bad)
    else:
        plan = S.day_plan(db, d)
        done = [i for i in plan["items"] if i["state"] == DONE]
        left = [i for i in plan["items"] if i["state"] != DONE]
        total = len(plan["items"])
        lines = [f"Итог дня: сделано {len(done)} из {total}." if total else "Итог дня: в плане сегодня ничего не было."]
        if done:
            lines.append(f"Готово: {_q(done, 5)}.")
        # у повтора завтра следующий раз — в «Переносы» он не уйдёт, останется один и с отметкой о пропуске
        next_day = (d + timedelta(days=1)).isoformat()
        again = [i for i in left if i["repeat"] and i["repeat"]["next"] == next_day]
        left = [i for i in left if i not in again]
        if again:
            lines.append(f"Не сделано, завтра снова: {_q(again, 5)}.")
        if left:
            lines.append(f"Не закрыто — в {S.get_settings(db)['carry_at']} уйдёт в «Переносы»: {_q(left, 5)}.")
        tomorrow = [i for i in S.day_plan(db, d + timedelta(days=1))["items"] if i["state"] != DONE]
        if tomorrow:
            lines.append(f"Завтра — {_tasks(len(tomorrow))}: {_q(tomorrow, 3)}.")
        else:
            lines.append("На завтра пока ничего не запланировано.")
    return {"kind": kind, "day": d.isoformat(), "text": "\n".join(lines)}


def trim(text: str, limit: int = LIMIT) -> str:
    if len(text) <= limit:
        return text
    tail = "\n… остальное — в Task Hub."
    head = text[:limit - len(tail)]
    nl = head.rfind("\n")
    return (head[:nl] if nl > limit // 2 else head.rstrip()) + tail


def tick(db: Session) -> list[str]:
    """Раз в полминуты: час дайджеста наступил, а за сегодня его ещё не было — собрать и поставить в очередь. Отправит и
    при отказе повторит notices.send_due. Не работал сервис в этот час — догоняем не дольше LATE."""
    st, now = S.get_settings(db), clock.now(S.tzinfo(db))
    out = []
    for kind, title in KINDS.items():
        hh, mm = (int(x) for x in st[f"digest_{kind}"].split(":"))
        due = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
        key = f"digest_{kind}:{now.date()}"
        if not st[f"digest_{kind}_on"] or not due <= now < due + LATE[kind] or known(db, key):
            continue
        try:
            text = compose(db, kind)["text"]
        except Exception:  # ошибка в данных не должна снова оставить без дайджеста молча
            log.exception("digest %s", kind)
            text = f"{title} не собрался: ошибка в данных. План — в Task Hub."
        add(db, f"digest_{kind}", trim(text), now=True, limit=LIMIT, key=key, until=utc(due + LATE[kind]))
        out.append(kind)
    return out


def last(db: Session, kind: str) -> dict | None:
    """Последний дайджест этого вида — дошёл ли и если нет, то почему."""
    n = db.scalar(select(Notice).where(Notice.kind == f"digest_{kind}").order_by(Notice.id.desc()).limit(1))
    return n and {"at": S._dt(n.sent_at or n.created_at), "ok": n.sent_at is not None, "error": n.error}


def goals_prompt() -> str:
    """Предложение по цели видно в утреннем дайджесте; повторять ли его каждый день, решает «Настойчивость» (goals.py)."""
    return ("Это задание Task Hub: подталкивание по целям. Вызови list_goals. Если ни одна цель не отстаёт (signal.level "
            "не behind и не red) — ответь ровно " + SILENT + " и больше ничего. "
            "Иначе для самой отстающей вехи главной цели (или другой отстающей цели) возьми get_goal. Если по этой цели "
            "уже есть ждущее предложение (proposals) — ответь ровно " + SILENT + ". Нет — посчитай по темпу привязанных "
            "цепочек, когда веха закроется, и предложи одно действие, которое возвращает в план (запустить цепочку из "
            "шаблона, поставить задачу на ближайший день, сдвинуть веху) — одним propose_changes с goal_id. title — одна "
            "фраза для утреннего дайджеста: что сделать и что это даст («Запустить партию в четверг: веха закроется 1.02, "
            "а не 10.02»). Пользователю отдельно не пиши: предложение покажет дайджест, кнопка «Подтвердить» — в Task Hub.")


def at(hh: int, mm: int, tz: str, hermes_tz: str = "") -> tuple[int, int]:
    """Время hh:mm пользователя (tz) — во времени Hermes. Пусто — Hermes сам учитывает пояс задания.
    Нужен Hermes, который поле timezone задания не хранит (0.21) и ведёт расписание по поясу своего сервера."""
    if not hermes_tz or hermes_tz == tz:
        return hh, mm
    t = datetime.now(ZoneInfo(tz)).replace(hour=hh, minute=mm, second=0, microsecond=0).astimezone(ZoneInfo(hermes_tz))
    return t.hour, t.minute


def wanted(db: Session, hermes_tz: str = "") -> dict[str, dict]:
    """Задания, которые должны быть у Гермеса: только «Цели», пока есть цели и настойчивость не «мягко»."""
    from .goals import active_goals

    st = S.get_settings(db)
    if st["goal_push"] == "soft" or not active_goals(db):
        return {}
    hh, mm = (int(x) for x in st["digest_morning"].split(":"))
    m = (hh * 60 + mm - GOALS_BEFORE) % (24 * 60)
    hh, mm = at(m // 60, m % 60, st["tz"], hermes_tz)
    name = PREFIX + GOALS_JOB
    return {name: {"name": name, "schedule": f"{mm} {hh} * * *", "timezone": hermes_tz or st["tz"], "deliver": "local",
                   "prompt": goals_prompt()}}


def job_result(job: dict) -> tuple[bool | None, str | None]:
    """Чем кончился последний запуск задания Гермеса: (прошёл ли, почему нет). Пусто — ещё не запускалось."""
    s = job.get("last_status")
    if s == "ok":
        return True, None
    why = str(job.get("last_error") or job.get("last_delivery_error") or s or "")
    # до 1.8.5 задание требовало Telegram и поэтому не запускалось: эта причина уже ни о чём
    if s in (None, "running", "delivery_queued") or (s == "blocked_config" and "telegram" in why.lower()):
        return None, None
    return False, why[:200]


class DigestSync:
    """Сверка задания «Цели» у Гермеса с настройками."""

    def __init__(self, SM, hermes: Hermes, hermes_tz: str = ""):
        self.SM, self.hermes, self.hermes_tz = SM, hermes, hermes_tz
        self.state: dict = {"ok": None, "at": None, "error": None}
        self._lock = threading.Lock()

    def run(self) -> dict:
        with self._lock:
            if not self.hermes.configured:
                self.state = {"ok": False, "at": time.time(), "error": "Гермес не подключён"}
                return self.state
            try:
                with self.SM() as db:
                    want = wanted(db, self.hermes_tz)
                have = {j.get("name"): j for j in self.hermes.jobs() if str(j.get("name", "")).startswith(PREFIX)}
                for name, body in want.items():
                    j = have.pop(name, None)
                    if j is None:
                        self.hermes.call("POST", "/api/jobs", body)
                        continue
                    sched = j.get("schedule")
                    expr = sched.get("expr") if isinstance(sched, dict) else sched
                    same = (expr == body["schedule"] and j.get("prompt") == body["prompt"]
                            and (j.get("timezone") or body["timezone"]) == body["timezone"]
                            and j.get("deliver") == body["deliver"] and j.get("enabled", True))
                    if not same:
                        self.hermes.call("PATCH", f"/api/jobs/{j['id']}", {**body, "enabled": True})
                for j in have.values():  # выключено в настройках или осталось от прежних версий — убрать
                    self.hermes.call("DELETE", f"/api/jobs/{j['id']}")
                self.state = {"ok": True, "at": time.time(), "error": None}
            except HermesError as e:
                self.state = {"ok": False, "at": time.time(), "error": e.message}
            return self.state

    def goals(self, down: str | None = None) -> dict:
        """Задание «Цели» для «Настроек»: включено ли, чем кончился последний запуск, когда следующий. Спрашивает Гермеса
        каждый раз: удачная сверка списка заданий ничего не говорит о том, выполняются ли они. down — почему Гермес
        недоступен: тогда второй раз его не ждём."""
        with self.SM() as db:
            on = bool(wanted(db, self.hermes_tz))
        out = {"on": on, "ok": None, "at": None, "error": None, "next": None}
        if not on:
            return out
        if down:
            return {**out, "ok": False, "error": down}
        try:
            job = next((j for j in self.hermes.jobs() if j.get("name") == PREFIX + GOALS_JOB), None)
        except HermesError as e:
            return {**out, "ok": False, "error": e.message}
        if job is None:
            return {**out, "ok": False, "error": self.state["error"] or "задания нет в расписании Гермеса"}
        ok, why = job_result(job)
        return {**out, "ok": ok, "error": why, "at": job.get("last_run_at") if ok is not None else None,
                "next": job.get("next_run_at")}

    def run_async(self) -> None:
        threading.Thread(target=self.run, name="digest-sync", daemon=True).start()
