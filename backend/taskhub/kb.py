"""Справочник (этап 5): статьи двух видов, версии с подписью, ссылки из задач, типов, шагов шаблонов и реестров,
комментарии, поиск, правки Гермеса и скриншоты.

Каждое «Сохранить» с изменённым названием или текстом — новая версия (ArticleVersion). «Вернуть vN» — тоже новая
версия со старым текстом. Всё меняется внутри действия истории, поэтому откатывается из журнала.

Правка Гермеса — список замен {find, replace} (или новый текст целиком) и причина why. В режиме «только предлагать»
(настройка hermes_kb=propose) она ждёт «Подтвердить» карточкой на статье; в режиме «менять сам» (allow) Гермес
сохраняет версию сразу.
"""
from __future__ import annotations

import difflib
import re
import secrets
from datetime import datetime
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import services as S
from .models import (
    Article, ArticleComment, ArticleLink, ArticleVersion, ChainTemplate, Comment, KB_KINDS, Proposal, Registry, Task,
    TaskType, TemplateStep, utcnow,
)

KIND_RU = {"guide": "Инструкция", "quick": "Экспресс-справка"}
TARGETS = ("task", "registry", "type", "step")
MAX_FILE = 10 * 1024 * 1024
MAX_TOTAL = 2 * 1024 * 1024 * 1024  # все скриншоты справочника вместе: не дать забить диск
NO_SECTION = "Без раздела"


# ---------- текст ----------

def norm(s: str) -> str:
    """Для поиска: без регистра и без различия «ё» и «е»."""
    return (s or "").casefold().replace("ё", "е")


_MD = [
    (re.compile(r"!\[([^\]]*)\]\([^)]*\)"), r"\1"),
    (re.compile(r"\[\[([^\]]+)\]\]"), r"\1"),
    (re.compile(r"\[([^\]]+)\]\([^)]*\)"), r"\1"),
    (re.compile(r"(\*\*|__|`)"), ""),
    (re.compile(r"^\s{0,3}(#{1,6}\s+|>\s?|\d+[.)]\s+|[-*]\s+)", re.M), ""),
]


def plain(md: str) -> str:
    out = md or ""
    for rx, to in _MD:
        out = rx.sub(to, out)
    return re.sub(r"[ \t]+", " ", out)


def lead(body: str, n: int = 90) -> str:
    """Начало текста без разметки и картинок — подпись экспресс-справки в списке на телефоне."""
    t = " ".join(plain(_MD[0][0].sub("", body or "")).split())
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0].rstrip(" ,;:.—-") + "…"


def read_minutes(body: str) -> int:
    return max(1, round(len(plain(body).split()) / 150))


def _kind(k) -> str:
    k = k or "guide"
    if k not in KB_KINDS:
        raise S.ServiceError("Вид статьи: guide (инструкция) или quick (экспресс-справка)")
    return k


def _section(s) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip()[:80]


def _title(t) -> str:
    t = re.sub(r"\s+", " ", str(t or "")).strip()
    if not t:
        raise S.ServiceError("Нужно название статьи")
    return t[:200]


def _body(b) -> str:
    b = str(b or "").replace("\r\n", "\n")
    if len(b) > 200_000:
        raise S.ServiceError("Статья длиннее 200 000 знаков — разбейте её на несколько")
    return b


# ---------- чтение ----------

def get_article(db: Session, aid) -> Article:
    try:
        aid = int(aid)
    except (TypeError, ValueError) as e:
        raise S.ServiceError("article_id — номер статьи") from e
    return S._get(db, Article, aid, "Статья")


def find_article(db: Session, ref) -> Article:
    """Статья по номеру или точному названию (без регистра)."""
    if isinstance(ref, int) or (isinstance(ref, str) and ref.strip().isdigit()):
        return get_article(db, int(ref))
    n = norm(str(ref or "").strip())
    for a in db.scalars(select(Article)):
        if norm(a.title) == n:
            return a
    raise S.NotFound(f"Статья «{ref}» не найдена")


def who_text(actor: str, accepted: bool) -> str:
    if actor == "hermes":
        return "Гермес, вы приняли" if accepted else "Гермес"
    return "вы"


def version_dict(v: ArticleVersion, with_body: bool = False) -> dict:
    d = {"version": v.version, "note": v.note, "actor": v.actor, "accepted": v.accepted, "who": who_text(v.actor, v.accepted),
         "at": S._dt(v.at), "title": v.title}
    if with_body:
        d["body"] = v.body
    return d


def _last(db: Session, a: Article) -> ArticleVersion | None:
    return db.scalar(select(ArticleVersion).where(ArticleVersion.article_id == a.id, ArticleVersion.version == a.version))


def brief(db: Session, a: Article, last: ArticleVersion | None = None) -> dict:
    last = last or _last(db, a)
    return {"id": a.id, "title": a.title, "kind": a.kind, "kind_ru": KIND_RU[a.kind], "section": a.section,
            "version": a.version, "updated_at": S._dt(a.updated_at), "pos": a.pos,
            "last": version_dict(last) if last else None, "step": _step_label(db, a.id)}


def _step_label(db: Session, aid: int) -> str | None:
    """«к шагу 3 шаблона» в списке — первый шаг шаблона, к которому привязана статья."""
    s = db.scalar(select(TemplateStep).where(TemplateStep.article_id == aid).order_by(TemplateStep.pos).limit(1))
    return f"к шагу {s.pos}" if s else None


def used_in(db: Session, aid: int) -> list[dict]:
    out = []
    for s, tpl in db.execute(select(TemplateStep, ChainTemplate).join(ChainTemplate, ChainTemplate.id == TemplateStep.template_id)
                             .where(TemplateStep.article_id == aid).order_by(ChainTemplate.name, TemplateStep.pos)):
        out.append({"target": "step", "id": s.id, "template_id": tpl.id, "pos": s.pos,
                    "label": f"шаблон «{tpl.name}» · шаг {s.pos}"})
    for tt in db.scalars(select(TaskType).where(TaskType.article_id == aid).order_by(TaskType.name)):
        out.append({"target": "type", "id": tt.id, "label": f"тип «{tt.name}»"})
    for l in db.scalars(select(ArticleLink).where(ArticleLink.article_id == aid).order_by(ArticleLink.id)):
        if l.target == "task":
            t = db.get(Task, l.target_id)
            if t is not None:
                out.append({"target": "task", "id": t.id, "label": t.title, "state": t.state, "link_id": l.id})
        elif l.target == "registry":
            r = db.get(Registry, l.target_id)
            if r is not None:
                out.append({"target": "registry", "id": r.id, "label": f"реестр «{r.name}»", "link_id": l.id})
    return out


def comments_of(db: Session, aid: int) -> list[dict]:
    return [comment_dict(c) for c in db.scalars(select(ArticleComment).where(ArticleComment.article_id == aid)
                                                .order_by(ArticleComment.id.desc()))]


def comment_dict(c: ArticleComment, a: Article | None = None) -> dict:
    d = {"id": c.id, "article_id": c.article_id, "author": c.author, "text": c.text, "task_id": c.task_id,
         "task_title": c.task_title, "at": S._dt(c.created_at)}
    if a is not None:
        d["article"] = a.title
    return d


def full(db: Session, a: Article) -> dict:
    from . import proposals as P

    vers = list(db.scalars(select(ArticleVersion).where(ArticleVersion.article_id == a.id)
                           .order_by(ArticleVersion.version.desc())))
    d = brief(db, a, next((v for v in vers if v.version == a.version), None))
    d.update(body=a.body, minutes=read_minutes(a.body), created_at=S._dt(a.created_at),
             versions=[version_dict(v) for v in vers], used_in=used_in(db, a.id), comments=comments_of(db, a.id),
             proposals=[P.as_dict(p) for p in db.scalars(select(Proposal).where(
                 Proposal.article_id == a.id, Proposal.state == "pending").order_by(Proposal.id))])
    return d


def listing(db: Session) -> dict:
    arts = list(db.scalars(select(Article)))
    lasts = {(v.article_id, v.version): v for v in db.scalars(select(ArticleVersion).where(
        ArticleVersion.article_id.in_([a.id for a in arts]))) } if arts else {}
    out = {"guide": [], "quick": []}
    for a in sorted(arts, key=lambda x: (norm(x.section or "\uffff"), x.pos, x.id)):
        b = brief(db, a, lasts.get((a.id, a.version)))
        out[a.kind].append({**b, "lead": lead(a.body)} if a.kind == "quick" else b)
    pending = db.scalar(select(func.count()).select_from(Proposal).where(
        Proposal.article_id.is_not(None), Proposal.state == "pending")) or 0
    comments = db.scalar(select(func.count()).select_from(ArticleComment)) or 0
    return {"guide": out["guide"], "quick": out["quick"], "pending": pending, "comments": comments,
            "sections": sections(db)}


def sections(db: Session) -> list[dict]:
    rows = db.execute(select(Article.section, func.count()).group_by(Article.section)).all()
    return sorted(({"name": s, "count": n} for s, n in rows if s), key=lambda x: norm(x["name"]))


def comment_feed(db: Session, limit: int = 200) -> list[dict]:
    rows = db.execute(select(ArticleComment, Article).join(Article, Article.id == ArticleComment.article_id)
                      .order_by(ArticleComment.id.desc()).limit(limit)).all()
    return [comment_dict(c, a) for c, a in rows]


def versions(db: Session, aid: int) -> list[dict]:
    get_article(db, aid)
    return [version_dict(v, True) for v in db.scalars(select(ArticleVersion).where(ArticleVersion.article_id == aid)
                                                      .order_by(ArticleVersion.version.desc()))]


def get_version(db: Session, aid: int, n: int) -> ArticleVersion:
    v = db.scalar(select(ArticleVersion).where(ArticleVersion.article_id == aid, ArticleVersion.version == int(n)))
    if v is None:
        raise S.NotFound(f"Версии {n} у статьи нет")
    return v


# ---------- поиск ----------

def search(db: Session, q: str, kind: str | None = None, limit: int = 20) -> list[dict]:
    words = [w for w in norm(q).split() if w]
    if not words:
        return []
    res = []
    for a in db.scalars(select(Article)):
        if kind and a.kind != kind:
            continue
        t, b = norm(a.title), plain(a.body)
        nb = norm(b)
        if not all(w in t or w in nb for w in words):
            continue
        score = sum(3 for w in words if w in t) + sum(1 for w in words if w in nb)
        res.append((score, a, b, nb))
    res.sort(key=lambda x: (-x[0], norm(x[1].title)))
    out = []
    for score, a, b, nb in res[:limit]:
        out.append({**brief(db, a), "score": score, "snippet": _snippet(b, nb, words), "in_title": any(w in norm(a.title) for w in words)})
    return out


def _snippet(text: str, ntext: str, words: list[str], width: int = 70) -> dict | None:
    """Кусок текста вокруг первого совпадения: {before, hit, after}. norm() не меняет длину, поэтому индексы общие."""
    idx = [(ntext.find(w), w) for w in words if ntext.find(w) >= 0]
    if not idx:
        first = " ".join(text.split())[:width * 2]
        return {"before": first, "hit": "", "after": ""} if first else None
    i, w = min(idx)
    s = max(0, i - width)
    e = min(len(text), i + len(w) + width)
    before = " ".join(text[s:i].split())
    after = " ".join(text[i + len(w):e].split())
    return {"before": ("…" if s else "") + before + (" " if text[s:i][-1:].isspace() else ""), "hit": text[i:i + len(w)],
            "after": (" " if text[i + len(w):e][:1].isspace() else "") + after + ("…" if e < len(text) else "")}


# ---------- запись ----------

def _new_version(db: Session, a: Article, who: S.Who, note: str) -> ArticleVersion:
    accepted = who.actor == "hermes" and who.tool == "propose_changes"
    v = ArticleVersion(article_id=a.id, version=a.version, title=a.title, body=a.body, note=(note or "").strip()[:300],
                       actor="hermes" if who.actor == "hermes" else "me", accepted=accepted)
    db.add(v)
    return v


def create_article(db: Session, who: S.Who, title: str, kind: str = "guide", section: str = "", body: str = "",
                   note: str = "") -> Article:
    t = _title(title)
    with S._act(db, who, "kb.create", f"Создал статью «{t}»"):
        sec = _section(section)
        top = db.scalar(select(func.max(Article.pos)).where(Article.section == sec)) or 0
        a = Article(title=t, kind=_kind(kind), section=sec, body=_body(body), version=1, pos=top + 1)
        db.add(a)
        db.flush()
        _new_version(db, a, who, note or "первая версия")
    return a


def save_article(db: Session, who: S.Who, article_id: int, title=None, kind=None, section=None, body=None,
                 note: str = "", proposal_id: int | None = None) -> Article:
    """Сохранить статью. Новое название или текст — новая версия. proposal_id — правку Гермеса открыли в «Изменить»:
    она закрывается как учтённая в этой версии."""
    a = get_article(db, article_id)
    if proposal_id is not None:
        p = db.get(Proposal, int(proposal_id))
        if p is None or p.article_id != a.id or p.state != "pending":
            raise S.ServiceError("Эта правка Гермеса уже разобрана или не к этой статье")
    new_title = _title(title) if title is not None else a.title
    new_body = _body(body) if body is not None else a.body
    new_kind = _kind(kind) if kind is not None else a.kind
    new_section = _section(section) if section is not None else a.section
    text_changed = new_title != a.title or new_body != a.body
    if not text_changed and new_kind == a.kind and new_section == a.section:
        if proposal_id is None:
            raise S.ServiceError("Нечего сохранять: статья не изменилась")
    summary = f"Изменил статью «{a.title}»" + (f": {note.strip()[:120]}" if (note or "").strip() else "")
    with S._act(db, who, "kb.save", summary) as act:
        if new_section != a.section:
            a.pos = (db.scalar(select(func.max(Article.pos)).where(Article.section == new_section)) or 0) + 1
        a.title, a.kind, a.section = new_title, new_kind, new_section
        if text_changed:
            a.body = new_body
            a.version += 1
            a.updated_at = utcnow()
            db.flush()
            _new_version(db, a, who, note or ("правка" if who.actor != "hermes" else ""))
        db.flush()
        _close_reflected(db, a, act.group_id, proposal_id)
    return a


def revert(db: Session, who: S.Who, article_id: int, version: int) -> Article:
    a = get_article(db, article_id)
    v = get_version(db, a.id, version)
    if v.version == a.version:
        raise S.ServiceError("Это и есть текущая версия")
    if v.body == a.body and v.title == a.title:
        raise S.ServiceError(f"Текст v{v.version} совпадает с текущим")
    return save_article(db, who, a.id, title=v.title, body=v.body, note=f"вернул v{v.version}")


def delete_article(db: Session, who: S.Who, article_id: int) -> None:
    a = get_article(db, article_id)
    with S._act(db, who, "kb.delete", f"Удалил статью «{a.title}»"):
        for tt in db.scalars(select(TaskType).where(TaskType.article_id == a.id)):
            tt.article_id = None
        for s in db.scalars(select(TemplateStep).where(TemplateStep.article_id == a.id)):
            s.article_id = None
        for model in (ArticleLink, ArticleComment, ArticleVersion):
            for x in db.scalars(select(model).where(model.article_id == a.id)):
                db.delete(x)
        db.flush()
        db.delete(a)
    for p in db.scalars(select(Proposal).where(Proposal.article_id == a.id, Proposal.state == "pending")):
        p.state, p.decided_at, p.error = "rejected", utcnow(), "статья удалена"


def reorder(db: Session, who: S.Who, ids: list[int]) -> None:
    arts = [get_article(db, i) for i in ids]
    with S._act(db, who, "kb.reorder", "Переставил статьи"):
        for k, a in enumerate(arts):
            a.pos = k + 1


# ---------- ссылки ----------

def _target(db: Session, target: str, target_id) -> object:
    if target not in TARGETS:
        raise S.ServiceError("К чему привязать: task, registry, type или step")
    model = {"task": Task, "registry": Registry, "type": TaskType, "step": TemplateStep}[target]
    what = {"task": "Задача", "registry": "Реестр", "type": "Тип задачи", "step": "Шаг шаблона"}[target]
    try:
        return S._get(db, model, int(target_id), what)
    except (TypeError, ValueError) as e:
        raise S.ServiceError("target_id — номер") from e


def _target_name(obj) -> str:
    if isinstance(obj, Task):
        return f"задаче «{obj.title}»"
    if isinstance(obj, Registry):
        return f"реестру «{obj.name}»"
    if isinstance(obj, TaskType):
        return f"типу «{obj.name}»"
    return f"шагу {obj.pos} шаблона «{obj.template.name}»"


def link(db: Session, who: S.Who, article_id: int, target: str, target_id: int) -> dict:
    a = get_article(db, article_id)
    obj = _target(db, target, target_id)
    with S._act(db, who, "kb.link", f"Привязал статью «{a.title}» к {_target_name(obj)}"):
        if target in ("type", "step"):
            obj.article_id = a.id
        elif db.scalar(select(ArticleLink.id).where(ArticleLink.article_id == a.id, ArticleLink.target == target,
                                                    ArticleLink.target_id == obj.id)) is None:
            db.add(ArticleLink(article_id=a.id, target=target, target_id=obj.id))
    return {"article_id": a.id, "target": target, "target_id": obj.id}


def unlink(db: Session, who: S.Who, article_id: int, target: str, target_id: int) -> None:
    a = get_article(db, article_id)
    obj = _target(db, target, target_id)
    with S._act(db, who, "kb.unlink", f"Отвязал статью «{a.title}» от {_target_name(obj)}"):
        if target in ("type", "step"):
            if obj.article_id == a.id:
                obj.article_id = None
        else:
            for l in db.scalars(select(ArticleLink).where(ArticleLink.article_id == a.id, ArticleLink.target == target,
                                                          ArticleLink.target_id == obj.id)):
                db.delete(l)


def _ref(a: Article, via: str) -> dict:
    return {"id": a.id, "title": a.title, "kind": a.kind, "version": a.version, "via": via}


def task_articles(db: Session, t: Task) -> list[dict]:
    """Статьи задачи: свои, шага шаблона (по позиции в цепочке) и типа. Без повторов, свои — первыми."""
    out: dict[int, dict] = {}
    for l in db.scalars(select(ArticleLink).where(ArticleLink.target == "task", ArticleLink.target_id == t.id)
                        .order_by(ArticleLink.id)):
        a = db.get(Article, l.article_id)
        if a is not None:
            out.setdefault(a.id, _ref(a, "own"))
    if t.chain is not None and t.chain.template_id and t.chain_pos is not None:
        s = db.scalar(select(TemplateStep).where(TemplateStep.template_id == t.chain.template_id,
                                                 TemplateStep.pos == t.chain_pos))
        if s is not None and s.article_id:
            a = db.get(Article, s.article_id)
            if a is not None:
                out.setdefault(a.id, _ref(a, "step"))
    if t.type is not None and t.type.article_id:
        a = db.get(Article, t.type.article_id)
        if a is not None:
            out.setdefault(a.id, _ref(a, "type"))
    return list(out.values())


def registry_articles(db: Session, rid: int) -> list[dict]:
    rows = db.execute(select(Article).join(ArticleLink, ArticleLink.article_id == Article.id)
                      .where(ArticleLink.target == "registry", ArticleLink.target_id == rid).order_by(ArticleLink.id))
    return [_ref(a, "own") for (a,) in rows]


def drop_links_of(db: Session, target: str, target_id: int) -> None:
    """Задачу или реестр удаляют — их ссылки на статьи удаляются той же группой истории (откат вернёт)."""
    for l in db.scalars(select(ArticleLink).where(ArticleLink.target == target, ArticleLink.target_id == target_id)):
        db.delete(l)


def options(db: Session) -> dict:
    """Что можно привязать: для выбора в окне «+ привязать»."""
    tasks = db.scalars(select(Task).where(Task.state.in_(("backlog", "planned", "carry"))).order_by(Task.id.desc()).limit(200))
    steps = db.execute(select(TemplateStep, ChainTemplate).join(ChainTemplate, ChainTemplate.id == TemplateStep.template_id)
                       .order_by(ChainTemplate.name, TemplateStep.pos))
    return {
        "tasks": [{"id": t.id, "label": t.title} for t in tasks],
        "types": [{"id": t.id, "label": t.name} for t in db.scalars(select(TaskType).order_by(TaskType.name))],
        "steps": [{"id": s.id, "label": f"«{tpl.name}» · шаг {s.pos}: {s.title or (s.type.name if s.type else '')}"}
                  for s, tpl in steps],
        "registries": [{"id": r.id, "label": r.name} for r in db.scalars(select(Registry).order_by(Registry.pos, Registry.id))],
    }


# ---------- комментарии ----------

def add_comment(db: Session, who: S.Who, article_id: int, text: str, task_id: int | None = None,
                comment_id: int | None = None) -> ArticleComment:
    a = get_article(db, article_id)
    task_title = None
    if comment_id is not None:
        c = S._get(db, Comment, int(comment_id), "Комментарий")
        text = text or c.text
        task_id = c.task_id
    if task_id is not None:
        task_title = S.get_task(db, int(task_id)).title
    text = (text or "").strip()
    if not text:
        raise S.ServiceError("Пустой комментарий")
    where = f" из задачи «{task_title}»" if task_title else ""
    with S._act(db, who, "kb.comment", f"Комментарий к статье «{a.title}»{where}"):
        c = ArticleComment(article_id=a.id, author="hermes" if who.actor == "hermes" else "me", text=text[:4000],
                           task_id=int(task_id) if task_id is not None else None, task_title=task_title,
                           comment_id=int(comment_id) if comment_id is not None else None)
        db.add(c)
    return c


def delete_comment(db: Session, who: S.Who, comment_id: int) -> None:
    c = S._get(db, ArticleComment, comment_id, "Комментарий")
    with S._act(db, who, "kb.comment_delete", "Удалил комментарий статьи"):
        db.delete(c)


# ---------- правки Гермеса ----------

def _clean_edits(edits) -> list[dict]:
    if not isinstance(edits, list) or not edits:
        raise S.ServiceError("edits — список замен [{find, replace}]")
    out = []
    for k, e in enumerate(edits):
        if not isinstance(e, dict) or not isinstance(e.get("find"), str) or not e["find"]:
            raise S.ServiceError(f"Замена {k + 1}: нужен find — точный кусок текста статьи")
        out.append({"find": e["find"], "replace": str(e.get("replace") or "")})
    return out


def apply_edits(body: str, edits) -> str:
    out = body
    for e in _clean_edits(edits):
        if e["find"] not in out:
            raise S.ServiceError(f"В статье нет текста «{e['find'][:80]}» — её уже изменили")
        out = out.replace(e["find"], e["replace"], 1)
    return out


def _unmd(s: str) -> str:
    return s.replace("**", "").replace("__", "")


def _trim_pair(a: str, b: str) -> tuple[str, str, str, str]:
    """Общее начало и конец двух строк по границе слов: (prefix, a_mid, b_mid, suffix)."""
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    while i > 0 and not a[i - 1].isspace():
        i -= 1
    j = 0
    while j < min(len(a), len(b)) - i and a[len(a) - 1 - j] == b[len(b) - 1 - j]:
        j += 1
    while j > 0 and a[len(a) - j:][:1].isalnum():
        j -= 1
    return a[:i], a[i:len(a) - j], b[i:len(b) - j], a[len(a) - j:]


def _sentence(body: str, start: int, end: int) -> tuple[int, int]:
    nl, dot = body.rfind("\n", 0, start), body.rfind(". ", 0, start)
    s = max(nl + 1, dot + 2 if dot >= 0 else 0)
    m = re.search(r"(\.\s|\n)", body[end:])
    e = end + m.start() + 1 if m else len(body)
    return s, e


def edit_diff(body: str, edits=None, new_body: str | None = None) -> list[dict]:
    """Куски «было / стало» для карточки: [{before, del, ins, after}]."""
    out = []
    if edits:
        for e in _clean_edits(edits):
            i = body.find(e["find"])
            if i < 0:
                out.append({"before": "", "del": _unmd(e["find"]), "ins": _unmd(e["replace"]), "after": "", "missing": True})
                continue
            pre, d, n, suf = _trim_pair(e["find"], e["replace"])
            s, end = _sentence(body, i, i + len(e["find"]))
            before = re.sub(r"^\s*(\d+[.)]\s+|[-*]\s+|>\s?)", "", body[s:i] + pre)
            out.append({"before": _unmd(before).lstrip(), "del": _unmd(d), "ins": _unmd(n),
                        "after": _unmd(suf + body[i + len(e["find"]):end]).rstrip()})
        return out
    if new_body is not None:
        a, b = body.split(), new_body.split()
        for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
            if tag == "equal":
                continue
            out.append({"before": " ".join(a[max(0, i1 - 6):i1]), "del": _unmd(" ".join(a[i1:i2])),
                        "ins": _unmd(" ".join(b[j1:j2])), "after": " ".join(a[i2:i2 + 6])})
            if len(out) >= 5:
                break
    return out


def update_article(db: Session, who: S.Who, article_id: int, edits=None, body=None, title=None, why: str = "",
                   note: str = "") -> Article:
    """Правка Гермеса: замены edits или новый текст body. Версия подписывается note, иначе why."""
    a = get_article(db, article_id)
    if edits is None and body is None and title is None:
        raise S.ServiceError("Нужны edits [{find, replace}], body или title")
    new_body = apply_edits(a.body, edits) if edits is not None else (_body(body) if body is not None else a.body)
    return save_article(db, who, a.id, title=title, body=new_body, note=(note or why or "")[:300])


def _reflected(body: str, change: dict) -> bool:
    args = change.get("args") or {}
    if isinstance(args.get("body"), str):
        return args["body"].strip() == body.strip()
    try:
        edits = _clean_edits(args.get("edits"))
    except S.ServiceError:
        return False
    return all(e["replace"] in body and (e["find"] not in body or e["find"] in e["replace"]) for e in edits)


def _close_reflected(db: Session, a: Article, group_id: str, proposal_id: int | None) -> None:
    """Правки Гермеса, которые уже есть в тексте, закрываются: «учтено в версии N»."""
    for p in db.scalars(select(Proposal).where(Proposal.article_id == a.id, Proposal.state == "pending")):
        kb = [c for c in p.changes if c["tool"] == "update_article"]
        if not kb:
            continue
        if p.id == proposal_id or all(_reflected(a.body, c) for c in kb):
            p.state, p.decided_at, p.group_id, p.error = "accepted", utcnow(), group_id, None
            p.outcome = f"учтено в версии {a.version}" + (" вашей правкой" if p.id == proposal_id else "")


def proposal_body(db: Session, pid: int) -> dict:
    """«Изменить» у правки Гермеса: текст статьи с его заменами — открыть в редакторе."""
    p = S._get(db, Proposal, pid, "Предложение")
    if p.article_id is None:
        raise S.ServiceError("Это не правка статьи")
    a = get_article(db, p.article_id)
    body = a.body
    for c in p.changes:
        if c["tool"] != "update_article":
            continue
        args = c["args"]
        try:
            body = apply_edits(body, args["edits"]) if args.get("edits") else (args.get("body") or body)
        except S.ServiceError:
            pass
    return {"article_id": a.id, "body": body, "note": next((c["args"].get("why") for c in p.changes
                                                             if isinstance(c["args"].get("why"), str)), "")}


def propose_edit(db: Session, who: S.Who, article_id: int, why: str, edits=None, body=None, title=None,
                 note: str = "", task_id: int | None = None) -> dict:
    """Правка от Гермеса по настройке hermes_kb: propose — карточка «Подтвердить», allow — версия сразу."""
    from . import proposals as P

    a = get_article(db, article_id)
    why = (why or "").strip()
    if not why:
        raise S.ServiceError("why — почему правка нужна (на каких задачах, цифрах это видно)")
    if edits is not None:
        apply_edits(a.body, edits)  # проверить заранее, что куски есть
    args = {k: v for k, v in dict(article_id=a.id, edits=edits, body=body, title=title, why=why, note=note).items()
            if v not in (None, "")}
    if S.get_settings(db)["hermes_kb"] == "allow":
        a = update_article(db, who, **args)
        return {"applied": True, "version": a.version, "article_id": a.id}
    p = P.create(db, f"Правка статьи «{a.title}»", [{"tool": "update_article", "args": args,
                                                  "label": note or why[:120]}], task_id=task_id, source=who.source,
                 article_id=a.id)
    return {"applied": False, "proposal_id": p.id, "state": "ждёт «Подтвердить»"}


# ---------- файлы ----------

_SIG = [(b"\x89PNG\r\n\x1a\n", "png"), (b"\xff\xd8\xff", "jpg"), (b"GIF87a", "gif"), (b"GIF89a", "gif")]


def file_kind(data: bytes) -> str | None:
    for sig, ext in _SIG:
        if data.startswith(sig):
            return ext
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def save_file(folder: Path, data: bytes, name: str = "") -> dict:
    if not data:
        raise S.ServiceError("Пустой файл")
    if len(data) > MAX_FILE:
        raise S.ServiceError("Скриншот больше 10 МБ — уменьшите его или сохраните в JPG")
    ext = file_kind(data)
    if ext is None:
        raise S.ServiceError("Можно только картинки: PNG, JPG, WebP или GIF")
    stem = re.sub(r"[^0-9A-Za-zА-Яа-яЁё_-]+", "-", Path(name or "").stem).strip("-")[:40] or "скриншот"
    fn = f"{datetime.now():%Y%m%d-%H%M%S}-{secrets.token_hex(3)}-{stem}.{ext}"
    folder.mkdir(parents=True, exist_ok=True)
    used = sum(f.stat().st_size for f in folder.iterdir() if f.is_file())
    if used + len(data) > MAX_TOTAL:
        raise S.ServiceError("Место для скриншотов справочника закончилось (2 ГБ) — удалите старые статьи или картинки")
    (folder / fn).write_bytes(data)
    return {"path": f"files/{fn}", "name": fn, "size": len(data), "kind": ext}
