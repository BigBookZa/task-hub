"""Строка состояния Гермеса: текущие дела по событиям плагина Hermes (в памяти, не в базе).

Плагин шлёт события (POST /api/hermes/events):
  hello  — «я на связи», раз в 30 с;
  start  — началось дело: job, source (chat | telegram | schedule | api | cli), title (начало сообщения или имя
           задания), task_id, run_id (остановить через /v1/runs/{id}/stop), cron_id (отменить задание);
  state  — дело в состоянии think | write | work | wait; для work — tool и args, для wait — what;
  end    — дело закончилось: ok, error.
Здесь события сводятся в список дел с человеческими словами — без имён инструментов.
"""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Callable

STATES = ("think", "write", "work", "wait")
RANK = {"error": 0, "wait": 1, "work": 2, "write": 3, "think": 4, "done": 5}
SOURCES = {"chat", "telegram", "schedule", "api", "cli"}

ONLINE_SEC = 90      # нет вестей дольше — «не подключён»
DONE_SEC = 15        # сколько висит «Готово»
STALE_SEC = 15 * 60  # дело без вестей дольше — плагин потерял его, убираем
ERRORS_MAX = 5
SERVICE_TOOLS = {"tool_describe", "tool_search"}  # служебные инструменты Hermes: в строке видны, в «Готово» — нет
LOOK_VERBS = ("Смотрит", "Читает", "Ищет", "Сверяется", "Вспоминает", "Работает над делом")  # действия без изменений: в «Готово» уступают изменениям


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def short(text: str | None, n: int = 60) -> str:
    t = " ".join((text or "").split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


@dataclass
class Job:
    id: str
    source: str
    title: str = ""
    task_id: int | None = None
    run_id: str | None = None
    cron_id: str | None = None
    state: str = "think"
    what: str = ""
    tool: str = ""  # какой инструмент Task Hub вызывает сейчас — по нему видно, чьё действие пришло через MCP
    started: float = field(default_factory=time.time)
    state_at: float = field(default_factory=time.time)
    seen: float = field(default_factory=time.monotonic)
    ended: float | None = None       # time.monotonic() конца — для «Готово» и ошибок
    ended_at: float | None = None    # time.time() конца — для журнала
    error: str = ""
    last_work: str = ""
    last_change: str = ""
    session_id: str = ""  # последнее действие, которое что-то меняло, — для «Готово»
    chat_label: str = ""  # в каком чате Task Hub идёт ход: «общий чат», «чат цели «…»»
    chat_link: str = ""


class Activity:
    """Потокобезопасная сводка дел. describe(job, tool, args) -> текст даёт приложение (знает задачи)."""

    def __init__(self, describe: Callable[[Job, str, dict], tuple[str, int | None]] | None = None,
                 clock: Callable[[], float] = time.monotonic):
        self._lock = threading.Lock()
        self._jobs: dict[str, Job] = {}
        self._seen: float | None = None
        self.seen_at: float | None = None  # time.time() последней вести — «не отвечает с …»
        self._clock = clock
        self.describe = describe or (lambda job, tool, args: ("Работает над делом", None))
        self.version = 0
        # сессии чата Task Hub: session_id -> {task_id, run_id}; дело такой сессии — «в чате задачи», его можно остановить
        self._bind: dict[str, dict] = {}

    def bind(self, session_id: str, task_id: int | None, run_id: str | None = None, chat: dict | None = None) -> None:
        with self._lock:
            b = self._bind.setdefault(session_id, {})
            b["task_id"] = task_id
            if run_id:
                b["run_id"] = run_id
            if chat:
                b["chat"] = chat
            for job in self._jobs.values():
                if job.session_id == session_id and job.ended is None:
                    job.source = "chat"
                    job.task_id = task_id or job.task_id
                    if run_id:
                        job.run_id = run_id
                    if b.get("chat"):
                        job.chat_label, job.chat_link = b["chat"].get("label", ""), b["chat"].get("link", "")
            self.version += 1

    # ---------- события ----------

    def feed(self, ev: dict) -> None:
        kind = ev.get("type")
        now = self._clock()
        with self._lock:
            self._seen = now
            self.seen_at = time.time()
            if kind == "hello":
                return
            jid = str(ev.get("job") or "")[:120]
            if not jid:
                raise ValueError("нет job")
            job = self._jobs.get(jid)
            if kind == "start" or job is None or job.ended is not None and kind != "end":
                src = ev.get("source") if ev.get("source") in SOURCES else (job.source if job else "api")
                job = Job(id=jid, source=src, seen=now)
                self._jobs[jid] = job
            job.seen = now
            for k in ("title", "run_id", "cron_id", "session_id"):
                if ev.get(k):
                    setattr(job, k, str(ev[k])[:200])
            b = self._bind.get(job.session_id) if job.session_id else None
            if b is not None:
                job.source = "chat"
                if b.get("task_id"):
                    job.task_id = b["task_id"]
                if b.get("run_id"):
                    job.run_id = b["run_id"]
                if b.get("chat"):
                    job.chat_label, job.chat_link = b["chat"].get("label", ""), b["chat"].get("link", "")
            if isinstance(ev.get("task_id"), int):
                job.task_id = ev["task_id"]
            if kind == "start":
                self._set(job, ev.get("state") if ev.get("state") in STATES else "think", ev.get("what"))
            elif kind == "state":
                st = ev.get("state")
                if st not in STATES:
                    raise ValueError(f"неизвестное состояние {st!r}")
                what = ev.get("what")
                if st == "work" and ev.get("tool"):
                    job.tool = taskhub_tool(str(ev["tool"])) or ""
                    what, tid = self.describe(job, str(ev["tool"]), ev.get("args") if isinstance(ev.get("args"), dict) else {})
                    if tid:
                        job.task_id = tid
                    if str(ev["tool"]).rsplit("__", 1)[-1] not in SERVICE_TOOLS:  # поиск инструментов — не работа
                        job.last_work = what
                    if job.last_work == what and not what.startswith(LOOK_VERBS):
                        job.last_change = what
                self._set(job, st, what)
            elif kind == "end" and ev.get("stopped"):
                self._jobs.pop(jid, None)  # остановили — без «Готово» и без ошибки
            elif kind == "end":
                job.ended, job.ended_at = now, time.time()
                if ev.get("ok", True):
                    job.state = "done"
                else:
                    job.state = "error"
                    job.error = short(ev.get("error") or "Ошибка без описания", 160)
                job.state_at = time.time()
            else:
                raise ValueError(f"неизвестное событие {kind!r}")
            self.version += 1

    def _set(self, job: Job, state: str, what) -> None:
        if state != job.state:
            job.state_at = time.time()
        job.state = state
        if what:
            job.what = short(str(what), 200)

    def reset(self) -> None:
        """Забыть всё, как после запуска (только для проверок в режиме разработки)."""
        with self._lock:
            self._jobs.clear()
            self._seen = self.seen_at = None
            self.version += 1

    def dismiss(self, jid: str) -> bool:
        with self._lock:
            job = self._jobs.get(jid)
            if not job or job.state not in ("error", "done"):
                return False
            del self._jobs[jid]
            self.version += 1
            return True

    def get(self, jid: str) -> Job | None:
        with self._lock:
            return self._jobs.get(jid)

    def origin(self, tool: str) -> str:
        """Откуда попросили о действии, которое Гермес делает сейчас через MCP: chat | telegram | schedule. Плагин молчит
        или дел несколько и не видно, чьё оно, — «mcp»."""
        with self._lock:
            self._gc()
            live = [j for j in self._jobs.values() if j.ended is None]
        src = {j.source for j in live if j.state == "work" and j.tool == tool} or {j.source for j in live}
        return src.pop() if len(src) == 1 and src <= {"chat", "telegram", "schedule"} else "mcp"

    # ---------- сводка ----------

    def online(self) -> bool:
        return self._seen is not None and self._clock() - self._seen <= ONLINE_SEC

    def _gc(self) -> None:
        now = self._clock()
        drop = []
        for j in self._jobs.values():
            if j.state == "done" and j.ended is not None and now - j.ended > DONE_SEC:
                drop.append(j.id)
            elif j.ended is None and now - j.seen > STALE_SEC:
                drop.append(j.id)
        errs = sorted((j for j in self._jobs.values() if j.state == "error"), key=lambda j: j.ended or 0, reverse=True)
        drop += [j.id for j in errs[ERRORS_MAX:]]
        if not self.online():  # связь пропала — живые дела не показываем, ошибки оставляем
            drop += [j.id for j in self._jobs.values() if j.ended is None]
        for jid in set(drop):
            self._jobs.pop(jid, None)
        if drop:
            self.version += 1

    def snapshot(self) -> list[Job]:
        with self._lock:
            self._gc()
            jobs = list(self._jobs.values())
        # важность; среди «ждёт вас» — кто ждёт дольше; среди остальных — кто начал раньше
        return sorted(jobs, key=lambda j: (RANK[j.state], j.state_at if j.state == "wait" else
                                            -(j.ended or 0) if j.state in ("done", "error") else j.started))

    def tick(self) -> int:
        """Версия с учётом истечения «Готово» и пропажи связи — для потока событий."""
        with self._lock:
            self._gc()
            return self.version * 2 + (1 if self.online() else 0)


# ---------- человеческие слова ----------

def text_for(job: Job, task_title: str | None) -> str:
    """Что показывать для дела без инструмента (думает, пишет ответ) и для «Готово»/ошибки."""
    t = f"«{short(task_title, 50)}»" if task_title else ""
    title = short(job.title, 50)
    if job.state == "error":
        return job.error
    if job.state == "done":
        last = job.last_change or job.last_work
        return last and _past(last) or (f"Ответил в чате задачи {t}" if job.source == "chat" and t
                                        else "Ответил в общем чате" if job.source == "chat"
                                        else f"«{title}»" if job.source == "schedule" and title
                                        else "Ответил в Telegram" if job.source == "telegram"
                                        else "Ответил на сообщение" if job.source == "cli" else "Дело закончено")
    if job.state == "work" or job.state == "wait":
        return job.what or ("Ждёт вашего ответа" if job.state == "wait" else "Работает над делом")
    if job.state == "write":
        if job.source == "chat" and t:
            return f"в чате задачи {t}"
        if job.source == "schedule":
            return f"«{title}»" if title else "по расписанию"
        return "ответ в Telegram" if job.source == "telegram" else "ответ"
    # думает
    if job.source == "telegram":
        return f"Разбирает сообщение «{title}» из Telegram" if title else "Разбирает сообщение из Telegram"
    if job.source == "schedule":
        return f"Готовит «{title}»" if title else "Готовит задание по расписанию"
    if job.source == "chat" and t:
        return f"Разбирает ваше сообщение в чате задачи {t}"
    return f"Разбирает сообщение «{title}»" if title else "Разбирает сообщение"


_PAST = [("Отмечает", "Отметил"), ("Добавляет", "Добавил"), ("Записывает", "Записал"), ("Пишет", "Написал"),
         ("Создаёт", "Создал"), ("Меняет", "Изменил"), ("Возвращает", "Вернул"), ("Планирует", "Запланировал"),
         ("Убирает", "Убрал"), ("Разбирает", "Разобрал"), ("Связывает", "Связал"), ("Запускает", "Запустил"),
         ("Откатывает", "Откатил"), ("Смотрит", "Посмотрел"), ("Читает", "Прочитал"), ("Ищет", "Поискал"),
         ("Выполняет", "Выполнил"), ("Работает", "Поработал"), ("Отправляет", "Отправил"), ("Запоминает", "Запомнил"),
         ("Поручает", "Поручил"), ("Настраивает", "Настроил"), ("Готовит", "Подготовил"), ("Собирает", "Собрал")]


def _past(what: str) -> str:
    for a, b in _PAST:
        if what.startswith(a):
            return b + what[len(a):]
    return what


# инструменты Task Hub (MCP): что делает Гермес, человеческими словами
TASKHUB_WORDS = {
    "day_plan": "Смотрит план дня",
    "list_tasks": "Смотрит список задач",
    "get_task": "Читает задачу {task}",
    "list_carry": "Смотрит переносы",
    "list_types": "Смотрит типы задач",
    "list_templates": "Смотрит шаблоны цепочек",
    "list_chains": "Смотрит цепочки",
    "get_chain": "Смотрит цепочку",
    "journal": "Смотрит журнал",
    "get_settings": "Смотрит настройки",
    "create_task": "Создаёт задачу {title}",
    "update_task": "Меняет задачу {task}",
    "complete_task": "Отмечает готовой {task}",
    "reopen_task": "Возвращает в работу {task}",
    "plan_task": "Планирует {task}",
    "set_repeat": "Настраивает повтор {task}",
    "skip_repeat": "Пропускает раз у {task}",
    "wait_answer": "Ставит «Жду ответа» у {task}",
    "answer_received": "Возвращает в план {task}",
    "move_to_backlog": "Убирает в беклог {task}",
    "archive_task": "Убирает в архив {task}",
    "resolve_carry": "Разбирает перенос {task}",
    "add_checklist_item": "Добавляет пункты чек-листа в {task}",
    "check_item": "Отмечает пункты чек-листа в {task}",
    "add_done_note": "Записывает «Что сделано» в {task}",
    "add_comment": "Пишет комментарий к {task}",
    "link_tasks": "Связывает задачи {task} и {task2}",
    "run_template": "Запускает шаблон цепочки {name}",
    "shift_chain": "Сдвигает цепочку",
    "undo": "Откатывает действие",
    "propose_changes": "Готовит предложение на подтверждение {title}",
    "list_proposals": "Смотрит, что ждёт подтверждения",
    "digest": "Собирает дайджест",
    "list_registries": "Смотрит реестры",
    "find_records": "Ищет записи в {registry}",
    "get_record": "Читает запись {record}",
    "create_record": "Добавляет запись в {registry}",
    "update_record": "Меняет запись {record}",
    "mark_paid": "Отмечает «Оплачено» у {record}",
    "list_goals": "Смотрит цели",
    "get_goal": "Смотрит цель",
    "set_goal_value": "Записывает значение цели",
    "set_milestone_done": "Отмечает веху цели",
    "search_articles": "Ищет в справочнике",
    "get_article": "Читает статью справочника",
    "propose_article_edit": "Готовит правку статьи",
    "comment_article": "Пишет комментарий к статье",
}

# встроенные инструменты Hermes — по началу имени
HERMES_WORDS = [
    # служебные инструменты Hermes: ищут и описывают отложенные инструменты (живая проба 21.12.2026, cron)
    ("tool_describe", "Смотрит, какие инструменты есть"), ("tool_search", "Ищет нужный инструмент"),
    ("web_", "Ищет в интернете"), ("browser", "Работает в браузере"), ("terminal", "Выполняет команду на сервере"),
    ("execute_code", "Выполняет код"), ("process", "Выполняет команду на сервере"),
    ("read_file", "Читает файлы"), ("write_file", "Работает с файлами"), ("patch", "Работает с файлами"),
    ("search_files", "Ищет в файлах"), ("send_message", "Отправляет сообщение"), ("memory", "Запоминает"),
    ("session_search", "Вспоминает прошлые разговоры"), ("todo", "Планирует шаги"),
    ("delegate", "Поручает часть работы помощнику"), ("cronjob", "Настраивает расписание"),
    ("vision", "Смотрит картинку"), ("image", "Работает с картинкой"), ("text_to_speech", "Готовит голосовое"),
    ("skill", "Сверяется с навыком"),
]


def taskhub_tool(tool: str) -> str | None:
    """Имя инструмента Task Hub без префикса MCP-сервера (mcp_taskhub_check_item → check_item)."""
    for name in sorted(TASKHUB_WORDS, key=len, reverse=True):
        if tool == name or tool.endswith("_" + name) or tool.endswith("__" + name) or tool.endswith("." + name):
            return name
    return None


def hermes_words(tool: str) -> str:
    low = tool.lower()
    for pre, words in HERMES_WORDS:
        if low.startswith(pre) or ("_" + pre) in low:
            return words
    return "Работает над делом"
