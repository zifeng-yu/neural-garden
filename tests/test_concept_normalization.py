import json
from types import SimpleNamespace

import pytest

import src.knowledgeGraph.concepts as normalization
from src.repository.document_insert_domain import InsertChunk, InsertConcepts
from src.util.getHashValue import get_hash_value


@pytest.mark.parametrize(
    "result,evidence,expected,invalid",
    [
        (["中央银行"], True, "中央银行", False),
        ([], True, "央行", False),
        (["货币政策"], True, "央行", True),
        (["中央银行", "货币政策"], True, "央行", True),
        ("中央银行", True, "央行", True),
        ({"canonical": "中央银行"}, True, "央行", True),
        ([None], True, "央行", True),
        (None, True, "央行", True),
        (["中央银行"], False, "央行", True),
    ],
)
def test_external_match_only_accepts_provided_names(
    monkeypatch, caplog, result, evidence, expected, invalid
):
    caplog.set_level("INFO")
    monkeypatch.setattr(
        normalization,
        "search_by_threshold_concept",
        lambda **kwargs: [SimpleNamespace(normalized_concept="中央银行")],
    )
    monkeypatch.setattr(
        normalization,
        "query_by_normalized_concept",
        lambda name: [SimpleNamespace(document_chunk_id=1)] if evidence else [],
    )
    monkeypatch.setattr(
        normalization,
        "query_by_ids_chunks",
        lambda ids: [SimpleNamespace(content="中央银行实施货币政策")],
    )

    def match(**kwargs):
        assert kwargs["similarity_concepts"] == (
            [("中央银行", ["中央银行实施货币政策"])] if evidence else []
        )
        return result

    monkeypatch.setattr(normalization, "extract_max_similarity_concept", match)
    concept = InsertConcepts("央行", "央行", get_hash_value("央行"))
    chunk = InsertChunk(1, "央行实施货币政策", "hash", concepts=[concept])
    normalization.normalized_concept([chunk])
    assert concept.concept == "央行"
    assert concept.normalized_concept == expected
    assert concept.normalized_concept_hash == get_hash_value(expected)
    assert ("Concept match rejected" in caplog.text) == invalid
    events = [
        json.loads(record.getMessage()[6:])
        for record in caplog.records
        if record.getMessage().startswith("INDEX ")
    ]
    final = next(
        e for e in events if e["stage"] == "normalize_concept" and e["event"] == "end"
    )
    assert final["matched"] == (expected != "央行")
    assert final["merged"] == (expected != "央行")
