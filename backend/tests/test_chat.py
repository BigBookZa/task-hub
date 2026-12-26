"""Чат с Гермесом через поддельный Hermes: поток ответа, строки действий словами, история, «Остановить»,
разрешение, строка состояния «в чате задачи», «Гермесу» у пункта, Гермес не подключён."""
import json
import threading
import time

from conftest import TOKEN

AUTH = {"authorization": f"Bearer {TOKEN}"}


def events_of(body: str) -> list[dict]:
    out = []
    for frame in body.split("\n\n"):
        if frame.startswith("event:"):  # служебные кадры: user, idle
            continue
        for line in frame.splitlines():
            if line.startswith("data: "):
                out.append(json.loads(line[6:]))
    return out


def stream_in_thread(client, task_id=None):
    box = {}

    def go():
        r = client.get("/api/chat/stream", params={"task_id": task_id} if task_id else {})
        box["body"] = r.text

    t = threading.Thread(target=go)
    t.start()
    return t, box


def wait_ok(fn, tries=100):
    for _ in range(tries):
        r = fn()
        if r.status_code == 200:
            return r
        time.sleep(0.05)
    raise AssertionError(r.text)


def task(client, title="Подготовить 20 аккаунтов"):
    return client.post("/api/tasks", json={"title": title}).json()


def test_task_chat_streams_and_keeps_history(hclient, fake_hermes):
    t = task(hclient)
    r = hclient.post("/api/chat", json={"task_id": t["id"], "text": "что тут осталось?"})
    assert r.status_code == 200, r.text
    sid = r.json()["session_id"]
    assert sid.startswith(f"taskhub-task-{t['id']}-")
    body = hclient.get("/api/chat/stream", params={"task_id": t["id"]}).text
    ev = events_of(body)
    kinds = [e["t"] for e in ev]
    assert kinds[0] == "start" and kinds[-1] == "done" and ev[-1]["ok"] is True
    tools = [e["text"] for e in ev if e["t"] == "tool"]
    assert tools == ["Читает задачу «Подготовить 20 аккаунтов»"]  # словами, без имён инструментов
    assert "".join(e["text"] for e in ev if e["t"] == "delta") == "Принял: что тут осталось?."
    # Гермесу ушли контекст задачи и правила пользователя
    call = fake_hermes.STATE["calls"][-1]
    assert f"task_id={t['id']}" in call["system"] and "propose_changes" in call["system"] and "«Подтвердить»" in call["system"]
    # история: моё сообщение и ответ со строкой действия
    h = hclient.get("/api/chat", params={"task_id": t["id"]}).json()
    msgs = [i for i in h["items"] if i["kind"] == "msg"]
    assert [(m["role"], m["text"]) for m in msgs] == [("me", "что тут осталось?"), ("hermes", "Принял: что тут осталось?.")]
    assert msgs[1]["tools"] == ["Читает задачу «Подготовить 20 аккаунтов»"]
    assert h["busy"] is False and h["configured"] is True
    # второй ход — та же сессия
    hclient.post("/api/chat", json={"task_id": t["id"], "text": "спасибо"})
    hclient.get("/api/chat/stream", params={"task_id": t["id"]})
    assert {c["session_id"] for c in fake_hermes.STATE["calls"]} == {sid}
    # общий чат — своя сессия
    r = hclient.post("/api/chat", json={"text": "что на сегодня?"})
    assert r.json()["session_id"].startswith("taskhub-day-")
    hclient.get("/api/chat/stream")
    assert "общий чат" in fake_hermes.STATE["calls"][-1]["system"]


def test_stop_and_status_line(hclient, fake_hermes):
    t = task(hclient)
    sid = hclient.post("/api/chat", json={"task_id": t["id"], "text": "расскажи долго"}).json()["session_id"]
    th, box = stream_in_thread(hclient, t["id"])
    # занят — второй ход не начать
    assert hclient.post("/api/chat", json={"task_id": t["id"], "text": "ещё"}).status_code == 409
    # плагин сообщил о деле этой сессии — строка показывает «в чате задачи» и даёт «Остановить»
    deadline = time.time() + 5
    while time.time() < deadline and not any(r["active"] for r in fake_hermes.STATE["runs"].values()):
        time.sleep(0.05)
    time.sleep(0.3)
    hclient.post("/api/hermes/events", headers=AUTH, json={"events": [
        {"type": "start", "job": f"{sid}:0", "source": "api", "session_id": sid, "title": "расскажи долго"},
        {"type": "state", "job": f"{sid}:0", "state": "write"}]})
    j = hclient.get("/api/hermes/status").json()["jobs"][0]
    assert j["source"] == "chat" and j["what"] == "в чате задачи «Подготовить 20 аккаунтов»"
    assert j["link"] == f"/task/{t['id']}" and j["can_stop"] is True
    wait_ok(lambda: hclient.post("/api/chat/stop", json={"task_id": t["id"]}))
    th.join(15)
    ev = events_of(box["body"])
    assert ev[-1]["t"] == "done" and ev[-1].get("stopped") is True
    assert any(e["t"] == "delta" for e in ev)
    assert hclient.post("/api/chat/stop", json={"task_id": t["id"]}).status_code == 409  # уже не идёт


def test_running_turn_marked(hclient, fake_hermes):
    """Чат открыли посреди хода: сохранённая просьба помечена тем же ходом, что и поток, — экран покажет её один раз."""
    def msgs():
        return [i for i in hclient.get("/api/chat").json()["items"] if i["kind"] == "msg"]

    hclient.post("/api/chat", json={"text": "что на сегодня?"})
    hclient.get("/api/chat/stream")
    hclient.post("/api/chat", json={"text": "расскажи долго"})
    th, box = stream_in_thread(hclient)
    deadline = time.time() + 5
    while time.time() < deadline and len(msgs()) < 3:
        time.sleep(0.05)
    now = msgs()
    wait_ok(lambda: hclient.post("/api/chat/stop", json={}))
    th.join(15)
    run = json.loads(box["body"].split("event: user\ndata: ")[1].splitlines()[0])["run"]
    assert [(m["text"], m.get("run")) for m in now] == [
        ("что на сегодня?", None), ("Принял: что на сегодня?.", None), ("расскажи долго", run)]
    # остановленный ход остаётся на экране с пометкой «Остановлено» — метка нужна и после него
    assert [m.get("run") for m in msgs() if m["role"] == "me"] == [None, run]


def test_approval(hclient, fake_hermes):
    hclient.post("/api/chat", json={"text": "разреши почистить папку"})
    th, box = stream_in_thread(hclient)
    assert hclient.post("/api/chat/approval", json={"choice": "maybe"}).status_code in (400, 409)
    deadline = time.time() + 10  # кнопка появляется вместе с просьбой — ждём её, как пользователь
    while time.time() < deadline and not any(r.get("waiting") for r in fake_hermes.STATE["runs"].values()):
        time.sleep(0.05)
    wait_ok(lambda: hclient.post("/api/chat/approval", json={"choice": "once"}))
    th.join(15)
    ev = events_of(box["body"])
    ap = next(e for e in ev if e["t"] == "approval")
    assert ap["text"] == "Удалить папку build/tmp" and "once" in ap["choices"]
    assert any(e["t"] == "approved" for e in ev)
    assert "".join(e["text"] for e in ev if e["t"] == "delta") == "Разрешено, удалил."
    assert [e["text"] for e in ev if e["t"] == "tool"] == ["Выполняет команду на сервере"]


def test_failed_run_reported(hclient, fake_hermes):
    hclient.post("/api/chat", json={"text": "сломайся"})
    ev = events_of(hclient.get("/api/chat/stream").text)
    assert ev[-1]["t"] == "done" and ev[-1]["ok"] is False and "не ответила" in ev[-1]["error"]


def test_item_to_hermes(hclient, fake_hermes):
    t = task(hclient)
    it = hclient.post(f"/api/tasks/{t['id']}/items", json={"text": "Завести 8 почт"}).json()["items"][0]
    r = hclient.post(f"/api/items/{it['id']}/to-hermes")
    assert r.status_code == 200, r.text
    hclient.get("/api/chat/stream", params={"task_id": t["id"]})
    assert f"item_id={it['id']}" in fake_hermes.STATE["calls"][-1]["message"]
    full = hclient.get(f"/api/tasks/{t['id']}").json()
    assert full["items"][0]["assignee"] == "hermes"
    j = hclient.get("/api/journal").json()[0]
    assert j["summary"] == "Отдал Гермесу «Завести 8 почт»" and j["actor"] == "me"


def test_chat_without_hermes(client):
    r = client.post("/api/chat", json={"text": "привет"})
    assert r.status_code == 409 and "не подключён" in r.json()["error"]
    h = client.get("/api/chat").json()
    assert h["configured"] is False and h["items"] == []
    assert client.get("/api/chat/stream").text.startswith("event: idle")
    info = client.get("/api/hermes/info").json()
    assert info["configured"] is False and info["ok"] is False


def test_same_titles_and_reused_id(hclient, fake_hermes):
    """Живая проба 21.12.2026: Hermes требует уникальное название сессии. Две задачи с одним именем и задача,
    созданная на месте удалённой (тот же id и имя), — у каждой свой чат."""
    a, b = task(hclient), task(hclient)
    for t in (a, b):
        r = hclient.post("/api/chat", json={"task_id": t["id"], "text": "привет"})
        assert r.status_code == 200, r.text
        assert events_of(hclient.get("/api/chat/stream", params={"task_id": t["id"]}).text)[-1]["ok"] is True
    hclient.delete(f"/api/tasks/{b['id']}")
    c = task(hclient)
    r = hclient.post("/api/chat", json={"task_id": c["id"], "text": "привет"})
    assert r.status_code == 200, r.text
    events_of(hclient.get("/api/chat/stream", params={"task_id": c["id"]}).text)
    titles = [s["title"] for s in fake_hermes.STATE["sessions"].values()]
    assert len(titles) == 3 and len(set(titles)) == 3
    assert titles[0].startswith(f"Task Hub · №{a['id']} Подготовить 20 аккаунтов · ")
    # новая задача на месте удалённой не видит её историю: в чате одно своё сообщение
    items = hclient.get("/api/chat", params={"task_id": c["id"]}).json()["items"]
    assert [i["text"] for i in items if i.get("kind") == "msg" and i["role"] == "me"] == ["привет"]


def test_certificates_read_once(hclient, monkeypatch):
    """Сертификаты читаются с диска один раз на процесс, а не на каждый вызов Гермеса: это 0,1–0,3 с процессора,
    и под нагрузкой чат отвечал по нескольку секунд (26.12.2026)."""
    import ssl

    reads = []
    real = ssl.create_default_context
    monkeypatch.setattr(ssl, "create_default_context", lambda *a, **k: reads.append(1) or real(*a, **k))
    t = task(hclient)
    hclient.post("/api/chat", json={"task_id": t["id"], "text": "что тут осталось?"})
    hclient.get("/api/chat/stream", params={"task_id": t["id"]})
    for _ in range(3):
        assert hclient.get("/api/chat", params={"task_id": t["id"]}).json()["error"] is None
    assert len(reads) <= 1
