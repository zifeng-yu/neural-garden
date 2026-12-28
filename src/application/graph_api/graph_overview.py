"""Build a small, cached overview without sending the complete graph to clients."""

from collections import Counter, defaultdict
from types import MappingProxyType

import networkx as nx

from src.application.common import digest

from .graph_state import ConceptGroup, GraphOverview, GraphSnapshot


def build_overview(snapshot: GraphSnapshot) -> GraphOverview:
    graph = snapshot.graph
    # Direction and parallel records remain in the original MultiDiGraph. Only
    # grouping uses an undirected, unweighted projection, discarded after startup.
    topology = nx.Graph(
        (source, target)
        for source, target, data in graph.edges(data=True)
        if data["kind"] == "relation"
    )
    communities = (
        nx.community.louvain_communities(topology, weight=None, seed=42)
        if topology.number_of_edges()
        else []
    )
    isolated = set(snapshot.concept_order) - topology.nodes
    if isolated:
        communities.append(isolated)
    membership = {
        concept: index
        for index, community in enumerate(communities)
        for concept in community
    }
    relations: Counter[int] = Counter()
    documents = defaultdict(set)
    for source, target, data in graph.edges(data=True):
        if data["kind"] == "relation":
            index = membership[source]
            if index == membership[target]:
                relations[index] += 1
        elif source in snapshot.latest_documents:
            documents[membership[target]].add(source)
    groups = []
    for index, community in enumerate(communities):
        members = tuple(
            sorted(
                community,
                key=lambda key: (
                    -graph.nodes[key]["document_count"],
                    -topology.degree(key) if key in topology else 0,
                    graph.nodes[key]["name"],
                    key,
                ),
            )
        )
        is_isolated = community is isolated
        groups.append(
            ConceptGroup(
                id="group-" + digest("\0".join(sorted(members))),
                name=(
                    "待连接概念"
                    if is_isolated
                    else " · ".join(graph.nodes[key]["name"] for key in members[:3])
                ),
                concepts=members,
                relation_count=relations[index],
                document_count=len(documents[index]),
                isolated=is_isolated,
            )
        )
    groups.sort(
        key=lambda group: (
            group.isolated,
            -group.relation_count,
            -len(group.concepts),
            group.id,
        )
    )
    return GraphOverview(
        groups=tuple(groups),
        by_id=MappingProxyType({group.id: group for group in groups}),
        isolated_count=len(isolated),
    )
