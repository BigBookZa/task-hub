"""Комплект Task Hub для Linux-сервера: dist/taskhub-server-<версия>.tar.gz. Запуск: node build/make-server-kit.mjs
В комплекте: app/taskhub (код), app/static (интерфейс), site (пакеты из backend/uv.lock с sha256, готовые колёса
manylinux x86_64 под Python 3.12 — pip и интернет на сервере не нужны), server/ (установка, служба, nginx), VERSION.
Тексты сценариев — с переводом строки LF, исполняемые — 755, владелец root. Ключей и данных в комплекте нет.
  --verify   проверить уже собранный комплект (состав, LF, нет секретов) → KIT OK"""
import hashlib
import io
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
WORK = ROOT / "build" / "_kit"
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
NAME = f"taskhub-server-{VERSION}"
OUT = DIST / f"{NAME}.tar.gz"
EXEC = {"server/install.sh", "server/https.sh", "server/inventory.sh", "server/hermes_refresh.sh", "server/taskhub-ctl"}
TEXT = (".sh", ".service", ".conf", ".py", ".md", ".txt", "taskhub-ctl", "VERSION")
REQUIRED = ["VERSION", "app/VERSION", "app/taskhub/app.py", "app/taskhub/auth.py", "app/taskhub/security.py", "app/static/index.html",
            "app/static/theme.js", "server/install.sh", "server/taskhub.service", "server/import_data.py",
            "server/taskhub-ctl", "server/hermes_connect.py", "hermes/profile/SOUL.md", "hermes/profile/config-append.yaml",
            "hermes/plugin/taskhub-status", "site/fastapi", "site/uvicorn", "site/sqlalchemy", "site/segno", "site/yaml"]
FORBIDDEN = (".env", "taskhub.sqlite3", "__pycache__", ".pyc", "env.before-")


def step(m: str) -> None:
    print(f"== {m}", flush=True)


def fail(m: str) -> None:
    print(f"ОШИБКА: {m}")
    print("KIT FAIL")
    sys.exit(1)


def sh(cmd: list[str], cwd: Path | None = None) -> None:
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        fail(f"{' '.join(cmd[:3])}…: {r.stdout[-1500:]}{r.stderr[-1500:]}")


def stage() -> Path:
    if WORK.exists():
        shutil.rmtree(WORK)
    top = WORK / NAME
    (top / "app").mkdir(parents=True)
    shutil.copytree(ROOT / "backend" / "taskhub", top / "app" / "taskhub", ignore=shutil.ignore_patterns("__pycache__"))
    if not (ROOT / "frontend" / "dist" / "index.html").exists():
        fail("нет frontend/dist — сначала node build/run.mjs frontend-build")
    shutil.copytree(ROOT / "frontend" / "dist", top / "app" / "static")
    shutil.copyfile(ROOT / "VERSION", top / "VERSION")
    shutil.copyfile(ROOT / "VERSION", top / "app" / "VERSION")  # app_version() ищет VERSION рядом с пакетом taskhub
    shutil.copytree(ROOT / "deploy" / "server", top / "server", ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    # профиль Гермеса для server/hermes_connect.py
    (top / "hermes" / "profile").mkdir(parents=True)
    for n in ("SOUL.md", "AGENTS.md", "config-append.yaml"):
        shutil.copyfile(ROOT / "hermes-profile" / n, top / "hermes" / "profile" / n)
    shutil.copytree(ROOT / "hermes-plugin" / "taskhub-status", top / "hermes" / "plugin" / "taskhub-status",
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    req = WORK / "requirements.txt"
    # версии и sha256 — из backend/uv.lock: подменённый на зеркале пакет не установится
    sh(["uv", "export", "--frozen", "--no-dev", "--no-emit-project", "--no-header", "-o", str(req)], cwd=ROOT / "backend")
    sh(["uv", "pip", "install", "--quiet", "--target", str(top / "site"), "--python-version", "3.12",
        "--python-platform", "x86_64-manylinux_2_28", "--only-binary", ":all:", "--require-hashes", "-r", str(req)])
    shutil.rmtree(top / "site" / "bin", ignore_errors=True)  # консольные обёртки с путями этого ПК не нужны
    n = sum(1 for p in (top / "site").iterdir() if p.name.endswith(".dist-info"))
    step(f"пакеты: {n} из backend/uv.lock (manylinux x86_64, Python 3.12)")
    return top


def pack(top: Path) -> None:
    DIST.mkdir(exist_ok=True)
    tmp = OUT.with_suffix(".part")
    with tarfile.open(tmp, "w:gz", format=tarfile.PAX_FORMAT) as tar:
        for p in sorted([top, *top.rglob("*")]):
            rel = p.relative_to(top).as_posix()
            arc = NAME if rel == "." else f"{NAME}/{rel}"
            if p.is_dir():
                ti = tarfile.TarInfo(arc)
                ti.type, ti.mode = tarfile.DIRTYPE, 0o755
                data = None
            else:
                raw = p.read_bytes()
                if (rel.startswith(("server/", "hermes/", "VERSION")) or rel == "app/VERSION") and p.name.endswith(TEXT + (".yaml",)):
                    raw = raw.replace(b"\r\n", b"\n")
                ti = tarfile.TarInfo(arc)
                ti.size, ti.mode = len(raw), (0o755 if rel in EXEC else 0o644)
                data = io.BytesIO(raw)
            ti.uid = ti.gid = 0
            ti.uname = ti.gname = "root"
            ti.mtime = int(p.stat().st_mtime)
            tar.addfile(ti, data)
    tmp.replace(OUT)


def fresh(tar: tarfile.TarFile, members: dict) -> None:
    """Код и сайт в комплекте — те же байты, что сейчас в исходниках: старый комплект с тем же номером не пройдёт."""
    for src, dst in ((ROOT / "backend" / "taskhub", "app/taskhub"), (ROOT / "frontend" / "dist", "app/static")):
        pre = f"{NAME}/{dst}/"
        want = {p.relative_to(src).as_posix(): p.read_bytes() for p in src.rglob("*") if p.is_file() and "__pycache__" not in p.parts}
        have = {n[len(pre):]: tar.extractfile(m).read() for n, m in members.items() if m.isfile() and n.startswith(pre)}
        diff = sorted(k for k in want.keys() | have.keys() if want.get(k) != have.get(k))
        if diff or not want:
            fail(f"комплект собран не из текущих исходников ({dst}: {', '.join(diff[:5])}) — соберите заново: node build/make-server-kit.mjs")


def verify() -> None:
    if not OUT.exists():
        fail(f"нет {OUT.name}")
    with tarfile.open(OUT, "r:gz") as tar:
        members = {m.name: m for m in tar.getmembers()}
        for m in members.values():
            if not m.name.startswith(NAME + "/") and m.name != NAME:
                fail(f"лишний путь {m.name}")
            if m.issym() or m.islnk() or ".." in m.name.split("/"):
                fail(f"ссылка или выход из папки: {m.name}")
            if any(f in m.name.rsplit("/", 1)[-1] for f in FORBIDDEN):
                fail(f"в комплекте не должно быть {m.name}")
        for r in REQUIRED:
            if f"{NAME}/{r}" not in members:
                fail(f"нет {r}")
        for r in EXEC:
            m = members.get(f"{NAME}/{r}")
            if m and m.mode & 0o111 == 0:
                fail(f"{r} не исполняемый")
        for name, m in members.items():
            if m.isfile() and name.startswith(f"{NAME}/server/"):
                raw = tar.extractfile(m).read()
                if b"\r" in raw:
                    fail(f"{name}: переводы строк CRLF")
        so = [n for n in members if n.startswith(f"{NAME}/site/pydantic_core/") and n.endswith(".so")]
        if not any("x86_64-linux-gnu" in n for n in so):
            fail("pydantic_core не под Linux x86_64")
        if any(n.endswith((".pyd", ".dll", ".exe")) for n in members):
            fail("в пакетах есть файлы Windows")
        ver = tar.extractfile(members[f"{NAME}/VERSION"]).read().decode().strip()
        if ver != VERSION:
            fail(f"версия в комплекте {ver}, ожидалась {VERSION}")
        fresh(tar, members)
    digest = hashlib.sha256(OUT.read_bytes()).hexdigest()
    step(f"{OUT.name}: {len(members)} записей, {OUT.stat().st_size // 1024} КБ, sha256 {digest}")
    print("KIT OK")


def main() -> None:
    if "--verify" not in sys.argv:
        top = stage()
        pack(top)
        shutil.rmtree(WORK)
        step(f"собран {OUT}")
    verify()


if __name__ == "__main__":
    main()
