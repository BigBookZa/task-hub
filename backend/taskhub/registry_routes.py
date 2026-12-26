"""REST «Своих реестров»: реестры, поля, записи, фильтры, импорт, «Оплачено» и вход для скриптов /api/ext/records."""
from __future__ import annotations

import hmac
import json

from fastapi import Body, Depends, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .kb import registry_articles
from . import balances as B
from . import registries as R
from . import services as S
from .models import Chain, Record, Registry, Task


def register(app: FastAPI, SM, cfg) -> None:
    def get_db():
        db = SM()
        try:
            yield db
        finally:
            db.close()

    Db = Depends(get_db)
    ME = S.ME

    def full_reg(db: Session, r: Registry) -> dict:
        if not (r.opts or {}).get("system") and r.name.strip().lower() == "оплаты":
            B.find_registry(db)  # «Оплаты», заведённые руками после запуска, — отметку сразу, иначе нет «Баланса»
            db.commit()
        recs = R._rows(db, r.id)
        return {**R.reg_dict(db, r), "summary": R.summary(db, r.id, recs), "hermes": R.hermes_note(db, r.id),
                "view_counts": {str(k): v for k, v in R.view_counts(db, r.id, recs).items()},
                "articles": registry_articles(db, r.id)}

    def card(db: Session, rec: Record) -> dict:
        """Карточка записи справа: значения, обратные ссылки, задачи, история оплат и изменений."""
        fields = R.fields_of(db, rec.registry_id)
        reg = R.get_registry(db, rec.registry_id)
        back = R.backlinks(db, rec.registry_id).get(rec.id, {})
        tasks: list[dict] = []
        seen: set[int] = set()

        def add_task(t: Task | None, why: str) -> None:
            if t is not None and t.id not in seen:
                seen.add(t.id)
                tasks.append({"id": t.id, "title": t.title, "state": t.state,
                              "day": t.day.isoformat() if t.day else None, "why": why})

        pay_tid = (rec.meta or {}).get("pay_task_id")
        if pay_tid:
            add_task(db.get(Task, pay_tid), "оплата")
        alert_tid = (rec.meta or {}).get("alert_task_id")  # «Пополнить …» у записи «Оплат» со «Следить за балансом»
        if alert_tid:
            add_task(db.get(Task, alert_tid), "пополнение")
        chains: list[dict] = []
        for f in fields:
            v = (rec.data or {}).get(str(f.id))
            if f.kind != "tasklink" or not isinstance(v, dict):
                continue
            if v.get("task"):
                add_task(db.get(Task, v["task"]), f.name)
            elif v.get("chain"):
                ch = db.get(Chain, v["chain"])
                if ch is not None:
                    ts = list(db.scalars(select(Task).where(Task.chain_id == ch.id)))
                    chains.append({"id": ch.id, "name": ch.name, "field": f.name, "total": len(ts),
                                   "done": sum(1 for t in ts if t.state == "done")})
        pays = R.payments_history(db, rec.id)
        bal = None
        if B.is_balance_record(db, rec):
            bal = {**B.service_dict(db, rec), "readings": B.readings(db, rec.id)}
            pays = sorted(pays + B.topups(rec), key=lambda x: x["at"] or "", reverse=True)[:12]
        return {**R.rec_dict(rec, fields), "registry": R.reg_brief(db, reg),
                "titles": R.ref_titles(db, fields, [rec]), "back": back, "tasks": tasks, "chains": chains,
                "payments": pays, "history": R.record_history(db, rec.id), "balance": bal}

    # ---------- реестры ----------

    @app.get("/api/registries")
    def registries(db: Session = Db):
        return {"items": [R.reg_brief(db, r) for r in db.scalars(select(Registry).order_by(Registry.pos, Registry.id))],
                "templates": [{"key": k, "name": t["name"], "icon": t["icon"],
                               "fields": [f["name"] for f in t["fields"]],
                               "exists": db.scalar(select(Registry.id).where(Registry.name == t["name"])) is not None}
                              for k, t in R.TEMPLATES.items()],
                "kinds": [{"kind": k, "ru": R.KIND_RU[k]} for k in R.KIND_RU],
                "colors": list(R.COLORS), "repeats": R.REPEATS, "ops": R.OPS_RU}

    @app.post("/api/registries")
    def registry_create(body: dict = Body(...), db: Session = Db):
        r = R.create_registry(db, ME, body.get("name", ""), body.get("fields"), body.get("icon", "table"),
                              body.get("opts"))
        db.commit()
        return full_reg(db, r)

    @app.post("/api/registries/template")
    def registry_template(body: dict = Body(...), db: Session = Db):
        r = R.from_template(db, ME, body.get("key", ""))
        db.commit()
        return full_reg(db, r)

    @app.get("/api/registries/{rid}")
    def registry(rid: int, db: Session = Db):
        return full_reg(db, R.get_registry(db, rid))

    @app.patch("/api/registries/{rid}")
    def registry_patch(rid: int, body: dict = Body(...), db: Session = Db):
        r = R.update_registry(db, ME, rid, body.get("name"), body.get("icon"), body.get("opts"))
        db.commit()
        return full_reg(db, r)

    @app.delete("/api/registries/{rid}")
    def registry_delete(rid: int, db: Session = Db):
        R.delete_registry(db, ME, rid)
        db.commit()
        return {"ok": True}

    # ---------- поля ----------

    @app.post("/api/registries/{rid}/fields")
    def field_add(rid: int, body: dict = Body(...), db: Session = Db):
        f = R.add_field(db, ME, rid, body.get("name", ""), body.get("kind", "text"), body.get("opts"),
                        bool(body.get("required")), bool(body.get("unique")), bool(body.get("in_table", True)))
        db.commit()
        return R.field_dict(f)

    @app.post("/api/registries/{rid}/fields/reorder")
    def fields_reorder(rid: int, body: dict = Body(...), db: Session = Db):
        R.reorder_fields(db, ME, rid, [int(i) for i in body.get("ids", [])])
        db.commit()
        return {"ok": True}

    @app.get("/api/fields/{fid}/kind-preview")
    def field_kind_preview(fid: int, kind: str, db: Session = Db):
        return R.kind_preview(db, fid, kind)

    @app.patch("/api/fields/{fid}")
    def field_patch(fid: int, body: dict = Body(...), db: Session = Db):
        keys = ("name", "kind", "opts", "required", "unique", "in_table")
        f = R.update_field(db, ME, fid, **{k: body[k] for k in keys if k in body})
        db.commit()
        return R.field_dict(f)

    @app.delete("/api/fields/{fid}")
    def field_delete(fid: int, db: Session = Db):
        R.delete_field(db, ME, fid)
        db.commit()
        return {"ok": True}

    # ---------- записи ----------

    @app.get("/api/registries/{rid}/records")
    def records(rid: int, view: int | None = None, q: str = "", sort: int | None = None, desc: bool = False,
                filters: str = "", db: Session = Db):
        try:
            fl = json.loads(filters) if filters else []
        except ValueError:
            raise S.ServiceError("Фильтр не разобран") from None
        if not isinstance(fl, list):
            raise S.ServiceError("Фильтр — список условий")
        # 10 000 строк: готовый JSON быстрее, чем jsonable_encoder FastAPI
        out = R.list_records(db, rid, fl, q, sort, desc, view)
        if B.is_payments(db.get(Registry, rid)):
            out["balances"] = B.services_map(db, rid)
        return JSONResponse(out)

    @app.get("/api/registries/{rid}/payments")
    def registry_payments(rid: int, db: Session = Db):
        """«История оплат» реестра: отметки «Оплачено», а у сервисов только с балансом — пополнения."""
        reg = R.get_registry(db, rid)
        items, more = R.payments_log(db, rid)
        if B.is_payments(reg):
            items = sorted(items + B.topup_log(db, rid), key=lambda x: x["at"] or "", reverse=True)
        return {"items": items, "more": more}

    @app.post("/api/registries/{rid}/records")
    def record_create(rid: int, body: dict = Body(default={}), db: Session = Db):
        rec = R.create_record(db, ME, rid, body.get("values") or {})
        db.commit()
        return card(db, rec)

    @app.post("/api/registries/{rid}/records/bulk")
    def records_bulk(rid: int, body: dict = Body(...), db: Session = Db):
        n = R.bulk_update(db, ME, rid, [int(i) for i in body.get("ids", [])], body.get("values") or {})
        db.commit()
        return {"updated": n}

    @app.post("/api/records/delete")
    def records_delete(body: dict = Body(...), db: Session = Db):
        n = R.delete_records(db, ME, [int(i) for i in body.get("ids", [])])
        db.commit()
        return {"deleted": n}

    @app.get("/api/records/{rec_id}")
    def record(rec_id: int, db: Session = Db):
        return card(db, R.get_record(db, rec_id))

    @app.patch("/api/records/{rec_id}")
    def record_patch(rec_id: int, body: dict = Body(...), db: Session = Db):
        rec = R.update_record(db, ME, rec_id, body.get("values") or {})
        db.commit()
        return card(db, rec)

    @app.post("/api/records/{rec_id}/paid")
    def record_paid(rec_id: int, body: dict = Body(default={}), db: Session = Db):
        rec = R.mark_paid(db, ME, rec_id, body.get("field"))
        db.commit()
        return card(db, rec)

    # ---------- сохранённые фильтры ----------

    @app.post("/api/registries/{rid}/views")
    def view_create(rid: int, body: dict = Body(...), db: Session = Db):
        v = R.create_view(db, ME, rid, body.get("name", ""), body.get("filters") or [])
        db.commit()
        return R.view_dict(v)

    @app.patch("/api/views/{vid}")
    def view_patch(vid: int, body: dict = Body(...), db: Session = Db):
        v = R.update_view(db, ME, vid, body.get("name"), body.get("filters"))
        db.commit()
        return R.view_dict(v)

    @app.delete("/api/views/{vid}")
    def view_delete(vid: int, db: Session = Db):
        R.delete_view(db, ME, vid)
        db.commit()
        return {"ok": True}

    # ---------- импорт ----------

    @app.post("/api/registries/{rid}/import/preview")
    def import_preview(rid: int, body: dict = Body(...), db: Session = Db):
        return R.import_preview(db, rid, body.get("text", ""), body.get("header"))

    @app.post("/api/registries/{rid}/import")
    def import_run(rid: int, body: dict = Body(...), db: Session = Db):
        out = R.import_rows(db, ME, rid, body.get("text", ""), bool(body.get("header")), body.get("mapping") or {},
                            body.get("source", ""))
        db.commit()
        return out

    # ---------- вход для скриптов (проверка прокси и т. п.) ----------

    def bearer_ok(req: Request) -> bool:
        # свой токен скриптов (TASKHUB_EXT_TOKEN), если задан: тогда токен MCP здесь не действует
        tok = cfg.ext_token or cfg.mcp_token or ""
        got = req.headers.get("authorization", "")
        return bool(tok) and hmac.compare_digest(got.encode(), f"Bearer {tok}".encode())

    @app.post("/api/ext/records")
    async def ext_records(req: Request):
        """{registry, match: {поле: значение}, values: {поле: значение}} или {registry, items: [...]}.
        Нашлась запись по match — обновить, нет — создать. Пишется в журнал как «скрипт» (system/api)."""
        if not bearer_ok(req):
            return JSONResponse({"error": "Unauthorized"}, status_code=401, headers={"www-authenticate": "Bearer"})
        try:
            body = await req.json()
        except ValueError:
            return JSONResponse({"error": "Тело запроса — JSON"}, status_code=400)
        if not isinstance(body, dict):
            return JSONResponse({"error": "Тело запроса — объект"}, status_code=400)
        items = body.get("items") if isinstance(body.get("items"), list) else [body]
        who = S.Who("system", "api", "ext.records")

        def work() -> dict:
            with SM() as db:
                reg = R.find_registry(db, body.get("registry"))
                out = R.ext_upsert(db, who, reg.id, items)
                db.commit()
                return out

        return await run_in_threadpool(work)
