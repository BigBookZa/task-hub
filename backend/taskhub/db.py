"""Подключение к SQLite и базовый класс моделей."""
import re
import threading
import time
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker


class Base(DeclarativeBase):
    pass


def make_engine(db_path: str) -> Engine:
    if db_path != ":memory:":
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        url = f"sqlite:///{db_path}"
        engine = create_engine(url, connect_args={"check_same_thread": False})
    else:
        from sqlalchemy.pool import StaticPool

        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_conn, _rec):
        cur = dbapi_conn.cursor()
        if db_path != ":memory:":
            cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    return engine


WRITE = re.compile(r'\s*(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(\w+)', re.I)


class Revision:
    """Номер изменений базы. Растёт после каждой записи, откуда бы она ни пришла: страница, Гермес, расписание. По нему
    открытые экраны узнают, что данные пора перечитать (/api/hermes/stream). Начинается с текущего времени: после
    перезапуска номер больше прежнего. Таблицы auth_* не в счёт — отметку «был в сети» пишет и простое чтение."""

    def __init__(self, engine: Engine):
        self.n = time.time_ns() // 1000
        self._lock = threading.Lock()

        @event.listens_for(engine, "after_cursor_execute")
        def _wrote(conn, cursor, statement, *_):
            m = WRITE.match(statement)
            if m and cursor.rowcount != 0 and not m[1].lower().startswith("auth_"):
                conn.info["wrote"] = True

        @event.listens_for(engine, "commit")
        def _commit(conn):  # событие приходит до самой записи, поэтому номер растёт позже — когда соединение вернули
            if conn.info.pop("wrote", False):
                conn.info["written"] = True

        @event.listens_for(engine, "rollback")
        def _rollback(conn):
            conn.info.pop("wrote", None)

        @event.listens_for(engine, "checkin")
        def _checkin(_dbapi, record):
            if record.info.pop("written", False):
                with self._lock:
                    self.n += 1


def add_missing_columns(engine: Engine) -> list[str]:
    """create_all заводит только новые таблицы. Колонку, добавленную в модель позже, дописывает ALTER TABLE —
    только nullable-колонки без значения по умолчанию, остальное требует ручной миграции."""
    from sqlalchemy import inspect, text

    added = []
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            have = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in have:
                    continue
                if not col.nullable:
                    raise RuntimeError(f"Колонка {table.name}.{col.name} не nullable — нужна ручная миграция")
                conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {col.type.compile(engine.dialect)}'))
                added.append(f"{table.name}.{col.name}")
    return added


def _autoinc_tables():
    """Таблицы с одним целочисленным ключом id: номер удалённой строки SQLite без AUTOINCREMENT отдаёт новой."""
    from sqlalchemy import Integer

    for t in Base.metadata.sorted_tables:
        pk = list(t.primary_key.columns)
        if len(pk) == 1 and pk[0].name == "id" and isinstance(pk[0].type, Integer):
            yield t


def use_autoincrement() -> None:
    """Новые таблицы создаются с AUTOINCREMENT: номер удалённой задачи, цели, записи не достаётся новой."""
    for t in _autoinc_tables():
        t.dialect_options["sqlite"]["autoincrement"] = True


def _uniques(sql: str) -> set[str]:
    """Ограничения UNIQUE (…) из текста CREATE TABLE — без кавычек и пробелов."""
    import re

    return {re.sub(r'[\s"`]', "", m) for m in re.findall(r"UNIQUE\s*\(([^)]*)\)", sql or "", re.I)}


def rebuild_for_autoincrement(engine: Engine) -> list[str]:
    """Старые таблицы без AUTOINCREMENT или с лишним UNIQUE (у задачи стало несколько разговоров) пересобираются
    с теми же данными и номерами (12 шагов из документации SQLite:
    внешние ключи выключены на время, в одной транзакции, в конце foreign_key_check). Счётчик продолжается с max(id)."""
    import re

    from sqlalchemy.schema import CreateIndex, CreateTable

    done = []
    raw = engine.raw_connection()
    try:
        cur = raw.cursor()
        sql_of = dict(cur.execute("SELECT name, sql FROM sqlite_master WHERE type='table'").fetchall())
        todo = [t for t in _autoinc_tables() if t.name in sql_of and (
            "AUTOINCREMENT" not in (sql_of[t.name] or "").upper()
            or _uniques(sql_of[t.name]) != _uniques(str(CreateTable(t).compile(dialect=engine.dialect))))]
        if not todo:
            return done
        cur.execute("PRAGMA foreign_keys=OFF")
        cur.execute("BEGIN")
        try:
            for t in todo:
                have = [r[1] for r in cur.execute(f'PRAGMA table_info("{t.name}")').fetchall()]
                cols = ", ".join(f'"{c.name}"' for c in t.columns if c.name in have)
                ddl = str(CreateTable(t).compile(dialect=engine.dialect))
                tmp = f"_rebuild_{t.name}"
                ddl, n = re.subn(r'^\s*CREATE TABLE\s+"?' + re.escape(t.name) + r'"?\s*\(', f'CREATE TABLE "{tmp}" (', ddl, count=1)
                assert n == 1, t.name
                cur.execute(ddl)
                cur.execute(f'INSERT INTO "{tmp}" ({cols}) SELECT {cols} FROM "{t.name}"')
                cur.execute(f'DROP TABLE "{t.name}"')
                cur.execute(f'ALTER TABLE "{tmp}" RENAME TO "{t.name}"')
                for ix in t.indexes:
                    cur.execute(str(CreateIndex(ix).compile(dialect=engine.dialect)))
                done.append(t.name)
            bad = cur.execute("PRAGMA foreign_key_check").fetchall()
            if bad:
                raise RuntimeError(f"Пересборка таблиц нарушила внешние ключи: {bad[:5]}")
            cur.execute("COMMIT")
        except Exception:
            cur.execute("ROLLBACK")
            raise
        finally:
            cur.execute("PRAGMA foreign_keys=ON")
    finally:
        raw.close()
    return done


def make_sessionmaker(engine: Engine) -> sessionmaker:
    return sessionmaker(bind=engine, expire_on_commit=False)
