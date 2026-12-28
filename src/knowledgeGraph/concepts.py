import logging
from collections import defaultdict

import networkx as nx

from src.config.config import CONCEPT_SIMILARITY_THRESHOLD
from src.embedding.getEmbedding import get_embedding
from src.knowledgeGraph.concepts_extractor import (
    extract_concepts_from_text,
    extract_max_similarity_concept,
)
from src.knowledgeGraph.concepts_relation import (
    ConceptInChunkText,
    ConceptMergeResult,
    extract_concept_clusters,
)
from src.repository.document_chunk_concepts import (
    query_by_normalized_concept,
)
from src.repository.document_chunks import query_by_ids as query_by_ids_chunks
from src.repository.document_insert_domain import InsertChunk
from src.util.getHashValue import get_hash_value as hash
from src.util.index_logging import index_stage
from src.util.similarity import calculate_similarity
from src.vector_store.query_dao import search_by_threshold_concept

logger = logging.getLogger(__name__)


def documents_to_concepts(knowledgeUnit_title: str, chunk_content: str):
    """
    根据知识单元标题和当前原文分块提取概念。
    """
    if knowledgeUnit_title is None or chunk_content is None:
        return []
    if len(knowledgeUnit_title) == 0 or len(chunk_content) == 0:
        return []
    fulll_text = (
        f"<文本标题>{knowledgeUnit_title}</文本标题>"
        f"\n<文本内容>{chunk_content}</文本内容>"
    )
    return extract_concepts_from_text(fulll_text)


def normalized_concept(
    insert_chunks: list[InsertChunk],
):
    """通过向量检索和模型匹配跨文档概念，原地更新规范名与哈希。"""
    if not insert_chunks:
        return []
    concept_chunk_dict: defaultdict[str, list[str]] = defaultdict(list)
    for chunk in insert_chunks:
        for concept_x in chunk.concepts:
            concept_chunk_dict[concept_x.normalized_concept].append(chunk.content)
    concepts = [x for x in concept_chunk_dict]
    concept_normalized_dict = {}
    for concept_no, concept in enumerate(concepts, 1):
        with index_stage(
            logger,
            "normalize_concept",
            concept=concept,
            concept_no=concept_no,
            total_concepts=len(concepts),
            candidate_similarity_threshold=CONCEPT_SIMILARITY_THRESHOLD,
        ) as stats:
            with index_stage(logger, "concept_candidate_search"):
                concept_results_similarity = search_by_threshold_concept(query=concept)
            stats["candidates"] = len(concept_results_similarity or [])
            stats["llm_called"] = bool(concept_results_similarity)
            normalized_concept_result = concept
            matched = False
            if concept_results_similarity:
                # 只用能在 SQLite 中找到原文的候选进行模型匹配。
                similarity_concepts = []
                for x in concept_results_similarity:
                    query_by_normalized_concept_result = query_by_normalized_concept(
                        x.normalized_concept
                    )
                    if query_by_normalized_concept_result:
                        chunks = query_by_ids_chunks(
                            [
                                conceptDO.document_chunk_id
                                for conceptDO in query_by_normalized_concept_result
                            ]
                        )
                        similarity_concepts.append(
                            (x.normalized_concept, [chunk.content for chunk in chunks])
                        )
                stats["candidates_with_evidence"] = len(similarity_concepts)
                with index_stage(logger, "concept_match_llm"):
                    max_similarity_concepts = extract_max_similarity_concept(
                        concept=(concept, concept_chunk_dict[concept]),
                        similarity_concepts=similarity_concepts,
                    )
                candidate_names = {name for name, _ in similarity_concepts}
                valid_result = isinstance(max_similarity_concepts, list) and all(
                    isinstance(name, str) and name in candidate_names
                    for name in max_similarity_concepts
                )
                if not valid_result:
                    stats["invalid_match_result"] = True
                    logger.warning(
                        "Concept match rejected: concept=%s; expected a list of "
                        "provided candidate names; retaining original concept",
                        concept,
                    )
                elif max_similarity_concepts:
                    logger.info(
                        f"新增加概念 {concept} "
                        f"最相似概念 llm判断结果：{max_similarity_concepts}"
                    )
                    normalized_concept_result = max_similarity_concepts[0]
                    matched = True
            stats["merged"] = normalized_concept_result != concept
            stats["matched"] = matched
            stats["normalized_concept"] = normalized_concept_result
            concept_normalized_dict[concept] = normalized_concept_result
    for insert in insert_chunks:
        for con in insert.concepts:
            con.normalized_concept = concept_normalized_dict.get(
                con.normalized_concept, con.normalized_concept
            )
            con.normalized_concept_hash = hash(con.normalized_concept)


def _find_similar_concept_pairs(
    concepts: list[str],
    embeddings: list[list[float]],
    similarity_threshold: float = 0.2,
) -> list[tuple[str, str, float]]:
    calculate_similarity_result = calculate_similarity(embeddings)
    result_pairs = []
    for i in range(len(concepts)):
        for j in range(i + 1, len(concepts)):
            result_similarity = calculate_similarity_result[i][j]
            if result_similarity > similarity_threshold:
                result_pairs.append(
                    (concepts[i], concepts[j], float(similarity_threshold))
                )
    return result_pairs


def _concept_paris_connected_components(
    concept_pairs: list[tuple[str, str, float]],
) -> list[set[str]]:
    if not concept_pairs:
        return []
    G: nx.Graph = nx.Graph()
    for a, b, score in concept_pairs:
        G.add_edge(a, b, weight=score)
    return list(nx.connected_components(G))


def concept_clustering_in_document(insert_chunks: list[InsertChunk]):
    """文档内部概念归一"""
    if not insert_chunks:
        return
    concept_chunk_dict = defaultdict(list)
    for chunk in insert_chunks:
        for concept_x in chunk.concepts:
            concept_chunk_dict[concept_x.normalized_concept].append(chunk.content)
    concepts = [x for x in concept_chunk_dict]
    if not concepts:
        return
    concepts_embedding: list[list[float]] = []
    for e in concepts:
        get_embedding_result = get_embedding(e)
        if get_embedding_result is None:
            return
        concepts_embedding.append(get_embedding_result)
    concept_pairs = _find_similar_concept_pairs(concepts, concepts_embedding)
    logger.info(f"concept_pairs result {concept_pairs}")
    if not concept_pairs:
        return
    # 按相似概念的连通分量分组，再逐组判断哪些名称可以合并。
    concepts_connnected = _concept_paris_connected_components(concept_pairs)
    logger.info(f"concepts_connnected result {concepts_connnected}")
    concept_normalized_dict = {}
    for concept_nodes in concepts_connnected:
        conceptInChunkTexts: list[ConceptInChunkText] = []
        for node in concept_nodes:
            conceptInChunkTexts.append(
                ConceptInChunkText(node, concept_chunk_dict[node])
            )
        result: ConceptMergeResult = extract_concept_clusters(conceptInChunkTexts)
        logger.info(f"extract_concept_clusters result {result}")
        for x in result.clusters:
            concept_normalized_dict[x.canonical] = x.canonical
            for y in x.members:
                concept_normalized_dict[y] = x.canonical
        for un in result.unmerged:
            concept_normalized_dict[un] = un
    for insert in insert_chunks:
        for con in insert.concepts:
            con.normalized_concept = concept_normalized_dict.get(
                con.normalized_concept, con.normalized_concept
            )
            con.normalized_concept_hash = hash(con.normalized_concept)
