"""API 检索数量校验与引用数据保留的离线测试。"""

from unittest.mock import Mock

from fastapi.testclient import TestClient
from pytest import MonkeyPatch

import src.application.app as api
from src.application.graph_api import graph_aggregate
from src.application.search_api import search_service


def test_rejects_float_top_k(monkeypatch: MonkeyPatch):
    monkeypatch.setattr(api, "setup_logging", Mock())
    monkeypatch.setattr(
        graph_aggregate,
        "load_graph_data",
        Mock(
            return_value={
                "documents": [],
                "mentions": [],
                "relations": [],
                "version": "g-test",
            }
        ),
    )
    backend = Mock()
    monkeypatch.setattr(search_service, "answer_question", backend)
    with TestClient(api.app) as client:
        response = client.post("/answers", json={"question": "我的问题", "top_k": 1.0})
        assert response.status_code == 422
        backend.assert_not_called()


def test_preserves_citation_data(monkeypatch: MonkeyPatch):
    monkeypatch.setattr(api, "setup_logging", Mock())
    monkeypatch.setattr(
        graph_aggregate,
        "load_graph_data",
        Mock(
            return_value={
                "documents": [],
                "mentions": [],
                "relations": [],
                "version": "g-test",
            }
        ),
    )
    backend = Mock()
    monkeypatch.setattr(search_service, "answer_question", backend)
    payload: dict = {
        "status": "answered",
        "claims": [{"text": "访客可以提前三天预约。", "source_ids": ["S2"]}],
        "sources": [
            {
                "source_id": "S1",
                "document_id": 1,
                "chunk_id": 10,
                "content_hash": "hash10",
                "text": "其他相关资料",
            },
            {
                "source_id": "S2",
                "document_id": 1,
                "chunk_id": 20,
                "content_hash": "hash20",
                "text": "访客预约窗口为三天。",
            },
        ],
    }
    for source in payload["sources"]:
        source.update(
            title="资料标题",
            document_identity="identity",
            document_version="version",
            anchor="",
        )
    backend.return_value = payload
    with TestClient(api.app) as client:
        response = client.post(
            "/answers",
            json={"question": "根据"},
        )
        assert response.status_code == 200
        assert response.json() == payload
