"""Перенос данных на сервер из файла переноса (taskhub-data-*.zip, его делает build/export-data.mjs на ПК).
Только при первой установке: база уже есть — ничего не делает. Скриншоты — только простые имена внутри files.
python3 import_data.py <zip> <папка данных>   → печатает IMPORT OK"""
import json
import re
import shutil
import sqlite3
import sys
import zipfile
from pathlib import Path

COUNTED = ("task", "goal", "kb_article", "record")
SAFE = re.compile(r"[0-9A-Za-zА-Яа-яЁё_.-]{1,200}")


def counts(db: Path) -> dict:
    c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        have = {r[0] for r in c.execute("select name from sqlite_master where type='table'")}
        return {t: (c.execute(f"select count(*) from {t}").fetchone()[0] if t in have else 0) for t in COUNTED}
    finally:
        c.close()


def main() -> int:
    zf, data = Path(sys.argv[1]), Path(sys.argv[2])
    db = data / "taskhub.sqlite3"
    if db.exists():
        print("база уже есть — перенос пропущен")
        print("IMPORT OK")
        return 0
    with zipfile.ZipFile(zf) as z:
        names = z.namelist()
        if "manifest.json" not in names or "taskhub.sqlite3" not in names:
            sys.exit(f"{zf.name} — не файл переноса Task Hub")
        man = json.loads(z.read("manifest.json"))
        tmp = data / "taskhub.import"
        with z.open("taskhub.sqlite3") as s, open(tmp, "wb") as d:
            shutil.copyfileobj(s, d)
        c = sqlite3.connect(tmp)
        ok = c.execute("pragma integrity_check").fetchone()[0]
        c.close()
        n = counts(tmp)
        if ok != "ok" or n != {k: man["counts"].get(k, 0) for k in COUNTED}:
            tmp.unlink()
            sys.exit(f"база в файле не та: целостность {ok}, {n} против {man['counts']}")
        tmp.rename(db)
        files = data / "files"
        files.mkdir(exist_ok=True)
        k = 0
        for name in names:
            rel = name[len("files/"):] if name.startswith("files/") else None
            if not rel or name.endswith("/"):
                continue
            if not SAFE.fullmatch(rel) or rel.startswith("."):
                print(f"странное имя «{name}» — пропущено")
                continue
            with z.open(name) as s, open(files / rel, "wb") as d:
                shutil.copyfileobj(s, d)
            k += 1
    print(f"перенесено: {n}, скриншотов {k} (файл собран {man.get('exported_at')})")
    print("IMPORT OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
