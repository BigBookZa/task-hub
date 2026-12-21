"""Настройки процесса из переменных окружения."""
import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Config:
    db_path: str
    mcp_token: str
    static_dir: Path
    default_tz: str
    scheduler: bool
    allowed_hosts: tuple[str, ...]
    dev: bool
    # Hermes: API-сервер (остановить дело в чате — /v1/runs/{id}/stop) и панель (отменить задание по расписанию)
    hermes_url: str = ""
    hermes_key: str = ""
    hermes_dashboard_url: str = ""
    # webhook Hermes без модели: уведомления в Telegram (подпись HMAC-SHA256 V2)
    hermes_webhook_url: str = ""
    hermes_webhook_secret: str = ""


def load() -> Config:
    return Config(
        db_path=os.environ.get("TASKHUB_DB", str(ROOT / "data" / "taskhub.sqlite3")),
        mcp_token=os.environ.get("TASKHUB_MCP_TOKEN", ""),
        static_dir=Path(os.environ.get("TASKHUB_STATIC", str(ROOT.parent / "frontend" / "dist"))),
        default_tz=os.environ.get("TASKHUB_TZ", "Asia/Yekaterinburg"),
        scheduler=os.environ.get("TASKHUB_SCHEDULER", "1") == "1",
        allowed_hosts=tuple(h for h in os.environ.get("TASKHUB_ALLOWED_HOSTS", "").split(",") if h),
        dev=os.environ.get("TASKHUB_DEV", "0") == "1",
        hermes_url=os.environ.get("TASKHUB_HERMES_URL", "").rstrip("/"),
        hermes_key=os.environ.get("TASKHUB_HERMES_KEY", ""),
        hermes_dashboard_url=os.environ.get("TASKHUB_HERMES_DASHBOARD_URL", "").rstrip("/"),
        hermes_webhook_url=os.environ.get("TASKHUB_HERMES_WEBHOOK_URL", ""),
        hermes_webhook_secret=os.environ.get("TASKHUB_HERMES_WEBHOOK_SECRET", ""),
    )
