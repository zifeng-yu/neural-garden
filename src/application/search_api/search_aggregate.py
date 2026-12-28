"""Reuse legacy retrieval algorithms with current SQLite source validation."""

from src.application.common import placeholders
from src.config.config import CHROMA_KNOWLEDGE_TABLE_NAME
from src.get_sqlite_connection import get_sqlite_read_connection
from src.repository.search_results import RetrievalTypeEnum, SourceTypeEnum
from src.repository.search_sessions import save_search_session_with_results
from src.retrieval.chroma_search import search_vector
from src.retrieval.es_search import search_bm25
from src.retrieval.hybrid_search import fuse_rrf
from src.retrieval.search_result import SearchResult, SearchResultMetadata

UNIT_FROM = """document_chunk_knowledge_units u
 JOIN documents d ON d.id=u.document_id
 JOIN document_chunks c ON c.id=u.document_chunk_id AND c.document_id=d.id"""
UNIT_FIELDS = """u.id,u.document_id,u.document_chunk_id,u.summary,u.embedding_text,
 d.file_name,d.file_name_hash,d.content_hash AS document_hash,
 c.content_hash AS chunk_hash"""
UNIT_VALID = """coalesce(julianday(u.updated_at),0) >=
 max(coalesce(julianday(d.updated_at),0),coalesce(julianday(c.updated_at),0))"""


def save_search_session(query, results):
    return save_search_session_with_results(
        query, results, RetrievalTypeEnum.HYBRID, SourceTypeEnum.HYBRID_KNOWLEDGE
    )


def query_vectors(query, limit):
    from src.get_chroma_collection import get_existing_collection

    # Avoid an online embedding request for an existing empty collection.
    if not get_existing_collection(CHROMA_KNOWLEDGE_TABLE_NAME).count():
        return []
    hits = search_vector(query, top_k=limit, show_score=False, save_session=False)
    return [
        {
            "id": hit.metadata.knowledge_unit_id if hit.metadata else None,
            "metadata": hit.metadata,
            "text": hit.content,
            "distance": hit.raw_score,
        }
        for hit in hits
    ]


def query_keywords(query, limit):
    return search_bm25(query, candidate_k=limit, save_session=False)


def validate_units(hits, *, keyword=False):
    if not hits:
        return []
    ids = [hit["id"] for hit in hits]
    with get_sqlite_read_connection() as conn:
        rows = conn.execute(
            f"SELECT {UNIT_FIELDS} FROM {UNIT_FROM} WHERE {UNIT_VALID} "
            f"AND u.id IN ({placeholders(ids)})",
            ids,
        ).fetchall()
    units = {str(row["id"]): dict(row) for row in rows}
    result = []
    for hit in hits:
        unit = units.get(str(hit["id"]))
        meta = hit["metadata"]
        if (
            unit is None
            or meta is None
            or str(meta.document_id) != str(unit["document_id"])
            or str(meta.document_chunk_id) != str(unit["document_chunk_id"])
            or hit["text"] != unit["embedding_text"]
            or (meta.file_name is not None and meta.file_name != unit["file_name"])
            or (keyword and meta.chunk_hash != unit["chunk_hash"])
        ):
            continue  # Stale index IDs must not cite a newly reused SQLite ID.
        result.append(
            SearchResult(
                content=unit["summary"],
                document_id=unit["document_id"],
                document_chunk_id=unit["document_chunk_id"],
                score=hit["score"] if keyword else 1 - hit["distance"],
                rank=len(result) + 1,
                source_type=(
                    SourceTypeEnum.ES_KNOWLEDGE
                    if keyword
                    else SourceTypeEnum.CHROMA_KNOWLEDGE
                ),
                retrieval_type=(
                    RetrievalTypeEnum.KEYWORD if keyword else RetrievalTypeEnum.VECTOR
                ),
                raw_score=hit["score"] if keyword else hit["distance"],
                metadata=SearchResultMetadata(
                    knowledge_unit_id=str(unit["id"]),
                    document_id=unit["document_id"],
                    document_chunk_id=unit["document_chunk_id"],
                    file_name=unit["file_name"],
                    file_name_hash=unit["file_name_hash"],
                    document_hash=unit["document_hash"],
                    chunk_hash=unit["chunk_hash"],
                ),
            )
        )
    return result


def retrieve_hybrid(query, limit=20, top_k=10):
    keyword_hits = query_keywords(query, limit)
    keywords = [
        {
            "id": hit.metadata.knowledge_unit_id if hit.metadata else None,
            "metadata": hit.metadata,
            "text": hit.content,
            "score": hit.score,
        }
        for hit in keyword_hits
    ]
    vectors = validate_units(query_vectors(query, limit))
    keywords = validate_units(keywords, keyword=True)
    # Validate both routes before fusion so a stale vector cannot hide a valid
    # ES hit for the same chunk. RRF makes their unrelated score scales usable.
    return fuse_rrf(vectors, keywords, top_k=top_k)


def generate_answer(system_prompt, user_prompt):
    from src.util.callDashscopellm import generate

    return generate(system_prompt, user_prompt, response_json=True)
