"""Запуск установленного Task Hub: настройки из .env рядом, журнал в logs/taskhub.log, pid в logs/taskhub.pid
(корень папки только для чтения: права выставляет «taskhub_ctl.py secure»).
Запускает его задание планировщика «TaskHub» (при включении компьютера) интерпретатором python\\pythonw.exe."""
import logging
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
for line in (HERE / ".env").read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.lstrip().startswith("#"):
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())
os.environ.setdefault("PYTHONIOENCODING", "utf-8")
sys.path.insert(0, str(HERE / "app"))
(HERE / "logs").mkdir(exist_ok=True)
(HERE / "logs" / "taskhub.pid").write_text(str(os.getpid()))
logging.basicConfig(filename=HERE / "logs" / "taskhub.log", level=logging.INFO, encoding="utf-8",
                    format="%(asctime)s %(levelname)s %(name)s: %(message)s")
import uvicorn  # noqa: E402

uvicorn.run("taskhub.app:create_app", factory=True, host=os.environ.get("TASKHUB_HOST", "127.0.0.1"),
            port=int(os.environ.get("TASKHUB_PORT", "8780")), log_config=None, access_log=False)
