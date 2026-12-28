import logging
from collections import defaultdict
from dataclasses import replace
from time import perf_counter
from types import MappingProxyType

import networkx as nx

from src.application.common import ApplicationError, digest
from src.application.reader_api import reader_service
from src.retrieval.graph_search import _assember_searchResult_list

from . import graph_aggregate as aggregate
from .graph_ids import concept_key
from .graph_overview import build_overview
from .graph_state import GraphSnapshot, document_node

logger = logging.getLogger(__name__)


def initialize_graph():
    started = perf_counter()
    data = aggregate.load_graph_data()
    graph = nx.MultiDiGraph()
    latest = {}
    for row in data["documents"]:
        node = document_node(row["id"])
        graph.add_node(node, kind="document", record=MappingProxyType(dict(row)))
        previous = latest.get(row["file_name"])
        if previous is None or (row["updated_at"], row["id"]) > (
            previous["updated_at"],
            previous["id"],
        ):
            latest[row["file_name"]] = row
    latest_nodes = frozenset(document_node(row["id"]) for row in latest.values())
    aliases = defaultdict(set)
    mentions = defaultdict(dict)
    for row in data["mentions"]:
        name = row["normalized_concept"].strip()
        node = document_node(row["document_id"])
        if not name or node not in graph:
            continue
        key = concept_key(name)
        graph.add_node(key, kind="concept", name=name)
        alias = row["concept"].strip()
        if alias and alias != name:
            aliases[key].add(alias)
        mentions[(node, key)][row["document_chunk_id"]] = (
            row["split_no"],
            row["chunk_hash"],
        )
    for (node, key), chunks in mentions.items():
        ordered = sorted(chunks, key=lambda chunk: (chunks[chunk][0], chunk))
        graph.add_edge(
            node,
            key,
            key="mentions",
            kind="mentions",
            chunks=tuple((str(chunk), chunks[chunk][1]) for chunk in ordered),
        )
    relation_endpoints = {}
    for row in data["relations"]:
        record = aggregate.relation_row(row)
        source, target = record["source"], record["target"]
        graph.add_node(source, kind="concept", name=row["source_concept"].strip())
        graph.add_node(target, kind="concept", name=row["target_concept"].strip())
        graph.add_edge(
            source,
            target,
            key=record["id"],
            kind="relation",
            record=MappingProxyType(record),
        )
        relation_endpoints[record["id"]] = (source, target)
    concepts = [key for key, row in graph.nodes(data=True) if row["kind"] == "concept"]
    concepts.sort(key=lambda key: (graph.nodes[key]["name"], key))
    for key in concepts:
        graph.nodes[key]["aliases"] = tuple(sorted(aliases[key]))
        graph.nodes[key]["document_count"] = sum(
            1
            for node, _, edge in graph.in_edges(key, data=True)
            if edge["kind"] == "mentions" and node in latest_nodes
        )
    snapshot = GraphSnapshot(
        graph=nx.freeze(graph),
        version=data["version"],
        concept_order=tuple(concepts),
        relation_endpoints=MappingProxyType(relation_endpoints),
        latest_documents=latest_nodes,
    )
    snapshot = replace(snapshot, overview=build_overview(snapshot))
    logger.info(
        "启动内存图完成 nodes=%s edges=%s concepts=%s relations=%s elapsed=%.3fs",
        graph.number_of_nodes(),
        graph.number_of_edges(),
        len(concepts),
        len(relation_endpoints),
        perf_counter() - started,
    )
    return snapshot


def concept_dto(row):
    return {
        "id": row["id"],
        "name": row["name"],
        "aliases": row["aliases"],
        "documentCount": row["document_count"],
    }


def expand_search_candidates(hits, *, graph, limit):
    seeds, by_seed = aggregate.retrieval_context(graph, hits)
    relations = {row["id"]: row for rows in by_seed.values() for row in rows}
    evidence = aggregate.retrieval_evidence(list(relations.values()))
    sources = reader_service.build_sources(
        [pair for pairs in evidence.values() for pair in pairs]
    )
    valid_relations = {
        relation_id
        for relation_id, pairs in evidence.items()
        if any(pair in sources for pair in pairs)
    }
    direct, neighbors = aggregate.retrieval_units(
        graph, seeds, by_seed, valid_relations, limit
    )
    return _assember_searchResult_list(direct, neighbors, limit)


def require_concept(concept_id, graph):
    row = aggregate.get_concept(graph, concept_id)
    if row is None:
        raise ApplicationError(404, "concept_not_found", "概念不存在")
    return row


def search_concepts(query="", limit=10, *, graph):
    rows, more, empty = aggregate.search_concepts(graph, query, limit)
    return {
        "items": [concept_dto(row) for row in rows],
        "hasMore": more,
        "empty": empty,
    }


def get_overview(page=1, page_size=8, *, graph):
    groups, total = aggregate.overview_groups(graph, page, page_size)
    return {
        "items": [
            {
                "id": group.id,
                "name": group.name,
                "conceptCount": len(group.concepts),
                "relationCount": group.relation_count,
                "documentCount": group.document_count,
                "isolated": group.isolated,
                "representatives": [
                    concept_dto(aggregate.concept_row(graph, key))
                    for key in group.concepts[:3]
                ],
            }
            for group in groups
        ],
        "total": total,
        "conceptCount": len(graph.concept_order),
        "relationCount": len(graph.relation_endpoints),
        "documentCount": len(graph.latest_documents),
        "isolatedCount": graph.overview.isolated_count if graph.overview else 0,
        "version": graph.version,
    }


def list_group_concepts(group_id, name="", page=1, page_size=20, *, graph):
    group = graph.overview.by_id.get(group_id) if graph.overview else None
    if group is None:
        raise ApplicationError(404, "group_not_found", "概念群已变化，请返回全局预览")
    rows, total = aggregate.group_concepts(graph, group, name, page, page_size)
    return {
        "groupId": group.id,
        "name": group.name,
        "items": [concept_dto(row) for row in rows],
        "total": total,
        "conceptCount": len(group.concepts),
        "relationCount": group.relation_count,
        "documentCount": group.document_count,
        "version": graph.version,
    }


def get_neighborhood(concept_id, *, graph):
    require_concept(concept_id, graph)
    relations, concepts, version = aggregate.incident_relations(graph, concept_id)
    by_id = {row["id"]: row for row in concepts}
    neighbors = sorted(
        (row for row in concepts if row["id"] != concept_id),
        key=lambda row: (row["name"], row["id"]),
    )
    node_ids = {concept_id} | {row["id"] for row in neighbors[:29]}
    selected = [
        row
        for row in relations
        if row["source"] in node_ids and row["target"] in node_ids
    ][:60]
    # Drop neighbors whose sole relations were clipped at the relation limit.
    returned_ids = {concept_id} | {
        row[key] for row in selected for key in ("source", "target")
    }
    states = aggregate.evidence_states(selected)
    return {
        "center": concept_id,
        "version": version,
        "nodes": [
            concept_dto(by_id[key])
            for key in [
                concept_id,
                *[row["id"] for row in neighbors if row["id"] in returned_ids],
            ]
        ],
        "relations": [
            {
                "id": row["id"],
                "source": row["source"],
                "target": row["target"],
                "description": row["description"],
                "type": row["type"],
                "evidenceState": states[row["id"]],
            }
            for row in selected
        ],
        "truncated": len(selected) < len(relations)
        or len(returned_ids) < len(concepts),
        "totalNodes": len(concepts),
        "totalRelations": len(relations),
    }


def list_concept_documents(concept_id, page=1, page_size=10, *, graph):
    require_concept(concept_id, graph)
    rows, total = aggregate.concept_documents(graph, concept_id, page, page_size)
    sources = reader_service.build_sources(
        [(row["document_id"], row["mention_chunk"]) for row in rows]
    )
    metadata = reader_service.get_metadata_many(
        [str(row["document_id"]) for row in rows]
    )
    items = []
    for row in rows:
        cached = reader_service.document_item(row)
        live = metadata.get(str(row["document_id"]))
        item = (
            live
            if live and all(live[key] == cached[key] for key in ("identity", "version"))
            else cached
        )
        source = sources.get((str(row["document_id"]), str(row["mention_chunk"])))
        if (
            source
            and all(source[key] == item[key] for key in ("identity", "version"))
            and source["hash"] == row["mention_hash"]
        ):
            item["mention"] = source
        items.append(item)
    return {"items": items, "total": total}


def list_relation_evidence(relation_id, page=1, page_size=5, *, graph):
    relation = aggregate.get_relation(graph, relation_id)
    if relation is None:
        raise ApplicationError(404, "relation_not_found", "关系不存在")
    rows, total = aggregate.relation_evidence(relation, page, page_size)
    current = reader_service.build_sources(
        [(row["document_id"], row["chunk_id"]) for row in rows]
    )
    items = []
    for row in rows:
        availability = row["availability"]
        source = current.get((str(row["document_id"]), str(row["chunk_id"])))
        if source is None and availability == "available":
            availability = "changed"
        if availability != "available":
            # The original tables contain no historical source snapshot.
            source = {
                "id": digest(
                    f"unavailable:{relation_id}:{row['document_id']}:{row['chunk_id']}"
                ),
                "documentId": str(row["document_id"]),
                "chunkId": str(row["chunk_id"]),
                "identity": "",
                "version": "",
                "hash": "",
                "title": "历史来源不可用",
                "excerpt": "",
                "anchor": "",
            }
        item = {
            "relationId": relation_id,
            "source": source,
            "roles": row["roles"],
            "availability": availability,
        }
        if availability != "available":
            item["reason"] = (
                "原始来源已移除，原表未保留历史原文"
                if availability == "removed"
                else "来源已变化，原表未保留历史原文，无法核验原证据"
            )
        items.append(item)
    return {
        "relationId": relation_id,
        "state": aggregate.evidence_states([relation])[relation_id],
        "items": items,
        "total": total,
    }


def list_document_concepts(
    document_id, identity, version, name="", page=1, page_size=20, *, graph
):
    live = reader_service.verify_metadata(document_id, identity, version)
    cached = aggregate.cached_document(graph, document_id)
    cached_item = (
        reader_service.document_item(
            {**cached, "document_id": document_id, "available": False}
        )
        if cached
        else None
    )
    if cached_item is None or any(
        live[key] != cached_item[key] for key in ("identity", "version")
    ):
        raise ApplicationError(
            409, "graph_outdated", "资料已更新，请重启 API 加载最新图谱"
        )
    rows, total = aggregate.document_concepts(
        graph, document_id, identity, version, name, page, page_size
    )
    return {
        "identity": identity,
        "version": version,
        "items": [concept_dto(row) for row in rows],
        "total": total,
    }
