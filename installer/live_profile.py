"""Живая проверка профиля Гермеса taskhub. Ключи читаются из .env и никуда не печатаются.

Запуск:
- на ПК разработки — node build/live-profile.mjs (G13 этапа 6), пути по умолчанию: E:/TaskHub и hermes-profile/;
- в установке — из «Task Hub — проверка» (taskhub_ctl.py check) с путями установки.

Что проверяется:
1. .env Task Hub: TASKHUB_HERMES_URL оканчивается на /p/taskhub, ключ задан.
2. Профиль: SOUL.md и рабочая AGENTS.md совпадают с поставленными (в установке расхождение — предупреждение: их могли
   поправить руками), навыков (skills) нет, в памяти профиля и в его SOUL/AGENTS нет правил 1С, у api_server наборы
   инструментов taskhub, memory, session_search (без web), в рабочей папке нет лишних файлов.
3. Hermes отвечает по адресу профиля с ключом (/v1/capabilities).
4. Живой ход: в Task Hub создаётся пробная задача со случайным словом, в новой сессии профиля Гермес находит её
   через MCP Task Hub и называет номер; на вопрос о навыках отвечает «НЕТ».
5. Сессия записана в state.db профиля taskhub, а не в state.db профиля default.
Пробная задача и пробная сессия удаляются в конце при любом исходе.
"""
import argparse
import asyncio
import os
import re
import secrets
import sqlite3
import sys
from pathlib import Path

HOME = Path(os.environ.get("LOCALAPPDATA", "")) / "hermes"
PROFILE = HOME / "profiles" / "taskhub"
ONE_C = re.compile(r"1[СC]\b|BSL|конфигуратор|EPF|ERF|Seller_|NIKAS_")
WARN: list[str] = []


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


def check_files(src: Path, workdir: Path, strict: bool) -> list[str]:
    import yaml

    notes = []
    if not PROFILE.is_dir():
        fail(f"нет папки профиля {PROFILE} — профиль taskhub ещё не создан")
    for have, ship, name in [(PROFILE / "SOUL.md", src / "SOUL.md", "SOUL.md профиля"),
                             (workdir / "AGENTS.md", src / "AGENTS.md", f"{workdir / 'AGENTS.md'}")]:
        if not have.exists():
            fail(f"нет {name}")
        if not same(have, ship):
            if strict:
                fail(f"{name} не совпадает с {ship}")
            WARN.append(f"{name} отличается от поставленного (правили руками?)")
    extra = [p.name for p in workdir.iterdir() if p.name != "AGENTS.md"]
    if extra:
        fail("в рабочей папке профиля лишние файлы (попадут в промпт): " + ", ".join(extra))
    skills = PROFILE / "skills"
    found = list(skills.rglob("SKILL.md")) if skills.exists() else []
    if found:
        fail(f"в профиле есть навыки: {len(found)} SKILL.md")
    for p in [PROFILE / "SOUL.md", workdir / "AGENTS.md", *(PROFILE / "memories").glob("*.md")]:
        if p.exists() and ONE_C.search(p.read_text(encoding="utf-8")):
            fail(f"в {p} есть правила 1С")
    cfg = yaml.safe_load((PROFILE / "config.yaml").read_text(encoding="utf-8")) or {}
    tools = (cfg.get("platform_toolsets") or {}).get("api_server")
    if isinstance(tools, str):  # «config set» мог записать список строкой: "[taskhub, memory, ...]"
        tools = re.findall(r"[a-z_]+", tools)
    if not tools:
        fail("в config.yaml профиля нет platform_toolsets.api_server")
    tools = sorted(tools)
    if tools != sorted(["taskhub", "memory", "session_search"]):
        fail("наборы инструментов api_server: " + ", ".join(tools))
    notes.append("наборы " + ", ".join(tools))
    return notes


async def live(taskhub: str, url: str, key: str, admin: dict) -> str:
    import httpx
    from taskhub.hermes_client import Hermes

    word = "проба-" + secrets.token_hex(3)
    sid = f"taskhub-probe-{secrets.token_hex(4)}"
    h = Hermes(url, key)
    with httpx.Client(timeout=15, headers=admin) as c:
        t = c.post(taskhub + "/api/tasks", json={"title": f"Проверка профиля {word}"})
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
            c.delete(f"{taskhub}/api/tasks/{tid}")
            try:
                httpx.delete(f"{url}/api/sessions/{sid}", headers={"Authorization": f"Bearer {key}"}, timeout=10)
            except httpx.HTTPError:
                pass


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--env", default="E:/TaskHub/.env", help=".env Task Hub")
    ap.add_argument("--workdir", help="рабочая папка профиля (по умолчанию hermes-workdir рядом с .env)")
    ap.add_argument("--src", default=str(root / "hermes-profile"), help="поставленные SOUL.md и AGENTS.md")
    ap.add_argument("--code", default=str(root / "backend"), help="папка с пакетом taskhub")
    ap.add_argument("--lenient", action="store_true", help="расхождение SOUL/AGENTS с поставленными — предупреждение")
    a = ap.parse_args()
    sys.path.insert(0, a.code)
    import httpx

    env_path = Path(a.env)
    env = env_of(env_path)
    workdir = Path(a.workdir) if a.workdir else env_path.parent / "hermes-workdir"
    taskhub = f"http://{env.get('TASKHUB_HOST', '127.0.0.1')}:{env.get('TASKHUB_PORT', '8780')}"
    url, key = env.get("TASKHUB_HERMES_URL", "").rstrip("/"), env.get("TASKHUB_HERMES_KEY", "")
    if not url.endswith("/p/taskhub"):
        fail("Task Hub ещё смотрит не в профиль taskhub (TASKHUB_HERMES_URL не оканчивается на /p/taskhub)")
    if not key:
        fail("нет TASKHUB_HERMES_KEY")
    # включён вход по паролю — к своему Task Hub служебным токеном установки
    admin = {"Authorization": f"Bearer {env['TASKHUB_ADMIN_TOKEN']}"} if env.get("TASKHUB_ADMIN_TOKEN") else {}
    meta = httpx.get(taskhub + "/api/meta", headers=admin, timeout=10).json()
    notes = check_files(Path(a.src), workdir, strict=not a.lenient)
    r = httpx.get(url + "/v1/capabilities", headers={"Authorization": f"Bearer {key}"}, timeout=10)
    if r.status_code != 200:
        fail(f"профиль не отвечает с ключом: /v1/capabilities {r.status_code}")
    notes.append(asyncio.run(live(taskhub, url, key, admin)))
    notes.append(f"Task Hub: инструментов MCP {meta.get('mcp', {}).get('tools')}")
    print("; ".join(notes + [f"внимание: {w}" for w in WARN]))
    print("LIVE PROFILE OK")


if __name__ == "__main__":
    main()
