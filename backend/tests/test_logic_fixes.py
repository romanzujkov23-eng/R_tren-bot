from app.services import suggest_next
from tests.test_features import client, login, _finish_day  # noqa: F401


async def _plan(client, h):
    return (await client.get("/api/plan", headers=h)).json()


async def _workouts(client, h, names):
    ex = next(e for e in (await client.get("/api/exercises", headers=h)).json() if e["name"] == "Жим штанги лёжа")
    return [
        (await client.post("/api/workouts", json={"name": n, "items": [{"exercise_id": ex["id"]}]}, headers=h)).json()["id"]
        for n in names
    ]


async def _custom(client, h, ids, activate=True):
    p = (await client.post("/api/my-programs", json={"name": "P", "workout_ids": ids}, headers=h)).json()
    if activate:
        await client.post(f"/api/my-programs/{p['id']}/activate", headers=h)
    return p["id"]


async def test_switching_back_keeps_history_and_order(client):
    h, _ = await login(client, tg_id=9701)
    await client.post("/api/programs/fullbody/activate", headers=h)
    await client.post("/api/extras", json={"kind": "cardio", "exercise": "Бег (минуты)"}, headers=h)
    p = (await _plan(client, h))["program"]
    order = [p["order"][0], p["order"][-1], *p["order"][1:-1]]
    await client.put("/api/plan/order", json={"order": order}, headers=h)
    await _finish_day(client, h, p["days"][0], 1)
    await client.post("/api/programs/ppl/activate", headers=h)
    assert [d["name"] for d in (await _plan(client, h))["own"]] == ["Кардио: Бег"]  # дни программы отложены
    await client.post("/api/programs/fullbody/activate", headers=h)
    back = (await _plan(client, h))["program"]
    assert back["order"] == order and back["days"][0]["last_done"]


async def test_custom_program_made_of_catalog_days_keeps_them(client):
    h, _ = await login(client, tg_id=9702)
    await client.post("/api/programs/fullbody/activate", headers=h)
    ids = [d["workout_id"] for d in (await _plan(client, h))["program"]["days"]]
    await _custom(client, h, ids)
    assert [d["workout_id"] for d in (await _plan(client, h))["program"]["days"]] == ids


async def test_repeated_days_and_editor_order(client):
    h, _ = await login(client, tg_id=9703)
    a, b, c = await _workouts(client, h, "ABC")
    pid = await _custom(client, h, [a, b, a, c])
    names = lambda p: [x["name"] for x in p["cycle"]]
    p = (await _plan(client, h))["program"]
    keys = p["order"]
    assert len(keys) == len(set(keys)) == 4 and p["next_key"] == keys[0]
    r = await client.put("/api/plan/order", json={"order": [keys[1], keys[0], *keys[2:]]}, headers=h)
    assert r.status_code == 200
    assert names((await _plan(client, h))["program"]) == ["B", "A", "A", "C"]
    await client.put(f"/api/my-programs/{pid}", json={"name": "P", "workout_ids": [c, b, a]}, headers=h)
    assert names((await _plan(client, h))["program"]) == ["C", "B", "A"]


async def test_extra_from_another_custom_program(client):
    h, _ = await login(client, tg_id=9704)
    a, d = await _workouts(client, h, "AD")
    await _custom(client, h, [d], activate=False)
    await _custom(client, h, [a])
    r = await client.post("/api/extras", json={"kind": "workout", "workout_id": d}, headers=h)
    assert r.status_code == 201


async def test_open_session_and_records(client):
    h, _ = await login(client, tg_id=9705)
    a, b = await _workouts(client, h, "AB")
    s = (await client.post("/api/sessions", json={"workout_id": a}, headers=h)).json()
    assert (await client.post("/api/sessions", json={"workout_id": b}, headers=h)).status_code == 409
    assert (await client.post("/api/sessions", json={"workout_id": a}, headers=h)).json()["id"] == s["id"]
    ex = s["plan"][0]["exercise_id"]
    await client.post(f"/api/sessions/{s['id']}/sets", json={"exercise_id": ex, "reps": 1, "weight": 999}, headers=h)
    assert (await client.get("/api/statistics/records", headers=h)).json() == []


def test_advice_ignores_max_attempts():
    assert suggest_next([(70, 10), (100, 1)], 10)["weight"] == 72.5
    assert suggest_next([(100, 1)], 10) | {"reason": ""} == {"weight": 75.0, "reps": 10, "reason": ""}


async def test_bench_day_needs_half_of_sets_and_counts_in_muscle_map(client):
    h, _ = await login(client, tg_id=9706)
    await client.post("/api/programs/fullbody/activate", headers=h)
    cyc = lambda: client.get("/api/statistics/muscle-map?scope=cycle", headers=h)
    chest = lambda r: next(m["target"] for m in r["muscles"] if m["name"] == "Грудные")
    before = (await cyc()).json()
    body = {"best_weight": 100, "best_reps": 1, "work_weight": 80, "work_reps": 8, "days_per_week": 3}
    await client.post("/api/bench", json=body, headers=h)
    after = (await cyc()).json()
    assert chest(after) > chest(before) and after["cycle"]["total"] == before["cycle"]["total"] + 1

    async def do(count):
        s = (await client.post("/api/bench/start", headers=h)).json()
        main = s["plan"][0]
        for sp in main["sets_plan"][:count or len(main["sets_plan"])]:
            await client.post(f"/api/sessions/{s['id']}/sets",
                              json={"exercise_id": main["exercise_id"], "reps": sp["reps"], "weight": sp["weight"]}, headers=h)
        await client.post(f"/api/sessions/{s['id']}/finish", json={}, headers=h)
        return (await client.get("/api/bench", headers=h)).json()

    st = await do(1)
    assert st["progress"]["done"] == 0 and st["partial"]
    st = await do(None)
    assert st["progress"]["done"] == 1 and st["partial"] is None
