"""Shared infrastructure; no retrieval, ingestion or repository business code."""

import hashlib
from datetime import datetime
from zoneinfo import ZoneInfo


class ApplicationError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def iso_time(value: str) -> str:
    timestamp = datetime.fromisoformat(value)
    if timestamp.tzinfo is None:
        # The existing SQLite timestamps are stored in China local time.
        timestamp = timestamp.replace(tzinfo=ZoneInfo("Asia/Shanghai"))
    return timestamp.isoformat()


def placeholders(values) -> str:
    return ",".join("?" for _ in values)
