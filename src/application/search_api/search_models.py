from typing import Literal

from pydantic import BaseModel

from src.application.reader_api.reader_models import Source


class SearchResult(Source):
    summary: str
    rank: int


class AnswerClaim(BaseModel):
    text: str
    source_ids: list[str]


class AnswerSource(BaseModel):
    source_id: str
    document_id: str | int
    chunk_id: str | int
    content_hash: str
    text: str
    title: str
    document_identity: str
    document_version: str
    anchor: str


class AnswerResponse(BaseModel):
    status: Literal["answered", "insufficient_evidence"]
    claims: list[AnswerClaim]
    sources: list[AnswerSource]
