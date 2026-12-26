"""Страница и файлы сайта: после обновления страница всегда свежая, описание приложения и значки телефона — без входа."""
from dataclasses import replace

from fastapi.testclient import TestClient

from conftest import make_cfg


def test_page_is_fresh_and_phone_files_open_without_login(tmp_path):
    from taskhub.app import create_app

    site = tmp_path / "site"
    (site / "assets").mkdir(parents=True)
    (site / "index.html").write_text("<!doctype html><title>Task Hub</title>", encoding="utf-8")
    (site / "manifest.webmanifest").write_text('{"name": "Task Hub"}', encoding="utf-8")
    (site / "icon-180.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (site / "assets" / "index-1.js").write_text("1", encoding="utf-8")
    cfg = replace(make_cfg(tmp_path, dev=False), static_dir=site, auth_mode="required")
    with TestClient(create_app(cfg)) as c:
        assert c.get("/api/counts").status_code == 401  # вход обязателен
        # любой адрес экрана — та же страница, и браузер каждый раз спрашивает её у службы
        for url in ("/", "/task/5", "/more", "/hermes", "/hermes/task:5"):
            r = c.get(url)
            assert r.status_code == 200 and "Task Hub" in r.text, url
            assert r.headers["cache-control"] == "no-cache", url
        # телефон берёт описание приложения и значок сам, без входа
        m = c.get("/manifest.webmanifest")
        assert m.status_code == 200 and m.json()["name"] == "Task Hub"
        assert m.headers["content-type"].startswith("application/manifest+json")
        assert c.get("/icon-180.png").headers["content-type"] == "image/png"
        # файлы сборки названы по содержимому: их браузер может держать у себя
        assert "no-cache" not in c.get("/assets/index-1.js").headers.get("cache-control", "")
