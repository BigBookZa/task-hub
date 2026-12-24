"""Проба распаковки файла переноса (G7): вредные имена в zip не выходят за data/files, обычный скриншот переносится.
Запуск: python build/zipslip_probe.py — печатает ZIPSLIP OK."""
import json
import sqlite3
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "installer"))
import taskhub_ctl as C  # noqa: E402

bad_names = ["../evil.txt", "..\\evil2.txt", "C:/evil3.txt", "/evil4.txt", "sub/evil5.txt", ".hidden", "..", "a\\..\\..\\x"]
for n in bad_names:
    assert C.safe_member(Path(tempfile.gettempdir()), n) is None, n
assert C.safe_member(Path(tempfile.gettempdir()), "20261222-101010-abc123-скриншот.png") is not None

with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    app = tmp / "app"
    (app / "data").mkdir(parents=True)
    db = tmp / "src.sqlite3"
    c = sqlite3.connect(db)
    c.execute("create table task (id integer primary key)")
    c.commit()
    c.close()
    zf = tmp / "перенос.zip"
    with zipfile.ZipFile(zf, "w") as z:
        z.writestr("manifest.json", json.dumps({"counts": {"task": 0, "goal": 0, "kb_article": 0, "record": 0}}))
        z.write(db, "taskhub.sqlite3")
        z.writestr("files/хороший.png", b"\x89PNG")
        for n in ("../../evil.txt", "..\\..\\evil2.txt", "../evil3.txt"):
            z.writestr("files/" + n, b"evil")
    C.APP = app
    C.import_data(zf, app / "data" / "taskhub.sqlite3")
    got = sorted(p.relative_to(tmp).as_posix() for p in tmp.rglob("*") if p.is_file())
    evil = [g for g in got if "evil" in g]
    assert not evil, f"вредные файлы распакованы: {evil}"
    assert "app/data/files/хороший.png" in got, got
print("ZIPSLIP OK")
