"""Модель данных этапа 1: задачи, связи, цепочки, типы и шаблоны, чек-лист, комментарии, история, настройки."""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, use_autoincrement


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


# Состояния задачи. Идея — kind="idea" в состоянии backlog/archived.
BACKLOG, PLANNED, DONE, CARRY, ARCHIVED = "backlog", "planned", "done", "carry", "archived"
STATES = (BACKLOG, PLANNED, DONE, CARRY, ARCHIVED)
PARTS = ("morning", "day", "evening")


class Task(Base):
    __tablename__ = "task"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(300))
    kind: Mapped[str] = mapped_column(String(10), default="task")
    state: Mapped[str] = mapped_column(String(10), default=BACKLOG)
    day: Mapped[date | None] = mapped_column(Date, nullable=True)
    until_day: Mapped[date | None] = mapped_column(Date, nullable=True)
    part: Mapped[str | None] = mapped_column(String(10), nullable=True)
    time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    estimate_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    type_id: Mapped[int | None] = mapped_column(ForeignKey("task_type.id", ondelete="SET NULL"), nullable=True)
    chain_id: Mapped[int | None] = mapped_column(ForeignKey("chain.id", ondelete="SET NULL"), nullable=True)
    chain_pos: Mapped[int | None] = mapped_column(Integer, nullable=True)
    step_label: Mapped[str | None] = mapped_column(String(40), nullable=True)  # «Прокси», «Аккаунты» в полосе цепочки
    hint: Mapped[str | None] = mapped_column(Text, nullable=True)  # своя подсказка задачи, иначе — из типа
    hint_version: Mapped[int | None] = mapped_column(Integer, nullable=True)  # версия подсказки типа на момент «Готово»
    carried_from: Mapped[date | None] = mapped_column(Date, nullable=True)
    carry_count: Mapped[int] = mapped_column(Integer, default=0)
    tag: Mapped[str | None] = mapped_column(String(40), nullable=True)
    sort: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    done_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    repeat: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), nullable=True)  # правило повтора (repeat.py)
    missed: Mapped[int | None] = mapped_column(Integer, nullable=True)  # сколько раз подряд повтор пропущен
    prev_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # прошлый раз этого повтора
    wait_since: Mapped[date | None] = mapped_column(Date, nullable=True)  # «Жду ответа» с этого дня; day — когда вернуть
    wait_for: Mapped[str | None] = mapped_column(String(120), nullable=True)  # от кого

    checklist: Mapped[list[ChecklistItem]] = relationship(
        back_populates="task", cascade="all, delete-orphan", order_by="ChecklistItem.pos", passive_deletes=True
    )
    comments: Mapped[list[Comment]] = relationship(
        back_populates="task", cascade="all, delete-orphan", order_by="Comment.id", passive_deletes=True
    )
    type: Mapped[TaskType | None] = relationship()
    chain: Mapped[Chain | None] = relationship(back_populates="tasks")


class Link(Base):
    """blocker блокирует blocked. hard=False — мягкая связь: можно начать раньше, с предупреждением."""

    __tablename__ = "link"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    blocker_id: Mapped[int] = mapped_column(ForeignKey("task.id", ondelete="CASCADE"))
    blocked_id: Mapped[int] = mapped_column(ForeignKey("task.id", ondelete="CASCADE"))
    hard: Mapped[bool] = mapped_column(Boolean, default=True)


class Chain(Base):
    __tablename__ = "chain"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    template_id: Mapped[int | None] = mapped_column(ForeignKey("chain_template.id", ondelete="SET NULL"), nullable=True)
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    tasks: Mapped[list[Task]] = relationship(back_populates="chain", order_by="Task.chain_pos")


class TaskType(Base):
    """Тип задачи: название по умолчанию, подсказка с версией, чек-лист по умолчанию, оценка, часть дня."""

    __tablename__ = "task_type"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    default_title: Mapped[str] = mapped_column(String(300), default="")
    hint: Mapped[str] = mapped_column(Text, default="")
    hint_version: Mapped[int] = mapped_column(Integer, default=1)
    checklist: Mapped[list] = mapped_column(JSON, default=list)  # [{text, estimate_min, hermes_can}]
    estimate_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    part: Mapped[str | None] = mapped_column(String(10), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    article_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # «Подробнее в Справочнике»


class HintVersion(Base):
    """Прошлые версии подсказки типа. Закрытая задача показывает ту версию, с которой делалась."""

    __tablename__ = "hint_version"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    type_id: Mapped[int] = mapped_column(ForeignKey("task_type.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ChainTemplate(Base):
    __tablename__ = "chain_template"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    steps: Mapped[list[TemplateStep]] = relationship(
        back_populates="template", cascade="all, delete-orphan", order_by="TemplateStep.pos", passive_deletes=True
    )


class TemplateStep(Base):
    __tablename__ = "template_step"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    template_id: Mapped[int] = mapped_column(ForeignKey("chain_template.id", ondelete="CASCADE"))
    pos: Mapped[int] = mapped_column(Integer, default=0)
    type_id: Mapped[int | None] = mapped_column(ForeignKey("task_type.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(300), default="")
    short: Mapped[str] = mapped_column(String(40), default="")
    day_offset: Mapped[int] = mapped_column(Integer, default=0)
    duration_days: Mapped[int] = mapped_column(Integer, default=1)
    part: Mapped[str | None] = mapped_column(String(10), nullable=True)
    link_hard: Mapped[bool] = mapped_column(Boolean, default=True)  # связь со следующим шагом
    article_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # статья шага — у всех задач шага
    template: Mapped[ChainTemplate] = relationship(back_populates="steps")
    type: Mapped[TaskType | None] = relationship()


class ChecklistItem(Base):
    __tablename__ = "checklist_item"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("task.id", ondelete="CASCADE"))
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("checklist_item.id", ondelete="CASCADE"), nullable=True)
    pos: Mapped[float] = mapped_column(Float, default=0)
    text: Mapped[str] = mapped_column(String(500))
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    estimate_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    done_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    assignee: Mapped[str] = mapped_column(String(10), default="me")  # me | hermes
    hermes_can: Mapped[bool] = mapped_column(Boolean, default=False)
    task: Mapped[Task] = relationship(back_populates="checklist")


class Comment(Base):
    __tablename__ = "comment"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("task.id", ondelete="CASCADE"))
    author: Mapped[str] = mapped_column(String(10), default="me")
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    task: Mapped[Task] = relationship(back_populates="comments")


class Change(Base):
    """Одна строка истории. Изменения одного действия объединены group_id."""

    __tablename__ = "change"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[str] = mapped_column(String(32), index=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    actor: Mapped[str] = mapped_column(String(10))  # me | hermes | system
    source: Mapped[str] = mapped_column(String(12))  # web | chat | telegram | schedule | mcp (не видно откуда) | api
    summary: Mapped[str] = mapped_column(String(300))
    detail: Mapped[str | None] = mapped_column(String(300), nullable=True)
    tool: Mapped[str | None] = mapped_column(String(60), nullable=True)
    entity: Mapped[str] = mapped_column(String(30))
    entity_id: Mapped[str] = mapped_column(String(60))
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    op: Mapped[str] = mapped_column(String(8))  # create | update | delete
    before: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    after: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    undone_by: Mapped[str | None] = mapped_column(String(32), nullable=True)
    undo_of: Mapped[str | None] = mapped_column(String(32), nullable=True)


class Setting(Base):
    __tablename__ = "setting"
    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[dict | list | str | int | None] = mapped_column(JSON)


class Proposal(Base):
    """Предложение Гермеса (propose_changes): список действий, которые применятся одной группой после «Подтвердить».
    changes — [{tool, args, label}], в args можно сослаться на результат раньшего действия: "$0" — его id."""

    __tablename__ = "proposal"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    task_id: Mapped[int | None] = mapped_column(ForeignKey("task.id", ondelete="SET NULL"), nullable=True, index=True)
    changes: Mapped[list] = mapped_column(JSON)
    state: Mapped[str] = mapped_column(String(10), default="pending")  # pending | accepted | rejected
    source: Mapped[str] = mapped_column(String(12), default="mcp")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    group_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    goal_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)  # карточка на странице цели
    article_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)  # карточка на статье
    outcome: Mapped[str | None] = mapped_column(String(120), nullable=True)  # «учтено в версии 4»


class ChatThread(Base):
    """Разговор с Гермесом в Task Hub = сессия Hermes. scope — какой это чат: day (общий чат дня), goals, kb,
    registries, pipeline (разделы), task:N, goal:N, article:N, registry:N (объекты). day — дата общего чата дня.
    Разговор закрыт (closed_at) кнопкой «Новый разговор» или когда начался следующий: у дня — новая дата, у раздела
    и объекта — 7 дней тишины. spans — [[начало, конец], …] ходов в UTC: по ним в ленту попадают его действия.
    base — адрес API Hermes, в котором живёт сессия: разговоры другого профиля не показываются."""

    __tablename__ = "chat_thread"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int | None] = mapped_column(ForeignKey("task.id", ondelete="CASCADE"), nullable=True, index=True)
    session_id: Mapped[str] = mapped_column(String(120), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    scope: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    day: Mapped[date | None] = mapped_column(Date, nullable=True)
    title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    msgs: Mapped[int | None] = mapped_column(Integer, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    spans: Mapped[list | None] = mapped_column(JSON, nullable=True)
    base: Mapped[str | None] = mapped_column(String(200), nullable=True)


class Notice(Base):
    """Гермес пишет первым: уходит в Telegram через webhook Hermes (без модели) и остаётся в чате задачи.
    В тихие часы due_at сдвигается на их конец."""

    __tablename__ = "notice"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # unblocked | reminder | digest_morning | digest_evening | payment | balance | watch | test
    kind: Mapped[str] = mapped_column(String(20))
    task_id: Mapped[int | None] = mapped_column(ForeignKey("task.id", ondelete="CASCADE"), nullable=True, index=True)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    due_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    key: Mapped[str | None] = mapped_column(String(80), nullable=True)  # о чём: дайджест за день, задача в её время
    until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # позже отправлять незачем


# ---------- свои реестры (этап 3) ----------

FIELD_KINDS = ("text", "number", "money", "date", "reminder", "status", "flag", "url", "ref", "tasklink")


class Registry(Base):
    """Свой реестр пользователя. opts: board {field_id, card: [field_id]}, avatars, note (подпись внизу таблицы)."""

    __tablename__ = "registry"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    icon: Mapped[str] = mapped_column(String(20), default="table")
    pos: Mapped[float] = mapped_column(Float, default=0)
    opts: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class RegField(Base):
    """Поле реестра. kind — FIELD_KINDS. opts: status {values: [{v, c}]}, ref {registry_id}, reminder {remind,
    repeat}, auto (created | updated) у даты, sub (показывать под названием)."""

    __tablename__ = "reg_field"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    registry_id: Mapped[int] = mapped_column(ForeignKey("registry.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(10))
    pos: Mapped[float] = mapped_column(Float, default=0)
    required: Mapped[bool] = mapped_column(Boolean, default=False)
    unique: Mapped[bool] = mapped_column(Boolean, default=False)
    in_table: Mapped[bool] = mapped_column(Boolean, default=True)
    opts: Mapped[dict] = mapped_column(JSON, default=dict)


class Record(Base):
    """Запись реестра. data — {id поля (строкой): значение}; у «даты с напоминанием» значение —
    {date, repeat, remind, task}. meta — служебное вне смысла записи: notified, pay_task_id, pay_task_for."""

    __tablename__ = "record"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    registry_id: Mapped[int] = mapped_column(ForeignKey("registry.id", ondelete="CASCADE"), index=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)
    pos: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class RegView(Base):
    """Сохранённый фильтр реестра: вкладка над таблицей. filters — [{field_id, op, value}]."""

    __tablename__ = "reg_view"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    registry_id: Mapped[int] = mapped_column(ForeignKey("registry.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    filters: Mapped[list] = mapped_column(JSON, default=list)
    pos: Mapped[float] = mapped_column(Float, default=0)


# ---------- цели (этап 4) ----------

GOAL_KINDS = ("accum", "rate", "level", "result")
PERIODS = ("day", "week", "month")


class Goal(Base):
    """Цель. kind: accum — накопить к сроку (deadline, start_value), rate — держать темп за period с since,
    result — результат по вехам (прогресс — доля отмеченных вех, deadline необязателен),
    level — держать уровень. direction: ge — не меньше, le — не больше. source — откуда значение:
    {type: manual} | {type: reg, registry_id, view_id, measure: count|sum, field_id, date_field_id} |
    {type: ratio, registry_id, num_view_id, den_view_id, min_den, date_field_id}. state: active | reached | closed."""

    __tablename__ = "goal"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(8), default="accum")
    target: Mapped[float] = mapped_column(Float, default=0)
    unit: Mapped[str] = mapped_column(String(40), default="")
    direction: Mapped[str] = mapped_column(String(2), default="ge")
    deadline: Mapped[date | None] = mapped_column(Date, nullable=True)
    start_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    period: Mapped[str | None] = mapped_column(String(6), nullable=True)
    since: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_main: Mapped[bool] = mapped_column(Boolean, default=False)
    state: Mapped[str] = mapped_column(String(10), default="active")
    source: Mapped[dict] = mapped_column(JSON, default=dict)
    rules: Mapped[str] = mapped_column(Text, default="")
    pos: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Milestone(Base):
    """Веха цели. measure — None или {target, direction, source} того же устройства, что у цели.
    links — [{type: chain|task|template, id, label?}]: template — цепочка, которую ещё не запустили.
    done — отмечена вручную. why — «Откуда даты». origin — кто завёл: me | hermes."""

    __tablename__ = "milestone"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    goal_id: Mapped[int] = mapped_column(ForeignKey("goal.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    day: Mapped[date] = mapped_column(Date)
    note: Mapped[str] = mapped_column(Text, default="")
    why: Mapped[str] = mapped_column(Text, default="")
    measure: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    links: Mapped[list] = mapped_column(JSON, default=list)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    done_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    origin: Mapped[str] = mapped_column(String(10), default="me")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GoalValue(Base):
    """Значение цели или вехи на день. auto=False — внёс пользователь или Гермес (в истории, откатывается);
    auto=True — ежедневный снимок значения по реестру (вне истории), из него «ниже порога N дней».
    У темпа значение вручную — за период, в который попадает day."""

    __tablename__ = "goal_value"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    goal_id: Mapped[int] = mapped_column(ForeignKey("goal.id", ondelete="CASCADE"), index=True)
    milestone_id: Mapped[int | None] = mapped_column(ForeignKey("milestone.id", ondelete="CASCADE"), nullable=True)
    day: Mapped[date] = mapped_column(Date)
    value: Mapped[float] = mapped_column(Float)
    auto: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ---------- справочник (этап 5) ----------

KB_KINDS = ("guide", "quick")


class Article(Base):
    """Статья справочника. kind: guide — инструкция, quick — экспресс-справка. section — раздел, свободный текст.
    body — Markdown текущей версии (version); прошлые и текущая версии — в ArticleVersion."""

    __tablename__ = "kb_article"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(8), default="guide")
    section: Mapped[str] = mapped_column(String(80), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    version: Mapped[int] = mapped_column(Integer, default=1)
    pos: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ArticleVersion(Base):
    """Версия статьи. actor: me | hermes; accepted — правку Гермеса принял пользователь. note — «Что изменили»."""

    __tablename__ = "kb_version"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    article_id: Mapped[int] = mapped_column(ForeignKey("kb_article.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    note: Mapped[str] = mapped_column(String(300), default="")
    actor: Mapped[str] = mapped_column(String(10), default="me")
    accepted: Mapped[bool] = mapped_column(Boolean, default=False)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ArticleLink(Base):
    """Статья привязана к задаче или реестру (target: task | registry). Типы и шаги шаблонов держат article_id сами."""

    __tablename__ = "kb_link"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    article_id: Mapped[int] = mapped_column(ForeignKey("kb_article.id", ondelete="CASCADE"), index=True)
    target: Mapped[str] = mapped_column(String(10))
    target_id: Mapped[int] = mapped_column(Integer, index=True)


class ArticleComment(Base):
    """Комментарий к статье. task_id — перенесён из задачи («В статью»)."""

    __tablename__ = "kb_comment"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    article_id: Mapped[int] = mapped_column(ForeignKey("kb_article.id", ondelete="CASCADE"), index=True)
    author: Mapped[str] = mapped_column(String(10), default="me")
    text: Mapped[str] = mapped_column(Text)
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    task_title: Mapped[str | None] = mapped_column(String(300), nullable=True)
    comment_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ---------- слежение (1.9.9) ----------

class Watch(Base):
    """За чем следим: сайт, порт, место на диске, программы сервера. Нет в TRACKED: состояние меняется каждые 5 минут."""

    __tablename__ = "watch"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))  # site | port | disk | units
    name: Mapped[str] = mapped_column(String(80))
    target: Mapped[str] = mapped_column(String(500))
    opts: Mapped[dict] = mapped_column(JSON, default=dict)  # word, cert, task, night, warn, units
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    paused_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    state: Mapped[str | None] = mapped_column(String(10), nullable=True)  # ok | bad
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    fails: Mapped[int] = mapped_column(Integer, default=0)
    first_fail: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    fail_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    since: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    value: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # диск: pct, free, total; программы: on, total, down
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cert_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    cert_warned: Mapped[bool] = mapped_column(Boolean, default=False)
    cert_task_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class WatchEvent(Base):
    """Что было: поломка с начала до конца, предупреждение о сертификате, начало слежения."""

    __tablename__ = "watch_event"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    watch_id: Mapped[int] = mapped_column(Integer, index=True)
    kind: Mapped[str] = mapped_column(String(10))  # down | cert | start
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    text: Mapped[str] = mapped_column(String(300), default="")


use_autoincrement()

# ---------- балансы сервисов (1.8.0) ----------

class ServiceSource(Base):
    """Откуда брать баланс записи «Оплат» со «Следить за балансом». Ключ — только зашифрованным (secretbox), наружу не отдаётся.
    Нет в TRACKED: ни ключ, ни адрес не попадают в журнал и откат. record_id без внешнего ключа: запись, удалённая
    и возвращённая откатом, снова находит своё подключение."""

    __tablename__ = "service_source"
    record_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    provider: Mapped[str] = mapped_column(String(20))  # aitunnel | kie | elysium | custom | manual
    url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    header: Mapped[str | None] = mapped_column(String(100), nullable=True)
    prefix: Mapped[str | None] = mapped_column(String(40), nullable=True)
    path: Mapped[str | None] = mapped_column(String(200), nullable=True)
    key_enc: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    key_hint: Mapped[str | None] = mapped_column(String(8), nullable=True)
    key_set_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ok_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    error: Mapped[str | None] = mapped_column(String(200), nullable=True)
    fails: Mapped[int] = mapped_column(Integer, default=0)


class BalanceReading(Base):
    """Показание баланса: для «Хватит на ≈ N дней» и истории в карточке."""

    __tablename__ = "balance_reading"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    record_id: Mapped[int] = mapped_column(Integer, index=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    value: Mapped[float] = mapped_column(Float)


TRACKED = {
    m.__tablename__: m
    for m in (Task, Link, Chain, TaskType, HintVersion, ChainTemplate, TemplateStep, ChecklistItem, Comment, Setting,
              Registry, RegField, Record, RegView, Goal, Milestone, GoalValue,
              Article, ArticleVersion, ArticleLink, ArticleComment)
}
