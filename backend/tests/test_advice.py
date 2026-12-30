from app.services import advice_sets, suggest_next
from tests.test_features import client, login  # noqa: F401


def advice(sessions, target=6):
    base, _ = advice_sets(sessions, target)
    s = suggest_next(base, target)
    return s["weight"], s["reps"]


def test_max_attempt_does_not_lower_advice():
    normal = [(90, 6), (90, 6)]
    assert advice([normal, [(80, 6), (105, 1)]]) == (92.5, 6)  # разминка и проходка
    assert advice([normal, [(105, 1)]]) == (92.5, 6)  # только проходка
    assert advice([normal, [(105, 1), (95, 6)]]) == (97.5, 6)  # после проходки рабочие тяжелее
    assert advice([normal, [(80, 6)]]) == (82.5, 6)  # лёгкий день без проходки - от него
    # проходки каждый раз не возвращают совет к лучшему за всё время
    assert advice([[(120, 6)], [(90, 6), (105, 1)], [(85, 6), (105, 1)]]) == (92.5, 6)


async def test_advice_endpoint_and_plan_text(client):
    h, _ = await login(client, tg_id=9941)
    ex = (await client.post("/api/exercises", json={"name": "Жим совет", "muscle_group": "chest"}, headers=h)).json()["id"]

    async def train(*sets):
        s = (await client.post("/api/sessions", json={}, headers=h)).json()
        for w, r in sets:
            await client.post(f"/api/sessions/{s['id']}/sets", json={"exercise_id": ex, "reps": r, "weight": w}, headers=h)
        await client.post(f"/api/sessions/{s['id']}/finish", json={}, headers=h)

    await train((90, 6))
    await train((80, 6), (105, 1))
    r = (await client.get(f"/api/exercises/{ex}/suggestion?target_reps=6", headers=h)).json()
    assert (r["suggested"]["weight"], r["suggested"]["reps"]) == (92.5, 6)
    assert [s["weight"] for s in r["last"]["sets"]] == [80, 105]

    from types import SimpleNamespace
    from app.bot import handlers

    w = (await client.post("/api/workouts", json={"name": "A", "items": [{"exercise_id": ex, "target_weight": 40}]}, headers=h)).json()["id"]
    p = (await client.post("/api/my-programs", json={"name": "P", "workout_ids": [w]}, headers=h)).json()
    await client.post(f"/api/my-programs/{p['id']}/activate", headers=h)
    sent: list[str] = []

    async def answer(text, **_):
        sent.append(text)

    await handlers.cmd_plan(SimpleNamespace(from_user=SimpleNamespace(id=9941), answer=answer))
    assert "Жим совет" in sent[0] and "40 кг" not in sent[0] and "105×1" in sent[0]
