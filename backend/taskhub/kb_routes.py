"""REST справочника: список и поиск, статья с версиями, ссылками, комментариями и правками Гермеса, скриншоты."""
from __future__ import annotations

from pathlib import Path

from fastapi import Body, Depends, FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.orm import Session

from . import kb as K
from . import services as S


def files_dir(cfg) -> Path:
    """Скриншоты лежат рядом с базой: data/files."""
    return Path(cfg.db_path).resolve().parent / "files"


def register(app: FastAPI, SM, cfg) -> None:
    def get_db():
        db = SM()
        try:
            yield db
        finally:
            db.close()

    Db = Depends(get_db)
    ME = S.ME
    folder = files_dir(cfg)

    def one(db: Session, aid: int) -> dict:
        db.commit()
        return K.full(db, K.get_article(db, aid))

    @app.get("/api/kb")
    def kb_list(db: Session = Db):
        return K.listing(db)

    @app.get("/api/kb/search")
    def kb_search(q: str = "", kind: str | None = None, db: Session = Db):
        return K.search(db, q, kind or None)

    @app.get("/api/kb/comments")
    def kb_comments(db: Session = Db):
        return K.comment_feed(db)

    @app.get("/api/kb/options")
    def kb_options(db: Session = Db):
        return K.options(db)

    @app.post("/api/kb/articles")
    def kb_create(body: dict = Body(...), db: Session = Db):
        links = body.pop("links", None) or []
        a = S.call_with(K.create_article, db, ME, body=body)
        for l in links:
            K.link(db, ME, a.id, l.get("target"), l.get("target_id"))
        return one(db, a.id)

    @app.get("/api/kb/articles/{aid}")
    def kb_get(aid: int, db: Session = Db):
        return K.full(db, K.get_article(db, aid))

    @app.patch("/api/kb/articles/{aid}")
    def kb_save(aid: int, body: dict = Body(...), db: Session = Db):
        S.call_with(K.save_article, db, ME, aid, body=body)
        return one(db, aid)

    @app.delete("/api/kb/articles/{aid}")
    def kb_delete(aid: int, db: Session = Db):
        K.delete_article(db, ME, aid)
        db.commit()
        return {"ok": True}

    @app.get("/api/kb/articles/{aid}/versions")
    def kb_versions(aid: int, db: Session = Db):
        return K.versions(db, aid)

    @app.post("/api/kb/articles/{aid}/revert")
    def kb_revert(aid: int, body: dict = Body(...), db: Session = Db):
        K.revert(db, ME, aid, body.get("version"))
        return one(db, aid)

    @app.post("/api/kb/articles/{aid}/links")
    def kb_link(aid: int, body: dict = Body(...), db: Session = Db):
        K.link(db, ME, aid, body.get("target"), body.get("target_id"))
        return one(db, aid)

    @app.post("/api/kb/articles/{aid}/unlink")
    def kb_unlink(aid: int, body: dict = Body(...), db: Session = Db):
        K.unlink(db, ME, aid, body.get("target"), body.get("target_id"))
        return one(db, aid)

    @app.post("/api/kb/articles/{aid}/comments")
    def kb_comment(aid: int, body: dict = Body(...), db: Session = Db):
        K.add_comment(db, ME, aid, body.get("text") or "", body.get("task_id"), body.get("comment_id"))
        return one(db, aid)

    @app.delete("/api/kb/comments/{cid}")
    def kb_comment_delete(cid: int, db: Session = Db):
        K.delete_comment(db, ME, cid)
        db.commit()
        return {"ok": True}

    @app.post("/api/kb/reorder")
    def kb_reorder(body: dict = Body(...), db: Session = Db):
        K.reorder(db, ME, [int(i) for i in body.get("ids") or []])
        db.commit()
        return {"ok": True}

    @app.get("/api/kb/proposals/{pid}/body")
    def kb_proposal_body(pid: int, db: Session = Db):
        return K.proposal_body(db, pid)

    @app.post("/api/kb/files")
    async def kb_upload(request: Request):
        """Скриншот телом запроса (без multipart): имя — в заголовке X-File-Name (URL-кодировано)."""
        from urllib.parse import unquote

        cl = request.headers.get("content-length")
        if cl and cl.isdigit() and int(cl) > K.MAX_FILE:
            return JSONResponse({"error": "Скриншот больше 10 МБ — уменьшите его или сохраните в JPG"}, status_code=413)
        data = b""
        async for chunk in request.stream():
            data += chunk
            if len(data) > K.MAX_FILE:
                return JSONResponse({"error": "Скриншот больше 10 МБ — уменьшите его или сохраните в JPG"}, status_code=413)
        return K.save_file(folder, data, unquote(request.headers.get("x-file-name", "")))

    @app.get("/files/{name}", include_in_schema=False)
    def kb_file(name: str):
        f = (folder / name).resolve()
        if f.parent != folder.resolve() or not f.is_file():
            return JSONResponse({"error": "Файл не найден"}, status_code=404)
        # private: скриншоты закрыты входом — общие кэши (прокси) их хранить не должны
        return FileResponse(f, headers={"Cache-Control": "private, max-age=31536000, immutable"})
