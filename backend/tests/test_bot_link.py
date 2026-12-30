from tests.test_features import client, login  # noqa: F401


async def test_bot_link_without_bot(client):
    h, _ = await login(client, tg_id=990, name="Ссылка")
    r = await client.get("/api/users/bot-link", headers=h)
    assert r.status_code == 200 and r.json() == {"url": None}
