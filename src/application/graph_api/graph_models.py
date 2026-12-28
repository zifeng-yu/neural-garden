from typing import Literal

from pydantic import BaseModel

from src.application.reader_api.reader_models import DocumentItem, Source

EvidenceState = Literal["available", "mentions", "none", "invalid", "unknown"]


class Concept(BaseModel):
    id: str
    name: str
    aliases: list[str]
    documentCount: int | None = None


class ConceptSearchResponse(BaseModel):
    items: list[Concept]
    hasMore: bool
    empty: bool


class ConceptGroup(BaseModel):
    id: str
    name: str
    conceptCount: int
    relationCount: int
    documentCount: int
    isolated: bool
    representatives: list[Concept]


class GraphOverviewResponse(BaseModel):
    items: list[ConceptGroup]
    total: int
    conceptCount: int
    relationCount: int
    documentCount: int
    isolatedCount: int
    version: str


class GroupConceptsResponse(BaseModel):
    groupId: str
    name: str
    items: list[Concept]
    total: int
    conceptCount: int
    relationCount: int
    documentCount: int
    version: str


class Relation(BaseModel):
    id: str
    source: str
    target: str
    description: str
    type: str | None = None
    evidenceState: EvidenceState


class NeighborhoodResponse(BaseModel):
    center: str
    nodes: list[Concept]
    relations: list[Relation]
    version: str
    truncated: bool
    totalNodes: int | None = None
    totalRelations: int | None = None


class ConceptDocument(DocumentItem):
    mention: Source | None = None


class ConceptDocumentsResponse(BaseModel):
    items: list[ConceptDocument]
    total: int


class RelationEvidence(BaseModel):
    relationId: str
    source: Source
    roles: list[Literal["both", "source", "target"]]
    availability: Literal["available", "removed", "changed"]
    reason: str | None = None
    truncated: bool | None = None


class RelationEvidenceResponse(BaseModel):
    relationId: str
    state: EvidenceState
    items: list[RelationEvidence]
    total: int


class DocumentConceptsResponse(BaseModel):
    identity: str
    version: str
    items: list[Concept]
    total: int
