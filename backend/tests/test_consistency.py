from types import SimpleNamespace

from app.bot import handlers
from tests.test_features import client, login  # noqa: F401


async def test_consistency_fixes(client):
    h, _ = await login(client, tg_id=9961)
    get = lambda u: client.get(u, headers=h)

    async def ex(name):
        return (await client.post("/api/exercises", json={"name": name, "muscle_group": "back"}, headers=h)).json()["id"]

    bar, pull = await ex("Жим сверка"), await ex("Подтягивания сверка")

    async def train(*sets):
        s = (await client.post("/api/sessions", json={}, headers=h)).json()
        for e, w, r in sets:
            await client.post(f"/api/sessions/{s['id']}/sets", json={"exercise_id": e, "reps": r, "weight": w}, headers=h)
        await client.post(f"/api/sessions/{s['id']}/finish", json={}, headers=h)
        return s["id"]

    await train((bar, 90, 6), (pull, 0, 5))
    await train((bar, 80, 6), (bar, 105, 1), (pull, 0, 8))
    await train((bar, 90, 6), (pull, 0, 12))
    await train((bar, 70, 6), (pull, 0, 6))  # лёгкий день в конце

    rows = {e["name"]: e for e in (await get("/api/statistics/overview?weeks=6")).json()["exercises"]}
    assert rows["Подтягивания сверка"]["delta_1rm"] == 7 and rows["Подтягивания сверка"]["unit"] == "повт."
    assert rows["Жим сверка"]["delta_1rm"] == 0  # 90x6 -> лучшая из двух последних тоже 90x6

    # сравнение идёт с рабочими подходами, а не с проходкой
    r = (await get(f"/api/exercises/{bar}/suggestion?target_reps=6")).json()
    assert r["working"] == [{"weight": 70, "reps": 6}]

    sent: list[str] = []

    async def answer(text, **_):
        sent.append(text)

    await handlers.cmd_records(SimpleNamespace(from_user=SimpleNamespace(id=9961), answer=answer))
    assert "12 повт." in sent[-1] and "0 кг (" not in sent[-1].replace("70 кг", "").replace("90 кг", "")

    # удаление ошибочной записи снимает «выполнено»
    await client.post("/api/goals", json={"kind": "lift", "target": 500, "exercise_id": bar}, headers=h)
    typo = await train((bar, 900, 1))
    assert (await get("/api/goals")).json()[0]["achieved"] is True
    await client.delete(f"/api/sessions/{typo}", headers=h)
    goal = (await get("/api/goals")).json()[0]
    assert goal["achieved"] is False and goal["achieved_at"] is None

    assert (await get("/api/statistics/overview?weeks=1")).json()["weekly"][-1]["trained"] is True
