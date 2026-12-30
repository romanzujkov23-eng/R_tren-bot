from datetime import datetime, timedelta
from types import SimpleNamespace

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.streaks import (
    diary_days, get_tz, streak_from, to_local_date, week_start,
)
from app.anatomy import accumulate, regions_payload
from app.catalog import muscle_split, split_muscles
from app.database import get_db_ro, run_parallel
from app.models import CompletedSet, Exercise, User, Workout, WorkoutSession
from app.muscle_map import (
    build_map, collect_loads, cycle_window, default_targets, exercise_hints, next_workout_muscles, percent_filled,
    with_extras, collect_region_loads, split_expanded,
    program_targets, scale_targets, week_bounds,
)
from app.extras import load_extras, load_order
from app.plan import BENCH_ID, build_plan, load_custom, load_last_done, load_recent, load_workouts, next_workout
from app.security import get_current_user_ro

router = APIRouter()


async def _completed_rows(db: AsyncSession, user_id: int):
    rows = await db.execute(
        select(
            WorkoutSession.id,
            WorkoutSession.name,
            WorkoutSession.finished_at,
            WorkoutSession.duration_seconds,
            WorkoutSession.total_sets,
            WorkoutSession.total_volume,
            WorkoutSession.feeling,
        )
        .where(WorkoutSession.user_id == user_id, WorkoutSession.status == "completed")
        .order_by(WorkoutSession.finished_at.desc())
    )
    return rows.all()


def _summary(rows, streak: dict) -> dict:
    return {
        "total_workouts": len(rows),
        "total_volume": round(sum(float(r.total_volume or 0) for r in rows), 1),
        "total_sets": int(sum(r.total_sets or 0 for r in rows)),
        "total_minutes": int(sum(r.duration_seconds or 0 for r in rows)) // 60,
        "workouts_this_week": streak["this_week"],
    }


async def compute_summary(db: AsyncSession, user: User) -> dict:
    rows, days = await run_parallel(lambda s: _completed_rows(s, user.id), lambda s: diary_days(s, user.id))
    return _summary(rows, streak_from([r.finished_at for r in rows], days, user))


async def compute_records(db: AsyncSession, user_id: int, limit: int | None = None) -> list[dict]:
    rows = await db.execute(
        select(
            Exercise.id,
            Exercise.name,
            Exercise.muscle_group,
            Exercise.measure,
            func.max(CompletedSet.weight),
            func.max(CompletedSet.est_1rm),
            func.max(CompletedSet.reps),
        )
        .join(CompletedSet, CompletedSet.exercise_id == Exercise.id)
        .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
        .where(WorkoutSession.user_id == user_id, WorkoutSession.status == "completed")
        .group_by(Exercise.id, Exercise.name, Exercise.muscle_group, Exercise.measure)
        .order_by(func.max(CompletedSet.est_1rm).desc(), func.max(CompletedSet.reps).desc())
    )
    result = [
        {
            "exercise_id": r[0],
            "name": r[1],
            "muscle_group": r[2],
            "measure": r[3] or "reps",
            "best_weight": float(r[4] or 0),
            "best_1rm": float(r[5] or 0),
            "best_reps": int(r[6] or 0),
        }
        for r in rows
    ]
    return result[:limit] if limit else result


@router.get("/dashboard")
async def dashboard(user: User = Depends(get_current_user_ro)):
    uid = user.id

    async def active(db):
        return (
            await db.execute(
                select(WorkoutSession.id, WorkoutSession.name, WorkoutSession.total_sets).where(
                    WorkoutSession.user_id == uid, WorkoutSession.status == "active"
                )
            )
        ).first()

    rows, act, days, workouts, last_done, custom, recent, extras, order = await run_parallel(
        lambda s: _completed_rows(s, uid),
        active,
        lambda s: diary_days(s, uid),
        lambda s: load_workouts(s, uid),
        lambda s: load_last_done(s, uid),
        lambda s: load_custom(s, uid, user.active_program),
        lambda s: load_recent(s, uid),
        lambda s: load_extras(s, user),
        lambda s: load_order(s, user),
    )
    streak = streak_from([r.finished_at for r in rows], days, user)
    plan = build_plan(user.active_program, workouts, last_done, custom, recent, extras, order)
    return {
        "week": week_summary(rows, days, get_tz(user.timezone)),
        "summary": _summary(rows, streak),
        "streak": streak,
        "next_workout": next_workout(plan),
        "recent": [
            {
                "id": r.id,
                "name": r.name,
                "finished_at": r.finished_at,
                "duration_seconds": r.duration_seconds,
                "total_sets": r.total_sets,
                "total_volume": r.total_volume,
                "feeling": r.feeling,
            }
            for r in rows[:5]
        ],
        "active": {"id": act[0], "name": act[1], "total_sets": act[2]} if act else None,
    }


def week_summary(rows, mark_days, tz, today=None) -> dict:
    """Текущая календарная неделя (пн-вс): дни с тренировками, подходы и тоннаж."""
    today = today or datetime.now(tz).date()
    start = week_start(today)
    mine = [r for r in rows if r.finished_at and week_start(to_local_date(r.finished_at, tz)) == start]
    days = {to_local_date(r.finished_at, tz).weekday() for r in mine}
    days |= {d.weekday() for d in mark_days if week_start(d) == start}
    return {
        "today": today.weekday(),
        "days": sorted(days),
        "sets": sum(r.total_sets or 0 for r in mine),
        "volume": round(sum(r.total_volume or 0 for r in mine), 1),
    }


PERIODS = (1, 3, 6, 13)
DEFAULT_PERIOD = 1
DAILY_BUCKETS_UP_TO = 3
ASSIST_WEIGHT = 0.5


@router.get("/overview")
async def overview(weeks: int = Query(DEFAULT_PERIOD), user: User = Depends(get_current_user_ro)):
    if weeks not in PERIODS:
        weeks = DEFAULT_PERIOD
    tz = get_tz(user.timezone)
    today = datetime.now(tz).date()
    days = weeks * 7
    start = today - timedelta(days=days - 1)
    prev_start = start - timedelta(days=days)
    lo = datetime.combine(prev_start - timedelta(days=1), datetime.min.time())
    uid = user.id

    async def sessions(db):
        rows = await db.execute(
            select(
                WorkoutSession.finished_at, WorkoutSession.duration_seconds,
                WorkoutSession.total_sets, WorkoutSession.total_volume,
            ).where(
                WorkoutSession.user_id == uid, WorkoutSession.status == "completed",
                WorkoutSession.finished_at >= lo,
            )
        )
        return rows.all()

    async def sets(db):
        rows = await db.execute(
            select(
                CompletedSet.session_id, CompletedSet.exercise_id, CompletedSet.weight, CompletedSet.reps,
                CompletedSet.est_1rm, WorkoutSession.finished_at, Exercise.name, Exercise.muscle_group,
                Exercise.measure, Exercise.primary_muscles, Exercise.secondary_muscles,
            )
            .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
            .join(Exercise, Exercise.id == CompletedSet.exercise_id)
            .where(
                WorkoutSession.user_id == uid, WorkoutSession.status == "completed",
                WorkoutSession.finished_at >= datetime.combine(start - timedelta(days=1), datetime.min.time()),
            )
        )
        return rows.all()

    sess, sett, marked = await run_parallel(sessions, sets, lambda s: diary_days(s, uid))

    def agg(rows):
        n = len(rows)
        minutes = sum((r.duration_seconds or 0) for r in rows) / 60
        return {
            "workouts": n,
            "volume": sum(float(r.total_volume or 0) for r in rows),
            "sets": sum(int(r.total_sets or 0) for r in rows),
            "minutes": minutes,
            "avg_minutes": minutes / n if n else 0,
            "per_week": n / weeks,
        }

    daily = weeks <= DAILY_BUCKETS_UP_TO
    n_buckets = days if daily else weeks
    step = 1 if daily else 7
    buckets = [
        {"label": (start + timedelta(days=i * step)).strftime("%d.%m"), "workouts": 0, "volume": 0.0, "sets": 0}
        for i in range(n_buckets)
    ]

    cur_rows, prev_rows = [], []
    for r in sess:
        d = to_local_date(r.finished_at, tz)
        if d >= start:
            cur_rows.append(r)
            idx = (d - start).days // step
            if 0 <= idx < n_buckets:
                b = buckets[idx]
                b["workouts"] += 1
                b["volume"] += float(r.total_volume or 0)
                b["sets"] += int(r.total_sets or 0)
        elif d >= prev_start:
            prev_rows.append(r)
    cur, prev = agg(cur_rows), agg(prev_rows)

    per_ex: dict[int, dict] = {}
    muscle_src: dict[int, list] = {}
    for r in sett:
        d = to_local_date(r.finished_at, tz)
        if d < start:
            continue
        if r.muscle_group != "cardio":
            src = muscle_src.setdefault(
                r.exercise_id,
                [r.name, r.muscle_group, 0, d, split_muscles(r.primary_muscles), split_muscles(r.secondary_muscles)],
            )
            src[2] += 1
            src[3] = max(src[3], d)
        ex = per_ex.setdefault(
            r.exercise_id, {"name": r.name, "measure": r.measure or "reps", "sessions": {}, "best": None}
        )
        e1rm, weight, reps = float(r.est_1rm or 0), float(r.weight or 0), int(r.reps or 0)
        # по тренировке: лучший расчётный максимум и больше всего повторов
        got = ex["sessions"].setdefault(r.session_id, [r.finished_at, 0.0, 0])
        got[1], got[2] = max(got[1], e1rm), max(got[2], reps)
        key = (e1rm, weight, reps)
        if ex["best"] is None or key > ex["best"][0]:
            ex["best"] = (key, r.finished_at)

    muscle_stats: dict[str, dict] = {}
    for name, group, count, last, own_primary, own_secondary in muscle_src.values():
        primary, secondary = muscle_split(name, group, own_primary, own_secondary)
        for m in primary:
            st = muscle_stats.setdefault(m, {"sets": 0, "assist": 0, "last": last})
            st["sets"] += count
            st["last"] = max(st["last"], last)
        for m in secondary:
            if m not in primary:
                st = muscle_stats.setdefault(m, {"sets": 0, "assist": 0, "last": last})
                st["assist"] += count
                st["last"] = max(st["last"], last)

    region_loads = accumulate(
        (name, *split_expanded(name, group, own_p, own_s), count)
        for name, group, count, _, own_p, own_s in muscle_src.values()
    )
    loads = {m: v["sets"] + ASSIST_WEIGHT * v["assist"] for m, v in muscle_stats.items()}
    total_load = sum(loads.values()) or 1
    muscles = [
        {
            "name": m,
            "sets": muscle_stats[m]["sets"],
            "assist": muscle_stats[m]["assist"],
            "load": round(load, 1),
            "share": round(load / total_load, 3),
            "last_days": (today - muscle_stats[m]["last"]).days,
        }
        for m, load in sorted(loads.items(), key=lambda kv: (-kv[1], kv[0]))
    ]
    exercises = []
    for ex_id, ex in per_ex.items():
        ordered = sorted(ex["sessions"].values(), key=lambda v: v[0])
        (e1, w, reps), best_dt = ex["best"][0], ex["best"][1]
        timed = ex["measure"] != "reps"
        # подтягивания, отжимания и всё, что делалось без веса, растёт повторами
        by_reps = timed or any(v[1] == 0 for v in ordered)
        scores = [float(v[2] if by_reps else v[1]) for v in ordered]
        # одна лёгкая тренировка в конце - ещё не спад: берём лучшую из двух последних
        recent = max(scores[-2:]) if len(scores) >= 3 else scores[-1]
        exercises.append({
            "exercise_id": ex_id,
            "name": ex["name"],
            "measure": ex["measure"],
            "sessions": len(ordered),
            "best_weight": w,
            "best_reps": reps,
            "best_1rm": 0 if timed else e1,
            "first_1rm": scores[0],
            "last_1rm": recent,
            "delta_1rm": round(recent - scores[0], 1) if len(scores) > 1 else None,
            "unit": ("сек" if ex["measure"] == "seconds" else "мин" if ex["measure"] == "minutes" else "повт." if by_reps else "кг"),
            "best_date": best_dt.isoformat() + "Z",
        })
    exercises.sort(key=lambda e: (-e["sessions"], -e["best_1rm"], e["name"]))

    def pair(key, digits=1):
        return {"value": round(cur[key], digits), "prev": round(prev[key], digits)}

    return {
        "weeks": weeks,
        "bucket": "day" if daily else "week",
        "kpi": {
            "workouts": pair("workouts", 0), "volume": pair("volume"), "sets": pair("sets", 0),
            "minutes": pair("minutes", 0), "avg_minutes": pair("avg_minutes", 0), "per_week": pair("per_week"),
        },
        "weekly": [
            {
                "week": b["label"], "workouts": b["workouts"], "volume": round(b["volume"], 1), "sets": b["sets"],
                # был ли это тренировочный день: записанная тренировка или отметка в календаре
                "trained": b["workouts"] > 0 or (daily and start + timedelta(days=i) in marked),
            }
            for i, b in enumerate(buckets)
        ],
        "muscles": muscles,
        "regions": regions_payload(region_loads),
        "exercises": exercises[:15],
    }


@router.get("/records")
async def records(user: User = Depends(get_current_user_ro), db: AsyncSession = Depends(get_db_ro)):
    return await compute_records(db, user.id)


@router.get("/progress/{exercise_id}")
async def progress(
    exercise_id: int, user: User = Depends(get_current_user_ro), db: AsyncSession = Depends(get_db_ro)
):
    ex = await db.get(Exercise, exercise_id)
    if not ex or ex.user_id != user.id:
        raise HTTPException(404, "Упражнение не найдено")
    rows = await db.execute(
        select(
            WorkoutSession.id,
            WorkoutSession.finished_at,
            func.max(CompletedSet.weight),
            func.max(CompletedSet.est_1rm),
            func.sum(CompletedSet.volume),
            func.max(CompletedSet.reps),
        )
        .join(CompletedSet, CompletedSet.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user.id,
            WorkoutSession.status == "completed",
            CompletedSet.exercise_id == exercise_id,
        )
        .group_by(WorkoutSession.id, WorkoutSession.finished_at)
        .order_by(WorkoutSession.finished_at)
    )
    tz = get_tz(user.timezone)
    return {
        "exercise": {"id": ex.id, "name": ex.name, "measure": ex.measure or "reps"},
        "points": [
            {
                "date": to_local_date(r[1], tz).strftime("%d.%m"),
                "max_weight": float(r[2] or 0),
                "est_1rm": float(r[3] or 0),
                "volume": round(float(r[4] or 0), 1),
                "max_reps": int(r[5] or 0),
            }
            for r in rows
        ],
    }


def _bench_workout(day: dict) -> SimpleNamespace:
    """День жима в виде тренировки, чтобы он входил в цели карты мышц наравне с остальными."""
    items = [
        SimpleNamespace(
            target_sets=e["sets"],
            exercise=SimpleNamespace(
                name=e["name"], muscle_group=e["muscle_group"], primary=e["primary"], secondary=e["secondary"]
            ),
        )
        for e in day["exercises"]
    ]
    return SimpleNamespace(id=BENCH_ID, name=day["name"], items=items)


@router.get("/muscle-map")
async def muscle_map(scope: str = Query("week"), user: User = Depends(get_current_user_ro)):
    tz = get_tz(user.timezone)
    today = datetime.now(tz).date()
    uid = user.id
    workouts, last_done, custom, recent, program_sessions, extras, order = await run_parallel(
        lambda s: load_workouts(s, uid),
        lambda s: load_last_done(s, uid),
        lambda s: load_custom(s, uid, user.active_program),
        lambda s: load_recent(s, uid),
        lambda s: _program_sessions(s, uid),
        lambda s: load_extras(s, user),
        lambda s: load_order(s, user),
    )
    plan = build_plan(user.active_program, workouts, last_done, custom, recent, extras, order)
    prog = plan["program"]
    by_id: dict[int, Workout] = {w.id: w for w in workouts}
    cycle: list[Workout] = []
    if prog:
        bench = next((d for d in prog["extras"] if d["workout_id"] == BENCH_ID), None)
        if bench:
            by_id[BENCH_ID] = _bench_workout(bench)
        cycle = [by_id[i] for i in prog["ring"] if i in by_id]
    cycle_available = bool(cycle)
    if scope != "cycle" or not cycle_available:
        scope = "week"

    base = program_targets(cycle) if cycle else {}
    nxt_w = by_id.get(prog["next_workout_id"]) if prog else None
    local = lambda dt: to_local_date(dt, tz)
    result: dict = {
        "scope": scope,
        "cycle_available": cycle_available,
        "program_name": prog["name"] if prog else None,
        "source": "program" if base else "default",
    }

    if scope == "week":
        week_start, week_end = week_bounds(today)
        prev_start = week_start - timedelta(days=7)
        factor = min(1.0, (user.weekly_goal or 3) / max(len(cycle), 1))
        targets = scale_targets(base, factor) if base else default_targets()
        rows = await _set_rows(user, datetime.combine(prev_start - timedelta(days=1), datetime.min.time()))
        in_window = lambda f: f if local(f) >= week_start else None
        cur = collect_loads(rows, in_window)
        prev = collect_loads(rows, lambda f: f if prev_start <= local(f) < week_start else None)
        result.update({
            "start": week_start.isoformat(),
            "end": week_end.isoformat(),
            "days_left": (week_end - today).days,
            "prev_percent": percent_filled(prev, with_extras(targets, prev)[0]),
            "cycle": None,
        })
    else:
        ring = prog["ring"]
        history = [
            (BENCH_ID if (pid or "").startswith("b:") else wid, fin) for wid, pid, fin in program_sessions
        ]
        start_dt, done, completed = cycle_window(ring, history)
        targets = base
        rows = await _set_rows(user, start_dt) if start_dt else []
        in_window = lambda f: f if start_dt and f >= start_dt else None
        cur = collect_loads(rows, in_window)
        result.update({
            "start": local(start_dt).isoformat() if start_dt else None,
            "end": None,
            "days_left": None,
            "prev_percent": None,
            "cycle": {"done": done, "total": len(ring), "completed": completed},
        })

    targets, extras = with_extras(targets, cur)
    muscles = build_map(cur, targets, exercise_hints(cycle), today, local, extras)
    goal = [m for m in muscles if m["progress"] is not None]
    result.update({
        "percent": percent_filled(cur, targets),
        "filled": sum(1 for m in goal if m["progress"] >= 1),
        "total": len(goal),
        "muscles": muscles,
        "regions": regions_payload(collect_region_loads(rows, in_window)),
        "next_workout": next_workout_muscles(nxt_w, muscles),
    })
    return result


async def _program_sessions(db: AsyncSession, uid: int):
    rows = await db.execute(
        select(WorkoutSession.workout_id, Workout.program_id, WorkoutSession.finished_at)
        .join(Workout, Workout.id == WorkoutSession.workout_id)
        .where(
            WorkoutSession.user_id == uid,
            WorkoutSession.status == "completed",
            WorkoutSession.finished_at.is_not(None),
        )
    )
    return rows.all()


async def _set_rows(user: User, lo: datetime):
    async def fetch(db: AsyncSession):
        rows = await db.execute(
            select(
                WorkoutSession.finished_at, Exercise.name, Exercise.muscle_group,
                Exercise.primary_muscles, Exercise.secondary_muscles,
            )
            .select_from(CompletedSet)
            .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
            .join(Exercise, Exercise.id == CompletedSet.exercise_id)
            .where(
                WorkoutSession.user_id == user.id,
                WorkoutSession.status == "completed",
                WorkoutSession.finished_at >= lo,
                Exercise.muscle_group != "cardio",
            )
        )
        return rows.all()

    return (await run_parallel(fetch))[0]
