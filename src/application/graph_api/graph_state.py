"""Process-lifetime graph state created before the API accepts requests."""

from collections.abc import Mapping
from dataclasses import dataclass

import networkx as nx


@dataclass(frozen=True)
class ConceptGroup:
    id: str
    name: str
    concepts: tuple[str, ...]
    relation_count: int
    document_count: int
    isolated: bool = False


@dataclass(frozen=True)
class GraphOverview:
    groups: tuple[ConceptGroup, ...]
    by_id: Mapping[str, ConceptGroup]
    isolated_count: int


@dataclass(frozen=True)
class GraphSnapshot:
    graph: nx.MultiDiGraph
    version: str
    concept_order: tuple[str, ...]
    relation_endpoints: Mapping[str, tuple[str, str]]
    latest_documents: frozenset[str]
    overview: GraphOverview | None = None


def document_node(document_id):
    return "document:" + str(document_id)
