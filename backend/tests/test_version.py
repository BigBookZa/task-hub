"""Версия установки в /api/meta: в разработке — «разработка», в установке — из файла VERSION рядом с кодом."""
from taskhub.app import app_version


def test_meta_version_in_dev(client):
    assert client.get("/api/meta").json()["version"] == "разработка"


def test_version_from_file(tmp_path):
    assert app_version(tmp_path) == "разработка"
    (tmp_path / "VERSION").write_text("1.6.0\n", encoding="utf-8")
    assert app_version(tmp_path) == "1.6.0"
