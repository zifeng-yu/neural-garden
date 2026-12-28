"""Reversible concept keys and relation signatures derived from existing rows."""

import base64
import binascii
import json

from src.application.common import digest


def concept_key(name):
    name = name.strip()
    return "c-" + base64.urlsafe_b64encode(name.encode()).decode().rstrip("=")


def concept_name(key):
    if not key.startswith("c-"):
        return None
    value = key[2:]
    try:
        name = base64.b64decode(
            value + "=" * (-len(value) % 4), altchars=b"-_", validate=True
        ).decode()
    except (ValueError, UnicodeError, binascii.Error):
        return None
    return name if name and concept_key(name) == key else None


def relation_key(row):
    signature = digest(
        json.dumps(
            [
                row[field]
                for field in (
                    "source_concept",
                    "target_concept",
                    "relation",
                    "relation_type",
                )
            ],
            ensure_ascii=False,
        )
    )
    return f"r-{row['id']}-{signature}"


def relation_row_id(key):
    parts = key.split("-", 2)
    return (
        parts[1] if len(parts) == 3 and parts[0] == "r" and parts[1].isdigit() else None
    )
