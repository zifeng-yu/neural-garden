from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from src.application.common import ApplicationError

from . import graph_service
from .graph_models import (
    ConceptDocumentsResponse,
    ConceptSearchResponse,
    DocumentConceptsResponse,
    GraphOverviewResponse,
    GroupConceptsResponse,
    NeighborhoodResponse,
    RelationEvidenceResponse,
)
from .graph_state import GraphSnapshot

router = APIRouter()
PageNumber = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]
Identity = Annotated[str, Query(min_length=1)]


def graph_snapshot(request: Request):
    snapshot = getattr(request.state, "graph_snapshot", None)
    if snapshot is None:
        raise ApplicationError(500, "graph_not_initialized", "图谱尚未初始化")
    return snapshot


Graph = Annotated[GraphSnapshot, Depends(graph_snapshot)]


@router.get("/graph/overview", response_model=GraphOverviewResponse)
def overview(
    graph: Graph,
    page: PageNumber = 1,
    page_size: Annotated[int, Query(ge=1, le=12)] = 8,
):
    return graph_service.get_overview(page, page_size, graph=graph)


@router.get("/graph/groups/{id}/concepts", response_model=GroupConceptsResponse)
def group_concepts(
    id: str,
    graph: Graph,
    name: str = "",
    page: PageNumber = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
):
    return graph_service.list_group_concepts(
        id, name.strip(), page, page_size, graph=graph
    )


@router.get("/concepts", response_model=ConceptSearchResponse)
def concepts(
    graph: Graph, query: str = "", limit: Annotated[int, Query(ge=1, le=50)] = 10
):
    return graph_service.search_concepts(query.strip(), limit, graph=graph)


@router.get(
    "/concepts/{id}/neighborhood",
    response_model=NeighborhoodResponse,
    response_model_exclude_none=True,
)
def neighborhood(id: str, graph: Graph):
    return graph_service.get_neighborhood(id, graph=graph)


@router.get(
    "/concepts/{id}/documents",
    response_model=ConceptDocumentsResponse,
    response_model_exclude_none=True,
)
def concept_documents(
    id: str, graph: Graph, page: PageNumber = 1, page_size: PageSize = 10
):
    return graph_service.list_concept_documents(id, page, page_size, graph=graph)


@router.get(
    "/relations/{id}/evidence",
    response_model=RelationEvidenceResponse,
    response_model_exclude_none=True,
)
def evidence(id: str, graph: Graph, page: PageNumber = 1, page_size: PageSize = 5):
    return graph_service.list_relation_evidence(id, page, page_size, graph=graph)


@router.get("/documents/{id}/concepts", response_model=DocumentConceptsResponse)
def document_concepts(
    id: str,
    graph: Graph,
    identity: Identity,
    version: Identity,
    name: str = "",
    page: PageNumber = 1,
    page_size: PageSize = 20,
):
    return graph_service.list_document_concepts(
        id, identity, version, name.strip(), page, page_size, graph=graph
    )
