from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from src.application.graph_api.graph_api import Graph

from . import search_service
from .search_models import AnswerResponse, SearchResult

router = APIRouter()


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=200)
    top_k: int = Field(strict=True, ge=1, le=5, default=5)


class AnswersRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    question: str = Field(min_length=1, max_length=200)
    top_k: int = Field(strict=True, ge=1, le=5, default=5)


@router.post("/search", response_model=list[SearchResult])
def search(body: SearchRequest, graph: Graph):
    return search_service.search_documents(body.query, body.top_k, graph=graph)


@router.post("/answers", response_model=AnswerResponse)
def answers(body: AnswersRequest, graph: Graph):
    return search_service.answer_question(body.question, body.top_k, graph=graph)
