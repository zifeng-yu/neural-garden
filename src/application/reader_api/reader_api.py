from typing import Annotated

from fastapi import APIRouter, Query, Response

from . import reader_service
from .reader_models import DocumentResponse, Source

router = APIRouter()
Identity = Annotated[str, Query(min_length=1)]


@router.get("/documents/{id}", response_model=DocumentResponse)
def document(id: str):
    return reader_service.get_document(id)


@router.get("/documents/{id}/chunks/{chunkId}", response_model=Source)
def chunk(id: str, chunkId: str, identity: Identity, version: Identity, hash: Identity):
    return reader_service.get_chunk(id, chunkId, identity, version, hash)


@router.get(
    "/documents/{id}/assets/{assetId}",
    response_class=Response,
    responses={
        200: {
            "content": {
                mime: {}
                for mime in (
                    "image/png",
                    "image/jpeg",
                    "image/gif",
                    "image/webp",
                    "image/avif",
                    "image/bmp",
                )
            }
        }
    },
)
def asset(id: str, assetId: str):
    content, mime = reader_service.get_asset(id, assetId)
    return Response(
        content, media_type=mime, headers={"X-Content-Type-Options": "nosniff"}
    )
