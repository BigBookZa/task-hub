"""REST «Ключи сервисов» (только для интерфейса после входа; в MCP этих действий нет): список, добавить сервис,
подключение и ключ, удалить ключ, «Проверить сейчас». Ключ принимается и никогда не отдаётся обратно."""
from __future__ import annotations

from fastapi import Body, Depends, FastAPI
from sqlalchemy.orm import Session

from . import balances as B
from . import services as S


def register(app: FastAPI, SM) -> None:
    def get_db():
        db = SM()
        try:
            yield db
        finally:
            db.close()

    Db = Depends(get_db)

    @app.get("/api/balances")
    def balances_list(db: Session = Db):
        return B.overview(db)

    @app.post("/api/balances")
    def balance_create(body: dict = Body(...), db: Session = Db):
        rec = S.call_with(B.create_service, db, S.ME, body=body)
        db.commit()
        rid = rec.id
        if body.get("key"):
            return check(rid)
        return B.service_dict(db, rec)

    @app.patch("/api/balances/{rid}")
    def balance_patch(rid: int, body: dict = Body(...), db: Session = Db):
        rec = S.call_with(B.update_source, db, S.ME, rid, body=body)
        db.commit()
        if body.get("key"):
            return check(rid)
        return B.service_dict(db, rec)

    @app.delete("/api/balances/{rid}/key")
    def balance_key_delete(rid: int, db: Session = Db):
        rec = B.clear_key(db, S.ME, rid)
        db.commit()
        return B.service_dict(db, rec)

    @app.post("/api/balances/{rid}/check")
    def balance_check(rid: int):
        return check(rid)

    @app.get("/api/balances/{rid}/readings")
    def balance_readings(rid: int, db: Session = Db):
        B.balance_record(db, rid)
        return {"items": B.readings(db, rid)}

    def check(rid: int) -> dict:
        return B.check_now(SM, rid)
