"""Read the existing documents/chunks and source files, without schema writes."""

import hashlib
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from src.application.common import ApplicationError, digest, placeholders
from src.config.config import PILOT_DATASET_PATH
from src.get_sqlite_connection import get_sqlite_read_connection
from src.util.getHashValue import get_hash_value

from .reader_files import image_references

SOURCE_ROOT = PILOT_DATASET_PATH
DOCUMENT_COLUMNS = "d.*, d.id AS document_id, d.file_name AS source_key"


def source_paths():
    root = Path(SOURCE_ROOT).resolve()
    paths = {}
    if root.is_dir():
        for path in root.rglob("*.md"):
            if path.resolve().is_relative_to(root):
                paths.setdefault(path.name, []).append(path)
    return root, paths


def source_file(row, paths):
    candidates = paths.get(row["file_name"], [])
    return candidates[0] if len(candidates) == 1 else None


def read_source(row, paths, include_text=False):
    path = source_file(row, paths)
    if path is None:
        return None
    # Match the legacy importer's UTF-8/universal-newline hash convention.
    try:
        checksum = hashlib.md5()
        parts = []
        with path.open(encoding="utf-8") as stream:
            while block := stream.read(65536):
                checksum.update(block.encode())
                if include_text:
                    parts.append(block)
    except (FileNotFoundError, UnicodeError, IsADirectoryError):
        return None
    if checksum.hexdigest() != row["content_hash"]:
        return None
    return "".join(parts) if include_text else True


def documents(ids):
    if not ids:
        return {}
    rows = []
    with get_sqlite_read_connection() as conn:
        for start in range(0, len(ids), 200):
            batch = ids[start : start + 200]
            rows.extend(
                conn.execute(
                    f"SELECT {DOCUMENT_COLUMNS} FROM documents d "
                    f"WHERE d.id IN ({placeholders(batch)})",
                    batch,
                ).fetchall()
            )
    _, paths = source_paths()
    return {
        str(row["id"]): {**dict(row), "available": read_source(row, paths) is not None}
        for row in rows
    }


def full_documents(ids):
    if not ids:
        return {}
    rows = []
    with get_sqlite_read_connection() as conn:
        for start in range(0, len(ids), 200):
            batch = ids[start : start + 200]
            rows.extend(
                conn.execute(
                    f"SELECT {DOCUMENT_COLUMNS} FROM documents d "
                    f"WHERE d.id IN ({placeholders(batch)})",
                    batch,
                ).fetchall()
            )
    root, paths = source_paths()
    result = {}
    for row in rows:
        markdown = read_source(row, paths, include_text=True)
        data = {
            **dict(row),
            "available": markdown is not None,
            "markdown": markdown or "",
        }
        result[str(row["id"])] = (data, source_file(row, paths), root)
    return result


def full_document(document_id):
    return full_documents([document_id]).get(str(document_id))


def chunks(pairs):
    if not pairs:
        return {}
    result = {}
    with get_sqlite_read_connection() as conn:
        for start in range(0, len(pairs), 200):
            batch = pairs[start : start + 200]
            conditions = " OR ".join("(c.document_id=? AND c.id=?)" for _ in batch)
            rows = conn.execute(
                "SELECT c.document_id, c.id AS chunk_id, c.content_hash AS chunk_hash, "
                "c.content AS excerpt FROM document_chunks c "
                "JOIN documents d ON d.id=c.document_id "
                f"WHERE {conditions}",
                [value for pair in batch for value in pair],
            ).fetchall()
            for row in rows:
                if get_hash_value(row["excerpt"]) == row["chunk_hash"]:
                    result[(str(row["document_id"]), str(row["chunk_id"]))] = dict(row)
    return result


def assets(row, source, root, identity, version):
    result = []
    if source is None or not row["available"]:
        return result
    for reference in image_references(row["markdown"]):
        url = urlsplit(reference)
        if url.scheme or url.netloc or url.path.startswith("/"):
            continue
        path = (source.parent / unquote(url.path)).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            continue
        mime = mimetypes.guess_type(path.name)[0]
        if mime not in {
            "image/png",
            "image/jpeg",
            "image/gif",
            "image/webp",
            "image/avif",
            "image/bmp",
        }:
            continue
        content = path.read_bytes()
        content_hash = hashlib.sha256(content).hexdigest()
        key = digest("\0".join((identity, version, reference, content_hash)))
        result.append({"id": key, "path": reference, "content": content, "mime": mime})
    return result


def read_asset(row, source, root, identity, version, asset_id):
    for item in assets(row, source, root, identity, version):
        if item["id"] == asset_id:
            return item["content"], item["mime"]
    raise ApplicationError(404, "asset_not_found", "附件不存在或内容已变化")
