import pytest

from app import backup, ratelimit
from app.config import Settings
from tests.test_features import client, login  # noqa: F401


def test_default_secret_refused_on_server():
    with pytest.raises(RuntimeError):
        Settings(ENVIRONMENT="production", SECRET_KEY="dev-secret-change-me").check_secret()
    Settings(ENVIRONMENT="production", SECRET_KEY="x" * 40).check_secret()
    Settings(ENVIRONMENT="development", PUBLIC_URL="").check_secret()


def test_limit_window():
    ratelimit.hits.clear()
    assert [ratelimit.check("k", 2, now=t) for t in (0, 1)] == [0, 0]
    assert ratelimit.check("k", 2, now=2) > 0
    assert ratelimit.check("k", 2, now=61) == 0


async def test_too_many_writes_get_429(client, monkeypatch):
    h, _ = await login(client, tg_id=991, name="Лимит")
    monkeypatch.setattr(ratelimit, "WRITE_LIMIT", 1)
    await client.post("/api/sessions", json={}, headers=h)
    r = await client.post("/api/sessions", json={}, headers=h)
    assert r.status_code == 429 and "Retry-After" in r.headers
