from typing import Annotated, Literal

from fastapi import APIRouter, Query

from src.application.common import ApplicationError
from src.application.reader_api.reader_models import DocumentListResponse

from . import library_service

router = APIRouter()
PageNumber = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]


@router.get("/documents", response_model=DocumentListResponse)
def documents(
    name: str = "",
    sort: Literal["updated", "name"] = "updated",
    page: PageNumber = 1,
    page_size: PageSize = 20,
    ids: str | None = None,
):
    requested_ids = None
    if ids is not None:
        requested_ids = list(
            dict.fromkeys(value.strip() for value in ids.split(",") if value.strip())
        )
        if len(requested_ids) > 20:
            raise ApplicationError(422, "invalid_ids", "每次最多查询 20 个文档 ID")
    return library_service.list_documents(
        name.strip(), sort, page, page_size, requested_ids
    )
