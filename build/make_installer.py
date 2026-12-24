"""Сборка установочника Task Hub: dist/TaskHub-Setup-<версия>.exe. Запуск: node build/make-installer.mjs

1. Интерфейс собирается (npm run build).
2. Стадия build/installer/stage: встроенный Python 3.12 (embeddable с python.org, sha256 сверяется) с зависимостями
   из backend/uv.lock с sha256 (PyYAML для проверки профиля — тоже там), код taskhub, интерфейс, VERSION, run.py, инструменты
   обслуживания, файлы профиля Гермеса и плагин строки состояния, инструкции.
3. Проба стадии: встроенный Python запускает Task Hub на свободном порту с пустой базой во временной папке —
   /api/health и /api/meta с этой версией; там же собирается и сверяется файл переноса. Значит, всё нужное внутри.
4. Inno Setup (ISCC) упаковывает стадию; рядом кладётся «Установка.md».
"""
import hashlib
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "build" / "installer"
STAGE = WORK / "stage"
CACHE = WORK / "cache"
DIST = ROOT / "dist"
PY_VER = "3.12.10"
PY_URL = f"https://www.python.org/ftp/python/{PY_VER}/python-{PY_VER}-embed-amd64.zip"
PY_SHA256 = "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"  # закреплён при первой загрузке 22.12.2026
ISCC = Path(os.environ["LOCALAPPDATA"]) / "Programs" / "Inno Setup 6" / "ISCC.exe"
t0 = time.time()


def step(msg: str) -> None:
    print(f"[{int(time.time() - t0)} с] {msg}", flush=True)


def fail(msg: str) -> None:
    print("INSTALLER FAIL: " + msg, flush=True)
    sys.exit(1)


def sh(args: list, cwd: Path | None = None, env: dict | None = None) -> str:
    r = subprocess.run(args, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, **(env or {})}, shell=isinstance(args, str))
    if r.returncode != 0:
        fail(f"{args if isinstance(args, str) else ' '.join(map(str, args[:4]))}:\n{(r.stdout + r.stderr)[-2500:]}")
    return r.stdout


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def get(url: str, timeout: float = 5):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8")
    except OSError as e:
        return 0, str(e)


def embedded_python() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    z = CACHE / f"python-{PY_VER}-embed-amd64.zip"
    if not z.exists():
        step(f"скачиваю встроенный Python {PY_VER}")
        urllib.request.urlretrieve(PY_URL, z)
    got = sha256(z)
    pin = CACHE / "python.sha256"
    if PY_SHA256 != "PIN" and got != PY_SHA256:
        fail(f"sha256 встроенного Python {got} не совпал с {PY_SHA256}")
    if pin.exists() and pin.read_text().strip() != got:
        fail(f"sha256 встроенного Python {got} не совпал с записанным при первой сборке")
    pin.write_text(got)
    py = STAGE / "python"
    with zipfile.ZipFile(z) as f:
        f.extractall(py)
    # ._pth: стандартная библиотека из zip, Lib\site-packages и import site (обработка .pth пакетов)
    pth = py / "python312._pth"
    pth.write_text("python312.zip\n.\nLib\\site-packages\nimport site\n", encoding="utf-8")
    step(f"встроенный Python {PY_VER} (sha256 {got[:16]}…)")


def dependencies() -> None:
    req = WORK / "requirements.txt"
    # версии и sha256 каждого пакета — из backend/uv.lock (PyYAML для «Task Hub — проверка» тоже там):
    # подменённый на зеркале пакет не установится
    sh(["uv", "export", "--frozen", "--no-dev", "--no-emit-project", "--no-header", "-o", str(req)],
       cwd=ROOT / "backend")
    site = STAGE / "python" / "Lib" / "site-packages"
    sh(["uv", "pip", "install", "--quiet", "--target", str(site), "--python-version", "3.12",
        "--python-platform", "x86_64-pc-windows-msvc", "--only-binary", ":all:", "--require-hashes", "-r", str(req)])
    n = sum(1 for p in site.iterdir() if p.name.endswith(".dist-info"))
    step(f"зависимости: {n} пакетов из backend/uv.lock")


def code() -> None:
    app = STAGE / "app"
    shutil.copytree(ROOT / "backend" / "taskhub", app / "taskhub", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(ROOT / "frontend" / "dist", app / "static")
    shutil.copyfile(ROOT / "VERSION", app / "VERSION")
    shutil.copyfile(ROOT / "installer" / "run.py", STAGE / "run.py")
    (STAGE / "tools").mkdir()
    for f in ("taskhub_ctl.py", "live_profile.py"):
        shutil.copyfile(ROOT / "installer" / f, STAGE / "tools" / f)
    hp = STAGE / "hermes"
    shutil.copytree(ROOT / "hermes-profile", hp / "profile", ignore=shutil.ignore_patterns("Инструкция.md"))
    shutil.copytree(ROOT / "hermes-plugin" / "taskhub-status", hp / "plugin" / "taskhub-status",
                    ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copyfile(ROOT / "installer" / "hermes" / "Гермес.md.in", hp / "Гермес.md.in")
    shutil.copyfile(ROOT / "installer" / "Установка.md", STAGE / "Установка.md")
    step("код, интерфейс, инструменты и файлы Гермеса разложены")


def probe(ver: str) -> None:
    """Встроенный Python из стадии запускает Task Hub в пустой временной папке: всё нужное — внутри."""
    py = STAGE / "python" / "python.exe"
    env = {"PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8"}
    with tempfile.TemporaryDirectory(prefix="taskhub-probe-") as t:
        tdir = Path(t)
        shutil.copytree(STAGE / "app", tdir / "app")
        shutil.copytree(STAGE / "tools", tdir / "tools")
        shutil.copyfile(STAGE / "run.py", tdir / "run.py")
        port = free_port()
        (tdir / "data").mkdir()
        (tdir / ".env").write_text(
            f"TASKHUB_PORT={port}\nTASKHUB_HOST=127.0.0.1\nTASKHUB_MCP_TOKEN=probe\n"
            f"TASKHUB_DB={(tdir / 'data' / 'taskhub.sqlite3').as_posix()}\n"
            f"TASKHUB_STATIC={(tdir / 'app' / 'static').as_posix()}\nTASKHUB_TZ=Asia/Yekaterinburg\n", encoding="utf-8")
        p = subprocess.Popen([str(py), str(tdir / "run.py")], cwd=tdir, env={**os.environ, **env},
                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        try:
            base = f"http://127.0.0.1:{port}"
            for _ in range(120):
                if get(base + "/api/health")[0] == 200:
                    break
                if p.poll() is not None:
                    fail("Task Hub из стадии упал при запуске:\n" + p.stderr.read().decode("utf-8", "replace")[-2000:])
                time.sleep(0.5)
            else:
                fail("Task Hub из стадии не ответил за 60 с")
            st, meta = get(base + "/api/meta")
            if st != 200 or f'"version":"{ver}"' not in meta.replace(" ", ""):
                fail(f"/api/meta из стадии: {st} {meta[:300]}")
            st, page = get(base + "/")
            if st != 200 or 'id="root"' not in page:
                fail("интерфейс из стадии не отдаётся")
            # файл переноса и проверка — тем же встроенным Python (sqlite3, zipfile, PyYAML, httpx)
            out = sh([str(py), str(tdir / "tools" / "taskhub_ctl.py"), "export", "--src", str(tdir),
                      "--out", str(tdir / "x.zip"), "--check"], env=env)
            if "EXPORT OK" not in out:
                fail("перенос данных встроенным Python: " + out[-500:])
            sh([str(py), "-c", "import yaml, httpx, uvicorn, mcp, sqlalchemy, fastapi, apscheduler, tzdata"], env=env)
        finally:
            p.kill()
            p.wait()
    leaks = [x for x in STAGE.rglob("__pycache__")]
    if leaks:
        fail(f"в стадии появились __pycache__: {leaks[:3]}")
    step(f"проба: встроенный Python поднял Task Hub {ver} на порту {port}, интерфейс и перенос данных работают")


def pack(ver: str) -> Path:
    if not ISCC.exists():
        fail(f"нет Inno Setup: {ISCC} — winget install JRSoftware.InnoSetup --scope user")
    # ISCC читает .iss как UTF-8 только с BOM
    iss = WORK / "TaskHub.iss"
    iss.write_bytes(b"\xef\xbb\xbf" + (ROOT / "installer" / "TaskHub.iss").read_bytes())
    DIST.mkdir(exist_ok=True)
    sh([str(ISCC), "/Q", f"/DAppVersion={ver}", f"/DStage={STAGE}", f"/DOutDir={DIST}", str(iss)])
    exe = DIST / f"TaskHub-Setup-{ver}.exe"
    if not exe.exists():
        fail("ISCC не создал " + exe.name)
    shutil.copyfile(ROOT / "installer" / "Установка.md", DIST / "Установка.md")
    return exe


def same_tree(a: Path, b: Path) -> list[str]:
    """Файлы, которые отличаются между a и b (без __pycache__)."""
    def files(d: Path) -> dict:
        return {p.relative_to(d).as_posix(): p for p in d.rglob("*") if p.is_file() and "__pycache__" not in p.parts}
    fa, fb = files(a), files(b)
    diff = sorted(set(fa) ^ set(fb))
    diff += [k for k in sorted(set(fa) & set(fb)) if fa[k].read_bytes() != fb[k].read_bytes()]
    return diff


def verify(ver: str) -> None:
    """Проверить уже собранный установочник, не пересобирая его (у Inno Setup каждая сборка даёт другой sha256):
    sha256 .exe совпадает с записанным при сборке, стадия совпадает с текущими исходниками, встроенный Python
    из стадии снова поднимает Task Hub."""
    exe = DIST / f"TaskHub-Setup-{ver}.exe"
    rec = DIST / f"TaskHub-Setup-{ver}.sha256"
    if not exe.exists() or not rec.exists():
        fail("нет собранного установочника — node build/make-installer.mjs")
    digest = sha256(exe)
    if rec.read_text(encoding="utf-8").split()[0] != digest:
        fail(f"sha256 {exe.name} не совпал с записанным при сборке")
    step(f"{exe.name}: sha256 {digest[:16]}… совпадает с записанным при сборке")
    sh("npm run build", cwd=ROOT / "frontend")
    pairs = [(ROOT / "backend" / "taskhub", STAGE / "app" / "taskhub"), (ROOT / "frontend" / "dist", STAGE / "app" / "static"),
             (ROOT / "hermes-plugin" / "taskhub-status", STAGE / "hermes" / "plugin" / "taskhub-status")]
    diff = [f"{b.relative_to(STAGE).as_posix()}/{d}" for a, b in pairs for d in same_tree(a, b)]
    for src, dst in [(ROOT / "VERSION", STAGE / "app" / "VERSION"), (ROOT / "installer" / "run.py", STAGE / "run.py"),
                     (ROOT / "installer" / "taskhub_ctl.py", STAGE / "tools" / "taskhub_ctl.py"),
                     (ROOT / "installer" / "live_profile.py", STAGE / "tools" / "live_profile.py"),
                     (ROOT / "installer" / "Установка.md", STAGE / "Установка.md"),
                     (ROOT / "installer" / "hermes" / "Гермес.md.in", STAGE / "hermes" / "Гермес.md.in"),
                     *[(ROOT / "hermes-profile" / n, STAGE / "hermes" / "profile" / n) for n in ("SOUL.md", "AGENTS.md", "config-append.yaml")]]:
        if not dst.exists() or src.read_bytes() != dst.read_bytes():
            diff.append(dst.relative_to(STAGE).as_posix())
    if diff:
        fail("сборка устарела — исходники поменялись после неё, пересоберите: " + ", ".join(diff[:8]))
    step("стадия сборки совпадает с текущими исходниками")
    probe(ver)
    print("INSTALLER OK")


def main() -> None:
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    if "--verify" in sys.argv:
        return verify(ver)
    step(f"Task Hub {ver}: сборка интерфейса")
    sh("npm run build", cwd=ROOT / "frontend")
    if STAGE.exists():
        shutil.rmtree(STAGE)
    STAGE.mkdir(parents=True)
    embedded_python()
    dependencies()
    code()
    probe(ver)
    step("упаковка Inno Setup (сжатие ~1–2 мин)")
    exe = pack(ver)
    size = exe.stat().st_size / 1024 / 1024
    digest = sha256(exe)
    (DIST / f"TaskHub-Setup-{ver}.sha256").write_text(f"{digest}  {exe.name}\n", encoding="utf-8")
    step(f"{exe} — {size:.1f} МБ, sha256 {digest}")
    print("INSTALLER OK")


if __name__ == "__main__":
    main()
