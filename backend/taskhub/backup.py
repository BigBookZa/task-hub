"""Ночная копия базы: каждый день в 03:00 по часам пользователя Task Hub сам кладёт в папку backups рядом с базой файл
night-ГГГГММДД-ЧЧММСС.zip — база, скриншоты справочника и опись, как в файле переноса: данные из неё возвращает
deploy/server/import_data.py. Сервис в этот час не работал — копия сразу после запуска. Не вышло — повтор через час,
причина видна в «Настройках» и строкой в утреннем дайджесте. Копии перед обновлением (pre-*, taskhub-*) здесь не трогаются.

Вторую копию раз в день забирает ПК (deploy/pc) и отмечает в pc.txt, какая у него последняя.
Ключ шифрования TASKHUB_SECRET_KEY в копию не входит: без него ключи сервисов не читаются, их вводят заново.
"""
from __future__ import annotations

import contextlib
import errno
import hashlib
import json
import logging
import os
import re
import shutil
import sqlite3
import threading
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy.orm import Session

from . import clock
from . import services as S

log = logging.getLogger("taskhub")
HOUR = 3  # после полуночного переноса и до утреннего дайджеста: он скажет, если копия не вышла
DAYS = 14
FRESH = timedelta(hours=48)  # снятая вручную не вытесняет ночную того же дня сразу
RETRY = timedelta(hours=1)
PC_LATE = 7  # дней: ПК бывает выключен
RESERVE = 1 << 30  # столько места на диске не занимаем: на сервере рядом работают другие службы
COUNTED = ("task", "goal", "kb_article", "record")  # эти числа сверяет import_data.py
NAME = re.compile(r"night-(\d{8}-\d{6})\.zip")
PC_MARK = "pc.txt"
_lock = threading.Lock()
_failed: dict[Path, tuple[datetime, str]] = {}  # когда и почему не вышло; в памяти: диск мог кончиться


class BackupError(S.ServiceError):
    status = 500


def folder(db: Session) -> Path | None:
    p = db.get_bind().url.database
    return Path(p).absolute().parent / "backups" if p and p != ":memory:" else None


def _at(name: str, tz) -> datetime | None:
    m = NAME.fullmatch(name)
    with contextlib.suppress(ValueError):  # 99999999-000000 — не наша копия
        return datetime.strptime(m[1], "%Y%m%d-%H%M%S").replace(tzinfo=tz) if m else None
    return None


def copies(where: Path, tz) -> list[tuple[datetime, Path]]:
    """Ночные копии, новые сверху."""
    if not where.is_dir():
        return []
    return sorted(((at, p) for p in where.iterdir() if (at := _at(p.name, tz))), reverse=True)


# ---------------------------------------------------------------- сделать копию

def _snapshot(src: Path, out: Path) -> dict:
    """Согласованный снимок работающей базы: источник открыт только на чтение, служба тем временем пишет как обычно."""
    with (contextlib.closing(sqlite3.connect(f"{src.as_uri()}?mode=ro", uri=True, timeout=30)) as a,
          contextlib.closing(sqlite3.connect(out)) as b):
        a.backup(b)
        b.execute("pragma journal_mode=delete")  # копия — один файл, без -wal рядом
        ok = b.execute("pragma integrity_check").fetchone()[0]
        if ok != "ok":
            raise BackupError(f"база повреждена: {ok[:200]}")
        return {t: b.execute(f"select count(*) from {t}").fetchone()[0] for t in COUNTED}


def _sha(f) -> str:
    return hashlib.file_digest(f, "sha256").hexdigest()


def _verify(z: zipfile.ZipFile, man: dict) -> None:
    bad = z.testzip()
    with z.open("taskhub.sqlite3") as f:
        if bad or _sha(f) != man["sha256"]:
            raise BackupError("архив записался с ошибкой")


def _pack(base: Path, where: Path, now: datetime) -> Path:
    from .app import app_version

    where.mkdir(parents=True, exist_ok=True)
    shots = base.parent / "files"
    size = sum(p.stat().st_size for p in (base, Path(f"{base}-wal"), *shots.glob("*")) if p.is_file())
    free = shutil.disk_usage(where).free
    if free < RESERVE + 2 * size:
        raise BackupError(f"мало места на диске, свободно {free >> 20} МБ")
    snap, part = where / ".night.sqlite3", where / ".night.zip"
    try:
        for p in (snap, part):  # остались от прерванной копии
            p.unlink(missing_ok=True)
        counts = _snapshot(base, snap)
        # после снимка: всё, на что ссылаются статьи из него, уже на диске
        files = sorted(p for p in shots.glob("*") if p.is_file() and not p.is_symlink() and not p.name.startswith("."))
        with open(snap, "rb") as f:
            man = {"exported_at": now.isoformat(timespec="seconds"), "counts": counts, "from": str(base),
                   "version": app_version(), "sha256": _sha(f), "files": len(files)}
        with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("manifest.json", json.dumps(man, ensure_ascii=False, indent=1))
            z.write(snap, "taskhub.sqlite3")
            for p in files:
                z.write(p, f"files/{p.name}", zipfile.ZIP_STORED)  # картинки уже сжаты
        with zipfile.ZipFile(part) as z:
            _verify(z, man)
        with open(part, "rb+") as f:
            os.fsync(f.fileno())
        return part.replace(where / f"night-{now:%Y%m%d-%H%M%S}.zip")
    finally:
        for p in (snap, part):
            with contextlib.suppress(OSError):
                p.unlink(missing_ok=True)


def _prune(where: Path, now: datetime) -> None:
    """Остаются: всё за двое суток и по одной, самой поздней, копии за каждый из 14 последних дней, когда они были."""
    days: list = []
    for at, p in copies(where, now.tzinfo):
        latest = at.date() not in days
        if latest:
            days.append(at.date())
        if now - at > FRESH and not (latest and len(days) <= DAYS):
            p.unlink()


def _words(e: Exception) -> str:
    if isinstance(e, BackupError):
        return e.message
    if getattr(e, "errno", None) == errno.ENOSPC or "is full" in str(e):
        return "на диске кончилось место"
    if isinstance(e, PermissionError):
        return "нет доступа к папке копий"
    return f"{type(e).__name__}: {e}"[:200]


def make(db: Session) -> Path:
    """Копия сейчас. Отказ — BackupError словами; прежние копии при этом целы."""
    where = folder(db)
    if where is None:
        raise BackupError("база в памяти — копировать нечего")
    with _lock:
        now = clock.now(S.tzinfo(db))
        try:
            out = _pack(Path(db.get_bind().url.database).absolute(), where, now)
            _prune(where, now)
        except Exception as e:
            log.exception("backup")
            _failed[where] = (now, _words(e))
            raise BackupError(f"Копия не сделана: {_words(e)}") from e
        _failed.pop(where, None)
        return out


# ---------------------------------------------------------------- расписание и состояние

def _slot(now: datetime) -> datetime:
    """Последние наступившие 03:00."""
    t = now.replace(hour=HOUR, minute=0, second=0, microsecond=0)
    return t if t <= now else t - timedelta(days=1)


def tick(db: Session) -> bool:
    """Раз в 10 минут: после 03:00 копии ещё не было — сделать. Состояние — сами файлы, поэтому перезапуск не повторяет."""
    where = folder(db)
    if where is None:
        return False
    now = clock.now(S.tzinfo(db))
    have, bad = copies(where, now.tzinfo), _failed.get(where)
    if have and have[0][0] >= _slot(now) or bad and now - bad[0] < RETRY:
        return False
    make(db)
    return True


def _iso(t: datetime) -> str:
    return S._dt(t.astimezone(timezone.utc).replace(tzinfo=None))


def status(db: Session) -> dict:
    """Для «Настроек»: последняя копия, сколько их, что не вышло, какая копия на ПК (None — ПК её не забирал)."""
    where, tz = folder(db), S.tzinfo(db)
    now, have = clock.now(tz), copies(where, tz) if where else []
    bad = _failed.get(where)
    mark = where / PC_MARK if where else None
    pc = _at(mark.read_text(encoding="utf-8", errors="replace").strip(), tz) if mark and mark.is_file() else None
    return {"last": {"at": _iso(have[0][0]), "size": have[0][1].stat().st_size} if have else None,
            "kept": len(have), "late": bool(have) and have[0][0] < _slot(now - timedelta(hours=1)),
            "error": {"at": _iso(bad[0]), "text": bad[1]} if bad else None,
            "pc": {"at": _iso(pc), "days": (now.date() - pc.date()).days, "late": (now.date() - pc.date()).days >= PC_LATE}
            if pc else None}


def problem(db: Session) -> str | None:
    """Строка утреннего дайджеста, когда с копиями беда; всё в порядке — ничего. О ПК — раз в неделю: он бывает выключен."""
    try:
        st = status(db)
    except OSError as e:
        return f"Папка с копиями базы не читается: {_words(e)}."
    dm = lambda iso: datetime.fromisoformat(iso).astimezone(S.tzinfo(db)).strftime("%d.%m")  # noqa: E731
    if st["error"] or st["late"]:
        why = f": {st['error']['text']}" if st["error"] else ""
        return f"Ночная копия базы не сделана{why}. " + (f"Последняя — от {dm(st['last']['at'])}." if st["last"]
                                                          else "Других копий пока нет.")
    if st["pc"] and st["pc"]["late"] and st["pc"]["days"] % PC_LATE == 0:
        return f"На ПК нет свежей копии базы с {dm(st['pc']['at'])}: он выключен или не связался с сервером."
    return None


def register(app, SM) -> None:
    @app.get("/api/backup")
    def backup_status():
        with SM() as db:
            return status(db)

    @app.post("/api/backup")
    def backup_now():
        with SM() as db:
            make(db)
            return status(db)
