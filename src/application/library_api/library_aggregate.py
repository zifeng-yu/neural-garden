from src.application.common import placeholders
from src.get_sqlite_connection import get_sqlite_read_connection


def list_rows(name, sort, page, page_size, ids):
    # Prefer the most recently imported record when a filename has old versions.
    query = """FROM documents d WHERE NOT EXISTS(
      SELECT 1 FROM documents newer WHERE newer.file_name=d.file_name
      AND (newer.updated_at>d.updated_at OR
      (newer.updated_at=d.updated_at AND newer.id>d.id)))
      AND instr(lower(d.file_name), lower(?))>0"""
    params = [name]
    if ids is not None:
        if not ids:
            return [], 0
        query += f" AND d.id IN ({placeholders(ids)})"
        params.extend(ids)
    order = "d.updated_at DESC, d.id" if sort == "updated" else "d.file_name, d.id"
    if ids is not None:
        order = (
            "CASE CAST(d.id AS TEXT) "
            + " ".join(f"WHEN ? THEN {index}" for index in range(len(ids)))
            + " END"
        )
    with get_sqlite_read_connection() as conn:
        conn.execute("BEGIN")
        total = conn.execute("SELECT count(*) " + query, params).fetchone()[0]
        rows = conn.execute(
            "SELECT d.id AS document_id "
            + query
            + " ORDER BY "
            + order
            + " LIMIT ? OFFSET ?",
            [*params, *(ids or []), page_size, (page - 1) * page_size],
        ).fetchall()
    return [dict(row) for row in rows], total
