from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db, run_parallel
from app.models import BodyMeasurement, CompletedSet, Exercise, Goal, User, WorkoutSession, utcnow
from app.schemas import GoalIn
from app.security import get_current_user
from app.services import epley
from app.streaks import diary_days, finished_times, get_tz, workout_days

router = APIRouter()

MAX_GOALS = 30


async def _latest_weight(db: AsyncSession, user_id: int) -> float | None:
    row = await db.execute(
        select(BodyMeasurement.weight)
        .where(BodyMeasurement.user_id == user_id, BodyMeasurement.weight.is_not(None))
        .order_by(BodyMeasurement.measured_at.desc(), BodyMeasurement.id.desc())
        .limit(1)
    )
    return row.scalar_one_or_none()


async def _bests(db: AsyncSession, user_id: int, ids: set[int]) -> dict[int, tuple[float, int]]:
    if not ids:
        return {}
    rows = await db.execute(
        select(CompletedSet.exercise_id, func.max(CompletedSet.weight), func.max(CompletedSet.reps))
        .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == "completed",
            CompletedSet.exercise_id.in_(ids),
        )
        .group_by(CompletedSet.exercise_id)
    )
    return {r[0]: (float(r[1] or 0), int(r[2] or 0)) for r in rows}


async def _first_result(db: AsyncSession, user_id: int, exercise_id: int, metric: str) -> float:
    """Лучший подход первой тренировки с упражнением: старт для цели, поставленной без истории."""
    column = CompletedSet.weight if metric == "weight" else CompletedSet.reps
    row = await db.execute(
        select(func.max(column))
        .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == "completed",
            CompletedSet.exercise_id == exercise_id,
        )
        .group_by(WorkoutSession.id, WorkoutSession.finished_at)
        .order_by(WorkoutSession.finished_at, WorkoutSession.id)
        .limit(1)
    )
    return float(row.scalar_one_or_none() or 0)


async def _lift_sets(db: AsyncSession, user_id: int, exercise_id: int) -> list[tuple[float, int]]:
    """Подходы из завершённых тренировок, от старых к новым: (вес, повторы)."""
    rows = await db.execute(
        select(CompletedSet.weight, CompletedSet.reps)
        .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == "completed",
            CompletedSet.exercise_id == exercise_id,
        )
        .order_by(WorkoutSession.finished_at, CompletedSet.id)
    )
    return [(float(w or 0), int(r or 0)) for w, r in rows]


def _best_e1rm(sets: list[tuple[float, int]]) -> float:
    return max((epley(w, r) for w, r in sets), default=0.0)


def _weight_for_reps(g: Goal, item: dict, sets: list[tuple[float, int]]) -> dict:
    """Цель «вес на N раз». Выполнена только настоящим подходом; до этого процент
    растёт по расчётному максимуму, чтобы был виден любой прогресс."""
    start, goal = g.start_value or 0.0, epley(g.target, g.target_reps)
    achieved = any(w >= g.target and r >= g.target_reps for w, r in sets)
    span = goal - start
    progress = 1.0 if achieved else 0.0
    if not achieved and start > 0 and span > 0:
        progress = max(0.0, min(0.99, (_best_e1rm(sets) - start) / span))
    best = max(sets, key=lambda s: epley(*s), default=None)
    item.update(
        achieved=achieved,
        progress=round(progress, 4),
        title=f"{item['exercise_name'] or 'Упражнение'}: {_num(g.target)} кг × {g.target_reps}",
        best=f"{_num(best[0])} кг × {best[1]}" if best else None,
    )
    return item


def _num(x: float) -> float:
    return int(x) if float(x).is_integer() else round(float(x), 1)


def evaluate(g: Goal, weight: float | None, bests: dict[int, tuple[float, int]], month_days: int, ex_name: str | None) -> dict:
    unit = "кг"
    if g.kind == "body_weight":
        start = g.start_value if g.start_value is not None else (weight or g.target)
        cur = weight if weight is not None else start
        span = g.target - start
        if span == 0:
            progress = 1.0 if cur == g.target else 0.0
        else:
            progress = (cur - start) / span
        progress = max(0.0, min(1.0, progress))
        achieved = (cur <= g.target) if span < 0 else (cur >= g.target)
        title = f"Вес {_num(g.target)} кг"
    elif g.kind == "lift":
        w, r = bests.get(g.exercise_id or 0, (0.0, 0))
        cur = w if g.metric == "weight" else float(r)
        unit = "кг" if g.metric == "weight" else "повт."
        # 0% - результат на момент постановки цели, 100% - цель
        start = g.start_value or 0.0
        span = g.target - start
        achieved = cur >= g.target
        progress = 1.0 if achieved else max(0.0, (cur - start) / span) if start > 0 and span > 0 else 0.0
        what = f"{_num(g.target)} кг" if g.metric == "weight" else f"{_num(g.target)} повторов"
        title = f"{ex_name or 'Упражнение'}: {what}"
    else:
        cur = float(month_days)
        unit = "дн."
        progress = max(0.0, min(1.0, cur / g.target))
        achieved = cur >= g.target
        title = f"{_num(g.target)} тренировок в месяц"
    return {
        "id": g.id,
        "kind": g.kind,
        "title": title,
        "exercise_id": g.exercise_id,
        "exercise_name": ex_name,
        "metric": g.metric,
        "target_reps": g.target_reps,
        "best": None,
        "target": _num(g.target),
        "start": _num(g.start_value) if g.start_value is not None else None,
        "current": _num(cur),
        "unit": unit,
        "progress": round(progress, 4),
        "achieved": achieved,
        "achieved_at": (g.achieved_at.isoformat() + "Z") if g.achieved_at else None,
        "deadline": g.deadline.isoformat() if g.deadline else None,
        "created_at": g.created_at.isoformat() + "Z",
    }


@router.get("")
async def list_goals(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    goals = (await db.execute(select(Goal).where(Goal.user_id == user.id).order_by(Goal.id.desc()))).scalars().all()
    if not goals:
        return []
    uid = user.id
    ids = {g.exercise_id for g in goals if g.kind == "lift" and g.exercise_id}
    tz = get_tz(user.timezone)
    today = datetime.now(timezone.utc).astimezone(tz).date()

    weight, bests, finished, days = await run_parallel(
        lambda s: _latest_weight(s, uid),
        lambda s: _bests(s, uid, ids),
        lambda s: finished_times(s, uid),
        lambda s: diary_days(s, uid),
    )
    month_days = sum(1 for d in workout_days(finished, days, tz) if (d.year, d.month) == (today.year, today.month))
    names = {}
    if ids:
        rows = await db.execute(select(Exercise.id, Exercise.name).where(Exercise.id.in_(ids)))
        names = {r[0]: r[1] for r in rows}

    out, changed = [], False
    for g in goals:
        heavy = g.kind == "lift" and g.metric == "weight" and (g.target_reps or 1) > 1
        sets = await _lift_sets(db, uid, g.exercise_id) if heavy and g.exercise_id else []
        if g.kind == "lift" and g.exercise_id and not g.start_value and not heavy:
            first = await _first_result(db, uid, g.exercise_id, g.metric)
            if first > 0:
                g.start_value, changed = first, True
        if heavy and not g.start_value and sets:
            # целей без истории: стартом станет то, что есть при первом просмотре после тренировки
            g.start_value, changed = _best_e1rm(sets), True
        item = evaluate(g, weight, bests, month_days, names.get(g.exercise_id or 0))
        if heavy:
            item = _weight_for_reps(g, item, sets)
        # цель по упражнению держится на записанных подходах: удалили ошибочную запись - снимаем отметку.
        # Вес тела колеблется, поэтому там однажды достигнутая цель остаётся достигнутой.
        if g.kind == "lift" and g.achieved_at and not item["achieved"]:
            g.achieved_at, item["achieved_at"], changed = None, None, True
        if g.kind != "monthly" and item["achieved"] and not g.achieved_at:
            g.achieved_at = utcnow()
            item["achieved_at"] = g.achieved_at.isoformat() + "Z"
            changed = True
        if g.kind != "monthly" and g.achieved_at:
            item["achieved"] = True
        out.append(item)
    if changed:
        await db.commit()
    out.sort(key=lambda x: (x["achieved"], -x["id"]))
    return out


@router.post("", status_code=201)
async def create_goal(body: GoalIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    count = (await db.execute(select(func.count(Goal.id)).where(Goal.user_id == user.id))).scalar_one()
    if count >= MAX_GOALS:
        raise HTTPException(400, "Слишком много целей. Удалите ненужные.")
    tz = get_tz(user.timezone)
    if body.deadline and body.deadline < datetime.now(timezone.utc).astimezone(tz).date() - timedelta(days=1):
        raise HTTPException(400, "Срок уже прошёл")

    start: float | None = None
    exercise_id = None
    if body.kind == "body_weight":
        start = await _latest_weight(db, user.id)
        if start is None:
            raise HTTPException(400, "Сначала запишите свой вес во вкладке «Замеры тела»")
        if start == body.target:
            raise HTTPException(400, "Цель совпадает с текущим весом")
    elif body.kind == "lift":
        ex = await db.get(Exercise, body.exercise_id)
        if not ex or ex.user_id != user.id or ex.is_archived:
            raise HTTPException(404, "Упражнение не найдено")
        exercise_id = ex.id
        w, r = (await _bests(db, user.id, {ex.id})).get(ex.id, (0.0, 0))
        start = w if body.metric == "weight" else float(r)
        if body.metric == "weight" and (body.target_reps or 1) > 1:
            start = _best_e1rm(await _lift_sets(db, user.id, ex.id))

    g = Goal(
        user_id=user.id, kind=body.kind, exercise_id=exercise_id, metric=body.metric if body.kind == "lift" else "weight",
        target=body.target, start_value=start,
        target_reps=body.target_reps if body.kind == "lift" and body.metric == "weight" else None, deadline=body.deadline,
    )
    db.add(g)
    await db.commit()
    return {"id": g.id}


@router.delete("/{goal_id}", status_code=204)
async def delete_goal(goal_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    g = await db.get(Goal, goal_id)
    if not g or g.user_id != user.id:
        raise HTTPException(404, "Цель не найдена")
    await db.delete(g)
    await db.commit()
