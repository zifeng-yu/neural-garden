"""Shared reader DTOs, also used by library, search and graph responses."""

from pydantic import BaseModel


class DocumentItem(BaseModel):
    id: str
    identity: str
    title: str
    fileName: str | None = None
    updatedAt: str
    version: str
    available: bool


class AssetReference(BaseModel):
    id: str
    path: str


class DocumentResponse(DocumentItem):
    markdown: str
    assets: list[AssetReference]


class Source(BaseModel):
    id: str
    documentId: str
    identity: str
    version: str
    chunkId: str
    hash: str
    title: str
    fileName: str | None = None
    excerpt: str
    anchor: str


class DocumentListResponse(BaseModel):
    items: list[DocumentItem]
    total: int
