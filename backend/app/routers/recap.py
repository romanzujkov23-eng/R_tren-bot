"""Итоги года: с чего начинали, цифры и достижения."""
from collections import Counter
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import CompletedSet, Exercise, Goal, User, WorkoutSession
from app.routers.goals import list_goals
from app.security import get_current_user
from app.streaks import compute_streak, counts_by_week, diary_days, get_tz, to_local_date, workout_days

router = APIRouter()


def recap_year(today) -> int:
    """В декабре показываем уходящий год, с января по ноябрь - прошлый."""
    return today.year if today.month == 12 else today.year - 1


def yearly_growth(exercises: list[list[list]], limit: int = 6) -> list[dict]:
    """Самые частые упражнения года: с чего начинали и лучший результат.

    Берётся самый большой поднятый вес, в том числе одиночный повтор: 105 на 1 это 105.
    exercises: по упражнению - его тренировки от старых к новым, в каждой список подходов.
    """
    found = []
    for ordered in exercises:
        measure = ordered[0][0].measure or "reps"
        if measure == "minutes":
            continue
        first = ordered[0]
        every = [s for sets in ordered for s in sets]
        weighted = measure == "reps" and max(s.weight or 0 for s in every) > 0
        value = (lambda s: float(s.weight or 0) if (s.reps or 0) > 0 else 0.0) if weighted else (lambda s: float(s.reps or 0))
        start = max(map(value, first))
        best = max(map(value, every))
        if best <= 0:
            continue
        unit = "кг" if weighted else "сек" if measure == "seconds" else "повт."
        often = (len(ordered), len(every))
        found.append((often, {"name": every[0].name, "from": start or best, "to": best, "unit": unit}))
    found.sort(key=lambda item: item[0], reverse=True)
    return [g for _, g in found[:limit]]


@router.get("")
async def year_recap(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    tz = get_tz(user.timezone)
    today = datetime.now(tz).date()
    year = recap_year(today)
    await list_goals(user, db)  # отмечает только что выполненные цели

    rows = (
        await db.execute(
            select(
                WorkoutSession.id, WorkoutSession.finished_at, WorkoutSession.total_sets,
                WorkoutSession.total_volume, WorkoutSession.duration_seconds,
            )
            .where(
                WorkoutSession.user_id == user.id,
                WorkoutSession.status == "completed",
                WorkoutSession.finished_at.is_not(None),
            )
            .order_by(WorkoutSession.finished_at, WorkoutSession.id)
        )
    ).all()
    mine = [r for r in rows if to_local_date(r.finished_at, tz).year == year]
    if not mine:
        return {"year": year, "empty": True}

    ids = {r.id for r in mine}
    sets = (
        await db.execute(
            select(
                CompletedSet.session_id, CompletedSet.exercise_id, CompletedSet.weight, CompletedSet.reps,
                CompletedSet.is_pr, Exercise.name, Exercise.measure, Exercise.muscle_group,
            )
            .join(Exercise, Exercise.id == CompletedSet.exercise_id)
            .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
            .where(WorkoutSession.user_id == user.id, WorkoutSession.status == "completed")
        )
    ).all()
    by_exercise: dict[int, dict[int, list]] = {}
    records = 0
    for s in sets:
        if s.session_id not in ids:
            continue
        records += bool(s.is_pr)
        by_exercise.setdefault(s.exercise_id, {}).setdefault(s.session_id, []).append(s)

    growth = yearly_growth([[sessions[r.id] for r in mine if r.id in sessions] for sessions in by_exercise.values()])

    # чтобы экраны не пустовали, когда роста ещё нет
    top = sorted(
        ({"name": next(iter(v.values()))[0].name, "sets": sum(map(len, v.values()))} for v in by_exercise.values()),
        key=lambda e: -e["sets"],
    )[:3]

    days = {d for d in workout_days([r.finished_at for r in mine], await diary_days(db, user.id), tz) if d.year == year}
    goal = user.weekly_goal or 3
    weekday, times = Counter(to_local_date(r.finished_at, tz).weekday() for r in mine).most_common(1)[0]
    achieved = (await db.execute(select(Goal.achieved_at).where(Goal.user_id == user.id))).scalars().all()
    months = [0] * 12
    for r in mine:
        months[to_local_date(r.finished_at, tz).month - 1] += 1
    lifts, groups = [], Counter()
    for by_session in by_exercise.values():
        every = [s for items in by_session.values() for s in items]
        groups[every[0].muscle_group or "other"] += len(every)
        heavy = [s for s in every if (s.measure or "reps") == "reps" and (s.weight or 0) > 0 and (s.reps or 0) > 0]
        if heavy:
            best = max(heavy, key=lambda s: (s.weight, s.reps))
            lifts.append({"name": best.name, "weight": float(best.weight), "reps": best.reps})
    lifts.sort(key=lambda x: -x["weight"])
    big = max(mine, key=lambda r: r.total_volume or 0)
    # дольше четырёх часов - это забытая и поздно завершённая тренировка
    real = [r for r in mine if 0 < (r.duration_seconds or 0) <= 4 * 3600]
    longest = max(real, key=lambda r: r.duration_seconds, default=None)

    def moment(r, value):
        return {"date": to_local_date(r.finished_at, tz).isoformat(), "value": value} if value else None

    return {
        "year": year,
        "empty": False,
        "months": months,
        "lifts": lifts[:5],
        "groups": [{"group": g, "sets": n} for g, n in groups.most_common(6)],
        "big_day": moment(big, round(float(big.total_volume or 0))),
        "long_day": moment(longest, round(longest.duration_seconds / 60)) if longest else None,
        "first_day": to_local_date(mine[0].finished_at, tz).isoformat(),
        "workouts": len(mine),
        "sets": sum(r.total_sets or 0 for r in mine),
        "volume": round(sum(float(r.total_volume or 0) for r in mine), 1),
        "hours": round(sum(r.duration_seconds or 0 for r in mine) / 3600, 1),
        "growth": growth,
        "top": top,
        "days": len(days),
        "best_streak": compute_streak(counts_by_week(days), goal, today)[1],
        "records": records,
        "weekday": weekday if times > 1 else None,
        "goals": sum(1 for a in achieved if a and a.replace(tzinfo=timezone.utc).astimezone(tz).year == year),
    }
