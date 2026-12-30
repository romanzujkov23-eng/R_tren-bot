from types import SimpleNamespace

from app.bot import handlers
from app.database import AsyncSessionLocal  # noqa: F401
from tests.test_features import client, login, _finish_day  # noqa: F401


async def test_plan_command(client):
    h, _ = await login(client, tg_id=9911)
    sent: list[str] = []

    async def answer(text, **_):
        sent.append(text)

    message = SimpleNamespace(from_user=SimpleNamespace(id=9911), answer=answer)
    await handlers.cmd_plan(message)
    assert "не выбрана" in sent[-1]
    await client.post("/api/programs/ppl/activate", headers=h)
    day = (await client.get("/api/plan", headers=h)).json()["program"]["days"][0]
    await _finish_day(client, h, day, 1)
    sent.clear()
    await handlers.cmd_plan(message)
    text = "\n\n".join(sent)
    print(text)
    assert day["name"] in text and "лучший" in text and "(следующая)" in text
    assert all(len(m) <= 4096 for m in sent)
