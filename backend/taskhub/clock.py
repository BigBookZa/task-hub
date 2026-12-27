"""Часы приложения. В режиме разработки (TASKHUB_DEV=1) e2e-сценарий сдвигает «сегодня», чтобы проверить
перенос в 00:00 без ожидания полуночи."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

_shift = timedelta(0)


def now(tz: ZoneInfo) -> datetime:
    return datetime.now(tz) + _shift


def today(tz: ZoneInfo) -> date:
    return now(tz).date()


def set_today(tz: ZoneInfo, d: date | None, at: str | None = None) -> None:
    """Сдвинуть часы так, чтобы сегодня было d (None — вернуть настоящее время); at — и время суток «ЧЧ:ММ»."""
    global _shift
    if d is not None and at:
        _shift = datetime.combine(d, datetime.strptime(at, "%H:%M").time(), tz) - datetime.now(tz)
        return
    if d is None:
        _shift = timedelta(0)
        return
    real = datetime.now(tz)
    _shift = timedelta(days=(d - real.date()).days)


def shift() -> timedelta:
    return _shift
