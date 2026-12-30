from tests.test_features import client, login  # noqa: F401


async def test_lift_goal_starts_from_zero(client):
    h, _ = await login(client, tg_id=9901)
    ex = (await client.post("/api/exercises", json={"name": "Жим старт", "muscle_group": "chest"}, headers=h)).json()["id"]
    w = (await client.post("/api/workouts", json={"name": "A", "items": [{"exercise_id": ex}]}, headers=h)).json()["id"]

    async def lift(weight):
        s = (await client.post("/api/sessions", json={"workout_id": w}, headers=h)).json()
        await client.post(f"/api/sessions/{s['id']}/sets", json={"exercise_id": ex, "reps": 1, "weight": weight}, headers=h)
        await client.post(f"/api/sessions/{s['id']}/finish", json={}, headers=h)

    async def progress():
        return [g["progress"] for g in (await client.get("/api/goals", headers=h)).json()]

    goal = {"kind": "lift", "target": 100, "exercise_id": ex}
    await client.post("/api/goals", json=goal, headers=h)  # истории ещё нет
    await lift(80)
    assert await progress() == [0]
    await client.post("/api/goals", json=goal, headers=h)  # уже есть 80 кг
    assert await progress() == [0, 0]
    await lift(90)
    assert await progress() == [0.5, 0.5]
    await lift(100)
    assert await progress() == [1, 1]


async def test_goal_weight_for_reps(client):
    h, _ = await login(client, tg_id=9902)
    ex = (await client.post("/api/exercises", json={"name": "Жим на раз", "muscle_group": "chest"}, headers=h)).json()["id"]

    async def lift(weight, reps):
        s = (await client.post("/api/sessions", json={}, headers=h)).json()
        await client.post(f"/api/sessions/{s['id']}/sets", json={"exercise_id": ex, "reps": reps, "weight": weight}, headers=h)
        await client.post(f"/api/sessions/{s['id']}/finish", json={}, headers=h)

    async def goal():
        return (await client.get("/api/goals", headers=h)).json()[0]

    await lift(80, 5)
    r = await client.post("/api/goals", json={"kind": "lift", "target": 100, "target_reps": 5, "exercise_id": ex}, headers=h)
    assert r.status_code == 201 and (await goal())["progress"] == 0
    await lift(110, 1)  # тяжелее, но не 5 раз: цель не выполнена
    g = await goal()
    assert not g["achieved"] and 0 < g["progress"] < 1
    await lift(100, 5)
    assert (await goal())["achieved"]
