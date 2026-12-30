"""Текст команды /plan: текущая программа, по строке на упражнение."""
from datetime import datetime, timezone
from html import escape
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.plan import BENCH_ID
from app.models import CompletedSet, User, WorkoutSession

LIMIT = 4000  # в сообщении Telegram не больше 4096 знаков
UNITS = {"seconds": " сек", "minutes": " мин"}


def _num(x: float) -> str:
    return f"{x:g}".replace(".", ",")


async def best_sets(db: AsyncSession, user_id: int) -> dict[int, tuple[float, int]]:
    """Лучший подход каждого упражнения: самый тяжёлый, при равенстве - больше повторов."""
    rows = await db.execute(
        select(CompletedSet.exercise_id, CompletedSet.weight, CompletedSet.reps)
        .join(WorkoutSession, WorkoutSession.id == CompletedSet.session_id)
        .where(WorkoutSession.user_id == user_id, WorkoutSession.status == "completed")
    )
    best: dict[int, tuple[float, int]] = {}
    for exercise_id, weight, reps in rows:
        one = (float(weight or 0), int(reps or 0))
        best[exercise_id] = max(best.get(exercise_id, one), one)
    return best


def _exercise(e: dict, best: dict, current_weight: bool) -> str:
    unit = UNITS.get(e["measure"], "")
    plan = f"{e['sets']}×{e['reps']}{unit}"
    # вес из программы записан когда-то давно и устаревает; актуален только рассчитанный по циклу жима
    if current_weight and e.get("weight"):
        plan += f", {_num(e['weight'])} кг"
    line = f"• {escape(e['name'])}: {plan}"
    top = best.get(e["exercise_id"])
    if top:
        weight, reps = top
        value = f"{_num(weight)}×{reps}" if weight and not unit else f"{reps}{unit or ' повт.'}"
        line += f" | лучший <b>{value}</b>"
    return line


def _date(iso: str, tz: str | None) -> str:
    moment = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    try:
        moment = moment.astimezone(ZoneInfo(tz or "UTC"))
    except (KeyError, ValueError):
        pass
    return moment.strftime("%d.%m")


def plan_messages(plan: dict, best: dict, user: User) -> list[str]:
    prog = plan.get("program")
    if not prog:
        return ["Программа пока не выбрана. Откройте приложение, вкладка «План»."]
    by_key = {d["key"]: d for d in prog["days"] + prog.get("extras", [])}
    blocks = [f"<b>{escape(prog['name'])}</b>\nДней в круге: {len(prog['order'])}, цель в неделю: {user.weekly_goal}"]
    shown: dict[int, int] = {}
    for number, key in enumerate(prog["order"], 1):
        day = by_key[key]
        head = f"<b>{number}. {escape(day['name'])}</b>"
        if key == prog["next_key"]:
            head += " (следующая)"
        if day.get("last_done"):
            head += f", была {_date(day['last_done'], user.timezone)}"
        if day["workout_id"] in shown:
            blocks.append(f"{head}\nСостав как в дне {shown[day['workout_id']]}")
            continue
        shown[day["workout_id"]] = number
        lines = [_exercise(e, best, day["workout_id"] == BENCH_ID) for e in day["exercises"]] or ["Нет упражнений"]
        blocks.append("\n".join([head, *lines]))

    messages = [blocks[0]]
    for block in blocks[1:]:
        if len(messages[-1]) + len(block) + 2 > LIMIT:
            messages.append(block[:LIMIT])
        else:
            messages[-1] += "\n\n" + block
    return messages
