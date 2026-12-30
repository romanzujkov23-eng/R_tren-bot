from datetime import date, datetime
from types import SimpleNamespace as S
from zoneinfo import ZoneInfo

from app.routers.statistics import week_summary


def test_week_summary_counts_only_current_calendar_week():
    rows = [
        S(finished_at=datetime(2026, 12, 28, 10), total_sets=12, total_volume=1000.0),
        S(finished_at=datetime(2026, 12, 27, 10), total_sets=9, total_volume=900.0),
    ]
    w = week_summary(rows, [date(2026, 12, 29), date(2026, 12, 20)], ZoneInfo("UTC"), date(2026, 12, 29))
    assert w == {"today": 1, "days": [0, 1], "sets": 12, "volume": 1000.0}
