"""Испытание установочника на этом ПК (G6). Запускает build/test-installer.mjs с правами администратора (один запрос).

Ставит Task Hub в отдельную папку E:\\TaskHub-installtest на порт 8791 и проверяет по шагам:
  установка с файлом переноса → обновление поверх → «Task Hub — проверка» → перезапуск без прав администратора →
  удаление → уборка папки. Всё время следит, что рабочий E:\\TaskHub (порт 8780) отвечает и его файлы не меняются.
Результат — build/installer/test-result.json с sha256 испытанного .exe: --verify сверяет его с текущей сборкой.
При любом сбое удаление и уборка всё равно выполняются, чтобы на ПК ничего не осталось.
"""
import datetime as dt
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import traceback
import urllib.request
import winreg
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIR = Path("E:/TaskHub-installtest")
PORT = 8791
LIVE = Path("E:/TaskHub")
APPID = "{7E3C1B5A-2F4D-4E8B-9A61-5C0D3F2B8E41}_is1"
UNINST = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall" + "\\" + APPID
COMMON_PROGRAMS = Path(os.environ.get("ProgramData", "C:/ProgramData")) / "Microsoft/Windows/Start Menu/Programs/Task Hub"
PUBLIC_DESKTOP = Path(os.environ.get("PUBLIC", "C:/Users/Public")) / "Desktop" / "Task Hub.url"
COUNTED = ("task", "goal", "kb_article", "record")
steps: list[dict] = []


def rec(name: str, ok: bool, detail: str = "") -> bool:
    steps.append({"step": name, "ok": bool(ok), "detail": detail})
    print(("ok     " if ok else "ОШИБКА ") + name + (f" — {detail}" if detail else ""), flush=True)
    return ok


def sh(args, timeout=600) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)


def get(url: str):
    try:
        with urllib.request.urlopen(url, timeout=3) as r:
            return r.status, json.loads(r.read() or b"null")
    except Exception as e:  # noqa: BLE001
        return 0, str(e)


def wait_health(port: int, sec: int = 90) -> bool:
    for _ in range(sec * 2):
        if get(f"http://127.0.0.1:{port}/api/health")[0] == 200:
            return True
        time.sleep(0.5)
    return False


def env_of(p: Path) -> dict:
    out = {}
    for line in p.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def counts(db: Path) -> dict:
    c = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    try:
        return {t: c.execute(f"select count(*) from {t}").fetchone()[0] for t in COUNTED}
    finally:
        c.close()


ADMINS, SYSTEM = "S-1-5-32-544", "S-1-5-18"
WIDE = {"S-1-5-32-545": "Пользователи", "S-1-5-11": "Прошедшие проверку", "S-1-1-0": "Все"}


def my_sid() -> str:
    exe = Path(os.environ.get("SystemRoot", "C:/Windows")) / "System32" / "whoami.exe"
    r = sh([str(exe), "/user", "/fo", "csv", "/nh"])
    return r.stdout.strip().rsplit(",", 1)[-1].strip('"')


def acl(p: Path) -> dict:
    """SID → права (FileSystemRights) по Get-Acl; Rights из нескольких записей склеиваются."""
    ps = ("(Get-Acl -LiteralPath $env:ACL_PATH).Access | ForEach-Object { "
          "$_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value + '|' + $_.FileSystemRights }")
    r = subprocess.run(["powershell.exe", "-NoProfile", "-Command", ps], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", env={**os.environ, "ACL_PATH": str(p)}, timeout=60)
    out: dict = {}
    for line in r.stdout.splitlines():
        if "|" in line:
            sid, rights = line.strip().split("|", 1)
            out[sid] = f"{out[sid]}, {rights}" if sid in out else rights
    return out


def writes(rights: str) -> bool:
    return any(w in rights for w in ("FullControl", "Modify", "Write", "AppendData", "CreateFiles"))


def task_xml() -> str:
    r = sh(["schtasks", "/Query", "/TN", "TaskHub", "/XML"])
    return r.stdout if r.returncode == 0 else ""


def uninstall_key() -> dict | None:
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, UNINST, 0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as k:
            return {n: winreg.QueryValueEx(k, n)[0] for n in ("DisplayName", "DisplayVersion")}
    except OSError:
        return None


def live_snapshot() -> dict:
    """Рабочий E:\\TaskHub: всё, кроме data и logs (их пишет сам работающий сервис), плюс ярлык автозапуска."""
    snap = {}
    for p in sorted(LIVE.rglob("*")):
        rel = p.relative_to(LIVE).as_posix()
        if rel.split("/")[0] in ("data", "logs") or rel == "taskhub.pid" or "__pycache__" in rel or not p.is_file():
            continue
        st = p.stat()
        snap[rel] = (st.st_size, st.st_mtime_ns)
    vbs = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs/Startup/TaskHub.vbs"
    if vbs.exists():
        snap["<Startup>/TaskHub.vbs"] = (vbs.stat().st_size, vbs.stat().st_mtime_ns)
    return snap


def pid() -> str:
    f = DIR / "logs" / "taskhub.pid"
    return f.read_text().strip() if f.exists() else ""


def run_installer(exe: Path, data: Path | None, log: str) -> int:
    args = [str(exe), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", f"/DIR={DIR}", f"/PORT={PORT}",
            f"/LOG={ROOT / 'build' / 'installer' / log}"]
    if data:
        args.append(f"/DATA={data}")
    return sh(args, timeout=900).returncode


def uninstall() -> bool:
    un = DIR / "unins000.exe"
    if not un.exists():
        return uninstall_key() is None
    subprocess.run([str(un), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], timeout=300)
    for _ in range(240):  # деинсталлятор копирует себя во временную папку и работает уже оттуда
        if uninstall_key() is None and not un.exists():
            return True
        time.sleep(0.5)
    return False


def main() -> None:
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    exe = ROOT / "dist" / f"TaskHub-Setup-{ver}.exe"
    out = ROOT / "build" / "installer" / "test-result.json"
    exe_sha = hashlib.sha256(exe.read_bytes()).hexdigest()
    zips = sorted((ROOT / "dist").glob("taskhub-data-*.zip"))
    if not zips:
        raise SystemExit("нет dist/taskhub-data-*.zip — сначала node build/export-data.mjs")
    data = zips[-1]
    want = json.loads(zipfile.ZipFile(data).read("manifest.json"))["counts"]
    installed = False
    live_before = None
    try:
        # 0. исходное состояние: тестовой папки и задания нет, рабочий Task Hub отвечает
        if DIR.exists():
            raise SystemExit(f"{DIR} уже есть — уберите вручную, испытание его не трогает")
        if task_xml():
            raise SystemExit("задание планировщика TaskHub уже есть — испытание его не трогает")
        live_before = live_snapshot()
        rec("рабочий E:\\TaskHub отвечает до испытания", get("http://127.0.0.1:8780/api/health")[0] == 200)

        # 1. установка с файлом переноса
        code = run_installer(exe, data, "install1.log")
        installed = True
        rec("установка: код выхода 0", code == 0, f"код {code}")
        rec("сервис отвечает на 8791", wait_health(PORT))
        st, meta = get(f"http://127.0.0.1:{PORT}/api/meta")
        rec("версия в сервисе", st == 200 and meta.get("version") == ver, f"{meta.get('version') if st == 200 else st}")
        got = counts(DIR / "data" / "taskhub.sqlite3")
        rec("данные перенесены", got == want, f"{got}")
        x = task_xml()
        rec("задание: при включении, S4U, без ограничения времени, run.py этой папки",
            all(s in x for s in ("<BootTrigger>", "<LogonType>S4U</LogonType>", "<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"))
            and "TaskHub-installtest" in x)
        lnk = sorted(p.name for p in COMMON_PROGRAMS.glob("*")) if COMMON_PROGRAMS.exists() else []
        need = ["Task Hub.url", "Task Hub — проверка.lnk", "Подключить Гермеса.lnk", "Перезапустить Task Hub.lnk",
                "Удалить Task Hub.lnk"]
        rec("ярлыки в «Пуске» и на рабочем столе", all(n in lnk for n in need) and PUBLIC_DESKTOP.exists(), ", ".join(lnk))
        rec("ярлык ведёт на порт 8791", f"127.0.0.1:{PORT}" in (COMMON_PROGRAMS / "Task Hub.url").read_text(errors="replace"))
        k = uninstall_key()
        rec("в «Программах и компонентах»", bool(k) and k["DisplayVersion"] == ver, f"{k}")
        env1 = env_of(DIR / ".env")
        rec(".env: порт 8791, токен MCP задан", env1.get("TASKHUB_PORT") == str(PORT) and len(env1.get("TASKHUB_MCP_TOKEN", "")) == 48)
        rec(".env: свои токены для скриптов и для команд установки",
            all(len(env1.get(k, "")) >= 32 for k in ("TASKHUB_EXT_TOKEN", "TASKHUB_ADMIN_TOKEN"))
            and len({env1.get("TASKHUB_MCP_TOKEN"), env1.get("TASKHUB_EXT_TOKEN"), env1.get("TASKHUB_ADMIN_TOKEN")}) == 3)

        # 1а. права папки: код меняют только администраторы, ключи читают только администраторы, система и владелец
        me = my_sid()
        allowed = {ADMINS, SYSTEM, me}
        root_acl, code_acl, env_acl = acl(DIR), acl(DIR / "app" / "taskhub" / "app.py"), acl(DIR / ".env")
        rec("права: в папке нет «Пользователей», «Прошедших проверку» и «Всех»",
            not (set(root_acl) & set(WIDE)) and not (set(code_acl) & set(WIDE)), f"{root_acl}")
        rec("права: код меняют только администраторы и система",
            bool(code_acl) and all(not writes(r) for s, r in code_acl.items() if s not in (ADMINS, SYSTEM)), f"{code_acl}")
        rec("права: .env — только администраторы, система и владелец сервиса",
            bool(env_acl) and set(env_acl) <= allowed and me in env_acl, f"{env_acl}")
        rec("права: в data владелец пишет", writes(acl(DIR / "data").get(me, "")))

        # 2. перезапуск без прав администратора — так его делает ярлык «Перезапустить Task Hub»
        p0 = pid()
        py = DIR / "python" / "python.exe"
        sh(["runas", "/trustlevel:0x20000", f'"{py}" "{DIR / "tools" / "taskhub_ctl.py"}" restart'])
        changed = False
        for _ in range(120):
            if pid() and pid() != p0 and get(f"http://127.0.0.1:{PORT}/api/health")[0] == 200:
                changed = True
                break
            time.sleep(0.5)
        rec("перезапуск без прав администратора", changed, f"pid {p0} → {pid()}")

        # 3. «Task Hub — проверка»: отчёт без ключей
        r = sh([str(py), str(DIR / "tools" / "taskhub_ctl.py"), "check"])
        rep_f = DIR / "logs" / "check-report.txt"
        rep = rep_f.read_text(encoding="utf-8-sig") if rep_f.exists() else ""
        rec("проверка: ИТОГ всё ok", r.returncode == 0 and "ИТОГ: всё ok" in rep, rep.strip().splitlines()[-1] if rep else r.stdout[-300:])
        rec("в отчёте нет токена MCP", bool(rep) and env1["TASKHUB_MCP_TOKEN"] not in rep)

        # 4. обновление поверх: копия базы, данные и токен те же
        bk0 = len(list((DIR / "data" / "backups").glob("taskhub-*.sqlite3")))
        code = run_installer(exe, data, "install2.log")
        rec("обновление поверх: код выхода 0", code == 0, f"код {code}")
        rec("после обновления сервис отвечает", wait_health(PORT))
        bk1 = len(list((DIR / "data" / "backups").glob("taskhub-*.sqlite3")))
        rec("копия базы перед обновлением", bk1 == bk0 + 1, f"копий {bk0} → {bk1}")
        rec("токен MCP и порт не поменялись", env_of(DIR / ".env").get("TASKHUB_MCP_TOKEN") == env1["TASKHUB_MCP_TOKEN"]
            and env_of(DIR / ".env").get("TASKHUB_PORT") == str(PORT))
        rec("данные после обновления те же", counts(DIR / "data" / "taskhub.sqlite3") == want)
    except SystemExit as e:
        rec("испытание прервано", False, str(e))
    except Exception:  # noqa: BLE001
        rec("испытание упало", False, traceback.format_exc()[-800:])
    finally:
        # 5. удаление и уборка — всегда
        if installed:
            rec("удаление: деинсталлятор отработал", uninstall())
            rec("после удаления сервис не отвечает", get(f"http://127.0.0.1:{PORT}/api/health")[0] != 200)
            rec("задание планировщика удалено", not task_xml())
            rec("ярлыки убраны", not COMMON_PROGRAMS.exists() and not PUBLIC_DESKTOP.exists())
            rec("база и .env остались", (DIR / "data" / "taskhub.sqlite3").exists() and (DIR / ".env").exists())
            shutil.rmtree(DIR, ignore_errors=True)
            rec("тестовая папка убрана", not DIR.exists())
        if live_before is not None:
            rec("рабочий E:\\TaskHub отвечает после испытания", get("http://127.0.0.1:8780/api/health")[0] == 200)
            rec("файлы рабочего E:\\TaskHub не менялись", live_snapshot() == live_before)
        ok = bool(steps) and all(s["ok"] for s in steps)
        out.write_text(json.dumps({"exe": exe.name, "exe_sha256": exe_sha, "version": ver, "data": data.name,
                                   "at": dt.datetime.now().isoformat(timespec="seconds"), "ok": ok, "steps": steps},
                                  ensure_ascii=False, indent=1), encoding="utf-8")
        print("ИТОГ:", "всё ok" if ok else "есть ошибки", flush=True)


def verify() -> None:
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    exe = ROOT / "dist" / f"TaskHub-Setup-{ver}.exe"
    f = ROOT / "build" / "installer" / "test-result.json"
    if not f.exists() or not exe.exists():
        print("INSTALL TEST FAIL: нет результата испытания или сборки — node build/test-installer.mjs")
        sys.exit(1)
    r = json.loads(f.read_text(encoding="utf-8"))
    sha = hashlib.sha256(exe.read_bytes()).hexdigest()
    for s in r["steps"]:
        print(("ok     " if s["ok"] else "ОШИБКА ") + s["step"] + (f" — {s['detail']}" if s["detail"] else ""))
    if r["exe_sha256"] != sha:
        print(f"INSTALL TEST FAIL: испытан другой .exe ({r['exe_sha256'][:12]}…), текущий {sha[:12]}… — испытать заново")
        sys.exit(1)
    if not r["ok"] or len(r["steps"]) < 20:
        print(f"INSTALL TEST FAIL: шагов {len(r['steps'])}, с ошибкой {sum(1 for s in r['steps'] if not s['ok'])}")
        sys.exit(1)
    print(f"испытан {r['exe']} (sha256 {sha[:16]}…) {r['at']}: шагов {len(r['steps'])}, все ok")
    print("INSTALL TEST OK")


if __name__ == "__main__":
    verify() if "--verify" in sys.argv else main()
