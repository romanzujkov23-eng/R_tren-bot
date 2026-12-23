from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog import (
    CATALOG, CATALOG_BY_NAME, LEGACY_DAYS, PROGRAMS, PROGRAMS_BY_ID, QUICK_GROUPS, catalog_workouts, measure_for, norm,
)
from app.database import get_db
from app.models import CustomProgram, CustomProgramDay, ProgramExtra, User, Workout, WorkoutExercise
from app.services import ensure_exercises
from app.security import get_current_user, get_current_user_ro

router = APIRouter()


@router.get("/catalog")
async def get_catalog(response: Response, _: User = Depends(get_current_user_ro)):
    response.headers["Cache-Control"] = "private, max-age=3600"
    return CATALOG


@router.get("/programs")
async def get_programs(response: Response, _: User = Depends(get_current_user_ro)):
    response.headers["Cache-Control"] = "private, max-age=3600"
    return [
        {
            "id": p["id"],
            "name": p["name"],
            "level": p["level"],
            "goal": p["goal"],
            "per_week": p["per_week"],
            "equipment": p["equipment"],
            "description": p["description"],
            "days": [
                {
                    "name": name,
                    "items": [
                        {
                            "name": n, "sets": s, "reps": r, "muscles": CATALOG_BY_NAME[n.lower()]["muscles"],
                            "measure": measure_for(n),
                        }
                        for n, s, r in items
                    ],
                }
                for name, items in p["days"]
            ],
        }
        for p in PROGRAMS
    ]


@router.get("/quick-workouts")
async def get_quick_workouts(response: Response, _: User = Depends(get_current_user_ro)):
    response.headers["Cache-Control"] = "private, max-age=3600"
    program_groups = [f"Из программы: {p['name']}" for p in PROGRAMS]
    return {
        "groups": [*QUICK_GROUPS, *program_groups],
        "items": [
            {
                "id": w["id"],
                "group": w["group"],
                "name": w["name"],
                "description": w["description"],
                "exercises": [
                    {"name": n, "sets": s, "reps": r, "measure": measure_for(n)} for n, s, r in w["items"]
                ],
            }
            for w in catalog_workouts()
        ],
    }


def _is_customized(w: Workout) -> bool:
    prog = PROGRAMS_BY_ID.get(w.program_id or "")
    if not prog or w.day_index is None or w.day_index >= len(prog["days"]):
        return True
    actual = [(norm(i.exercise.name), i.target_sets, i.target_reps) for i in w.items]
    if any(i.target_weight is not None for i in w.items):
        return True
    variants = [prog["days"][w.day_index][1]]
    legacy = LEGACY_DAYS.get((w.program_id, w.day_index))
    if legacy:
        variants.append(legacy)
    return all(actual != [(norm(n), sets, reps) for n, sets, reps in v] for v in variants)


async def release_program_workouts(db: AsyncSession, user: User, stale_ids: set[str]) -> int:
    """Убирает дни программы. Сами записи не удаляются, а откладываются ("p:<программа>"):
    при возврате к программе сохраняются история, отметки «выполнялась» и порядок дней.
    Изменённый день дополнительно копируется в «Свои тренировки»."""
    mine = (await db.execute(select(Workout).where(Workout.user_id == user.id))).scalars().all()
    in_custom = select(CustomProgramDay.workout_id).join(CustomProgram).where(CustomProgram.user_id == user.id)
    used = set((await db.execute(in_custom)).scalars().all())
    used |= set((await db.execute(select(ProgramExtra.workout_id).where(ProgramExtra.user_id == user.id))).scalars().all())
    kept = 0
    for w in mine:
        if w.program_id not in stale_ids:
            continue
        src = PROGRAMS_BY_ID.get(w.program_id)
        customized = _is_customized(w)
        note = f"Из программы «{src['name']}»" if src else None
        restorable = src is not None and w.day_index is not None and w.day_index < len(src["days"])
        if w.id in used or (customized and not restorable):
            # на тренировку ссылается своя программа (или вернуть её некуда): остаётся своей под тем же id
            w.description, w.program_id, w.day_index = note, None, None
            kept += customized
        elif restorable:
            if customized:
                copy = Workout(user_id=user.id, name=w.name, description=note)
                copy.items = [
                    WorkoutExercise(
                        exercise_id=i.exercise_id, order_index=i.order_index, target_sets=i.target_sets,
                        target_reps=i.target_reps, target_weight=i.target_weight, note=i.note,
                        sets_plan_json=i.sets_plan_json,
                    )
                    for i in w.items
                ]
                db.add(copy)
                kept += 1
            w.program_id = f"p:{w.program_id}"
        else:
            await db.delete(w)
    await db.flush()
    return kept


@router.post("/programs/{program_id}/activate")
async def activate_program(
    program_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    prog = PROGRAMS_BY_ID.get(program_id)
    if not prog:
        raise HTTPException(404, "Программа не найдена")

    kept = await release_program_workouts(db, user, {x for x in (user.active_program, program_id) if x})

    exercises = await ensure_exercises(db, user, [n for _, items in prog["days"] for n, _, _ in items])
    found = await db.execute(
        select(Workout).where(Workout.user_id == user.id, Workout.program_id == f"p:{program_id}").order_by(Workout.id)
    )
    parked = {w.day_index: w for w in found.scalars().all()}
    for day_index, (day_name, items) in enumerate(prog["days"]):
        rows = []
        for idx, (name, sets, reps) in enumerate(items):
            ex = exercises[norm(name)]
            rows.append(WorkoutExercise(exercise_id=ex.id, order_index=idx, target_sets=sets, target_reps=reps))
        w = parked.get(day_index)
        if w is None:
            w = Workout(user_id=user.id)
            db.add(w)
        else:
            w.items.clear()
            await db.flush()
        w.name, w.description = day_name, prog["name"]
        w.program_id, w.day_index = program_id, day_index
        w.items.extend(rows)
    user.active_program = program_id
    await db.commit()
    return {"created": len(prog["days"]), "kept": kept}
