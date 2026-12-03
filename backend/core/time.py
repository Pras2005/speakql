from datetime import datetime, timezone
from typing import Optional


def utcnow_naive() -> datetime:
    """
    Returns the current UTC time as a naive datetime.
    Uses datetime.now(timezone.utc) to avoid deprecated datetime.utcnow(),
    while remaining compatible with PostgreSQL TIMESTAMP WITHOUT TIME ZONE columns
    under asyncpg.
    """
    return datetime.now(timezone.utc).replace(tzinfo=None)


def to_utc_naive(dt: Optional[datetime]) -> Optional[datetime]:
    """Normalizes an optional datetime (aware or naive) to UTC naive."""
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt
