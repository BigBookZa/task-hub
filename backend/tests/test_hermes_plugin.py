"""Плагин Hermes taskhub-status: вызовы хуков, как их делает Hermes 1.0.8, → события → сводка Task Hub."""
import importlib.util
import queue
from pathlib import Path
from types import SimpleNamespace

import pytest

from conftest import TOKEN

PLUGIN = Path(__file__).resolve().parents[2] / "hermes-plugin" / "taskhub-status" / "__init__.py"


class Ctx:
    def __init__(self, surface="telegram", cron=None):
        self.hooks, self.surface, self.cron = {}, surface, cron

    def register_hook(self, name, cb, **_):
        self.hooks[name] = cb

    def get_config(self, key, default=None):
        return {"url": "http://taskhub", "token": TOKEN}.get(key, default)

    def session_surface(self):
        return self.surface

    def current_cron_execution(self):
        return self.cron

    def on_unload(self, cb):
        pass


@pytest.fixture
def plugin():
    spec = importlib.util.spec_from_file_location("taskhub_status_plugin", PLUGIN)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod._STARTED = True  # фоновые потоки в тесте не запускаем — очередь разбирает flush()
    return mod


def flush(mod, client):
    batch = []
    while True:
        try:
            batch.append(mod._Q.get_nowait())
        except queue.Empty:
            break
    r = client.post("/api/hermes/events", json={"events": batch}, headers={"authorization": f"Bearer {TOKEN}"})
    assert r.status_code == 200 and r.json()["ok"], r.text
    return client.get("/api/hermes/status").json()


def test_telegram_turn(plugin, client):
    ctx = Ctx("telegram")
    plugin.register(ctx)
    assert {"pre_llm_call", "on_tool_start", "post_tool_call", "on_stream_delta", "on_human_input_request",
            "on_human_input_resolved", "on_session_end"} <= set(ctx.hooks)
    assert "pre_tool_call" not in ctx.hooks  # сбой в нём блокирует инструмент — не используем
    t = client.post("/api/tasks", json={"title": "Подготовить 20 аккаунтов"}).json()
    item = client.post(f"/api/tasks/{t['id']}/items", json={"text": "Завести 8 почт"}).json()["items"][0]
    h = ctx.hooks

    assert h["pre_llm_call"](session_id="s1", turn_id="t1", user_message="прокси   готовы", platform="telegram") is None
    st = flush(plugin, client)
    assert st["connected"] and st["jobs"][0]["what"] == "Разбирает сообщение «прокси готовы» из Telegram"

    h["on_tool_start"](tool_name="mcp__taskhub__check_item", args={"item_id": item["id"], "done": True},
                       session_id="s1", turn_id="t1", tool_call_id="c1")
    st = flush(plugin, client)
    assert st["jobs"][0]["state"] == "work"
    assert st["jobs"][0]["what"] == "Отмечает пункты чек-листа в «Подготовить 20 аккаунтов»"

    h["on_tool_start"](tool_name="terminal", args={"command": "cat /etc/secret"}, session_id="s1", turn_id="t1")
    ev = plugin._Q.get_nowait()
    assert "args" not in ev  # аргументы чужих инструментов в Task Hub не уходят
    plugin._Q.put_nowait(ev)
    h["post_tool_call"](tool_name="terminal", session_id="s1", turn_id="t1", status="ok")
    h["on_stream_delta"](kind="reasoning", delta="hmm", session_id="s1", turn_id="t1")
    h["on_stream_delta"](kind="text", delta="Про", session_id="s1", turn_id="t1")
    h["on_stream_delta"](kind="text", delta="кси", session_id="s1", turn_id="t1")
    n = plugin._Q.qsize()
    st = flush(plugin, client)
    assert n == 3  # terminal, think, одно «пишет ответ» на весь поток текста
    assert st["jobs"][0]["state"] == "write" and st["jobs"][0]["what"] == "ответ в Telegram"
    assert st["jobs"][0]["stop_note"] == "из Telegram не остановить"

    h["on_human_input_request"](kind="approval", request_id="r1", session_id="s1", session_key="k", platform="telegram",
                                prompt="Удалить 3 файла?")
    st = flush(plugin, client)
    assert st["jobs"][0]["state"] == "wait" and st["jobs"][0]["what"] == "Просит разрешения: Удалить 3 файла?"
    h["on_human_input_resolved"](kind="approval", request_id="r1", session_id="s1", outcome="approved")
    h["on_session_end"](session_id="s1", turn_id="t1", completed=True, failed=False, interrupted=False)
    st = flush(plugin, client)
    assert st["jobs"][0]["state"] == "done"


def test_old_hermes_hooks(plugin, client, monkeypatch):
    """Hermes 0.21 (сервер): нет on_tool_start и on_human_input_* — начало инструмента по pre_tool_call
    (обёртка ничего не бросает и не возвращает), «ждёт ответа» — по запросу подтверждения."""
    import sys

    old = {"pre_tool_call", "post_tool_call", "pre_llm_call", "on_stream_delta", "on_session_end",
           "agent_loop_stopped", "pre_approval_request", "post_approval_response"}
    monkeypatch.setitem(sys.modules, "hermes_cli", SimpleNamespace())
    monkeypatch.setitem(sys.modules, "hermes_cli.plugins", SimpleNamespace(VALID_HOOKS=old))
    ctx = Ctx("telegram")
    plugin.register(ctx)
    assert set(ctx.hooks) <= old and {"pre_tool_call", "pre_approval_request", "post_approval_response"} <= set(ctx.hooks)
    h = ctx.hooks
    h["pre_llm_call"](session_id="s9", turn_id="t", user_message="привет", platform="telegram")
    assert h["pre_tool_call"](tool_name="web_search", args={}, session_id="s9", turn_id="t") is None
    assert h["pre_tool_call"]() is None  # странный вызов — ни исключения, ни блокировки
    st = flush(plugin, client)
    assert st["jobs"][0]["state"] == "work"
    h["pre_approval_request"](session_id="s9", kind="approval", prompt="удалить файл?")
    assert flush(plugin, client)["jobs"][0]["state"] == "wait"
    h["post_approval_response"](session_id="s9", choice="once")
    assert flush(plugin, client)["jobs"][0]["state"] == "think"


def test_profile_env_fallback(plugin, tmp_path):
    f = tmp_path / ".env"
    f.write_text('# Task Hub\nTASKHUB_URL=http://127.0.0.1:8781\nexport TASKHUB_MCP_TOKEN="abc"\nmusor\n', encoding="utf-8")
    assert plugin._profile_env(str(f)) == {"TASKHUB_URL": "http://127.0.0.1:8781", "TASKHUB_MCP_TOKEN": "abc"}
    assert plugin._profile_env(str(tmp_path / "нет.env")) == {}


def test_cron_api_and_failures(plugin, client):
    cron = SimpleNamespace(job_id="job_9", job_name="Утренний дайджест", execution_id="e1")
    ctx = Ctx("telegram", cron)
    plugin.register(ctx)
    ctx.hooks["pre_llm_call"](session_id="cron_job_9_20261222_083000", turn_id="t", user_message="[cron prompt]")
    st = flush(plugin, client)
    j = st["jobs"][0]
    assert j["source"] == "schedule" and j["what"] == "Готовит «Утренний дайджест»"

    ctx.cron = None
    ctx.surface = "api_server"
    ctx.hooks["pre_llm_call"](session_id="run_abc", turn_id="t", user_message="разбей задачу")
    ctx.hooks["on_session_end"](session_id="run_abc", turn_id="t", completed=False, failed=True,
                                failure_class="rate_limit", interrupted=False)
    ctx.hooks["on_session_end"](session_id="cron_job_9_20261222_083000", turn_id="t", interrupted=True)
    st = flush(plugin, client)
    assert [(j["state"], j["what"]) for j in st["jobs"]] == [("error", "Ход прервался: rate limit")]

    # хук без начала хода (сессия не известна) ничего не шлёт и не падает
    ctx.hooks["on_tool_start"](tool_name="x", session_id="unknown")
    ctx.hooks["on_session_end"](session_id="unknown")
    assert plugin._Q.qsize() == 0


def test_run_id_and_stop(plugin, client, app, monkeypatch):
    import httpx

    ctx = Ctx("api_server")
    plugin.register(ctx)
    ctx.hooks["pre_llm_call"](session_id="run_77", turn_id="t", user_message="привет")
    ev = plugin._Q.queue[0]
    assert ev["run_id"] == "run_77" and ev["source"] == "api"
    flush(plugin, client)
    object.__setattr__(app.state.cfg, "hermes_url", "http://hermes:8642")
    calls = []
    monkeypatch.setattr(httpx, "post", lambda url, **k: calls.append(url) or httpx.Response(200))
    jid = client.get("/api/hermes/status").json()["jobs"][0]["id"]
    assert client.post(f"/api/hermes/jobs/{jid}/stop").json()["ok"]
    assert calls == ["http://hermes:8642/v1/runs/run_77/stop"]


def test_sender_posts_batches(plugin, monkeypatch):
    sent = []
    monkeypatch.setattr(plugin, "_post", lambda url, token, events: sent.append((url, token, events)))
    plugin._CFG.update(url="http://taskhub/", token="tk")
    plugin._STOP.clear()
    import threading

    th = threading.Thread(target=plugin._sender, daemon=True)
    th.start()
    for i in range(3):
        plugin._put({"type": "hello", "i": i})
    import time

    for _ in range(50):
        if sum(len(e) for _, _, e in sent) == 3:
            break
        time.sleep(0.05)
    plugin._STOP.set()
    th.join(3)
    assert sent and sent[0][0] == "http://taskhub/api/hermes/events" and sent[0][1] == "tk"
    assert sum(len(e) for _, _, e in sent) == 3
