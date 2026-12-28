"""Load the startup graph from original tables; verify evidence read-only."""

import hashlib
import json
from contextlib import contextmanager
from itertools import zip_longest

from src.application.common import ApplicationError, placeholders
from src.get_sqlite_connection import get_sqlite_read_connection
from src.retrieval.search_result import SearchResult, SearchResultMetadata
from src.util.getHashValue import get_hash_value

from .graph_ids import concept_key, relation_key
from .graph_state import GraphSnapshot, document_node

# A mention is usable only while its original document/chunk still exist and
# neither has been updated after the extraction record.
MENTION_FROM = """document_chunk_concepts m
 JOIN documents d ON d.id=m.document_id
 JOIN document_chunks c ON c.id=m.document_chunk_id AND c.document_id=d.id"""
MENTION_VALID = """coalesce(julianday(m.updated_at),0) >=
 max(coalesce(julianday(d.updated_at),0),coalesce(julianday(c.updated_at),0))"""


@contextmanager
def read_connection():
    with get_sqlite_read_connection() as conn:
        conn.create_function(
            "web_md5",
            1,
            get_hash_value,
            deterministic=True,
        )
        conn.execute("BEGIN")
        yield conn


def concept_row(snapshot: GraphSnapshot, concept_id):
    row = snapshot.graph.nodes[concept_id]
    return {
        "id": concept_id,
        "name": row["name"],
        "aliases": list(row["aliases"]),
        "document_count": row["document_count"],
    }


def search_concepts(snapshot: GraphSnapshot, query, limit):
    needle = query.casefold()
    ids = [
        key
        for key in snapshot.concept_order
        if needle in snapshot.graph.nodes[key]["name"].casefold()
        or any(
            needle in alias.casefold() for alias in snapshot.graph.nodes[key]["aliases"]
        )
    ]
    return (
        [concept_row(snapshot, key) for key in ids[:limit]],
        len(ids) > limit,
        not snapshot.concept_order,
    )


def get_concept(snapshot: GraphSnapshot, concept_id):
    row = snapshot.graph.nodes.get(concept_id)
    return (
        concept_row(snapshot, concept_id) if row and row["kind"] == "concept" else None
    )


def overview_groups(snapshot, page, page_size):
    groups = snapshot.overview.groups if snapshot.overview else ()
    start = (page - 1) * page_size
    return groups[start : start + page_size], len(groups)


def group_concepts(snapshot, group, name, page, page_size):
    needle = name.casefold()
    ids = [
        key
        for key in group.concepts
        if needle in snapshot.graph.nodes[key]["name"].casefold()
        or any(
            needle in alias.casefold() for alias in snapshot.graph.nodes[key]["aliases"]
        )
    ]
    start = (page - 1) * page_size
    return [concept_row(snapshot, key) for key in ids[start : start + page_size]], len(
        ids
    )


def relation_row(row):
    return {
        **dict(row),
        "id": relation_key(row),
        "raw_id": row["id"],
        "source": concept_key(row["source_concept"]),
        "target": concept_key(row["target_concept"]),
        "description": row["relation"],
        "type": row["relation_type"],
    }


def graph_version(conn):
    # Fingerprint existing graph/source metadata. No version table or request
    # timestamp is needed; unchanged database content produces the same version.
    checksum = hashlib.sha256()
    for table, fields in (
        (
            "document_chunk_concepts",
            "id,document_id,document_chunk_id,concept,normalized_concept,updated_at",
        ),
        (
            "concept_relations",
            "id,source_concept,target_concept,relation,relation_type,updated_at",
        ),
        (
            "relation_evidence",
            "id,relation_id,document_id,document_chunk_id,evidence_role,updated_at",
        ),
        ("documents", "id,file_name,file_name_hash,content_hash,updated_at"),
        ("document_chunks", "id,document_id,content_hash,updated_at"),
    ):
        checksum.update(table.encode())
        for row in conn.execute(f"SELECT {fields} FROM {table} ORDER BY id"):
            checksum.update(json.dumps(tuple(row), ensure_ascii=False).encode())
    return "g-" + checksum.hexdigest()


def load_graph_data():
    # All source reads share one SQLite read transaction. Startup either builds a
    # complete graph from this consistent view or fails; there is no lazy reload.
    with read_connection() as conn:
        documents = [
            dict(row) for row in conn.execute("SELECT * FROM documents ORDER BY id")
        ]
        mentions = [
            dict(row)
            for row in conn.execute(
                "SELECT m.document_id, m.document_chunk_id, m.concept, "
                "m.normalized_concept, "
                "c.split_no, c.content_hash AS chunk_hash "
                f"FROM {MENTION_FROM} WHERE {MENTION_VALID} "
                "AND c.content_hash=web_md5(c.content) ORDER BY m.id"
            )
        ]
        relations = [
            dict(row)
            for row in conn.execute(
                "SELECT * FROM concept_relations WHERE trim(source_concept)<>'' "
                "AND trim(target_concept)<>'' "
                "AND trim(source_concept)<>trim(target_concept) "
                "AND relation_type<>'mentions' ORDER BY id"
            )
        ]
        version = graph_version(conn)
    return {
        "documents": documents,
        "mentions": mentions,
        "relations": relations,
        "version": version,
    }


def incident_relations(snapshot: GraphSnapshot, concept_id):
    graph = snapshot.graph
    edges = [
        *graph.in_edges(concept_id, keys=True, data=True),
        *graph.out_edges(concept_id, keys=True, data=True),
    ]
    relations = {
        key: dict(data["record"])
        for _, _, key, data in edges
        if data["kind"] == "relation"
    }
    rows = sorted(
        relations.values(),
        key=lambda row: (
            row["source_concept"],
            row["target_concept"],
            row["relation"],
            row["relation_type"],
            row["raw_id"],
        ),
    )
    ids = {concept_id} | {row[field] for row in rows for field in ("source", "target")}
    concepts = [concept_row(snapshot, key) for key in sorted(ids)]
    return rows, concepts, snapshot.version


def get_relation(snapshot: GraphSnapshot, relation_id):
    endpoints = snapshot.relation_endpoints.get(relation_id)
    if endpoints is None:
        return None
    return dict(snapshot.graph.edges[endpoints[0], endpoints[1], relation_id]["record"])


def live_relation(conn, relation):
    row = conn.execute(
        "SELECT * FROM concept_relations WHERE id=?", (relation["raw_id"],)
    ).fetchone()
    return row is not None and relation_key(row) == relation["id"]


def evidence_query(ids):
    # Existing evidence has no historical text/hash. Reject changed source rows
    # using their extraction timestamps instead of substituting the new content.
    return (
        """SELECT e.relation_id, e.document_id, e.document_chunk_id AS chunk_id,
      group_concat(DISTINCT e.evidence_role) AS roles,
      CASE WHEN d.id IS NULL OR c.id IS NULL THEN 'removed'
      WHEN c.content_hash<>web_md5(c.content) OR
      max(coalesce(julianday(d.updated_at),0),coalesce(julianday(c.updated_at),0))
        >coalesce(min(julianday(e.updated_at)),0) THEN 'changed'
      ELSE 'available' END AS availability
      FROM relation_evidence e LEFT JOIN documents d ON d.id=e.document_id
      LEFT JOIN document_chunks c ON c.id=e.document_chunk_id
      AND c.document_id=e.document_id
      WHERE e.relation_id IN ("""
        + placeholders(ids)
        + ") GROUP BY e.relation_id,e.document_id,e.document_chunk_id"
    )


def evidence_states(relations):
    if not relations:
        return {}
    ids = [row["raw_id"] for row in relations]
    with read_connection() as conn:
        current = {
            relation_key(row)
            for row in conn.execute(
                f"SELECT * FROM concept_relations WHERE id IN ({placeholders(ids)})",
                ids,
            )
        }
        rows = conn.execute(evidence_query(ids), ids).fetchall()
    grouped = {}
    for row in rows:
        grouped.setdefault(row["relation_id"], []).append(row)
    result = {}
    for relation in relations:
        if relation["id"] not in current:
            result[relation["id"]] = "invalid"
            continue
        evidence = grouped.get(relation["raw_id"], [])
        usable = [row for row in evidence if row["availability"] == "available"]
        state = "none" if not evidence else "invalid"
        if usable:
            state = (
                "available"
                if any("both" in row["roles"].split(",") for row in usable)
                else "mentions"
            )
        result[relation["id"]] = state
    return result


def relation_evidence(relation, page, page_size):
    ids = [relation["raw_id"]]
    query = evidence_query(ids)
    with read_connection() as conn:
        if not live_relation(conn, relation):
            raise ApplicationError(404, "relation_not_found", "关系已移除或变化")
        total = conn.execute("SELECT count(*) FROM (" + query + ")", ids).fetchone()[0]
        rows = conn.execute(
            "SELECT * FROM ("
            + query
            + ") ORDER BY document_id,chunk_id LIMIT ? OFFSET ?",
            [*ids, page_size, (page - 1) * page_size],
        ).fetchall()
    return [
        {**dict(row), "roles": sorted(row["roles"].split(","))} for row in rows
    ], total


def cached_document(snapshot: GraphSnapshot, document_id):
    row = snapshot.graph.nodes.get(document_node(document_id))
    return dict(row["record"]) if row and row["kind"] == "document" else None


def retrieval_context(snapshot: GraphSnapshot, hits: list[SearchResult], seed_limit=3):
    """Find seeds through cached chunk mentions; retain both edge directions."""
    graph = snapshot.graph
    seeds = []
    for hit in hits:
        node = document_node(hit.document_id)
        cached = cached_document(snapshot, hit.document_id)
        meta = hit.metadata
        if (
            cached is None
            or meta is None
            or cached["content_hash"] != meta.document_hash
            or cached["file_name"] != meta.file_name
            or cached["file_name_hash"] != meta.file_name_hash
        ):
            continue
        for _, concept, data in sorted(graph.out_edges(node, data=True)):
            if (
                data["kind"] == "mentions"
                and (str(hit.document_chunk_id), meta.chunk_hash) in data["chunks"]
                and concept not in seeds
            ):
                seeds.append(concept)
                if len(seeds) >= seed_limit:
                    break
        if len(seeds) >= seed_limit:
            break
    by_seed = {}
    for seed in seeds:
        directions = []
        for edges in (
            graph.out_edges(seed, data=True),
            graph.in_edges(seed, data=True),
        ):
            directions.append(
                sorted(
                    (
                        dict(data["record"])
                        for _, _, data in edges
                        if data["kind"] == "relation"
                    ),
                    key=lambda row: row["raw_id"],
                )
            )
        by_seed[seed] = list(
            {
                row["id"]: row
                for pair in zip_longest(*directions)
                for row in pair
                if row is not None
            }.values()
        )
    return seeds, by_seed


def retrieval_evidence(relations):
    """Use existing evidence validity checks and reject reused relation IDs."""
    if not relations:
        return {}
    ids = [row["raw_id"] for row in relations]
    with read_connection() as conn:
        current = {
            relation_key(row)
            for row in conn.execute(
                f"SELECT * FROM concept_relations WHERE id IN ({placeholders(ids)})",
                ids,
            )
        }
        rows = conn.execute(evidence_query(ids), ids).fetchall()
    valid = {row["raw_id"]: row["id"] for row in relations if row["id"] in current}
    result = {}
    for row in rows:
        if (
            row["relation_id"] in valid
            and row["availability"] == "available"
            and "both" in row["roles"].split(",")
        ):
            result.setdefault(valid[row["relation_id"]], []).append(
                (str(row["document_id"]), str(row["chunk_id"]))
            )
    return result


def retrieval_units(snapshot, seeds, by_seed, valid_relations, limit):
    graph = snapshot.graph
    neighbors = []
    for seed in seeds:
        count = 0
        for relation in by_seed[seed]:
            if relation["id"] not in valid_relations:
                continue
            neighbors.append(
                relation["target"] if relation["source"] == seed else relation["source"]
            )
            count += 1
            if count >= 4:
                break
    groups = []
    expected = {}
    for concepts in (seeds, list(dict.fromkeys(neighbors))):
        pairs = set()
        for concept in concepts:
            mentions = sorted(graph.in_edges(concept, data=True), key=lambda e: e[0])
            added = 0
            for node, _, data in mentions:
                if data["kind"] != "mentions" or node not in snapshot.latest_documents:
                    continue
                doc = graph.nodes[node]["record"]
                for chunk_id, chunk_hash in data["chunks"]:
                    pair = (doc["id"], int(chunk_id))
                    pairs.add(pair)
                    expected[pair] = (doc, chunk_hash)
                    added += 1
                    if added >= limit * 20:
                        break
                if added >= limit * 20:
                    break
        groups.append(pairs)
    if not expected:
        return [], []
    # Chunk IDs are globally unique in the existing schema; the pair check below
    # also verifies document ownership and every cached source fingerprint.
    chunk_ids = sorted({pair[1] for pair in expected})
    with read_connection() as conn:
        rows = conn.execute(
            "SELECT u.id,u.document_id,u.document_chunk_id,u.summary,u.embedding_text,"
            "d.file_name,d.file_name_hash,d.content_hash AS document_hash,"
            "c.content_hash AS chunk_hash FROM document_chunk_knowledge_units u "
            "JOIN documents d ON d.id=u.document_id JOIN document_chunks c "
            "ON c.id=u.document_chunk_id AND c.document_id=d.id "
            "WHERE coalesce(julianday(u.updated_at),0) >= "
            "max(coalesce(julianday(d.updated_at),0),"
            "coalesce(julianday(c.updated_at),0)) "
            f"AND c.id IN ({placeholders(chunk_ids)}) ORDER BY u.id",
            chunk_ids,
        ).fetchall()
    hits = {}
    for row in rows:
        pair = (row["document_id"], row["document_chunk_id"])
        if pair not in expected or pair in hits:
            continue
        cached, chunk_hash = expected[pair]
        if (
            row["chunk_hash"] != chunk_hash
            or row["document_hash"] != cached["content_hash"]
            or row["file_name"] != cached["file_name"]
            or row["file_name_hash"] != cached["file_name_hash"]
        ):
            continue
        hits[pair] = {
            "content": row["summary"],
            "document_id": pair[0],
            "document_chunk_id": pair[1],
            "metadata": SearchResultMetadata(
                knowledge_unit_id=str(row["id"]),
                document_id=row["document_id"],
                document_chunk_id=row["document_chunk_id"],
                file_name=row["file_name"],
                file_name_hash=row["file_name_hash"],
                document_hash=row["document_hash"],
                chunk_hash=row["chunk_hash"],
            ),
        }
    return tuple(
        [hits[pair] for pair in sorted(pairs) if pair in hits] for pairs in groups
    )


def concept_documents(snapshot: GraphSnapshot, concept_id, page, page_size):
    graph = snapshot.graph
    rows = []
    for node, _, data in graph.in_edges(concept_id, data=True):
        if data["kind"] != "mentions" or node not in snapshot.latest_documents:
            continue
        chunk_id, chunk_hash = data["chunks"][0]
        record = graph.nodes[node]["record"]
        rows.append(
            {
                **record,
                "document_id": str(record["id"]),
                "mention_chunk": chunk_id,
                "mention_hash": chunk_hash,
                "available": False,
            }
        )
    rows.sort(key=lambda row: row["id"])
    rows.sort(key=lambda row: row["updated_at"], reverse=True)
    start = (page - 1) * page_size
    return rows[start : start + page_size], len(rows)


def document_concepts(
    snapshot: GraphSnapshot, document_id, identity, version, name, page, page_size
):
    graph = snapshot.graph
    node = document_node(document_id)
    needle = name.casefold()
    ids = {
        target
        for _, target, data in graph.out_edges(node, data=True)
        if data["kind"] == "mentions"
        and needle in graph.nodes[target]["name"].casefold()
    }
    ordered = sorted(ids, key=lambda key: (graph.nodes[key]["name"], key))
    start = (page - 1) * page_size
    return [
        concept_row(snapshot, key) for key in ordered[start : start + page_size]
    ], len(ordered)
