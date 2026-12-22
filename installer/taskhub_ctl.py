"""Обслуживание установленного Task Hub. Лежит в <папка установки>\\tools, запускается встроенным python\\python.exe.

Команды:
  init            создать .env (порт, токен MCP, часовой пояс, адрес Гермеса), папки, перенести данные из файла
  stop | start | restart   остановить или запустить сервис (задание планировщика «TaskHub»)
  backup          копия базы и скриншотов справочника в data\\backups
  install-task | remove-task   задание планировщика: при включении компьютера, без пароля (S4U)
  export          файл переноса данных (база + скриншоты) — и с ПК разработки, и с рабочей машины
  check           отчёт «Task Hub — проверка» (без ключей) в check-report.txt
  connect-hermes  подключить Гермеса: профиль taskhub, ключи, webhook, Telegram-бот

Ключи и токены не печатаются и в отчёт не попадают.
"""
import argparse
import datetime as dt
import getpass
import json
import os
import re
import secrets
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
APP = TOOLS.parent
TASK = "TaskHub"
COUNTED = {"task": "задач", "goal": "целей", "kb_article": "статей", "record": "записей реестров"}
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
HERMES_HOME = Path(os.environ.get("LOCALAPPDATA", "")) / "hermes"
PROFILE = HERMES_HOME / "profiles" / "taskhub"

# Windows → IANA: часовые пояса России и соседей; остальное — Екатеринбург с предупреждением
TZ = {
    "Kaliningrad Standard Time": "Europe/Kaliningrad", "Russian Standard Time": "Europe/Moscow",
    "Volgograd Standard Time": "Europe/Volgograd", "Astrakhan Standard Time": "Europe/Astrakhan",
    "Saratov Standard Time": "Europe/Saratov", "Russia Time Zone 3": "Europe/Samara",
    "Ekaterinburg Standard Time": "Asia/Yekaterinburg", "Omsk Standard Time": "Asia/Omsk",
    "N. Central Asia Standard Time": "Asia/Novosibirsk", "Altai Standard Time": "Asia/Barnaul",
    "Tomsk Standard Time": "Asia/Tomsk", "North Asia Standard Time": "Asia/Krasnoyarsk",
    "North Asia East Standard Time": "Asia/Irkutsk", "Transbaikal Standard Time": "Asia/Chita",
    "Yakutsk Standard Time": "Asia/Yakutsk", "Vladivostok Standard Time": "Asia/Vladivostok",
    "Sakhalin Standard Time": "Asia/Sakhalin", "Magadan Standard Time": "Asia/Magadan",
    "Russia Time Zone 10": "Asia/Srednekolymsk", "Russia Time Zone 11": "Asia/Kamchatka",
    "Belarus Standard Time": "Europe/Minsk", "West Asia Standard Time": "Asia/Tashkent",
    "Central Asia Standard Time": "Asia/Almaty", "UTC": "UTC",
}


# ---------------------------------------------------------------- общее

def log(msg: str) -> None:
    print(msg, flush=True)
    if not (APP / "python").is_dir():  # запуск из репозитория (перенос данных с ПК разработки) — без журнала
        return
    try:
        (APP / "logs").mkdir(exist_ok=True)
        with open(APP / "logs" / "ctl.log", "a", encoding="utf-8") as f:
            f.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")
    except OSError:
        pass


def die(msg: str, code: int = 1) -> None:
    log("ОШИБКА: " + msg)
    sys.exit(code)


def stamp() -> str:
    return dt.datetime.now().strftime("%Y%m%d-%H%M%S")


def run(args: list[str], check: bool = False, inp: str | None = None) -> subprocess.CompletedProcess:
    r = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", input=inp,
                       creationflags=NOWIN, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    if check and r.returncode != 0:
        die(f"{args[0]} {' '.join(args[1:3])}: {(r.stdout + r.stderr).strip()[-400:]}")
    return r


def read_env(path: Path) -> dict:
    out = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            m = re.match(r"^\s*([A-Z0-9_]+)\s*=(.*)$", line)
            if m:
                out[m.group(1)] = m.group(2).strip()
    return out


def set_env(path: Path, values: dict, title: str = "# Task Hub") -> bool:
    """Поменять или дописать строки KEY=VALUE, остальное оставить как было. True — что-то изменилось."""
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    eol = "\r\n" if "\r\n" in text else "\n"
    lines = text.splitlines() if text else []
    left = dict(values)
    changed = False
    for i, line in enumerate(lines):
        m = re.match(r"^\s*([A-Z0-9_]+)\s*=(.*)$", line)
        if m and m.group(1) in left:
            v = left.pop(m.group(1))
            if m.group(2).strip() != v:
                lines[i] = f"{m.group(1)}={v}"
                changed = True
    while lines and lines[-1] == "":
        lines.pop()
    if left:
        lines += [title] + [f"{k}={v}" for k, v in left.items()]
        changed = True
    if changed:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(eol.join(lines) + eol, encoding="utf-8")
    return changed


def env() -> dict:
    return read_env(APP / ".env")


def base() -> str:
    e = env()
    return f"http://{e.get('TASKHUB_HOST', '127.0.0.1')}:{e.get('TASKHUB_PORT', '8780')}"


def http(method: str, url: str, body: dict | None = None, headers: dict | None = None, timeout: float = 10):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw[:1] in (b"{", b"[") else raw.decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")[:300]
    except (urllib.error.URLError, OSError) as e:
        return 0, str(e)


def healthy() -> bool:
    return http("GET", base() + "/api/health", timeout=3)[0] == 200


def port_busy(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(1)
        if s.connect_ex(("127.0.0.1", port)) == 0:
            return True
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            return True
    return False


def version() -> str:
    f = APP / "app" / "VERSION"
    return f.read_text(encoding="utf-8").strip() if f.exists() else "?"


def counts(db: Path) -> dict:
    c = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    try:
        have = {r[0] for r in c.execute("select name from sqlite_master where type='table'")}
        return {t: (c.execute(f"select count(*) from {t}").fetchone()[0] if t in have else 0) for t in COUNTED}
    finally:
        c.close()


def counts_text(n: dict) -> str:
    return ", ".join(f"{COUNTED[t]} {n[t]}" for t in COUNTED)


def snapshot(db: Path, out: Path) -> None:
    """Согласованная копия базы через sqlite backup; источник открыт только на чтение."""
    src = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    dst = sqlite3.connect(out)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def integrity(db: Path) -> str:
    c = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    try:
        return c.execute("pragma integrity_check").fetchone()[0]
    finally:
        c.close()


# ---------------------------------------------------------------- init

def windows_tz() -> str:
    r = run(["tzutil", "/g"])
    name = r.stdout.strip()
    if name in TZ:
        return TZ[name]
    log(f"часовой пояс Windows «{name}» не знаю — ставлю Asia/Yekaterinburg, поменяйте TASKHUB_TZ в .env")
    return "Asia/Yekaterinburg"


def cmd_init(a) -> None:
    for d in ("data/backups", "data/files", "logs", "hermes-workdir"):
        (APP / d).mkdir(parents=True, exist_ok=True)
    envf = APP / ".env"
    db = APP / "data" / "taskhub.sqlite3"
    if not envf.exists():
        port = int(a.port)
        if port_busy(port):
            die(f"порт {port} занят другой программой — выберите другой", 3)
        key = Path(a.hermes_key_file).read_text(encoding="utf-8").strip() if a.hermes_key_file else ""
        envf.write_text("\n".join([
            "# Task Hub на этом компьютере. Токен MCP — тот же, что у профиля Гермеса taskhub (TASKHUB_MCP_TOKEN).",
            f"TASKHUB_PORT={port}",
            "TASKHUB_HOST=127.0.0.1",
            f"TASKHUB_MCP_TOKEN={secrets.token_hex(24)}",
            f"TASKHUB_DB={db.as_posix()}",
            f"TASKHUB_STATIC={(APP / 'app' / 'static').as_posix()}",
            f"TASKHUB_TZ={windows_tz()}",
            "# Гермес: API-сервер профиля taskhub и webhook уведомлений (заполняет «Подключить Гермеса»)",
            f"TASKHUB_HERMES_URL={(a.hermes_url or '').strip()}",
            f"TASKHUB_HERMES_KEY={key}",
            "TASKHUB_HERMES_WEBHOOK_URL=",
            "TASKHUB_HERMES_WEBHOOK_SECRET=",
            "",
        ]), encoding="utf-8")
        log(f".env создан: порт {port}, новый токен MCP")
    else:
        # пути к коду могли поменяться, если папку установки перенесли; остальное — как было
        set_env(envf, {"TASKHUB_STATIC": (APP / "app" / "static").as_posix()})
        log(".env уже есть — порт, токен и Гермес оставлены как были")
    if a.data:
        if db.exists():
            log("база уже есть — перенос из файла пропущен (переносится только при первой установке)")
        else:
            import_data(Path(a.data), db)
    agents = APP / "hermes-workdir" / "AGENTS.md"
    if not agents.exists():
        shutil.copyfile(APP / "hermes" / "profile" / "AGENTS.md", agents)
    port = env().get("TASKHUB_PORT", "8780")
    for src in (APP / "hermes").glob("*.md.in"):
        text = src.read_text(encoding="utf-8").replace("{APP}", str(APP)).replace("{APP/}", APP.as_posix())
        (APP / "hermes" / src.name[:-3]).write_text(text.replace("{PORT}", port), encoding="utf-8")
    log("INIT OK")


def import_data(zf: Path, db: Path) -> None:
    if not zf.exists():
        die(f"нет файла переноса {zf}", 4)
    with zipfile.ZipFile(zf) as z:
        names = z.namelist()
        if "manifest.json" not in names or "taskhub.sqlite3" not in names:
            die(f"{zf.name} — не файл переноса Task Hub", 4)
        man = json.loads(z.read("manifest.json"))
        tmp = db.with_suffix(".import")
        with z.open("taskhub.sqlite3") as s, open(tmp, "wb") as d:
            shutil.copyfileobj(s, d)
        ok = integrity(tmp)
        if ok != "ok":
            tmp.unlink()
            die(f"база в файле переноса повреждена: {ok}", 4)
        n = counts(tmp)
        if n != man["counts"]:
            tmp.unlink()
            die(f"в базе не то, что в описи файла: {n} против {man['counts']}", 4)
        tmp.rename(db)
        files = APP / "data" / "files"
        k = 0
        for name in names:
            if name.startswith("files/") and not name.endswith("/"):
                out = files / name[len("files/"):]
                out.parent.mkdir(parents=True, exist_ok=True)
                with z.open(name) as s, open(out, "wb") as d:
                    shutil.copyfileobj(s, d)
                k += 1
    log(f"данные перенесены из {zf.name} (собран {man.get('exported_at', '?')}): {counts_text(n)}, файлов {k}")


# ---------------------------------------------------------------- сервис

def cmd_stop(_a=None) -> None:
    run(["schtasks", "/End", "/TN", TASK])
    pidf = APP / "taskhub.pid"
    if pidf.exists():
        pid = pidf.read_text().strip()
        run(["taskkill", "/F", "/T", "/PID", pid])
        pidf.unlink(missing_ok=True)
    port = int(env().get("TASKHUB_PORT", "8780") or 8780)
    for _ in range(30):
        if not port_busy(port):
            break
        time.sleep(0.5)
    log("сервис остановлен")


def cmd_start(_a=None) -> None:
    r = run(["schtasks", "/Run", "/TN", TASK])
    if r.returncode != 0:
        die("не запустить задание TaskHub: " + (r.stdout + r.stderr).strip()[-300:])
    for _ in range(180):
        if healthy():
            st, meta = http("GET", base() + "/api/meta")
            log(f"работает: {base()} · версия {meta.get('version') if st == 200 else '?'}")
            return
        time.sleep(0.5)
    tail = ""
    lf = APP / "logs" / "taskhub.log"
    if lf.exists():
        tail = "\n".join(lf.read_text(encoding="utf-8", errors="replace").splitlines()[-15:])
    die(f"сервис не ответил на {base()}/api/health за 90 с. Конец журнала:\n{tail}")


def cmd_restart(a) -> None:
    try:
        cmd_stop(a)
        cmd_start(a)
    finally:
        if getattr(a, "pause", False):
            input("Нажмите Enter, чтобы закрыть окно…")


def cmd_backup(_a=None) -> None:
    db = APP / "data" / "taskhub.sqlite3"
    if not db.exists():
        log("базы ещё нет — копировать нечего")
        return
    s = stamp()
    out = APP / "data" / "backups" / f"taskhub-{s}.sqlite3"
    out.parent.mkdir(parents=True, exist_ok=True)
    snapshot(db, out)
    files = APP / "data" / "files"
    if files.exists():
        shutil.copytree(files, APP / "data" / "backups" / f"files-{s}")
    log(f"копия базы: {out.name}")


# ---------------------------------------------------------------- задание планировщика

def user_sid() -> str:
    """SID текущего пользователя. Имя не берём: whoami печатает его в кодировке консоли, кириллица бьётся."""
    r = run(["whoami", "/user", "/fo", "csv", "/nh"], check=True)
    m = re.search(r"S-1-[0-9-]+", r.stdout)
    if not m:
        die("не узнать SID пользователя: " + r.stdout.strip()[-200:])
    return m.group(0)


def task_xml(sid: str) -> str:
    pyw = APP / "python" / "pythonw.exe"
    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    # SDDL: администраторы и SYSTEM — всё, сам пользователь — всё (запуск и остановка без прав администратора)
    sddl = f"D:(A;;FA;;;BA)(A;;FA;;;SY)(A;;FA;;;{sid})"
    return f"""<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Task Hub: запуск при включении компьютера, без входа в Windows</Description>
    <SecurityDescriptor>{sddl}</SecurityDescriptor>
  </RegistrationInfo>
  <Triggers>
    <BootTrigger><Enabled>true</Enabled><Delay>PT30S</Delay></BootTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author"><UserId>{sid}</UserId><LogonType>S4U</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{esc(pyw)}</Command>
      <Arguments>"{esc(APP / 'run.py')}"</Arguments>
      <WorkingDirectory>{esc(APP)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"""


def cmd_install_task(_a=None) -> None:
    sid = user_sid()
    xml = APP / "tools" / "task.xml"
    xml.write_text(task_xml(sid), encoding="utf-16")
    run(["schtasks", "/Create", "/TN", TASK, "/XML", str(xml), "/F"], check=True)
    log(f"задание планировщика {TASK}: при включении компьютера, от имени текущего пользователя ({sid}), без пароля")


def cmd_remove_task(_a=None) -> None:
    r = run(["schtasks", "/Delete", "/TN", TASK, "/F"])
    log("задание планировщика удалено" if r.returncode == 0 else "задания планировщика не было")


def task_info() -> dict:
    r = run(["schtasks", "/Query", "/TN", TASK, "/XML"])
    if r.returncode != 0:
        return {}
    x = r.stdout
    return {"boot": "<BootTrigger>" in x, "s4u": "<LogonType>S4U</LogonType>" in x,
            "unlimited": "<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>" in x,
            "run_py": "run.py" in x}


# ---------------------------------------------------------------- перенос данных

def cmd_export(a) -> None:
    src = Path(a.src) if a.src else APP
    e = read_env(src / ".env")
    db = Path(e.get("TASKHUB_DB") or src / "data" / "taskhub.sqlite3")
    if not db.exists():
        die(f"нет базы {db}")
    files = db.parent / "files"
    out = Path(a.out) if a.out else Path.cwd() / f"taskhub-data-{stamp()}.zip"
    with tempfile.TemporaryDirectory() as t:
        snap = Path(t) / "taskhub.sqlite3"
        snapshot(db, snap)
        ok = integrity(snap)
        if ok != "ok":
            die(f"копия базы не прошла проверку целостности: {ok}")
        n = counts(snap)
        man = {"exported_at": dt.datetime.now().isoformat(timespec="seconds"), "counts": n,
               "from": str(src), "version": version() if not a.src else "разработка"}
        out.parent.mkdir(parents=True, exist_ok=True)
        k = 0
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("manifest.json", json.dumps(man, ensure_ascii=False, indent=1))
            z.write(snap, "taskhub.sqlite3")
            if files.exists():
                for p in sorted(files.rglob("*")):
                    if p.is_file():
                        z.write(p, "files/" + p.relative_to(files).as_posix())
                        k += 1
    log(f"файл переноса: {out} — {counts_text(n)}, файлов {k}")
    if a.check:
        check_export(out, db, files, k)


def check_export(out: Path, db: Path, files: Path, k: int) -> None:
    """Файл переноса совпадает с исходной базой; исходная база открыта только на чтение — запись в неё невозможна."""
    ro = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    try:
        ro.execute("create table __probe(x)")
        die("исходная база открылась на запись — так быть не должно")
    except sqlite3.OperationalError as e:
        if "readonly" not in str(e).lower():
            die(f"неожиданная ошибка при пробе записи: {e}")
    finally:
        ro.close()
    src = counts(db)
    with zipfile.ZipFile(out) as z, tempfile.TemporaryDirectory() as t:
        z.extract("taskhub.sqlite3", t)
        got = counts(Path(t) / "taskhub.sqlite3")
        ok = integrity(Path(t) / "taskhub.sqlite3")
        man = json.loads(z.read("manifest.json"))
        zfiles = sum(1 for n in z.namelist() if n.startswith("files/") and not n.endswith("/"))
    disk = sum(1 for p in files.rglob("*") if p.is_file()) if files.exists() else 0
    if ok != "ok" or got != src or man["counts"] != src or zfiles != disk or zfiles != k:
        die(f"файл переноса не совпал: целостность {ok}, в файле {got}, в базе {src}, опись {man['counts']}, "
            f"файлов в архиве {zfiles}, на диске {disk}")
    print(f"сверка: целостность ok, {counts_text(src)} — в файле столько же; файлов {disk}; база открыта только на чтение")
    print("EXPORT OK")


# ---------------------------------------------------------------- проверка

def cmd_check(a) -> int:
    rows: list[tuple[bool | None, str]] = []
    add = lambda ok, text: rows.append((ok, text))
    e = env()
    add(True, f"Task Hub {version()}, папка {APP}")
    add(bool(e), ".env есть" if e else "нет .env — установка не закончена")
    ok = healthy()
    add(ok, f"сервис отвечает на {base()}" if ok else f"сервис не отвечает на {base()} — «Пуск → Task Hub → Перезапустить» или перезагрузка")
    if ok:
        st, meta = http("GET", base() + "/api/meta")
        if st == 200:
            add(meta.get("version") == version(), f"версия в сервисе {meta.get('version')}")
            add(meta["mcp"]["token_set"], f"MCP: инструментов {meta['mcp']['tools']}, токен {'задан' if meta['mcp']['token_set'] else 'НЕ задан'}")
    ti = task_info()
    add(bool(ti) and all(ti.values()), "задание планировщика: при включении, без пароля, без ограничения времени"
        if ti and all(ti.values()) else f"задание планировщика: {ti or 'нет'}")
    db = APP / "data" / "taskhub.sqlite3"
    if db.exists():
        add(True, "данные: " + counts_text(counts(db)))
    bk = sorted((APP / "data" / "backups").glob("taskhub-*.sqlite3"))
    add(None, f"копий базы: {len(bk)}" + (f", последняя {bk[-1].name}" if bk else ""))
    lf = APP / "logs" / "taskhub.log"
    if lf.exists():
        errs = [ln for ln in lf.read_text(encoding="utf-8", errors="replace").splitlines()[-2000:] if " ERROR " in ln]
        add(not errs, f"ошибок в журнале сервиса (последние 2000 строк): {len(errs)}")
    url, key = e.get("TASKHUB_HERMES_URL", ""), e.get("TASKHUB_HERMES_KEY", "")
    if not url:
        add(None, "Гермес не подключён — «Пуск → Task Hub → Подключить Гермеса»")
    else:
        st, _ = http("GET", url.rstrip("/") + "/v1/capabilities", headers={"Authorization": f"Bearer {key}"})
        add(st == 200, f"Гермес {url}: {'отвечает' if st == 200 else f'не отвечает ({st})'}, ключ {'задан' if key else 'НЕ задан'}")
        add(bool(e.get("TASKHUB_HERMES_WEBHOOK_URL")), "уведомления в Telegram: " + ("маршрут webhook задан" if e.get("TASKHUB_HERMES_WEBHOOK_URL") else "не настроены"))
        if st == 200 and url.rstrip("/").endswith("/p/taskhub"):
            r = subprocess.run([sys.executable, str(TOOLS / "live_profile.py"), "--env", str(APP / ".env"),
                                "--workdir", str(APP / "hermes-workdir"), "--src", str(APP / "hermes" / "profile"),
                                "--code", str(APP / "app"), "--lenient"], capture_output=True, text=True,
                               encoding="utf-8", errors="replace", timeout=600, creationflags=NOWIN,
                               env={**os.environ, "PYTHONIOENCODING": "utf-8"})
            out = (r.stdout + r.stderr).strip().splitlines()
            good = r.returncode == 0 and "LIVE PROFILE OK" in out
            add(good, "живая проверка профиля taskhub: " + (out[-2] if good and len(out) > 1 else (out[-1] if out else "нет вывода")))
    bad = sum(1 for o, _ in rows if o is False)
    mark = {True: "ok    ", False: "ОШИБКА", None: "      "}
    text = [f"Task Hub — проверка, {dt.datetime.now():%d.%m.%Y %H:%M}", ""] + [f"{mark[o]} {t}" for o, t in rows] + [
        "", "ИТОГ: всё ok" if not bad else f"ИТОГ: ошибок {bad}"]
    report = "\n".join(text) + "\n"
    (APP / "check-report.txt").write_text(report, encoding="utf-8-sig")
    print(report)
    print(f"Отчёт сохранён: {APP / 'check-report.txt'} — его можно переслать, ключей в нём нет.")
    if a.pause:
        input("Нажмите Enter, чтобы закрыть окно…")
    return 1 if bad else 0


# ---------------------------------------------------------------- подключение Гермеса

def hermes_exe() -> str:
    exe = shutil.which("hermes") or str(HERMES_HOME / "bin" / "hermes.exe")
    if not Path(exe).exists():
        die("Гермес не найден: нет команды hermes и нет %LOCALAPPDATA%\\hermes\\bin\\hermes.exe")
    return exe


def hermes(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    return run([hermes_exe(), *args], check=check)


def ask(q: str, default: bool) -> bool:
    a = input(f"{q} [{'Д/н' if default else 'д/Н'}]: ").strip().lower()
    return default if not a else a in ("д", "да", "y", "yes", "l")


def cmd_connect_hermes(a) -> None:
    try:
        connect_hermes()
    finally:
        if a.pause:
            input("\nНажмите Enter, чтобы закрыть окно…")


def connect_hermes() -> None:
    hermes_exe()
    henv = HERMES_HOME / ".env"
    tenv = APP / ".env"
    if not henv.exists():
        die(f"нет {henv} — сначала настройте Гермеса (модель и ключ) в профиле default")
    if not tenv.exists():
        die(f"нет {tenv} — Task Hub не установлен")
    s = stamp()
    (HERMES_HOME / "backups").mkdir(exist_ok=True)
    shutil.copyfile(henv, HERMES_HOME / "backups" / f"env.before-taskhub-{s}")
    if (HERMES_HOME / "config.yaml").exists():
        shutil.copyfile(HERMES_HOME / "config.yaml", HERMES_HOME / "backups" / f"config.yaml.before-taskhub-{s}")
    shutil.copyfile(tenv, APP / "data" / "backups" / f"env.before-hermes-{s}")
    log("копии .env и config.yaml Гермеса и .env Task Hub сделаны")
    port = env().get("TASKHUB_PORT", "8780")
    t = env()

    # 1. API-сервер и webhook в общем шлюзе Гермеса (профиль default)
    h = read_env(henv)
    cfg_before = (HERMES_HOME / "config.yaml").read_text(encoding="utf-8") if (HERMES_HOME / "config.yaml").exists() else ""
    changed = set_env(henv, {
        "API_SERVER_KEY": h.get("API_SERVER_KEY") or secrets.token_hex(24), "API_SERVER_HOST": "127.0.0.1",
        "API_SERVER_PORT": "8642", "WEBHOOK_ENABLED": "true", "WEBHOOK_PORT": "8644",
        "WEBHOOK_SECRET": h.get("WEBHOOK_SECRET") or secrets.token_hex(24)})
    for k, v in (("platforms.webhook.enabled", "true"), ("platforms.webhook.extra.host", "127.0.0.1"),
                 ("platforms.webhook.extra.port", "8644")):
        hermes("config", "set", k, v)
    cfg_after = (HERMES_HOME / "config.yaml").read_text(encoding="utf-8") if (HERMES_HOME / "config.yaml").exists() else ""
    changed = changed or cfg_before != cfg_after
    log("шлюз Гермеса: API-сервер 127.0.0.1:8642 и webhook 127.0.0.1:8644 " + ("включены" if changed else "уже были включены"))

    # 2. профиль taskhub: без навыков, свои SOUL.md и рабочая папка с AGENTS.md
    if not PROFILE.is_dir():
        hermes("profile", "create", "taskhub", "--no-skills", "--no-alias",
               "--description", "Помощник Task Hub: день, задачи, цели, справочник, реестры")
        log("профиль taskhub создан")
    else:
        log("профиль taskhub уже есть — дополняю настройки")
    soul = PROFILE / "SOUL.md"
    if not soul.exists() or "Task Hub" not in soul.read_text(encoding="utf-8", errors="replace"):
        shutil.copyfile(APP / "hermes" / "profile" / "SOUL.md", soul)
        log("SOUL.md профиля поставлен")
    wd = APP / "hermes-workdir"
    wd.mkdir(exist_ok=True)
    if not (wd / "AGENTS.md").exists():
        shutil.copyfile(APP / "hermes" / "profile" / "AGENTS.md", wd / "AGENTS.md")
    for k, v in (("terminal.cwd", wd.as_posix()), ("platform_toolsets.api_server", "[taskhub, memory, session_search, web]"),
                 ("skills.creation_nudge_interval", "0"), ("plugins.enabled", "[taskhub-status]")):
        hermes("-p", "taskhub", "config", "set", k, v)
    pcfg = PROFILE / "config.yaml"
    text = pcfg.read_text(encoding="utf-8") if pcfg.exists() else ""
    if "/mcp" in text and "taskhub:" in text:
        new = re.sub(r"http://127\.0\.0\.1:\d+/mcp", f"http://127.0.0.1:{port}/mcp", text)
        if new != text:
            pcfg.write_text(new, encoding="utf-8")
    else:
        add = (APP / "hermes" / "profile" / "config-append.yaml").read_text(encoding="utf-8")
        add = re.sub(r"http://127\.0\.0\.1:\d+/mcp", f"http://127.0.0.1:{port}/mcp", add)
        pcfg.write_text(text.rstrip("\n") + "\n" + add, encoding="utf-8")
    shutil.copytree(APP / "hermes" / "plugin" / "taskhub-status", PROFILE / "plugins" / "taskhub-status", dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("__pycache__"))
    log(f"профиль: инструменты taskhub, memory, session_search, web; MCP Task Hub на порту {port}; плагин строки состояния")

    # 3. ключи профиля: свой ключ API, адрес и токен Task Hub, ключи модели из default
    penv = PROFILE / ".env"
    p = read_env(penv)
    pkey = p.get("API_SERVER_KEY") or secrets.token_hex(24)
    vals = {"API_SERVER_KEY": pkey, "TASKHUB_URL": f"http://127.0.0.1:{port}", "TASKHUB_MCP_TOKEN": t["TASKHUB_MCP_TOKEN"]}
    h = read_env(henv)
    model_keys = [k for k in h if (k.endswith("_API_KEY") or k.endswith("_BASE_URL")) and k != "API_SERVER_KEY" and h[k]]
    for k in model_keys:
        if not p.get(k):
            vals[k] = h[k]
    set_env(penv, vals)
    log(f"ключи профиля записаны (ключей модели из default: {len([k for k in model_keys if not p.get(k)])})")

    # 4. Telegram: отдельный бот профиля или общий бот default; маршрут webhook для уведомлений Task Hub
    hook = t.get("TASKHUB_HERMES_WEBHOOK_SECRET") or secrets.token_hex(24)
    p = read_env(penv)
    own_bot = bool(p.get("TELEGRAM_BOT_TOKEN"))
    if not own_bot and ask("Подключить отдельного Telegram-бота для Task Hub сейчас (нужен токен от @BotFather)?", False):
        tok = getpass.getpass("Токен бота (ввод не виден): ").strip()
        if tok:
            who = {k: h[k] for k in ("TELEGRAM_ALLOWED_USERS", "TELEGRAM_HOME_CHANNEL") if h.get(k)}
            if "TELEGRAM_ALLOWED_USERS" not in who:
                uid = input("Ваш номер в Telegram (числом; узнать — у @userinfobot): ").strip()
                if uid:
                    who["TELEGRAM_ALLOWED_USERS"] = uid
                    who["TELEGRAM_HOME_CHANNEL"] = uid
            set_env(penv, {**who, "TELEGRAM_BOT_TOKEN": tok})
            del tok
            proxy = input("Прокси для Telegram [Enter — http://127.0.0.1:12334, «-» — без прокси]: ").strip()
            proxy = "" if proxy == "-" else (proxy or "http://127.0.0.1:12334")
            if proxy:
                hermes("-p", "taskhub", "config", "set", "platforms.telegram.proxy_url", proxy)
            hermes("-p", "taskhub", "config", "set", "platform_toolsets.telegram", "[taskhub, memory, session_search, web]")
            own_bot = True
            log("бот профиля taskhub подключён" + (f", прокси {proxy}" if proxy else ", без прокси"))
    hook_url = ""
    if own_bot or h.get("TELEGRAM_BOT_TOKEN"):
        args = ["webhook", "subscribe", "taskhub", "--deliver", "telegram", "--deliver-only", "--signature", "generic",
                "--prompt", "{text}", "--description", "Task Hub: уведомления в Telegram без модели", "--secret", hook]
        if own_bot:
            args += ["--route-profile", "taskhub"]
        r = hermes(*args, check=False)
        if r.returncode != 0:
            log("маршрут webhook не создан: " + (r.stdout + r.stderr).replace(hook, "***").strip()[-300:])
        else:
            hook_url = "http://127.0.0.1:8644" + ("/p/taskhub" if own_bot else "") + "/webhooks/taskhub"
            log("уведомления Task Hub пойдут через " + ("бота профиля taskhub" if own_bot else "общего бота Гермеса"))
    else:
        log("Telegram-бота нет ни у профиля, ни у default — уведомления в Telegram не настроены")

    # 5. Task Hub смотрит в профиль taskhub
    set_env(tenv, {"TASKHUB_HERMES_URL": "http://127.0.0.1:8642/p/taskhub", "TASKHUB_HERMES_KEY": pkey,
                   "TASKHUB_HERMES_WEBHOOK_URL": hook_url, "TASKHUB_HERMES_WEBHOOK_SECRET": hook if hook_url else ""})
    log("Task Hub переключён на профиль taskhub")

    if changed or own_bot:
        if ask("Перезапустить шлюз Гермеса сейчас? Он прервёт свои текущие дела на несколько секунд", True):
            r = hermes("gateway", "restart", check=False)
            log("шлюз Гермеса перезапущен" if r.returncode == 0 else
                "шлюз не перезапустился сам — закройте и снова откройте Гермеса: " + (r.stdout + r.stderr).strip()[-200:])
        else:
            log("перезапустите Гермеса позже — до этого Task Hub его не увидит")
    cmd_restart(None)
    log("жду, пока Гермес увидит профиль taskhub (до 2 минут)…")
    for _ in range(60):
        if http("GET", "http://127.0.0.1:8642/p/taskhub/v1/capabilities", headers={"Authorization": f"Bearer {pkey}"})[0] == 200:
            break
        time.sleep(2)
    else:
        die("профиль taskhub не отвечает на 127.0.0.1:8642/p/taskhub — запустите «Task Hub — проверка» через пару минут")
    st, _ = http("POST", base() + "/api/digest/sync", {})
    log("задания дайджестов сверены" if st == 200 else f"задания дайджестов не сверились ({st}) — «Настройки → Сверить»")
    log("Проверяю связку…")
    cmd_check(argparse.Namespace(pause=False))


# ---------------------------------------------------------------- точка входа

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("init")
    i.add_argument("--port", default="8780")
    i.add_argument("--hermes-url", default="")
    i.add_argument("--hermes-key-file", default="")
    i.add_argument("--data", default="")
    for n in ("stop", "start", "backup", "install-task", "remove-task"):
        sub.add_parser(n)
    e = sub.add_parser("export")
    e.add_argument("--src", default="", help="папка Task Hub (по умолчанию — эта установка)")
    e.add_argument("--out", default="")
    e.add_argument("--check", action="store_true")
    for n in ("check", "connect-hermes", "restart"):
        sub.add_parser(n).add_argument("--pause", action="store_true")
    a = ap.parse_args()
    fn = {"init": cmd_init, "stop": cmd_stop, "start": cmd_start, "restart": cmd_restart, "backup": cmd_backup,
          "install-task": cmd_install_task, "remove-task": cmd_remove_task, "export": cmd_export,
          "check": cmd_check, "connect-hermes": cmd_connect_hermes}[a.cmd]
    sys.exit(fn(a) or 0)


if __name__ == "__main__":
    main()
