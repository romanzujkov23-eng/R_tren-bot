from datetime import date, datetime

from app.routers.recap import recap_year
from tests.test_features import client, login  # noqa: F401


def test_recap_year():
    assert recap_year(date(2026, 12, 1)) == 2026
    assert recap_year(date(2027, 1, 17)) == 2026
    assert recap_year(date(2027, 11, 30)) == 2026


async def test_recap(client):
    h, _ = await login(client, tg_id=9931)
    get = lambda: client.get("/api/recap", headers=h)
    empty = (await get()).json()
    assert empty["empty"] is True and empty["year"] == recap_year(datetime.now().date())

    ex = (await client.post("/api/exercises", json={"name": "Жим года", "muscle_group": "chest"}, headers=h)).json()["id"]
    await client.post("/api/goals", json={"kind": "lift", "target": 80, "exercise_id": ex}, headers=h)

    async def train(weight):
        s = (await client.post("/api/sessions", json={}, headers=h)).json()
        await client.post(f"/api/sessions/{s['id']}/sets", json={"exercise_id": ex, "reps": 5, "weight": weight}, headers=h)
        await client.post(f"/api/sessions/{s['id']}/finish", json={}, headers=h)

    await train(60)
    await train(80)
    # тест идёт в настоящем времени: итоги берутся за тот год, в который попали тренировки
    r = (await get()).json()
    if datetime.now().month != 12:
        assert r["empty"] is True
        return
    assert (r["workouts"], r["sets"], r["volume"], r["records"], r["goals"]) == (2, 2, 700, 1, 1)
    assert sum(r["months"]) == 2 and r["lifts"] == [{"name": "Жим года", "weight": 80, "reps": 5}]
    assert r["groups"] == [{"group": "chest", "sets": 2}] and r["big_day"]["value"] == 400
    assert r["growth"] == [{"name": "Жим года", "from": 60, "to": 80, "unit": "кг"}]


def test_growth_shows_heaviest_weight_for_popular_exercises():
    from types import SimpleNamespace

    from app.routers.recap import yearly_growth

    def ex(name, *sessions):
        return [[SimpleNamespace(name=name, measure="reps", weight=w, reps=r) for w, r in s] for s in sessions]

    result = yearly_growth([
        ex("Жим", [(80, 6)], [(90, 7)], [(105, 1)]),
        ex("Присед", [(100, 5)], [(100, 5)]),
        ex("Подтягивания", [(0, 8)], [(0, 12)]),
        ex("Тяга", [(60, 8)]),
    ])
    assert [(g["name"], g["from"], g["to"]) for g in result] == [
        ("Жим", 80, 105), ("Присед", 100, 100), ("Подтягивания", 8, 12), ("Тяга", 60, 60)]
    assert len(yearly_growth([ex(str(i), [(10, 5)]) for i in range(9)])) == 6
