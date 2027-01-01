"""Копия проекта для GitHub: вся история master, но без адресов сервера. Локальная история и файлы не меняются.

    backend/.venv/Scripts/python.exe -X utf8 build/publish.py           собрать копию и проверить
    backend/.venv/Scripts/python.exe -X utf8 build/publish.py --push    и отправить (адрес — PUSH_URL в .env.publish)

Что на что заменить и какие папки не брать, лежит в .env.publish (в git не попадает):
    REPLACE <было> <стало>
    DROP <папка/>
    PUSH_URL <адрес репозитория>
Замена одна и та же, поэтому хеши коммитов копии от запуска к запуску не меняются, и отправка только добавляет новые.
Копия не отправляется, если в любом её коммите остался заменяемый адрес, чужой IP, ключ или значение из .env."""
import collections
import glob
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "build" / "tmp" / "publish.git"
# петля, примеры из документации, общие DNS и придуманные адреса в тестах
IP_OK = re.compile(rb"^(127\.0\.0\.1|0\.0\.0\.0|1\.1\.1\.1|77\.88\.8\.8|203\.0\.113\.\d+|10\.0\.0\.5|192\.168\.0\.1|169\.254\.169\.254|93\.184\.216\.34)$")
IP = re.compile(rb"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])")
KEYS = re.compile(rb"BEGIN [A-Z ]*PRIVATE KEY|\bsk-(?!aitunnel-SECRET|e2e)[A-Za-z0-9_-]{16,}|\b\d{8,10}:[A-Za-z0-9_-]{30,}|\bgh[pousr]_[A-Za-z0-9]{20,}"
                  rb"|github_pat_\w{20,}|\bAKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}")
BINARY = re.compile(r"\.(png|jpg|ico|woff2?|gz|zip|pdf)$")


def git(*a, cwd=ROOT, inp=None):
    r = subprocess.run(["git", *a], cwd=cwd, input=inp, capture_output=True)
    if r.returncode:
        sys.exit("git " + a[0] + ": " + r.stderr.decode("utf-8", "replace"))
    return r.stdout


def rules():
    rep, drop, url = [], [], ""
    for line in (ROOT / ".env.publish").read_text("utf-8").splitlines():
        w = line.split()
        if w and w[0] == "REPLACE":
            rep.append((w[1].encode(), w[2].encode()))
        elif w and w[0] == "DROP":
            drop.append(w[1].encode())
        elif w and w[0] == "PUSH_URL":
            url = w[1]
    if not rep:
        sys.exit("в .env.publish нет ни одной замены")
    return sorted(rep, key=lambda x: -len(x[0])), drop, url


def rewrite(src: bytes, rep, drop) -> bytes:
    """Поток git fast-export: замены в содержимом файлов и текстах коммитов, файлы из DROP выпадают."""
    out, i = [], 0
    while i < len(src):
        j = src.index(b"\n", i) + 1
        line = src[i:j]
        i = j
        if line.startswith(b"data "):
            n = int(line[5:])
            d = src[i:i + n]
            i += n
            for a, b in rep:
                d = d.replace(a, b)
            out.append(b"data %d\n" % len(d) + d)
        elif line.startswith((b"M ", b"D ")) and any(line.split(b" ", 3 if line[:1] == b"M" else 1)[-1].lstrip(b'"').startswith(p) for p in drop):
            continue
        else:
            out.append(line)
    return b"".join(out)


def env_values():
    home, local = os.path.expanduser("~"), os.environ.get("LOCALAPPDATA", "")
    files = ["E:/TaskHub/.env", home + "/.hermes/.env", local + "/hermes/.env", *glob.glob(local + "/hermes/profiles/*/.env"), *map(str, ROOT.glob(".env"))]
    got = set()
    for f in filter(os.path.exists, files):
        for line in open(f, encoding="utf-8-sig", errors="replace"):
            m = re.match(r"""\s*(\w*(?:KEY|TOKEN|SECRET|PASS|PW|HASH)\w*)\s*=\s*["']?([^"'\s#]{8,})""", line)
            if m:
                got.add(m[2].encode())
    return got


def check(rep, drop) -> list[str]:
    names = {}
    for line in git("rev-list", "--objects", "master", cwd=OUT).decode("utf-8", "replace").splitlines():
        h, _, p = line.partition(" ")
        names.setdefault(h, p)
    raw, i, bad, secrets, n = git("cat-file", "--batch", cwd=OUT, inp="\n".join(names).encode() + b"\n"), 0, [], env_values(), 0
    while i < len(raw):
        j = raw.index(b"\n", i)
        h, kind, size = raw[i:j].decode().split()
        d = raw[j + 1:j + 1 + int(size)]
        i = j + 2 + int(size)
        if kind == "tree":
            continue
        n += 1
        where = f"{names[h] or '<коммит>'} {h[:8]}"
        bad += [f"остался заменяемый адрес: {where}" for a, _ in rep if a in d]
        bad += [f"значение из .env: {where}" for v in secrets if v in d]
        if any(names[h].encode().startswith(p) for p in drop):
            bad.append(f"файл из DROP: {where}")
        if not BINARY.search(names[h]):
            bad += [f"IP {m.decode()}: {where}" for m in set(IP.findall(d)) if not IP_OK.match(m)]
            bad += [f"похоже на ключ: {where}" for _ in KEYS.findall(d)]
    print(f"проверено файлов и коммитов: {n}, значений из .env: {len(secrets)}")
    return bad


def main():
    rep, drop, url = rules()
    if git("status", "--porcelain").strip():
        print("внимание: есть незакоммиченные правки, в копию они не войдут")
    if OUT.exists():
        shutil.rmtree(OUT, onexc=lambda f, p, e: (os.chmod(p, 0o700), f(p)))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    git("init", "--bare", "-q", "-b", "master", str(OUT))
    git("fast-import", "--quiet", cwd=OUT, inp=rewrite(git("fast-export", "--signed-tags=strip", "--reencode=no", "master"), rep, drop))
    a, b = (int(git("rev-list", "--count", "master", cwd=c)) for c in (ROOT, OUT))
    bad = check(rep, drop)
    if a != b:
        bad.append(f"коммитов {b}, а было {a}")
    for line in collections.Counter(bad):
        print("FAIL", line)
    if bad:
        sys.exit("НЕ ОТПРАВЛЕНО: копия не чистая")
    print(f"коммитов: {b}\nPUBLISH CLEAN OK")
    if "--push" in sys.argv:
        if not url:
            sys.exit("в .env.publish нет PUSH_URL")
        subprocess.run(["git", "push", url, "master:master"], cwd=OUT, check=True)
        print("PUSHED")


if __name__ == "__main__":
    main()
