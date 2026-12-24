"""Демо-база с данными макетов (даты — от сегодняшнего дня) и очистка базы.

Запуск: python -m taskhub.seed <путь к базе>  — создаст демо-базу заново."""
from __future__ import annotations

import sys
from datetime import timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from . import services as S
from .db import Base
from .models import CARRY, ChecklistItem, Task

HERMES_TG = S.Who("hermes", "telegram")
HERMES_SCH = S.Who("hermes", "schedule")


def wipe(db: Session) -> None:
    for table in reversed(Base.metadata.sorted_tables):
        if not table.name.startswith("auth_"):  # вход переживает сброс данных
            db.execute(delete(table))
    db.flush()


HINTS = {
    "Проверка прокси": "Проверять всю пачку сразу, а не по одному.\nМедленный (больше 3 с) — в реестр со статусом «медленный», не выбрасывать.\nНе ответил дважды подряд — статус «мёртвый», заменить у провайдера.",
    "Подготовка аккаунтов": "Почта — на отдельном прокси аккаунта, не с домашнего IP.\nПрофиль в антидетекте: имя = логин из реестра, город = гео прокси.\nОтпечаток проверить на сайте проверки, WebRTC должен быть скрыт.\nВнести аккаунт в реестр со статусом «готов» и привязать прокси.\n\nНе делать: больше 5 профилей подряд с одного прокси.",
    "Регистрация аккаунтов": "Регистрировать днём: утром площадка чаще просит повторный код.\nIP профиля = город прокси из реестра. Не совпал, не начинать.\nНомер из сервиса SMS-активаций; код не пришёл за 5 минут, отменить номер.\nСразу после входа: статус «зарегистрирован» в реестре.\nНе больше 5 регистраций с одного прокси подряд, пауза 10 минут.\n\nСтоп: просят фото документа, аккаунт в «пересоздать».",
    "Прогрев": "Каждый день: вход, лента 10–15 минут, 3–5 лайков.\nНе публиковать до конца прогрева.",
    "Запуск постинга": "Первый пост — вечером, после 18:00.\nНе больше одного поста в день первую неделю.",
}

TYPES = [
    ("Проверка прокси", "Проверить пачку прокси ({N} шт.)", 30, "morning", [
        ("Прогнать пачку через проверку", 20, True), ("Внести результат в реестр прокси", 10, True)]),
    ("Подготовка аккаунтов", "Подготовить {N} аккаунтов", 120, "morning", [
        ("Завести {N} почт", 20, False), ("Профили в антидетекте", 30, True), ("Проверить отпечатки", 15, False),
        ("Внести готовые в реестр и привязать прокси", 20, True)]),
    ("Регистрация аккаунтов", "Зарегистрировать {N} аккаунтов", 120, "day", [
        ("Проверить, что все профили готовы и прокси живые", 10, True), ("Взять {N} номеров в сервисе SMS-активаций", 15, False),
        ("Зарегистрировать по 5, пауза 10 минут", 80, False), ("Отменить номера без кода", 5, False),
        ("Внести статусы в реестр «Аккаунты»", 10, True)]),
    ("Прогрев", "Отправить на прогрев", 20, "day", [("Вход и лента по всем аккаунтам", 20, False)]),
    ("Запуск постинга", "Запустить постинг", 60, "evening", [
        ("Проверить, что прогрев закончен", 5, True), ("Первый пост", 30, False)]),
]

STEPS = [  # тип, короткая подпись, день, длительность, часть, жёсткая связь со следующим
    ("Проверка прокси", "Прокси", 0, 1, "morning", True),
    ("Подготовка аккаунтов", "Аккаунты", 0, 1, "morning", True),
    ("Регистрация аккаунтов", "Регистрация", 0, 1, "day", False),
    ("Прогрев", "Прогрев", 1, 5, "day", True),
    ("Запуск постинга", "Постинг", 6, 1, "evening", True),
]


def seed_demo(db: Session) -> None:
    today = S.today(db)
    me = S.ME
    types = {}
    for name, title, est, part, items in TYPES:
        types[name] = S.create_type(db, me, name, title, HINTS[name],
                                    [{"text": t, "estimate_min": m, "hermes_can": h} for t, m, h in items], est, part)
    # история версий подсказки у «Подготовки аккаунтов»: версия 4 — текущая
    tt = types["Подготовка аккаунтов"]
    cur = tt.hint
    for v in ("Почта — на отдельном прокси.", "Почта — на отдельном прокси.\nПрофиль: имя = логин.",
              "Почта — на отдельном прокси аккаунта.\nПрофиль: имя = логин, город = гео прокси.\nОтпечаток проверить."):
        S.update_type(db, me, tt.id, hint=v)
    S.update_type(db, me, tt.id, hint=cur)

    steps = [{"type_id": types[t].id, "short": sh, "day_offset": off, "duration_days": dur, "part": p, "link_hard": h}
             for t, sh, off, dur, p, h in STEPS]
    party = S.create_template(db, me, "Партия", "Полный цикл: от проверки прокси до постинга. Шаги идут по порядку, "
                                                "каждый блокирует следующий.", steps)
    S.create_template(db, me, "Малая партия (тест провайдера)", "Пять аккаунтов, чтобы проверить нового провайдера прокси.",
                      [s for s in steps if s["short"] != "Постинг"])

    # три партии: П-05 закончена, П-06 на прогреве, П-07 сегодня
    p5 = S.run_template(db, HERMES_TG, party.id, today - timedelta(days=14), "П-05", 20)
    p6 = S.run_template(db, HERMES_TG, party.id, today - timedelta(days=4), "П-06", 18)
    db.flush()
    for ch in (p5, p6):
        db.refresh(ch)
        for t in sorted(ch.tasks, key=lambda x: x.chain_pos):
            if ch is p6 and t.chain_pos >= 4:
                break
            for it in t.checklist:
                it.done = True
            S.complete_task(db, me, t.id, force=True)
    p7 = S.run_template(db, HERMES_TG, party.id, today, "П-07", 20)
    db.flush()
    db.refresh(p7)
    s1, s2 = sorted(p7.tasks, key=lambda x: x.chain_pos)[:2]
    S.update_task(db, me, s1.id, time="09:42")
    for it in s1.checklist:
        S.check_item(db, HERMES_TG, it.id)
    S.complete_task(db, HERMES_TG, s1.id)

    # шаг 2: подпункты и «Что сделано»
    items = sorted(s2.checklist, key=lambda x: x.pos)
    mails = items[0]
    for k in range(13, 21):
        sub = S.add_item(db, me, s2.id, f"a.07{k:02d}@mail.example", parent_id=mails.id)
        if k in (13, 14):
            S.check_item(db, HERMES_TG, sub.id)
    S.update_item(db, me, mails.id, done_note="a.0713, a.0714 — готовы. a.0715 не прошла SMS, отложил.")
    S.update_item(db, me, items[3].id, assignee="hermes")
    S.add_comment(db, me, s2.id, "На двух аккаунтах из 12 почта не подтвердилась — пересоздать.")
    S.add_comment(db, me, s2.id, "Беру почты сейчас.")

    # разовые задачи на сегодня
    S.create_task(db, me, "Экспресс-справка «Регистрация через SIM»", day=today, part="day", time="16:30",
                  estimate_min=40, tag="Справочник")
    S.create_task(db, me, "Оплатить VPS — 1 290 ₽", day=today, part="evening", estimate_min=10, tag="Оплаты")

    # переносы
    for title, back, part, n, tag in (("Обновить антидетект до 3.4", 1, "evening", 2, None),
                                      ("Написать инструкцию «Прогрев: дни 1–5»", 1, "day", 1, "Справочник"),
                                      ("Сверить расходы на прокси за ноябрь", 2, "morning", 3, "Оплаты")):
        t = S.create_task(db, me, title, day=today - timedelta(days=back), part=part, tag=tag)
        t.state, t.carried_from, t.carry_count = CARRY, t.day, n

    # беклог и идеи
    for title, tag in (("Найти запасного прокси-провайдера", "Прокси"),
                       ("Экспресс-справка «Что делать при бане на прогреве»", "Справочник"),
                       ("Пересоздать аккаунты acc-0707 и acc-0711", None),
                       ("Перенести реестр прокси из старой таблицы", "Прокси"),
                       ("Настроить ночную копию базы на ПК", "Сервер")):
        S.create_task(db, me, title, tag=tag)
    S.create_task(db, HERMES_TG, "Шаблон «Партия»: добавить шаг «Проверка отпечатков»", tag="Гермес")
    for text in ("Вести на каждую партию «паспорт»: откуда прокси, какой антидетект, сколько выжило после прогрева.",
                 "Сравнить выживаемость аккаунтов П-05 и П-06 — разные провайдеры прокси.",
                 "Гермес по пятницам присылает итог недели: партии, расходы, переносы.",
                 "Отдельный шаблон для «маленькой партии» на 5 аккаунтов — для тестов нового провайдера."):
        S.create_task(db, HERMES_TG if "Гермес" in text else me, text, kind="idea")

    # цепочка без шаблона
    a = S.create_task(db, me, "Поднять новый VPS для Гермеса", day=today + timedelta(days=2), part="day")
    b = S.create_task(db, me, "Перенести данные Гермеса на новый VPS", day=today + timedelta(days=3), part="day")
    S.complete_task(db, me, a.id)
    S.create_chain(db, me, "Переезд Гермеса на новый VPS", [a.id, b.id])
    db.flush()
    from .seed_registries import seed_registries

    seed_registries(db, today)
    db.flush()
    from .seed_goals import seed_goals

    seed_goals(db, today, [p5, p6, p7], party)
    db.flush()
    from .seed_kb import seed_kb

    for ch in (p5, p6, p7):
        db.refresh(ch)
    seed_kb(db, today, party, [p5, p6, p7])


def main(path: str) -> None:
    from .db import make_engine, make_sessionmaker

    engine = make_engine(path)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with make_sessionmaker(engine)() as db:
        seed_demo(db)
        db.commit()
        print(f"demo: {db.query(Task).count()} tasks, {db.query(ChecklistItem).count()} checklist items")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data/demo.sqlite3")
