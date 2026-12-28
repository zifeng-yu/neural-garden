"""从 SQLite 构建概念图。直接运行时绘制 PNG、记录统计并遍历示例节点。"""

import logging
from typing import Any

import networkx as nx

from src.config.logging_config import setup_logging
from src.knowledgeGraph.knowledge_graph import (
    NodeAttribute,
    NodeType,
    build_concept_graph,
    search_by_node,
)
from src.util.graphStats import get_DiGraph_stats
from src.util.visualizeGraph import visualize_graph

logger = logging.getLogger(__name__)


def main() -> None:
    setup_logging()


def build_graph() -> nx.MultiDiGraph | None:
    return build_concept_graph()


def graph_png(G: nx.MultiDiGraph):
    # 可视化
    visualize_graph(G, "graphPNG//", "Pilot Dataset 概念图")


def log_stats(G: nx.MultiDiGraph):
    # 分析统计信息
    digraphtStats = get_DiGraph_stats(G)
    logger.info(digraphtStats.to_stats_text())


def search(G: nx.MultiDiGraph, concept: str, depth: int) -> list[dict[str, Any]]:
    return search_by_node(G, concept, depth)


if __name__ == "__main__":
    main()

    knowledge_graph = build_graph()
    if knowledge_graph is not None:
        graph_png(knowledge_graph)
        log_stats(knowledge_graph)

    # 示例遍历依赖文档 ID 1～6，且第一篇文档至少有一个概念。
    if knowledge_graph is not None:
        count = 0
        for u, v in knowledge_graph.edges():
            if (
                knowledge_graph.nodes[u].get(NodeAttribute.TYPE.value)
                == NodeType.CONCEPT
                and knowledge_graph.nodes[v].get(NodeAttribute.TYPE.value)
                == NodeType.CONCEPT
            ):
                count += 1
        logger.info(f"概念相连 数量 {count}")

        titles = [1, 2, 3, 4, 5, 6]
        titles_concept_map = {}
        for title in titles:
            doc_hava_concepts = list(knowledge_graph.successors(title))
            titles_concept_map[title] = doc_hava_concepts
        logger.info(titles_concept_map)
        from collections import defaultdict

        concept_in_titles = defaultdict(list)
        for k, v in titles_concept_map.items():
            for concept in v:
                concept_in_titles[concept].append(k)

        logger.info(f"概念数量:{len(concept_in_titles)}")
        logger.info(concept_in_titles)
        for k, v in concept_in_titles.items():
            if len(v) > 1:
                logger.info(f"{k} <- {v}")

        paths = nx.single_source_shortest_path(
            knowledge_graph, titles_concept_map[titles[0]][0], cutoff=2
        )
        for node, path in paths.items():
            logger.info(f"node:{node}, path:{path}")
            for i in range(len(path) - 1):
                u = path[i]
                v = path[i + 1]

                edge_data = knowledge_graph.get_edge_data(u, v)

                logger.info(f"{u} -> {v} ,{edge_data.get('relation')}")

        from collections import deque

        result = []
        queue = deque([(titles[2], [titles[2]])])

        while queue:
            node, path = queue.popleft()

            if len(path) - 1 >= 5:
                continue

            for next_node in knowledge_graph.successors(node):
                new_path = path + [next_node]
                result.append(new_path)

                queue.append((next_node, new_path))

        logger.info([x for x in result if len(x) > 2])
