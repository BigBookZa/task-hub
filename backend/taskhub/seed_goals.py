"""Демо-цели с данными макетов: «Машина за 5 млн» (накопить, вехи с цепочками), «Посты в Telegram» (темп),
«Подушка» (уровень). Даты — от сегодняшнего дня."""
from __future__ import annotations

from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from . import goals as G
from . import proposals as P
from . import services as S
from .models import Chain, ChainTemplate, GoalValue

def _months_back(d: date, n: int) -> date:
    y, m = d.year, d.month - n
    y += (m - 1) // 12
    m = (m - 1) % 12 + 1
    return date(y, m, 1)


def _ms(db: Session, *a, **kw):
    """Веха «предложил Гермес» без записи в журнал Гермеса: в демо журнал не забивается вехами."""
    m = G.create_milestone(db, S.ME, *a, **kw)
    m.origin = "hermes"
    return m


def seed_goals(db: Session, today: date, chains: list[Chain], party: ChainTemplate) -> None:
    me = S.ME
    car = G.create_goal(db, me, name="Машина за 5 млн", kind="accum", target=5_000_000, unit="₽",
                        since=today - timedelta(days=30), deadline=today + timedelta(days=356),
                        rules="Раскачка от первого поста до дохода: не меньше 6 месяцев\nПартия: 20 аккаунтов, выживает 80%\n"
                              "Для первого поста нужно не меньше 100 живых аккаунтов\nТемп: одна партия в неделю\n"
                              "Запас к каждой вехе: не меньше месяца")
    G.set_value(db, me, car.id, 150_000, today - timedelta(days=3))
    p5, p6, p7 = chains
    m1 = _ms(db, car.id, "100 живых аккаунтов в работе", today + timedelta(days=42),
                            note="5 партий по 20, выживает 80%",
                            why="К первому посту (правило 3): 5 партий при выживании 80% (правило 2) по одной в неделю (4)",
                            measure={"target": 100, "direction": "ge", "source": {"type": "manual"}},
                            links=[{"type": "chain", "id": p5.id}, {"type": "chain", "id": p6.id},
                                   {"type": "chain", "id": p7.id}, {"type": "template", "id": party.id, "label": "П-08"},
                                   {"type": "template", "id": party.id, "label": "П-09"}])
    G.set_value(db, me, car.id, 35, milestone_id=m1.id)
    # карточка Гермеса на странице цели: «Подтвердить» с датой и «Откуда даты»
    P.create(db, "Веха «100 живых аккаунтов» сдвигается: П-08 и П-09 ещё не запущены", [
        {"tool": "update_milestone", "args": {
            "milestone_id": m1.id, "name": "100 живых аккаунтов в работе", "day": (today + timedelta(days=51)).isoformat(),
            "why": "По темпу «партия в неделю» (правило 4): П-08 стартует в четверг, П-09 через неделю, "
                   "при выживании 80% (правило 2) сотня наберётся на 9 дней позже"}}], goal_id=car.id)
    _ms(db, car.id, "Первый пост", today + timedelta(days=70),
                       note="Поставлено с запасом в 3 месяца",
                       why="Срок минус 6 месяцев раскачки (правило 1), минус запас (правило 5)")
    _ms(db, car.id, "Доход 300 тыс. в месяц", today + timedelta(days=254),
                       why="Через 6 месяцев раскачки после первого поста (правило 1)")
    _ms(db, car.id, "Накоплено 2,5 млн", today + timedelta(days=315),
                       note="Половина суммы; дальше нужно 1,25 млн в месяц", why="Половина суммы с запасом в месяц (5)")

    posts = G.create_goal(db, me, name="Посты в Telegram", kind="rate", target=30, unit="постов", period="month",
                          since=_months_back(today, 2), rules="Раскачка канала до 30 постов в месяц: 3 месяца\n"
                                                             "Один пост готовится 2 дня")
    for n, v in ((5, 12), (4, 19), (3, 24), (2, 31), (1, 33), (0, 18)):
        db.add(GoalValue(goal_id=posts.id, day=_months_back(today, n), value=v))
    _ms(db, posts.id, "Темп 60 постов в месяц", _months_back(today, -3),
                       note="К первому платному посту канал должен выходить дважды в день",
                       why="Раскачка канала 3 месяца (правило 1)")

    cushion = G.create_goal(db, me, name="Подушка не ниже 200 тыс.", kind="level", target=200_000, unit="₽")
    for i, v in ((5, 230_000), (4, 226_000), (3, 214_000), (2, 196_000), (1, 191_000), (0, 188_500)):
        db.add(GoalValue(goal_id=cushion.id, day=today - timedelta(days=i), value=v))
    db.flush()

    # этап 6: не число, а итог — «результат по вехам» (макет goal-result)
    eng = G.create_goal(db, me, name="Английский до B1", kind="result", deadline=today + timedelta(days=253),
                        rules="Два урока в неделю, 45 минут\nЗапас к каждой вехе: 3 недели",
                        milestones=[{"name": "A1: базовый курс, 12 уроков", "day": today - timedelta(days=37)},
                                    {"name": "Тест A2 от 70 баллов", "day": today - timedelta(days=2)},
                                    {"name": "B1: грамматика, 20 уроков", "day": today + timedelta(days=100)},
                                    {"name": "Разговорный клуб: 10 встреч", "day": today + timedelta(days=191)},
                                    {"name": "Тест B1 от 70 баллов", "day": today + timedelta(days=253)}])
    for m in G.milestones_of(db, eng.id)[:2]:
        m.done, m.done_at = True, datetime.combine(m.day, datetime.min.time())
    db.flush()
