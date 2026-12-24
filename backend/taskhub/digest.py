"""Дайджесты: текст собирает Task Hub из данных (инструмент MCP digest), присылает Гермес заданием по расписанию.

Задания Hermes («Task Hub · Утренний дайджест», «Task Hub · Вечерний дайджест») Task Hub заводит, меняет и убирает
сам по настройкам — через API-сервер Hermes (/api/jobs). Своих заданий пользователя не трогает: только с этим
префиксом имени.
"""
from __future__ import annotations

import threading
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from . import services as S
from .hermes_client import Hermes, HermesError
from .models import DONE

PREFIX = "Task Hub · "
KINDS = {"morning": "Утренний дайджест", "evening": "Вечерний дайджест"}
GOALS_JOB = "Цели"
SILENT = "[SILENT]"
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


def _q(items: list[dict], n: int = 4) -> str:
    out = ", ".join(f"«{i['title']}»" for i in items[:n])
    return out + (f" и ещё {len(items) - n}" if len(items) > n else "")


def _line(i: dict) -> str:
    s = i["title"]
    if i.get("time"):
        s += f" ({i['time']})"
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
        if plan["carry"]:
            lines.append(f"Со вчера не закрыты: {_q(plan['carry'])} — решите в «Переносах»: сегодня, завтра или в беклог.")
        from .registries import digest_line  # здесь: registries сам зовёт services

        pay = digest_line(db, d)
        if pay:
            lines.append(pay)
        from .goals import digest_lines as goal_lines

        lines.extend(goal_lines(db, d))
        if not items and not plan["carry"]:
            backlog = len(S.list_tasks(db, state="backlog", kind="task"))
            if backlog:
                lines.append(f"В беклоге {_tasks(backlog)} — можно взять что-то на сегодня.")
    else:
        plan = S.day_plan(db, d)
        done = [i for i in plan["items"] if i["state"] == DONE]
        left = [i for i in plan["items"] if i["state"] != DONE]
        total = len(plan["items"])
        lines = [f"Итог дня: сделано {len(done)} из {total}." if total else "Итог дня: в плане сегодня ничего не было."]
        if done:
            lines.append(f"Готово: {_q(done, 5)}.")
        if left:
            lines.append(f"Не закрыто — в {S.get_settings(db)['carry_at']} уйдёт в «Переносы»: {_q(left, 5)}.")
        tomorrow = [i for i in S.day_plan(db, d + timedelta(days=1))["items"] if i["state"] != DONE]
        if tomorrow:
            lines.append(f"Завтра — {_tasks(len(tomorrow))}: {_q(tomorrow, 3)}.")
        else:
            lines.append("На завтра пока ничего не запланировано.")
    return {"kind": kind, "day": d.isoformat(), "text": "\n".join(lines)}


def prompt(kind: str) -> str:
    return (f"Это задание Task Hub: {KINDS[kind].lower()} для пользователя. Вызови инструмент Task Hub digest с "
            f"kind=\"{kind}\" и пришли его поле text как есть — без своих добавлений, заголовков и вопросов. "
            "Ничего не меняй в задачах. Если инструмент недоступен — пришли одну строку: «Task Hub не отвечает, "
            "дайджест не собран».")


def goals_prompt(push: str) -> str:
    """Настойчивость по целям: раз в день — одно предложение, когда веха отстаёт; жёстко — ещё и напоминание о
    неразобранном предложении каждый день, пока пользователь не решит."""
    base = ("Это задание Task Hub: подталкивание по целям. Вызови list_goals. Если ни одна цель не отстаёт (signal.level "
            "не behind и не red) и нет ждущих предложений по целям — ответь ровно " + SILENT + " и больше ничего. "
            "Иначе для самой отстающей вехи главной цели (или другой отстающей цели) возьми get_goal, посчитай по темпу "
            "привязанных цепочек, когда веха закроется, и предложи одно действие, которое возвращает в план (запустить "
            "цепочку из шаблона, поставить задачу на ближайший день, сдвинуть веху) — одним propose_changes с goal_id. "
            "Если по этой цели уже есть ждущее предложение (get_goal → proposals), нового не делай. "
            "Пришли пользователю две строки: прогноз («по темпу веха закроется 10.02 — на 9 дней позже») и что "
            "предлагаешь; кнопка «Подтвердить» — в Task Hub.")
    if push == "hard":
        base += (" Если ждущее предложение по цели уже есть — напомни о нём одной строкой: что предлагается и что "
                 "будет, если не решить сегодня.")
    else:
        base += " Если ждущее предложение уже есть и нового сказать нечего — ответь " + SILENT + "."
    return base


def at(hh: int, mm: int, tz: str, hermes_tz: str = "") -> tuple[int, int]:
    """Время hh:mm пользователя (tz) — во времени Hermes. Пусто — Hermes сам учитывает пояс задания.
    Нужен Hermes, который поле timezone задания не хранит (0.21) и ведёт расписание по поясу своего сервера."""
    if not hermes_tz or hermes_tz == tz:
        return hh, mm
    t = datetime.now(ZoneInfo(tz)).replace(hour=hh, minute=mm, second=0, microsecond=0).astimezone(ZoneInfo(hermes_tz))
    return t.hour, t.minute


def wanted(db: Session, hermes_tz: str = "") -> dict[str, dict]:
    st = S.get_settings(db)
    out = {}
    jtz = hermes_tz or st["tz"]
    push = st.get("goal_push", "daily")
    from .goals import active_goals

    if push in ("daily", "hard") and active_goals(db):
        hh, mm = (int(x) for x in st["digest_morning"].split(":"))
        mm += 15
        hh, mm = at((hh + mm // 60) % 24, mm % 60, st["tz"], hermes_tz)
        out[PREFIX + GOALS_JOB] = {"name": PREFIX + GOALS_JOB, "schedule": f"{mm} {hh} * * *", "timezone": jtz,
                                   "deliver": "telegram", "prompt": goals_prompt(push)}
    for kind, title in KINDS.items():
        if not st.get(f"digest_{kind}_on", True):
            continue
        hh, mm = at(*(int(x) for x in st[f"digest_{kind}"].split(":")), st["tz"], hermes_tz)
        out[PREFIX + title] = {"name": PREFIX + title, "schedule": f"{mm} {hh} * * *", "timezone": jtz,
                               "deliver": "telegram", "prompt": prompt(kind)}
    return out


class DigestSync:
    """Сверка заданий Hermes с настройками. Состояние последней сверки — для экрана настроек."""

    def __init__(self, SM, hermes: Hermes, hermes_tz: str = ""):
        self.SM, self.hermes, self.hermes_tz = SM, hermes, hermes_tz
        self.state: dict = {"ok": None, "at": None, "error": None, "jobs": []}
        self._lock = threading.Lock()

    def run(self) -> dict:
        with self._lock:
            if not self.hermes.configured:
                self.state = {"ok": False, "at": time.time(), "error": "Гермес не подключён", "jobs": []}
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
                for j in have.values():  # выключено в настройках — убрать
                    self.hermes.call("DELETE", f"/api/jobs/{j['id']}")
                jobs = [{"name": j.get("name"), "id": j.get("id"), "next_run_at": j.get("next_run_at"),
                         "schedule": j.get("schedule_display") or j.get("schedule")}
                        for j in self.hermes.jobs() if str(j.get("name", "")).startswith(PREFIX)]
                self.state = {"ok": True, "at": time.time(), "error": None, "jobs": jobs}
            except HermesError as e:
                self.state = {"ok": False, "at": time.time(), "error": e.message, "jobs": []}
            return self.state

    def run_async(self) -> None:
        threading.Thread(target=self.run, name="digest-sync", daemon=True).start()
