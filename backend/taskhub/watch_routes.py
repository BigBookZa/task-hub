"""REST раздела «Слежение» (только для интерфейса после входа; в MCP этих действий нет)."""
from __future__ import annotations

from datetime import timedelta

from fastapi import Body, Depends, FastAPI
from sqlalchemy.orm import Session

from . import services as S
from . import watch as W


def register(app: FastAPI, SM, dev: bool = False) -> None:
    def get_db():
        db = SM()
        try:
            yield db
        finally:
            db.close()

    Db = Depends(get_db)

    @app.get("/api/watch")
    def watch_list(db: Session = Db):
        return W.overview(db)

    @app.post("/api/watch")
    def watch_create(body: dict = Body(...), db: Session = Db):
        """Новый адрес. Проверка — сразу: не ответил — адрес всё равно сохранён, причина в поле error."""
        w = S.call_with(W.create, db, body=body)
        db.commit()
        return W.check_now(SM, w.id)

    @app.post("/api/watch/check")
    def watch_check_all(db: Session = Db):
        W.tick(SM)
        return W.overview(db)

    @app.get("/api/watch/units")
    def watch_units():
        return {"items": W.unit_choices()}

    @app.get("/api/watch/{wid}")
    def watch_card(wid: int, db: Session = Db):
        return W.card(db, W.get(db, wid))

    @app.patch("/api/watch/{wid}")
    def watch_update(wid: int, body: dict = Body(...), db: Session = Db):
        w = S.call_with(W.update, db, wid, body=body)
        db.commit()
        again = w.enabled and {"target", "kind", "word", "warn", "units", "enabled"} & set(body)
        if again and not (w.kind == "units" and not w.opts.get("units")):
            return W.check_now(SM, w.id, gap=0)
        return W.card(db, w)

    @app.delete("/api/watch/{wid}")
    def watch_delete(wid: int, db: Session = Db):
        W.remove(db, wid)
        db.commit()
        return {"ok": True}

    @app.post("/api/watch/{wid}/check")
    def watch_check(wid: int):
        return W.check_now(SM, wid)

    @app.post("/api/watch/{wid}/pause")
    def watch_pause(wid: int, body: dict = Body(...), db: Session = Db):
        w = S.call_with(W.pause, db, wid, body=body)
        db.commit()
        return W.card(db, w)

    if dev:
        @app.post("/api/dev/watch/{wid}")
        def dev_watch(wid: int, body: dict = Body(...), db: Session = Db):
            """Только в разработке: итог проверки без сети. times — сколько раз подряд, ago — сколько минут назад началось."""
            w = W.get(db, wid)
            cert = W.utcnow() + timedelta(days=body["cert_days"], hours=1) if "cert_days" in body else None
            for _ in range(body.get("times", 1)):
                w.fail_at = None
                W.apply(db, w, W.Result(body.get("ok", True), body.get("error"), cert, body.get("value")))
            if body.get("ago") and w.state == "bad":
                w.since = w.first_fail = W.utcnow() - timedelta(minutes=body["ago"])
                for e in db.query(W.WatchEvent).filter_by(watch_id=w.id, kind="down", ended_at=None):
                    e.at = w.since
            db.commit()
            return W.card(db, w)
