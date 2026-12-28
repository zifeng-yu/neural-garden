from src.application.reader_api import reader_service

from . import library_aggregate


def list_documents(name="", sort="updated", page=1, page_size=20, ids=None):
    rows, total = library_aggregate.list_rows(name, sort, page, page_size, ids)
    metadata = reader_service.get_metadata_many(
        [str(row["document_id"]) for row in rows]
    )
    return {
        "items": [
            metadata[str(row["document_id"])]
            for row in rows
            if str(row["document_id"]) in metadata
        ],
        "total": total,
    }
