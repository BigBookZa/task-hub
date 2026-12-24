"""Подключить Гермеса этого сервера к Task Hub (Linux; то же, что ярлык «Подключить Гермеса» на Windows).
Запуск от root из комплекта: python3 server/hermes_connect.py   → в конце CONNECT OK
  --no-restart   не перезапускать шлюз Гермеса (тогда Task Hub увидит профиль после ручного перезапуска)

Что делает (повторный запуск ничего не ломает: ключи создаются, только если их нет; секреты не печатаются):
  1. копии .env и config.yaml Гермеса (/root/.hermes/backups) и ключей Task Hub (/etc/taskhub);
  2. в общем шлюзе Гермеса — API-сервер 127.0.0.1:8642 и webhook 127.0.0.1:8644 (только этот сервер);
     у самого профиля default через API — только memory и session_search (терминал через API не открывается);
  3. профиль taskhub: инструменты taskhub, memory, session_search (без терминала и web), SOUL.md, рабочая папка с
     AGENTS.md, MCP Task Hub на 127.0.0.1:<порт>, плагин строки состояния; модель — та же, что у default
     (вход Codex профиль берёт у default сам, файл входа не копируется);
  4. уведомления Task Hub в Telegram — через бота default (маршрут webhook «taskhub», без модели);
  5. Task Hub смотрит в профиль taskhub; перезапуск шлюза и Task Hub; сверка заданий дайджестов; проверка.
"""
import datetime as dt
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

KIT = Path(__file__).resolve().parent.parent
sys.path.insert(0, "/opt/taskhub/site")
import yaml  # noqa: E402  (PyYAML из пакетов Task Hub)

HH = Path("/root/.hermes")
PROFILE = HH / "profiles" / "taskhub"
TENV = Path("/etc/taskhub/taskhub.env")
WORKDIR = Path("/var/lib/taskhub-hermes")
TOOLSETS = "[taskhub, memory, session_search]"
DEFAULT_API_TOOLSETS = "[memory, session_search]"
KEEP = 3


def log(m: str) -> None:
    print(f"== {m}", flush=True)


def die(m: str) -> None:
    print(f"ОШИБКА: {m}")
    print("CONNECT FAIL")
    sys.exit(1)


def hermes_bin() -> str:
    for p in ("/root/.local/bin/hermes", "/usr/local/bin/hermes", shutil.which("hermes") or ""):
        if p and Path(p).exists():
            return p
    die("не найден hermes")
    return ""


HERMES = hermes_bin()


def hermes(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run([HERMES, *args], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300)
    if check and r.returncode != 0:
        die(f"hermes {' '.join(args[:3])}…: {(r.stdout + r.stderr).strip()[-400:]}")
    return r


def read_env(path: Path) -> dict:
    out = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            m = re.match(r"^\s*(?:export\s+)?([A-Z0-9_]+)\s*=(.*)$", line)
            if m:
                out[m.group(1)] = m.group(2).strip().strip('"').strip("'")
    return out


def set_env(path: Path, values: dict) -> bool:
    """Поменять или дописать KEY=VALUE, остальное — как было; права и владелец файла сохраняются."""
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    lines = text.splitlines()
    left = dict(values)
    changed = False
    for i, line in enumerate(lines):
        m = re.match(r"^\s*(?:export\s+)?([A-Z0-9_]+)\s*=(.*)$", line)
        if m and m.group(1) in left:
            v = left.pop(m.group(1))
            if m.group(2).strip().strip('"').strip("'") != v:
                lines[i] = f"{m.group(1)}={v}"
                changed = True
    if left:
        lines += ["", "# Task Hub"] + [f"{k}={v}" for k, v in left.items()]
        changed = True
    if changed:
        if not path.exists():
            path.touch(mode=0o600)
        with open(path, "w", encoding="utf-8") as f:  # тот же файл: права и владелец не меняются
            f.write("\n".join(lines) + "\n")
    return changed


def http(method: str, url: str, headers: dict | None = None, body: dict | None = None) -> tuple[int, str]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={**(headers or {}),
                                                                       **({"Content-Type": "application/json"} if data else {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except OSError as e:
        return 0, str(e)


def backup(src: Path, folder: Path, name: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    dst = folder / name
    shutil.copy2(src, dst)
    os.chmod(dst, 0o600)
    stem = name.rsplit("-", 2)[0]
    for old in sorted(folder.glob(stem + "-*"))[:-KEEP]:
        old.unlink()


def main() -> None:
    if os.geteuid() != 0:
        die("запускать от root")
    henv, hcfg = HH / ".env", HH / "config.yaml"
    if not henv.exists() or not hcfg.exists():
        die(f"нет {henv} или {hcfg} — Гермес не настроен")
    if not TENV.exists():
        die(f"нет {TENV} — сначала server/install.sh")
    for f in ("SOUL.md", "AGENTS.md", "config-append.yaml"):
        if not (KIT / "hermes" / "profile" / f).exists():
            die(f"в комплекте нет hermes/profile/{f}")
    s = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup(henv, HH / "backups", f"env.before-taskhub-{s}")
    backup(hcfg, HH / "backups", f"config.yaml.before-taskhub-{s}")
    backup(TENV, Path("/etc/taskhub"), f"taskhub.env.before-hermes-{s}")
    log(f"копии сделаны: {HH}/backups/*-{s}, /etc/taskhub/taskhub.env.before-hermes-{s}")
    t = read_env(TENV)
    port = t.get("TASKHUB_PORT", "8781")
    admin = t.get("TASKHUB_ADMIN_TOKEN", "")
    base = f"http://127.0.0.1:{port}"

    # 1. общий шлюз: API-сервер и webhook только на 127.0.0.1
    h = read_env(henv)
    cfg_before = hcfg.read_text(encoding="utf-8")
    changed = set_env(henv, {
        "API_SERVER_KEY": h.get("API_SERVER_KEY") or secrets.token_hex(24), "API_SERVER_HOST": "127.0.0.1",
        "API_SERVER_PORT": "8642", "WEBHOOK_ENABLED": "true", "WEBHOOK_PORT": "8644",
        "WEBHOOK_SECRET": h.get("WEBHOOK_SECRET") or secrets.token_hex(24)})
    for k, v in (("platforms.webhook.enabled", "true"), ("platforms.webhook.extra.host", "127.0.0.1"),
                 ("platforms.webhook.extra.port", "8644"), ("platform_toolsets.api_server", DEFAULT_API_TOOLSETS)):
        hermes("config", "set", k, v)
    changed = changed or cfg_before != hcfg.read_text(encoding="utf-8")
    log("шлюз Гермеса: API-сервер 127.0.0.1:8642 и webhook 127.0.0.1:8644 " + ("включены" if changed else "уже были"))

    # 2. профиль taskhub
    if not PROFILE.is_dir():
        hermes("profile", "create", "taskhub", "--no-skills", "--no-alias",
               "--description", "Помощник Task Hub: день, задачи, цели, справочник, реестры")
        log("профиль taskhub создан")
    else:
        log("профиль taskhub уже есть — дополняю настройки")
    soul = PROFILE / "SOUL.md"
    if not soul.exists() or "Task Hub" not in soul.read_text(encoding="utf-8", errors="replace"):
        shutil.copyfile(KIT / "hermes" / "profile" / "SOUL.md", soul)
        log("SOUL.md профиля поставлен")
    WORKDIR.mkdir(mode=0o700, exist_ok=True)
    if not (WORKDIR / "AGENTS.md").exists():
        shutil.copyfile(KIT / "hermes" / "profile" / "AGENTS.md", WORKDIR / "AGENTS.md")
    dcfg = yaml.safe_load(hcfg.read_text(encoding="utf-8")) or {}
    model = dcfg.get("model") or {}
    sets = [("terminal.cwd", WORKDIR.as_posix()), ("platform_toolsets.api_server", TOOLSETS),
            ("platform_toolsets.cron", TOOLSETS), ("skills.creation_nudge_interval", "0"),
            ("plugins.enabled", "[taskhub-status]")]
    for k in ("default", "provider"):
        if model.get(k):
            sets.append((f"model.{k}", str(model[k])))
    prov = (dcfg.get("providers") or {}).get(model.get("provider", ""))
    if isinstance(prov, dict):
        sets += [(f"providers.{model['provider']}.{k}", str(v)) for k, v in prov.items() if isinstance(v, (str, int))]
    for k, v in sets:
        hermes("-p", "taskhub", "config", "set", k, v)
    pcfg = PROFILE / "config.yaml"
    text = pcfg.read_text(encoding="utf-8") if pcfg.exists() else ""
    add = (KIT / "hermes" / "profile" / "config-append.yaml").read_text(encoding="utf-8")
    add = re.sub(r"http://127\.0\.0\.1:\d+/mcp", f"http://127.0.0.1:{port}/mcp", add)
    if "/mcp" in text and "taskhub:" in text:
        new = re.sub(r"http://127\.0\.0\.1:\d+/mcp", f"http://127.0.0.1:{port}/mcp", text)
    else:
        new = text.rstrip("\n") + "\n" + add
    if new != text:
        pcfg.write_text(new, encoding="utf-8")
    shutil.copytree(KIT / "hermes" / "plugin" / "taskhub-status", PROFILE / "plugins" / "taskhub-status",
                    dirs_exist_ok=True, ignore=shutil.ignore_patterns("__pycache__"))
    log(f"профиль: инструменты {TOOLSETS.strip('[]')} (без web и терминала), модель {model.get('default', '?')} "
        f"({model.get('provider', '?')}), MCP Task Hub 127.0.0.1:{port}, плагин строки состояния")

    # 3. ключи профиля: свой ключ API, адрес и токен Task Hub; ключи модели — только своего поставщика
    penv = PROFILE / ".env"
    p = read_env(penv)
    pkey = p.get("API_SERVER_KEY") or secrets.token_hex(24)
    vals = {"API_SERVER_KEY": pkey, "TASKHUB_URL": base, "TASKHUB_MCP_TOKEN": t["TASKHUB_MCP_TOKEN"]}
    pv = re.sub(r"[^A-Z0-9]", "_", str(model.get("provider", "")).upper())
    h = read_env(henv)
    for k in h:
        if pv and k.startswith(pv) and (k.endswith("_API_KEY") or k.endswith("_BASE_URL")) and not p.get(k):
            vals[k] = h[k]
    set_env(penv, vals)
    os.chmod(penv, 0o600)
    log("ключи профиля записаны")

    # 4. уведомления в Telegram через бота default
    hook_url, hook = "", ""
    if h.get("TELEGRAM_BOT_TOKEN"):
        # подпись Task Hub — HMAC V2 (X-Webhook-Signature-V2 + X-Webhook-Timestamp); старые Гермесы узнают её по
        # заголовкам сами и параметра --signature не знают
        sig = ["--signature", "generic"] if "--signature" in hermes("webhook", "subscribe", "--help", check=False).stdout else []
        r = hermes("webhook", "subscribe", "taskhub", "--deliver", "telegram", "--deliver-only", *sig,
                   "--prompt", "{text}", "--description", "Task Hub: уведомления в Telegram без модели", check=False)
        try:
            hook = str(json.loads((HH / "webhook_subscriptions.json").read_text(encoding="utf-8"))
                       .get("taskhub", {}).get("secret") or "")
        except (OSError, ValueError, AttributeError):
            hook = ""
        if r.returncode == 0 and hook:
            hook_url = "http://127.0.0.1:8644/webhooks/taskhub"
            log("уведомления Task Hub пойдут через бота Гермеса")
        else:
            log("маршрут webhook не создан: " + (r.stdout + r.stderr).strip()[-300:])
    else:
        log("у Гермеса нет Telegram-бота — уведомления в Telegram не настроены")

    # 5. Task Hub смотрит в профиль taskhub
    # расписание Гермес ведёт по поясу сервера (0.21 пояс задания не хранит): Task Hub пересчитывает время сам
    stz = subprocess.run(["timedatectl", "show", "-p", "Timezone", "--value"], capture_output=True, text=True).stdout.strip()
    set_env(TENV, {"TASKHUB_HERMES_URL": "http://127.0.0.1:8642/p/taskhub", "TASKHUB_HERMES_KEY": pkey,
                   "TASKHUB_HERMES_WEBHOOK_URL": hook_url, "TASKHUB_HERMES_WEBHOOK_SECRET": hook if hook_url else "",
                   **({"TASKHUB_HERMES_TZ": stz} if stz else {})})
    log(f"Task Hub переключён на профиль taskhub; пояс расписания Гермеса: {stz or 'не определён'}")

    if "--no-restart" not in sys.argv:
        r = hermes("gateway", "restart", check=False)
        log("шлюз Гермеса перезапущен" if r.returncode == 0 else
            "шлюз не перезапустился: " + (r.stdout + r.stderr).strip()[-300:])
    subprocess.run(["systemctl", "restart", "taskhub"], check=True)
    log("Task Hub перезапущен; жду профиль taskhub (до 3 минут)…")
    for _ in range(90):
        if http("GET", "http://127.0.0.1:8642/p/taskhub/v1/capabilities", {"Authorization": f"Bearer {pkey}"})[0] == 200:
            break
        time.sleep(2)
    else:
        die("профиль taskhub не отвечает на 127.0.0.1:8642/p/taskhub")
    log("профиль taskhub отвечает")
    auth = {"Authorization": f"Bearer {admin}"}
    for _ in range(30):
        if http("GET", base + "/api/health")[0] == 200:
            break
        time.sleep(1)
    st, body = http("POST", base + "/api/digest/sync", auth, {})
    log("задания дайджестов сверены" if st == 200 else f"задания дайджестов не сверились: {st} {body[:200]}")
    st, body = http("GET", base + "/api/hermes/info", auth)
    info = json.loads(body) if st == 200 else {}
    hermes_ok = bool(info.get("configured") and info.get("ok"))
    log(f"Task Hub → Гермес: {'отвечает, версия ' + str(info.get('version')) if hermes_ok else info.get('error') or st}; "
        f"уведомления в Telegram: {'да' if info.get('can_notify') else 'нет'}")
    jobs = hermes("-p", "taskhub", "cron", "list", check=False)
    log("задания профиля taskhub:\n" + (jobs.stdout or jobs.stderr).strip()[-800:])
    if hermes_ok:
        print("CONNECT OK")
    else:
        die("Task Hub не видит Гермеса")


if __name__ == "__main__":
    main()
