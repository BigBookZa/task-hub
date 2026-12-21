"""Демо-реестры для макетов и e2e: Прокси (50), Аккаунты (164), Оплаты (6). Только для демо-базы."""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.orm import Session

from . import registries as R
from . import services as S
from .models import Record

HERMES_TG = S.Who("hermes", "telegram")
HERMES_CSV = S.Who("hermes", "mcp")


def _bulk(db: Session, who: S.Who, rid: int, rows: list[dict], summary: str) -> list[Record]:
    """Много записей одной группой журнала (как импорт)."""
    fields = R.fields_of(db, rid)
    today_iso = S.today(db).isoformat()
    out = []
    with S._act(db, who, "registries.import", summary):
        for k, values in enumerate(rows, start=1):
            data = R._apply(db, fields, {}, values, None)
            rec = Record(registry_id=rid, data=R._auto(fields, data, today_iso, True), meta={}, pos=k)
            db.add(rec)
            out.append(rec)
        db.flush()
    return out


def seed_registries(db: Session, today: date) -> None:
    me = S.ME
    # ---------- прокси: 30 мобильных MobileProxy (Екб, Мск) и 20 резидентных Proxy-Seller (DE) ----------
    prox = R.from_template(db, me, "proxies")
    paid_mp = (today + timedelta(days=15)).isoformat()
    paid_rs = (today + timedelta(days=6)).isoformat()
    rows = []
    slow = {"mp-ru-087", "rs-de-026", "mp-ru-093", "rs-de-031"}
    dead = {"mp-ru-120", "mp-ru-121"}
    for n in list(range(87, 102)) + list(range(110, 125)):
        name = f"mp-ru-{n:03d}"
        ekb = n >= 110
        st = "медленный" if name in slow else "живой"  # dead — живые до проверки Гермеса ниже
        rows.append({"Имя": name, "Хост : порт": f"91.•••.•••.{18 if ekb else 44} : 30{n:03d}", "Провайдер": "MobileProxy",
                     "Тип": "моб. 4G", "Гео": "RU · Екб" if ekb else "RU · Мск",
                     "Отклик, мс": None if st == "не отвечает" else (946 if st == "медленный" else 280 + (n * 37) % 160),
                     "Проверен": today.isoformat(), "Статус": st, "Оплачен до": paid_mp})
    for n in range(21, 41):
        name = f"rs-de-{n:03d}"
        st = "медленный" if name in slow else "живой"
        rows.append({"Имя": name, "Хост : порт": f"185.•••.•••.7 : 80{n:02d}", "Провайдер": "Proxy-Seller",
                     "Тип": "резидентный", "Гео": "DE", "Отклик, мс": 864 if st == "медленный" else 170 + (n * 13) % 60,
                     "Проверен": today.isoformat(), "Статус": st, "Оплачен до": paid_rs})
    _bulk(db, HERMES_CSV, prox.id, rows, "Импорт списка в «Прокси»: 50 новых")

    # ---------- аккаунты: П-05 постинг, П-06 прогрев, П-07 сегодня, старые партии без цепочки ----------
    acc = R.from_template(db, me, "accounts")
    rows = []

    def add(login, status, party=None, proxy=None, site="VK"):
        rows.append({"Логин": login, "Почта": f"a.{login[4:]}@mail.example", "Телефон": f"+7 9•• •• {login[-2:]}",
                     "Статус": status, "Партия": party, "Прокси": proxy, "Площадка": site})

    # П-07: 20 — 8 подготовка, 12 готов… и один «пересоздать» (acc-0707)
    p7 = [f"acc-07{n:02d}" for n in range(1, 21)]
    for i, login in enumerate(p7):
        if login == "acc-0707":
            add(login, "готов", "П-07", "mp-ru-120")  # «пересоздать» ставит Гермес ниже
        elif i < 12:
            n = 113 + i
            add(login, "готов", "П-07", f"mp-ru-{n:03d}" if n <= 124 and n != 120 else None)
        else:
            add(login, "подготовка", "П-07", None)
    # П-06: 18 на прогреве
    for n in range(1, 19):
        login = f"acc-06{n:02d}"
        px = f"mp-ru-{86 + n:03d}" if 86 + n <= 101 else None
        if login in ("acc-0614",):
            add(login, "бан", "П-06", f"mp-ru-{86 + n:03d}")
        else:
            add(login, "прогрев", "П-06", px)
    # П-05: 20 в постинге (два забанены)
    for n in range(1, 21):
        login = f"acc-05{n:02d}"
        add(login, "бан" if login in ("acc-0515", "acc-0519") else "постинг", "П-05", f"rs-de-{20 + n:03d}")
    # старые партии: постинг, без цепочки; пара пересоздать и бан
    k = 0
    while len(rows) < 164:
        k += 1
        login = f"acc-04{k:02d}" if k < 100 else f"acc-03{k - 99:02d}"
        st = "пересоздать" if k in (7, 31) else "бан" if k == 12 else "постинг"
        add(login, st, None, None, "Telegram" if k % 3 == 0 else "VK")
    _bulk(db, HERMES_CSV, acc.id, rows, "Импорт CSV в «Аккаунты»: 164 новых")

    # ---------- оплаты ----------
    pay = R.from_template(db, me, "payments")

    def rem(days, repeat="month", remind=3):
        return {"date": (today + timedelta(days=days)).isoformat() if days is not None else None, "repeat": repeat,
                "remind": remind, "task": True}

    vps_first = R.add_months(today + timedelta(days=2), -2)
    rows = [
        {"Сервис": "VPS · Ubuntu 24.04", "Описание": "Task Hub, Гермес, антидетект", "Сумма": 1290,
         "Следующий платёж": {"date": vps_first.isoformat(), "repeat": "month", "remind": 3, "task": True}},
        {"Сервис": "MobileProxy", "Описание": "30 мобильных прокси", "Сумма": 3490, "Следующий платёж": rem(6)},
        {"Сервис": "Proxy-Seller", "Описание": "20 резидентных DE", "Сумма": 4100, "Следующий платёж": rem(15, remind=5)},
        {"Сервис": "Антидетект", "Описание": "тариф на 100 профилей", "Сумма": 2900, "Следующий платёж": rem(21)},
        {"Сервис": "SMS-активации", "Описание": "пополнение баланса", "Сумма": 1500,
         "Следующий платёж": rem(None, "none", 0)},
        {"Сервис": "Elysium · модели Гермеса", "Описание": "основная модель; DeepSeek и OpenAI — запасные",
         "Сумма": 1400, "Следующий платёж": rem(25)},
    ]
    recs = _bulk(db, me, pay.id, rows, "Завёл 6 оплат")
    # история оплат VPS: два месяца назад — вручную, месяц назад — Гермес из Telegram
    R.mark_paid(db, me, recs[0].id)
    R.mark_paid(db, HERMES_TG, recs[0].id)

    # ---------- плашка Гермеса над «Прокси» ----------
    fields_p = R.fields_of(db, prox.id)
    fields_a = R.fields_of(db, acc.id)
    by_name = {R.rec_title(fields_p, r): r for r in db.query(Record).filter(Record.registry_id == prox.id)}
    acc707 = next(r for r in db.query(Record).filter(Record.registry_id == acc.id) if R.rec_title(fields_a, r) == "acc-0707")
    with S._act(db, HERMES_TG, "registries.update_record",
                "Два прокси MobileProxy не ответили дважды подряд. Аккаунт acc-0707 переведён в «пересоздать»."):
        for name in sorted(dead):
            R.update_record(db, HERMES_TG, by_name[name].id, {"Статус": "не отвечает", "Отклик, мс": ""})
        R.update_record(db, HERMES_TG, acc707.id, {"Статус": "пересоздать"})
    # сохранённые фильтры аккаунтов
    st = R.resolve_field(fields_a, "Статус").id
    R.create_view(db, me, acc.id, "На прогреве", [{"field_id": st, "op": "eq", "value": "прогрев"}])
    R.create_view(db, me, acc.id, "Готовы к регистрации", [{"field_id": st, "op": "eq", "value": "готов"}])
    R.create_view(db, me, acc.id, "Бан", [{"field_id": st, "op": "eq", "value": "бан"}])
