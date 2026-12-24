"""REST «Следить за балансом» в «Оплатах» (только для интерфейса после входа; в MCP этих действий нет): список,
включить или изменить слежение у записи, «Не следить», удалить ключ, «Проверить сейчас», показания.
Ключ принимается и никогда не отдаётся обратно."""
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
        out = B.overview(db)
        db.commit()  # отметка «Оплат», если её ещё не было
        return out

    @app.post("/api/balances")
    def balance_create(body: dict = Body(...), db: Session = Db):
        """Новая запись «Оплат» сразу со «Следить за балансом»."""
        rec = S.call_with(B.create_service, db, S.ME, body=body)
        db.commit()
        return after_save(db, rec.id, body)

    @app.post("/api/records/{rid}/balance")
    def balance_follow(rid: int, body: dict = Body(default={}), db: Session = Db):
        """«Следить за балансом» у записи «Оплат»: включить или изменить подключение, ключ, порог."""
        S.call_with(B.follow, db, S.ME, rid, body=body)
        db.commit()
        return after_save(db, rid, body)

    @app.delete("/api/records/{rid}/balance")
    def balance_unfollow(rid: int, db: Session = Db):
        B.unfollow(db, S.ME, rid)
        db.commit()
        return {"ok": True}

    @app.patch("/api/balances/{rid}")
    def balance_patch(rid: int, body: dict = Body(...), db: Session = Db):
        S.call_with(B.update_source, db, S.ME, rid, body=body)
        db.commit()
        return after_save(db, rid, body)

    @app.delete("/api/balances/{rid}/key")
    def balance_key_delete(rid: int, db: Session = Db):
        rec = B.clear_key(db, S.ME, rid)
        db.commit()
        return B.service_dict(db, rec)

    @app.post("/api/balances/{rid}/check")
    def balance_check(rid: int):
        return B.check_now(SM, rid)

    @app.get("/api/balances/{rid}/readings")
    def balance_readings(rid: int, db: Session = Db):
        B.balance_record(db, rid)
        return {"items": B.readings(db, rid)}

    def after_save(db: Session, rid: int, body: dict) -> dict:
        """С новым ключом — сразу «Проверить»: ошибка проверки не отменяет сохранение, она в поле error."""
        if body.get("key"):
            return B.check_now(SM, rid)
        return B.service_dict(db, B.balance_record(db, rid))
