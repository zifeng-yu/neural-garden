"""V5 endpoints run directly on an unchanged legacy SQLite schema."""

import ast
import hashlib
import sqlite3
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock

import networkx as nx
import pytest
from fastapi.testclient import TestClient

import src.get_sqlite_connection as database
from src.application.app import app
from src.application.graph_api import graph_aggregate, graph_service
from src.application.graph_api.graph_ids import concept_key
from src.application.graph_api.graph_overview import build_overview
from src.application.graph_api.graph_state import document_node
from src.application.reader_api import reader_aggregate, reader_service
from src.application.reader_api.reader_files import locate
from src.application.search_api import search_aggregate
from src.repository.search_results import RetrievalTypeEnum, SourceTypeEnum
from src.retrieval.search_result import SearchResult, SearchResultMetadata


def md5(text):
    return hashlib.md5(text.encode()).hexdigest()


@pytest.fixture
def dataset(tmp_path, monkeypatch):
    db_path = tmp_path / "test.db"
    root = tmp_path / "sources"
    root.mkdir()
    monkeypatch.setattr(reader_aggregate, "SOURCE_ROOT", str(root))
    monkeypatch.setattr(database, "SQLITE_TABLE", str(db_path))
    monkeypatch.setattr("src.application.app.setup_logging", Mock())
    with sqlite3.connect(db_path) as conn:
        conn.executescript("""
        CREATE TABLE documents(id INTEGER PRIMARY KEY, file_name TEXT,
          file_name_hash TEXT, content_hash TEXT, created_at TEXT, updated_at TEXT);
        CREATE TABLE document_chunks(id INTEGER PRIMARY KEY, document_id INTEGER,
          split_no INTEGER, content TEXT, content_hash TEXT,
          updated_at TEXT DEFAULT '2026-10-19 08:00:00');
        CREATE TABLE document_chunk_knowledge_units(id INTEGER PRIMARY KEY,
          document_id INTEGER, document_chunk_id INTEGER,
          summary TEXT, embedding_text TEXT,
          updated_at TEXT DEFAULT '2026-10-19 08:01:00');
        CREATE TABLE document_chunk_concepts(id INTEGER PRIMARY KEY,
          document_id INTEGER,
          document_chunk_id INTEGER, concept TEXT, normalized_concept TEXT,
          updated_at TEXT DEFAULT '2026-10-19 08:01:00');
        CREATE TABLE concept_relations(id INTEGER PRIMARY KEY, source_concept TEXT,
          target_concept TEXT, relation TEXT, relation_type TEXT,
          updated_at TEXT DEFAULT '2026-10-19 08:01:00');
        CREATE TABLE relation_evidence(id INTEGER PRIMARY KEY, relation_id INTEGER,
          document_id INTEGER, document_chunk_id INTEGER, evidence_role TEXT,
          updated_at TEXT DEFAULT '2026-10-19 08:01:00');
        CREATE TABLE search_sessions(id INTEGER PRIMARY KEY,
          session_id TEXT UNIQUE, query TEXT NOT NULL, result_count INTEGER NOT NULL);
        CREATE TABLE search_results(id INTEGER PRIMARY KEY,
          session_id TEXT NOT NULL, document_id INTEGER, document_chunk_id INTEGER,
          rank INTEGER NOT NULL, score REAL NOT NULL, raw_score REAL NOT NULL,
          retrieval_type TEXT NOT NULL, source_type TEXT NOT NULL,
          FOREIGN KEY(session_id) REFERENCES search_sessions(session_id));
        """)
    text = "# 预约规则\n\n访客可以提前三天预约。\n\n## 重复\n\n第二节。\n\n## 重复\n\n第三节。\n\n![图](figure.png)\n![外部](https://example.com/image.png)\n![越界](../outside.png)\n"
    (root / "one.md").write_text(text)
    (root / "figure.png").write_bytes(b"\x89PNG\r\n\x1a\nimage-test")
    (tmp_path / "outside.png").write_bytes(b"private")
    with sqlite3.connect(db_path) as conn:
        conn.executemany(
            "INSERT INTO documents VALUES (?, ?, ?, ?, ?, ?)",
            [
                (
                    1,
                    "one.md",
                    md5("one.md"),
                    md5(text),
                    "2026-10-18 08:00:00",
                    "2026-10-19 08:00:00",
                ),
                (
                    2,
                    "missing.md",
                    md5("missing.md"),
                    md5("# 找回的标题\n\n没有全文但保留核实过的分块。\n"),
                    "2026-10-18 08:00:00",
                    "2026-10-18 08:00:00",
                ),
            ],
        )
        conn.executemany(
            "INSERT INTO document_chunks"
            "(id,document_id,split_no,content,content_hash) VALUES (?, ?, ?, ?, ?)",
            [
                (11, 1, 1, "访客可以提前三天预约。", md5("访客可以提前三天预约。")),
                (12, 1, 2, "第二节。", md5("第二节。")),
                (
                    21,
                    2,
                    1,
                    "没有全文但保留核实过的分块。",
                    md5("没有全文但保留核实过的分块。"),
                ),
            ],
        )
        conn.executemany(
            "INSERT INTO document_chunk_knowledge_units"
            "(id,document_id,document_chunk_id,summary,embedding_text) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (101, 1, 11, "已入库的预约摘要", "embedding 101"),
                (102, 1, 12, "另一摘要", "embedding 102"),
            ],
        )
        conn.executemany(
            "INSERT INTO document_chunk_concepts"
            "(id,document_id,document_chunk_id,concept,normalized_concept) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (1, 1, 11, "预约", "预约规则"),
                (2, 1, 12, "预约窗口", "预约规则"),
                (3, 2, 21, "访客", "访客"),
            ],
        )
        conn.executemany(
            "INSERT INTO concept_relations"
            "(id,source_concept,target_concept,relation,relation_type) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (1, "预约规则", "访客", "限制预约时间", "document_internal"),
                (2, "访客", "预约规则", "遵守", "cross_document"),
                (3, "预约规则", "预约规则", "自己", "document_internal"),
                (4, "预约规则", "访客", "提及", "mentions"),
            ],
        )
        conn.executemany(
            "INSERT INTO relation_evidence"
            "(id,relation_id,document_id,document_chunk_id,evidence_role) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (1, 1, 1, 11, "both"),
                (2, 1, 1, 11, "source"),
                (3, 1, 2, 21, "target"),
                (4, 2, 1, 12, "source"),
            ],
        )
    vectors = [
        {
            "id": "101",
            "metadata": SearchResultMetadata(document_id=1, document_chunk_id=11),
            "text": "embedding 101",
            "distance": 0.1,
        },
        {
            "id": "102",
            "metadata": SearchResultMetadata(document_id=1, document_chunk_id=12),
            "text": "embedding 102",
            "distance": 0.2,
        },
    ]
    vector_query = Mock(return_value=vectors)
    monkeypatch.setattr(search_aggregate, "query_vectors", vector_query)
    keywords = []
    keyword_query = Mock(return_value=keywords)
    monkeypatch.setattr(search_aggregate, "query_keywords", keyword_query)
    model = Mock(
        return_value={
            "status": "answered",
            "claims": [
                {"text": "可以提前三天预约。", "source_ids": ["S1"]},
            ],
        }
    )
    monkeypatch.setattr(search_aggregate, "generate_answer", model)
    load_graph = Mock(wraps=graph_aggregate.load_graph_data)
    monkeypatch.setattr(graph_aggregate, "load_graph_data", load_graph)
    with TestClient(app) as client:
        yield {
            "snapshot": app.state.graph_snapshot,
            "load_graph": load_graph,
            "client": client,
            "root": root,
            "db": db_path,
            "model": model,
            "vectors": vectors,
            "vector_query": vector_query,
            "keywords": keywords,
            "keyword_query": keyword_query,
            "text": text,
        }


def get(client, path, **kwargs):
    response = client.get(path, **kwargs)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def hybrid_dataset(dataset):
    texts = [f"扩展资料第 {i} 条。" for i in range(1, 7)]
    full_text = "# 混合检索资料\n\n" + "\n\n".join(texts)
    (dataset["root"] / "hybrid.md").write_text(full_text)
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute(
            "INSERT INTO documents VALUES(3,?,?,?,?,?)",
            (
                "hybrid.md",
                md5("hybrid.md"),
                md5(full_text),
                "2026-10-19 08:00:00",
                "2026-10-19 08:00:00",
            ),
        )
        for i, text in enumerate(texts, 1):
            conn.execute(
                "INSERT INTO document_chunks"
                "(id,document_id,split_no,content,content_hash)"
                " VALUES(?,3,?,?,?)",
                (30 + i, i, text, md5(text)),
            )
            conn.execute(
                "INSERT INTO document_chunk_knowledge_units"
                "(id,document_id,document_chunk_id,summary,embedding_text)"
                " VALUES(?,3,?,?,?)",
                (300 + i, 30 + i, f"摘要 {i}", f"embedding {300 + i}"),
            )
            if i < 6:
                dataset["keywords"].append(
                    SearchResult(
                        content=f"embedding {300 + i}",
                        document_id=3,
                        document_chunk_id=30 + i,
                        score=10.0 - i,
                        rank=i,
                        source_type=SourceTypeEnum.ES_KNOWLEDGE,
                        retrieval_type=RetrievalTypeEnum.KEYWORD,
                        metadata=SearchResultMetadata(
                            knowledge_unit_id=str(300 + i),
                            document_id=3,
                            document_chunk_id=30 + i,
                            chunk_hash=md5(text),
                        ),
                    )
                )
        conn.execute(
            "INSERT INTO document_chunk_concepts"
            "(id,document_id,document_chunk_id,concept,normalized_concept)"
            " VALUES(10,3,36,'访客','访客')"
        )
    # A new lifespan is the only way to load the changed graph structure.
    with TestClient(app) as client:
        dataset["load_graph"].reset_mock()
        yield {**dataset, "client": client, "snapshot": app.state.graph_snapshot}


def test_both_endpoints_use_hybrid_and_cached_graph_with_default_five(
    hybrid_dataset, monkeypatch
):
    data = hybrid_dataset
    expand = Mock(wraps=graph_service.expand_search_candidates)
    monkeypatch.setattr(graph_service, "expand_search_candidates", expand)
    result = data["client"].post("/search", json={"query": "预约"})
    assert result.status_code == 200
    result = result.json()
    assert len(result) == 5
    assert [row["rank"] for row in result] == [1, 2, 3, 4, 5]
    ids = {row["chunkId"] for row in result}
    assert "11" in ids  # Chroma-only initial hit.
    assert "31" in ids  # ES-only initial hit.
    assert "36" in ids  # Absent from both indices, reached through a relation.
    data["model"].return_value = {
        "status": "answered",
        "claims": [{"text": "第五条资料。", "source_ids": ["S5"]}],
    }
    answer = data["client"].post("/answers", json={"question": "预约"})
    assert answer.status_code == 200
    assert len(answer.json()["sources"]) == 5
    assert {row["chunk_id"] for row in answer.json()["sources"]} == ids
    assert data["keyword_query"].call_count == 2
    data["keyword_query"].assert_called_with("预约", 20)
    data["vector_query"].assert_called_with("预约", 20)
    assert expand.call_count == 2
    assert all(call.kwargs["limit"] == 10 for call in expand.call_args_list)
    data["load_graph"].assert_not_called()
    assert all(
        app.openapi()["components"]["schemas"][schema]["properties"]["top_k"]["default"]
        == 5
        for schema in ("SearchRequest", "AnswersRequest")
    )
    with sqlite3.connect(data["db"]) as conn:
        assert conn.execute("SELECT result_count FROM search_sessions").fetchall() == [
            (5,)
        ]
        rows = conn.execute(
            "SELECT document_chunk_id,rank,retrieval_type,source_type "
            "FROM search_results"
            " ORDER BY rank"
        ).fetchall()
        assert [str(row[0]) for row in rows] == [row["chunkId"] for row in result]
        assert all(row[2:] == ("hybrid", "hybrid_knowledge") for row in rows)


@pytest.mark.parametrize(
    "change", ["source_only", "replaced_relation", "removed_relation"]
)
def test_graph_enhancement_requires_current_relation_and_both_evidence(
    hybrid_dataset, change
):
    with sqlite3.connect(hybrid_dataset["db"]) as conn:
        if change == "source_only":
            conn.execute(
                "UPDATE relation_evidence SET evidence_role='source' "
                "WHERE relation_id=1"
            )
        elif change == "replaced_relation":
            conn.execute(
                "UPDATE concept_relations SET relation='另一个关系' WHERE id=1"
            )
        else:
            conn.execute("DELETE FROM concept_relations WHERE id=1")
    result = hybrid_dataset["client"].post("/search", json={"query": "预约"})
    assert result.status_code == 200
    assert "36" not in {row["chunkId"] for row in result.json()}


@pytest.mark.parametrize("change", ["document_version", "chunk_hash", "missing_chunk"])
def test_graph_candidates_require_cached_source_fingerprints(hybrid_dataset, change):
    data = hybrid_dataset
    with sqlite3.connect(data["db"]) as conn:
        if change == "missing_chunk":
            conn.execute("DELETE FROM document_chunks WHERE id=36")
        else:
            if change == "document_version":
                path = data["root"] / "hybrid.md"
                text = path.read_text() + "\n新版本"
                path.write_text(text)
                conn.execute(
                    "UPDATE documents SET content_hash=? WHERE id=3", (md5(text),)
                )
            else:
                conn.execute(
                    "UPDATE document_chunks SET content='新的片段',content_hash=? "
                    "WHERE id=36",
                    (md5("新的片段"),),
                )
    result = data["client"].post("/search", json={"query": "预约"})
    assert result.status_code == 200
    assert "36" not in {row["chunkId"] for row in result.json()}


def test_stale_es_hits_are_filtered_without_hiding_valid_es(hybrid_dataset):
    data = hybrid_dataset
    # A stale Chroma hit for the same SQLite unit must not suppress the valid ES route.
    data["vectors"][:] = [
        {
            "id": "301",
            "metadata": SearchResultMetadata(document_id=999, document_chunk_id=31),
            "text": "old text",
            "distance": 0.01,
        }
    ]
    data["keywords"][1].metadata = replace(
        data["keywords"][1].metadata, chunk_hash="stale hash"
    )
    data["keywords"][2].metadata = replace(
        data["keywords"][2].metadata, knowledge_unit_id="999"
    )
    data["keywords"][3].content = "stale embedding text"
    data["keywords"][4].metadata = replace(
        data["keywords"][4].metadata, document_id=999
    )
    result = data["client"].post("/search", json={"query": "资料"})
    assert result.status_code == 200
    assert [row["chunkId"] for row in result.json()] == ["31"]


def test_graph_enhancement_uses_incoming_relations(hybrid_dataset):
    data = hybrid_dataset
    with sqlite3.connect(data["db"]) as conn:
        conn.execute("DELETE FROM relation_evidence WHERE relation_id=1")
        conn.execute(
            "UPDATE relation_evidence SET evidence_role='both' WHERE relation_id=2"
        )
    result = data["client"].post("/search", json={"query": "预约"})
    assert result.status_code == 200
    assert "36" in {row["chunkId"] for row in result.json()}


def test_new_source_version_can_be_searched_without_using_stale_graph_seeds(
    hybrid_dataset,
):
    data = hybrid_dataset
    path = data["root"] / "one.md"
    text = path.read_text() + "\n已经更新的正文"
    path.write_text(text)
    with sqlite3.connect(data["db"]) as conn:
        conn.execute("UPDATE documents SET content_hash=? WHERE id=1", (md5(text),))
    result = data["client"].post("/search", json={"query": "预约"})
    assert result.status_code == 200
    ids = {row["chunkId"] for row in result.json()}
    assert "11" in ids and "36" not in ids


@pytest.mark.parametrize(
    "path,body", [("/search", {"query": "预约"}), ("/answers", {"question": "预约"})]
)
def test_es_failure_does_not_silently_fall_back_or_write_session(dataset, path, body):
    dataset["keyword_query"].side_effect = RuntimeError("ES unavailable")
    assert dataset["client"].post(path, json=body).status_code == 500
    dataset["model"].assert_not_called()
    with sqlite3.connect(dataset["db"]) as conn:
        assert conn.execute("SELECT count(*) FROM search_sessions").fetchone()[0] == 0


def test_explicit_top_k_still_limits_both_endpoints(hybrid_dataset):
    data = hybrid_dataset
    result = data["client"].post("/search", json={"query": "预约", "top_k": 1})
    assert result.status_code == 200 and len(result.json()) == 1
    answer = data["client"].post("/answers", json={"question": "预约", "top_k": 1})
    assert answer.status_code == 200 and len(answer.json()["sources"]) == 1


def test_fourteen_routes_and_common_contract(dataset):
    client = dataset["client"]
    paths = app.openapi()["paths"]
    assert sum(len(verbs) for verbs in paths.values()) == 14
    assert get(client, "/health") == {"status": "ok"}
    page = get(client, "/documents?page_size=1")
    assert page["total"] == 2 and len(page["items"]) == 1
    doc = page["items"][0]
    assert doc["title"] == "one" and doc["updatedAt"].endswith("+08:00")
    assert doc["id"] == "1" and doc["available"]
    full = get(client, "/documents/1")
    assert full["markdown"] == dataset["text"]
    assert len(full["assets"]) == 1 and full["assets"][0]["path"] == "figure.png"
    asset = client.get("/documents/1/assets/" + full["assets"][0]["id"])
    assert asset.status_code == 200 and asset.headers["content-type"] == "image/png"
    assert asset.content.startswith(b"\x89PNG")
    missing = get(client, "/documents/2")
    assert not missing["available"] and missing["markdown"] == ""
    result = client.post("/search", json={"query": "  预约  "}).json()
    assert len(result) == 2 and result[0]["rank"] == 1
    assert result[0]["summary"] != result[0]["excerpt"]
    source = result[0]
    params = {key: source[key] for key in ("identity", "version", "hash")}
    assert get(client, "/documents/1/chunks/11", params=params) == {
        key: value for key, value in source.items() if key not in ("rank", "summary")
    }
    answer = client.post("/answers", json={"question": "预约时间？"}).json()
    assert answer["status"] == "answered"
    assert answer["sources"][0]["text"] == source["excerpt"]
    assert answer["sources"][0]["document_version"] == doc["version"]
    concept = get(client, "/concepts?query=预约")["items"][0]
    assert set(concept["aliases"]) == {"预约", "预约窗口"}
    cid = concept["id"]
    neighborhood = get(client, f"/concepts/{cid}/neighborhood")
    assert len(neighborhood["nodes"]) == 2 and len(neighborhood["relations"]) == 2
    assert {r["evidenceState"] for r in neighborhood["relations"]} == {
        "available",
        "mentions",
    }
    assert not neighborhood["truncated"]
    relation = next(
        r for r in neighborhood["relations"] if r["description"] == "限制预约时间"
    )
    evidence = get(client, f"/relations/{relation['id']}/evidence?page_size=1&page=2")
    assert evidence["total"] == 2 and evidence["state"] == "available"
    first = get(client, f"/relations/{relation['id']}/evidence")["items"][0]
    assert set(first["roles"]) in ({"both", "source"}, {"target"})
    docs = get(client, f"/concepts/{cid}/documents")
    assert docs["total"] == 1 and "mention" in docs["items"][0]
    assert (
        get(
            client,
            "/documents/1/concepts",
            params={"identity": doc["identity"], "version": doc["version"]},
        )["items"][0]["id"]
        == cid
    )


@pytest.mark.parametrize(
    "path",
    [
        "/documents?page=0",
        "/documents?page_size=101",
        "/documents?sort=bad",
        "/concepts?limit=0",
        "/concepts?limit=51",
        "/documents/1/chunks/11",
        "/documents/1/concepts",
        "/documents?ids=" + ",".join(map(str, range(21))),
        "/concepts/none/documents?page_size=101",
        "/relations/none/evidence?page=-1",
    ],
)
def test_query_errors_are_uniform(dataset, path):
    response = dataset["client"].get(path)
    assert response.status_code == 422
    assert set(response.json()) == {"code", "message", "requestId"}
    assert response.headers["x-request-id"] == response.json()["requestId"]


@pytest.mark.parametrize(
    "path,body",
    [
        ("/search", {"query": " "}),
        ("/search", {"query": "x", "top_k": 6}),
        ("/search", {"query": "x", "top_k": True}),
        ("/answers", {"question": "x", "top_k": 2.0}),
        ("/answers", {"question": "x" * 201}),
        ("/answers", {"question": "x", "extra": 1}),
    ],
)
def test_body_validation(dataset, path, body):
    assert dataset["client"].post(path, json=body).status_code == 422
    dataset["model"].assert_not_called()


def test_paging_literal_filters_and_empty_flags(dataset):
    client = dataset["client"]
    assert (
        get(client, "/documents?ids=2,1,2,missing&page_size=1")["items"][0]["id"] == "2"
    )
    page = get(client, "/documents?ids=2,1,2&page=2&page_size=1")
    assert page["total"] == 2 and page["items"][0]["id"] == "1"
    assert get(client, "/documents?name=%25")["total"] == 0
    assert get(client, "/documents?name=one")["total"] == 1
    assert get(client, "/documents?page=10")["items"] == []
    concepts = get(client, "/concepts?query=nonexistent")
    assert concepts == {"items": [], "hasMore": False, "empty": False}
    assert get(client, "/concepts?limit=1")["hasMore"]


def test_identity_version_and_hash_errors(dataset):
    client = dataset["client"]
    source = reader_service.build_sources([("1", "11")])[("1", "11")]
    params = {key: source[key] for key in ("identity", "version", "hash")}
    for key, code in (
        ("identity", "identity_changed"),
        ("version", "version_changed"),
        ("hash", "chunk_changed"),
    ):
        response = client.get("/documents/1/chunks/11", params={**params, key: "wrong"})
        assert response.status_code == 409 and response.json()["code"] == code
        assert "笔记" not in response.json()["message"]
    assert client.get("/documents/2/chunks/11", params=params).status_code == 409
    assert client.get("/documents/1/assets/unregistered").status_code == 404
    assert client.get("/documents/missing").status_code == 404
    assert client.get("/concepts/missing/neighborhood").status_code == 404
    assert client.get("/relations/missing/evidence").status_code == 404


def test_search_deduplicates_and_rejects_stale_vectors(dataset):
    client = dataset["client"]
    dataset["vectors"].insert(0, dataset["vectors"][0])
    result = client.post("/search", json={"query": "预约"}).json()
    assert [row["rank"] for row in result] == [1, 2]
    dataset["vectors"][0]["metadata"] = replace(
        dataset["vectors"][0]["metadata"], document_id=999
    )
    assert [
        hit.document_chunk_id
        for hit in search_aggregate.validate_units(dataset["vectors"])
    ] == [12]
    result = client.post("/search", json={"query": "预约"}).json()
    # The stale index entry is rejected; the same valid chunk can independently
    # be recovered from the cached concept's current, verified knowledge units.
    assert [row["chunkId"] for row in result] == ["12", "11"]
    dataset["vectors"].clear()
    assert client.post("/search", json={"query": "无结果"}).json() == []
    assert client.post("/answers", json={"question": "无结果"}).json() == {
        "status": "insufficient_evidence",
        "claims": [],
        "sources": [],
    }
    dataset["model"].assert_not_called()
    with sqlite3.connect(dataset["db"]) as conn:
        assert conn.execute(
            "SELECT query,result_count FROM search_sessions ORDER BY id"
        ).fetchall() == [("预约", 2), ("预约", 2), ("无结果", 0)]
        assert conn.execute(
            "SELECT document_chunk_id,rank FROM search_results ORDER BY id"
        ).fetchall() == [(11, 1), (12, 2), (12, 1), (11, 2)]


def test_search_saves_final_results_scores_and_keeps_business_data_unchanged(dataset):
    with sqlite3.connect(dataset["db"]) as conn:
        tables = [
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
            if row[0] not in {"search_sessions", "search_results"}
        ]
        before = {
            table: conn.execute(f'SELECT * FROM "{table}"').fetchall()
            for table in tables
        }
        schema = conn.execute(
            "SELECT name,sql FROM sqlite_master ORDER BY name"
        ).fetchall()
    # The earlier vector candidate has no matching current SQLite unit.
    dataset["vectors"].insert(
        0, {**dataset["vectors"][0], "id": "999", "distance": 0.01}
    )
    response = dataset["client"].post("/search", json={"query": "  预约  ", "top_k": 1})
    assert response.status_code == 200
    assert [row["chunkId"] for row in response.json()] == ["11"]
    with sqlite3.connect(dataset["db"]) as conn:
        session_id, query, count = conn.execute(
            "SELECT session_id,query,result_count FROM search_sessions"
        ).fetchone()
        assert session_id and query == "预约" and count == 1
        rows = conn.execute(
            "SELECT session_id,document_id,document_chunk_id,rank,score,raw_score,"
            "retrieval_type,source_type FROM search_results"
        ).fetchall()
        assert len(rows) == 1
        assert rows[0][:4] == (session_id, 1, 11, 1)
        assert rows[0][4:6] == pytest.approx((2 / 61, 2 / 61))
        assert rows[0][6:] == ("hybrid", "hybrid_knowledge")
        assert {
            table: conn.execute(f'SELECT * FROM "{table}"').fetchall()
            for table in tables
        } == before
        assert (
            conn.execute("SELECT name,sql FROM sqlite_master ORDER BY name").fetchall()
            == schema
        )


def test_search_session_and_results_roll_back_together(dataset):
    with sqlite3.connect(dataset["db"]) as conn:
        conn.executescript("""
        CREATE TRIGGER reject_second_result BEFORE INSERT ON search_results
        WHEN NEW.rank=2 BEGIN SELECT RAISE(ABORT,'result write failed'); END;
        """)
    response = dataset["client"].post("/search", json={"query": "预约"})
    assert response.status_code == 500
    with sqlite3.connect(dataset["db"]) as conn:
        assert conn.execute("SELECT count(*) FROM search_sessions").fetchone()[0] == 0
        assert conn.execute("SELECT count(*) FROM search_results").fetchone()[0] == 0


@pytest.mark.parametrize(
    "answer",
    [
        {"status": "answered", "claims": [{"text": "伪造", "source_ids": ["S999"]}]},
        {"status": "answered", "claims": []},
        {
            "status": "insufficient_evidence",
            "claims": [{"text": "矛盾", "source_ids": ["S1"]}],
        },
        {"invalid": "json"},
    ],
)
def test_bad_model_output_is_failure(dataset, answer):
    dataset["model"].return_value = answer
    response = dataset["client"].post("/answers", json={"question": "问题"})
    assert response.status_code == 500
    assert response.json()["code"] == "internal_error"


def test_execution_failure_and_model_insufficiency(dataset, monkeypatch):
    client = dataset["client"]
    dataset["model"].return_value = {"status": "insufficient_evidence", "claims": []}
    response = client.post("/answers", json={"question": "问题"})
    assert (
        response.status_code == 200
        and response.json()["status"] == "insufficient_evidence"
    )
    dataset["model"].side_effect = RuntimeError("credentials must not leak")
    response = client.post("/answers", json={"question": "问题"})
    assert response.status_code == 500 and "credentials" not in response.text
    monkeypatch.setattr(
        search_aggregate, "query_vectors", Mock(side_effect=RuntimeError("offline"))
    )
    assert client.post("/search", json={"query": "问题"}).status_code == 500
    with sqlite3.connect(dataset["db"]) as conn:
        assert conn.execute("SELECT count(*) FROM search_sessions").fetchone()[0] == 0
        assert conn.execute("SELECT count(*) FROM search_results").fetchone()[0] == 0


def relation_id(client):
    rows = get(client, f"/concepts/{concept_key('预约规则')}/neighborhood")["relations"]
    return next(row["id"] for row in rows if row["description"] == "限制预约时间")


def test_updates_are_visible_without_publish_and_old_versions_conflict(dataset):
    client = dataset["client"]
    before = get(client, "/documents/1")
    rid = relation_id(client)
    updated = "# 新规则\n\n访客现在提前五天预约。\n"
    (dataset["root"] / "one.md").write_text(updated)
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute(
            "UPDATE documents SET content_hash=?, "
            "updated_at='2026-10-20 08:00:00' WHERE id=1",
            (md5(updated),),
        )
        conn.execute(
            "UPDATE document_chunks SET content=?,content_hash=?, "
            "updated_at='2026-10-20 08:00:00' WHERE id=11",
            ("现在提前五天预约。", md5("现在提前五天预约。")),
        )
    after = get(client, "/documents/1")
    assert (
        after["identity"] == before["identity"]
        and after["version"] != before["version"]
    )
    assert after["markdown"] == updated
    stale = client.get(
        "/documents/1/concepts",
        params={"identity": after["identity"], "version": after["version"]},
    )
    assert stale.status_code == 409 and stale.json()["code"] == "graph_outdated"
    articles = get(client, f"/concepts/{concept_key('预约规则')}/documents")
    assert articles["items"][0]["version"] == before["version"]
    assert (
        not articles["items"][0]["available"] and "mention" not in articles["items"][0]
    )
    assert (
        client.get(
            "/documents/1/concepts",
            params={"identity": before["identity"], "version": before["version"]},
        ).status_code
        == 409
    )
    assert client.post("/search", json={"query": "预约"}).json() == []
    evidence = get(client, f"/relations/{rid}/evidence")
    changed = [
        item for item in evidence["items"] if item["source"]["documentId"] == "1"
    ]
    assert changed and all(item["availability"] == "changed" for item in changed)
    assert all(item["source"]["excerpt"] == "" for item in changed)
    # Once the existing ingestion records are updated, the new text is usable.
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute(
            "UPDATE relation_evidence SET updated_at='2026-10-20 08:01:00' "
            "WHERE document_id=1"
        )
    evidence = get(client, f"/relations/{rid}/evidence")
    assert any(
        item["availability"] == "available"
        and item["source"]["excerpt"] == "现在提前五天预约。"
        for item in evidence["items"]
    )


def test_deleted_and_reused_ids_do_not_return_stale_sources(dataset):
    client = dataset["client"]
    before = get(client, "/documents/1")
    rid = relation_id(client)
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute("DELETE FROM documents WHERE id=1")
    assert client.get("/documents/1").status_code == 404
    evidence = get(client, f"/relations/{rid}/evidence")
    assert any(
        item["availability"] == "removed" and item["source"]["excerpt"] == ""
        for item in evidence["items"]
    )
    new_text = "# 其他资料\n无关内容\n"
    (dataset["root"] / "other.md").write_text(new_text)
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute(
            "INSERT INTO documents VALUES (1,'other.md',?,?,'2026-10-20','2026-10-20')",
            (md5("other.md"), md5(new_text)),
        )
        conn.execute(
            "UPDATE document_chunks SET content='无关内容',content_hash=?, "
            "updated_at='2026-10-20' WHERE id=11",
            (md5("无关内容"),),
        )
    after = get(client, "/documents/1")
    assert after["identity"] != before["identity"]
    assert client.post("/search", json={"query": "预约"}).json() == []
    evidence = get(client, f"/relations/{rid}/evidence")
    assert all(item["source"]["excerpt"] != "无关内容" for item in evidence["items"])


def test_startup_graph_changes_only_after_restart_and_clips_subgraph(dataset):
    client = dataset["client"]
    path = f"/concepts/{concept_key('预约规则')}/neighborhood"
    before = get(client, path)
    assert before == get(client, path)
    with sqlite3.connect(dataset["db"]) as conn:
        conn.executemany(
            "INSERT INTO concept_relations"
            "(id,source_concept,target_concept,relation,relation_type) "
            "VALUES (?,?,?,?,?)",
            [
                (
                    100 + index * 3 + role,
                    "预约规则",
                    f"邻居{index:02}",
                    f"关系{role}",
                    "cross_document",
                )
                for index in range(40)
                for role in range(3)
            ],
        )
    # Each running application retains the graph it built at startup.
    assert get(client, path) == before
    assert get(client, "/concepts?query=邻居")["items"] == []
    assert dataset["load_graph"].call_count == 1
    with TestClient(app) as restarted:
        after = get(restarted, path)
        assert after["version"] != before["version"] and after == get(restarted, path)
        assert (
            after["truncated"]
            and after["totalNodes"] == 42
            and after["totalRelations"] == 122
        )
        assert len(after["nodes"]) <= 30 and len(after["relations"]) == 60
        ids = {node["id"] for node in after["nodes"]}
        assert all(
            edge["source"] in ids and edge["target"] in ids
            for edge in after["relations"]
        )
        assert get(restarted, "/concepts?query=邻居")["items"]
        assert dataset["load_graph"].call_count == 2
    # A distinct lifespan's graph never overwrites this client's request state.
    assert get(client, path) == before


def test_relation_id_signature_rejects_reused_row(dataset):
    client = dataset["client"]
    rid = relation_id(client)
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute("UPDATE concept_relations SET relation='另一条关系' WHERE id=1")
    assert client.get(f"/relations/{rid}/evidence").status_code == 404


def test_concept_names_trim_whitespace_without_extra_mapping(dataset):
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute(
            "UPDATE document_chunk_concepts SET normalized_concept=' 预约规则 ' "
            "WHERE normalized_concept='预约规则'"
        )
        conn.execute(
            "UPDATE concept_relations SET source_concept=' 预约规则 ' WHERE id=1"
        )
    with TestClient(app) as client:
        concepts = get(client, "/concepts?query=预约窗口")["items"]
        assert len(concepts) == 1 and concepts[0]["id"] == concept_key("预约规则")
        graph = get(client, f"/concepts/{concepts[0]['id']}/neighborhood")
        assert len(graph["nodes"]) == 2 and len(graph["relations"]) == 2


def test_full_text_missing_changed_and_recovered_without_database_writes(dataset):
    client = dataset["client"]
    before = get(client, "/documents/2")
    (dataset["root"] / "missing.md").write_text(
        "# 找回的标题\n\n没有全文但保留核实过的分块。\n"
    )
    after = get(client, "/documents/2")
    assert (
        before["identity"] == after["identity"]
        and before["version"] == after["version"]
    )
    assert after["available"] and not before["available"]
    source = reader_service.build_sources([("2", "21")])[("2", "21")]
    assert source["anchor"] == "section-0-找回的标题"
    (dataset["root"] / "missing.md").write_text("文件改动但尚未入库")
    assert not get(client, "/documents/2")["available"]
    assert get(client, "/documents/2")["markdown"] == ""
    assert not get(client, "/documents?ids=2")["items"][0]["available"]


def test_missing_evidence_returns_no_invented_history(dataset):
    client = dataset["client"]
    rid = relation_id(client)
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute("DELETE FROM document_chunks WHERE id IN (11,21)")
    evidence = get(client, f"/relations/{rid}/evidence?page_size=1&page=2")
    assert evidence["state"] == "invalid" and evidence["total"] == 2
    assert all(
        item["availability"] == "removed" and item["source"]["excerpt"] == ""
        for item in evidence["items"]
    )


def test_assets_are_document_scoped_and_revalidated(dataset):
    client = dataset["client"]
    asset = get(client, "/documents/1")["assets"][0]["id"]
    assert client.get(f"/documents/2/assets/{asset}").status_code == 404
    (dataset["root"] / "figure.png").write_bytes(b"changed")
    assert client.get(f"/documents/1/assets/{asset}").status_code == 404
    (dataset["root"] / "figure.png").unlink()
    (dataset["root"] / "figure.png").symlink_to(dataset["root"].parent / "outside.png")
    assert client.get(f"/documents/1/assets/{asset}").status_code == 404


def test_offsets_handle_overlap_and_duplicate_headings():
    text = "# 章节\n\n甲。  \n乙。\n\n## 重复\n丙。\n## 重复\n丁。"
    start, end, anchor = locate(text, "甲。\n乙。")
    assert " ".join(text[start:end].split()) == "甲。 乙。"
    assert anchor == "section-0-章节"
    assert locate(text, "丁。")[2] == "section-2-重复"
    assert locate("重复\n重复", "重复") == (None, None, "")


def test_reads_and_answers_are_read_only_and_legacy_imports_are_reviewed(dataset):
    before = dataset["db"].read_bytes()
    with sqlite3.connect(dataset["db"]) as conn:
        schema = conn.execute(
            "SELECT name,sql FROM sqlite_master ORDER BY name"
        ).fetchall()
    client = dataset["client"]
    doc = get(client, "/documents/1")
    get(client, "/documents")
    get(client, "/concepts")
    overview = get(client, "/graph/overview")
    get(client, f"/graph/groups/{overview['items'][0]['id']}/concepts")
    cid = concept_key("预约规则")
    graph = get(client, f"/concepts/{cid}/neighborhood")
    get(client, f"/concepts/{cid}/documents")
    get(client, f"/relations/{graph['relations'][0]['id']}/evidence")
    get(
        client,
        "/documents/1/concepts",
        params={"identity": doc["identity"], "version": doc["version"]},
    )
    client.post("/answers", json={"question": "预约"})
    assert dataset["db"].read_bytes() == before
    with sqlite3.connect(dataset["db"]) as conn:
        assert (
            conn.execute("SELECT name,sql FROM sqlite_master ORDER BY name").fetchall()
            == schema
        )
        assert not conn.execute(
            "SELECT name FROM sqlite_master WHERE name LIKE 'ng_%'"
        ).fetchall()
    allowed = {
        "src.config.config",
        "src.config.logging_config",
        "src.get_sqlite_connection",
        "src.get_chroma_collection",
        "src.embedding.getEmbedding",
        "src.util.callDashscopellm",
        "src.util.getHashValue",
        "src.repository.search_results",
        "src.repository.search_sessions",
        "src.retrieval.search_result",
        "src.retrieval.chroma_search",
        "src.retrieval.es_search",
        "src.retrieval.hybrid_search",
        "src.retrieval.graph_search",
    }
    for path in Path("src/application").rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text())):
            modules = (
                [node.module or ""]
                if isinstance(node, ast.ImportFrom)
                else [alias.name for alias in node.names]
                if isinstance(node, ast.Import)
                else []
            )
            for module in modules:
                if module == "src.rag_answer" and isinstance(node, ast.ImportFrom):
                    assert {alias.name for alias in node.names} <= {
                        "LLMAnswer",
                        "validate_draft",
                    }
                    continue
                if module.startswith("src.") and not module.startswith(
                    "src.application"
                ):
                    assert module in allowed, (path, module)


def test_graph_is_frozen_directed_multigraph_and_reused_in_memory(dataset, monkeypatch):
    snapshot = dataset["snapshot"]
    graph = snapshot.graph
    assert isinstance(graph, nx.MultiDiGraph)
    assert graph.is_directed() and graph.is_multigraph() and nx.is_frozen(graph)
    assert graph.nodes[document_node("1")]["kind"] == "document"
    center, target = concept_key("预约规则"), concept_key("访客")
    assert graph.has_edge(center, target) and graph.has_edge(target, center)
    assert graph.edges[document_node("1"), center, "mentions"]["chunks"] == (
        ("11", md5("访客可以提前三天预约。")),
        ("12", md5("第二节。")),
    )
    with pytest.raises(nx.NetworkXError):
        graph.add_node("accidental-mutation")
    monkeypatch.setattr(
        graph_service,
        "build_overview",
        Mock(side_effect=AssertionError("Request rebuilt global groups")),
    )
    monkeypatch.setattr(
        graph_aggregate,
        "graph_version",
        Mock(side_effect=AssertionError("Request rebuilt graph version")),
    )
    for _ in range(3):
        assert get(dataset["client"], "/graph/overview")["version"] == snapshot.version
        concepts = get(dataset["client"], "/concepts?query=预约")
        neighborhood = get(dataset["client"], f"/concepts/{center}/neighborhood")
        assert concepts["items"][0]["id"] == center
        assert neighborhood["version"] == snapshot.version
        assert len(neighborhood["nodes"]) == 2 and len(neighborhood["relations"]) == 2
    assert dataset["load_graph"].call_count == 1
    assert app.state.graph_snapshot is snapshot


def test_overview_covers_all_concepts_and_keeps_directed_parallel_relation_counts(
    dataset,
):
    client = dataset["client"]
    overview = get(client, "/graph/overview")
    assert overview["conceptCount"] == 2 and overview["relationCount"] == 2
    assert overview["documentCount"] == 2 and overview["isolatedCount"] == 0
    assert overview["total"] == 1
    group = overview["items"][0]
    assert group["conceptCount"] == 2 and group["relationCount"] == 2
    assert group["documentCount"] == 2 and not group["isolated"]
    assert {c["id"] for c in group["representatives"]} == {
        concept_key("预约规则"),
        concept_key("访客"),
    }
    detail = get(client, f"/graph/groups/{group['id']}/concepts?name=预约窗口")
    assert detail["total"] == 1 and detail["items"][0]["name"] == "预约规则"
    assert detail["version"] == overview["version"]
    assert get(client, "/graph/overview?page=2")["items"] == []
    assert client.get("/graph/groups/missing/concepts").status_code == 404
    assert client.get("/graph/overview?page_size=13").status_code == 422
    assert client.get("/graph/groups/missing/concepts?page_size=51").status_code == 422


def test_overview_is_deterministic_and_isolated_concepts_are_bounded_and_pageable(
    dataset,
):
    snapshot = dataset["snapshot"]
    graph = nx.MultiDiGraph(snapshot.graph)
    isolated = [concept_key(f"独立概念 {index:02}") for index in range(35)]
    for index, key in enumerate(isolated):
        graph.add_node(
            key,
            kind="concept",
            name=f"独立概念 {index:02}",
            aliases=(),
            document_count=0,
        )
    snapshot = replace(
        snapshot,
        graph=nx.freeze(graph),
        concept_order=(*snapshot.concept_order, *isolated),
    )
    overview = build_overview(snapshot)
    assert overview == build_overview(snapshot)
    assert overview.isolated_count == 35
    assert sum(len(group.concepts) for group in overview.groups) == 37
    assert len({key for group in overview.groups for key in group.concepts}) == 37
    assert all(len(group.concepts) for group in overview.groups)
    group = overview.groups[-1]
    assert group.isolated and group.name == "待连接概念"
    snapshot = replace(snapshot, overview=overview)
    first = graph_service.list_group_concepts(group.id, page=1, graph=snapshot)
    second = graph_service.list_group_concepts(group.id, page=2, graph=snapshot)
    assert (
        first["total"] == 35
        and len(first["items"]) == 20
        and len(second["items"]) == 15
    )
    assert {c["id"] for c in first["items"]}.isdisjoint(
        c["id"] for c in second["items"]
    )


def test_empty_overview_has_no_fake_groups():
    graph = nx.freeze(nx.MultiDiGraph())
    from src.application.graph_api.graph_state import GraphSnapshot

    snapshot = GraphSnapshot(graph, "empty", (), {}, frozenset())
    snapshot = replace(snapshot, overview=build_overview(snapshot))
    assert graph_service.get_overview(graph=snapshot) == {
        "items": [],
        "total": 0,
        "conceptCount": 0,
        "relationCount": 0,
        "documentCount": 0,
        "isolatedCount": 0,
        "version": "empty",
    }


def test_parallel_edges_and_reverse_direction_survive_startup(dataset):
    with sqlite3.connect(dataset["db"]) as conn:
        conn.execute(
            "INSERT INTO concept_relations"
            "(id,source_concept,target_concept,relation,relation_type) "
            "VALUES (10,'预约规则','访客','另一种关系','cross_document')"
        )
    with TestClient(app) as client:
        graph = app.state.graph_snapshot.graph
        source, target = concept_key("预约规则"), concept_key("访客")
        assert graph.number_of_edges(source, target) == 2
        assert graph.number_of_edges(target, source) == 1
        data = get(client, f"/concepts/{source}/neighborhood")
        assert data["totalRelations"] == 3 and len(data["relations"]) == 3
        forward = [edge for edge in data["relations"] if edge["source"] == source]
        assert len({edge["id"] for edge in forward}) == 2
        assert {edge["id"] for edge in forward} == set(graph[source][target])


def test_valid_empty_database_starts_with_an_empty_graph(dataset):
    with sqlite3.connect(dataset["db"]) as conn:
        for table in (
            "relation_evidence",
            "concept_relations",
            "document_chunk_concepts",
            "document_chunks",
            "documents",
        ):
            conn.execute(f"DELETE FROM {table}")
    with TestClient(app) as client:
        graph = app.state.graph_snapshot.graph
        assert graph.number_of_nodes() == 0 and graph.number_of_edges() == 0
        assert get(client, "/health") == {"status": "ok"}
        assert get(client, "/concepts") == {
            "items": [],
            "hasMore": False,
            "empty": True,
        }
        assert (
            client.get(f"/concepts/{concept_key('预约规则')}/neighborhood").status_code
            == 404
        )


def test_startup_failure_does_not_create_database_or_serve_partial_graph(
    tmp_path, monkeypatch
):
    path = tmp_path / "missing.db"
    monkeypatch.setattr(database, "SQLITE_TABLE", str(path))
    monkeypatch.setattr("src.application.app.setup_logging", Mock())
    with pytest.raises(sqlite3.OperationalError):
        with TestClient(app):
            pytest.fail("API started without a complete startup graph")
    assert not path.exists()
    assert app.state.graph_snapshot is None
