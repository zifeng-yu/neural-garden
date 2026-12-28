import logging

import pytest

from src.knowledgeGraph import concepts_relation as relations


def test_mixed_relations_keep_valid_items_after_invalid_ones(monkeypatch, caplog):
    first = ["央行", "实施", "量化宽松"]
    last = ["量化宽松", "影响", "经济"]
    data = [
        first,
        "invalid",
        ["放弃", "思考", "导致", "罪恶"],
        ["央行", None, "经济"],
        last,
    ]
    monkeypatch.setattr(relations, "fetchLLM", lambda **kwargs: data)
    with caplog.at_level(logging.WARNING):
        result = relations.extract_relations_from_text("原文", ["央行", "经济"])
    assert result == [first, last]
    assert caplog.text.count("Relation item skipped") == 3
    assert "expected 3 elements, received 4" in caplog.text
    assert len(data) == 5


@pytest.mark.parametrize("data", [None, {}, "invalid", [], [["a", "b"]]])
def test_no_valid_relations_returns_empty_list(monkeypatch, data):
    monkeypatch.setattr(relations, "fetchLLM", lambda **kwargs: data)
    assert relations.extract_relations_from_text("原文", []) == []


def test_api_errors_still_propagate(monkeypatch):
    def fail(**kwargs):
        raise RuntimeError("Client error 401")

    monkeypatch.setattr(relations, "fetchLLM", fail)
    with pytest.raises(RuntimeError, match="401"):
        relations.extract_relations_from_text("原文", [])
