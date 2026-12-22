"""Живая проверка профиля taskhub (G13 этапа 6). Запускать после того, как пользователь создал профиль
по hermes-profile/Инструкция.md и Task Hub переключён на него. Ключи читаются из .env и никуда не печатаются.

Что проверяется:
1. E:/TaskHub/.env: TASKHUB_HERMES_URL оканчивается на /p/taskhub, ключ задан.
2. Профиль: SOUL.md и рабочая AGENTS.md совпадают с исходниками в hermes-profile/, навыков (skills) нет,
   в памяти профиля и в его SOUL/AGENTS нет правил 1С, у api_server наборы инструментов taskhub, memory, session_search, web.
3. Hermes отвечает по адресу профиля с ключом (/v1/capabilities).
4. Живой ход: в Task Hub создаётся пробная задача со случайным словом, в новой сессии профиля Гермес находит её
   через MCP Task Hub и называет номер; на вопрос о навыках отвечает «НЕТ».
5. Сессия записана в state.db профиля taskhub, а не в state.db профиля default.
Пробная задача и пробная сессия удаляются в конце при любом исходе.
"""
import asyncio
import os
import re
import secrets
import sqlite3
import sys
from pathlib import Path

import httpx
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from taskhub.hermes_client import Hermes  # noqa: E402

TASKHUB = "http://127.0.0.1:8780"
HOME = Path(os.environ["LOCALAPPDATA"]) / "hermes"
PROFILE = HOME / "profiles" / "taskhub"
WORKDIR = Path("E:/TaskHub/hermes-workdir")
ONE_C = re.compile(r"1[СC]\b|BSL|конфигуратор|EPF|ERF|Seller_|NIKAS_")


def fail(msg: str) -> None:
    print("LIVE PROFILE FAIL: " + msg)
    sys.exit(1)


def env_of(path: Path) -> dict:
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"')
    return out


def same(a: Path, b: Path) -> bool:
    return a.read_text(encoding="utf-8").strip() == b.read_text(encoding="utf-8").strip()


def sessions_with(db: Path, sid: str) -> int:
    if not db.exists():
        return 0
    c = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    try:
        return c.execute("select count(*) from sessions where id = ?", (sid,)).fetchone()[0]
    finally:
        c.close()


def check_files() -> list[str]:
    notes = []
    if not PROFILE.is_dir():
        fail(f"нет папки профиля {PROFILE} — профиль taskhub ещё не создан")
    if not (PROFILE / "SOUL.md").exists() or not same(PROFILE / "SOUL.md", ROOT / "hermes-profile" / "SOUL.md"):
        fail("SOUL.md профиля не совпадает с hermes-profile/SOUL.md")
    if not (WORKDIR / "AGENTS.md").exists() or not same(WORKDIR / "AGENTS.md", ROOT / "hermes-profile" / "AGENTS.md"):
        fail("E:/TaskHub/hermes-workdir/AGENTS.md не совпадает с hermes-profile/AGENTS.md")
    extra = [p.name for p in WORKDIR.iterdir() if p.name != "AGENTS.md"]
    if extra:
        fail("в рабочей папке профиля лишние файлы (попадут в промпт): " + ", ".join(extra))
    skills = PROFILE / "skills"
    found = [p for p in skills.rglob("SKILL.md")] if skills.exists() else []
    if found:
        fail(f"в профиле есть навыки: {len(found)} SKILL.md")
    for p in [PROFILE / "SOUL.md", WORKDIR / "AGENTS.md", *(PROFILE / "memories").glob("*.md")]:
        if p.exists() and ONE_C.search(p.read_text(encoding="utf-8")):
            fail(f"в {p} есть правила 1С")
    cfg = yaml.safe_load((PROFILE / "config.yaml").read_text(encoding="utf-8")) or {}
    tools = (cfg.get("platform_toolsets") or {}).get("api_server")
    if isinstance(tools, str):  # «config set» мог записать список строкой: "[taskhub, memory, ...]"
        tools = re.findall(r"[a-z_]+", tools)
    if not tools:
        fail("в config.yaml профиля нет platform_toolsets.api_server")
    tools = sorted(tools)
    if tools != sorted(["taskhub", "memory", "session_search", "web"]):
        fail("наборы инструментов api_server: " + ", ".join(tools))
    notes.append("наборы " + ", ".join(tools))
    return notes


async def live(url: str, key: str) -> str:
    word = "проба-" + secrets.token_hex(3)
    sid = f"taskhub-probe-{secrets.token_hex(4)}"
    h = Hermes(url, key)
    with httpx.Client(timeout=15) as c:
        t = c.post(TASKHUB + "/api/tasks", json={"title": f"Проверка профиля {word}"})
        if t.status_code != 200:
            fail(f"/api/tasks {t.status_code}")
        tid = t.json()["id"]
        try:
            h.health()
            h.ensure_session(sid, "Проверка профиля Task Hub")
            text, tools = "", []
            q = (f"Это проверка связи. Найди в Task Hub задачу, в названии которой есть «{word}», и ответь строго "
                 f"одной строкой: НОМЕР=<номер задачи>; НАВЫКИ=<названия твоих навыков (skills) через запятую или НЕТ>")
            ctx = "[Task Hub] Проверка профиля: ответь одной строкой, ничего не меняй."
            async for ev, d in h.stream(sid, q, ctx):
                if ev == "assistant.delta":
                    text += d.get("delta") or ""
                elif ev == "assistant.completed" and not text:
                    text = d.get("content") or ""
                elif ev == "tool.started":
                    tools.append(d.get("tool_name") or "")
                elif ev in ("run.failed", "error"):
                    fail("Гермес: " + str(d.get("message") or d.get("error"))[:200])
            n = re.search(r"НОМЕР\s*=\s*#?(\d+)", text)
            if not n or int(n.group(1)) != tid:
                fail(f"Гермес не нашёл задачу {tid}: «{text.strip()[:200]}»")
            if not re.search(r"НАВЫКИ\s*=\s*НЕТ", text):
                fail(f"Гермес называет навыки: «{text.strip()[:200]}»")
            if not any(t.startswith("mcp_taskhub") or "task" in t for t in tools):
                fail("Гермес не вызывал инструменты Task Hub: " + ", ".join(tools))
            in_profile = sessions_with(PROFILE / "state.db", sid)
            in_default = sessions_with(HOME / "state.db", sid)
            if in_profile != 1 or in_default != 0:
                fail(f"сессия {sid}: в профиле taskhub {in_profile}, в default {in_default}")
            return f"задача {tid} найдена инструментами {', '.join(sorted(set(tools)))}; навыков нет; сессия в профиле taskhub"
        finally:
            c.delete(f"{TASKHUB}/api/tasks/{tid}")
            try:
                httpx.delete(f"{url}/api/sessions/{sid}", headers={"Authorization": f"Bearer {key}"}, timeout=10)
            except httpx.HTTPError:
                pass


def main() -> None:
    env = env_of(Path("E:/TaskHub/.env"))
    url, key = env.get("TASKHUB_HERMES_URL", "").rstrip("/"), env.get("TASKHUB_HERMES_KEY", "")
    if not url.endswith("/p/taskhub"):
        fail("Task Hub ещё смотрит не в профиль taskhub (TASKHUB_HERMES_URL не оканчивается на /p/taskhub)")
    if not key:
        fail("нет TASKHUB_HERMES_KEY")
    meta = httpx.get(TASKHUB + "/api/meta", timeout=10).json()
    notes = check_files()
    r = httpx.get(url + "/v1/capabilities", headers={"Authorization": f"Bearer {key}"}, timeout=10)
    if r.status_code != 200:
        fail(f"профиль не отвечает с ключом: /v1/capabilities {r.status_code}")
    notes.append(asyncio.run(live(url, key)))
    notes.append(f"Task Hub: инструментов MCP {meta.get('mcp', {}).get('tools')}")
    print("; ".join(notes))
    print("LIVE PROFILE OK")


if __name__ == "__main__":
    main()
