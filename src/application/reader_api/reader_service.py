from pathlib import Path

from src.application.common import ApplicationError, digest, iso_time

from . import reader_aggregate as aggregate
from .reader_files import locate, location_index


def document_item(row):
    # Existing imports identify sources by filename hash; no mapping table is used.
    identity = "d-" + digest(row["file_name_hash"] + "\0" + row["file_name"])
    return {
        "id": str(row["document_id"]),
        "identity": identity,
        "title": Path(row["file_name"]).stem,
        "fileName": row["file_name"],
        "updatedAt": iso_time(row["updated_at"]),
        "version": "md5:" + row["content_hash"],
        "available": bool(row["available"]),
    }


def get_metadata_many(ids):
    return {key: document_item(row) for key, row in aggregate.documents(ids).items()}


def get_metadata(document_id):
    item = get_metadata_many([document_id]).get(str(document_id))
    if item is None:
        raise ApplicationError(404, "document_not_found", "资料不存在")
    return item


def verify_metadata(document_id, identity, version):
    item = get_metadata(document_id)
    if item["identity"] != identity:
        raise ApplicationError(
            409, "identity_changed", "资料身份已变化，请重新打开资料"
        )
    if item["version"] != version:
        raise ApplicationError(409, "version_changed", "资料版本已变化，请重新打开资料")
    return item


def get_document(document_id):
    result = aggregate.full_document(document_id)
    if result is None:
        raise ApplicationError(404, "document_not_found", "资料不存在")
    row, source, root = result
    item = document_item(row)
    assets = aggregate.assets(row, source, root, item["identity"], item["version"])
    return {
        **item,
        "markdown": row["markdown"],
        "assets": [{"id": asset["id"], "path": asset["path"]} for asset in assets],
    }


def source_from_row(row):
    mapping = "\0".join(
        str(row[key]) for key in ("identity", "version", "chunk_id", "chunk_hash")
    )
    return {
        "id": digest(mapping),
        "documentId": str(row["document_id"]),
        "identity": row["identity"],
        "version": row["version"],
        "chunkId": str(row["chunk_id"]),
        "hash": row["chunk_hash"],
        "title": row["title"],
        "fileName": row["source_key"],
        "excerpt": row["excerpt"],
        "anchor": row["anchor"],
    }


def build_sources(pairs):
    pairs = list(dict.fromkeys((str(d), str(c)) for d, c in pairs))
    chunks = aggregate.chunks(pairs)
    documents = {}
    rows = aggregate.full_documents(list(dict.fromkeys(pair[0] for pair in chunks)))
    for document_id, (row, _, _) in rows.items():
        documents[document_id] = (
            document_item(row),
            row["markdown"],
            location_index(row["markdown"]),
        )
    sources = {}
    for pair, row in chunks.items():
        if pair[0] not in documents:
            continue
        doc, markdown, index = documents[pair[0]]
        _, _, anchor = locate(markdown, row["excerpt"], index)
        sources[pair] = source_from_row(
            {
                **row,
                "identity": doc["identity"],
                "version": doc["version"],
                "title": doc["title"],
                "source_key": doc["fileName"],
                "anchor": anchor,
            }
        )
    return sources


def get_chunk(document_id, chunk_id, identity, version, content_hash):
    verify_metadata(document_id, identity, version)
    source = build_sources([(document_id, chunk_id)]).get((document_id, chunk_id))
    if source is None:
        raise ApplicationError(404, "chunk_not_found", "原文片段不存在或无法核验")
    if source["hash"] != content_hash:
        raise ApplicationError(409, "chunk_changed", "原文片段已变化，请重新检索")
    return source


def get_asset(document_id, asset_id):
    result = aggregate.full_document(document_id)
    if result is None:
        raise ApplicationError(404, "document_not_found", "资料不存在")
    row, source, root = result
    item = document_item(row)
    return aggregate.read_asset(
        row, source, root, item["identity"], item["version"], asset_id
    )
