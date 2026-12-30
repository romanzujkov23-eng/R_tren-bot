"""Резервная копия всей базы в один JSON и восстановление в пустую базу.

    python -m app.backup save backup.json
    python -m app.backup restore backup.json
"""
import asyncio
import json
import sys
from datetime import date, datetime

from sqlalchemy import Date, DateTime, func, select, text

from app import models  # noqa: F401  (регистрирует таблицы)
from app.database import Base, create_tables, engine


async def save(path: str) -> int:
    data = {}
    async with engine.connect() as conn:
        for table in Base.metadata.sorted_tables:
            rows = (await conn.execute(select(table))).mappings().all()
            data[table.name] = [dict(r) for r in rows]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, default=lambda v: v.isoformat())
    return sum(map(len, data.values()))


def _parse(column, value):
    if value is None:
        return None
    if isinstance(column.type, DateTime):
        return datetime.fromisoformat(value)
    if isinstance(column.type, Date):
        return date.fromisoformat(value)
    return value


async def restore(path: str) -> int:
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    await create_tables()
    total = 0
    async with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if (await conn.execute(select(func.count()).select_from(table))).scalar():
                raise RuntimeError(f"Таблица {table.name} не пустая: восстанавливать можно только в новую базу")
        for table in Base.metadata.sorted_tables:
            rows = [{k: _parse(table.c[k], v) for k, v in r.items() if k in table.c} for r in data.get(table.name, [])]
            if not rows:
                continue
            await conn.execute(table.insert(), rows)
            total += len(rows)
            # в Postgres после вставки со своими id нужно подвинуть счётчик
            if conn.dialect.name == "postgresql" and "id" in table.c and table.c.id.autoincrement:
                await conn.execute(text(
                    f"SELECT setval(pg_get_serial_sequence('{table.name}', 'id'), (SELECT MAX(id) FROM {table.name}))"
                ))
    return total


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("save", "restore"):
        sys.exit(__doc__)
    action = save if sys.argv[1] == "save" else restore
    print(f"Готово, записей: {asyncio.run(action(sys.argv[2]))}")
