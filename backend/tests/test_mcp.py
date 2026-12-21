"""MCP: доступ по токену, инструменты меняют данные через сервисы и пишут историю от имени Гермеса."""
import json

from conftest import TOKEN

HDR = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json",
       "MCP-Protocol-Version": "2025-06-18"}


def rpc(client, method, params=None, token=TOKEN, id_=1):
    h = dict(HDR)
    if token is not None:
        h["Authorization"] = f"Bearer {token}"
    return client.post("/mcp", headers=h, content=json.dumps({"jsonrpc": "2.0", "id": id_, "method": method,
                                                               "params": params or {}}))


def call(client, tool, **args):
    r = rpc(client, "tools/call", {"name": tool, "arguments": args})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    if not res.get("isError"):
        res["_data"] = json.loads(res["content"][0]["text"])
    return res


def init(client):
    r = rpc(client, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                   "clientInfo": {"name": "test", "version": "1"}})
    assert r.status_code == 200, r.text
    return r.json()["result"]


def test_token_required(client):
    assert rpc(client, "tools/list", token=None).status_code == 401
    assert rpc(client, "tools/list", token="wrong").status_code == 401


def test_tools_change_data_as_hermes(client, today):
    info = init(client)
    assert info["serverInfo"]["name"] == "taskhub"
    tools = {t["name"] for t in rpc(client, "tools/list").json()["result"]["tools"]}
    assert {"day_plan", "create_task", "complete_task", "add_done_note", "run_template", "undo"} <= tools

    res = call(client, "create_task", title="Купить прокси", day=today.isoformat(), part="morning")
    assert not res.get("isError"), res
    task = res["_data"]
    assert task["state"] == "planned"

    g = client.get("/api/journal").json()[0]
    assert (g["actor"], g["source"], g["tool"]) == ("hermes", "mcp", "create_task")

    plan = call(client, "day_plan")["_data"]
    assert [i["title"] for i in plan["items"]] == ["Купить прокси"]

    bad = call(client, "plan_task", task_id=task["id"], day="завтра")
    assert bad["isError"] is True and "ГГГГ-ММ-ДД" in bad["content"][0]["text"]

    done = call(client, "complete_task", task_id=task["id"])["_data"]
    assert done["task"]["state"] == "done"
    g = client.get("/api/journal", params={"actor": "hermes"}).json()[0]
    undo = call(client, "undo", group_id=g["group_id"])["_data"]
    assert undo["ok"] is True
    assert client.get(f"/api/tasks/{task['id']}").json()["state"] == "planned"
    assert client.get("/api/journal").json()[0]["actor"] == "hermes"


def test_no_token_configured_rejects(tmp_path):
    from dataclasses import replace

    from fastapi.testclient import TestClient

    from conftest import make_cfg
    from taskhub.app import create_app

    app = create_app(replace(make_cfg(tmp_path), mcp_token=""))
    with TestClient(app) as c:
        r = rpc(c, "tools/list")
        assert r.status_code == 401 and "not configured" in r.text
