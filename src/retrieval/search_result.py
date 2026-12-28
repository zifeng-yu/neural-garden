"""各检索方式共用的结果结构。"""

from dataclasses import dataclass

from src.repository.search_results import RetrievalTypeEnum, SourceTypeEnum


@dataclass(frozen=True)
class SearchResultMetadata:
    """索引来源定位及 SQLite 核验后的指纹；None 表示当前来源未提供。"""

    knowledge_unit_id: str | None = None  # ES/Chroma 中的知识单元 ID
    document_id: int | None = None  # 原始索引中的文档 ID，用于核对归属
    document_chunk_id: int | None = None  # 原始索引中的分块 ID
    file_name: str | None = None
    file_name_hash: str | None = None  # 文档身份指纹
    document_hash: str | None = None  # 全文 MD5，核验后补充
    chunk_hash: str | None = None  # 原文分块 MD5


@dataclass
class SearchResult:
    """检索统一的契约"""

    content: str
    document_id: int | None
    document_chunk_id: int | None
    score: float
    rank: int
    source_type: SourceTypeEnum
    retrieval_type: RetrievalTypeEnum
    raw_score: float | None = None
    metadata: SearchResultMetadata | None = None
