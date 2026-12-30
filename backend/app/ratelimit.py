"""Простое ограничение частоты запросов в памяти процесса (сервер у нас один)."""
import time
from collections import defaultdict, deque

from fastapi import Request
from fastapi.responses import JSONResponse

WINDOW = 60
AUTH_LIMIT = 60  # входов в минуту с одного адреса
WRITE_LIMIT = 240  # записей в минуту на пользователя: с запасом для досылки очереди

hits: dict[str, deque] = defaultdict(deque)


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[0].strip() or (request.client.host if request.client else "?")


def check(key: str, limit: int, now: float | None = None) -> int:
    """0, если запрос можно пропустить, иначе через сколько секунд повторить."""
    now = time.monotonic() if now is None else now
    if len(hits) > 5000:  # не даём словарю расти бесконечно
        for k in [k for k, q in hits.items() if not q or q[-1] <= now - WINDOW]:
            del hits[k]
    q = hits[key]
    while q and q[0] <= now - WINDOW:
        q.popleft()
    if len(q) >= limit:
        return int(q[0] + WINDOW - now) + 1
    q.append(now)
    return 0


async def rate_limit(request: Request, call_next):
    path, wait = request.url.path, 0
    if request.method not in ("GET", "HEAD", "OPTIONS") and path.startswith("/api/"):
        if path.startswith("/api/auth"):
            wait = check(f"auth:{_client_ip(request)}", AUTH_LIMIT)
        else:
            who = request.headers.get("authorization") or _client_ip(request)
            wait = check(f"write:{who}", WRITE_LIMIT)
    if wait:
        return JSONResponse({"detail": "Слишком много запросов, попробуйте чуть позже"}, 429,
                            headers={"Retry-After": str(wait)})
    return await call_next(request)
