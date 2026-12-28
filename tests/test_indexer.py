"""用临时 SQLite 和 Chroma 验证默认建库入口及增量跳过。"""

import sys
from unittest.mock import Mock

import src.get_chroma_collection as chroma
import src.get_sqlite_connection as sqlite
import src.indexer as indexer
from src.config.config import CHROMA_CONCEPT_TABLE_NAME
from src.es.ingest import export_data
from src.knowledge import knowledgeUnit
from src.knowledge.knowledge_extractor import Response_extractor
from src.knowledgeGraph import concepts, concepts_relation
from src.vector_store import query_dao


def test_index_markdown_and_skip_unchanged_file(tmp_path, monkeypatch):
    pilot = tmp_path / "pilot"
    pilot.mkdir()
    text = "知识图谱包含概念。"
    (pilot / "graph.md").write_text(text, encoding="utf-8")
    monkeypatch.setattr(sqlite, "SQLITE_TABLE", str(tmp_path / "neural.db"))
    monkeypatch.setattr(chroma, "PERSIST_DIRECTORY", str(tmp_path / "chroma"))
    monkeypatch.setattr(indexer, "PILOT_DATASET_PATH", str(pilot))
    monkeypatch.setattr(indexer, "setup_logging", Mock())
    monkeypatch.setattr(sys, "argv", ["src.indexer"])

    names = ["知识图谱", "概念"]
    extract = Mock(
        return_value=Response_extractor(title="图谱", summary=text, keywords=names)
    )
    monkeypatch.setattr(knowledgeUnit, "extractor_by_llm", extract)
    monkeypatch.setattr(concepts, "extract_concepts_from_text", lambda _: names)
    monkeypatch.setattr(
        concepts_relation, "fetchLLM", lambda **kw: [["知识图谱", "包含", "概念"]]
    )

    def embed(value):
        return [1.0, 0.0] if value == "概念" else [0.0, 1.0]

    for module in (indexer, concepts, query_dao):
        monkeypatch.setattr(module, "get_embedding", embed)

    indexer.main()
    records = export_data()
    assert len(records) == 1
    assert text in records[0]["retrieval_text"]
    collection = chroma.get_existing_collection(CHROMA_CONCEPT_TABLE_NAME)
    assert sorted(collection.get()["documents"]) == sorted(names)
    with sqlite.get_sqlite_read_connection() as conn:
        evidence = conn.execute("""
            SELECT d.file_name, c.content, r.source_concept, r.relation,
                   r.target_concept, e.evidence_role
            FROM relation_evidence e
            JOIN concept_relations r ON r.id = e.relation_id
            JOIN documents d ON d.id = e.document_id
            JOIN document_chunks c ON c.id = e.document_chunk_id
        """).fetchall()
    assert [tuple(row) for row in evidence] == [
        ("graph.md", text, "知识图谱", "包含", "概念", "both")
    ]

    indexer.main()
    extract.assert_called_once_with(text)
    assert export_data() == records
