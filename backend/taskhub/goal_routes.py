"""REST целей: список и страница цели, форма «+ Цель» с предпросмотром, значения, вехи, «Пересчитать вехи»."""
from __future__ import annotations

from fastapi import Body, Depends, FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from . import goals as G
from . import services as S


def register(app: FastAPI, SM, cfg) -> None:
    def get_db():
        db = SM()
        try:
            yield db
        finally:
            db.close()

    Db = Depends(get_db)
    ME = S.ME

    def resync() -> None:
        """Задание Hermes «Task Hub · Цели» есть, только пока есть цели."""
        d = getattr(app.state, "digests", None)
        if d is not None:
            d.run_async()

    def one(db: Session, gid: int) -> dict:
        db.commit()
        g = G.get_goal(db, gid)
        out = G.evaluate(db, g)
        out["values"] = G.values_history(db, gid)
        return out

    @app.get("/api/goals")
    def goals_list(db: Session = Db):
        return G.listing(db)

    @app.get("/api/goals/sources")
    def goals_sources(db: Session = Db):
        return {"registries": G.sources(db), **G.links_options(db)}

    @app.post("/api/goals/preview")
    def goals_preview(body: dict = Body(default={}), db: Session = Db):
        return G.preview(db, body)

    @app.post("/api/goals")
    def goals_create(body: dict = Body(...), db: Session = Db):
        g = S.call_with(G.create_goal, db, ME, body=body)
        out = one(db, g.id)
        resync()
        return out

    @app.get("/api/goals/{gid}")
    def goals_get(gid: int, db: Session = Db):
        return one(db, gid)

    @app.patch("/api/goals/{gid}")
    def goals_patch(gid: int, body: dict = Body(...), db: Session = Db):
        G.update_goal(db, ME, gid, **body)
        return one(db, gid)

    @app.delete("/api/goals/{gid}")
    def goals_delete(gid: int, db: Session = Db):
        G.delete_goal(db, ME, gid)
        db.commit()
        resync()
        return {"ok": True}

    @app.post("/api/goals/{gid}/main")
    def goals_main(gid: int, db: Session = Db):
        G.set_main(db, ME, gid)
        return one(db, gid)

    @app.post("/api/goals/{gid}/close")
    def goals_close(gid: int, body: dict = Body(default={}), db: Session = Db):
        G.close_goal(db, ME, gid, bool(body.get("reached")))
        out = one(db, gid)
        resync()
        return out

    @app.post("/api/goals/{gid}/reopen")
    def goals_reopen(gid: int, db: Session = Db):
        G.reopen_goal(db, ME, gid)
        out = one(db, gid)
        resync()
        return out

    @app.post("/api/goals/{gid}/value")
    def goals_value(gid: int, body: dict = Body(...), db: Session = Db):
        G.set_value(db, ME, gid, body.get("value"), body.get("day"), body.get("milestone_id"), bool(body.get("add")))
        return one(db, gid)

    @app.post("/api/goals/{gid}/milestones")
    def milestone_create(gid: int, body: dict = Body(...), db: Session = Db):
        G.create_milestone(db, ME, gid, body.get("name", ""), body.get("day"), body.get("note", ""),
                           body.get("why", ""), body.get("measure"), body.get("links"))
        return one(db, gid)

    @app.get("/api/milestones")
    def milestones_open(db: Session = Db):
        return G.open_milestones(db)

    @app.patch("/api/milestones/{mid}")
    def milestone_patch(mid: int, body: dict = Body(...), db: Session = Db):
        m = G.update_milestone(db, ME, mid, **body)
        return one(db, m.goal_id)

    @app.delete("/api/milestones/{mid}")
    def milestone_delete(mid: int, db: Session = Db):
        from .models import Milestone

        m = S._get(db, Milestone, mid, "Веха")
        gid = m.goal_id
        G.delete_milestone(db, ME, mid)
        return one(db, gid)

    @app.post("/api/goals/{gid}/replan")
    async def goals_replan(gid: int):
        """«Пересчитать вехи»: Гермес раскладывает цель по правилам и приносит «Подтвердить» на страницу цели."""
        with SM() as db:
            g = G.get_goal(db, gid)
            text = G.replan_prompt(db, g)
        if not app.state.hermes.configured:
            return JSONResponse({"error": "Гермес не подключён к Task Hub"}, status_code=409)
        state = await app.state.chat_enqueue(f"goal:{gid}", text)
        if state == "failed":
            return JSONResponse({"error": "Гермес не ответил — попробуйте ещё раз"}, status_code=502)
        return {"ok": True, "state": state}
